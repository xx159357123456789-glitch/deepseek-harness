/* mimic-original/step1.js · Step1 研究人群（原版复制）
   结构对齐原版截图（findings.md §1.2）：人群四卡 / 自定义子面板 / 暴露面板（搜索+chips+列表1/3+详情2/3）
   / 已选区 / 结局红色 chips / 协变量九组（默认折叠，展开后分组内为勾选 UI——原版真实交互，
   首次点击吞掉的 bug 本层修正为直接展开）/ 筛选标准 / 筛选人群数量+漏斗+SQL 日志。 */

import {
  POPULATION_TYPES,
  CUSTOM_BASE_TYPES,
  CUSTOM_POPULATION_TYPES,
  OUTCOMES,
  COVARIATE_CATEGORIES,
  COVARIATE_OPTIONS,
  covariateGroupCount,
  covariateGroupHasSelected,
  toggleCovariateItem,
  toggleCovariateSub,
  filterExposures,
  exposureIndicatorId,
  indicatorOptionsOf,
  isAgeRangeValid,
} from './core.js';
import { mountScanModal } from './scan.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export function renderStep1(container, state, actions) {
  container.innerHTML = '';
  const page = el('div', 'mo-space6');

  page.appendChild(buildPopulationSection(state, actions));
  page.appendChild(buildExposureSection(state, actions));
  page.appendChild(buildOutcomeSection(state, actions));
  page.appendChild(buildCovariateSection(state, actions));
  page.appendChild(buildFilterSection(state, actions));

  container.appendChild(page);
}

/* ---------- 研究人群 ---------- */

function buildPopulationSection(state, actions) {
  const sec = el('div', 'mo-sec');
  sec.appendChild(el('h3', 'mo-h3', ''));
  const h = sec.querySelector('h3');
  h.appendChild(el('span', '', '研究人群'));
  h.appendChild(el('span', 'mo-req', ' *'));
  const grid = el('div', 'mo-pop-grid');
  for (const p of POPULATION_TYPES) {
    const selected = state.filters.populationType === p.value;
    const card = el('button', 'mo-pop-card' + (selected ? ' sel' : ''));
    card.type = 'button';
    card.appendChild(el('div', 'mo-pop-title', p.title));
    card.appendChild(el('div', 'mo-pop-desc', p.desc));
    card.addEventListener('click', () => actions.setPopulationType(p.value));
    grid.appendChild(card);
  }
  sec.appendChild(grid);
  if (state.filters.populationType === 'custom') {
    sec.appendChild(buildCustomPanel(state, actions));
  }
  return sec;
}

function buildCustomPanel(state, actions) {
  const box = el('div', 'mo-custom');
  box.appendChild(el('div', 'mo-custom-head', '自定义人群类型'));
  const baseGrid = el('div', 'mo-pop-grid2');
  for (const b of CUSTOM_BASE_TYPES) {
    const selected = state.filters.customBaseType === b.value;
    const card = el('button', 'mo-pop-card' + (selected ? ' sel' : ''));
    card.type = 'button';
    card.appendChild(el('div', 'mo-pop-title', b.title));
    card.appendChild(el('div', 'mo-pop-desc', b.desc));
    card.addEventListener('click', () => actions.setCustomBaseType(b.value));
    baseGrid.appendChild(card);
  }
  box.appendChild(baseGrid);
  const typeGrid = el('div', 'mo-pop-grid4');
  for (const t of CUSTOM_POPULATION_TYPES) {
    const selected = state.filters.customType === t.value;
    const card = el('button', 'mo-pop-card' + (selected ? ' sel' : ''));
    card.type = 'button';
    card.appendChild(el('div', 'mo-pop-title', `${t.emoji}${t.title}`));
    card.appendChild(el('div', 'mo-pop-desc', t.desc));
    card.addEventListener('click', () => actions.setCustomType(t.value));
    typeGrid.appendChild(card);
  }
  box.appendChild(typeGrid);

  const tabs = el('div', 'mo-custom-tabs');
  const tabDefs = [
    ['search', '🔍 搜索'],
    ['ai', '🤖 AI分析'],
    ['manual', '✏️ 自定义输入'],
  ];
  for (const [key, label] of tabDefs) {
    const b = el('button', 'mo-custom-tab' + (state.customTab === key ? ' on' : ''));
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', () => actions.setCustomTab(key));
    tabs.appendChild(b);
  }
  box.appendChild(tabs);

  const pane = el('div', 'mo-custom-pane');
  if (state.customTab === 'search' || !state.customTab) {
    const row = el('div', 'mo-frow');
    const input = el('input', 'mo-input mo-grow');
    input.placeholder = '输入疾病或手术名称检索 ICD 编码…';
    input.value = state.icdQuery || '';
    input.addEventListener('input', () => {
      state.icdQuery = input.value;
    });
    const browse = el('button', 'mo-btn mo-btn-outline', '📂 浏览编码');
    browse.type = 'button';
    browse.addEventListener('click', () => actions.browseIcdCodes());
    row.appendChild(input);
    row.appendChild(browse);
    pane.appendChild(row);
    if (state.icdBrowse && state.icdBrowse.categories) {
      pane.appendChild(buildIcdBrowse(state, actions));
    }
  } else if (state.customTab === 'ai') {
    const row = el('div', 'mo-frow');
    const input = el('input', 'mo-input mo-grow');
    input.placeholder = '输入疾病名称，AI自动匹配ICD编码...';
    input.value = state.aiIcdQuery || '';
    const btn = el('button', 'mo-btn mo-btn-primary', '🤖 AI分析');
    btn.type = 'button';
    btn.addEventListener('click', () => actions.analyzeIcd(input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') actions.analyzeIcd(input.value);
    });
    row.appendChild(input);
    row.appendChild(btn);
    pane.appendChild(row);
    if (state.aiIcdStatus) pane.appendChild(el('p', 'mo-muted mo-mt8', state.aiIcdStatus));
  } else {
    pane.appendChild(
      el(
        'p',
        'mo-muted mo-mb8',
        '💡 含 % 自动模糊匹配，不含 % 精准匹配。如 E11→精准IN, E11%→模糊LIKE'
      )
    );
    for (const version of ['ICD-9', 'ICD-10']) {
      const row = el('div', 'mo-frow');
      row.appendChild(el('span', 'mo-fl', `${version} 编码`));
      const input = el('input', 'mo-input mo-grow');
      input.placeholder = '如 E11、E11%';
      input.value = (state.manualIcd && state.manualIcd[version]) || '';
      input.addEventListener('input', () => {
        state.manualIcd = state.manualIcd || {};
        state.manualIcd[version] = input.value;
      });
      row.appendChild(input);
      pane.appendChild(row);
    }
  }
  box.appendChild(pane);
  return box;
}

function buildIcdBrowse(state, actions) {
  const box = el('div', 'mo-icd-browse');
  for (const group of state.icdBrowse.categories || []) {
    const item = el('div', 'mo-icd-group');
    item.appendChild(el('div', 'mo-icd-prefix', group.prefix || ''));
    const codes = el('div', 'mo-icd-codes');
    for (const code of (group.codes || []).slice(0, 12)) {
      const chip = el('button', 'mo-icd-code');
      chip.type = 'button';
      chip.textContent = code.code || '';
      chip.title = code.description || code.enTitle || '';
      chip.addEventListener('click', () => actions.pickIcdCode(code, group));
      codes.appendChild(chip);
    }
    item.appendChild(codes);
    box.appendChild(item);
  }
  return box;
}

/* ---------- 暴露因素 ---------- */

function buildExposureSection(state, actions) {
  const sec = el('div', 'mo-sec mo-sec-border');
  const head = el('div', 'mo-row-between');
  const h = el('h3', 'mo-h3', '暴露因素（可选，用于指定重点关注的变量）');
  head.appendChild(h);
  const scanBtn = el('button', 'mo-btn mo-btn-outline mo-blue', '🔍 自动扫描可用暴露');
  scanBtn.type = 'button';
  scanBtn.addEventListener('click', () => actions.openScan());
  head.appendChild(scanBtn);
  sec.appendChild(head);

  const panel = el('div', 'mo-exp-panel');
  // 搜索框
  const searchWrap = el('div', 'mo-search');
  searchWrap.appendChild(el('span', 'mo-search-ico', '🔍'));
  const input = el('input', 'mo-input mo-search-input');
  input.placeholder = '搜索暴露因素（中英文名称、公式均可）...';
  input.value = state.expUI.query || '';
  input.addEventListener('input', () => {
    state.expUI.query = input.value;
    actions.repaintExposureList();
  });
  searchWrap.appendChild(input);
  panel.appendChild(searchWrap);

  // chips
  const chips = el('div', 'mo-chiprow');
  for (const t of [
    ['all', '全部'],
    ['compound', '复合指标'],
  ]) {
    const on = (state.expUI.tab || 'all') === t[0];
    const chip = el('button', 'mo-chip' + (on ? ' on' : ''));
    chip.type = 'button';
    chip.textContent = t[1];
    chip.addEventListener('click', () => {
      state.expUI.tab = t[0];
      actions.repaintExposureList();
    });
    chips.appendChild(chip);
  }
  panel.appendChild(chips);

  // 列表 + 详情（1/3 + 2/3）
  const grid = el('div', 'mo-exp-grid');
  const listPanel = el('div', 'mo-exp-list');
  const listHead = el('div', 'mo-exp-listhead');
  listHead.appendChild(el('div', 'mo-exp-listtitle', '暴露因素列表'));
  const countText = el('div', 'mo-exp-listcount', `共 ${state.exposuresLibrary.length} 个指标（来自Excel）`);
  listHead.appendChild(countText);
  listPanel.appendChild(listHead);
  const listBox = el('div', 'mo-exp-listbody');
  listBox.dataset.role = 'exp-list';
  listPanel.appendChild(listBox);
  grid.appendChild(listPanel);

  const detail = el('div', 'mo-exp-detail');
  detail.dataset.role = 'exp-detail';
  grid.appendChild(detail);
  panel.appendChild(grid);
  sec.appendChild(panel);

  paintExposureList(listBox, countText, state, actions);
  paintExposureDetail(detail, state, actions);

  // 已选区
  if (state.filters.exposures.length > 0) {
    sec.appendChild(buildSelectedExposures(state, actions));
  }
  if (state.scanOpen) {
    sec.appendChild(mountScanModal(state, actions));
  }
  return sec;
}

function paintExposureList(listBox, countText, state, actions) {
  listBox.innerHTML = '';
  const hits = filterExposures(state.exposuresLibrary, state.expUI.query, state.expUI.tab || 'all');
  countText.textContent = `共 ${hits.length} 个指标（来自Excel）`;
  if (!state.exposuresLoading && !state.exposuresError && hits.length === 0) {
    listBox.appendChild(el('div', 'mo-exp-empty-item', state.exposuresLibrary.length ? '无匹配指标' : '暂无数据'));
    return;
  }
  if (state.exposuresLoading) {
    listBox.appendChild(el('div', 'mo-exp-empty-item', '正在加载Excel数据...'));
    return;
  }
  if (state.exposuresError) {
    listBox.appendChild(el('div', 'mo-exp-empty-item mo-error-text', `暴露清单加载失败：${state.exposuresError}`));
    return;
  }
  for (const ind of hits) {
    const current = state.selectedDetail && exposureIndicatorId(state.selectedDetail) === exposureIndicatorId(ind);
    const item = el('button', 'mo-exp-item' + (current ? ' cur' : ''));
    item.type = 'button';
    item.appendChild(el('div', 'mo-exp-itemname', ind.name));
    item.appendChild(el('div', 'mo-exp-itemen', ind.nameEn));
    if (ind.formula) item.appendChild(el('div', 'mo-exp-itemformula', ind.formula));
    item.addEventListener('click', () => {
      state.selectedDetail = ind;
      state.selectedOptions = {};
      actions.repaintExposure();
    });
    listBox.appendChild(item);
  }
}

function paintExposureDetail(detail, state, actions) {
  detail.innerHTML = '';
  const ind = state.selectedDetail;
  if (!ind) {
    const empty = el('div', 'mo-exp-empty');
    empty.appendChild(el('div', 'mo-exp-empty-ico', '📊'));
    empty.appendChild(el('h3', 'mo-exp-emptytitle', '请选择一个暴露因素'));
    empty.appendChild(el('p', 'mo-exp-emptydesc', '从左侧列表中选择一个暴露因素，查看详细信息并添加到分析'));
    detail.appendChild(empty);
    return;
  }
  detail.className = 'mo-exp-detail mo-exp-detail-card';
  const head = el('div', 'mo-exp-detailhead');
  const titleBox = el('div', '');
  titleBox.appendChild(el('h3', 'mo-exp-detailtitle', ind.name));
  titleBox.appendChild(el('p', 'mo-exp-detailen', ind.nameEn));
  head.appendChild(titleBox);
  head.appendChild(el('span', 'mo-badge mo-badge-blue', ind.isCompound ? '复合指标' : '基础指标'));
  detail.appendChild(head);

  if (ind.formula) {
    const formula = el('div', 'mo-formula-box');
    formula.appendChild(el('div', 'mo-formula-label', '📐 计算公式'));
    formula.appendChild(el('div', 'mo-formula-text', ind.formula));
    detail.appendChild(formula);
  }
  if (ind.pmid) {
    const pmidBox = el('div', 'mo-pmid-box');
    pmidBox.appendChild(el('div', 'mo-pmid-label', '📚 参考文献 (PMID)'));
    const chips = el('div', 'mo-pmid-chips');
    for (const p of String(ind.pmid).split(/[,，、\s]+/).filter(Boolean)) {
      chips.appendChild(el('span', 'mo-pmid-chip', p));
    }
    pmidBox.appendChild(chips);
    detail.appendChild(pmidBox);
  }

  // 所需基础指标
  const metricsTitle = el('h4', 'mo-exp-metricshead', '🐾 所需基础指标');
  detail.appendChild(metricsTitle);
  const table = el('table', 'mo-metrics-table');
  const thead = el('thead');
  const hr = el('tr');
  for (const th of ['指标\n名称', '英文名称', '单位', '时间窗口选择']) {
    const cell = el('th', '', th === '指标\n名称' ? '指标名称' : th);
    hr.appendChild(cell);
  }
  thead.appendChild(hr);
  table.appendChild(thead);
  const tbody = el('tbody');
  const metrics = ind.metrics || [];
  metrics.forEach((m, idx) => {
    const tr = el('tr');
    const tdName = el('td', 'mo-metrics-name');
    tdName.textContent = m.displayName;
    tr.appendChild(tdName);
    tr.appendChild(el('td', 'mo-metrics-en', m.name));
    tr.appendChild(el('td', 'mo-metrics-unit', m.unit));
    const tdWin = el('td', 'mo-metrics-win');
    const options = indicatorOptionsOf(m.name);
    for (const opt of options) {
      const on = state.selectedOptions[idx] === opt.label;
      const chip = el('button', 'mo-optchip' + (opt.label.startsWith('全程') ? ' green' : '') + (on ? ' on' : ''));
      chip.type = 'button';
      chip.textContent = opt.label;
      chip.addEventListener('click', () => {
        state.selectedOptions[idx] = opt.label; // 单选替换（原版口径：每指标选一个口径）
        actions.repaintExposure();
      });
      tdWin.appendChild(chip);
    }
    tr.appendChild(tdWin);
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  detail.appendChild(table);

  // 底部按钮行
  const foot = el('div', 'mo-exp-detailfoot');
  const back = el('button', 'mo-btn mo-btn-outline', '返回列表');
  back.type = 'button';
  back.addEventListener('click', () => {
    state.selectedDetail = null;
    state.selectedOptions = {};
    actions.repaintExposure();
  });
  foot.appendChild(back);
  const allPicked = metrics.length > 0 && metrics.every((m, idx) => state.selectedOptions[idx]);
  const addBtn = el(
    'button',
    'mo-btn mo-btn-primary' + (allPicked ? '' : ' disabled'),
    allPicked ? `添加此暴露因素（${metrics.map((m, idx) => state.selectedOptions[idx]).join(', ')}）` : '请为每个指标选择时间窗口'
  );
  addBtn.type = 'button';
  addBtn.disabled = !allPicked;
  addBtn.title = allPicked ? '' : '请为每个基础指标选择时间窗口';
  addBtn.addEventListener('click', () => {
    if (!allPicked) return;
    // 组装已选暴露：选中口径的 csv_name（原版：按 label 匹配 De(enName).options）
    const selectedCsvNames = {};
    const requiredMetrics = [];
    metrics.forEach((m, idx) => {
      const options = indicatorOptionsOf(m.name);
      const hit = options.find((o) => o.label === state.selectedOptions[idx]);
      if (hit) selectedCsvNames[idx] = hit.csv_name;
      requiredMetrics.push({ displayName: m.displayName, name: m.name, unit: m.unit });
    });
    actions.addExposure({
      id: `exp_${exposureIndicatorId(ind)}_${Date.now()}`,
      name: ind.name,
      nameEn: ind.nameEn,
      category: ind.isCompound ? '复合指标' : '基础指标',
      isCompound: Boolean(ind.isCompound),
      formula: ind.formula || '',
      description: ind.description || '',
      pmid: ind.pmid || '',
      metrics: requiredMetrics,
      selectedTimeWindows: { ...state.selectedOptions },
      selectedCsvNames,
    });
    state.selectedDetail = null;
    state.selectedOptions = {};
    actions.repaintExposure();
  });
  foot.appendChild(addBtn);
  detail.appendChild(foot);
}

function buildSelectedExposures(state, actions) {
  const box = el('div', 'mo-selbox');
  const head = el('div', 'mo-row-between mo-mb8');
  head.appendChild(el('span', 'mo-selhead', `已选暴露因素 (${state.filters.exposures.length}个)`));
  const clear = el('button', 'mo-linkbtn', '清空全部');
  clear.type = 'button';
  clear.addEventListener('click', () => actions.clearExposures());
  head.appendChild(clear);
  box.appendChild(head);
  const chips = el('div', 'mo-selchips');
  for (const exp of state.filters.exposures) {
    const chip = el('div', 'mo-selchip');
    chip.appendChild(el('span', 'mo-selchip-badge', exp.isCompound ? '✨复合指标' : exp.category || ''));
    chip.appendChild(el('span', 'mo-selchip-name', exp.name));
    if (exp.formula) chip.appendChild(el('span', 'mo-selchip-formula', exp.formula));
    const x = el('button', 'mo-selchip-x', '×');
    x.type = 'button';
    x.title = '移除';
    x.addEventListener('click', () => actions.removeExposure(exp));
    chip.appendChild(x);
    chips.appendChild(chip);
  }
  box.appendChild(chips);
  return box;
}

/* ---------- 结局变量 ---------- */

function buildOutcomeSection(state, actions) {
  const sec = el('div', 'mo-sec mo-sec-border');
  sec.appendChild(el('h3', 'mo-h3', '结局变量'));
  sec.appendChild(el('p', 'mo-muted', '选择研究的终点事件（死亡时间窗口）'));
  const chips = el('div', 'mo-outcome-row');
  for (const o of OUTCOMES) {
    const on = state.filters.outcomes.includes(o.key);
    const chip = el('button', 'mo-outcome' + (on ? ' on' : ''));
    chip.type = 'button';
    chip.textContent = o.name;
    chip.addEventListener('click', () => actions.setOutcome(o.key));
    chips.appendChild(chip);
  }
  sec.appendChild(chips);
  const current = OUTCOMES.find((o) => o.key === state.filters.outcomes[0]);
  if (current) {
    sec.appendChild(el('div', 'mo-outcome-note', `当前结局：${current.name}`));
  }
  return sec;
}

/* ---------- 协变量筛选（可展开勾选 UI；默认折叠——原版真实形态，首点吞掉 bug 已修） ---------- */

function buildCovariateSection(state, actions) {
  const sec = el('div', 'mo-sec mo-sec-border');
  const head = el('div', 'mo-row-between');
  head.appendChild(el('h3', 'mo-h3', '协变量筛选'));
  const clear = el('button', 'mo-btn mo-btn-outline mo-sm', '清除全部');
  clear.type = 'button';
  clear.addEventListener('click', () => actions.clearCovariates());
  head.appendChild(clear);
  sec.appendChild(head);

  const groups = el('div', 'mo-cov-groups');
  for (const cat of COVARIATE_CATEGORIES) {
    groups.appendChild(buildCovariateGroup(state, actions, cat));
  }
  sec.appendChild(groups);

  if (state.filters.covariates.length > 0) {
    sec.appendChild(
      el(
        'div',
        'mo-cov-summary',
        `已选择 ${state.filters.covariates.length} 个协变量 （包含 4 个时间窗口 × 3 种统计方法）`
      )
    );
  }
  return sec;
}

function buildCovariateGroup(state, actions, category) {
  const options = COVARIATE_OPTIONS.filter((o) => o.category === category);
  const covs = state.filters.covariates;
  const hasSel = covariateGroupHasSelected(covs, category);
  const count = covariateGroupCount(covs, category);
  const expanded = Boolean(state.covExpanded && state.covExpanded[category]);
  const box = el('div', 'mo-cov-group');
  const headBtn = el('button', 'mo-cov-grouphead' + (hasSel ? ' has' : ''));
  headBtn.type = 'button';
  const left = el('div', 'mo-cov-groupleft');
  left.appendChild(el('span', 'mo-cov-groupname', category));
  if (count > 0) left.appendChild(el('span', 'mo-cov-badge', String(count)));
  headBtn.appendChild(left);
  headBtn.appendChild(el('span', 'mo-cov-arrow' + (expanded ? ' open' : ''), '▼'));
  headBtn.addEventListener('click', () => {
    actions.toggleCovGroup(category); // 直接展开/收起（原版首次点击吞掉的 bug 修正）
  });
  box.appendChild(headBtn);
  if (expanded) {
    const body = el('div', 'mo-cov-body');
    if (category === '人口统计学' || category === '合并症(Charlson)' || category === '生命体征') {
      // 整项 chip 组
      const wrap = el('div', 'mo-cov-chipwrap');
      for (const opt of options) {
        const on = opt.subOptions.some((s) => covs.includes(s.id));
        const chip = el('button', 'mo-cov-itemchip' + (on ? ' on' : ''));
        chip.type = 'button';
        chip.textContent = opt.name;
        chip.addEventListener('click', () => actions.toggleCovItem(opt));
        wrap.appendChild(chip);
      }
      body.appendChild(wrap);
    } else {
      // 行 + 子选项 chips
      for (const opt of options) {
        const row = el('div', 'mo-cov-row');
        const rowHead = el('div', 'mo-cov-rowhead');
        rowHead.appendChild(el('span', 'mo-cov-rowname', opt.name));
        if (opt.unit) rowHead.appendChild(el('span', 'mo-cov-rowunit', `(${opt.unit})`));
        row.appendChild(rowHead);
        const chips = el('div', 'mo-cov-subchips');
        for (const sub of opt.subOptions) {
          const on = covs.includes(sub.id);
          const chip = el('button', 'mo-cov-subchip' + (on ? ' on' : ''));
          chip.type = 'button';
          chip.textContent = sub.label || opt.unit || '✓';
          chip.addEventListener('click', () => actions.toggleCovSub(sub.id));
          chips.appendChild(chip);
        }
        row.appendChild(chips);
        body.appendChild(row);
      }
    }
    box.appendChild(body);
  }
  return box;
}

/* ---------- 数据筛选标准 ---------- */

function buildFilterSection(state, actions) {
  const sec = el('div', 'mo-sec mo-sec-border');
  sec.appendChild(el('h3', 'mo-h3', '数据筛选标准'));
  const grid = el('div', 'mo-filter-grid');

  // 剔除缺失暴露因素原始指标（开关卡）
  const card1 = el('div', 'mo-filter-card');
  const c1left = el('div', '');
  c1left.appendChild(el('div', 'mo-filter-title', '剔除缺失暴露因素原始指标'));
  c1left.appendChild(el('div', 'mo-filter-desc', '剔除暴露因素原始指标缺失的患者'));
  card1.appendChild(c1left);
  card1.appendChild(buildToggle(state.filters.excludeMissingExposure, (v) => actions.setExcludeMissing(v)));
  grid.appendChild(card1);

  // 额外剔除变量
  const card2 = el('div', 'mo-filter-card');
  card2.appendChild(el('div', 'mo-filter-title', '额外剔除变量（可选）'));
  card2.appendChild(el('div', 'mo-filter-desc', '输入指标名（中英文均可）搜索，选择后剔除该指标缺失的患者'));
  const c2row = el('div', 'mo-mt8');
  const input = el('input', 'mo-input mo-wfull');
  input.placeholder = '搜索指标，如 HDL、糖化血红蛋白、50904...';
  input.value = state.extraExcludeItemids || '';
  input.addEventListener('input', () => {
    state.extraExcludeItemids = input.value;
    actions.setExtraExclude(input.value);
  });
  c2row.appendChild(input);
  card2.appendChild(c2row);
  grid.appendChild(card2);

  // 仅保留首次入院（锁定）
  const card3 = el('div', 'mo-filter-card mo-locked-card');
  const c3left = el('div', '');
  c3left.appendChild(el('div', 'mo-filter-title', '仅保留首次入院（已锁定）'));
  c3left.appendChild(el('div', 'mo-filter-desc', '多次入院患者仅保留首次记录，确保 subject_id 与 stay_id 一一对应'));
  card3.appendChild(c3left);
  card3.appendChild(buildToggle(true, null, true));
  grid.appendChild(card3);

  // 入院时间
  const card4 = el('div', 'mo-filter-card');
  const c4row = el('div', 'mo-frow');
  c4row.appendChild(el('span', 'mo-fl', '入院时间低于'));
  const hours = el('input', 'mo-input mo-num');
  hours.type = 'number';
  hours.value = String(state.filters.minAdmissionHours);
  hours.addEventListener('input', () => actions.setMinHours(Number(hours.value)));
  c4row.appendChild(hours);
  c4row.appendChild(el('span', 'mo-fl', '小时的记录被舍去'));
  card4.appendChild(c4row);
  grid.appendChild(card4);

  // 年龄区间
  const card5 = el('div', 'mo-filter-card');
  const c5row = el('div', 'mo-frow');
  c5row.appendChild(el('span', 'mo-fl', '年龄区间'));
  const minAge = el('input', 'mo-input mo-num');
  minAge.type = 'number';
  minAge.placeholder = '最小年龄';
  minAge.value = String(state.filters.ageMin);
  minAge.addEventListener('input', () => actions.setAgeMin(Number(minAge.value)));
  const maxAge = el('input', 'mo-input mo-num');
  maxAge.type = 'number';
  maxAge.placeholder = '最大年龄';
  maxAge.value = String(state.filters.ageMax);
  maxAge.addEventListener('input', () => actions.setAgeMax(Number(maxAge.value)));
  c5row.appendChild(minAge);
  c5row.appendChild(el('span', 'mo-fl', '-'));
  c5row.appendChild(maxAge);
  c5row.appendChild(el('span', 'mo-fl', '岁'));
  card5.appendChild(c5row);
  grid.appendChild(card5);

  sec.appendChild(grid);

  // 筛选人群数量按钮 + 漏斗
  const countArea = el('div', 'mo-count-area');
  const countBtn = el('button', 'mo-btn mo-btn-primary mo-countbtn', state.counting ? '统计中…' : '👥 筛选人群数量');
  countBtn.type = 'button';
  countBtn.disabled = state.counting;
  countBtn.addEventListener('click', () => actions.calculatePopulation());
  countArea.appendChild(countBtn);
  if (state.countError) {
    const errBox = el('div', 'mo-error-box');
    errBox.appendChild(el('span', '', state.countError));
    const retry = el('button', 'mo-btn mo-btn-outline mo-sm mo-ml8', '重试');
    retry.type = 'button';
    retry.addEventListener('click', () => actions.calculatePopulation());
    errBox.appendChild(retry);
    countArea.appendChild(errBox);
  }
  if (state.countResult) {
    countArea.appendChild(buildFunnel(state, actions));
  }
  sec.appendChild(countArea);
  return sec;
}

function buildToggle(on, onChange, locked) {
  const t = el('button', 'mo-toggle' + (on ? ' on' : '') + (locked ? ' locked' : ''));
  t.type = 'button';
  t.appendChild(el('div', 'mo-toggle-knob'));
  if (onChange && !locked) {
    t.addEventListener('click', () => onChange(!on));
  }
  return t;
}

function buildFunnel(state, actions) {
  const r = state.countResult;
  const box = el('div', 'mo-funnel');
  const head = el('div', 'mo-funnel-head');
  head.appendChild(el('span', 'mo-funnel-title', '⚡ 人群筛选流程'));
  box.appendChild(head);
  const nodes = el('div', 'mo-funnel-nodes');
  (r.pipeline || []).forEach((node, idx) => {
    if (idx > 0) nodes.appendChild(el('span', 'mo-funnel-arrow', '>'));
    const n = el('button', 'mo-funnel-node' + (idx === (r.pipeline || []).length - 1 ? ' last' : ''));
    n.type = 'button';
    n.appendChild(el('div', 'mo-funnel-nodelabel', node.label || node.name || `节点${idx + 1}`));
    n.appendChild(el('div', 'mo-funnel-nodecount', `${node.count} 例`));
    n.title = '点击节点查看对应SQL';
    n.addEventListener('click', () => actions.showNodeSql(node));
    nodes.appendChild(n);
  });
  box.appendChild(nodes);
  box.appendChild(
    el(
      'div',
      'mo-funnel-summary',
      `初始 ${(r.pipeline && r.pipeline[0] && r.pipeline[0].count) || 0} 例 → 最终 ${r.final} 例（保留 ${r.retained}%） ｜ 点击节点查看对应SQL`
    )
  );
  if (r.sqlLog) {
    const logBox = el('div', 'mo-sqllog');
    const toggle = el('button', 'mo-sqllog-head', '📄 筛选SQL日志');
    toggle.type = 'button';
    toggle.addEventListener('click', () => {
      state.sqlLogOpen = !state.sqlLogOpen;
      actions.repaintStep1();
    });
    logBox.appendChild(toggle);
    if (state.sqlLogOpen) {
      const pre = el('pre', 'mo-sqllog-body');
      const sqlText = typeof r.sqlLog === 'string' ? r.sqlLog : (r.sqlLog && (r.sqlLog.filteredSql || r.sqlLog.totalSql)) || '';
      pre.textContent = sqlText;
      logBox.appendChild(pre);
    }
    box.appendChild(logBox);
  }
  return box;
}

export default renderStep1;
