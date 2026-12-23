/* 售前方案台 · 方案答疑 —— 独立前端视图（qa.js，零依赖原生 JS）
   工单 2026-11-25：四段式——本机目录 → 自动识别 → 流式区（思考可折叠、可暂停）→ 产物卡。
   工单 2026-11-25（加固）：选择工作目录不许静默失败——未连接也显示按钮且点击给明文原因
   （桥未启动/端口不通/云端页面三分类）；弹层请求失败/空目录/越界各自明文；目录行与
   「进入」pointerdown+click 冗余绑定（幂等）+ 选中高亮。测试导出见文件末尾。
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
    list: null, // { items, truncated, count, maxDepth, maxEntries }
    listError: '',
    picker: { open: false, path: '', selected: '', loading: false, error: '' },
    failKind: '', // 断桥原因分类：refused（连接拒绝）/ timeout（无响应）/ badresp（非桥响应）（工单 2026-11-25）
    failDetail: '',
    offlineReason: '', // 未连接态点「选择工作目录」时给出的明文原因（工单 2026-11-25：不许静默失败）
  },
  runtime: { mode: 'bridge', pickerSupported: false }, // bridge | browser | fallback
  browser: {
    open: false,
    loading: false,
    error: '',
    rootName: '',
    path: '',
    entries: [],
    corpusId: '',
    sessionId: '',
    acceptedFiles: 0,
    acceptedBytes: 0,
    skippedFiles: 0,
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

/* 测试替身注入口（工单 2026-11-25 qa-pickdir）：globalThis.__QA_BRIDGE_BASE__ 可覆盖桥地址，
   测试据此指向假桥/死端口，不碰真桥。生产恒为 127.0.0.1:3181，页面不落盘、不读配置。 */
function bridgeBase() {
  return (typeof globalThis !== 'undefined' && globalThis.__QA_BRIDGE_BASE__) || BRIDGE_BASE;
}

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

/* 云端来源零安装走浏览器原生句柄；本机来源继续走 127.0.0.1:3181 桥。 */
function isLocalQaOrigin() {
  const host = (typeof location !== 'undefined' && location && location.hostname) || '';
  return host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '192.168.90.77';
}

function browserPickerSupported() {
  return typeof window !== 'undefined'
    && window.isSecureContext !== false
    && typeof window.showDirectoryPicker === 'function';
}

function qaRouteMode() {
  if (isLocalQaOrigin()) return 'bridge';
  return browserPickerSupported() ? 'browser' : 'fallback';
}

function newQaSessionId() {
  const rand = globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `qa${String(rand).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48)}`;
}

function browserCorpusReady() {
  return !!qaState.browser.corpusId && qaState.browser.acceptedFiles >= 2;
}

function qaActiveSource() {
  return qaState.runtime.mode === 'bridge' ? 'bridge' : 'corpus';
}

const browserHandleStack = [];
let qaFallbackInput = null;

function resetBrowserDirectory(clearCorpus = true) {
  browserHandleStack.length = 0;
  qaState.browser = {
    open: false,
    loading: false,
    error: '',
    rootName: '',
    path: '',
    entries: [],
    corpusId: clearCorpus ? '' : qaState.browser.corpusId,
    sessionId: qaState.browser.sessionId || newQaSessionId(),
    acceptedFiles: clearCorpus ? 0 : qaState.browser.acceptedFiles,
    acceptedBytes: clearCorpus ? 0 : qaState.browser.acceptedBytes,
    skippedFiles: clearCorpus ? 0 : qaState.browser.skippedFiles,
  };
  qaState.identify = { running: false, error: '', result: null };
  qaState.product = null;
}

function corpusSummary() {
  const b = qaState.browser;
  const parts = [`已入语料 ${b.acceptedFiles} 个文件 · ${fmtBytes(b.acceptedBytes)}`];
  if (b.skippedFiles) parts.push(`已跳过 ${b.skippedFiles} 个不支持文件`);
  return parts.join(' · ');
}

function ensureFallbackInput() {
  if (qaFallbackInput) return qaFallbackInput;
  qaFallbackInput = document.createElement('input');
  qaFallbackInput.type = 'file';
  qaFallbackInput.multiple = true;
  qaFallbackInput.accept = '.docx,.txt,.md';
  qaFallbackInput.hidden = true;
  qaFallbackInput.addEventListener('change', async () => {
    const files = [...(qaFallbackInput.files || [])];
    qaFallbackInput.value = '';
    for (const file of files) await addFileToCorpus(file, file.name);
  });
  document.body.appendChild(qaFallbackInput);
  return qaFallbackInput;
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(out);
}

async function resolveCorpusFile(entry) {
  if (entry && typeof entry.getFile === 'function') {
    return entry.getFile();
  }
  return entry;
}

function corpusReadErrorText(err) {
  if (err && err.name === 'NotAllowedError') return '权限被拒：请在浏览器允许读取该文件';
  if (err && err.name === 'NotFoundError') return '文件不存在或已被移动，请重新选择文件夹';
  if (err && err.name === 'NotReadableError') {
    return `文件不可读：${err.message || '浏览器无法读取该文件'}`;
  }
  return `文件不可读：${err && err.message ? err.message : '未知错误'}`;
}

async function readFileForCorpus(entry, path) {
  const file = await resolveCorpusFile(entry);
  if (!file || typeof file.arrayBuffer !== 'function' || typeof file.text !== 'function') {
    throw new Error('浏览器未返回可读文件');
  }
  if (/\.docx$/i.test(path)) {
    return { base64: arrayBufferToBase64(await file.arrayBuffer()) };
  }
  return { text: await file.text() };
}

async function addFileToCorpus(file, path) {
  const b = qaState.browser;
  if (!/\.(docx|txt|md)$/i.test(path)) {
    b.skippedFiles += 1;
    toast(`已跳过「${path}」：暂不支持该格式（仅 .docx / .txt / .md）`);
    renderBridge();
    return null;
  }
  b.loading = true;
  renderBridge();
  try {
    const payload = await readFileForCorpus(file, path);
    if (!b.sessionId) b.sessionId = newQaSessionId();
    const res = await fetchJson('/api/qa/corpus', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: b.sessionId,
        corpusId: b.corpusId,
        rootName: b.rootName || '浏览器目录',
        fileName: path.split('/').pop(),
        path,
        ...payload,
      }),
    });
    if (!res.ok || !res.data || res.data.ok !== true) {
      const reason = (res.data && res.data.error) || `HTTP ${res.status}`;
      b.skippedFiles += 1;
      toast(`「${path}」未加入语料：${reason}`);
      return null;
    }
    b.corpusId = res.data.corpusId;
    b.acceptedFiles = res.data.totalFiles;
    b.acceptedBytes = res.data.totalBytes;
    toast(`已加入语料：${path}`);
    return res.data;
  } catch (err) {
    if (!(err && err.name === 'AbortError')) {
      toast(`「${path}」读取失败：${corpusReadErrorText(err)}`);
    }
    return null;
  } finally {
    b.loading = false;
    renderBridgeAndDependents();
  }
}

async function listBrowserEntries(handle, prefix = '') {
  const rows = [];
  for await (const [name, child] of handle.entries()) {
    const kind = child.kind === 'directory' ? 'dir' : 'file';
    rows.push({
      kind,
      name,
      path: prefix ? `${prefix}/${name}` : name,
      size: kind === 'file' && Number.isFinite(child.size) ? child.size : undefined,
      handle: child,
    });
  }
  rows.sort((a, b) => (
    a.kind !== b.kind ? (a.kind === 'dir' ? -1 : 1) : a.name.localeCompare(b.name, 'zh-Hans-CN')
  ));
  return rows;
}

async function adoptBrowserDirectory(handle) {
  if (handle.requestPermission) {
    const state = await handle.requestPermission({ mode: 'read' });
    if (state === 'denied') throw Object.assign(new Error('权限被拒'), { name: 'NotAllowedError' });
  }
  resetBrowserDirectory(true);
  browserHandleStack.push(handle);
  qaState.browser.rootName = handle.name || '浏览器目录';
  qaState.browser.open = true;
  qaState.browser.loading = true;
  qaState.browser.entries = await listBrowserEntries(handle);
  qaState.browser.loading = false;
  renderBridgeAndDependents();
}

async function enterBrowserDirectory(name) {
  const b = qaState.browser;
  const current = browserHandleStack[browserHandleStack.length - 1];
  if (!current) return;
  b.loading = true;
  b.error = '';
  renderBridge();
  try {
    const handle = await current.getDirectoryHandle(name, { mode: 'read' });
    browserHandleStack.push(handle);
    b.entries = await listBrowserEntries(handle, b.path ? `${b.path}/${name}` : name);
    b.path = b.path ? `${b.path}/${name}` : name;
  } catch (err) {
    b.error = err && err.name === 'NotAllowedError'
      ? '权限被拒：请在浏览器允许读取该文件夹后重试'
      : `目录不可读：${err && err.message ? err.message : '未知错误'}`;
  } finally {
    b.loading = false;
    renderBridgeAndDependents();
  }
}

function enterBrowserPath(path) {
  const depth = path ? path.split('/').length : 0;
  browserHandleStack.length = depth + 1;
  qaState.browser.path = path;
  qaState.browser.loading = true;
  renderBridge();
  const handle = browserHandleStack[depth];
  if (!handle) {
    qaState.browser.loading = false;
    qaState.browser.error = '目录句柄已失效，请重新选择文件夹';
    renderBridge();
    return;
  }
  listBrowserEntries(handle, path).then((entries) => {
    qaState.browser.entries = entries;
  }).catch((err) => {
    qaState.browser.error = err && err.message ? err.message : '目录不可读';
  }).finally(() => {
    qaState.browser.loading = false;
    renderBridgeAndDependents();
  });
}

async function openBrowserPickerFromUserGesture() {
  const picker = window.showDirectoryPicker.bind(window);
  qaState.browser.open = true;
  qaState.browser.loading = true;
  renderBridge();
  try {
    await adoptBrowserDirectory(await picker({ mode: 'read' }));
  } catch (err) {
    qaState.browser.loading = false;
    if (err && err.name === 'AbortError') {
      qaState.browser.open = false;
      renderBridge();
      return;
    }
    qaState.browser.error = err && err.name === 'NotAllowedError'
      ? '权限被拒：请在浏览器允许读取所选文件夹'
      : `无法读取文件夹：${err && err.message ? err.message : '未知错误'}`;
    renderBridge();
  }
}

function openFallbackPicker() {
  qaState.runtime.mode = 'fallback';
  qaState.browser.open = true;
  qaState.browser.error = '';
  qaState.browser.loading = false;
  renderBridge();
  ensureFallbackInput().click();
  toast('当前浏览器不支持选择文件夹，请直接上传文件');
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
  const res = await fetch(`${bridgeBase()}/bridge/list`, { cache: 'no-store' });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok !== true || (!Array.isArray(data.items) && !Array.isArray(data.tree))) {
    throw new Error(`清单读取失败（HTTP ${res.status}）`);
  }
  const items = normalizeBridgeItems(data);
  qaState.bridge.list = {
    items,
    truncated: !!data.truncated,
    count: Number(data.count) || items.length,
    maxDepth: Number(data.maxDepth) || 0,
    maxEntries: Number(data.maxEntries) || 0,
  };
  qaState.bridge.listError = '';
  return qaState.bridge.list;
}

async function probeBridge() {
  qaState.bridge.status = 'probing';
  qaState.bridge.offlineReason = ''; // 旧原因随新一轮探测作废
  renderBridge();
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), BRIDGE_PROBE_TIMEOUT_MS) : null;
  try {
    const res = await fetch(`${bridgeBase()}/bridge/status`, {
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
    qaState.bridge.failKind = '';
    qaState.bridge.failDetail = '';
    if (rootChanged) resetBridgeBoundary();
  } catch (e) {
    qaState.bridge.status = 'offline';
    const msg = e && e.message ? String(e.message) : '';
    qaState.bridge.failKind = e && e.name === 'AbortError'
      ? 'timeout'
      : /^HTTP \d+/.test(msg) ? 'badresp' : 'refused';
    qaState.bridge.failDetail = msg;
  } finally {
    if (timer) clearTimeout(timer);
  }
  renderBridgeAndDependents();
}

/* 断桥明文原因（工单 2026-11-25：未连接点「选择工作目录」不许静默失败）。
   三类原因：桥未启动（连接被拒）/ 端口不通（超时无响应或被占用）/ 页面来自云端（浏览器禁止访问本机桥）。 */
function computeBridgeOfflineReason() {
  const b = qaState.bridge;
  const base = bridgeBase();
  const host = (typeof location !== 'undefined' && location && location.hostname) || '';
  const pageLocal = host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '192.168.90.77';
  if (b.status === 'probing') return `正在探测本机桥（${base}），请稍候再点一次。`;
  if (b.status === 'connected') return '';
  if (!pageLocal) {
    return `页面来自云端/其它地址（${host}），浏览器不允许它直接访问本机桥 ${base}；请在本机浏览器打开 http://127.0.0.1:8143 后再使用「选择工作目录」。`;
  }
  if (b.failKind === 'timeout') {
    return `端口不通：${base} 探测 ${BRIDGE_PROBE_TIMEOUT_MS / 1000} 秒无响应（桥可能挂起或被防火墙拦截）。可重启桥：node local-bridge/bridge.mjs --dir <工作目录>，然后点「选择工作目录」重试。`;
  }
  if (b.failKind === 'badresp') {
    return `端口被其它程序占用：${base} 有响应但不是本机桥（${b.failDetail || '响应异常'}）。请检查端口占用并重启本机桥。`;
  }
  return `本机桥未启动：${base} 连接被拒绝。请在本机执行 node local-bridge/bridge.mjs --dir <工作目录> 启动桥，然后点「选择工作目录」重试。`;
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
  if (qaState.runtime.mode !== 'bridge') {
    badge.className = 'lb-badge lb-on';
    badge.textContent = `浏览器目录 · ${qaState.browser.rootName || '未选择'}`;
    badge.title = '浏览器原生只读目录；文件仅按需读入内存语料';
    badge.onclick = null;
    if (where) where.textContent = qaState.browser.rootName ? corpusSummary() : '尚未选择文件夹';
    if (pick) {
      pick.hidden = false;
      pick.textContent = qaState.browser.rootName ? '更换文件夹' : '选择工作目录';
      pick.disabled = qaState.browser.loading;
    }
    const reason = $('lbOfflineReason');
    if (reason) reason.hidden = true;
    return;
  }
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
        ? `正在探测 ${bridgeBase()} …`
        : '桥未运行：点「选择工作目录」可查看明文原因；或在本机执行 node local-bridge/bridge.mjs --dir <路径> 后点击徽标重试。';
  }
  if (pick) {
    // 工单 2026-11-25：按钮不再靠 connected 才显示——未连接也显示，点下去直接给明文原因。
    pick.hidden = false;
    pick.textContent = b.selected ? '更换工作目录' : '选择工作目录';
    pick.disabled = b.picker.open;
  }
  const reason = $('lbOfflineReason');
  if (reason) {
    reason.hidden = !b.offlineReason;
    if (b.offlineReason) reason.textContent = b.offlineReason;
  }
}

function renderBridgeBoundary() {
  const box = $('lbBoundary');
  if (!box) return;
  if (qaState.runtime.mode !== 'bridge') {
    const browserSelected = !!qaState.browser.rootName;
    box.hidden = !browserSelected;
    if (!browserSelected) return;
    const pathEl = $('lbBoundPath');
    if (pathEl) pathEl.textContent = qaState.browser.rootName;
    const filesEl = $('lbBoundFiles');
    if (filesEl) {
      filesEl.textContent = corpusSummary();
      filesEl.title = '仅 .docx / .txt / .md 会进入内存语料；其它类型跳过';
    }
    return;
  }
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

/* 弹层空态明文（工单 2026-11-25：请求失败/目录为空/越界三种情况各自明文提示，不允许空白弹层）。
   真空目录必须带原话「此目录下没有可列条目」；越界分深度上限与条数上限两种口径。
   越界判定先于「不在清单」判定：清单被截断/深度截断时，越界路径本就不会出现在 items 里。 */
function pickerEmptyNote(path) {
  const segs = String(path || '').split('/').filter(Boolean);
  const list = qaState.bridge.list;
  if (!segs.length) {
    return '（根目录下没有子目录；可直接使用根目录，或把资料放进桥根目录后点「更换工作目录」重选）';
  }
  if (list && list.maxDepth > 0 && segs.length >= list.maxDepth) {
    return `越界提示：此目录已到桥清单深度上限（最多 ${list.maxDepth} 层），它的子条目不会出现在清单里；可点上方路径返回上层选择。`;
  }
  if (list && list.truncated) {
    return `越界提示：桥清单已达条数上限（${list.maxEntries || 500} 条），此目录的子条目可能未列入清单；可点上方路径返回上层选择。`;
  }
  const known = !!(list && list.items.some((it) => it && it.kind === 'dir' && it.path === path));
  if (!known) {
    return '此目录不在桥清单内（可能已被移动、删除或来自旧清单）；可点上方路径返回上层。';
  }
  return '此目录下没有可列条目（空目录）；可点上方路径返回上层，或直接使用根目录。';
}

function renderBridgePicker() {
  const box = $('lbPicker');
  if (!box) return;
  if (qaState.runtime.mode !== 'bridge') {
    const b = qaState.browser;
    box.hidden = !b.open;
    if (!b.open) return;
    const crumbs = $('lbCrumbs');
    if (crumbs) {
      crumbs.textContent = '';
      if (qaState.runtime.mode === 'browser' && b.rootName) {
        const segs = [{ label: b.rootName, path: '' }];
        let acc = '';
        for (const seg of b.path ? b.path.split('/') : []) {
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
          btn.className = `lb-crumb${seg.path === b.path ? ' current' : ''}`;
          btn.textContent = seg.label;
          btn.addEventListener('click', () => enterBrowserPath(seg.path));
          crumbs.appendChild(btn);
        });
      }
    }
    const dirsEl = $('lbDirs');
    if (dirsEl) {
      dirsEl.textContent = '';
      if (qaState.runtime.mode === 'fallback') {
        dirsEl.appendChild(hintP('当前浏览器不支持选择文件夹，请直接上传文件。'));
      } else if (b.loading) {
        dirsEl.appendChild(hintP('目录加载中…（只读取当前一层，不扫描大文件夹）'));
      } else if (b.error) {
        const err = hintP(`目录读取失败：${b.error}`);
        err.classList.add('lb-err');
        dirsEl.appendChild(err);
      } else {
        for (const entry of b.entries) {
          const row = document.createElement('div');
          row.className = `lb-dir-row ${entry.kind === 'dir' ? 'lb-browser-dir' : 'lb-file-row'}`;
          const name = document.createElement('span');
          name.className = 'lb-dir-name';
          name.textContent = entry.name;
          name.title = entry.path;
          row.appendChild(name);
          const meta = document.createElement('span');
          meta.className = 'hint';
          meta.textContent = entry.kind === 'dir' ? '文件夹' : fmtBytes(entry.size);
          row.appendChild(meta);
          if (entry.kind === 'dir') {
            const enter = document.createElement('button');
            enter.type = 'button';
            enter.className = 'lb-enter';
            enter.textContent = '进入';
            enter.addEventListener('click', (e) => {
              e.stopPropagation();
              enterBrowserDirectory(entry.name);
            });
            row.appendChild(enter);
          } else {
            const add = document.createElement('button');
            add.type = 'button';
            add.className = 'lb-enter lb-add';
            add.textContent = '加入语料';
            add.disabled = !/\.(docx|txt|md)$/i.test(entry.name) || b.loading;
            add.addEventListener('click', (e) => {
              e.stopPropagation();
              addFileToCorpus(entry.handle, entry.path);
            });
            row.appendChild(add);
          }
          dirsEl.appendChild(row);
        }
        if (!b.entries.length) dirsEl.appendChild(hintP('此目录下没有可列条目。'));
      }
    }
    const useBtn = $('lbUseBtn');
    if (useBtn) {
      useBtn.textContent = '重新选择文件夹';
      useBtn.disabled = b.loading;
    }
    const hint = $('lbPickerHint');
    if (hint) hint.textContent = `${b.rootName || '未选择文件夹'} · ${corpusSummary()} · 文件内容仅在浏览器读取后进内存语料`;
    return;
  }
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
        dirsEl.appendChild(hintP(pickerEmptyNote(p.path)));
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

/* 「选择工作目录」点击入口（工单 2026-11-25）：未连接不再静默——直接给出明文原因；
   已连接才展开弹层。原因写入状态由 renderBridge 持久渲染（截图/目验可采证）。 */
async function onPickBtnClick() {
  qaState.runtime.mode = qaRouteMode();
  if (qaState.runtime.mode === 'browser') {
    await openBrowserPickerFromUserGesture();
    return;
  }
  if (qaState.runtime.mode === 'fallback') {
    openFallbackPicker();
    return;
  }
  if (qaState.bridge.status !== 'connected') {
    qaState.bridge.offlineReason = computeBridgeOfflineReason();
    renderBridge();
    return;
  }
  qaState.bridge.offlineReason = '';
  openPicker();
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
  if (qaState.runtime.mode === 'bridge') {
    resetBridgeBoundary(true);
    renderBridgeAndDependents();
    toast('已断开当前工作目录（本机桥连接保留）');
    return;
  }
  resetBrowserDirectory(true);
  qaState.browser.open = true;
  renderBridgeAndDependents();
  toast('已清空浏览器内存语料，可重新选择文件夹');
}

function onPickerUseClick() {
  if (qaState.runtime.mode === 'bridge') return usePickerDir();
  if (qaState.runtime.mode === 'fallback') return ensureFallbackInput().click();
  return openBrowserPickerFromUserGesture();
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
    '  <button type="button" class="btn sm" id="lbPickBtn">选择工作目录</button>',
    '</div>',
    '<div class="lb-offline-reason" id="lbOfflineReason" hidden></div>',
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
  if (pick) pick.addEventListener('click', onPickBtnClick);
  const use = $('lbUseBtn');
  if (use) use.addEventListener('click', onPickerUseClick);
  const cancel = $('lbCancelBtn');
  if (cancel) cancel.addEventListener('click', () => {
    if (qaState.runtime.mode === 'bridge') qaState.bridge.picker.open = false;
    else qaState.browser.open = false;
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
    const sourceReady = qaState.runtime.mode === 'bridge'
      ? qaState.bridge.status === 'connected' && qaState.bridge.selected
      : browserCorpusReady();
    btn.disabled = qaState.identify.running || !sourceReady;
    btn.textContent = qaState.identify.running ? '识别中…' : '识别方案与反馈';
  }
  renderStreamControls(); // 识别结果变化 → 生成按钮可用态联动
  box.textContent = '';
  if (qaState.identify.running) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = qaActiveSource() === 'corpus'
      ? '正在用浏览器内存语料判定方案与客户反馈…'
      : '正在经本机桥列清单，AI 判定方案与客户反馈…';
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
    p.textContent = qaActiveSource() === 'corpus'
      ? '先在页内浏览并加入至少两份 docx（方案与客户反馈），再点「识别」——AI 按内存语料判定，判不了会如实报错，不猜。'
      : '先在上方选择工作目录，再点「识别」——服务端经本机桥列清单，AI 判定哪份是方案、哪份是客户反馈（判不了会如实报错，不猜）。';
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
  const isCorpus = qaActiveSource() === 'corpus';
  if (isCorpus && !browserCorpusReady()) {
    toast('先加入方案与客户反馈两份 docx');
    return;
  }
  if (!isCorpus && (qaState.bridge.status !== 'connected' || !qaState.bridge.selected)) {
    toast('先连接本机桥并选择工作目录');
    return;
  }
  qaState.identify = { running: true, error: '', result: null };
  renderIdentify();
  try {
    const r = await fetchJson('/api/qa/identify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(isCorpus
        ? { sessionId: qaState.browser.sessionId, corpusId: qaState.browser.corpusId }
        : { root: qaState.bridge.boundary }),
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

function qaGenerateUrl(id) {
  const q = new URLSearchParams({
    root: id.root || '',
    plan: id.plan.path,
    feedback: id.feedback.path,
  });
  if (id.source === 'corpus') {
    q.set('sessionId', id.sessionId || qaState.browser.sessionId);
    q.set('corpusId', id.corpusId || qaState.browser.corpusId);
  }
  return `/api/qa/generate-stream?${q.toString()}`;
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

  const ctrl = new AbortController();
  qaState.stream.controller = ctrl;
  try {
    const res = await fetch(qaGenerateUrl(id), {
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
  qaState.runtime.pickerSupported = browserPickerSupported();
  qaState.runtime.mode = qaRouteMode();
  wire();
  injectBridgeUI();
  injectWatch(); // 流式秒表标签（工单 2026-11-25 小单）
  renderQa();
  if (qaState.runtime.mode === 'bridge') probeBridge();
}

if (typeof document !== 'undefined') {
  init();
}

/* ---------- 测试导出（tests/qa-pickdir.spec.mjs 用 jsdom 替身驱动；浏览器侧无副作用） ---------- */
export {
  qaState,
  BRIDGE_BASE,
  bridgeBase,
  renderBridge,
  renderBridgeBar,
  renderBridgePicker,
  probeBridge,
  openPicker,
  onPickBtnClick,
  refreshPicker,
  usePickerDir,
  loadBridgeList,
  computeBridgeOfflineReason,
  pickerEmptyNote,
  filesUnderBoundary,
  boundaryFullPath,
  normalizeRel,
  bindRowSelect,
  qaRouteMode,
  isLocalQaOrigin,
  browserPickerSupported,
  browserCorpusReady,
  addFileToCorpus,
  enterBrowserDirectory,
  enterBrowserPath,
  listBrowserEntries,
  openBrowserPickerFromUserGesture,
  openFallbackPicker,
  qaGenerateUrl,
  qaActiveSource,
};
