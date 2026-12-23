/* mimic-original/core.js · 原版复制层纯逻辑（零 DOM；Node 可测）
   数据来源：原站 bundle 结构解码 + findings.md 取证（D:/pm/tasks/2026-11-25-sqtl-mimic-original-ui）。
   原则：结构与默认值逐字段对齐原版（含原版内部口径怪癖，如 anion_gap 默认键不匹配子选项 id →
   组徽章合计 39 / 汇总 40——原版即如此，本层照实复刻）。 */

/* ---------- 步进器与导航（bundle：r=[{id:1,name:"研究人群"},…]；x()=下一步文案；守卫 p()） ---------- */

export const MO_STEPS = [
  { id: 1, name: '研究人群' },
  { id: 2, name: '基线表' },
  { id: 3, name: '生存分析' },
  { id: 4, name: '亚组分析' },
  { id: 5, name: '敏感性' },
];

export const STEP_CONTENT_TITLES = {
  3: '生存与关联分析',
  s3desc: 'Cox比例风险回归 · KM生存曲线 · RCS剂量反应 · LOWESS平滑',
  4: '亚组分析',
  s4desc: '分层森林图 · 交互检验 · 亚组效应一致性',
  5: '敏感性分析',
  s5desc: 'E-value评估 · 不同阈值对比 · 分析结果稳健性',
};

export function nextLabelOf(step) {
  if (step === 1) return '下一步：生成基线表';
  if (step === 2) return '下一步：生存分析';
  if (step === 3) return '下一步：亚组分析';
  if (step === 4) return '下一步：敏感性分析';
  return '';
}

/** 下一步守卫（bundle：p=e===1?u:e===2?f:!0；上一步禁用：e===1） */
export function canGoNext(step, state) {
  if (step === 1) return Boolean(state.filters.populationType && state.filters.populationCountValidated);
  if (step === 2) return (state.patientIdCount || 0) > 0 && Boolean(state.step2DataReady);
  return true; // Step3/4 恒可前进（原版同口径）
}

/* ---------- Step1：研究人群 ---------- */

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

export const OUTCOMES = [
  { name: '住院死亡（全程）', key: 'hospital_mortality' },
  { name: 'ICU死亡', key: 'icu_mortality' },
  { name: '7天内死亡', key: 'mortality_7d' },
  { name: '28天内死亡', key: 'mortality_28d' },
  { name: '365天内死亡', key: 'mortality_365d' },
];

export const COVARIATE_CATEGORIES = [
  '人口统计学',
  '合并症(Charlson)',
  '生命体征',
  '血常规',
  '生化指标',
  '电解质',
  '血气分析',
  '感染标志物',
  '凝血功能',
];

/** 协变量窗口/统计（bundle jy/My：协变量口径标签与暴露指标口径标签不同——原版即两套） */
const COV_WINDOW = [
  { id: 'first_24h', label: '24小时' },
  { id: 'first_48h', label: '48小时' },
  { id: 'first_72h', label: '72小时' },
  { id: 'whole_stay', label: '全程' },
];
const COV_STAT = [
  { id: 'min', label: '最小值' },
  { id: 'max', label: '最大值' },
  { id: 'mean', label: '平均值' },
];

/** 协变量子选项生成（bundle Re：win=false 单条空标签；win=true 4×3=12） */
export function covariateSubOptions(id, win) {
  if (!win) return [{ id, timeWindow: '', statistic: '', label: '' }];
  const out = [];
  for (const w of COV_WINDOW) {
    for (const s of COV_STAT) {
      out.push({ id: `${id}_${w.id}_${s.id}`, timeWindow: w.id, statistic: s.id, label: `${w.label}${s.label}` });
    }
  }
  return out;
}

/** 63 项协变量目录（bundle VT：category 用中文名直接对应分组行） */
const COVARIATE_SEED = [
  ['age', '年龄', '人口统计学', '岁', false, true],
  ['gender', '性别', '人口统计学', '', false, true],
  ['race', '种族', '人口统计学', '', false, false],
  ['race_black', '种族-黑人', '人口统计学', '', false, true],
  ['race_white', '种族-白人', '人口统计学', '', false, true],
  ['race_asian', '种族-亚洲人', '人口统计学', '', false, true],
  ['race_other', '种族-其他', '人口统计学', '', false, true],
  ['los_hospital', '住院天数', '人口统计学', '天', false, true],
  ['myocardial_infarct', '心肌梗死', '合并症(Charlson)', '', false, true],
  ['congestive_heart_failure', '充血性心力衰竭', '合并症(Charlson)', '', false, true],
  ['peripheral_vascular_disease', '外周血管疾病', '合并症(Charlson)', '', false, true],
  ['cerebrovascular_disease', '脑血管疾病', '合并症(Charlson)', '', false, true],
  ['dementia', '痴呆', '合并症(Charlson)', '', false, true],
  ['chronic_pulmonary_disease', '慢性肺病', '合并症(Charlson)', '', false, true],
  ['rheumatic_disease', '风湿病', '合并症(Charlson)', '', false, true],
  ['peptic_ulcer_disease', '消化性溃疡', '合并症(Charlson)', '', false, true],
  ['mild_liver_disease', '轻度肝病', '合并症(Charlson)', '', false, true],
  ['diabetes_without_cc', '糖尿病(无并发症)', '合并症(Charlson)', '', false, true],
  ['diabetes_with_cc', '糖尿病(有并发症)', '合并症(Charlson)', '', false, true],
  ['paraplegia', '截瘫', '合并症(Charlson)', '', false, true],
  ['renal_disease', '肾病', '合并症(Charlson)', '', false, true],
  ['malignant_cancer', '恶性肿瘤', '合并症(Charlson)', '', false, true],
  ['severe_liver_disease', '重度肝病', '合并症(Charlson)', '', false, true],
  ['metastatic_solid_tumor', '转移性实体瘤', '合并症(Charlson)', '', false, true],
  ['charlson_comorbidity_index', 'Charlson合并症指数', '合并症(Charlson)', '分', false, true],
  ['age_score', '年龄评分(Charlson)', '合并症(Charlson)', '分', false, true],
  ['sofa', 'SOFA评分', '生命体征', '分', false, false],
  ['apsiii', 'APS III评分', '生命体征', '分', false, false],
  ['sirs', 'SIRS评分', '生命体征', '分', false, false],
  ['wbc', '白细胞计数', '血常规', '10^9/L', true, true],
  ['hemoglobin', '血红蛋白', '血常规', 'g/dL', true, true],
  ['hematocrit', '红细胞压积', '血常规', '%', true, true],
  ['platelet', '血小板计数', '血常规', '10^9/L', true, true],
  ['rbc', '红细胞计数', '血常规', '10^12/L', true, false],
  ['mcv', '平均红细胞体积', '血常规', 'fL', true, false],
  ['mch', '平均红细胞血红蛋白量', '血常规', 'pg', true, false],
  ['mchc', '平均红细胞血红蛋白浓度', '血常规', 'g/dL', true, false],
  ['rdw', '红细胞分布宽度', '血常规', '%', true, false],
  ['neutrophil', '中性粒细胞', '血常规', '10^9/L', true, false],
  ['lymphocyte', '淋巴细胞', '血常规', '10^9/L', true, false],
  ['creatinine', '肌酐', '生化指标', 'mg/dL', true, true],
  ['bun', '尿素氮', '生化指标', 'mg/dL', true, true],
  ['glucose', '血糖', '生化指标', 'mg/dL', true, true],
  ['albumin', '白蛋白', '生化指标', 'g/dL', true, false],
  ['bilirubin', '胆红素', '生化指标', 'mg/dL', true, false],
  ['ast', 'AST', '生化指标', 'U/L', true, false],
  ['alt', 'ALT', '生化指标', 'U/L', true, false],
  ['sodium', '钠', '电解质', 'mEq/L', true, true],
  ['potassium', '钾', '电解质', 'mEq/L', true, true],
  ['chloride', '氯', '电解质', 'mEq/L', true, false],
  ['bicarbonate', '碳酸氢盐', '电解质', 'mEq/L', true, true],
  ['calcium', '钙', '电解质', 'mg/dL', true, true],
  ['aniongap', '阴离子间隙', '电解质', 'mEq/L', true, true],
  ['ph', 'pH值', '血气分析', '', true, false],
  ['pao2', 'PaO2', '血气分析', 'mmHg', true, false],
  ['paco2', 'PaCO2', '血气分析', 'mmHg', true, false],
  ['lactate', '乳酸', '血气分析', 'mmol/L', true, false],
  ['crp', 'CRP', '感染标志物', 'mg/L', true, false],
  ['inr', 'INR', '凝血功能', '', true, false],
  ['pt', 'PT', '凝血功能', 'seconds', true, false],
  ['ptt', 'PTT', '凝血功能', 'seconds', true, false],
  ['fibrinogen', '纤维蛋白原', '凝血功能', 'mg/dL', true, false],
  ['ddimer', 'D-二聚体', '凝血功能', 'ug/mL', true, false],
];

export const COVARIATE_OPTIONS = COVARIATE_SEED.map(([id, name, category, unit, win]) => ({
  id,
  name,
  category,
  unit,
  subOptions: covariateSubOptions(id, win),
}));

/** 组徽章计数（bundle q：Σ 组内各选项被选中的子选项数）；汇总数 = covariates.length（含不匹配键，原版怪癖照实） */
export function covariateGroupCount(covariates, category) {
  const list = COVARIATE_OPTIONS.filter((o) => o.category === category);
  return list.reduce((sum, o) => sum + o.subOptions.filter((s) => covariates.includes(s.id)).length, 0);
}

export function covariateGroupHasSelected(covariates, category) {
  const list = COVARIATE_OPTIONS.filter((o) => o.category === category);
  return list.some((o) => o.subOptions.some((s) => covariates.includes(s.id)));
}

/** 整项切换（bundle 人口统计学/合并症/生命体征分支）：先清该选项全部子键，未选中则全加 */
export function toggleCovariateItem(covariates, option) {
  const rest = covariates.filter((c) => !option.subOptions.some((s) => s.id === c));
  const wasSelected = rest.length !== covariates.length;
  if (!wasSelected) rest.push(...option.subOptions.map((s) => s.id));
  return rest;
}

/** 单子选项切换（bundle QE 分支：含则删，缺则加） */
export function toggleCovariateSub(covariates, subId) {
  return covariates.includes(subId) ? covariates.filter((c) => c !== subId) : [...covariates, subId];
}

/* ---------- 暴露指标口径（bundle a6/s6/n6/De：Excel 行 + CSV 基名映射） ---------- */

export const INDICATOR_WINDOWS = [
  { id: 'first_24h', label: '入院24h内' },
  { id: 'first_48h', label: '入院48h内' },
  { id: 'first_72h', label: '入院72h内' },
  { id: 'whole_stay', label: '全程' },
];
export const INDICATOR_STATS = [
  { id: 'min', label: '最小值' },
  { id: 'max', label: '最大值' },
  { id: 'mean', label: '平均值' },
];

/** 基础指标英文名 → CSV 列基名（bundle n6，19 项） */
export const METRIC_CSV_BASE = {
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

/** 口径选项（bundle De）：id `${en}_${win}_${stat}`，csv_name `${base}_${win}_${stat}`；chip 展示顺序 窗→(最小,最大,平均) */
export function indicatorOptionsOf(enName) {
  const base = METRIC_CSV_BASE[enName];
  if (!base) return [];
  const out = [];
  for (const w of INDICATOR_WINDOWS) {
    for (const s of INDICATOR_STATS) {
      out.push({
        id: `${enName}_${w.id}_${s.id}`,
        label: `${w.label}${s.label}`,
        csv_name: `${base}_${w.id}_${s.id}`,
      });
    }
  }
  return out;
}

/** 暴露列表过滤（搜索 + 全部/复合指标 chips；本批 Excel 全为复合指标，两 chip 等效——原版行为） */
export function filterExposures(indicators, query, tab) {
  const q = String(query || '').trim().toLowerCase();
  return indicators.filter((ind) => {
    if (tab === 'compound' && !ind.isCompound) return false;
    if (!q) return true;
    return (
      String(ind.name || '').toLowerCase().includes(q) ||
      String(ind.nameEn || '').toLowerCase().includes(q) ||
      String(ind.formula || '').toLowerCase().includes(q) ||
      (ind.metrics || []).some((m) => String(m.displayName || '').toLowerCase().includes(q))
    );
  });
}

/** 已选去重键（bundle YE：按 id 去重） */
export function exposureIndicatorId(ind) {
  return ind.nameEn || ind.name;
}

/* ---------- 默认筛选（bundle px，逐字段照抄含怪癖） ---------- */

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
    comorbidities: [],
    covariates: [
      'age',
      'gender',
      'race',
      'los_hospital',
      'myocardial_infarct',
      'congestive_heart_failure',
      'peripheral_vascular_disease',
      'cerebrovascular_disease',
      'dementia',
      'chronic_pulmonary_disease',
      'rheumatic_disease',
      'peptic_ulcer_disease',
      'mild_liver_disease',
      'diabetes_without_cc',
      'diabetes_with_cc',
      'paraplegia',
      'renal_disease',
      'malignant_cancer',
      'severe_liver_disease',
      'metastatic_solid_tumor',
      'charlson_comorbidity_index',
      'age_score',
      'wbc_whole_stay_max',
      'hemoglobin_whole_stay_max',
      'hematocrit_whole_stay_max',
      'platelet_whole_stay_max',
      'rbc_whole_stay_max',
      'mcv_whole_stay_max',
      'mch_whole_stay_max',
      'mchc_whole_stay_max',
      'rdw_whole_stay_max',
      'creatinine_whole_stay_max',
      'bun_whole_stay_max',
      'sodium_whole_stay_max',
      'potassium_whole_stay_max',
      'glucose_whole_stay_max',
      'bicarbonate_whole_stay_max',
      'chloride_whole_stay_max',
      'calcium_whole_stay_max',
      'anion_gap_whole_stay_max',
    ],
    removeOutliers: true,
    outlierMethod: 'p99_winsorize',
    outlierIqrMultiplier: 1.5,
    outlierVars: ['SIRI', 'Glucose', 'Wbc', 'Platelet', 'Creatinine', 'Bun'],
    excludeMissingExposure: true,
    missingThreshold: 50,
    pValueMethod: 'wilcoxon_fisher',
    twoGroupContinuous: 'wilcoxon',
    multiGroupContinuous: 'kruskal_wallis',
    twoGroupCategorical: 'fisher',
    multiGroupCategorical: 'chisq_simulated',
    exposureTransform: 'continuous',
    minAdmissionHours: 0,
    onlyFirstAdmission: true,
    populationCountValidated: false,
    filteredPopulationCount: 0,
    patientIdsSql: null,
  };
}

/** Step2 组件态默认（缺失值处理开/基线表之前/mice；异常值开/P99 双侧） */
export function defaultStep2Config() {
  return {
    imputeEnabled: true,
    imputeTiming: 'before',
    imputeMethod: 'mice',
    outliersEnabled: true,
    exposureGrouping: 'continuous',
  };
}

/* ---------- 请求载荷（bundle 对应 fetch 的 body，逐字段） ---------- */

export function buildSessionInitPayload(f) {
  return {
    populationType: f.populationType,
    customBaseType: f.customBaseType,
    customType: f.customType || null,
    icdCodes: f.icdCodes,
    operationIcdCodes: f.operationIcdCodes || [],
    comorbidityGroups: f.comorbidityGroups,
    icdKeywords: [],
    ageMin: f.ageMin,
    ageMax: f.ageMax,
    losMin: f.minAdmissionHours,
    gender: f.gender,
    onlyFirstAdmission: f.onlyFirstAdmission,
    exposures: f.exposures,
    covariates: f.covariates,
    outcomes: f.outcomes,
    extraExcludeItemids: f.extraExcludeItemids || '',
    totalCount: f.filteredPopulationCount ?? 0,
    filteredCount: f.filteredPopulationCount ?? 0,
    filteredCountBeforeExposure: f.filteredPopulationCount ?? 0,
    excludedByExposure: 0,
  };
}

export function buildCountPayload(f) {
  return {
    populationType: f.populationType,
    customBaseType: f.customBaseType,
    customType: f.customType,
    icdCodes: f.icdCodes,
    operationIcdCodes: f.operationIcdCodes || [],
    comorbidities: f.comorbidities,
    comorbidityGroups: f.comorbidityGroups,
    ageMin: f.ageMin,
    ageMax: f.ageMax,
    onlyFirstAdmission: f.onlyFirstAdmission,
    minAdmissionHours: f.minAdmissionHours,
    excludeMissingExposure: f.excludeMissingExposure,
    exposure_raw_indicators: f.excludeMissingExposure ? exposureRawIndicators(f.exposures) : [],
    extraExcludeItemids: f.extraExcludeItemids || '',
  };
}

/** 已选暴露 → 原始指标 CSV 列集合（bundle Aw：rawMetrics > selectedCsvNames > csv_name） */
export function exposureRawIndicators(exposures) {
  return (exposures || []).flatMap((e) => {
    if (e.rawMetrics && e.rawMetrics.length > 0) return e.rawMetrics;
    if (e.selectedCsvNames && Object.keys(e.selectedCsvNames || {}).length > 0)
      return Object.values(e.selectedCsvNames);
    return e.csv_name ? [e.csv_name] : [];
  });
}

/** Step1→Step2 暴露列名（bundle：nameEn 括号缩写 → 大写连续段 → 首词 → 'SIRI'） */
export function exposureColumnName(exposures) {
  const e = (exposures || [])[0];
  if (!e) return 'SIRI';
  const m1 = (e.nameEn || '').match(/\((\w+)\)/);
  if (m1) return m1[1];
  const m2 = (e.name || '').match(/([A-Z]{2,})/);
  if (m2) return m2[1];
  return (e.nameEn || '').split(' ')[0] || 'SIRI';
}

/** 首条已选暴露的 CSV 列（bundle Step4/5 取法；缺省兜底原版硬编码值） */
export function firstExposureCsvName(exposures) {
  const e = (exposures || [])[0];
  return (e && e.csv_name) || 'neutrophil_count_10^9/L_first_24h_mean';
}

export function buildTable1Payload(f, cfg, sessionDir, patientIds) {
  const covSet = [...new Set([...(f.covariates || []), ...(f.comorbidities || [])])];
  const outliersOn = cfg.outliersEnabled !== false && f.removeOutliers;
  return {
    engine: 'r',
    sessionDir: sessionDir || undefined,
    patient_ids: patientIds && patientIds.length > 0 ? patientIds : undefined,
    population: f.customBaseType === 'hospital' ? 'hospital' : 'icu',
    disease: f.populationType === 'sepsis' ? 'sepsis' : 'other',
    outcome: f.outcomes[0] || 'hospital_mortality',
    impute: cfg.imputeEnabled !== false && cfg.imputeTiming === 'before',
    impute_method: cfg.imputeMethod || 'mice',
    impute_timing: cfg.imputeTiming || 'before',
    include_comorbidities: Boolean(f.comorbidities && f.comorbidities.length > 0),
    remove_outliers: Boolean(outliersOn),
    outlier_method: f.outlierMethod,
    outlier_iqr_multiplier: f.outlierIqrMultiplier,
    outlier_vars: f.outlierVars,
    missing_threshold: f.missingThreshold,
    p_value_method: f.pValueMethod,
    two_group_continuous: f.twoGroupContinuous || 'wilcoxon',
    multi_group_continuous: f.multiGroupContinuous || 'kruskal_wallis',
    two_group_categorical: f.twoGroupCategorical || 'fisher',
    multi_group_categorical: f.multiGroupCategorical || 'chisq_simulated',
    exposure_transform: f.exposureTransform,
    exclude_missing_exposure: f.excludeMissingExposure,
    exposure_raw_indicators: exposureRawIndicators(f.exposures).length > 0 ? exposureRawIndicators(f.exposures) : undefined,
    min_admission_hours: f.minAdmissionHours,
    only_first_admission: f.onlyFirstAdmission,
    age_min: f.ageMin,
    age_max: f.ageMax,
    continuous_vars: undefined,
    exposure_compounds: (f.exposures || [])
      .filter((e) => e.isCompound)
      .map((e) => ({ id: e.id || '', name: e.name || '', formula: e.formula || '', rawMetrics: e.rawMetrics || [] })),
    exposure_col: exposureColumnName(f.exposures),
    exposure_csv_names: (f.exposures || []).flatMap((e) => (e.selectedCsvNames ? Object.values(e.selectedCsvNames) : [])),
    covariates: covSet.length > 0 ? covSet : undefined,
  };
}

export function buildCoxPayload(f, sessionDir, patientIds) {
  return {
    session_dir: sessionDir || undefined,
    patient_ids: patientIds,
    exposure_col: firstExposureCsvName(f.exposures),
    exposure_compound: undefined,
    covariates: f.covariates,
    impute_method: 'mice',
    exposure_transform: f.exposureTransform || 'continuous',
  };
}

export function buildRcsPayload(f, sessionDir, patientIds) {
  return buildCoxPayload(f, sessionDir, patientIds);
}

export function buildSubgroupPayload(f, sessionDir, patientIds) {
  return {
    session_dir: sessionDir || undefined,
    patient_ids: patientIds,
    exposure_col: firstExposureCsvName(f.exposures),
  };
}

export function buildSensitivityPayload(f, sessionDir, patientIds) {
  return {
    session_dir: sessionDir || undefined,
    patient_ids: patientIds,
    exposure_col: firstExposureCsvName(f.exposures),
    covariates: f.covariates && f.covariates.length > 0 ? f.covariates : ['age', 'gender', 'sofa'],
  };
}

/* ---------- 错误转译（工单：不裸奔上游错误原文/状态码） ---------- */

export function friendlyAnalysisError(err) {
  const msg = err && err.message ? String(err.message) : '';
  if (err && err.name === 'AbortError') return { title: '分析已中止', detail: '您取消了本次分析，可点击重试重新执行。' };
  // ⑯① 程序错误（前端处理 bug）不得伪装成「上游不可用」误导排查方向——如实标注处理异常
  if (err && (err.name === 'TypeError' || err.name === 'ReferenceError' || err.name === 'RangeError' || err.name === 'SyntaxError')) {
    return { title: '分析处理异常', detail: '结果处理时发生内部错误，请点击重试；若持续出现请联系支持。' };
  }
  if (/timeout|超时/i.test(msg)) return { title: '上游分析服务超时', detail: '原站分析接口响应时间过长，请稍后点击重试。' };
  if (err && err.upstreamStatus) {
    return {
      title: '上游分析服务不可用',
      detail: '原站分析接口暂时返回错误（可能是数据导出服务未就绪），请稍后点击重试。',
    };
  }
  if (/Failed to fetch|NetworkError|ECONNREFUSED|ENOTFOUND/i.test(msg)) {
    return { title: '无法连接上游服务', detail: '分析服务网络不可达，请检查网络后重试。' };
  }
  if (msg) {
    // 上游业务错误（如 SSE error 事件 message）转译为友好文案，不透传原文
    return { title: '上游分析服务不可用', detail: '原站分析接口暂时不可用，请稍后点击重试。' };
  }
  return { title: '分析失败', detail: '发生未知错误，请点击重试。' };
}

/** knots 归一（⑯①）：r_rcs.R 输出 knots 为标量数字（如 4），前端多处假设数组——
    标量 → [标量]，数组原样，null/undefined → []。统一入口，防 .map TypeError 丢结果。 */
export function knotList(v) {
  if (Array.isArray(v)) return v;
  if (v == null) return [];
  return [v];
}

/** Cox 单模型统计量归一（⑰② 钉死）：后端真值在 summary[0]（variable/coef/hr/ci_lower/ci_upper/p_value），
    顶层只有 n/events/log_likelihood——页面旧实现读顶层 m.hr/m.ci_lower/m.p_value 恒为 undefined → 表格全「-」。
    summary[0] 优先、旧顶层字段兼容（旧 mock/历史数据形状）。 */
export function coxModelStats(m) {
  const row = m && Array.isArray(m.summary) && m.summary[0] ? m.summary[0] : (m || {});
  return {
    hr: row.hr != null ? row.hr : (m && m.hr),
    ci_lower: row.ci_lower != null ? row.ci_lower : (m && m.ci_lower),
    ci_upper: row.ci_upper != null ? row.ci_upper : (m && m.ci_upper),
    p_value: row.p_value != null ? row.p_value : (m && m.p_value),
    n: m ? m.n : undefined,
    events: m ? m.events : undefined,
  };
}

/* ---------- Step2 12 步假进度（bundle：前端定时器模拟；失败即停——工单修正点） ---------- */

export const TABLE1_PROGRESS_STEPS = [
  { step: 1, delay: 2000, message: '加载原始数据…', duration: 2, icon: '📥' },
  { step: 2, delay: 5000, message: '计算暴露因素…', duration: 3, icon: '🔬' },
  { step: 3, delay: 9000, message: '异常值处理…', duration: 4, icon: '📊' },
  { step: 4, delay: 12000, message: '分析缺失值模式', duration: 3, icon: '🔍' },
  { step: 5, delay: 15000, message: '排除不参与插补的变量…', duration: 2, icon: '🧹' },
  { step: 6, delay: 18000, message: 'MICE 多重插补（m=5, maxit=5, method=rf, seed=123）', duration: 40, icon: '🤖' },
  { step: 7, delay: 58000, message: '提取第 4 个插补数据集', duration: 2, icon: '✅' },
  { step: 8, delay: 66000, message: '生成总体基线表（gtsummary）', duration: 8, icon: '📋' },
  { step: 9, delay: 75000, message: '生成存活/死亡分组基线表', duration: 8, icon: '📋' },
  { step: 10, delay: 83000, message: '暴露因素二分类分组', duration: 3, icon: '📐' },
  { step: 11, delay: 88000, message: '生成二分类分组基线表', duration: 15, icon: '📋' },
  { step: 12, delay: 88000, message: '导出文件...', duration: 3, icon: '📄' },
];

/** 剩余秒数（含当前步；bundle 口径按 0 基索引取当前步起算） */
export function remainingSeconds(progress, steps) {
  const list = steps || TABLE1_PROGRESS_STEPS;
  return list.slice(Math.max(0, progress.step - 1)).reduce((sum, s) => sum + (s.duration || 1), 0);
}

/* ---------- Step3 分析进度 4 项 ---------- */

export function defaultStep3Tasks() {
  return [
    { id: 'cox', name: 'Cox 比例风险回归', status: 'pending', detail: '' },
    { id: 'km', name: 'Kaplan-Meier 生存曲线', status: 'pending', detail: '' },
    { id: 'rcs', name: 'RCS 限制立方样条', status: 'pending', detail: '' },
    { id: 'lowess', name: 'LOWESS 平滑拟合', status: 'pending', detail: '' },
  ];
}

/** 进度归约（纯函数，供测试）：tasks + 事件 → 新 tasks/percent */
export function reduceStep3Tasks(tasks, taskId, status, detail = '') {
  return tasks.map((t) => (t.id === taskId ? { ...t, status, detail: detail || t.detail } : t));
}

export function step3Percent(tasks) {
  const done = tasks.filter((t) => t.status === 'done').length;
  return Math.round((done / tasks.length) * 100);
}

/* ---------- SSE 解析（subgroup/sensitivity：data: 行 + [DONE]） ---------- */

/** 增量 SSE 行解析器：feed(chunk) → 事件数组（{type,...}），末尾不完整行留在缓冲 */
export function createSseLineParser() {
  let buf = '';
  return {
    feed(chunk) {
      buf += chunk;
      const events = [];
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const payload = line.slice(6);
        if (payload === '[DONE]') {
          events.push({ type: 'done' });
          continue;
        }
        try {
          events.push(JSON.parse(payload));
        } catch {
          /* 非 JSON 行忽略（与原版一致：catch{}） */
        }
      }
      return events;
    },
  };
}

/** 通用 SSE 消费归约：事件流 → {result, log, error}（progress 事件驱动 onProgress） */
export function reduceSseAnalysis(state, event, onProgress) {
  const next = { ...state };
  if (!event || typeof event !== 'object') return next;
  if (event.type === 'progress') {
    if (typeof onProgress === 'function') onProgress(event.message || '');
    return next;
  }
  if (event.type === 'error') {
    next.error = new Error(event.message || '分析失败');
    return next;
  }
  if (event.type === 'done') return next;
  // 其余事件 = 最终结果对象（含 code_snapshot/overall/subgroups/... 或 e_value/scenarios）
  next.result = event;
  if (Array.isArray(event.log)) next.log = event.log;
  return next;
}

/* ---------- 年龄校验（原版：非法 → 下一步禁用，无文案提示） ---------- */
export function isAgeRangeValid(f) {
  return (
    Number.isFinite(f.ageMin) &&
    Number.isFinite(f.ageMax) &&
    f.ageMin >= 0 &&
    f.ageMax <= 120 &&
    f.ageMin <= f.ageMax
  );
}

/* ---------- 控制台页签上下文标签（bundle qO：Step→{name,file}） ---------- */
export const CONSOLE_TAB_CONTEXT = {
  1: { name: 'SQL 人群筛选', file: '' },
  2: { name: 'r_table1.R', file: 'r_table1.R' },
  3: { name: 'r_survival.R', file: 'r_survival.R' },
  4: { name: 'r_subgroup.R', file: 'r_subgroup.R' },
  5: { name: 'r_sensitivity.R', file: 'r_sensitivity.R' },
};

/* ---------- 创建页面状态 ---------- */
export function createMoState() {
  const filters = defaultFilters();
  filters.imputeMethod = 'mice'; // Step3 配置卡默认（Step2 缺失值卡的 method 在 step2Config.imputeMethod）
  return {
    step: 1,
    filters,
    customTab: 'search',
    step2Config: defaultStep2Config(),
    patientIdCount: 0,
    patientIds: [],
    step2DataReady: false,
    step2DataMessage: '',
    sessionDir: '',
    sessionName: '',
    exposuresLibrary: [], // 服务端解析的 28 项
    exposuresLoading: false,
    exposuresError: '',
    expUI: { query: '', tab: 'all', detail: null, detailOptions: {}, scanOpen: false },
    selectedDetail: null,
    selectedOptions: {},
    countResult: null, // {pipeline:[{label,count}...], final, retained, sqlLog, patientIdsSql}
    counting: false,
    countError: null,
    table1: null, // {rows, grouped, totals:{total,survival,death}, missingReport}
    table1Progress: null, // {step,total,message}
    table1Error: null,
    generating: false,
    step3: { tasks: defaultStep3Tasks(), running: false, error: null, result: null, seconds: 0 },
    step4: { running: false, error: null, result: null, log: [] },
    step5: { running: false, error: null, result: null, log: [] },
    console: { tab: 'code', collapsed: false, snapshots: {}, sqlPreview: '', params: {}, logEntries: [] },
  };
}
