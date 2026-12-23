/* DS-MIMIC-UI-001 · MIMIC 模块前端内核（零依赖；UI/交互/数据模型自 gongzuotai 移植）
   第一批：步骤框架 + Step1 研究人群配置 + Step2 基线表（模拟数据，页面明确标注「示例」）。
   真实 MIMIC-IV 查询为第二期；本模块全部图表为 SVG 字符串构建（可在 Node 测试）。
   2026-11-25 增补：暴露因素指标库——19 基础指标 + 21 复合指标逐字移植自
   gongzuotai/src/config/compoundIndicators.ts（落库字段与旧项目同名同义）；
   mock 版六卡流程的 Table 1 纯函数（指标/结局＝是/否/SMD）。 */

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

/** 默认过滤器（旧版 DEFAULT_FILTERS 移植；协变量默认集 2026-11-25 对齐 mock 从简：
    年龄/性别/住院天数 + Charlson 合并症常规 + 白蛋白窗口示例口径；其余由用户在 ③ 勾选）。 */
export function defaultFilters() {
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
    covariates: [
      'age',
      'gender',
      'los_hospital',
      'myocardial_infarct',
      'charlson_comorbidity_index',
      'wbc_whole_stay_max',
    ],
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

/* ---------- 暴露因素指标库（2026-11-25；逐字移植 gongzuotai/src/config/compoundIndicators.ts） ----------
   源文件为唯一事实源：19 个基础指标（CSV 列名与单位）+ 21 个复合指标
   （中文名/英文名/公式/说明含 PMID/requiredMetrics）。落库字段与旧项目同名同义，
   不自创字段：name/nameEn/formula/description/pmid/requiredMetrics{name,displayName,unit,options{id,label,csv_name}}/
   selectedTimeWindows/selectedCsvNames（后两者同旧版 ExposureSelector 口径：序号→标签 / 序号→csv_name）。 */

export const METRIC_CSV_NAMES = {
  neutrophil: 'neutrophil_count_10^9/L',
  monocyte: 'monocyte_count_10^9/L',
  lymphocyte: 'lymphocyte_count_10^9/L',
  platelet: 'platelet_count_10^9/L',
  wbc: 'wbc_10^9/L',
  hemoglobin: 'hemoglobin_g/dL',
  albumin: 'albumin_g/dL',
  glucose: 'glucose_mg/dL',
  creatinine: 'creatinine_mg/dL',
  bun: 'blood_urea_nitrogen_mg/dL',
  lactate: 'lactate_mmol/L',
  bilirubin: 'bilirubin_total_mg/dL',
  inr: 'inr_pt',
  triglyceride: 'triglyceride_mg/dL',
  fibrinogen: 'fibrinogen_mg/dL',
  anion_gap: 'anion_gap_mEq/L',
  rdw: 'rdw_%',
  hba1c: 'hba1c_%',
  crp: 'crp_mg/L',
};

/* 源文件 TIME_WINDOWS/STATISTICS 的指标版（标签逐字：入院24h内…）。与上方协变量版
   TIME_WINDOWS（标签「24小时」）并存：协变量子选项口径维持旧版不动，指标口径以源文件为准。 */
export const INDICATOR_TIME_WINDOWS = [
  { id: 'first_24h', label: '入院24h内' },
  { id: 'first_48h', label: '入院48h内' },
  { id: 'first_72h', label: '入院72h内' },
  { id: 'whole_stay', label: '全程' },
];

export const INDICATOR_STATISTICS = [
  { id: 'min', label: '最小值' },
  { id: 'max', label: '最大值' },
  { id: 'mean', label: '平均值' },
];

/** 源文件 genOptions 逐字移植：4 时间窗 × 3 统计量 = 12 口径，id 形如 neutrophil_first_24h_min。 */
export function genIndicatorOptions(metricName) {
  const csvBase = METRIC_CSV_NAMES[metricName];
  if (!csvBase) return [];
  const options = [];
  for (const tw of INDICATOR_TIME_WINDOWS) {
    for (const stat of INDICATOR_STATISTICS) {
      options.push({
        id: `${metricName}_${tw.id}_${stat.id}`,
        label: `${tw.label}${stat.label}`,
        csv_name: `${csvBase}_${tw.id}_${stat.id}`,
      });
    }
  }
  return options;
}

/** 19 个基础指标（displayName/unit 取自源文件 requiredMetrics 同名条目；csvName 为 CSV 列基名）。 */
export const BASIC_METRICS = [
  { name: 'neutrophil', displayName: '中性粒细胞计数', unit: '10^9/L', csvName: 'neutrophil_count_10^9/L' },
  { name: 'monocyte', displayName: '单核细胞计数', unit: '10^9/L', csvName: 'monocyte_count_10^9/L' },
  { name: 'lymphocyte', displayName: '淋巴细胞计数', unit: '10^9/L', csvName: 'lymphocyte_count_10^9/L' },
  { name: 'platelet', displayName: '血小板计数', unit: '10^9/L', csvName: 'platelet_count_10^9/L' },
  { name: 'wbc', displayName: '白细胞计数', unit: '10^9/L', csvName: 'wbc_10^9/L' },
  { name: 'hemoglobin', displayName: '血红蛋白', unit: 'g/dL', csvName: 'hemoglobin_g/dL' },
  { name: 'albumin', displayName: '白蛋白', unit: 'g/dL', csvName: 'albumin_g/dL' },
  { name: 'glucose', displayName: '葡萄糖', unit: 'mg/dL', csvName: 'glucose_mg/dL' },
  { name: 'creatinine', displayName: '肌酐', unit: 'mg/dL', csvName: 'creatinine_mg/dL' },
  { name: 'bun', displayName: '血尿素氮', unit: 'mg/dL', csvName: 'blood_urea_nitrogen_mg/dL' },
  { name: 'lactate', displayName: '乳酸', unit: 'mmol/L', csvName: 'lactate_mmol/L' },
  { name: 'bilirubin', displayName: '胆红素', unit: 'mg/dL', csvName: 'bilirubin_total_mg/dL' },
  { name: 'inr', displayName: '国际标准化比值', unit: '', csvName: 'inr_pt' },
  { name: 'triglyceride', displayName: '甘油三酯', unit: 'mg/dL', csvName: 'triglyceride_mg/dL' },
  { name: 'fibrinogen', displayName: '纤维蛋白原', unit: 'mg/dL', csvName: 'fibrinogen_mg/dL' },
  { name: 'anion_gap', displayName: '阴离子间隙', unit: 'mEq/L', csvName: 'anion_gap_mEq/L' },
  { name: 'rdw', displayName: '红细胞分布宽度', unit: '%', csvName: 'rdw_%' },
  { name: 'hba1c', displayName: '糖化血红蛋白', unit: '%', csvName: 'hba1c_%' },
  { name: 'crp', displayName: 'C反应蛋白', unit: 'mg/L', csvName: 'crp_mg/L' },
];

/** 21 个复合指标（逐字移植源文件 COMPOUND_INDICATORS；options 由 genIndicatorOptions 生成，同构同义）。 */
export const COMPOUND_INDICATORS = {
  siri: {
    name: '全身炎症反应指数',
    nameEn: 'Systemic Inflammatory Response Index (SIRI)',
    formula: '(中性粒细胞 × 单核细胞) / 淋巴细胞',
    description: '复合炎症指标，反映全身炎症状态。参考文献支持：PMID 39075364, 40853379',
    requiredMetrics: [
      { name: 'neutrophil', displayName: '中性粒细胞计数', unit: '10^9/L', options: genIndicatorOptions('neutrophil') },
      { name: 'monocyte', displayName: '单核细胞计数', unit: '10^9/L', options: genIndicatorOptions('monocyte') },
      { name: 'lymphocyte', displayName: '淋巴细胞计数', unit: '10^9/L', options: genIndicatorOptions('lymphocyte') },
    ],
  },
  nlr: {
    name: '中性粒细胞-淋巴细胞比值',
    nameEn: 'Neutrophil-to-Lymphocyte Ratio (NLR)',
    formula: '中性粒细胞计数 / 淋巴细胞计数',
    description: '经典炎症标志物，反映免疫失衡状态。参考文献支持：PMID 39416871, 41578205',
    requiredMetrics: [
      { name: 'neutrophil', displayName: '中性粒细胞计数', unit: '10^9/L', options: genIndicatorOptions('neutrophil') },
      { name: 'lymphocyte', displayName: '淋巴细胞计数', unit: '10^9/L', options: genIndicatorOptions('lymphocyte') },
    ],
  },
  plr: {
    name: '血小板-淋巴细胞比值',
    nameEn: 'Platelet-to-Lymphocyte Ratio (PLR)',
    formula: '血小板计数 / 淋巴细胞计数',
    description: '反映炎症与凝血状态的综合指标。参考文献支持：PMID 39075364, 40853379',
    requiredMetrics: [
      { name: 'platelet', displayName: '血小板计数', unit: '10^9/L', options: genIndicatorOptions('platelet') },
      { name: 'lymphocyte', displayName: '淋巴细胞计数', unit: '10^9/L', options: genIndicatorOptions('lymphocyte') },
    ],
  },
  mlr: {
    name: '单核细胞-淋巴细胞比值',
    nameEn: 'Monocyte-to-Lymphocyte Ratio (MLR)',
    formula: '单核细胞计数 / 淋巴细胞计数',
    description: '反映单核细胞活化程度的炎症指标。参考文献支持：PMID 39075364, 40853379',
    requiredMetrics: [
      { name: 'monocyte', displayName: '单核细胞计数', unit: '10^9/L', options: genIndicatorOptions('monocyte') },
      { name: 'lymphocyte', displayName: '淋巴细胞计数', unit: '10^9/L', options: genIndicatorOptions('lymphocyte') },
    ],
  },
  sii: {
    name: '全身免疫炎症指数',
    nameEn: 'Systemic Immune-Inflammation Index (SII)',
    formula: '(血小板 × 中性粒细胞) / 淋巴细胞',
    description: '综合反映免疫与炎症状态的复合指标。参考文献支持：PMID 38873200, 40454139',
    requiredMetrics: [
      { name: 'platelet', displayName: '血小板计数', unit: '10^9/L', options: genIndicatorOptions('platelet') },
      { name: 'neutrophil', displayName: '中性粒细胞计数', unit: '10^9/L', options: genIndicatorOptions('neutrophil') },
      { name: 'lymphocyte', displayName: '淋巴细胞计数', unit: '10^9/L', options: genIndicatorOptions('lymphocyte') },
    ],
  },
  inflammation_index: {
    name: '炎症指数',
    nameEn: 'Inflammation Index (WBC/PLT)',
    formula: '白细胞计数 / 血小板计数',
    description: '基于白细胞和血小板比值的复合炎症指标',
    requiredMetrics: [
      { name: 'wbc', displayName: '白细胞计数', unit: '10^9/L', options: genIndicatorOptions('wbc') },
      { name: 'platelet', displayName: '血小板计数', unit: '10^9/L', options: genIndicatorOptions('platelet') },
    ],
  },
  pni: {
    name: '预后营养指数',
    nameEn: 'Prognostic Nutritional Index (PNI)',
    formula: '白蛋白(g/dL) + 5 × 淋巴细胞总数(10^9/L)',
    description: '评估营养状况和免疫功能的经典指标。参考文献支持：PMID 40596805, 41193295',
    requiredMetrics: [
      { name: 'albumin', displayName: '白蛋白', unit: 'g/dL', options: genIndicatorOptions('albumin') },
      { name: 'lymphocyte', displayName: '淋巴细胞计数', unit: '10^9/L', options: genIndicatorOptions('lymphocyte') },
    ],
  },
  gnri: {
    name: '老年营养风险指数',
    nameEn: 'Geriatric Nutritional Risk Index (GNRI)',
    formula: '1.489 × 白蛋白(g/dL) + 41.7 × (实际体重/理想体重)',
    description: '专为老年人设计的营养风险评估指标。参考文献支持：PMID 39973920, 39668524',
    requiredMetrics: [
      { name: 'albumin', displayName: '白蛋白', unit: 'g/dL', options: genIndicatorOptions('albumin') },
    ],
  },
  tyg: {
    name: '甘油三酯-葡萄糖指数',
    nameEn: 'Triglyceride-Glucose Index (TyG)',
    formula: 'ln(甘油三酯(mg/dL) × 葡萄糖(mg/dL) / 2)',
    description: '评估胰岛素抵抗的重要指标。参考文献支持：PMID 38844938, 39833386, 40089181',
    requiredMetrics: [
      { name: 'triglyceride', displayName: '甘油三酯', unit: 'mg/dL', options: genIndicatorOptions('triglyceride') },
      { name: 'glucose', displayName: '葡萄糖', unit: 'mg/dL', options: genIndicatorOptions('glucose') },
    ],
  },
  halp: {
    name: '血红蛋白白蛋白淋巴细胞血小板评分',
    nameEn: 'Hemoglobin-Albumin-Lymphocyte-Platelet Score (HALP)',
    formula: '(血红蛋白 × 白蛋白 × 淋巴细胞) / 血小板',
    description: '综合评估营养和免疫状态的预后指标。参考文献支持：PMID 40065235, 41316497',
    requiredMetrics: [
      { name: 'hemoglobin', displayName: '血红蛋白', unit: 'g/dL', options: genIndicatorOptions('hemoglobin') },
      { name: 'albumin', displayName: '白蛋白', unit: 'g/dL', options: genIndicatorOptions('albumin') },
      { name: 'lymphocyte', displayName: '淋巴细胞计数', unit: '10^9/L', options: genIndicatorOptions('lymphocyte') },
      { name: 'platelet', displayName: '血小板计数', unit: '10^9/L', options: genIndicatorOptions('platelet') },
    ],
  },
  app: {
    name: '白蛋白血小板乘积',
    nameEn: 'Albumin-Platelet Product (APP)',
    formula: '白蛋白(g/dL) × 血小板计数(10^9/L)',
    description: '评估凝血功能与营养状态的综合指标。参考文献支持：PMID 41329745',
    requiredMetrics: [
      { name: 'albumin', displayName: '白蛋白', unit: 'g/dL', options: genIndicatorOptions('albumin') },
      { name: 'platelet', displayName: '血小板计数', unit: '10^9/L', options: genIndicatorOptions('platelet') },
    ],
  },
  lar: {
    name: '乳酸白蛋白比值',
    nameEn: 'Lactate-Albumin Ratio (LAR)',
    formula: '乳酸(mmol/L) / 白蛋白(g/dL)',
    description: '评估组织灌注与营养状态的预后指标。参考文献支持：PMID 38515077, 39217295, 40765007',
    requiredMetrics: [
      { name: 'lactate', displayName: '乳酸', unit: 'mmol/L', options: genIndicatorOptions('lactate') },
      { name: 'albumin', displayName: '白蛋白', unit: 'g/dL', options: genIndicatorOptions('albumin') },
    ],
  },
  car: {
    name: '肌酐白蛋白比值',
    nameEn: 'Creatinine-Albumin Ratio (CAR)',
    formula: '肌酐(mg/dL) / 白蛋白(g/dL)',
    description: '评估肾功能与营养状态的复合指标。参考文献支持：PMID 40604550, 41517774',
    requiredMetrics: [
      { name: 'creatinine', displayName: '肌酐', unit: 'mg/dL', options: genIndicatorOptions('creatinine') },
      { name: 'albumin', displayName: '白蛋白', unit: 'g/dL', options: genIndicatorOptions('albumin') },
    ],
  },
  bar: {
    name: '尿素氮白蛋白比值',
    nameEn: 'BUN-Albumin Ratio (BAR)',
    formula: '血尿素氮(mg/dL) / 白蛋白(g/dL)',
    description: '评估氮平衡与营养状态的指标。参考文献支持：PMID 40619355, 40988173',
    requiredMetrics: [
      { name: 'bun', displayName: '血尿素氮', unit: 'mg/dL', options: genIndicatorOptions('bun') },
      { name: 'albumin', displayName: '白蛋白', unit: 'g/dL', options: genIndicatorOptions('albumin') },
    ],
  },
  acag: {
    name: '白蛋白校正阴离子间隙',
    nameEn: 'Albumin-Corrected Anion Gap (ACAG)',
    formula: '阴离子间隙 + 0.25 × (4.0 - 白蛋白)',
    description: '校正白蛋白影响后的阴离子间隙，更准确反映酸碱平衡。参考文献支持：PMID 39472602, 40459019',
    requiredMetrics: [
      { name: 'anion_gap', displayName: '阴离子间隙', unit: 'mEq/L', options: genIndicatorOptions('anion_gap') },
      { name: 'albumin', displayName: '白蛋白', unit: 'g/dL', options: genIndicatorOptions('albumin') },
    ],
  },
  easix: {
    name: '内皮激活与应激指数',
    nameEn: 'Endothelial Activation and Stress Index (EASIX)',
    formula: '(肌酐 × 胆红素 × INR) / 血小板',
    description: '评估内皮功能障碍和预后的综合指标。参考文献支持：PMID 40301954, 40745292',
    requiredMetrics: [
      { name: 'creatinine', displayName: '肌酐', unit: 'mg/dL', options: genIndicatorOptions('creatinine') },
      { name: 'bilirubin', displayName: '胆红素', unit: 'mg/dL', options: genIndicatorOptions('bilirubin') },
      { name: 'inr', displayName: '国际标准化比值', unit: '', options: genIndicatorOptions('inr') },
      { name: 'platelet', displayName: '血小板计数', unit: '10^9/L', options: genIndicatorOptions('platelet') },
    ],
  },
  far: {
    name: '纤维蛋白原白蛋白比值',
    nameEn: 'Fibrinogen-Albumin Ratio (FAR)',
    formula: '纤维蛋白原(mg/dL) / 白蛋白(g/dL)',
    description: '评估炎症与凝血状态的复合指标。参考文献支持：PMID 40877970, 41790750',
    requiredMetrics: [
      { name: 'fibrinogen', displayName: '纤维蛋白原', unit: 'mg/dL', options: genIndicatorOptions('fibrinogen') },
      { name: 'albumin', displayName: '白蛋白', unit: 'g/dL', options: genIndicatorOptions('albumin') },
    ],
  },
  rar: {
    name: '红细胞分布宽度-白蛋白比值',
    nameEn: 'RDW-Albumin Ratio (RAR)',
    formula: '红细胞分布宽度(%) / 白蛋白(g/dL)',
    description: '评估炎症与营养状态的复合指标。参考文献支持：PMID 40636366, 40827332',
    requiredMetrics: [
      { name: 'rdw', displayName: '红细胞分布宽度', unit: '%', options: genIndicatorOptions('rdw') },
      { name: 'albumin', displayName: '白蛋白', unit: 'g/dL', options: genIndicatorOptions('albumin') },
    ],
  },
  glr: {
    name: '葡萄糖-淋巴细胞比值',
    nameEn: 'Glucose-to-Lymphocyte Ratio (GLR)',
    formula: '葡萄糖(mg/dL) / 淋巴细胞计数(10^9/L)',
    description: '评估免疫代谢状态的指标。参考文献支持：PMID 40595315, 41054102',
    requiredMetrics: [
      { name: 'glucose', displayName: '葡萄糖', unit: 'mg/dL', options: genIndicatorOptions('glucose') },
      { name: 'lymphocyte', displayName: '淋巴细胞计数', unit: '10^9/L', options: genIndicatorOptions('lymphocyte') },
    ],
  },
  shr: {
    name: '应激性高血糖比率',
    nameEn: 'Stress Hyperglycemia Ratio (SHR)',
    formula: 'SHR = 入院血糖(mmol/L) / [1.59 × HbA1c(%) - 2.59]',
    description: '反映应激性高血糖程度的指标，用于评估急性应激状态下的糖代谢。参考文献支持：PMID 38307141, 38336720, 38438889',
    requiredMetrics: [
      { name: 'glucose', displayName: '葡萄糖', unit: 'mg/dL', options: genIndicatorOptions('glucose') },
      { name: 'hba1c', displayName: '糖化血红蛋白', unit: '%', options: genIndicatorOptions('hba1c') },
    ],
  },
  ibi: {
    name: '炎症负担指数',
    nameEn: 'Inflammatory Burden Index (IBI)',
    formula: 'IBI = CRP(mg/L) × 中性粒细胞计数(10^9/L) / 淋巴细胞计数(10^9/L)',
    description: '综合反映炎症与免疫状态的复合指标。参考文献支持：PMID 40247163',
    requiredMetrics: [
      { name: 'crp', displayName: 'C反应蛋白', unit: 'mg/L', options: genIndicatorOptions('crp') },
      { name: 'neutrophil', displayName: '中性粒细胞计数', unit: '10^9/L', options: genIndicatorOptions('neutrophil') },
      { name: 'lymphocyte', displayName: '淋巴细胞计数', unit: '10^9/L', options: genIndicatorOptions('lymphocyte') },
    ],
  },
};

/** 从源文件 description 提取 PMID 列表（旧项目 ExposureFactor.pmid 同义：逗号分隔字符串；无则空串）。 */
export function pmidsOf(description) {
  const m = String(description || '').match(/PMID[^0-9]*([0-9][0-9,\s]*)/);
  if (!m) return '';
  return m[1].split(',').map((s) => s.trim()).filter((s) => /^\d+$/.test(s)).join(', ');
}

/** 指标搜索（纯函数）：基础/复合两栏，name/nameEn/id/formula/pmid 不区分大小写包含匹配。 */
export function indicatorHits(q) {
  const query = String(q || '').trim().toLowerCase();
  const basics = BASIC_METRICS.filter((b) => {
    if (!query) return true;
    return (
      b.displayName.toLowerCase().includes(query) ||
      String(b.name).toLowerCase().includes(query) ||
      String(b.unit || '').toLowerCase().includes(query) ||
      String(b.csvName).toLowerCase().includes(query)
    );
  });
  const compounds = Object.keys(COMPOUND_INDICATORS).filter((key) => {
    if (!query) return true;
    const c = COMPOUND_INDICATORS[key];
    return (
      c.name.toLowerCase().includes(query) ||
      c.nameEn.toLowerCase().includes(query) ||
      key.toLowerCase().includes(query) ||
      c.formula.toLowerCase().includes(query) ||
      pmidsOf(c.description).includes(query)
    );
  });
  return { basics, compounds };
}

/** 复合指标 → 落库暴露条目（字段与旧项目同名同义，不新增自创字段）。
    pickedByIdx：{序号: option.id}；缺省回落该指标 whole_stay_max（与本仓协变量默认口径同义）。 */
export function compoundExposure(key, pickedByIdx = {}) {
  const ind = COMPOUND_INDICATORS[key];
  if (!ind) return null;
  const requiredMetrics = ind.requiredMetrics.map((rm) => ({
    name: rm.name,
    displayName: rm.displayName,
    unit: rm.unit,
    options: rm.options,
  }));
  const selectedTimeWindows = {};
  const selectedCsvNames = {};
  ind.requiredMetrics.forEach((rm, idx) => {
    const opt =
      rm.options.find((o) => o.id === pickedByIdx[idx]) ||
      rm.options.find((o) => o.id === `${rm.name}_whole_stay_max`);
    if (opt) {
      selectedTimeWindows[idx] = opt.label;
      selectedCsvNames[idx] = opt.csv_name;
    }
  });
  return {
    id: `exp_${key}_${Date.now()}`,
    name: ind.name,
    category: '复合指标',
    type: 'lab',
    isCompound: true,
    rawMetrics: [],
    nameEn: ind.nameEn,
    formula: ind.formula,
    description: ind.description,
    pmid: pmidsOf(ind.description),
    requiredMetrics,
    selectedTimeWindows,
    selectedCsvNames,
  };
}

/** 基础指标 → 落库暴露条目（requiredMetrics=[自身]，口径选择同旧项目 selectedTimeWindows/selectedCsvNames）。 */
export function basicExposure(metricName, pickedId = '') {
  const bm = BASIC_METRICS.find((b) => b.name === metricName);
  if (!bm) return null;
  const options = genIndicatorOptions(metricName);
  const opt =
    options.find((o) => o.id === pickedId) ||
    options.find((o) => o.id === `${metricName}_whole_stay_max`);
  const selectedTimeWindows = {};
  const selectedCsvNames = {};
  if (opt) {
    selectedTimeWindows[0] = opt.label;
    selectedCsvNames[0] = opt.csv_name;
  }
  return {
    id: `exp_${metricName}_${Date.now()}`,
    name: bm.displayName,
    category: '基础指标',
    type: 'lab',
    isCompound: false,
    rawMetrics: [],
    requiredMetrics: [{ name: bm.name, displayName: bm.displayName, unit: bm.unit, options }],
    selectedTimeWindows,
    selectedCsvNames,
  };
}

/** 由口径 option.id 反查 option（label/csv_name 显示用）。 */
export function indicatorOptionOf(metricName, optionId) {
  return genIndicatorOptions(metricName).find((o) => o.id === optionId) || null;
}

/* ---------- Table 1（mock 版：指标 / 结局＝是 / 结局＝否 / SMD；示例数据确定性生成） ---------- */

function hash01(s) {
  let h = 2166136261;
  for (const c of String(s)) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

function smdBinary(p1, p2) {
  const den = Math.sqrt((p1 * (1 - p1) + p2 * (1 - p2)) / 2);
  return den === 0 ? null : Math.abs(p1 - p2) / den;
}

/** 示例 Table 1 行（年龄/性别 + 勾选协变量；同输入同输出，页面标注示例）。 */
export function mockTable1Rows(covariateNames = []) {
  const rows = [];
  const age1 = 62 + hash01('age|1') * 8;
  const age2 = 64 + hash01('age|2') * 8;
  const sd1 = 13 + hash01('sd|1') * 4;
  const sd2 = 13 + hash01('sd|2') * 4;
  rows.push({
    name: '年龄（岁），均值 ± SD',
    c1: `${age1.toFixed(1)} ± ${sd1.toFixed(1)}`,
    c2: `${age2.toFixed(1)} ± ${sd2.toFixed(1)}`,
    smd: Math.abs(age1 - age2) / Math.sqrt((sd1 * sd1 + sd2 * sd2) / 2),
  });
  const m1 = 0.5 + hash01('male|1') * 0.14;
  const m2 = 0.5 + hash01('male|2') * 0.14;
  rows.push({
    name: '男性，n（%）',
    c1: `${Math.round(m1 * 1000) / 10}%`,
    c2: `${Math.round(m2 * 1000) / 10}%`,
    smd: smdBinary(m1, m2),
  });
  for (const nm of covariateNames) {
    const p1 = 0.15 + hash01(`${nm}|1`) * 0.45;
    const p2 = 0.15 + hash01(`${nm}|2`) * 0.45;
    rows.push({
      name: `${nm}，n（%）`,
      c1: `${Math.round(p1 * 1000) / 10}%`,
      c2: `${Math.round(p2 * 1000) / 10}%`,
      smd: smdBinary(p1, p2),
    });
  }
  return rows;
}

/** Table 1 HTML（mock 版列结构：指标/结局＝是（n=）/结局＝否（n=）/SMD；SMD>0.10 琥珀 ⚠）。 */
export function table1Html(rows, meta = {}) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const n1 = meta.n1 != null ? meta.n1 : '—';
  const n2 = meta.n2 != null ? meta.n2 : '—';
  let html =
    '<table class="mm-table"><thead><tr>' +
    '<th style="width:34%">指标</th>' +
    `<th class="num">结局＝是（n=${esc(n1)}）</th>` +
    `<th class="num">结局＝否（n=${esc(n2)}）</th>` +
    '<th class="num" style="width:14%">SMD</th>' +
    '</tr></thead><tbody>';
  let hiCount = 0;
  for (const r of rows) {
    const smdTxt =
      r.smd == null
        ? '<span class="mm-empty">—</span>'
        : r.smd > 0.1
          ? (hiCount += 1, `<span class="mm-hi" title="SMD &gt; 0.10，两组可能不均衡">${r.smd.toFixed(2)} ⚠</span>`)
          : r.smd.toFixed(2);
    html += `<tr><td><span class="mm-rowname">${esc(r.name)}</span></td><td class="num">${esc(r.c1)}</td><td class="num">${esc(r.c2)}</td><td class="num">${smdTxt}</td></tr>`;
  }
  html += '</tbody></table>';
  html +=
    `<div class="mm-foot">年龄、性别为默认纳入；其余行来自 ③ 勾选的协变量（本次勾选 ${meta.covCount || 0} 项）。` +
    `SMD（标准化均数差）&gt; 0.10 通常提示两组基线不均衡，建议纳入校正模型（表中以 ⚠ 标出，本次 ${hiCount} 项）。` +
    '本表由示例数据生成，仅演示信息层级。</div>';
  return html;
}
