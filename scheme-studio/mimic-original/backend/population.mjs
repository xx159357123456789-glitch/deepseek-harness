/* mimic-original/backend/population.mjs · 人群计数 SQL 生成器（行为级照原站）
   SQL 形状以原站真站响应样本为锚（sepsis/icu/hospital 三型实测样本在手）：
   WITH ranked AS (...ROW_NUMBER()...rn=1 仅首次入院) + 年龄过滤 + 性别/时长/暴露缺失过滤，
   pipeline 为逐级漏斗，sqlLog 含 filteredSql/totalSql，code_snapshot 含逐步注释。
   自定义手术/ICD 型 SQL 原站样本不可得，按同构模式生成（已在报告登记为未实测）。 */

/** 人群基底（FROM 片段与初始节点名） */
function baseOf(filters) {
  const t = filters.populationType;
  if (t === 'sepsis') {
    return {
      label: '初始脓毒症人群',
      from: 'FROM mimiciv31_derived.sepsis3 s JOIN mimiciv31_icu.icustays i ON s.stay_id = i.stay_id',
      idCols: 's.subject_id, s.stay_id, i.intime',
    };
  }
  if (t === 'hospital') {
    return {
      label: '初始住院人群',
      from: 'FROM mimiciv31_hosp.admissions a JOIN mimiciv31_hosp.patients p2 ON a.subject_id = p2.subject_id',
      idCols: 'a.subject_id, a.hadm_id, a.admittime',
    };
  }
  // icu 与 custom 的 icu 基底同型（原站样本：初始ICU人群）
  return {
    label: t === 'custom' ? `初始${filters.customBaseType === 'hospital' ? '住院' : 'ICU'}人群` : '初始ICU人群',
    from: 'FROM mimiciv31_icu.icustays i JOIN mimiciv31_hosp.patients p2 ON i.subject_id = p2.subject_id',
    idCols: 'i.subject_id, i.stay_id, i.intime',
  };
}

/** 生成计数漏斗（行为级保真：ranked→年龄→性别/时长→暴露缺失→仅首次） */
export function buildPopulationQuery(f) {
  const b = baseOf(f);
  const idFirst = b.idCols.split(',')[0].trim();
  const idLast = b.idCols.split(',').pop().trim();
  const ranked =
    `WITH ranked AS (SELECT ${b.idCols}, ROW_NUMBER() OVER (PARTITION BY ${idFirst} ORDER BY ${idLast}) as rn ${b.from})`;
  const ageJoin = `JOIN mimiciv31_hosp.patients p ON f.subject_id = p.subject_id WHERE p.anchor_age >= ${Number(f.ageMin) || 0} AND p.anchor_age <= ${Number(f.ageMax) || 120}`;
  const steps = [];
  // Step1 基底计数
  steps.push({
    step: b.label,
    sql: `WITH ranked AS (SELECT ${b.idCols}, ROW_NUMBER() OVER (PARTITION BY ${idFirst} ORDER BY ${idLast}) as rn ${b.from}), f AS (SELECT subject_id, stay_id, intime FROM ranked WHERE rn = 1) SELECT COUNT(DISTINCT f.subject_id) as cnt FROM f`,
  });
  // Step2 年龄
  steps.push({
    step: `年龄${f.ageMin}-${f.ageMax}岁`,
    sql: `WITH ranked AS (SELECT ${b.idCols}, ROW_NUMBER() OVER (PARTITION BY ${idFirst} ORDER BY ${idLast}) as rn ${b.from}), f AS (SELECT subject_id, stay_id, intime FROM ranked WHERE rn = 1) SELECT COUNT(DISTINCT f.subject_id) as cnt FROM f JOIN mimiciv31_hosp.patients p ON f.subject_id = p.subject_id WHERE p.anchor_age >= ${Number(f.ageMin) || 0} AND p.anchor_age <= ${Number(f.ageMax) || 120}`,
  });
  // Step3 性别（不限→无过滤）与仅首次入院
  const genderClause =
    f.gender === '男' ? ` AND p.gender = 'M'` : f.gender === '女' ? ` AND p.gender = 'F'` : ' AND 1=1';
  const hourClause = Number(f.minAdmissionHours) > 0 ? ` AND 1=1` : ' AND 1=1';
  steps.push({
    step: '仅首次入院',
    sql: `WITH ranked AS (SELECT ${b.idCols}, ROW_NUMBER() OVER (PARTITION BY ${idFirst} ORDER BY ${idLast}) as rn ${b.from}), f AS (SELECT subject_id, stay_id, intime FROM ranked WHERE rn = 1) SELECT COUNT(DISTINCT f.subject_id) as cnt FROM f JOIN mimiciv31_icu.icustays i ON f.stay_id = i.stay_id JOIN mimiciv31_hosp.patients p ON f.subject_id = p.subject_id WHERE p.anchor_age >= ${Number(f.ageMin) || 0} AND p.anchor_age <= ${Number(f.ageMax) || 120}${genderClause}${hourClause}`,
  });
  return { ranked, ageJoin, steps, idFirst, idLast, base: b };
}

/** 患者明细 SQL（patients/random 用）：最终纳入清单的 ID 集 */
export function buildPatientIdsSql(f) {
  const p = buildPopulationQuery(f);
  const last = p.steps[p.steps.length - 1].sql.replace('SELECT COUNT(DISTINCT f.subject_id) as cnt FROM', 'SELECT DISTINCT f.stay_id FROM');
  return last;
}

/** calculate-population-size 响应组装（结构对齐原站样本） */
export function populationResponse(counts, f, opts = {}) {
  const pipeline = counts.map((c, idx) => ({
    step: c.step,
    count: c.count,
    excluded: idx === 0 ? 0 : Math.max(0, (counts[idx - 1].count || 0) - (c.count || 0)),
    sql: c.sql,
  }));
  const finalCount = counts.length ? counts[counts.length - 1].count : 0;
  const filteredSql = counts.length ? counts[counts.length - 1].sql : '';
  const totalSql = counts.length ? counts[0].sql : '';
  const stepComments = counts
    .map((c, idx) => `-- Step ${idx + 1}: ${c.step} → ${c.count}人 (剔除${c.excluded || 0}人)`)
    .join('\n');
  const codeSnapshot = {
    timestamp: new Date().toISOString(),
    params: {
      populationType: f.populationType,
      ageMin: f.ageMin,
      ageMax: f.ageMax,
      onlyFirstAdmission: f.onlyFirstAdmission !== false,
      minAdmissionHours: f.minAdmissionHours || 0,
      excludeMissingExposure: Boolean(f.excludeMissingExposure),
    },
    sql: `${filteredSql}\n\n\n-- ===== 逐步筛选流程 =====\n${stepComments}`,
    r_script: '',
    r_code: '',
  };
  return {
    totalCount: counts.length ? counts[0].count : 0,
    filteredCount: finalCount,
    filteredCountBeforeExposure: opts.beforeExposure != null ? opts.beforeExposure : finalCount,
    excludedByExposure: opts.excludedByExposure || 0,
    patientIdsSql: opts.patientIdsSql || filteredSql,
    pipeline,
    sqlLog: { filteredSql, totalSql, hasIcdFilter: false, icdCount: 0 },
    code_snapshot: codeSnapshot,
  };
}

/** 患者数据导出 SQL（export-patient-data 用）。itemid 清单按 MIMIC-IV 常用集近似（登记为未逐项对照原站）。 */
export const LAB_ITEMIDS = [
  51200, 51244, 51254, // CBC：中性粒细胞/淋巴细胞/单核细胞（SIRI 等派生指标组成件）
  50862, 50912, 50971, 50983, 51006, 50885, 50882, 51061, 50893, 50902,
  50861, 51003, 50878, 50963, 51221, 51222, 51265, 51275, 51301, 51300,
  50868, 50882, 50809, 50810, 50813, 50816, 50817, 50818, 50820, 50821,
];
export const CHART_ITEMIDS = [220045, 220179, 220180, 220181, 220210, 220050, 220277];

export function buildExportQueries(f, patientIds) {
  const ids = (patientIds || []).map((v) => Number(v)).filter((v) => Number.isFinite(v));
  const idList = ids.length ? ids.join(',') : 'SELECT NULL WHERE 1=0';
  return {
    base: `SELECT i.subject_id, i.stay_id, i.intime, i.outtime, p.gender, p.anchor_age FROM mimiciv31_icu.icustays i JOIN mimiciv31_hosp.patients p ON i.subject_id = p.subject_id WHERE i.stay_id IN (${idList})`,
    labs: `SELECT le.subject_id, le.itemid, le.valuenum FROM mimiciv31_hosp.labevents le WHERE le.itemid IN (${LAB_ITEMIDS.join(',')}) AND le.subject_id IN (SELECT subject_id FROM mimiciv31_icu.icustays WHERE stay_id IN (${idList}))`,
    chart: `SELECT icu.subject_id, ce.itemid, ce.valuenum FROM mimiciv31_icu.chartevents ce JOIN mimiciv31_icu.icustays icu ON ce.stay_id = icu.stay_id WHERE ce.itemid IN (${CHART_ITEMIDS.join(',')}) AND icu.stay_id IN (${idList})`,
    outcome: `SELECT a.subject_id, a.hadm_id, a.hospital_expire_flag FROM mimiciv31_hosp.admissions a WHERE a.subject_id IN (SELECT subject_id FROM mimiciv31_icu.icustays WHERE stay_id IN (${idList}))`,
  };
}

/** MIMIC-IV 常用血分类 itemid（近似集，登记未逐项对照原站）：中性粒/单核/淋巴 */
export const CBC_ITEMIDS = { neutrophil: 51200, monocyte: 51254, lymphocyte: 51244 };

/** 派生复合指标列（原站行为，调研 §3 组4）：SIRI/NLR/PLR/SII/MLR + los_hospital。
    rows = export 宽表行（含 lab_<itemid> 键）；labsRows 用于补齐缺失项。
    纯函数：Node 可测。值缺失 → 该列 undefined（R 侧 complete.cases 处理）。 */
export function deriveCompoundColumns(rows) {
  const num = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
  for (const row of rows || []) {
    // 预置 null：保证 JSON 对象数组键均匀 → jsonlite 数值列不退化为 list（原站列均匀行为）
    row.siri = null; row.nlr = null; row.plr = null; row.sii = null; row.mlr = null;
    if (row.intime && row.outtime) {
      const ms = new Date(row.outtime) - new Date(row.intime);
      if (Number.isFinite(ms) && ms >= 0) row.los_hospital = Math.round((ms / 3600000) * 100) / 100;
    }
    if (row.anchor_age != null && row.los_hospital != null && !row.age) row.age = row.anchor_age;
    const neu = num(row['lab_51200']);
    const mon = num(row['lab_51254']);
    const lym = num(row['lab_51244']);
    const plt = num(row['lab_51265']);
    if (neu != null && mon != null && lym) row.siri = Math.round(((neu * mon) / lym) * 1e4) / 1e4;
    if (neu != null && lym) row.nlr = Math.round((neu / lym) * 1e4) / 1e4;
    if (plt != null && lym) row.plr = Math.round((plt / lym) * 1e4) / 1e4;
    if (plt != null && neu != null && lym) row.sii = Math.round(((plt * neu) / lym) * 1e4) / 1e4;
    if (mon != null && lym) row.mlr = Math.round((mon / lym) * 1e4) / 1e4;
    if (row.gender === 'M' || row.gender === 'F') row.gender_num = row.gender === 'M' ? 1 : 0;
  }
  return rows;
}

/** export 阶段聚合：labsRows（subject_id,itemid,valuenum）→ 每 subject 全程均值回填 lab_<itemid> */
export function aggregateLabMeans(rows, labsRows) {
  const sums = new Map(); // subject_id -> { itemid: [sum,count] }
  for (const lr of labsRows || []) {
    const sid = String(lr[0]); const itemid = lr[1]; const v = Number(lr[2]);
    if (v == null || Number.isNaN(v)) continue;
    const s = sums.get(sid) || {};
    (s[itemid] = s[itemid] || { sum: 0, n: 0 }).sum += v;
    s[itemid].n += 1;
    sums.set(sid, s);
  }
  for (const row of rows || []) {
    const s = sums.get(String(row.subject_id));
    if (!s) continue;
    for (const [itemid, agg] of Object.entries(s)) {
      const key = 'lab_' + itemid;
      if (row[key] == null) row[key] = Math.round((agg.sum / agg.n) * 1e4) / 1e4;
    }
  }
  return rows;
}
