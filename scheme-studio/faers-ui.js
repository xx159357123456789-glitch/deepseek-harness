/* DS-FAERS-UI · FAERS 药物安全模块 UI 渲染（零依赖 DOM；示例数据标注） */

import {
  QUERY_TYPES,
  mockResolveDrug,
  mockSignalTable,
  rowsToCsv,
  normalizeFaersRows, // A2 最小接线（工单 2026-11-25 sqtl-faers-original-ui）：原版调用了本函数但原文件未定义（真库成功路径必抛错落示例）——补导入即按原设计意图工作
} from './faers.js';

export function createFaersState() {
  return {
    drugInput: '',
    groups: null, // 通用名/商品名分组（mockResolveDrug）
    selectedDrugs: [],
    activeQuery: 'pt',
    result: null,
  };
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/* 药物分组卡片（通用名/商品名，全选/折叠/逐条勾选——旧版 DrugGroupCard 交互）。 */
function renderDrugGroups(root, state, rerender) {
  root.innerHTML = '';
  if (!state.groups) {
    root.appendChild(el('p', 'tip', '输入药物名后点「匹配药物」生成候选分组（示例数据）。'));
    return;
  }
  state.groups.forEach((group, gi) => {
    const card = el('div', 'faers-group ' + (group.type === 'generic' ? 'generic' : 'brand'));
    const head = el('div', 'faers-group-head');
    const badge = el('span', 'faers-badge', group.type === 'generic' ? '通用名' : '商品名');
    head.appendChild(badge);
    head.appendChild(el('span', 'faers-group-name', group.searchTerm));
    const selCount = group.items.filter((it) => state.selectedDrugs.includes(it.en)).length;
    head.appendChild(el('span', 'faers-count', `(${group.items.length} 项, ${selCount} 已选)`));
    const allBtn = el('button', 'btn sm', '全选/全不选');
    allBtn.type = 'button';
    allBtn.addEventListener('click', () => {
      const allEn = group.items.map((it) => it.en);
      const allSel = allEn.every((en) => state.selectedDrugs.includes(en));
      if (allSel) state.selectedDrugs = state.selectedDrugs.filter((x) => !allEn.includes(x));
      else state.selectedDrugs = [...new Set([...state.selectedDrugs, ...allEn])];
      rerender();
    });
    head.appendChild(allBtn);
    card.appendChild(head);
    const list = el('div', 'faers-items');
    for (const it of group.items.slice(0, 8)) {
      const line = el('label', 'faers-item');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = state.selectedDrugs.includes(it.en);
      cb.addEventListener('change', () => {
        state.selectedDrugs = cb.checked
          ? [...new Set([...state.selectedDrugs, it.en])]
          : state.selectedDrugs.filter((x) => x !== it.en);
        rerender();
      });
      line.appendChild(cb);
      line.appendChild(el('span', 'faers-en', it.en));
      line.appendChild(el('span', 'faers-zh', it.zh));
      list.appendChild(line);
    }
    card.appendChild(list);
    root.appendChild(card);
  });
  void gi;
}

/* 主渲染：表单（药物+查询类型）+ 分组 + 结果表 + CSV 导出。 */
export function renderFaers(root, state) {
  const rerender = () => renderFaers(root, state);
  root.innerHTML = '';

  // 表单：药物输入 + 匹配按钮
  const sec1 = el('div', 'mimic-sec');
  sec1.appendChild(el('h3', 'mimic-h3', '药物与不良事件查询 *'));
  const row = el('div', 'mimic-row');
  const input = el('input', 'mimic-input');
  input.placeholder = '输入药物名（示例：aspirin、布洛芬）';
  input.value = state.drugInput;
  input.addEventListener('input', () => { state.drugInput = input.value; });
  row.appendChild(input);
  const matchBtn = el('button', 'btn sm', '匹配药物');
  matchBtn.type = 'button';
  matchBtn.addEventListener('click', () => {
    if (!state.drugInput.trim()) {
      alert('请输入药物名');
      return;
    }
    const r = mockResolveDrug(state.drugInput.trim());
    state.groups = r.groups;
    state.selectedDrugs = [...new Set(r.groups.flatMap((g) => g.items.map((it) => it.en)))]; // 默认全选
    rerender();
  });
  row.appendChild(matchBtn);
  sec1.appendChild(row);
  // 查询类型七选
  sec1.appendChild(el('h3', 'mimic-h3', '查询类型'));
  const qtGrid = el('div', 'mimic-gridflex');
  for (const q of QUERY_TYPES) {
    const card = el('button', 'mimic-card sm' + (state.activeQuery === q.id ? ' on' : ''));
    card.type = 'button';
    card.appendChild(el('div', 'mimic-card-t', q.label));
    card.addEventListener('click', () => {
      state.activeQuery = q.id;
      rerender();
    });
    qtGrid.appendChild(card);
  }
  sec1.appendChild(qtGrid);
  root.appendChild(sec1);

  // 药物分组（勾选）
  const secGroups = el('div', 'mimic-sec');
  secGroups.appendChild(el('h3', 'mimic-h3', '药物分组（默认全选，可逐条勾选）'));
  const groupsBox = el('div');
  secGroups.appendChild(groupsBox);
  root.appendChild(secGroups);

  // 执行查询（真数据优先，后端不可达回落示例）+ CSV 导出
  const sec2 = el('div', 'mimic-sec');
  sec2.appendChild(el('h3', 'mimic-h3', '查询结果（DS-FAERS 真数据接入）'));
  const runBtn = el('button', 'btn sm', '执行查询（FAERS 库）');
  runBtn.type = 'button';
  const csvBtn = el('button', 'btn sm', '导出 CSV');
  csvBtn.type = 'button';
  const sourceEl = el('p', 'tip', '数据来源：首次执行后在此标注（真实/示例回落）');
  const resultBox = el('div');
  const drug = () => state.selectedDrugs[0] || state.drugInput.trim() || '示例药物';
  const run = async () => {
    runBtn.disabled = true;
    runBtn.textContent = '查询中…（经隧道到内网库）';
    try {
      // 真数据优先：经云端转发端点 → 隧道 → 本机 gongzuotai 后端 → 内网 FAERS 库
      const data = await faersQueryReal(state.activeQuery, buildFaersParams(state.activeQuery, state));
      state.result = normalizeFaersRows(state.activeQuery, data.raw || data);
      state.source = 'real';
      sourceEl.textContent = '数据来源：真实 FAERS 库（检索时间 ' + new Date().toLocaleString() + '）';
    } catch (err) {
      // 后端不可达/超时/端点缺陷 → 如实报错 + 回落模拟数据并标注「示例」，绝不冒充真数据
      const mockRows = mockSignalTable(drug()).map((r) => ({
        药物: r.drug,
        不良反应: r.reaction,
        报告数_a: r.a,
        PRR: r.prr,
        ROR: r.ror,
        chi2: r.chi2,
        信号: r.signal ? '是' : '否',
        数据: '示例（回落）',
      }));
      state.result = mockRows;
      state.source = 'mock-fallback';
      sourceEl.textContent = `真实查询未完成（${err.message}）——已回落示例数据（非真实统计）`;
    }
    if (!state.result || !state.result.length) {
      resultBox.innerHTML = '';
      resultBox.appendChild(el('p', 'tip', '查询完成：无匹配行（真实结果如实展示）'));
    } else {
      renderResultTable(resultBox, state.result);
    }
    runBtn.disabled = false;
    runBtn.textContent = '执行查询（FAERS 库）';
  };
  runBtn.addEventListener('click', () => { run(); });
  csvBtn.addEventListener('click', () => {
    if (!state.result || !state.result.length) {
      alert('请先执行查询');
      return;
    }
    const csv = '﻿' + rowsToCsv(state.result);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `faers_${state.drugInput.trim() || 'query'}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  });
  sec2.appendChild(runBtn);
  sec2.appendChild(csvBtn);
  sec2.appendChild(sourceEl);
  sec2.appendChild(el('p', 'tip', '信号判定阈值 PRR≥2 且 chi2≥4 且 报告数≥3（内部启发式）；后端不可达时回落示例数据并如实标注'));
  sec2.appendChild(resultBox);
  root.appendChild(sec2);

  renderDrugGroups(groupsBox, state, rerender);
}

/* 真实查询参数构造（纯函数，按旧版各查询端点入参）。 */
export function buildFaersParams(activeQuery, state) {
  const drugs = (state && state.selectedDrugs) || [];
  const keyword = (state && state.keyword) || '';
  switch (activeQuery) {
    case 'indications':
      return { searchTerms: drugs };
    case 'soc':
      return { searchTerms: drugs }; // 后端实参顶层为 searchTerms（实测 400 校验口径）
    case 'disease-indication':
    case 'disease-reaction':
    case 'disease-drug':
      return keyword ? { keyword, ...(state && state.pickedPts && state.pickedPts.length ? { pts: state.pickedPts } : {}) } : { keyword };
    case 'meddra-pt':
      return { pt_keyword: keyword };
    default:
      return { searchTerms: drugs };
  }
}

function renderResultTable(box, rows) {
  box.innerHTML = '';
  const table = el('table', 'mimic-table');
  const thead = el('thead');
  const htr = el('tr');
  for (const h of Object.keys(rows[0])) htr.appendChild(el('th', '', h));
  thead.appendChild(htr);
  table.appendChild(thead);
  const tbody = el('tbody');
  for (const r of rows) {
    const tr = el('tr');
    for (const h of Object.keys(rows[0])) tr.appendChild(el('td', '', String(r[h])));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  box.appendChild(table);
}

/* ---------- 真数据接通（DS-FAERS 真数据接入 2026-11-24） ----------
   执行查询走云端转发端点 /api/faers-query（经隧道到内网 FAERS 后端）；
   后端不可达/超时 → 如实报错 + 回落模拟数据并标注「示例」，绝不冒充真数据。 */
export async function faersQueryReal(type, params, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl('/api/faers-query', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, params: params || {} }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    const e = new Error(data.error || `HTTP ${res.status}`);
    e.code = data.code || 'FAERS_QUERY_FAILED';
    throw e;
  }
  return data;
}
