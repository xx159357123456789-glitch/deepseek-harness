/* 售前方案台 · 方案答疑 —— 独立前端视图（qa.js，零依赖原生 JS）
   工单 2026-11-25：四段式——本机目录 → 自动识别 → 流式区（思考可折叠、可暂停）→ 产物卡。
   删除：版本轮次/每版三格/补充材料/新答疑会话/逐文件上传。
   保留：本机桥只读边界（越界拒）、200KB 截断口径、未识别到文件报错不硬编。
   生成：GET /api/qa/generate-stream（SSE：step|thought|done|error）；
   批注提问 → 原批注锚点追加答复批注（作者 xx）；正文提问 → 问题段下方蓝色段落。 */
'use strict';

const qaState = {
  view: 'design', // 'design' | 'qa'
  bridge: {
    status: 'probing', // probing | connected | offline
    version: '',
    root: '',
    totalFiles: 0,
    boundary: '', // 相对桥根的工作目录；'' = 根本身
    selected: false,
    list: null, // { items, truncated, count }
    listError: '',
    picker: { open: false, path: '', selected: '', loading: false, error: '' },
  },
  identify: { running: false, error: '', result: null }, // result = { root, plan, feedback, others }
  stream: { running: false, paused: false, controller: null, startedAt: 0 },
  product: null, // done 事件体
};

const $ = (id) => document.getElementById(id);

async function fetchJson(url, opts) {
  const res = await fetch(url, opts);
  let data = null;
  try {
    data = await res.json();
  } catch { /* 非 JSON 响应按 null 处理 */ }
  return { ok: res.ok, status: res.status, data };
}

/* ---------- 轻提示（复用 index.html 的 #toast） ---------- */
let qaToastTimer = null;
function toast(msg) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(qaToastTimer);
  qaToastTimer = setTimeout(() => {
    t.hidden = true;
  }, 2600);
}

/* ---------- 本机目录桥（local-bridge：只读、root 由 --dir 定） ---------- */
const BRIDGE_BASE = 'http://127.0.0.1:3181';
const BRIDGE_PROBE_TIMEOUT_MS = 2500;
const BRIDGE_LIST_NOTE = '桥清单最多 3 层、500 条';

function fmtBytes(n) {
  if (!Number.isFinite(n)) return '大小未知';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/* 浏览器端路径归一：反斜杠统一；返回 {rel} 或 {escape}。 */
function normalizeRel(raw) {
  const s = String(raw || '').trim().replace(/\\/g, '/');
  if (!s) return null;
  if (s.startsWith('/') || /^[A-Za-z]:/.test(s)) return { escape: true };
  const out = [];
  for (const seg of s.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (!out.length) return { escape: true, rel: '' };
      out.pop();
      continue;
    }
    out.push(seg);
  }
  return { rel: out.join('/') };
}

function parentPath(rel) {
  const i = String(rel || '').lastIndexOf('/');
  return i < 0 ? '' : rel.slice(0, i);
}

function boundaryFullPath() {
  const root = qaState.bridge.root || '';
  return qaState.bridge.boundary ? `${root}/${qaState.bridge.boundary}` : root || '（根目录）';
}

function filesUnderBoundary() {
  if (!qaState.bridge.list) return [];
  const b = qaState.bridge.boundary;
  return qaState.bridge.list.items.filter(
    (it) => it && it.kind === 'file' && (!b || it.path === b || it.path.startsWith(`${b}/`)),
  );
}

function hintP(text) {
  const p = document.createElement('p');
  p.className = 'hint lb-picker-note';
  p.textContent = text;
  return p;
}

function flattenBridgeTree(nodes, out = []) {
  for (const node of nodes || []) {
    if (!node) continue;
    const rel = String(node.path || '').replace(/^\/+/, '');
    if (node.type === 'dir' || Array.isArray(node.children)) {
      out.push({ path: rel, name: node.name, kind: 'dir', size: 0 });
      if (Array.isArray(node.children)) flattenBridgeTree(node.children, out);
    } else {
      out.push({ path: rel, name: node.name, kind: 'file', size: Number(node.size) || 0 });
    }
  }
  return out;
}

/* 兼容两种清单形状：扁平 items（旧）与嵌套 tree（B 路线桥）。 */
function normalizeBridgeItems(data) {
  if (Array.isArray(data.items)) {
    return data.items.map((it) => ({
      path: String((it && it.path) || '').replace(/^\/+/, ''),
      name: (it && it.name) || '',
      kind: it && it.kind === 'dir' ? 'dir' : 'file',
      size: Number(it && it.size) || 0,
    }));
  }
  if (Array.isArray(data.tree)) return flattenBridgeTree(data.tree);
  return [];
}

async function loadBridgeList(force = false) {
  if (qaState.bridge.list && !force) return qaState.bridge.list;
  const res = await fetch(`${BRIDGE_BASE}/bridge/list`, { cache: 'no-store' });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok !== true || (!Array.isArray(data.items) && !Array.isArray(data.tree))) {
    throw new Error(`清单读取失败（HTTP ${res.status}）`);
  }
  const items = normalizeBridgeItems(data);
  qaState.bridge.list = {
    items,
    truncated: !!data.truncated,
    count: Number(data.count) || items.length,
  };
  qaState.bridge.listError = '';
  return qaState.bridge.list;
}

async function probeBridge() {
  qaState.bridge.status = 'probing';
  renderBridge();
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), BRIDGE_PROBE_TIMEOUT_MS) : null;
  try {
    const res = await fetch(`${BRIDGE_BASE}/bridge/status`, {
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || data.ok !== true) throw new Error(`HTTP ${res.status}`);
    const rootChanged = !!qaState.bridge.root && qaState.bridge.root !== data.root;
    qaState.bridge.status = 'connected';
    qaState.bridge.version = String(data.version || '');
    qaState.bridge.root = String(data.root || '');
    qaState.bridge.totalFiles = Number(data.files) || 0;
    qaState.bridge.list = null;
    if (rootChanged) resetBridgeBoundary();
  } catch {
    qaState.bridge.status = 'offline';
  } finally {
    if (timer) clearTimeout(timer);
  }
  renderBridgeAndDependents();
}

function resetBridgeBoundary(clearIdentify = true) {
  qaState.bridge.boundary = '';
  qaState.bridge.selected = false;
  qaState.bridge.picker.open = false;
  if (clearIdentify) {
    qaState.identify = { running: false, error: '', result: null };
    qaState.product = null;
    renderIdentify();
    renderProduct();
  }
}

/* 桥状态变化后联动刷新识别/生成按钮的可用态（单渲染 renderBridge 会漏）。 */
function renderBridgeAndDependents() {
  renderBridge();
  renderIdentify();
  renderStreamControls();
}

function renderBridge() {
  renderBridgeBar();
  renderBridgeBoundary();
  renderBridgePicker();
}

function renderBridgeBar() {
  const badge = $('lbBadge');
  const where = $('lbWhere');
  const pick = $('lbPickBtn');
  if (!badge) return;
  const b = qaState.bridge;
  const connected = b.status === 'connected';
  badge.className = `lb-badge ${connected ? 'lb-on' : b.status === 'probing' ? 'lb-hold' : 'lb-off'}`;
  if (connected) {
    badge.textContent = `本机目录 · 已连接${b.version ? ` v${b.version}` : ''}`;
    badge.title = '本机桥已连接：可在 root 内选择工作目录';
    badge.onclick = null;
  } else if (b.status === 'probing') {
    badge.textContent = '本机目录 · 检测中…';
    badge.title = `正在探测 ${BRIDGE_BASE}`;
    badge.onclick = null;
  } else {
    badge.textContent = '本机目录 · 未连接，点击重试';
    badge.title = `点击重试探测 ${BRIDGE_BASE}`;
    badge.onclick = () => probeBridge();
  }
  if (where) {
    where.textContent = connected
      ? `根目录 ${b.root} · 全根共 ${b.totalFiles} 个文件（桥统计）`
      : b.status === 'probing'
        ? `正在探测 ${BRIDGE_BASE} …`
        : '桥未运行：在本机执行 node local-bridge/bridge.mjs --dir <路径> 后点击重试。';
  }
  if (pick) {
    pick.hidden = !connected;
    pick.textContent = b.selected ? '更换工作目录' : '选择工作目录';
    pick.disabled = b.picker.open;
  }
}

function renderBridgeBoundary() {
  const box = $('lbBoundary');
  if (!box) return;
  box.hidden = !(qaState.bridge.status === 'connected' && qaState.bridge.selected);
  if (box.hidden) return;
  const pathEl = $('lbBoundPath');
  if (pathEl) pathEl.textContent = boundaryFullPath();
  const filesEl = $('lbBoundFiles');
  if (filesEl) {
    filesEl.textContent = qaState.bridge.list
      ? `边界内 ${filesUnderBoundary().length} 个文件`
      : '文件数载入中…';
    filesEl.title = `${BRIDGE_LIST_NOTE}`;
  }
}

/* 目录行选中绑定（工单 2026-11-25 目验补）：三路冗余——pointerdown / mousedown / click
   都触发同一选中回调。选中是幂等赋值，事件序列重复触发无害；
   只认按下或只认 click 的自动化环境都能选中。 */
function bindRowSelect(el, fn) {
  el.addEventListener('pointerdown', fn);
  el.addEventListener('mousedown', fn);
  el.addEventListener('click', fn);
}

function renderBridgePicker() {
  const box = $('lbPicker');
  if (!box) return;
  const p = qaState.bridge.picker;
  box.hidden = !p.open;
  if (!p.open) return;

  const crumbs = $('lbCrumbs');
  if (crumbs) {
    crumbs.textContent = '';
    const segs = [{ label: '根目录', path: '' }];
    let acc = '';
    for (const seg of p.path ? p.path.split('/') : []) {
      acc = acc ? `${acc}/${seg}` : seg;
      segs.push({ label: seg, path: acc });
    }
    segs.forEach((seg, i) => {
      if (i) {
        const sep = document.createElement('span');
        sep.className = 'lb-crumb-sep';
        sep.textContent = '/';
        crumbs.appendChild(sep);
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lb-crumb${seg.path === p.path ? ' current' : ''}`;
      btn.textContent = seg.label;
      bindRowSelect(btn, () => {
        if (p.path !== seg.path || p.selected !== seg.path) {
          p.path = seg.path;
          p.selected = seg.path;
          refreshPicker();
        }
      });
      crumbs.appendChild(btn);
    });
  }

  const dirsEl = $('lbDirs');
  if (dirsEl) {
    dirsEl.textContent = '';
    if (p.loading) {
      dirsEl.appendChild(hintP('目录加载中…'));
    } else if (p.error) {
      const err = hintP(`目录读取失败：${p.error}`);
      err.classList.add('lb-err');
      dirsEl.appendChild(err);
    } else {
      const dirs = (qaState.bridge.list ? qaState.bridge.list.items : []).filter(
        (it) => it && it.kind === 'dir' && parentPath(it.path) === p.path,
      );
      const rootRow = document.createElement('div');
      rootRow.className = `lb-dir-row${p.selected === '' ? ' selected' : ''}`;
      const rootName = document.createElement('span');
      rootName.className = 'lb-dir-name';
      rootName.textContent = '（根目录）';
      rootRow.appendChild(rootName);
      const rootMeta = document.createElement('span');
      rootMeta.className = 'hint';
      rootMeta.textContent = '白名单根';
      rootRow.appendChild(rootMeta);
      bindRowSelect(rootRow, () => {
        if (p.selected !== '' || p.path !== '') {
          p.selected = '';
          p.path = '';
          renderBridge();
        }
      });
      dirsEl.appendChild(rootRow);
      if (!dirs.length) {
        dirsEl.appendChild(hintP('（此层没有子目录；可直接使用根目录，或点上方路径返回上层）'));
      }
      for (const d of dirs) {
        const row = document.createElement('div');
        row.className = `lb-dir-row${p.selected === d.path ? ' selected' : ''}`;
        const name = document.createElement('span');
        name.className = 'lb-dir-name';
        name.textContent = d.name;
        row.appendChild(name);
        const enter = document.createElement('button');
        enter.type = 'button';
        enter.className = 'lb-enter';
        enter.textContent = '进入';
        enter.title = `进入 ${d.path}`;
        // 「进入」按钮自成动作：按下类事件不冒泡到行（否则行选中会先于进入触发）
        const stopPress = (e) => e.stopPropagation();
        enter.addEventListener('pointerdown', stopPress);
        enter.addEventListener('mousedown', stopPress);
        enter.addEventListener('click', (e) => {
          e.stopPropagation();
          p.path = d.path;
          p.selected = d.path;
          refreshPicker();
        });
        row.appendChild(enter);
        bindRowSelect(row, () => {
          if (p.selected !== d.path) {
            p.selected = d.path;
            renderBridge();
          }
        });
        dirsEl.appendChild(row);
      }
    }
  }

  const useBtn = $('lbUseBtn');
  if (useBtn) useBtn.disabled = p.loading || !!p.error || p.selected === null;
  const hint = $('lbPickerHint');
  if (hint) {
    const target = p.selected !== null ? p.selected : p.path || '';
    hint.textContent = p.selected === null
      ? '先在列表里点一个目录（或根目录）选中，再点「使用此目录」。'
      : `将使用：${target || '（根目录）'} · ${BRIDGE_LIST_NOTE}`;
  }
}

async function refreshPicker() {
  const p = qaState.bridge.picker;
  p.loading = true;
  p.error = '';
  renderBridge();
  try {
    await loadBridgeList(true);
  } catch (e) {
    p.error = e && e.message ? e.message : '网络错误';
  }
  p.loading = false;
  renderBridgeAndDependents();
}

function openPicker() {
  if (qaState.bridge.status !== 'connected') return;
  qaState.bridge.picker = {
    open: true,
    path: qaState.bridge.boundary || '',
    selected: qaState.bridge.selected ? qaState.bridge.boundary || '' : null,
    loading: true,
    error: '',
  };
  refreshPicker();
}

function usePickerDir() {
  const p = qaState.bridge.picker;
  if (p.loading || p.error || p.selected === null) return;
  qaState.bridge.boundary = p.selected;
  qaState.bridge.selected = true;
  p.open = false;
  renderBridgeAndDependents();
  ensureBridgeList();
  toast(`工作目录已设为：${boundaryFullPath()}`);
}

async function ensureBridgeList(force = false) {
  try {
    await loadBridgeList(force);
    renderBridgeAndDependents();
  } catch (e) {
    qaState.bridge.listError = e && e.message ? e.message : '网络错误';
    renderBridge();
    toast(`本机目录清单读取失败：${qaState.bridge.listError}`);
  }
}

function disconnectBridgeDir() {
  resetBridgeBoundary(true);
  renderBridgeAndDependents();
  toast('已断开当前工作目录（本机桥连接保留）');
}

function injectBridgeUI() {
  const host = $('qaBridgeHost');
  if (!host || $('lbPanel')) return;
  const section = document.createElement('div');
  section.className = 'lb-panel-inner';
  section.id = 'lbPanel';
  section.innerHTML = [
    '<div class="lb-bar">',
    '  <span class="lb-badge lb-hold" id="lbBadge">本机目录 · 检测中…</span>',
    '  <span class="lb-where" id="lbWhere"></span>',
    '  <button type="button" class="btn sm" id="lbPickBtn" hidden>选择工作目录</button>',
    '</div>',
    '<div class="lb-picker" id="lbPicker" hidden>',
    '  <div class="lb-crumbs" id="lbCrumbs"></div>',
    '  <div class="lb-dirlist" id="lbDirs"></div>',
    '  <div class="lb-picker-foot">',
    '    <span class="hint" id="lbPickerHint"></span>',
    '    <button type="button" class="btn primary sm" id="lbUseBtn">使用此目录</button>',
    '    <button type="button" class="btn sm" id="lbCancelBtn">取消</button>',
    '  </div>',
    '</div>',
    '<div class="lb-boundary" id="lbBoundary" hidden>',
    '  <span class="lb-bound-label">当前边界</span>',
    '  <code id="lbBoundPath"></code>',
    '  <span class="lb-tag">只读</span>',
    '  <span class="lb-tag" id="lbBoundFiles"></span>',
    '  <button type="button" class="btn sm" id="lbDisconnectBtn">断开</button>',
    '</div>',
  ].join('\n');
  host.appendChild(section);

  const pick = $('lbPickBtn');
  if (pick) pick.addEventListener('click', openPicker);
  const use = $('lbUseBtn');
  if (use) use.addEventListener('click', usePickerDir);
  const cancel = $('lbCancelBtn');
  if (cancel) cancel.addEventListener('click', () => {
    qaState.bridge.picker.open = false;
    renderBridge();
  });
  const dis = $('lbDisconnectBtn');
  if (dis) dis.addEventListener('click', disconnectBridgeDir);
}

/* ---------- 视图切换 ---------- */
function switchView(view) {
  qaState.view = view;
  const app = document.querySelector('.app');
  const qaMain = $('qaMain');
  const isQa = view === 'qa';
  if (app) app.classList.toggle('qa-mode', isQa);
  if (qaMain) qaMain.hidden = !isQa;
  document.querySelectorAll('.nav').forEach((nav) => {
    const name = nav.dataset.nav || (nav.id === 'navDesign' ? '方案设计' : '');
    nav.classList.toggle('active', (isQa && name === '方案答疑') || (!isQa && name === '方案设计'));
  });
  if (isQa) renderQa();
}

/* ---------- ② 自动识别 ---------- */
function identRow(tagClass, tagText, info) {
  const row = document.createElement('div');
  row.className = 'qa-ident-row';
  const tag = document.createElement('span');
  tag.className = `qa-ident-tag ${tagClass}`;
  tag.textContent = tagText;
  row.appendChild(tag);
  const name = document.createElement('code');
  name.textContent = info ? info.name || info.path : '';
  name.title = info ? info.path : '';
  row.appendChild(name);
  const by = document.createElement('span');
  by.className = 'hint';
  by.textContent = info && info.path ? info.path : '（路径同上）';
  row.appendChild(by);
  return row;
}

function renderIdentify() {
  const box = $('qaIdentifyResult');
  const btn = $('qaIdentifyBtn');
  if (!box) return;
  if (btn) {
    btn.disabled = qaState.identify.running
      || qaState.bridge.status !== 'connected'
      || !qaState.bridge.selected;
    btn.textContent = qaState.identify.running ? '识别中…' : '识别方案与反馈';
  }
  renderStreamControls(); // 识别结果变化 → 生成按钮可用态联动
  box.textContent = '';
  if (qaState.identify.running) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = '正在经本机桥列清单，AI 判定方案与客户反馈…';
    box.appendChild(p);
    return;
  }
  if (qaState.identify.error) {
    const p = document.createElement('p');
    p.className = 'qa-err';
    p.textContent = `识别失败：${qaState.identify.error}`;
    box.appendChild(p);
    const again = hintP('修正工作目录或文件后可再次点击「识别」。');
    box.appendChild(again);
    return;
  }
  const r = qaState.identify.result;
  if (!r) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = '先在上方选择工作目录，再点「识别」——服务端经本机桥列清单，AI 判定哪份是方案、哪份是客户反馈（判不了会如实报错，不猜）。';
    box.appendChild(p);
    return;
  }
  box.appendChild(identRow('plan', '方案', r.plan));
  box.appendChild(identRow('feedback', '客户反馈', r.feedback));
  const others = Array.isArray(r.others) ? r.others : [];
  const meta = document.createElement('p');
  meta.className = 'hint';
  meta.textContent = `其余 ${others.length} 个文件不进答疑`
    + (others.length ? `：${others.map((o) => o.name || o.path).join('、')}` : '')
    + (r.truncatedList ? '（桥清单已截断）' : '');
  box.appendChild(meta);
}

async function onIdentify() {
  if (qaState.identify.running) return;
  if (qaState.bridge.status !== 'connected' || !qaState.bridge.selected) {
    toast('先连接本机桥并选择工作目录');
    return;
  }
  qaState.identify = { running: true, error: '', result: null };
  renderIdentify();
  try {
    const r = await fetchJson('/api/qa/identify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root: qaState.bridge.boundary }),
    });
    if (!r.ok || !r.data || !r.data.ok) {
      throw new Error((r.data && r.data.error) || `HTTP ${r.status}`);
    }
    qaState.identify.result = r.data;
    toast('识别完成：方案与客户反馈已锁定');
  } catch (e) {
    qaState.identify.error = e && e.message ? e.message : '网络错误';
  }
  qaState.identify.running = false;
  renderIdentify();
}

/* ---------- ③ 流式区（SSE） ---------- */

/* ---------- 流式秒表（工单 2026-11-25 小单）：开始即走、每秒刷新；
   暂停冻结；done 改显总耗时并保留；新一轮从 0 重走（与暂停=中止的现有语义一致）。 */
const qaWatch = { timer: null, startAt: 0, frozenMs: null };

function watchStart() {
  clearInterval(qaWatch.timer);
  qaWatch.frozenMs = null;
  qaWatch.startAt = Date.now();
  const tick = () => {
    const el = $('qaWatch');
    if (!el) return;
    el.textContent = `已用 ${Math.floor((Date.now() - qaWatch.startAt) / 1000)}s`;
    el.hidden = false;
  };
  qaWatch.timer = setInterval(tick, 1000);
  tick();
}

/* 冻结：停表并定格当前已用时长（暂停/出错/流异常关闭时）。 */
function watchFreeze() {
  if (qaWatch.frozenMs == null && qaWatch.startAt) {
    qaWatch.frozenMs = Date.now() - qaWatch.startAt;
  }
  clearInterval(qaWatch.timer);
  qaWatch.timer = null;
}

/* 完成：停表并改显总耗时（保留显示，不再走动）。 */
function watchDoneTotal() {
  const ms = qaWatch.frozenMs != null
    ? qaWatch.frozenMs
    : (qaWatch.startAt ? Date.now() - qaWatch.startAt : 0);
  clearInterval(qaWatch.timer);
  qaWatch.timer = null;
  qaWatch.frozenMs = ms;
  const el = $('qaWatch');
  if (el) {
    el.textContent = `总耗时 ${(ms / 1000).toFixed(1)}s`;
    el.hidden = false;
  }
}

/* 秒表标签注入（不改 index.html：挂在流式区卡头、生成按钮左侧）。 */
function injectWatch() {
  const gen = $('qaGenBtn');
  if (!gen || $('qaWatch')) return;
  const span = document.createElement('span');
  span.className = 'qa-watch';
  span.id = 'qaWatch';
  span.hidden = true;
  gen.parentNode.insertBefore(span, gen);
}

function resetStreamUI() {
  const steps = $('qaSteps');
  if (steps) steps.textContent = '';
  const thoughts = $('qaThoughts');
  if (thoughts) thoughts.textContent = '';
  const box = $('qaThoughtsBox');
  if (box) box.open = false;
  const err = $('qaStreamError');
  if (err) { err.hidden = true; err.textContent = ''; }
  setStreamStatus('生成中——步骤与思考会实时出现在这里。');
}

function setStreamStatus(text) {
  const el = $('qaStreamStatus');
  if (el) el.textContent = text;
}

function setStreamError(text) {
  const el = $('qaStreamError');
  if (el) {
    el.textContent = `生成失败：${text}`;
    el.hidden = false;
  }
  setStreamStatus('失败——可修正后重新生成。');
}

function addStepRow(ev) {
  const steps = $('qaSteps');
  if (!steps) return;
  const li = document.createElement('li');
  const name = document.createElement('span');
  name.textContent = `${ev.name || `步骤 ${ev.step}`}`;
  li.appendChild(name);
  const no = document.createElement('span');
  no.className = 'qa-step-detail';
  no.textContent = `（步骤 ${ev.step}/5）`;
  li.appendChild(no);
  steps.appendChild(li);
  steps.scrollTop = steps.scrollHeight;
}

function addThought(text) {
  const box = $('qaThoughtsBox');
  const list = $('qaThoughts');
  if (!box || !list) return;
  const p = document.createElement('p');
  p.className = 'qa-thought-line';
  p.textContent = text;
  list.appendChild(p);
  while (list.children.length > 200) list.removeChild(list.firstChild); // 防长跑爆内存
  box.open = true;
  list.scrollTop = list.scrollHeight;
}

function handleStreamEvent(ev) {
  if (!ev || typeof ev !== 'object') return;
  if (ev.type === 'step') addStepRow(ev);
  else if (ev.type === 'thought') addThought(ev.text || '');
  else if (ev.type === 'done') {
    watchDoneTotal();
    qaState.product = ev;
    renderProduct();
    setStreamStatus(`完成——耗时 ${(ev.ms / 1000).toFixed(1)}s。产物卡见下方。`);
    toast(`生成完成：批注 ${ev.annotationCount} 处 · 正文 ${ev.bodyCount} 处`);
  } else if (ev.type === 'error') {
    watchFreeze();
    setStreamError(ev.message || '未知错误');
  }
}

async function onGenerate() {
  if (qaState.stream.running) return;
  const id = qaState.identify.result;
  if (!id) {
    toast('先完成自动识别，再生成');
    return;
  }
  qaState.stream = { running: true, paused: false, controller: null, startedAt: Date.now() };
  qaState.product = null;
  renderProduct();
  resetStreamUI();
  watchStart(); // 秒表：新一轮从 0 起走
  renderStreamControls();

  const q = new URLSearchParams({ root: id.root, plan: id.plan.path, feedback: id.feedback.path });
  const ctrl = new AbortController();
  qaState.stream.controller = ctrl;
  try {
    const res = await fetch(`/api/qa/generate-stream?${q.toString()}`, {
      signal: ctrl.signal,
      cache: 'no-store',
      headers: { Accept: 'text/event-stream' },
    });
    if (!res.ok) {
      const j = await res.json().catch(() => null);
      throw new Error((j && j.error) || `HTTP ${res.status}`);
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        for (const line of chunk.split('\n')) {
          if (!line.startsWith('data:')) continue;
          let ev;
          try {
            ev = JSON.parse(line.slice(5).trim());
          } catch { continue; }
          handleStreamEvent(ev);
        }
      }
    }
  } catch (e) {
    if (e && e.name === 'AbortError') {
      setStreamStatus('已暂停——点「生成答疑 docx」可重新开始。');
    } else {
      watchFreeze();
      setStreamError(e && e.message ? e.message : '网络错误');
    }
  }
  watchFreeze(); // 兜底停表（done/暂停/出错路径已冻结时为无副作用空转）
  qaState.stream.running = false;
  qaState.stream.controller = null;
  renderStreamControls();
}

function onPause() {
  if (!qaState.stream.running || !qaState.stream.controller) return;
  qaState.stream.paused = true;
  watchFreeze(); // 暂停 → 秒表定格
  qaState.stream.controller.abort(); // 服务端在事件间隙感知断开，停止后续作答
}

function renderStreamControls() {
  const gen = $('qaGenBtn');
  const pause = $('qaPauseBtn');
  if (gen) {
    const hasIdentify = !!qaState.identify.result;
    gen.disabled = qaState.stream.running || !hasIdentify;
    gen.textContent = qaState.stream.running ? '生成中…' : '生成答疑 docx';
  }
  if (pause) pause.hidden = !qaState.stream.running;
}

/* ---------- ④ 产物卡 ---------- */
function renderProduct() {
  const box = $('qaProduct');
  if (!box) return;
  box.textContent = '';
  const p = qaState.product;
  if (!p) {
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = '生成完成后产物卡出现在这里（下载 + 再生成一次）。';
    box.appendChild(hint);
    renderStreamControls();
    return;
  }
  const name = document.createElement('p');
  name.className = 'qa-product-name';
  name.textContent = p.fileName || '答疑批注版.docx';
  box.appendChild(name);
  const meta = document.createElement('p');
  meta.className = 'qa-product-meta';
  meta.textContent =
    `批注提问 ${p.annotationCount ?? '?'} 处 · 正文问题 ${p.bodyCount ?? '?'} 处 · ` +
    `蓝色答复段 ${p.answerCount ?? '?'} · 答复批注 ${p.commentCount ?? '?'}（作者 ${p.commentAuthor || 'xx'}） · ` +
    `${fmtBytes(Number(p.bytes))} · 耗时 ${((Number(p.ms) || 0) / 1000).toFixed(1)}s`;
  box.appendChild(meta);
  const actions = document.createElement('div');
  actions.className = 'qa-product-actions';
  const a = document.createElement('a');
  a.className = 'btn primary sm';
  a.textContent = '下载答疑批注版';
  a.href = p.download || `/api/qa/file?path=${encodeURIComponent(p.docx || '')}`;
  a.download = p.fileName || '答疑批注版.docx';
  actions.appendChild(a);
  const regen = document.createElement('button');
  regen.type = 'button';
  regen.className = 'btn sm';
  regen.textContent = '再生成一次';
  regen.addEventListener('click', () => onGenerate());
  actions.appendChild(regen);
  box.appendChild(actions);
  renderStreamControls();
}

/* ---------- 汇总渲染 ---------- */
function renderQa() {
  renderBridge();
  renderIdentify();
  renderStreamControls();
  renderProduct();
}

/* ---------- 接线 ---------- */
function wire() {
  const qaNav = document.querySelector('.nav[data-nav="方案答疑"]');
  if (qaNav) qaNav.addEventListener('click', (e) => {
    e.preventDefault();
    switchView('qa');
  });
  const designNav = $('navDesign');
  if (designNav) designNav.addEventListener('click', (e) => {
    e.preventDefault();
    switchView('design');
  });
  const identifyBtn = $('qaIdentifyBtn');
  if (identifyBtn) identifyBtn.addEventListener('click', onIdentify);
  const genBtn = $('qaGenBtn');
  if (genBtn) genBtn.addEventListener('click', onGenerate);
  const pauseBtn = $('qaPauseBtn');
  if (pauseBtn) pauseBtn.addEventListener('click', onPause);
}

/* ---------- 启动 ---------- */
async function init() {
  if (typeof document === 'undefined') return;
  wire();
  injectBridgeUI();
  injectWatch(); // 流式秒表标签（工单 2026-11-25 小单）
  renderQa();
  probeBridge();
}

if (typeof document !== 'undefined') {
  init();
}
