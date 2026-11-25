/* DS-MIMIC-UI-001 · MIMIC 模块 UI 渲染（零依赖 DOM；售前方案台绿色风格）
   五步向导框架/守卫/Step1 表单/Step2 基线表——交互自 gongzuotai 移植；
   图表 SVG 由 mimic.js 纯函数构建（模拟数据，页面标注「示例」）。 */

import {
  STEPS,
  NEXT_LABELS,
  POPULATION_TYPES,
  CUSTOM_BASE_TYPES,
  CUSTOM_POPULATION_TYPES,
  OUTCOME_OPTIONS,
  COVARIATE_CATEGORIES,
  COVARIATE_OPTIONS,
  defaultFilters,
  canProceed,
  mockBaselineRows,
  kmSvg,
  forestSvg,
  baselineTableHtml,
} from './mimic.js';

/* ---------- 暴露因素：变量下拉数据模型 + 已选持久化 ---------- */

/** 已选暴露的 localStorage 键（刷新/返回仍在；隐私模式等不可用时降级为仅内存）。 */
const EXPOSURE_STORE_KEY = 'sqtl.scheme-studio.mimic.exposures';

let expDdOutside = null; // 面板外点击关闭（每次渲染先摘后挂，监听器不累积）

function saveExposures(exposures) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(EXPOSURE_STORE_KEY, JSON.stringify(exposures));
  } catch {
    /* 配额满/隐私模式：持久化降级为仅内存，不阻塞交互 */
  }
}

function loadStoredExposures() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(EXPOSURE_STORE_KEY);
    if (!raw) return null;
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return null;
    return arr
      .filter((e) => e && typeof e.name === 'string' && e.name)
      .map((e) => ({
        id: typeof e.id === 'string' && e.id ? e.id : `exp_${Date.now()}`,
        name: e.name,
        category: typeof e.category === 'string' && e.category ? e.category : '自定义',
        type: typeof e.type === 'string' && e.type ? e.type : 'lab',
        isCompound: Boolean(e.isCompound),
        rawMetrics: Array.isArray(e.rawMetrics) ? e.rawMetrics : [],
      }));
  } catch {
    return null; // 损坏数据不阻塞初始化
  }
}

/** 暴露下拉数据模型：COVARIATE_OPTIONS 按 COVARIATE_CATEGORIES 分组 + 关键词过滤
    （name/id 不区分大小写包含匹配）。纯函数，浏览器与测试共用。 */
export function expDropdownGroups(q) {
  const query = String(q || '').trim().toLowerCase();
  const groups = [];
  for (const cat of COVARIATE_CATEGORIES) {
    const options = COVARIATE_OPTIONS.filter(
      (o) =>
        o.category === cat.id &&
        (!query || o.name.toLowerCase().includes(query) || String(o.id).toLowerCase().includes(query))
    );
    if (options.length) groups.push({ category: cat, options });
  }
  return groups;
}

export function createMimicState() {
  const state = {
    filters: defaultFilters(),
    currentStep: 1,
    patientIdCount: 0,
    step2DataReady: false,
    step2DataMessage: '',
    baselineGenerated: false,
    customType: null,
    pipeline: null,
    expDropdown: { open: false, q: '', active: -1 }, // 暴露下拉瞬态 UI 态（不持久化）
  };
  const stored = loadStoredExposures();
  if (stored) state.filters.exposures = stored; // 刷新/返回再进：已选暴露恢复
  return state;
}

/* ---------- Step1 表单块 ---------- */

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function renderStep1(root, state, rerender) {
  const f = state.filters;
  const sec = el('div', 'mimic-sec');

  // 研究人群四选卡
  sec.appendChild(el('h3', 'mimic-h3', '研究人群 *'));
  const popGrid = el('div', 'mimic-grid4');
  for (const p of POPULATION_TYPES) {
    const card = el('button', 'mimic-card' + (f.populationType === p.value ? ' on' : ''));
    card.type = 'button';
    card.appendChild(el('div', 'mimic-card-t', p.title));
    card.appendChild(el('div', 'mimic-card-d', p.desc));
    card.addEventListener('click', () => {
      f.populationType = p.value;
      rerender();
    });
    popGrid.appendChild(card);
  }
  sec.appendChild(popGrid);

  // 自定义人群（基础人群/类型卡/合并症组增删/手动 ICD 输入）
  if (f.populationType === 'custom') {
    sec.appendChild(el('h3', 'mimic-h3', '自定义人群类型'));
    const baseGrid = el('div', 'mimic-grid2');
    for (const b of CUSTOM_BASE_TYPES) {
      const card = el('button', 'mimic-card' + (f.customBaseType === b.value ? ' on' : ''));
      card.type = 'button';
      card.appendChild(el('div', 'mimic-card-t', b.title));
      card.appendChild(el('div', 'mimic-card-d', b.desc));
      card.addEventListener('click', () => {
        f.customBaseType = b.value;
        rerender();
      });
      baseGrid.appendChild(card);
    }
    sec.appendChild(baseGrid);

    const typeGrid = el('div', 'mimic-grid2');
    for (const c of CUSTOM_POPULATION_TYPES) {
      const card = el('button', 'mimic-card' + (state.customType === c.value ? ' on' : ''));
      card.type = 'button';
      card.appendChild(el('div', 'mimic-card-t', `${c.emoji} ${c.title}`));
      card.appendChild(el('div', 'mimic-card-d', c.desc));
      card.addEventListener('click', () => {
        state.customType = c.value;
        f.icdCodes = [];
        f.operationIcdCodes = [];
        f.comorbidityGroups = [];
        rerender();
      });
      typeGrid.appendChild(card);
    }
    sec.appendChild(typeGrid);

    // 手动 ICD 输入（搜索/AI/浏览依赖服务端，第二期接；本期自定义输入 + 增删照搬）
    if (state.customType && state.customType !== 'disease_comorbidity') {
      sec.appendChild(el('h3', 'mimic-h3', '疾病 ICD 编码（自定义输入）'));
      const row = el('div', 'mimic-row');
      const input = el('input', 'mimic-input');
      input.placeholder = '每行一个或逗号分隔：E11 / E11% / 250%0 / I60, I61';
      row.appendChild(input);
      const addBtn = el('button', 'btn sm', '＋ 添加');
      addBtn.type = 'button';
      addBtn.addEventListener('click', () => {
        const parts = input.value.split(/[\n,，]/).map((s) => s.trim()).filter(Boolean);
        for (const code of parts) {
          const version = /^\d/.test(code) ? 'ICD-9' : 'ICD-10';
          if (!f.icdCodes.some((c) => c.code === code)) {
            f.icdCodes.push({ code, description: code, version });
          }
        }
        input.value = '';
        rerender();
      });
      row.appendChild(addBtn);
      sec.appendChild(row);
    }

    // 合并症组增删（疾病+合并症模式）
    if (state.customType === 'disease_comorbidity') {
      sec.appendChild(el('h3', 'mimic-h3', '合并症条件（各组之间取交集）'));
      const nameInput = el('input', 'mimic-input');
      nameInput.placeholder = '疾病组名称，如：2型糖尿病、高血压…';
      const codesInput = el('input', 'mimic-input');
      codesInput.placeholder = 'ICD 编码（逗号分隔），如：E11, I10';
      const row = el('div', 'mimic-row');
      row.appendChild(nameInput);
      row.appendChild(codesInput);
      const addBtn = el('button', 'btn sm', '＋ 添加组');
      addBtn.type = 'button';
      addBtn.addEventListener('click', () => {
        const name = nameInput.value.trim();
        const codes = codesInput.value.split(/[\n,，]/).map((s) => s.trim()).filter(Boolean);
        if (!name || !codes.length) {
          showToastLite('请填写组名称与至少一个 ICD 编码');
          return;
        }
        f.comorbidityGroups.push({
          id: `group_${Date.now()}`,
          name,
          icdCodes: codes.map((code) => ({ code, description: code })),
        });
        rerender();
      });
      row.appendChild(addBtn);
      sec.appendChild(row);
      f.comorbidityGroups.forEach((g, gi) => {
        const line = el('div', 'mimic-row mimic-tag');
        line.appendChild(el('span', '', `${gi + 1}. ${g.name}（${g.icdCodes.length} 个编码）`));
        const del = el('button', 'btn sm', '－ 删除');
        del.type = 'button';
        del.addEventListener('click', () => {
          f.comorbidityGroups.splice(gi, 1);
          rerender();
        });
        line.appendChild(del);
        sec.appendChild(line);
      });
    }
  }

  // 暴露因素（可增删）。主路径：变量清单多选下拉（可搜索/按分类分组/键盘上下与回车，
  // 数据源 mimic.js COVARIATE_OPTIONS×COVARIATE_CATEGORIES）；兜底不删：自由文本输入照旧，
  // 录入归「自定义」分组。
  sec.appendChild(el('h3', 'mimic-h3', '暴露因素（可选，用于指定重点关注的变量）'));
  const dd = state.expDropdown || (state.expDropdown = { open: false, q: '', active: -1 });
  const ddWrap = el('div', 'mimic-exp-dd');
  const ddRow = el('div', 'mimic-row');
  const ddInput = el('input', 'mimic-input');
  ddInput.placeholder = '🔍 搜索并选择暴露变量，如：乳酸、SOFA 评分…';
  ddInput.value = dd.q || '';
  ddInput.setAttribute('role', 'combobox');
  ddInput.setAttribute('aria-expanded', dd.open ? 'true' : 'false');
  ddInput.setAttribute('aria-label', '搜索并选择暴露变量');
  ddRow.appendChild(ddInput);
  const ddCaret = el('button', 'btn sm mimic-exp-caret', dd.open ? '▴ 收起清单' : '▾ 变量清单');
  ddCaret.type = 'button';
  ddCaret.setAttribute('aria-label', '展开或收起暴露变量清单');
  ddCaret.addEventListener('click', () => {
    dd.open = !dd.open;
    dd.active = -1;
    rerender();
  });
  ddRow.appendChild(ddCaret);
  ddWrap.appendChild(ddRow);
  const ddPanel = el('div', 'mimic-exp-panel');
  ddPanel.hidden = !dd.open;
  ddWrap.appendChild(ddPanel);
  sec.appendChild(ddWrap);
  sec.appendChild(el('p', 'tip', '下拉按分类分组，点选即成暴露标签（再点一次取消）；也可用下方自由文本添加「自定义」暴露'));

  // 面板列表：输入过滤只重建列表，不整表重渲染（输入框不丢焦点）
  const covCatName = (id) => (COVARIATE_CATEGORIES.find((c) => c.id === id) || { name: String(id) }).name;
  let ddItems = []; // [{ option, btn }] 当前可见项（扁平，供键盘导航）
  const paintDdActive = () => {
    ddItems.forEach((it, i) => it.btn.classList.toggle('hl', i === dd.active));
    const cur = ddItems[dd.active];
    if (cur) cur.btn.scrollIntoView({ block: 'nearest' });
  };
  const showDdPanel = () => {
    dd.open = true;
    ddPanel.hidden = false;
    ddCaret.textContent = '▴ 收起清单';
    ddInput.setAttribute('aria-expanded', 'true');
  };
  const hideDdPanel = () => {
    dd.open = false;
    ddPanel.hidden = true;
    ddCaret.textContent = '▾ 变量清单';
    ddInput.setAttribute('aria-expanded', 'false');
  };
  const pickExposure = (option) => {
    const at = f.exposures.findIndex((e) => e.name === option.name);
    if (at >= 0) f.exposures.splice(at, 1); // 已选再点=移除（多选 toggle 口径）
    else {
      // 数据结构不新增字段：沿用现有 name/category/type/isCompound/rawMetrics
      f.exposures.push({
        id: `exp_${Date.now()}`,
        name: option.name,
        category: covCatName(option.category),
        type: 'lab',
        isCompound: false,
        rawMetrics: [],
      });
    }
    saveExposures(f.exposures);
    rerender(); // dd.open 保持——面板重开在原过滤词上继续多选
  };
  const renderDdPanel = () => {
    ddPanel.innerHTML = '';
    ddItems = [];
    for (const g of expDropdownGroups(dd.q)) {
      ddPanel.appendChild(el('div', 'mimic-exp-group', g.category.name));
      for (const o of g.options) {
        const picked = f.exposures.some((e) => e.name === o.name);
        const item = el('button', 'mimic-exp-item' + (picked ? ' picked' : ''));
        item.type = 'button';
        item.setAttribute('role', 'option');
        item.appendChild(el('span', 'mimic-exp-item-name', o.name + (o.unit ? `（${o.unit}）` : '')));
        item.appendChild(el('span', 'mimic-exp-item-mark', picked ? '已选 ✓' : '＋ 添加'));
        item.addEventListener('click', () => pickExposure(o));
        ddPanel.appendChild(item);
        ddItems.push({ option: o, btn: item });
      }
    }
    if (!ddItems.length) {
      ddPanel.appendChild(el('p', 'mimic-exp-empty', '无匹配变量——可用下方自由文本输入，添加为「自定义」暴露'));
    }
    dd.active = Math.min(dd.active, ddItems.length - 1);
    paintDdActive();
  };
  renderDdPanel();
  ddInput.addEventListener('input', () => {
    dd.q = ddInput.value;
    dd.active = -1;
    showDdPanel();
    renderDdPanel();
  });
  ddInput.addEventListener('focus', () => {
    if (!dd.open) {
      showDdPanel();
      renderDdPanel();
    }
  });
  ddInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (!ddItems.length) return;
      showDdPanel();
      const n = ddItems.length;
      dd.active = ev.key === 'ArrowDown' ? (dd.active + 1) % n : (dd.active - 1 + n) % n;
      paintDdActive();
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      if (dd.open && dd.active >= 0 && ddItems[dd.active]) ddItems[dd.active].btn.click();
    } else if (ev.key === 'Escape') {
      if (dd.open) hideDdPanel();
    }
  });
  if (expDdOutside) document.removeEventListener('pointerdown', expDdOutside);
  expDdOutside = (ev) => {
    if (!dd.open) return;
    if (ev.target instanceof Node && ddWrap.contains(ev.target)) return;
    hideDdPanel();
  };
  document.addEventListener('pointerdown', expDdOutside);
  queueMicrotask(() => { if (dd.open && ddInput.isConnected) ddInput.focus(); }); // 选后重开仍可继续键入

  // 兜底：自由文本输入（原能力保留，录入归「自定义」分组）
  const expRow = el('div', 'mimic-row');
  const expInput = el('input', 'mimic-input');
  expInput.placeholder = '兜底：输入自定义暴露名称，如：机械通气…';
  expRow.appendChild(expInput);
  const expAdd = el('button', 'btn sm', '＋ 添加自定义暴露');
  expAdd.type = 'button';
  expAdd.addEventListener('click', () => {
    const name = expInput.value.trim();
    if (!name) {
      showToastLite('请输入暴露因素名称');
      return;
    }
    f.exposures.push({ id: `exp_${Date.now()}`, name, category: '自定义', type: 'lab', isCompound: false, rawMetrics: [] });
    saveExposures(f.exposures);
    expInput.value = '';
    rerender();
  });
  expRow.appendChild(expAdd);
  sec.appendChild(expRow);
  f.exposures.forEach((exp, i) => {
    const line = el('div', 'mimic-row mimic-tag');
    line.appendChild(el('span', '', `${exp.name}（${exp.category}）`));
    const del = el('button', 'btn sm', '－ 移除');
    del.type = 'button';
    del.addEventListener('click', () => {
      f.exposures.splice(i, 1);
      saveExposures(f.exposures);
      rerender();
    });
    line.appendChild(del);
    sec.appendChild(line);
  });

  // 结局变量（单选）
  sec.appendChild(el('h3', 'mimic-h3', '结局变量'));
  const outGrid = el('div', 'mimic-gridflex');
  for (const o of OUTCOME_OPTIONS) {
    const card = el('button', 'mimic-card sm' + (f.outcomes.includes(o.key) ? ' on' : ''));
    card.type = 'button';
    card.appendChild(el('div', 'mimic-card-t', o.name));
    card.addEventListener('click', () => {
      f.outcomes = [o.key]; // 单选（旧版 toggleOutcome 同口径）
      rerender();
    });
    outGrid.appendChild(card);
  }
  sec.appendChild(outGrid);

  // 协变量筛选（分类折叠 + 勾选，默认选中集来自 defaultFilters）
  sec.appendChild(el('h3', 'mimic-h3', '协变量筛选'));
  const selected = new Set(f.covariates);
  const catsBox = el('div', 'mimic-cats');
  for (const cat of COVARIATE_CATEGORIES) {
    const opts = COVARIATE_OPTIONS.filter((o) => o.category === cat.id);
    if (!opts.length) continue;
    const det = el('details', 'mimic-cat');
    const sum = el('summary', '', `${cat.name}（${opts.length}）`);
    det.appendChild(sum);
    for (const o of opts) {
      const line = el('label', 'mimic-check');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      const sub = makeSubKey(o);
      cb.checked = selected.has(sub);
      cb.addEventListener('change', () => {
        if (cb.checked) f.covariates.push(sub);
        else {
          f.covariates = f.covariates.filter((c) => !String(c).startsWith(o.id));
        }
        rerender();
      });
      line.appendChild(cb);
      line.appendChild(el('span', '', o.name + (o.unit ? `（${o.unit}）` : '')));
      det.appendChild(line);
    }
    catsBox.appendChild(det);
  }
  sec.appendChild(catsBox);
  sec.appendChild(el('p', 'tip', `已选协变量 ${f.covariates.length} 项`));

  // 数据筛选标准（年龄/性别/入院时长/首次入院/剔除缺失）
  sec.appendChild(el('h3', 'mimic-h3', '数据筛选标准'));
  const std = el('div', 'mimic-grid4');
  const ageMin = numField(String(f.ageMin), (v) => { f.ageMin = Number(v) || 0; });
  ageMin.querySelector('span').textContent = '最小年龄';
  std.appendChild(ageMin);
  const ageMax = numField(String(f.ageMax), (v) => { f.ageMax = Number(v) || 0; });
  ageMax.querySelector('span').textContent = '最大年龄';
  std.appendChild(ageMax);
  const los = numField(String(f.losMin), (v) => { f.losMin = Number(v) || 0; });
  los.querySelector('span').textContent = '最短入院时长（小时）';
  std.appendChild(los);
  const genderWrap = el('div', 'mimic-num');
  genderWrap.appendChild(el('span', '', '性别'));
  const gSel = el('select', 'mimic-input');
  for (const g of ['不限', '男', '女']) {
    const o = el('option', '', g);
    o.value = g;
    gSel.appendChild(o);
  }
  gSel.value = f.gender;
  gSel.addEventListener('change', () => { f.gender = gSel.value; });
  genderWrap.appendChild(gSel);
  std.appendChild(genderWrap);
  sec.appendChild(std);
  const first = el('label', 'mimic-check');
  const fc = document.createElement('input');
  fc.type = 'checkbox';
  fc.checked = f.onlyFirstAdmission !== false;
  fc.addEventListener('change', () => { f.onlyFirstAdmission = fc.checked; });
  first.appendChild(fc);
  first.appendChild(el('span', '', '仅首次入院'));
  sec.appendChild(first);
  const exc = el('label', 'mimic-check');
  const ec = document.createElement('input');
  ec.type = 'checkbox';
  ec.checked = f.excludeMissingExposure !== false;
  ec.addEventListener('change', () => { f.excludeMissingExposure = ec.checked; });
  exc.appendChild(ec);
  exc.appendChild(el('span', '', '剔除缺失暴露因素原始指标的患者'));
  sec.appendChild(exc);

  // 计算人群数量（模拟：示例数据标注）+ 验证守卫
  const calcRow = el('div', 'gen-area');
  const calcBtn = el('button', 'btn sm', '计算人群数量');
  calcBtn.type = 'button';
  const calcOut = el('span', 'hint');
  calcBtn.addEventListener('click', () => {
    // 第二期接真实 /api/calculate-population-size；本期模拟：示例数量与流程
    f.populationCountValidated = true;
    f.filteredPopulationCount = f.filteredPopulationCount || 1286; // 示例
    state.pipeline = [
      { step: '脓毒症/ICU/住院基础人群', count: 2100, excluded: 0 },
      { step: '年龄 18-120 + 首次入院', count: 1620, excluded: 480 },
      { step: '剔除缺失暴露原始指标', count: 1286, excluded: 334 },
    ];
    rerender();
  });
  calcRow.appendChild(calcBtn);
  calcRow.appendChild(calcOut);
  sec.appendChild(calcRow);
  if (f.populationCountValidated) {
    const pipe = el('div', 'mimic-pipe');
    pipe.appendChild(el('b', '', `示例：筛选后人群 ${f.filteredPopulationCount} 例（模拟数据）`));
    for (const p of state.pipeline || []) {
      pipe.appendChild(el('div', 'tip', `${p.step}：${p.count} 例（剔除 ${p.excluded}）`));
    }
    pipe.appendChild(el('p', 'tip', '⚠ 示例数据（第二期接真实 MIMIC-IV 查询）'));
    sec.appendChild(pipe);
  } else {
    sec.appendChild(el('p', 'tip', '尚未验证人群数量——计算通过后才能进入下一步（守卫条件）'));
  }
  root.appendChild(sec);
}

function numField(value, onChange) {
  const wrap = document.createElement('div');
  wrap.className = 'mimic-num';
  const span = document.createElement('span');
  wrap.appendChild(span);
  const input = document.createElement('input');
  input.className = 'mimic-input';
  input.value = value;
  input.addEventListener('input', () => onChange(input.value));
  wrap.appendChild(input);
  return wrap;
}

function makeSubKey(option) {
  const hasWindow = !['demographics', 'comorbidities_charlson', 'vital'].includes(option.category) && option.id !== 'los_hospital';
  return hasWindow ? `${option.id}_whole_stay_max` : option.id;
}

function showToastLite(msg) {
  // 独立轻提示（模块自含，不依赖宿主页 toast）
  let t = document.getElementById('mimicToastLite');
  if (!t) {
    t = document.createElement('div');
    t.id = 'mimicToastLite';
    t.className = 'mimic-toast';
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(t._timer);
  t._timer = setTimeout(() => { t.hidden = true; }, 2400);
}

/* ---------- Step2 基线表（模拟数据示例） ---------- */

function renderStep2(root, state, rerender) {
  const sec = el('div', 'mimic-sec');
  sec.appendChild(el('h3', 'mimic-h3', '📊 Table 1 临床基线表'));
  if (!state.baselineGenerated) {
    const row = el('div', 'gen-area');
    const btn = el('button', 'btn sm', '生成基线表（示例数据）');
    btn.type = 'button';
    btn.addEventListener('click', () => {
      state.baselineGenerated = true;
      state.patientIdCount = state.filters.filteredPopulationCount || 412;
      state.step2DataReady = true;
      rerender();
    });
    row.appendChild(btn);
    row.appendChild(el('span', 'hint', '模拟示例数据 · 第二期接真实 MIMIC-IV 查询'));
    sec.appendChild(row);
    sec.appendChild(el('p', 'tip', '暂无数据，请先生成 Table 1'));
    root.appendChild(sec);
    return;
  }
  sec.appendChild(el('p', 'tip', `示例数据 · 患者数 ${state.patientIdCount} 例 · 分组：存活组/死亡组（结局=住院死亡）`));
  sec.insertAdjacentHTML('beforeend', baselineTableHtml(mockBaselineRows()));
  sec.appendChild(el('p', 'tip', '示例基线表（第二期接真实 MIMIC-IV 与 R gtsummary 管线）'));
  root.appendChild(sec);
}

/* ---------- Step3-5（第二批：示例数据面板，第二期接真实分析管线） ---------- */

const MOCK_COX_ROWS = [
  { variable: '暴露因素（连续）', hr: '1.12', lo: '1.04', hi: '1.21', p: '0.002' },
  { variable: '年龄（每 10 岁）', hr: '1.18', lo: '1.11', hi: '1.26', p: '<0.001' },
  { variable: 'Charlson 指数', hr: '1.09', lo: '1.03', hi: '1.16', p: '0.003' },
  { variable: '机械通气 = 是', hr: '1.61', lo: '1.28', hi: '2.03', p: '<0.001' },
  { variable: '血乳酸（log）', hr: '1.31', lo: '1.18', hi: '1.46', p: '<0.001' },
];

const MOCK_SENS_ROWS = [
  { variable: '主分析（连续暴露）', hr: '1.12', lo: '1.04', hi: '1.21', p: 'ref' },
  { variable: '暴露二分（>中位数）', hr: '1.28', lo: '1.05', hi: '1.56', p: '0.015' },
  { variable: '剔除 48h 内死亡', hr: '1.09', lo: '1.01', hi: '1.18', p: '0.028' },
  { variable: '替代暴露定义（首 24h 均值）', hr: '1.15', lo: '1.06', hi: '1.25', p: '0.001' },
];

function coxTableHtml(rows) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  let html =
    '<table class="mimic-table"><thead><tr><th>Variable</th><th>HR</th><th>95%CI 下</th><th>95%CI 上</th><th>p</th></tr></thead><tbody>';
  for (const r of rows) {
    html += `<tr><td>${esc(r.variable)}</td><td>${esc(r.hr)}</td><td>${esc(r.lo)}</td><td>${esc(r.hi)}</td><td>${esc(r.p)}</td></tr>`;
  }
  return html + '</tbody></table>';
}

function renderStep3(root) {
  const sec = el('div', 'mimic-sec');
  sec.appendChild(el('h3', 'mimic-h3', 'Kaplan-Meier 生存曲线'));
  sec.insertAdjacentHTML('beforeend', kmSvg());
  sec.appendChild(el('h3', 'mimic-h3', 'Cox 比例风险回归'));
  sec.insertAdjacentHTML('beforeend', coxTableHtml(MOCK_COX_ROWS));
  sec.appendChild(el('p', 'tip', '示例数据 · RCS 剂量反应与 LOWESS 平滑面板随第二期真实管线交付'));
  root.appendChild(sec);
}

function renderStep4(root) {
  const sec = el('div', 'mimic-sec');
  sec.appendChild(el('h3', 'mimic-h3', '亚组分层森林图'));
  sec.insertAdjacentHTML('beforeend', forestSvg());
  sec.appendChild(
    el('p', 'tip', '交互检验：年龄×暴露 P=0.18、性别×暴露 P=0.42（示例数据）——交互不显著，效应方向各亚组一致')
  );
  root.appendChild(sec);
}

function renderStep5(root) {
  const sec = el('div', 'mimic-sec');
  sec.appendChild(el('h3', 'mimic-h3', '敏感性分析（不同暴露定义/阈值）'));
  sec.insertAdjacentHTML('beforeend', coxTableHtml(MOCK_SENS_ROWS));
  sec.appendChild(el('h3', 'mimic-h3', 'E-value'));
  sec.appendChild(
    el('p', 'tip', 'E-value = 1.41（点估计）/ 1.13（CI 下限）：需未测混杂与暴露关联强度超过该值才能解释当前结果（示例数据）')
  );
  root.appendChild(sec);
}

/* ---------- 主渲染入口 ---------- */

export function renderMimicWizard(root, state) {
  const rerender = () => renderMimicWizard(root, state);
  root.innerHTML = '';
  const guard = canProceed(state.currentStep, state);
  // 步骤指示器
  const ind = el('div', 'mimic-ind');
  STEPS.forEach((s, i) => {
    ind.appendChild(
      el('div', 'mimic-ind-step' + (state.currentStep === s.id ? ' on' : state.currentStep > s.id ? ' done' : ''),
        `${i + 1}. ${s.title}`)
    );
  });
  root.appendChild(ind);
  // 步骤内容
  const content = el('div', 'mimic-content');
  switch (state.currentStep) {
    case 1: renderStep1(content, state, rerender); break;
    case 2: renderStep2(content, state, rerender); break;
    case 3: renderStep3(content); break;
    case 4: renderStep4(content); break;
    case 5: renderStep5(content); break;
  }
  root.appendChild(content);
  // 上一步/下一步 + 守卫提示
  const nav = el('div', 'gen-area mimic-nav');
  const prev = el('button', 'btn', '上一步');
  prev.type = 'button';
  prev.disabled = state.currentStep === 1;
  prev.addEventListener('click', () => {
    if (state.currentStep > 1) {
      state.currentStep -= 1;
      rerender();
    }
  });
  nav.appendChild(prev);
  if (state.currentStep < STEPS.length) {
    const next = el('button', 'btn primary', NEXT_LABELS[state.currentStep] || '下一步');
    next.type = 'button';
    next.disabled = !guard;
    next.addEventListener('click', () => {
      state.currentStep += 1;
      rerender();
    });
    nav.appendChild(next);
    if (state.currentStep === 1 && !guard) {
      nav.appendChild(el('span', 'hint', '守卫：请先选择人群类型并完成「计算人群数量」'));
    }
    if (state.currentStep === 2 && !guard) {
      nav.appendChild(el('span', 'hint', state.step2DataMessage || '守卫：请先生成基线表（示例数据）'));
    }
  }
  root.appendChild(nav);
  // 结果状态条（第二批扩展为生存/森林/敏感性图表区）
  root.appendChild(el('p', 'tip', '示例数据声明：本模块当前全部为模拟示例数据，真实 MIMIC-IV 查询为第二期。'));
}
