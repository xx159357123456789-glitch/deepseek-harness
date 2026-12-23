/* mimic-original/steps.js · Step2–Step5 视图（原版复制）
   Step2：摘要卡/参数设置卡/生成（原版机制=单 JSON + 前端 12 步定时模拟；失败即停表亮错不解锁——工单修正）
   Step3：配置两卡 + 4 项进度（cox/rcs 单 JSON）+ 结果区（Cox 表/PH 检验/KM/RCS/LOWESS/日志）
   Step4：单按钮 + subgroup SSE + 结果（森林图/表）
   Step5：单按钮无下一步 + sensitivity SSE + 结果（E-value 卡/表）
   成功结果字段按原版分包解码实现；本地 mock 上游提供成功流测试。 */

import {
  STEP_CONTENT_TITLES,
  TABLE1_PROGRESS_STEPS,
  remainingSeconds,
  defaultStep3Tasks,
  reduceStep3Tasks,
  step3Percent,
  friendlyAnalysisError,
  knotList,
  coxModelStats,
} from './core.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function fmtN(n) {
  return n == null ? '-' : String(n);
}

/* ==================== Step 2 基线表 ==================== */

export function renderStep2(container, state, actions) {
  container.innerHTML = '';
  const page = el('div', 'mo-space6');

  page.appendChild(buildSummaryCard(state));
  page.appendChild(buildParamsCard(state, actions));
  if (state.table1Progress && !state.table1Error) page.appendChild(buildProgressCard(state));
  if (state.table1Error) page.appendChild(buildErrorCard(state.table1Error, () => actions.generateTable1()));
  if (state.table1) page.appendChild(buildTable1Card(state, actions));

  container.appendChild(page);
}

function buildSummaryCard(state) {
  const card = el('div', 'mo-card');
  card.appendChild(el('h3', 'mo-h3', '📋 筛选条件摘要'));
  const f = state.filters;
  const grid = el('div', 'mo-summary-grid');
  const items = [
    ['研究人群', populationLabel(f)],
    ['结局因素', outcomeLabel(f)],
    ['暴露因素', (f.exposures && f.exposures[0] && f.exposures[0].name) || '未选择'],
    ['患者数量', `${f.filteredPopulationCount || 0} 例`],
  ];
  for (const [k, v] of items) {
    const cell = el('div', 'mo-summary-cell');
    cell.appendChild(el('div', 'mo-summary-key', k));
    cell.appendChild(el('div', 'mo-summary-val', v));
    grid.appendChild(cell);
  }
  card.appendChild(grid);
  const chips = el('div', 'mo-summary-chips');
  chips.appendChild(el('span', 'mo-sumchip on', '✓ 去除异常值'));
  chips.appendChild(el('span', 'mo-sumchip on', '✓ 仅首次入院'));
  chips.appendChild(el('span', 'mo-sumchip', `缺失值阈值: ${f.missingThreshold}%`));
  chips.appendChild(el('span', 'mo-sumchip', `最小入院时间: ${f.minAdmissionHours}h`));
  chips.appendChild(el('span', 'mo-sumchip', `年龄: ${f.ageMin}-${f.ageMax}岁`));
  card.appendChild(chips);
  return card;
}

function populationLabel(f) {
  const map = { sepsis: '脓毒症人群', icu: 'ICU人群', hospital: '住院人群', custom: '自定义人群' };
  return map[f.populationType] || f.populationType;
}

function outcomeLabel(f) {
  const map = {
    hospital_mortality: '住院死亡（全程）',
    icu_mortality: 'ICU死亡',
    mortality_7d: '7天内死亡',
    mortality_28d: '28天内死亡',
    mortality_365d: '365天内死亡',
  };
  return map[f.outcomes[0]] || f.outcomes[0];
}

function buildParamsCard(state, actions) {
  const card = el('div', 'mo-card');
  card.appendChild(el('h3', 'mo-h3', '📊 基线表参数设置'));
  const f = state.filters;
  const cfg = state.step2Config;

  // 四个统计检验下拉卡
  const tests = el('div', 'mo-tests-grid');
  const testDefs = [
    ['两组比较 — 连续变量', 'twoGroupContinuous', [['wilcoxon', 'Wilcoxon 秩和检验'], ['ttest', 't 检验']], 'Alive vs Death'],
    ['两组比较 — 分类变量', 'twoGroupCategorical', [['fisher', 'Fisher 精确检验'], ['chisq', '卡方检验']], 'Alive vs Death'],
    ['多组比较 — 连续变量', 'multiGroupContinuous', [['kruskal_wallis', 'Kruskal-Wallis 检验'], ['anova', 'ANOVA']], '例如 Q1/Q2/Q3/Q4 四分位分组'],
    ['多组比较 — 分类变量', 'multiGroupCategorical', [['chisq_simulated', 'Pearson 卡方检验（蒙特卡洛模拟）'], ['fisher', 'Fisher 精确']], '例如 Q1/Q2/Q3/Q4 四分位分组'],
  ];
  for (const [label, key, opts, note] of testDefs) {
    const cell = el('div', 'mo-test-card');
    cell.appendChild(el('div', 'mo-test-label', label));
    const sel = el('select', 'mo-select');
    for (const [v, t] of opts) {
      const o = el('option', '', t);
      o.value = v;
      sel.appendChild(o);
    }
    sel.value = f[key] || opts[0][0];
    sel.addEventListener('change', () => actions.setFilter(key, sel.value));
    cell.appendChild(sel);
    cell.appendChild(el('div', 'mo-test-note', note));
    tests.appendChild(cell);
  }
  card.appendChild(tests);
  card.appendChild(
    el(
      'div',
      'mo-banner-green',
      '📌 文章推荐：连续变量用 Wilcoxon 秩和，分类变量用 Fisher 精确（不假设数据正态分布，适用所有医学数据场景）'
    )
  );

  // 异常值处理
  const outlier = el('div', 'mo-param-card');
  const oRow = el('div', 'mo-row-between');
  const oLeft = el('div', '');
  oLeft.appendChild(el('div', 'mo-filter-title', '异常值处理'));
  oLeft.appendChild(el('div', 'mo-filter-desc', 'P99 缩尾：超过第99百分位的值截断到P99'));
  oRow.appendChild(oLeft);
  oRow.appendChild(buildToggle(cfg.outliersEnabled, (v) => actions.setStep2Config('outliersEnabled', v)));
  outlier.appendChild(oRow);
  if (cfg.outliersEnabled) {
    const methodRow = el('div', 'mo-frow mo-mt8');
    methodRow.appendChild(el('span', 'mo-fl', '方法：'));
    const sel = el('select', 'mo-select');
    for (const [v, t] of [
      ['p99_winsorize', 'P99 双侧缩尾（推荐）'],
      ['p99_upper', 'P99 单侧缩尾（仅截上限，与论文一致）'],
      ['iqr', 'IQR 四分位距法'],
      ['zscore', 'Z-score 标准差法'],
      ['mark_only', '仅标记不处理'],
    ]) {
      const o = el('option', '', t);
      o.value = v;
      sel.appendChild(o);
    }
    sel.value = f.outlierMethod;
    sel.addEventListener('change', () => actions.setFilter('outlierMethod', sel.value));
    methodRow.appendChild(sel);
    outlier.appendChild(methodRow);
    const rangeRow = el('div', 'mo-mt8');
    rangeRow.appendChild(el('div', 'mo-filter-desc', '缩尾变量范围：'));
    const chips = el('div', 'mo-chiprow');
    for (const v of f.outlierVars) {
      chips.appendChild(el('span', 'mo-chip on', v));
    }
    rangeRow.appendChild(chips);
    outlier.appendChild(rangeRow);
  }
  card.appendChild(outlier);

  // 暴露因素分组方式
  const group = el('div', 'mo-param-card mo-bluecard');
  group.appendChild(el('div', 'mo-param-title', '🐧 暴露因素分组方式'));
  if (!(f.exposures && f.exposures.length)) {
    group.appendChild(el('div', 'mo-param-warn', '⚠️ 请先在步骤一中选择暴露因素'));
  }
  const gGrid = el('div', 'mo-group-grid');
  for (const [v, t, d] of [
    ['continuous', '连续变量', '保留原始数值'],
    ['binary', '二分类', '按中位数分组'],
    ['tertile', '三分位', 'T1/T2/T3'],
    ['quartile', '四分位', 'Q1/Q2/Q3/Q4'],
  ]) {
    const on = f.exposureTransform === v;
    const cell = el('button', 'mo-group-card' + (on ? ' sel' : ''));
    cell.type = 'button';
    cell.appendChild(el('div', 'mo-group-title', t));
    cell.appendChild(el('div', 'mo-group-desc', d));
    cell.addEventListener('click', () => actions.setFilter('exposureTransform', v));
    gGrid.appendChild(cell);
  }
  group.appendChild(gGrid);
  card.appendChild(group);

  // 缺失值处理
  const missing = el('div', 'mo-param-card mo-yellowcard');
  const mRow = el('div', 'mo-row-between');
  mRow.appendChild(el('div', 'mo-param-title', '🔧 缺失值处理'));
  mRow.appendChild(buildToggle(cfg.imputeEnabled, (v) => actions.setStep2Config('imputeEnabled', v)));
  missing.appendChild(mRow);
  if (cfg.imputeEnabled) {
    missing.appendChild(el('div', 'mo-filter-desc', '插补时机'));
    const timing = el('div', 'mo-timing-row');
    for (const [v, t] of [
      ['before', '基线表之前（推荐）'],
      ['after', '基线表之后'],
    ]) {
      const on = cfg.imputeTiming === v;
      const cell = el('button', 'mo-timing-card' + (on ? ' sel' : ''));
      cell.type = 'button';
      cell.textContent = t;
      cell.addEventListener('click', () => actions.setStep2Config('imputeTiming', v));
      timing.appendChild(cell);
    }
    missing.appendChild(timing);
    const methodRow = el('div', 'mo-frow mo-mt8');
    methodRow.appendChild(el('span', 'mo-fl', '插补方法'));
    const sel = el('select', 'mo-select mo-grow');
    for (const [v, t] of [
      ['mice', 'MICE 多重插补（推荐）'],
      ['mean', '均值插补'],
      ['median', '中位数插补'],
    ]) {
      const o = el('option', '', t);
      o.value = v;
      sel.appendChild(o);
    }
    sel.value = cfg.imputeMethod;
    sel.addEventListener('change', () => actions.setStep2Config('imputeMethod', sel.value));
    methodRow.appendChild(sel);
    missing.appendChild(methodRow);
    missing.appendChild(el('div', 'mo-banner-green mo-mt8', '✅ 先插补后生成基线表，基线表无缺失值（与论文标准一致）'));
  }
  card.appendChild(missing);

  // 生成按钮
  const genRow = el('div', 'mo-gen-row');
  const gen = el('button', 'mo-btn mo-btn-primary mo-lg', state.generating ? '生成中...' : '生成基线表');
  gen.type = 'button';
  gen.disabled = state.generating;
  gen.addEventListener('click', () => actions.generateTable1());
  genRow.appendChild(gen);
  card.appendChild(genRow);
  return card;
}

function buildToggle(on, onChange) {
  const t = el('button', 'mo-toggle' + (on ? ' on' : ''));
  t.type = 'button';
  t.appendChild(el('div', 'mo-toggle-knob'));
  if (onChange) t.addEventListener('click', () => onChange(!on));
  return t;
}

function buildProgressCard(state) {
  const p = state.table1Progress;
  const card = el('div', 'mo-progresscard');
  const head = el('div', 'mo-row-between mo-mb16');
  head.appendChild(el('h3', 'mo-progress-title', '🔬 数据处理流程'));
  const badge = el('div', 'mo-progress-badge');
  badge.appendChild(el('span', 'mo-spinner', ''));
  badge.appendChild(el('span', '', `预计 ${remainingSeconds(p, TABLE1_PROGRESS_STEPS)} 秒完成分析`));
  head.appendChild(badge);
  card.appendChild(head);
  const bar = el('div', 'mo-progressbar');
  const fill = el('div', 'mo-progressfill');
  fill.style.width = `${Math.round((p.step / 12) * 100)}%`;
  bar.appendChild(fill);
  card.appendChild(bar);
  const row = el('div', 'mo-progressrow');
  row.appendChild(el('span', '', `步骤 ${p.step}/12`));
  row.appendChild(el('span', 'mo-progress-msg', p.message || ''));
  card.appendChild(row);
  const list = el('div', 'mo-progresslist');
  TABLE1_PROGRESS_STEPS.forEach((s, idx) => {
    const cur = idx + 1 === p.step;
    const done = idx + 1 < p.step;
    const item = el(
      'div',
      'mo-progressitem' + (cur ? ' cur' : done ? ' done' : '')
    );
    item.appendChild(el('span', '', `${s.icon} ${s.message}`));
    if (cur) item.appendChild(el('span', 'mo-progress-state', '处理中...'));
    if (done) item.appendChild(el('span', 'mo-progress-done', '✓'));
    list.appendChild(item);
  });
  card.appendChild(list);
  return card;
}

function buildErrorCard(err, retry) {
  const card = el('div', 'mo-card');
  card.appendChild(el('h3', 'mo-h3', '基线表生成失败'));
  const box = el('div', 'mo-error-box');
  box.appendChild(el('span', '', err.text));
  const btn = el('button', 'mo-btn mo-btn-outline mo-sm mo-ml8', '重试');
  btn.type = 'button';
  btn.addEventListener('click', retry);
  box.appendChild(btn);
  card.appendChild(box);
  return card;
}

function buildTable1Card(state, actions) {
  const card = el('div', 'mo-card');
  const t = state.table1;
  card.appendChild(el('h3', 'mo-h3', '生存组 vs 死亡组'));
  if (t.totals) {
    card.appendChild(
      el(
        'div',
        'mo-muted',
        `总体: ${fmtN(t.totals.total)} 例  存活组: ${fmtN(t.totals.survival)} 例  死亡组: ${fmtN(t.totals.death)} 例`
      )
    );
  }
  card.appendChild(buildTable1Table(t.rows || []));
  if (state.table1Downloadable) {
    const dlRow = el('div', 'mo-gen-row');
    const dl = el('button', 'mo-btn mo-btn-outline', '📥 下载基线表报告');
    dl.type = 'button';
    dl.addEventListener('click', () => actions.downloadReport());
    dlRow.appendChild(dl);
    card.appendChild(dlRow);
  }
  return card;
}

function buildTable1Table(rows) {
  const wrap = el('div', 'mo-tablewrap');
  const table = el('table', 'mo-table');
  const thead = el('thead');
  const hr = el('tr');
  for (const th of ['Variable', 'Overall', '存活组', '死亡组', 'p-value']) {
    hr.appendChild(el('th', '', th));
  }
  thead.appendChild(hr);
  table.appendChild(thead);
  const tbody = el('tbody');
  for (const r of rows) {
    const tr = el('tr', r.Type === 'categorical' ? 'mo-row-muted' : '');
    tr.appendChild(el('td', 'mo-cell-var', r.Variable || '-'));
    tr.appendChild(el('td', 'mo-cell-num', r.Overall || '-'));
    tr.appendChild(el('td', 'mo-cell-num', r.Survivor || r['存活组'] || r['存活'] || '-'));
    tr.appendChild(el('td', 'mo-cell-num', r.NonSurvivor || r['死亡组'] || r['死亡'] || '-'));
    tr.appendChild(el('td', 'mo-cell-num', r['p-value'] || '-'));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

/* ==================== Step 3 生存分析 ==================== */

export function renderStep3(container, state, actions) {
  container.innerHTML = '';
  const page = el('div', 'mo-step3-grid');
  page.appendChild(buildStep3Config(state, actions));
  page.appendChild(buildStep3Result(state, actions));
  container.appendChild(page);
}

function buildStep3Config(state, actions) {
  const card = el('div', 'mo-card');
  card.appendChild(el('h3', 'mo-h2', '分析配置'));
  card.appendChild(el('p', 'mo-muted', '选择缺失值处理方法和暴露因素转换策略'));
  card.appendChild(el('div', 'mo-config-label', '缺失值处理方法'));
  const wrap1 = el('div', 'mo-radio-group');
  for (const [v, t, d] of [
    ['mice', 'MICE 多重插补', '医学研究金标准，利用所有可用变量迭代预测缺失值，保持不确定性'],
    ['complete', '完整案例分析 (CCA)', '仅使用无缺失的完整记录，简单但有偏倚风险'],
    ['median', '中位数插补', '用中位数填充缺失值，保守但可能低估方差'],
    ['knn', 'KNN 近邻插补', '利用相似患者数据填充缺失值，适用于多维数据'],
  ]) {
    wrap1.appendChild(buildRadioCard(state, actions, 'imputeMethod', v, t, d));
  }
  card.appendChild(wrap1);
  card.appendChild(el('div', 'mo-config-label', '暴露因素形式'));
  const wrap2 = el('div', 'mo-radio-group');
  for (const [v, t, d] of [
    ['continuous', '连续变量', '保留原始数值，适合RCS剂量反应分析'],
    ['binary', '二分类 (中位数)', '按中位数分为高/低两组，便于临床解读'],
    ['tertile', '三分位 (T1/T2/T3)', '按三分位数分层，检验剂量反应趋势'],
  ]) {
    wrap2.appendChild(buildRadioCard(state, actions, 'exposureTransform', v, t, d));
  }
  card.appendChild(wrap2);
  const foot = el('div', 'mo-gen-row');
  const btn = el('button', 'mo-btn mo-btn-primary mo-lg', state.step3.running ? '分析中...' : '开始分析');
  btn.type = 'button';
  btn.disabled = state.step3.running;
  btn.addEventListener('click', () => actions.runStep3());
  foot.appendChild(btn);
  card.appendChild(foot);
  return card;
}

function buildRadioCard(state, actions, key, value, title, desc) {
  const on = state.filters[key] === value;
  const card = el('button', 'mo-radio-card' + (on ? ' sel' : ''));
  card.type = 'button';
  const row = el('div', 'mo-frow');
  row.appendChild(el('span', 'mo-radio-dot' + (on ? ' on' : '')));
  row.appendChild(el('span', 'mo-radio-title', title));
  card.appendChild(row);
  card.appendChild(el('div', 'mo-radio-desc', desc));
  card.addEventListener('click', () => actions.setFilter(key, value));
  return card;
}

function buildStep3Result(state, actions) {
  const card = el('div', 'mo-card');
  card.appendChild(el('h3', 'mo-h2', STEP_CONTENT_TITLES[3]));
  card.appendChild(el('p', 'mo-muted', STEP_CONTENT_TITLES.s3desc));
  const s3 = state.step3;

  if (s3.running || (s3.tasks && s3.tasks.some((t) => t.status !== 'pending') && !s3.result && !s3.error)) {
    card.appendChild(buildStep3Progress(s3, actions));
  } else if (s3.error) {
    const friendly = friendlyAnalysisError(s3.error);
    const box = el('div', 'mo-error-box');
    box.appendChild(el('span', '', `${friendly.title}：${friendly.detail}`));
    const retry = el('button', 'mo-btn mo-btn-outline mo-sm mo-ml8', '重试');
    retry.type = 'button';
    retry.addEventListener('click', () => actions.runStep3());
    box.appendChild(retry);
    card.appendChild(box);
  } else if (s3.result) {
    buildStep3Success(card, s3);
  } else {
    card.appendChild(el('div', 'mo-empty-hint', '配置完成后点击「开始分析」'));
  }
  return card;
}

function buildStep3Progress(s3, actions) {
  const box = el('div', 'mo-s3progress');
  const pct = step3Percent(s3.tasks);
  const row = el('div', 'mo-s3progress-head');
  const bar = el('div', 'mo-progressbar mo-grow');
  const fill = el('div', 'mo-progressfill');
  fill.style.width = `${Math.max(pct, 5)}%`;
  bar.appendChild(fill);
  row.appendChild(bar);
  row.appendChild(el('span', 'mo-s3pct', `${pct}%`));
  box.appendChild(row);
  box.appendChild(el('p', 'mo-s3elapsed', `已运行 ${s3.seconds} 秒 · 已完成 ${s3.tasks.filter((t) => t.status === 'done').length}/${s3.tasks.length} 项分析`));
  const list = el('div', 'mo-s3tasks');
  s3.tasks.forEach((t, idx) => {
    const item = el('div', 'mo-s3task ' + t.status);
    const icon = el('div', 'mo-s3task-icon ' + t.status);
    icon.textContent = t.status === 'done' ? '✓' : t.status === 'error' ? '×' : t.status === 'loading' ? '◌' : String(idx + 1);
    item.appendChild(icon);
    const body = el('div', '');
    body.appendChild(el('div', 'mo-s3task-name', t.name));
    if (t.detail) body.appendChild(el('div', 'mo-s3task-detail', t.detail));
    item.appendChild(body);
    list.appendChild(item);
  });
  box.appendChild(list);
  return box;
}

function buildStep3Success(card, s3) {
  const r = s3.result;
  // Cox 三模型表
  if (r.cox) {
    card.appendChild(el('h4', 'mo-s4head', 'Cox 比例风险回归'));
    card.appendChild(buildCoxTable(r.cox));
    if (r.cox.imputation) {
      card.appendChild(
        el(
          'p',
          'mo-muted mo-small',
          `${r.cox.imputation.method || ''} | n=${fmtN(r.cox.n_after_impute)}${
            r.cox.n_dropped_avoided > 0 ? ` (避免dropna删失${r.cox.n_dropped_avoided}例)` : ''
          }`
        )
      );
    }
    if (Array.isArray(r.cox.ph_test) && r.cox.ph_test.length) {
      card.appendChild(buildPhTest(r.cox.ph_test));
    }
  }
  // KM
  if (r.km && r.km.plot_base64) {
    card.appendChild(el('h4', 'mo-s4head', 'Kaplan-Meier 生存曲线'));
    const img = el('img', 'mo-plot');
    img.src = `data:image/png;base64,${r.km.plot_base64}`;
    img.alt = 'KM';
    card.appendChild(img);
    const grid = el('div', 'mo-km-grid');
    grid.appendChild(el('div', 'mo-km-card', `高暴露组 (n=${fmtN(r.km.high_n)}) 事件: ${fmtN(r.km.high_events)}`));
    grid.appendChild(el('div', 'mo-km-card', `低暴露组 (n=${fmtN(r.km.low_n)}) 事件: ${fmtN(r.km.low_events)}`));
    card.appendChild(grid);
    card.appendChild(
      el('p', 'mo-km-note', `Log-rank p=${fmtN(r.km.logrank_p)} | 中位数分割: ${r.km.median_split != null ? Number(r.km.median_split).toFixed(1) : '-'}`
      )
    );
  }
  // RCS / LOWESS
  if (r.rcs && r.rcs.plot_base64) {
    card.appendChild(el('h4', 'mo-s4head', 'RCS 限制立方样条'));
    const img = el('img', 'mo-plot');
    img.src = `data:image/png;base64,${r.rcs.plot_base64}`;
    img.alt = 'RCS';
    card.appendChild(img);
    card.appendChild(
      el(
        'p',
        'mo-muted mo-small mo-center',
        `Knots: ${knotList(r.rcs.knots).map((k) => Number(k).toFixed(1)).join(', ')} | Ref: ${r.rcs.reference != null ? Number(r.rcs.reference).toFixed(1) : '-'}`
      )
    );
  }
  if (r.lowess && r.lowess.plot_base64) {
    card.appendChild(el('h4', 'mo-s4head', 'LOWESS 平滑拟合'));
    const img = el('img', 'mo-plot');
    img.src = `data:image/png;base64,${r.lowess.plot_base64}`;
    img.alt = 'LOWESS';
    card.appendChild(img);
    card.appendChild(el('p', 'mo-muted mo-small mo-center', `n=${fmtN(r.lowess.n_samples)} samples`));
  }
  if (Array.isArray(r.log) && r.log.length) {
    card.appendChild(buildLogCard(r.log));
  }
}

function buildCoxTable(cox) {
  const wrap = el('div', 'mo-tablewrap');
  const table = el('table', 'mo-table mo-bordered');
  const thead = el('thead');
  const hr = el('tr');
  for (const th of ['Model', 'n', 'events', 'HR', '95% CI', 'p-value']) hr.appendChild(el('th', '', th));
  thead.appendChild(hr);
  table.appendChild(thead);
  const tbody = el('tbody');
  const models = cox.models || {};
  const defs = [
    ['Model 1: 单变量', models.model1],
    ['Model 2: 多变量部分调整', models.model2],
    ['Model 3: 多变量全调整', models.model3],
  ];
  defs.forEach(([label, m], idx) => {
    // ⑰② 钉死：统计量经 coxModelStats 归一（summary[0] 优先、旧顶层兼容）——
    // 直接读顶层 m.hr/m.ci_lower/m.p_value 在真实响应形状下恒 undefined → 三行全「-」
    const s = coxModelStats(m);
    const tr = el('tr', idx === 2 ? 'mo-row-yellow' : '');
    tr.appendChild(el('td', 'mo-cell-var', label));
    tr.appendChild(el('td', 'mo-cell-num', fmtN(s.n)));
    tr.appendChild(el('td', 'mo-cell-num', fmtN(s.events)));
    tr.appendChild(el('td', 'mo-cell-num', fmtN(s.hr)));
    tr.appendChild(el('td', 'mo-cell-num', s.ci_lower != null ? `${s.ci_lower} - ${s.ci_upper}` : '-'));
    tr.appendChild(el('td', 'mo-cell-num', fmtN(s.p_value)));
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

function buildPhTest(phTest) {
  const box = el('div', 'mo-mt16');
  box.appendChild(el('h4', 'mo-s4head', 'PH 假设检验 (Schoenfeld残差)'));
  const wrap = el('div', 'mo-tablewrap');
  const table = el('table', 'mo-table mo-bordered mo-small-table');
  const thead = el('thead');
  const hr = el('tr');
  for (const th of ['变量', 'p-value', '结果']) hr.appendChild(el('th', '', th));
  thead.appendChild(hr);
  table.appendChild(thead);
  const tbody = el('tbody');
  for (const t of phTest) {
    const tr = el('tr');
    tr.appendChild(el('td', '', t.variable));
    tr.appendChild(el('td', 'mo-cell-num', fmtN(t.p_value)));
    tr.appendChild(el('td', 'mo-cell-num', t.passed ? '✓ 满足' : '⚠ 违反'));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  box.appendChild(wrap);
  box.appendChild(el('p', 'mo-muted mo-small', 'p ≥ 0.05 PH假设满足；p < 0.05 需时变协变量或分层Cox'));
  return box;
}

function buildLogCard(log) {
  const card = el('div', 'mo-logcard');
  card.appendChild(el('h4', 'mo-s4head', '执行日志'));
  const box = el('div', 'mo-loglines');
  for (const l of log) {
    const row = el('div', 'mo-logline');
    row.appendChild(el('span', 'mo-console-logts', l.timestamp || ''));
    row.appendChild(el('span', 'mo-console-logstep', `[${l.step}]`));
    row.appendChild(el('span', '', l.message || l.detail || ''));
    box.appendChild(row);
  }
  card.appendChild(box);
  return card;
}

/* ==================== Step 4 亚组分析 ==================== */

export function renderStep4(container, state, actions) {
  container.innerHTML = '';
  const card = el('div', 'mo-card');
  card.appendChild(el('h3', 'mo-h2', STEP_CONTENT_TITLES[4]));
  card.appendChild(el('p', 'mo-muted', STEP_CONTENT_TITLES.s4desc));
  const s4 = state.step4;
  if (s4.running) {
    const box = el('div', 'mo-empty-hint');
    box.appendChild(el('span', 'mo-spinner mo-inline', ''));
    box.appendChild(el('span', '', s4.progress || '正在执行亚组分析...'));
    card.appendChild(box);
  } else if (s4.error) {
    const friendly = friendlyAnalysisError(s4.error);
    const box = el('div', 'mo-error-box');
    box.appendChild(el('span', '', `${friendly.title}：${friendly.detail}`));
    const retry = el('button', 'mo-btn mo-btn-outline mo-sm mo-ml8', '重试');
    retry.type = 'button';
    retry.addEventListener('click', () => actions.runStep4());
    box.appendChild(retry);
    card.appendChild(box);
  } else if (s4.result) {
    const r = s4.result;
    card.appendChild(el('h4', 'mo-s4head', '亚组分析结果'));
    if (r.plot_base64) {
      const img = el('img', 'mo-plot');
      img.src = `data:image/png;base64,${r.plot_base64}`;
      img.alt = 'Forest Plot';
      card.appendChild(img);
    }
    card.appendChild(buildSubgroupTable(r));
  } else {
    const empty = el('div', 'mo-empty-hint');
    const btn = el('button', 'mo-btn mo-btn-outline mo-lg', '开始亚组分析');
    btn.type = 'button';
    btn.addEventListener('click', () => actions.runStep4());
    empty.appendChild(btn);
    card.appendChild(empty);
  }
  if (s4.log && s4.log.length) card.appendChild(buildLogCard(s4.log));
  container.appendChild(card);
}

function buildSubgroupTable(r) {
  const wrap = el('div', 'mo-tablewrap');
  const table = el('table', 'mo-table mo-bordered');
  const thead = el('thead');
  const hr = el('tr');
  for (const th of ['亚组', 'N', 'Events', 'HR', '95% CI', 'P']) hr.appendChild(el('th', '', th));
  thead.appendChild(hr);
  table.appendChild(thead);
  const tbody = el('tbody');
  if (r.overall) {
    const tr = el('tr', 'mo-row-yellow mo-bold');
    tr.appendChild(el('td', '', 'Overall'));
    tr.appendChild(el('td', 'mo-cell-num', fmtN(r.overall.n)));
    tr.appendChild(el('td', 'mo-cell-num', fmtN(r.overall.events)));
    tr.appendChild(el('td', 'mo-cell-num', fmtN(r.overall.hr)));
    tr.appendChild(el('td', 'mo-cell-num', r.overall.ci_lower != null ? `${r.overall.ci_lower} - ${r.overall.ci_upper}` : '-'));
    tr.appendChild(el('td', 'mo-cell-num', fmtN(r.overall.p_value)));
    tbody.appendChild(tr);
  }
  for (const s of r.subgroups || []) {
    const tr = el('tr');
    tr.appendChild(el('td', '', s.subgroup));
    tr.appendChild(el('td', 'mo-cell-num', fmtN(s.n)));
    tr.appendChild(el('td', 'mo-cell-num', fmtN(s.events)));
    tr.appendChild(el('td', 'mo-cell-num', fmtN(s.hr)));
    tr.appendChild(el('td', 'mo-cell-num', s.ci_lower != null ? `${s.ci_lower} - ${s.ci_upper}` : '-'));
    tr.appendChild(el('td', 'mo-cell-num', fmtN(s.p_value)));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

/* ==================== Step 5 敏感性分析 ==================== */

export function renderStep5(container, state, actions) {
  container.innerHTML = '';
  const card = el('div', 'mo-card');
  card.appendChild(el('h3', 'mo-h2', STEP_CONTENT_TITLES[5]));
  card.appendChild(el('p', 'mo-muted', STEP_CONTENT_TITLES.s5desc));
  const s5 = state.step5;
  if (s5.running) {
    const box = el('div', 'mo-empty-hint');
    box.appendChild(el('span', 'mo-spinner mo-inline', ''));
    box.appendChild(el('span', '', s5.progress || '正在执行敏感性分析...'));
    card.appendChild(box);
  } else if (s5.error) {
    const friendly = friendlyAnalysisError(s5.error);
    const box = el('div', 'mo-error-box');
    box.appendChild(el('span', '', `${friendly.title}：${friendly.detail}`));
    const retry = el('button', 'mo-btn mo-btn-outline mo-sm mo-ml8', '重试');
    retry.type = 'button';
    retry.addEventListener('click', () => actions.runStep5());
    box.appendChild(retry);
    card.appendChild(box);
  } else if (s5.result) {
    const r = s5.result;
    const ev = r.e_value || {};
    card.appendChild(el('h4', 'mo-s4head', 'E-value 评估'));
    const grid = el('div', 'mo-eval-grid');
    grid.appendChild(buildEvalCell('E-value (点估计)', ev.e_value_point));
    grid.appendChild(buildEvalCell('E-value (CI 上限)', ev.e_value_ci));
    card.appendChild(grid);
    card.appendChild(buildScenarioTable(r.scenarios || []));
  } else {
    const empty = el('div', 'mo-empty-hint');
    const btn = el('button', 'mo-btn mo-btn-outline mo-lg', '开始敏感性分析');
    btn.type = 'button';
    btn.addEventListener('click', () => actions.runStep5());
    empty.appendChild(btn);
    card.appendChild(empty);
  }
  if (s5.log && s5.log.length) card.appendChild(buildLogCard(s5.log));
  container.appendChild(card);
}

function buildEvalCell(label, value) {
  const cell = el('div', 'mo-eval-cell');
  cell.appendChild(el('p', 'mo-eval-label', label));
  cell.appendChild(el('p', 'mo-eval-value', value != null ? String(value) : 'N/A'));
  return cell;
}

function buildScenarioTable(scenarios) {
  const wrap = el('div', 'mo-tablewrap');
  const table = el('table', 'mo-table mo-bordered');
  const thead = el('thead');
  const hr = el('tr');
  for (const th of ['Scenario', 'Description', 'N', 'HR', '95% CI', 'P']) hr.appendChild(el('th', '', th));
  thead.appendChild(hr);
  table.appendChild(thead);
  const tbody = el('tbody');
  scenarios.forEach((s, idx) => {
    const tr = el('tr', idx === 0 ? 'mo-row-yellow' : '');
    tr.appendChild(el('td', '', s.scenario || `S${idx + 1}`));
    tr.appendChild(el('td', 'mo-cell-desc', s.description || ''));
    tr.appendChild(el('td', 'mo-cell-num', fmtN(s.n)));
    tr.appendChild(el('td', 'mo-cell-num', fmtN(s.hr)));
    tr.appendChild(el('td', 'mo-cell-num', s.ci_lower != null ? `${s.ci_lower} - ${s.ci_upper}` : '-'));
    tr.appendChild(el('td', 'mo-cell-num', fmtN(s.p_value)));
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}
