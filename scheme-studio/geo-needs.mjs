// 售前方案台 · 数据集调研需求收集与占位哨兵（纯函数，零依赖零 import）
// 浏览器（app.js 需求收集）与服务端（geo-survey.mjs 哨兵）共享同一份口径——
// 终验打回修复（DS-GEO-AI-SURVEY-001）：占位文字/字段名/提示文案严禁当作真实需求。

/** 字面占位短语：值或关键词「包含」即判占位（小写比较）。 */
export const PLACEHOLDER_PHRASES = [
  '疾病名称',
  '疾病名',
  '病名',
  '待补充',
  '待填写',
  '待填',
  '占位',
  '示例',
  '请输入',
  '请填写',
  '请选择',
  'disease name',
  'keywords',
  '关键词',
  '字段名',
  '参数名',
  'placeholder',
  'tbd',
];

/** 字面占位词：整词「精确等于」即判占位（含字段名被当成值回填的形态）。 */
export const PLACEHOLDER_EXACT = [
  '疾病',
  '疾病1',
  '疾病2',
  '表型',
  '药物',
  '中药',
  '毒物',
  '肿瘤',
  '代谢性疾病',
  '研究对象',
  'disease',
  'phenotype',
  'drug',
  'none',
  'null',
  'undefined',
  'n/a',
  'na',
  '-',
  '—',
  '?',
];

/** 是否占位/字段名类字面词（空串也算占位）。 */
export function isPlaceholderTerm(t) {
  const norm = String(t == null ? '' : t).trim().toLowerCase();
  if (!norm) return true;
  if (PLACEHOLDER_EXACT.includes(norm)) return true;
  return PLACEHOLDER_PHRASES.some((p) => norm.includes(p));
}

/** 长文本占位判定（需求框整段文字）：空串占位；短文（≤24 字）整句像占位词判占位；
    长句放行（短语子串匹配只适用于词级输入，避免误伤正常长需求）。 */
export function isPlaceholderText(s) {
  const t = String(s == null ? '' : s).trim();
  if (!t) return true;
  return t.length <= 24 && isPlaceholderTerm(t);
}

/** 关键词列表里的占位词（服务端哨兵用；空列表直接通过）。 */
export function placeholderTermsOf(terms) {
  return (terms || []).filter((t) => isPlaceholderTerm(t));
}

/**
 * 需求收集过滤（纯函数）：只保留用户真实键入的值——
 * 空串/纯空白、占位文案（待补充等）、值=字段名本身（把「疾病」填进疾病格）一律剔除。
 * 前端 collectParamValues 与服务端策略提示词共用，杜绝占位文字进检索链路。
 */
export function realNeedsOf(values) {
  const out = {};
  for (const [k, v] of Object.entries(values || {})) {
    const s = String(v == null ? '' : v).trim();
    if (!s) continue;
    if (isPlaceholderTerm(s)) continue;
    if (s === String(k).trim()) continue;
    out[k] = s;
  }
  return out;
}

/** 是否存在真实需求（至少一个真实键入值）。 */
export function hasRealNeed(values) {
  return Object.keys(realNeedsOf(values)).length > 0;
}
