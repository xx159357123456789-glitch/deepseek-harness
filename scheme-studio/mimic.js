/* DS-MIMIC-UI-001 · MIMIC 模块前端内核（零依赖；UI/交互/数据模型自 gongzuotai 移植）
   第一批：步骤框架 + Step1 研究人群配置 + Step2 基线表（模拟数据，页面明确标注「示例」）。
   真实 MIMIC-IV 查询为第二期；本模块全部图表为 SVG 字符串构建（可在 Node 测试）。 */

/* ---------- 步骤定义（旧版 lib/steps.ts 逐字移植） ---------- */

export const STEPS = [
  { id: 1, title: '研究人群配置', description: '选择研究人群类型、暴露因素、结局因素和数据筛选标准' },
  { id: 2, title: '生成基线表', description: '根据筛选条件生成临床基线表 (Table 1)' },
  { id: 3, title: '生存与关联分析', description: 'Cox比例风险回归 + Kaplan-Meier生存曲线 + RCS剂量反应 + LOWESS平滑' },
  { id: 4, title: '亚组分析', description: '分层森林图 + 交互检验，评估暴露效应在各亚组中的一致性' },
  { id: 5, title: '敏感性分析', description: 'E-value评估 + 不同阈值/exposure定义的敏感性验证' },
];

export const NEXT_LABELS = {
  1: '下一步：生成基线表',
  2: '下一步：生存分析',
  3: '下一步：亚组分析',
  4: '下一步：敏感性分析',
};

/* ---------- 人群与结局选项（旧版 StepContent.tsx 移植） ---------- */

export const POPULATION_TYPES = [
  { value: 'sepsis', title: '脓毒症人群', desc: 'sepsis3表中的脓毒症患者' },
  { value: 'icu', title: 'ICU人群', desc: '首次入住ICU的患者' },
  { value: 'hospital', title: '住院人群', desc: '首次住院的患者' },
  { value: 'custom', title: '自定义人群', desc: '自定义研究人群' },
];

export const CUSTOM_BASE_TYPES = [
  { value: 'icu', title: 'ICU人群', desc: '首次入住ICU的患者' },
  { value: 'hospital', title: '住院人群', desc: '首次住院的患者' },
];

export const CUSTOM_POPULATION_TYPES = [
  { value: 'disease', emoji: '🔬', title: '研究疾病', desc: '有该疾病的所有患者' },
  { value: 'disease_comorbidity', emoji: '🧬', title: '疾病+合并症', desc: '有某疾病且合并另一疾病' },
  { value: 'post_operation_disease', emoji: '🏥', title: '术后患病', desc: '做过某手术后得某病' },
  { value: 'disease_operation', emoji: '🔪', title: '疾病手术', desc: '有某病且做了某手术' },
];

export const OUTCOME_OPTIONS = [
  { name: '住院死亡（全程）', key: 'hospital_mortality' },
  { name: 'ICU死亡', key: 'icu_mortality' },
  { name: '7天内死亡', key: 'mortality_7d' },
  { name: '28天内死亡', key: 'mortality_28d' },
  { name: '365天内死亡', key: 'mortality_365d' },
];

/* ---------- 协变量（旧版 types.ts COVARIATE_OPTIONS/COVARIATE_CATEGORIES 移植） ---------- */

export const COVARIATE_CATEGORIES = [
  { id: 'demographics', name: '人口统计学' },
  { id: 'comorbidities_charlson', name: '合并症(Charlson)' },
  { id: 'vital', name: '生命体征' },
  { id: 'blood', name: '血常规' },
  { id: 'biochemistry', name: '生化指标' },
  { id: 'electrolyte', name: '电解质' },
  { id: 'blood_gas', name: '血气分析' },
  { id: 'infection', name: '感染标志物' },
  { id: 'coagulation', name: '凝血功能' },
];

/** 协变量清单（id/名称/分类/单位/默认选中——与旧版逐条对齐；子选项窗口×统计由 makeCovSubOptions 生成）。 */
export const COVARIATE_OPTIONS = [
  // 人口统计学（无时间窗口）
  { id: 'age', name: '年龄', category: 'demographics', unit: '岁', defaultSelected: true },
  { id: 'gender', name: '性别', category: 'demographics', defaultSelected: true },
  { id: 'race', name: '种族', category: 'demographics' },
  { id: 'race_black', name: '种族-黑人', category: 'demographics', defaultSelected: true },
  { id: 'race_white', name: '种族-白人', category: 'demographics', defaultSelected: true },
  { id: 'race_asian', name: '种族-亚洲人', category: 'demographics', defaultSelected: true },
  { id: 'race_other', name: '种族-其他', category: 'demographics', defaultSelected: true },
  { id: 'los_hospital', name: '住院天数', category: 'demographics', unit: '天', defaultSelected: true },
  // 合并症(Charlson)（无时间窗口）
  { id: 'myocardial_infarct', name: '心肌梗死', category: 'comorbidities_charlson', defaultSelected: true },
  { id: 'congestive_heart_failure', name: '充血性心力衰竭', category: 'comorbidities_charlson', defaultSelected: true },
  { id: 'peripheral_vascular_disease', name: '外周血管疾病', category: 'comorbidities_charlson', defaultSelected: true },
  { id: 'cerebrovascular_disease', name: '脑血管疾病', category: 'comorbidities_charlson', defaultSelected: true },
  { id: 'dementia', name: '痴呆', category: 'comorbidities_charlson', defaultSelected: true },
  { id: 'chronic_pulmonary_disease', name: '慢性肺病', category: 'comorbidities_charlson', defaultSelected: true },
  { id: 'rheumatic_disease', name: '风湿病', category: 'comorbidities_charlson', defaultSelected: true },
  { id: 'peptic_ulcer_disease', name: '消化性溃疡', category: 'comorbidities_charlson', defaultSelected: true },
  { id: 'mild_liver_disease', name: '轻度肝病', category: 'comorbidities_charlson', defaultSelected: true },
  { id: 'diabetes_without_cc', name: '糖尿病(无并发症)', category: 'comorbidities_charlson', defaultSelected: true },
  { id: 'diabetes_with_cc', name: '糖尿病(有并发症)', category: 'comorbidities_charlson', defaultSelected: true },
  { id: 'paraplegia', name: '截瘫', category: 'comorbidities_charlson', defaultSelected: true },
  { id: 'renal_disease', name: '肾病', category: 'comorbidities_charlson', defaultSelected: true },
  { id: 'malignant_cancer', name: '恶性肿瘤', category: 'comorbidities_charlson', defaultSelected: true },
  { id: 'severe_liver_disease', name: '重度肝病', category: 'comorbidities_charlson', defaultSelected: true },
  { id: 'metastatic_solid_tumor', name: '转移性实体瘤', category: 'comorbidities_charlson', defaultSelected: true },
  { id: 'charlson_comorbidity_index', name: 'Charlson合并症指数', category: 'comorbidities_charlson', unit: '分', defaultSelected: true },
  { id: 'age_score', name: '年龄评分(Charlson)', category: 'comorbidities_charlson', unit: '分', defaultSelected: true },
  // 生命体征评分（无时间窗口）
  { id: 'sofa', name: 'SOFA评分', category: 'vital', unit: '分' },
  { id: 'apsiii', name: 'APS III评分', category: 'vital', unit: '分' },
  { id: 'sirs', name: 'SIRS评分', category: 'vital', unit: '分' },
  // 血常规
  { id: 'wbc', name: '白细胞计数', category: 'blood', unit: '10^9/L', defaultSelected: true },
  { id: 'hemoglobin', name: '血红蛋白', category: 'blood', unit: 'g/dL', defaultSelected: true },
  { id: 'hematocrit', name: '红细胞压积', category: 'blood', unit: '%', defaultSelected: true },
  { id: 'platelet', name: '血小板计数', category: 'blood', unit: '10^9/L', defaultSelected: true },
  { id: 'rbc', name: '红细胞计数', category: 'blood', unit: '10^12/L' },
  { id: 'mcv', name: '平均红细胞体积', category: 'blood', unit: 'fL' },
  { id: 'mch', name: '平均红细胞血红蛋白量', category: 'blood', unit: 'pg' },
  { id: 'mchc', name: '平均红细胞血红蛋白浓度', category: 'blood', unit: 'g/dL' },
  { id: 'rdw', name: '红细胞分布宽度', category: 'blood', unit: '%' },
  { id: 'neutrophil', name: '中性粒细胞', category: 'blood', unit: '10^9/L' },
  { id: 'lymphocyte', name: '淋巴细胞', category: 'blood', unit: '10^9/L' },
  // 生化指标
  { id: 'creatinine', name: '肌酐', category: 'biochemistry', unit: 'mg/dL', defaultSelected: true },
  { id: 'bun', name: '尿素氮', category: 'biochemistry', unit: 'mg/dL', defaultSelected: true },
  { id: 'glucose', name: '血糖', category: 'biochemistry', unit: 'mg/dL', defaultSelected: true },
  { id: 'albumin', name: '白蛋白', category: 'biochemistry', unit: 'g/dL' },
  { id: 'bilirubin', name: '胆红素', category: 'biochemistry', unit: 'mg/dL' },
  { id: 'ast', name: 'AST', category: 'biochemistry', unit: 'U/L' },
  { id: 'alt', name: 'ALT', category: 'biochemistry', unit: 'U/L' },
  // 电解质
  { id: 'sodium', name: '钠', category: 'electrolyte', unit: 'mEq/L', defaultSelected: true },
  { id: 'potassium', name: '钾', category: 'electrolyte', unit: 'mEq/L', defaultSelected: true },
  { id: 'chloride', name: '氯', category: 'electrolyte', unit: 'mEq/L' },
  { id: 'bicarbonate', name: '碳酸氢盐', category: 'electrolyte', unit: 'mEq/L', defaultSelected: true },
  { id: 'calcium', name: '钙', category: 'electrolyte', unit: 'mg/dL', defaultSelected: true },
  { id: 'aniongap', name: '阴离子间隙', category: 'electrolyte', unit: 'mEq/L', defaultSelected: true },
  // 血气分析
  { id: 'ph', name: 'pH值', category: 'blood_gas' },
  { id: 'pao2', name: 'PaO2', category: 'blood_gas', unit: 'mmHg' },
  { id: 'paco2', name: 'PaCO2', category: 'blood_gas', unit: 'mmHg' },
  { id: 'lactate', name: '乳酸', category: 'blood_gas', unit: 'mmol/L' },
  // 感染标志物
  { id: 'crp', name: 'CRP', category: 'infection', unit: 'mg/L' },
  // 凝血功能
  { id: 'inr', name: 'INR', category: 'coagulation' },
  { id: 'pt', name: 'PT', category: 'coagulation', unit: 'seconds' },
  { id: 'ptt', name: 'PTT', category: 'coagulation', unit: 'seconds' },
  { id: 'fibrinogen', name: '纤维蛋白原', category: 'coagulation', unit: 'mg/dL' },
  { id: 'ddimer', name: 'D-二聚体', category: 'coagulation', unit: 'ug/mL' },
];

export const TIME_WINDOWS = [
  { id: 'first_24h', label: '24小时' },
  { id: 'first_48h', label: '48小时' },
  { id: 'first_72h', label: '72小时' },
  { id: 'whole_stay', label: '全程' },
];

export const STATISTICS = [
  { id: 'min', label: '最小值' },
  { id: 'max', label: '最大值' },
  { id: 'mean', label: '平均值' },
];

/** 协变量子选项生成（窗口×统计；无窗口协变量为单条空标签——旧版 generateSubOptions）。 */
export function makeCovSubOptions(baseId, hasTimeWindows = true) {
  if (!hasTimeWindows) return [{ id: baseId, timeWindow: '', statistic: '', label: '' }];
  const options = [];
  for (const tw of TIME_WINDOWS) {
    for (const stat of STATISTICS) {
      options.push({
        id: `${baseId}_${tw.id}_${stat.id}`,
        timeWindow: tw.id,
        statistic: stat.id,
        label: `${tw.label}${stat.label}`,
      });
    }
  }
  return options;
}

/** 默认过滤器（旧版 DEFAULT_FILTERS 移植；协变量默认集按 defaultSelected 展开为子选项首键）。 */
export function defaultFilters() {
  const covariates = [];
  for (const o of COVARIATE_OPTIONS) {
    if (!o.defaultSelected) continue;
    const hasWindow = !['demographics', 'comorbidities_charlson', 'vital'].includes(o.category) && o.id !== 'los_hospital';
    if (hasWindow) {
      covariates.push(...makeCovSubOptions(o.id, true).filter((s) => s.timeWindow === 'whole_stay').map((s) => s.id));
    } else {
      covariates.push(o.id);
    }
  }
  return {
    populationType: 'sepsis',
    customBaseType: 'icu',
    customType: undefined,
    disease: '',
    icdCodes: [],
    operationIcdCodes: [],
    comorbidityGroups: [],
    ageMin: 18,
    ageMax: 120,
    losMin: 24,
    gender: '不限',
    exposures: [],
    outcomes: ['hospital_mortality'],
    covariates,
    excludeMissingExposure: true,
    onlyFirstAdmission: true,
    minAdmissionHours: 0,
    populationCountValidated: false,
    filteredPopulationCount: 0,
  };
}

/* ---------- 守卫（旧版 MimicApp.tsx canProceed 条件移植） ---------- */

/** Step1 守卫：人群类型已选 且 人群数量已验证（populationCountValidated）。 */
export function canProceedStep1(filters) {
  return Boolean(filters && filters.populationType && filters.populationCountValidated);
}

/** Step2 守卫：Step1 产出患者 ID 数 > 0 且基线数据就绪。 */
export function canProceedStep2(patientIdCount, step2DataReady) {
  return (patientIdCount || 0) > 0 && Boolean(step2DataReady);
}

/** 守卫主入口：currentStep 对应的 canProceed（模拟模式下 Step2 由「生成基线表」产数）。 */
export function canProceed(currentStep, state) {
  if (currentStep === 1) return canProceedStep1(state.filters);
  if (currentStep === 2) return canProceedStep2(state.patientIdCount, state.step2DataReady);
  return true; // 3-5 步无额外守卫（旧版同口径）
}

/* ---------- 模拟数据（页面明确标注「示例」；第二期接真实 MIMIC-IV） ---------- */

/** 示例候选文献级基线表行（Table 1：Variable/Overall/存活组/死亡组/p-value）。 */
export function mockBaselineRows() {
  return [
    { variable: 'n', overall: '412', alive: '352', dead: '60', p: '—' },
    { variable: '年龄, 岁 (mean ± SD)', overall: '66.3 ± 15.1', alive: '65.1 ± 14.7', dead: '72.0 ± 14.2', p: '<0.001' },
    { variable: '性别 = 男 (%)', overall: '236 (57.3%)', alive: '198 (56.3%)', dead: '38 (63.3%)', p: '0.312' },
    { variable: 'ICU 住院时长, 天 (median [IQR])', overall: '3.4 [2.1, 5.6]', alive: '3.2 [2.0, 5.1]', dead: '5.0 [2.9, 8.3]', p: '<0.001' },
    { variable: 'Charlson 合并症指数 (median [IQR])', overall: '2 [1, 4]', alive: '2 [1, 3]', dead: '4 [2, 6]', p: '<0.001' },
    { variable: '血乳酸, mmol/L (median [IQR])', overall: '2.1 [1.4, 3.3]', alive: '1.9 [1.3, 2.8]', dead: '3.6 [2.2, 5.4]', p: '<0.001' },
    { variable: '机械通气 = 是 (%)', overall: '168 (40.8%)', alive: '128 (36.4%)', dead: '40 (66.7%)', p: '<0.001' },
    { variable: '糖尿病 = 是 (%)', overall: '131 (31.8%)', alive: '108 (30.7%)', dead: '23 (38.3%)', p: '0.215' },
  ];
}

/** 示例 KM 生存曲线（两组，时间-生存率折线；示例数据）。 */
export function mockKmCurves() {
  const alive = { group: '存活组', points: [[0, 1], [2, 0.97], [5, 0.93], [10, 0.88], [15, 0.84], [20, 0.81], [25, 0.79], [30, 0.78]] };
  const dead = { group: '死亡组', points: [[0, 1], [2, 0.9], [5, 0.78], [10, 0.64], [15, 0.53], [20, 0.45], [25, 0.4], [30, 0.38]] };
  return [alive, dead];
}

/** 示例亚组森林图数据（亚组/OR/95%CI；示例数据）。 */
export function mockForestRows() {
  return [
    { subgroup: '年龄 < 65', or: 0.82, lo: 0.61, hi: 1.1 },
    { subgroup: '年龄 ≥ 65', or: 1.24, lo: 0.95, hi: 1.62 },
    { subgroup: '男性', or: 0.93, lo: 0.7, hi: 1.24 },
    { subgroup: '女性', or: 1.08, lo: 0.78, hi: 1.5 },
    { subgroup: '无糖尿病', or: 1.15, lo: 0.85, hi: 1.56 },
    { subgroup: '糖尿病', or: 0.88, lo: 0.6, hi: 1.29 },
    { subgroup: '机械通气', or: 1.42, lo: 1.02, hi: 1.98 },
    { subgroup: '非机械通气', or: 0.86, lo: 0.62, hi: 1.19 },
  ];
}

/* ---------- SVG 图表构建（纯字符串，Node 可测） ---------- */

const SVG_W = 560;
const SVG_H = 280;
const SVG_PAD = { l: 46, r: 16, t: 16, b: 34 };

function kmAxis(points) {
  const xs = points.flatMap((p) => p.points.map((q) => q[0]));
  return { xMax: Math.max(1, ...xs), yMax: 1, yMin: 0 };
}

/** KM 生存曲线 SVG（两条对比线 + 图例 + 轴；示例数据标注）。 */
export function kmSvg(curves) {
  const curves_ = curves || mockKmCurves();
  const { xMax } = kmAxis(curves_);
  const innerW = SVG_W - SVG_PAD.l - SVG_PAD.r;
  const innerH = SVG_H - SVG_PAD.t - SVG_PAD.b;
  const px = (t) => SVG_PAD.l + (t / xMax) * innerW;
  const py = (rate) => SVG_PAD.t + (1 - rate) * innerH;
  const colors = ['#2e6b46', '#a0413d'];
  let paths = '';
  curves_.forEach((c, i) => {
    const d = c.points.map((p, j) => `${j === 0 ? 'M' : 'L'}${px(p[0]).toFixed(1)},${py(p[1]).toFixed(1)}`).join(' ');
    paths += `<path d="${d}" fill="none" stroke="${colors[i % colors.length]}" stroke-width="2"/>`;
    const last = c.points[c.points.length - 1];
    paths += `<circle cx="${px(last[0]).toFixed(1)}" cy="${py(last[1]).toFixed(1)}" r="3" fill="${colors[i % colors.length]}"/>`;
  });
  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((r) => `<line x1="${SVG_PAD.l}" y1="${py(r).toFixed(1)}" x2="${SVG_W - SVG_PAD.r}" y2="${py(r).toFixed(1)}" stroke="#e5e7eb"/>`)
    .join('');
  const legend = curves_
    .map((c, i) => `<span style="color:${colors[i % colors.length]}">— ${c.group}</span>`)
    .join(' ');
  return (
    `<svg viewBox="0 0 ${SVG_W} ${SVG_H}" width="100%" role="img" aria-label="示例 Kaplan-Meier 生存曲线">` +
    `<text x="${SVG_W - SVG_PAD.r}" y="12" text-anchor="end" font-size="10" fill="#7a8a80">示例数据（第二期接真实 MIMIC-IV）</text>` +
    grid +
    `<line x1="${SVG_PAD.l}" y1="${SVG_H - SVG_PAD.b}" x2="${SVG_W - SVG_PAD.r}" y2="${SVG_H - SVG_PAD.b}" stroke="#9ca3af"/>` +
    `<line x1="${SVG_PAD.l}" y1="${SVG_PAD.t}" x2="${SVG_PAD.l}" y2="${SVG_H - SVG_PAD.b}" stroke="#9ca3af"/>` +
    paths +
    `<text x="${SVG_PAD.l}" y="${SVG_H - 8}" font-size="10" fill="#7a8a80">时间（天，0–${xMax}）</text>` +
    `<text x="4" y="${SVG_PAD.t + 8}" font-size="10" fill="#7a8a80" transform="rotate(-90 10 ${SVG_PAD.t + 40})" >生存率</text>` +
    `</svg><div class="mimic-legend">${legend}</div>`
  );
}

/** 亚组森林图 SVG（方块=OR 点估计，横线=95%CI，竖线=1 参照；示例数据标注）。 */
export function forestSvg(rows) {
  const rows_ = rows || mockForestRows();
  const rowH = 26;
  const h = SVG_PAD.t + SVG_PAD.b + rows_.length * rowH + 10;
  const lo = Math.min(0.4, ...rows_.map((r) => r.lo));
  const hi = Math.max(2.2, ...rows_.map((r) => r.hi));
  const innerW = SVG_W - SVG_PAD.l - SVG_PAD.r;
  const px = (v) => SVG_PAD.l + ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * innerW;
  let body = '';
  rows_.forEach((r, i) => {
    const y = SVG_PAD.t + i * rowH + rowH / 2;
    body += `<text x="4" y="${y + 4}" font-size="11" fill="#2c3a30">${r.subgroup}</text>`;
    body += `<line x1="${px(r.lo).toFixed(1)}" y1="${y.toFixed(1)}" x2="${px(r.hi).toFixed(1)}" y2="${y.toFixed(1)}" stroke="#6b7280" stroke-width="1.5"/>`;
    body += `<rect x="${(px(r.or) - 4).toFixed(1)}" y="${(y - 4).toFixed(1)}" width="8" height="8" fill="#2e6b46"/>`;
    body += `<text x="${SVG_W - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="#4b5563">${r.or.toFixed(2)} (${r.lo.toFixed(2)}–${r.hi.toFixed(2)})</text>`;
  });
  const refX = px(1).toFixed(1);
  return (
    `<svg viewBox="0 0 ${SVG_W} ${h}" width="100%" role="img" aria-label="示例亚组森林图">` +
    `<text x="${SVG_W - SVG_PAD.r}" y="12" text-anchor="end" font-size="10" fill="#7a8a80">示例数据（横线=95%CI，方块=OR；第二期接真实 MIMIC-IV）</text>` +
    `<line x1="${refX}" y1="${SVG_PAD.t}" x2="${refX}" y2="${h - SVG_PAD.b}" stroke="#a0413d" stroke-dasharray="4 3"/>` +
    `<text x="${refX}" y="${h - SVG_PAD.b + 12}" text-anchor="middle" font-size="10" fill="#a0413d">OR=1</text>` +
    body +
    `</svg>`
  );
}

/** 基线表 HTML（Table 1：Variable/Overall/存活组/死亡组/p-value——旧版列结构）。 */
export function baselineTableHtml(rows) {
  const rows_ = rows || mockBaselineRows();
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  let html = '<table class="mimic-table"><thead><tr>' +
    '<th>Variable</th><th>Overall</th><th>存活组</th><th>死亡组</th><th>p-value</th>' +
    '</tr></thead><tbody>';
  for (const r of rows_) html += `<tr><td>${esc(r.variable)}</td><td>${esc(r.overall)}</td><td>${esc(r.alive)}</td><td>${esc(r.dead)}</td><td>${esc(r.p)}</td></tr>`;
  return html + '</tbody></table>';
}
