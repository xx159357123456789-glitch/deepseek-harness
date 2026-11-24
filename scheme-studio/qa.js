/* 售前方案台 · 方案答疑 —— 独立前端视图（qa.js，零依赖原生 JS）
   导航「方案答疑」↔「方案设计」切换；每版三格：方案/用户反馈/答疑；
   「AI 生成」跑服务端答疑引擎 → 答疑批注版 docx + 判定表。
   会话恢复：sessionId 存 localStorage，刷新时 GET /api/qa/state 拉回。 */
'use strict';

const QA_SESSION_KEY = 'sqtl.scheme-studio.qaSession';

const qaState = {
  sessionId: null,
  rounds: {}, // { [n]: { plan:{fileName,path}, feedback:{...}, qa:{docx,verdicts...} } }
  running: {}, // { [n]: true } 生成中标记（内存态，不落盘）
  view: 'design', // 'design' | 'qa'
};

const $ = (id) => document.getElementById(id);

/* ---------- 会话 ---------- */
function newSessionId() {
  return `qa-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function saveSessionId() {
  try {
    localStorage.setItem(QA_SESSION_KEY, qaState.sessionId);
  } catch { /* 隐私模式等场景下静默 */ }
}

async function fetchJson(url, opts) {
  const res = await fetch(url, opts);
  let data = null;
  try {
    data = await res.json();
  } catch { /* 非 JSON 响应按 null 处理 */ }
  return { ok: res.ok, status: res.status, data };
}

/* 启动恢复：本地 sessionId → 服务端 state；丢了就找最近会话，再没有就开新会话。 */
async function restoreSession() {
  let sid = null;
  try {
    sid = localStorage.getItem(QA_SESSION_KEY);
  } catch { /* 无存储时每次新会话 */ }
  if (sid) {
    const r = await fetchJson(`/api/qa/state?sessionId=${encodeURIComponent(sid)}`);
    if (r.ok && r.data && r.data.rounds) {
      qaState.sessionId = sid;
      qaState.rounds = r.data.rounds;
      return;
    }
  }
  const last = await fetchJson('/api/qa/last-session');
  if (last.ok && last.data && last.data.sessionId) {
    const r2 = await fetchJson(`/api/qa/state?sessionId=${encodeURIComponent(last.data.sessionId)}`);
    if (r2.ok && r2.data && r2.data.rounds) {
      qaState.sessionId = last.data.sessionId;
      qaState.rounds = r2.data.rounds;
      saveSessionId();
      return;
    }
  }
  qaState.sessionId = newSessionId();
  saveSessionId();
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
  if (isQa) renderRounds();
}

/* ---------- 纯函数（渲染辅助） ---------- */
export function maxRound(rounds) {
  const keys = Object.keys(rounds || {}).map(Number).filter((n) => Number.isInteger(n) && n >= 1);
  return keys.length ? Math.max(...keys) : 0;
}

export function isEditable(round, rounds) {
  return round === maxRound(rounds);
}

export function roundOrder(rounds) {
  return Object.keys(rounds || {}).map(Number).filter((n) => Number.isInteger(n) && n >= 1).sort((a, b) => a - b);
}

/* 判定表摘要行：问句摘要（截断）+ 出口 + 簇。 */
export function verdictLine(v) {
  const q = String(v.question || '').replace(/\s+/g, ' ');
  const brief = q.length > 24 ? `${q.slice(0, 24)}…` : q;
  return `${v.seq}. [${v.exit === 'answered' ? '答复' : '转办'}] ${brief}（${v.cluster || '—'}）`;
}

/* ---------- 渲染 ---------- */
function supplementCell(round, list, editable) {
  const wrap = document.createElement('div');
  wrap.className = 'qa-cell qa-supplement-cell';
  const head = document.createElement('div');
  head.className = 'qa-cell-head';
  const b = document.createElement('b');
  b.textContent = '补充材料';
  head.appendChild(b);
  wrap.appendChild(head);

  const items = Array.isArray(list) ? list : [];
  const name = document.createElement('p');
  name.className = 'qa-file-name';
  name.textContent = items.length ? items.map((x) => x.fileName).join('、') : '未上传（文献 PDF / 其他材料，可多选）';
  wrap.appendChild(name);

  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.pdf,.docx,.txt,.md';
  input.multiple = true;
  input.hidden = true;
  input.dataset.round = String(round);
  input.dataset.kind = 'supplement';
  input.addEventListener('change', () => onUpload(input));
  wrap.appendChild(input);

  const btnRow = document.createElement('div');
  btnRow.className = 'qa-btn-row';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn sm';
  btn.textContent = items.length ? '添加材料' : '上传材料';
  btn.disabled = !editable;
  btn.addEventListener('click', () => input.click());
  btnRow.appendChild(btn);
  if (items.length) {
    const clr = document.createElement('button');
    clr.type = 'button';
    clr.className = 'btn sm';
    clr.textContent = '全部清除';
    clr.disabled = !editable;
    clr.addEventListener('click', () => onClear(round, 'supplement'));
    btnRow.appendChild(clr);
  }
  wrap.appendChild(btnRow);
  return wrap;
}

function fileCell(kind, label, info, editable, round) {
  const wrap = document.createElement('div');
  wrap.className = 'qa-cell';
  const head = document.createElement('div');
  head.className = 'qa-cell-head';
  const b = document.createElement('b');
  b.textContent = label;
  head.appendChild(b);
  wrap.appendChild(head);

  const name = document.createElement('p');
  name.className = 'qa-file-name';
  name.textContent = info && info.fileName ? info.fileName : '未上传';
  wrap.appendChild(name);

  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.docx';
  input.hidden = true;
  input.dataset.round = String(round);
  input.dataset.kind = kind;
  input.addEventListener('change', () => onUpload(input));
  wrap.appendChild(input);

  const btnRow = document.createElement('div');
  btnRow.className = 'qa-btn-row';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn sm';
  btn.textContent = info && info.fileName ? '替换' : '上传 .docx';
  btn.disabled = !editable;
  btn.addEventListener('click', () => input.click());
  btnRow.appendChild(btn);
  if (info && info.fileName) {
    const clr = document.createElement('button');
    clr.type = 'button';
    clr.className = 'btn sm';
    clr.textContent = '清除';
    clr.disabled = !editable;
    clr.addEventListener('click', () => onClear(round, kind));
    btnRow.appendChild(clr);
  }
  wrap.appendChild(btnRow);
  return wrap;
}

async function onClear(round, kind) {
  const clearNote = kind === 'feedback' ? '（该版已生成的答疑也会一并清除）' : '';
  if (!window.confirm(`清除第 ${round} 版的${kind === 'plan' ? '方案' : '用户反馈'}文件？${clearNote}`)) return;
  try {
    const r = await fetchJson('/api/qa/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: qaState.sessionId, round, kind }),
    });
    if (!r.ok) { toast(r.error || '清除失败'); return; }
    const sr = (r.data && r.data.rounds) || {};
    qaState.rounds = sr;
    renderRounds();
    toast(r.data.clearedQa ? '已清除（该版答疑一并清除）' : '已清除');
  } catch (e) {
    toast('清除失败：' + (e && e.message ? e.message : '网络错误'));
  }
}

function qaCell(round, info, editable, hasFeedback) {
  const wrap = document.createElement('div');
  wrap.className = 'qa-cell qa-answer-cell';
  const head = document.createElement('div');
  head.className = 'qa-cell-head';
  const b = document.createElement('b');
  b.textContent = '答疑';
  head.appendChild(b);
  wrap.appendChild(head);

  const qaFile = info && info.qa ? info.qa : null;
  const hasPlan = !!(info && info.plan && info.plan.fileName);
  const canAi = hasPlan && hasFeedback;

  if (qaState.running[round]) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'AI 生成中…（解析反馈 → 拆条 → 分诊 → 作答，可能需要一两分钟）';
    wrap.appendChild(p);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn ai sm';
    btn.textContent = 'AI 答疑中…';
    btn.disabled = true;
    wrap.appendChild(btn);
    return wrap;
  }

  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.docx';
  input.hidden = true;
  input.dataset.round = String(round);
  input.dataset.kind = 'qa';
  input.addEventListener('change', () => onUpload(input));
  wrap.appendChild(input);

  if (qaFile) {
    const name = document.createElement('p');
    name.className = 'qa-file-name';
    name.textContent = `${qaFile.source === 'uploaded' ? '已上传答疑' : 'AI 答疑'}：${qaFile.fileName || ''}`;
    wrap.appendChild(name);
    const a = document.createElement('a');
    a.className = 'btn primary sm';
    a.textContent = qaFile.source === 'uploaded' ? '下载答疑（上传版）' : '下载答疑批注版';
    a.href = `/api/qa/file?path=${encodeURIComponent(qaFile.path || '')}`;
    a.download = qaFile.fileName || '答疑.docx';
    wrap.appendChild(a);
    if (qaFile.source === 'ai') {
      const meta = document.createElement('p');
      meta.className = 'hint';
      meta.textContent = `答复 ${info.answerCount ?? '?'} 条 · 转办批注 ${info.commentCount ?? '?'} 条 · ${info.generatedAt || ''}`;
      wrap.appendChild(meta);
    }
  } else if (!hasFeedback) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = '空——先上传本版用户反馈。';
    wrap.appendChild(p);
  } else {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = '空——上传答疑，或点击「AI 答疑」自动生成。';
    wrap.appendChild(p);
  }

  const btnRow = document.createElement('div');
  btnRow.className = 'qa-btn-row';
  const upBtn = document.createElement('button');
  upBtn.type = 'button';
  upBtn.className = 'btn sm';
  upBtn.textContent = qaFile ? '替换答疑' : '上传答疑';
  upBtn.disabled = !editable;
  upBtn.addEventListener('click', () => input.click());
  btnRow.appendChild(upBtn);
  if (hasFeedback) {
    const ai = document.createElement('button');
    ai.type = 'button';
    ai.className = 'btn ai sm';
    ai.textContent = qaFile ? '重新 AI 答疑' : '✦ AI 答疑';
    ai.disabled = !editable || !canAi;
    if (!canAi) ai.title = hasPlan ? '还需上传用户反馈' : '还需上传方案';
    ai.addEventListener('click', () => onGenerate(round));
    btnRow.appendChild(ai);
  }
  if (qaFile && editable) {
    const clr = document.createElement('button');
    clr.type = 'button';
    clr.className = 'btn sm';
    clr.textContent = '清除';
    clr.addEventListener('click', () => onClear(round, 'qa'));
    btnRow.appendChild(clr);
  }
  wrap.appendChild(btnRow);

  if (!canAi && editable) {
    const miss = [];
    if (!hasPlan) miss.push('方案');
    if (!hasFeedback) miss.push('用户反馈');
    const p2 = document.createElement('p');
    p2.className = 'hint';
    p2.textContent = `AI 答疑前置：需先上传 ${miss.join(' 与 ')}。`;
    wrap.appendChild(p2);
  }
  // 判定表摘要（可展开）
  const det = document.createElement('details');
  det.className = 'qa-verdicts';
  const sum = document.createElement('summary');
  sum.textContent = '判定表摘要';
  det.appendChild(sum);
  const list = document.createElement('div');
  list.className = 'qa-verdict-list';
  list.textContent = '载入中…';
  det.appendChild(list);
  det.addEventListener('toggle', async () => {
    if (!det.open || list.dataset.loaded) return;
    const path = info && info.verdict && info.verdict.path;
    if (!path) {
      list.textContent = '（尚未生成）';
      list.dataset.loaded = '1';
      return;
    }
    const r = await fetchJson(`/api/qa/file?path=${encodeURIComponent(path)}`);
    const rows = (r.data && r.data.verdicts) || [];
    list.textContent = '';
    if (!rows.length) {
      list.textContent = '（判定表为空——反馈中未拆出问句）';
    }
    for (const v of rows) {
      const item = document.createElement('div');
      item.className = 'qa-verdict-item';
      item.innerHTML = '<div class="qa-verdict-line"></div><pre class="qa-verdict-body"></pre>';
      item.querySelector('.qa-verdict-line').textContent = verdictLine(v);
      item.querySelector('.qa-verdict-body').textContent =
        v.exit === 'answered' ? v.answerText || '' : v.commentText || '';
      item.querySelector('.qa-verdict-body').hidden = !(
        v.answerText || v.commentText
      );
      list.appendChild(item);
    }
    list.dataset.loaded = '1';
  });
  wrap.appendChild(det);
  return wrap;
}

function renderRounds() {
  const box = $('qaRounds');
  if (!box) return;
  box.innerHTML = '';
  const order = roundOrder(qaState.rounds);
  const rounds = order.length ? order : [1];
  $('qaRoundCount').textContent = `共 ${rounds.length} 版`;
  for (const n of rounds) {
    const editable = order.length === 0 ? n === 1 : isEditable(n, qaState.rounds);
    const info = qaState.rounds[n] || {};
    const card = document.createElement('div');
    card.className = 'method-block qa-round';
    const title = document.createElement('div');
    title.className = 'method-name';
    title.textContent = `第 ${n} 版${editable ? '（当前可编辑）' : '（历史只读）'}`;
    if (editable && order.length > 1) {
      const del = document.createElement('button');
      del.className = 'btn sm';
      del.textContent = '删除此版（回到上一版）';
      del.style.marginLeft = 'auto';
      del.addEventListener('click', () => onDeleteRound(n));
      title.appendChild(del);
    }
    card.appendChild(title);
    const grid = document.createElement('div');
    grid.className = 'qa-grid';
    grid.appendChild(supplementCell(n, info.supplements, editable));
    grid.appendChild(fileCell('plan', '方案（.docx）', info.plan, editable, n));
    grid.appendChild(fileCell('feedback', '用户反馈（.docx）', info.feedback, editable, n));
    grid.appendChild(qaCell(n, info.qa, editable, !!(info.feedback && info.feedback.fileName)));
    card.appendChild(grid);
    box.appendChild(card);
  }
  $('qaHint').textContent = order.length
    ? '上一版三格内容对下一版只读可见；「+ 添加下一版」开启新一轮。'
    : '第一版默认存在——先上传方案与用户反馈。';
  $('qaAddRound').disabled = false;
}

/* ---------- 动作 ---------- */
function readAsBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result || '');
      resolve(s.includes(',') ? s.slice(s.indexOf(',') + 1) : s);
    };
    r.onerror = () => reject(new Error('读取文件失败'));
    r.readAsDataURL(file);
  });
}

async function onUpload(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const round = Number(input.dataset.round);
  const kind = input.dataset.kind;
  try {
    if (input.dataset.kind === 'supplement' && input.multiple && input.files.length > 1) {
      let ok = 0;
      for (const f of Array.from(input.files)) {
        const b64 = await readAsBase64(f);
        const r = await fetchJson('/api/qa/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: qaState.sessionId, round, kind: 'supplement', fileName: f.name, base64: b64 }),
        });
        if (!(r.ok && r.data && r.data.ok)) throw new Error((f.name || '材料') + ' 上传失败');
        ok++;
      }
      toast('已上传 ' + ok + ' 份补充材料');
      return;
    }
    const base64 = await readAsBase64(file);
    const r = await fetchJson('/api/qa/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: qaState.sessionId,
        round,
        kind,
        fileName: file.name,
        base64,
      }),
    });
    if (!r.ok || !r.data || !r.data.ok) {
      throw new Error((r.data && r.data.error) || `HTTP ${r.status}`);
    }
    const info = qaState.rounds[round] || {};
    info[kind] = { fileName: file.name, path: r.data.file, bytes: r.data.bytes };
    qaState.rounds[round] = info;
    toast(`已上传：${file.name}`);
    renderRounds();
  } catch (err) {
    toast(`上传失败：${err.message}`);
  } finally {
    input.value = '';
  }
}

async function onGenerate(round) {
  if (qaState.running[round]) return;
  qaState.running[round] = true;
  renderRounds();
  try {
    const r = await fetchJson('/api/qa/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: qaState.sessionId, round }),
    });
    if (!r.ok || !r.data || !r.data.ok) {
      throw new Error((r.data && r.data.error) || `HTTP ${r.status}`);
    }
    const info = qaState.rounds[round] || {};
    info.qa = {
      docx: { path: r.data.docx, fileName: (r.data.docx || '').split('/').pop() },
      verdict: { path: r.data.verdict },
      answerCount: r.data.answerCount,
      commentCount: r.data.commentCount,
      generatedAt: new Date().toTimeString().slice(0, 8),
    };
    info.qa.source = 'ai';
    qaState.rounds[round] = info;
    toast(`AI 答疑完成：答复 ${r.data.answerCount} 条，转办 ${r.data.commentCount} 条`);
  } catch (err) {
    const note = $('qaConfigNote');
    if (note && String(err.message).includes('未配置密钥')) {
      note.textContent = '未配置密钥——请在 qa-engine/config.local.json 配置 LLM 密钥后重试。';
      note.hidden = false;
    }
    toast(`生成失败：${err.message}`);
  } finally {
    delete qaState.running[round];
    renderRounds();
  }
}

function addRound() {
  const n = maxRound(qaState.rounds) + 1;
  qaState.rounds[n] = {};
  saveSessionId();
  renderRounds();
  toast(`已添加第 ${n} 版`);
}

async function onDeleteRound(n) {
  if (qaState.running[n]) { toast('该版正在生成中，不能删除'); return; }
  if (!window.confirm(`删除第 ${n} 版？删除后回到上一版继续编辑。`)) return;
  const info = qaState.rounds[n] || {};
  const hasFiles = info.plan || info.feedback || info.qa;
  if (!hasFiles) {
    // 纯本地空轮次（刚点"+"还没传文件）：直接本地删除
    delete qaState.rounds[n];
    renderRounds();
    toast(`已删除第 ${n} 版，回到上一版`);
    return;
  }
  try {
    const r = await fetchJson('/api/qa/round-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: qaState.sessionId, round: n }),
    });
    if (!r.ok) { toast(r.error || '删除失败'); return; }
    delete qaState.rounds[n];
    renderRounds();
    toast(`已删除第 ${n} 版，回到上一版`);
  } catch (e) {
    toast('删除失败：' + (e && e.message ? e.message : '网络错误'));
  }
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
  const addBtn = $('qaAddRound');
  if (addBtn) addBtn.addEventListener('click', addRound);
  const newBtn = $('qaNewSession');
  if (newBtn) newBtn.addEventListener('click', () => {
    if (!window.confirm('开一个全新的答疑会话？当前会话仍保留在服务端，可通过恢复再次访问。')) return;
    try { localStorage.removeItem(QA_SESSION_KEY); } catch { /* 忽略 */ }
    qaState.sessionId = newSessionId();
    qaState.rounds = {};
    qaState.running = {};
    saveSessionId();
    renderRounds();
    toast('已开新会话——干净的第一版');
  });
}

/* ---------- 启动 ---------- */
async function init() {
  if (typeof document === 'undefined') return;
  wire();
  await restoreSession();
  renderRounds();
}

if (typeof document !== 'undefined') {
  init();
}
