/* mimic-original/console.js · 右侧代码控制台（R 代码/SQL/参数/日志 四页签）
   复刻原版几何：固定右侧 576px 全高，收起后 36px 细条；头部复制/下载；
   页签行右侧上下文标签（Step1=SQL 人群筛选，Step2–5=r_table1/r_survival/r_subgroup/r_sensitivity.R）。
   修正点（工单）：R 代码高亮按正常代码渲染，不显示转义后的 span 文本。 */

import { CONSOLE_TAB_CONTEXT } from './core.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/* 轻量语法高亮（打回工单缺陷 2 重写：token 流程，安全无泄漏）
   旧实现「先整体转义再对转义文本 replace」会把 span 标记泄漏进显示文本（mo-kw2">FALSE 残片）。
   新实现：先在原始代码上按行 token 化（注释/字符串/关键字/函数名/数字/普通文本），
   再对每个可见片段用 createElement + textContent 组装——全程不产生未转义的 HTML。 */
const SQL_KEYWORDS = ['SELECT','FROM','WHERE','JOIN','LEFT','RIGHT','INNER','OUTER','ON','AND','OR','NOT','IN','IS','NULL','AS','GROUP BY','ORDER BY','HAVING','DISTINCT','LIMIT','WITH','COUNT','BETWEEN','LIKE','EXISTS','CASE','WHEN','THEN','ELSE','END','ANY'];
const R_KEYWORDS = ['library','function','if','else','for','while','return','TRUE','FALSE','NULL','NA'];

/** 行级 token 化（纯函数，可 Node 测试）。无损不变量：tokens.map(t=>t.text).join('') === line。
    token: { text, cls? }，cls ∈ mo-cmt / mo-str / mo-num / mo-kw(SQL 关键字) / mo-kw2(R 关键字与函数名)。 */
export function tokenizeLine(line, lang) {
  if (lang !== 'sql' && lang !== 'r') return [{ text: line }];
  const tokens = [];
  const trimmed = line.trimStart();
  const cmtPrefix = lang === 'sql' ? '--' : '#';
  if (trimmed.startsWith(cmtPrefix)) {
    tokens.push({ text: line, cls: 'mo-cmt' });
    return tokens;
  }
  const quote = lang === 'sql' ? "'" : '"';
  const kwList = lang === 'sql' ? SQL_KEYWORDS : R_KEYWORDS;
  const kwCls = lang === 'sql' ? 'mo-kw' : 'mo-kw2';
  let buf = '';
  let i = 0;
  const flush = () => {
    if (buf) {
      tokens.push({ text: buf });
      buf = '';
    }
  };
  while (i < line.length) {
    const ch = line[i];
    if (ch === quote) {
      // 字符串字面量（吞闭引号；R 支持反斜杠转义）
      flush();
      let j = i + 1;
      while (j < line.length && line[j] !== quote) {
        if (lang === 'r' && line[j] === String.fromCharCode(92)) j++;
        j++;
      }
      if (j < line.length) j++;
      tokens.push({ text: line.slice(i, j), cls: 'mo-str' });
      i = j;
      continue;
    }
    if (lang === 'r' && ch === '#') {
      flush();
      tokens.push({ text: line.slice(i), cls: 'mo-cmt' });
      break;
    }
    if (lang === 'sql' && ch === '-' && line[i + 1] === '-') {
      flush();
      tokens.push({ text: line.slice(i), cls: 'mo-cmt' });
      break;
    }
    const rest = line.slice(i);
    const numMatch = rest.match(/^(\d+(?:\.\d+)?)/);
    if (numMatch) {
      flush();
      tokens.push({ text: numMatch[1], cls: 'mo-num' });
      i += numMatch[1].length;
      continue;
    }
    const wordMatch = rest.match(/^[A-Za-z_][A-Za-z0-9_.]*/);
    if (wordMatch) {
      const w = wordMatch[0];
      flush();
      const after = line.slice(i + w.length);
      const isCall = /^\s*\(/.test(after);
      if (kwList.includes(w)) tokens.push({ text: w, cls: kwCls });
      else if (isCall) tokens.push({ text: w, cls: 'mo-kw2' });
      else tokens.push({ text: w });
      i += w.length;
      continue;
    }
    buf += ch;
    i++;
  }
  flush();
  return tokens;
}

/** 整段代码 token 化（按行）；返回行数恒等于源行数 */
export function tokenizeCode(code, lang) {
  return String(code).split('\n').map((line) => tokenizeLine(line, lang));
}

/** 安全渲染：createElement + textContent 组装 token（打回工单禁止 innerHTML 路径） */
function renderTokens(lineEl, tokens) {
  for (const tok of tokens) {
    const span = document.createElement('span');
    if (tok.cls) span.className = tok.cls;
    span.textContent = tok.text;
    lineEl.appendChild(span);
  }
  if (!lineEl.childNodes.length) lineEl.appendChild(document.createTextNode(''));
}

/** 参数页：请求参数树（JSON，无患者数据；patient_ids 数组仅显示长度） */
export function displayParams(payload) {
  if (!payload || typeof payload !== 'object') return payload;
  const out = {};
  for (const [k, v] of Object.entries(payload)) {
    if (Array.isArray(v) && k.toLowerCase().includes('patient')) {
      out[k] = `<数组 长度 ${v.length}>`;
    } else if (Array.isArray(v) && v.length > 40) {
      out[k] = `<数组 长度 ${v.length}>`;
    } else {
      out[k] = v;
    }
  }
  return out;
}

/**
 * 挂载控制台。state.console 承载：tab/collapsed/snapshots{step:{code,sql,params,log}}/当前步。
 * 返回 { root, sync(state) }。
 */
export function mountConsole(state, { onToggleCollapse, onSelectTab } = {}) {
  const root = el('div', 'mo-console');
  const head = el('div', 'mo-console-head');
  const collapseBtn = el('button', 'mo-console-collapse', '');
  collapseBtn.type = 'button';
  const collapseSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  collapseSvg.setAttribute('viewBox', '0 0 24 24');
  collapseSvg.setAttribute('width', '12');
  collapseSvg.setAttribute('height', '12');
  collapseSvg.setAttribute('fill', 'none');
  collapseSvg.setAttribute('stroke', 'currentColor');
  collapseSvg.setAttribute('stroke-width', '2');
  const collapsePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  collapsePath.setAttribute('d', 'M15 18l-6-6 6-6');
  collapseSvg.appendChild(collapsePath);
  collapseBtn.appendChild(collapseSvg);
  const title = el('span', 'mo-console-title', '代码控制台');
  const stepBadge = el('span', 'mo-console-step', 'Step 1');
  const headLeft = el('div', 'mo-console-headleft');
  headLeft.appendChild(collapseBtn);
  headLeft.appendChild(title);
  headLeft.appendChild(stepBadge);
  const copyBtn = el('button', 'mo-console-mini', '复制');
  copyBtn.type = 'button';
  const dlBtn = el('button', 'mo-console-mini', '下载');
  dlBtn.type = 'button';
  const headRight = el('div', 'mo-console-headright');
  headRight.appendChild(copyBtn);
  headRight.appendChild(dlBtn);
  head.appendChild(headLeft);
  head.appendChild(headRight);

  const tabRow = el('div', 'mo-console-tabs');
  const tabsBox = el('div', 'mo-console-tabbtns');
  const ctxLabel = el('span', 'mo-console-ctx', '');
  const tabBtns = {};
  for (const t of [
    ['code', 'R 代码'],
    ['sql', 'SQL'],
    ['params', '参数'],
    ['log', '日志'],
  ]) {
    const b = el('button', 'mo-console-tab', t[1]);
    b.type = 'button';
    b.dataset.tab = t[0];
    b.addEventListener('click', () => {
      state.console.tab = t[0];
      if (onSelectTab) onSelectTab(t[0]);
      sync();
    });
    tabBtns[t[0]] = b;
    tabsBox.appendChild(b);
  }
  tabRow.appendChild(tabsBox);
  tabRow.appendChild(ctxLabel);

  const body = el('div', 'mo-console-body');
  const foot = el('div', 'mo-console-foot');
  const lineCount = el('span', '', '');
  const stamp = el('span', '', '');
  foot.appendChild(lineCount);
  foot.appendChild(stamp);

  root.appendChild(head);
  root.appendChild(tabRow);
  root.appendChild(body);
  root.appendChild(foot);

  copyBtn.addEventListener('click', () => {
    const txt = currentText();
    if (navigator.clipboard && txt) navigator.clipboard.writeText(txt).catch(() => {});
  });
  dlBtn.addEventListener('click', () => {
    const txt = currentText();
    if (!txt) return;
    const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `mimic-step${state.step}-${state.console.tab}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  collapseBtn.addEventListener('click', (e) => {
    // 打回工单缺陷 3：阻止冒泡——按钮一次物理点击只切换一次（头行监听不再重复触发）
    e.stopPropagation();
    setCollapsed(!state.console.collapsed);
  });
  // 原版：整个头行可点收起/展开（复制/下载按钮阻止冒泡）
  head.addEventListener('click', () => {
    setCollapsed(!state.console.collapsed);
  });
  copyBtn.addEventListener('click', (e) => e.stopPropagation());
  dlBtn.addEventListener('click', (e) => e.stopPropagation());

  /** 收起/展开：同步宿主宽度（打回工单缺陷 2——宿主不缩会继续拦截点击） */
  function setCollapsed(v) {
    state.console.collapsed = v;
    const host = root.parentElement;
    if (host) host.classList.toggle('collapsed', v);
    if (onToggleCollapse) onToggleCollapse(v);
    sync();
  }

  function snapshotOf(step) {
    return state.console.snapshots[step] || {};
  }
  /** code 字段字符串归一（D2 钉死）：历史写入可能是对象（如 code_snapshot 元数据）——渲染前统一取文本 */
  function normalizeCode(v) {
    if (typeof v === 'string') return v;
    if (v && typeof v.code === 'string') return v.code;
    if (v == null) return '';
    try { return JSON.stringify(v, null, 2); } catch { return String(v); }
  }
  function currentText() {
    const snap = snapshotOf(state.step);
    if (state.console.tab === 'code') return normalizeCode(snap.code);
    if (state.console.tab === 'sql') return snap.sql || '';
    if (state.console.tab === 'params') return JSON.stringify(displayParams(snap.params), null, 2) || '';
    return (snap.log || []).map((l) => `[${l.step}] ${l.message}`).join('\n');
  }

  function sync() {
    const c = state.console;
    root.classList.toggle('collapsed', c.collapsed);
    const host = root.parentElement;
    if (host) host.classList.toggle('collapsed', c.collapsed);
    stepBadge.textContent = `Step ${state.step}`;
    const ctx = CONSOLE_TAB_CONTEXT[state.step] || { name: '', file: '' };
    ctxLabel.textContent = ctx.name;
    for (const [key, btn] of Object.entries(tabBtns)) {
      btn.classList.toggle('on', c.tab === key);
    }
    const snap = snapshotOf(state.step);
    body.innerHTML = '';
    if (c.tab === 'code') {
      const code = normalizeCode(snap.code);
      if (!code) {
        body.appendChild(el('div', 'mo-console-empty', `等待 Step ${state.step} 执行...`));
        lineCount.textContent = '1 行';
      } else {
        const pre = el('pre', 'mo-console-code');
        const gutter = el('div', 'mo-console-gutter');
        const lines = code.split('\n');
        gutter.textContent = lines.map((_, i) => i + 1).join('\n');
        const codeBox = el('div', 'mo-console-codetext');
        for (const tokens of tokenizeCode(code, 'r')) {
          const lineEl = el('div', 'mo-console-line');
          renderTokens(lineEl, tokens);
          codeBox.appendChild(lineEl);
        }
        pre.appendChild(gutter);
        pre.appendChild(codeBox);
        body.appendChild(pre);
        lineCount.textContent = `${lines.length} 行`;
      }
    } else if (c.tab === 'sql') {
      const sql = snap.sql || '';
      if (!sql) {
        body.appendChild(el('div', 'mo-console-empty', '暂无 SQL 查询'));
        lineCount.textContent = '1 行';
      } else {
        const pre = el('pre', 'mo-console-code');
        const gutter = el('div', 'mo-console-gutter');
        const lines = sql.split('\n');
        gutter.textContent = lines.map((_, i) => i + 1).join('\n');
        const codeBox = el('div', 'mo-console-codetext');
        for (const tokens of tokenizeCode(sql, 'sql')) {
          const lineEl = el('div', 'mo-console-line');
          renderTokens(lineEl, tokens);
          codeBox.appendChild(lineEl);
        }
        pre.appendChild(gutter);
        pre.appendChild(codeBox);
        body.appendChild(pre);
        lineCount.textContent = `${lines.length} 行`;
      }
    } else if (c.tab === 'params') {
      const params = snap.params;
      if (!params) {
        body.appendChild(el('div', 'mo-console-empty', '暂无参数'));
        lineCount.textContent = '1 行';
      } else {
        const pre = el('pre', 'mo-console-code');
        pre.appendChild(el('div', 'mo-console-codetext', JSON.stringify(displayParams(params), null, 2)));
        body.appendChild(pre);
        lineCount.textContent = 'JSON';
      }
    } else {
      const log = snap.log || [];
      if (!log.length) {
        body.appendChild(el('div', 'mo-console-empty', '暂无日志'));
        lineCount.textContent = '1 行';
      } else {
        const box = el('div', 'mo-console-log');
        for (const entry of log) {
          const row = el('div', 'mo-console-logline');
          row.appendChild(el('span', 'mo-console-logts', entry.timestamp || ''));
          row.appendChild(el('span', 'mo-console-logstep', `[${entry.step}]`));
          row.appendChild(el('span', '', entry.message || ''));
          box.appendChild(row);
        }
        body.appendChild(box);
        lineCount.textContent = `${log.length} 条`;
      }
    }
    stamp.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  }

  sync();
  return { root, sync };
}

export default mountConsole;
