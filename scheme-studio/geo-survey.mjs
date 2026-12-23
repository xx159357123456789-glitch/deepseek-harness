// 售前方案台 · GEO 数据集 AI 调研 —— 服务端 agentic RAG 循环（工单 DS-GEO-AI-SURVEY-001 增补）
// 架构口径（用户 2026-11-20 裁定）：agent 提取检索词 → 调关键词扫描接口（geo-search.mjs）→
// 读返回精简结果 → 自评覆盖度 → 补词/换词再查 → 循环，上限 3 轮。大模型调用全在服务端
// （复用 qa-engine/llm.mjs 接线，前端不碰密钥）；大模型不可用 → 降级单轮普通检索（用疾病字段值）。
// 纯函数（策略解析/决策解析/合并去重溯源/对比排序）与编排器均可注入假 LLM 驱动单测，不打真模型。
import { defaultLlm } from './qa-engine/llm.mjs';
import { searchGeoLibrary, matchesSampleType, enrichCuratedFlags } from './geo-search.mjs';
import { surveyConstraints, matchesSurveyConstraints, stripSurveyConditions } from './survey-constraints.mjs';
import {
  matchCuratedEntries,
  projectCuratedRecord,
  mergeCuratedAndFull,
} from './geo-curated.mjs';
import {
  hasRealNeed,
  realNeedsOf,
  placeholderTermsOf,
  isPlaceholderTerm,
  isPlaceholderText,
} from './geo-needs.mjs';

export const SURVEY_MAX_ROUNDS = 3; // 轮次上限（防烧钱）
export const SURVEY_MAX_TERMS_PER_ROUND = 4; // 每轮关键词上限
export const SURVEY_TOTAL_TIMEOUT_MS = 55000; // 整条循环总预算（客户端 60s 之内留余量）
export const SURVEY_PER_TERM_LIMIT = 20; // 每个词扫描的条数上限
export const SURVEY_DEFAULT_LIMIT = 30; // 最终合并结果默认条数上限

export const INTENT_LABELS = {
  disease: '单纯疾病',
  disease_drug: '疾病+用药',
  contrast: '对比分组',
};

function surveyTimeout(ms) {
  const e = new Error(`GEO 调研超时（预算 ${Math.round(ms / 1000)}s）`);
  e.code = 'GEO_TIMEOUT';
  return e;
}

/** 终验打回修复：识别不出需求 → 立刻打回（code=SURVEY_NO_REQUIREMENT），一次检索都不许发。 */
function noRequirementError(detail = '') {
  const e = new Error(`请先填写疾病或研究需求，再点 AI 数据集调研${detail ? `（${detail}）` : ''}`);
  e.code = 'SURVEY_NO_REQUIREMENT';
  return e;
}

function diseaseQuery(text) {
  const query = stripSurveyConditions(text).replace(/单细胞(?:转录组)?|空间转录组|普通转录组|转录组|sc\s*[- ]?rna(?:[- ]?seq)?|single[-\s]?cell(?:\s+rna[- ]?seq)?|spatial(?:\s+transcriptomics)?|bulk(?:\s+rna[- ]?seq)?|rna[-\s]?seq/gi, ' ').replace(/^[\s,，;；、]+|[\s,，;；、]+$/g, '').trim();
  const parts = query.split(/[,，;；、]/).map(part => part.trim()).filter(Boolean);
  const disease = parts.length > 1 && parts.slice(1).some(part => /^(?:肺|血|全血|血浆|血清|肝|肾|脑|肠|心脏|(?:肺|肝|肾|肿瘤)组织)$|临床|预后|生存|随访|组织|tissue/i.test(part)) ? parts[0] : query;
  return /^(?:药物|药品|drug|drugs|药物研究)$/i.test(disease) ? '' : disease;
}

/** 降级检索词（纯函数）：疾病→疾病1→疾病2 首个非空；全空返回空串。 */
export function fallbackQueryOf(values) {
  const vals = values || {};
  for (const p of ['疾病', '疾病1', '疾病2']) {
    const v = String(vals[p] == null ? '' : vals[p]).trim();
    if (v) return v;
  }
  return '';
}

/* ---------- 宽松解析工具（模型输出格式漂移容错） ---------- */

/** 从模型回复中提取第一个 JSON 对象：容忍 ``` 围栏与前后散文；失败返回 null。 */
function extractJsonObject(text) {
  const s = String(text == null ? '' : text);
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  const body = fenced ? fenced[1] : s;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const v = JSON.parse(body.slice(start, end + 1));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

/** 字符串列表宽松化：数组逐项取字符串；字符串按常见分隔符切（不切空格，保住「breast cancer」）。 */
function coerceList(v) {
  if (Array.isArray(v)) return v.map((x) => String(x == null ? '' : x).trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(/[,，、;；|\n]+/).map((x) => x.trim()).filter(Boolean);
  return [];
}

function dedupeCap(arr, cap) {
  const out = [];
  for (const x of arr || []) {
    if (!x || out.includes(x)) continue;
    out.push(x);
    if (out.length >= cap) break;
  }
  return out;
}

/* ---------- 需求识别 → 检索策略 ---------- */

/* ---------- 样本类型（工单 item 37 · 2026-11-26：检索类型跟数据集组走） ----------
   单细胞组只出单细胞（scRNA-seq/单细胞转录组），bulk 组只出 bulk。
   类型词（手动关键词里的「单细胞」等）必须真进 GEO 查询词与结果过滤；
   30 条全转录组的情况不得再现。类型判据锚在结构化字段（seqType/seqTech），
   不拿疾病/分组文本猜。 */
export const SAMPLE_TYPE_LABELS = { singlecell: '单细胞', bulk: 'bulk 转录组' };

const SC_REC_RE = /单细胞|scRNA|single[- ]?cell/i;

/** 纯函数：记录是否单细胞数据集（判据=结构化测序类型字段）。 */
export function isSingleCellRecord(rec) {
  const r = rec || {};
  const s = [r.seqType, r.seqTech, r.type].map((x) => String(x == null ? '' : x)).join(' ');
  return SC_REC_RE.test(s);
}

/** 纯函数：按样本类型过滤结果。null = 不过滤（降级老路）。 */
export function filterBySampleType(rows, sampleType) {
  const list = Array.isArray(rows) ? rows : [];
  if (sampleType) return list.filter((r) => matchesSampleType(r, sampleType));
  return list;
}

/** 纯函数：需求原文里的手动类型词 → sampleType（无类型词 → null）。 */
export function sampleTypeOfText(text) {
  const s = String(text == null ? '' : text);
  if (/空间|spatial/i.test(s)) return 'spatial';
  if (/单细胞|sc\s*[- ]?rna|single[-\s]?cell/i.test(s)) return 'singlecell';
  if (/bulk|普通转录组|转录组/i.test(s)) return 'bulk';
  return null;
}

/** 第 1 轮策略提示词（纯函数）：布局定稿后需求框文字为主需求源（最高优先），
    表单真实键入值作补充上下文；占位/字段名回显经 realNeedsOf 过滤。
    工单 item 37：样本类型硬约束进提示词——意图识别必须含样本类型，不得只出「单纯疾病」。 */
export function buildStrategyPrompt(values, needText = '', sampleType = null) {
  const text = String(needText == null ? '' : needText).trim();
  const vals = realNeedsOf(values);
  const lines = [];
  if (text) lines.push(`调研需求（用户原文，最高优先）：${text.slice(0, 500)}`);
  if (Object.keys(vals).length) {
    lines.push('表单已填字段（补充上下文）：');
    for (const [k, v] of Object.entries(vals)) {
      lines.push(`- ${k}：${v.slice(0, 200)}`);
    }
  }
  if (!lines.length) lines.push('- （暂无已填需求）');
  if (sampleType === 'singlecell') {
    lines.push('样本类型（硬约束）：只检索单细胞转录组数据集（scRNA-seq / 单细胞 RNA-seq）；关键词只给疾病名及其同义词，类型条件由系统独立过滤。');
  } else if (sampleType === 'spatial') {
    lines.push('样本类型（硬约束）：只检索空间转录组数据集，类型条件由系统独立过滤。');
  } else if (sampleType === 'bulk') {
    lines.push('样本类型（硬约束）：只检索 bulk 转录组数据集（RNA-seq 等）；排除单细胞数据集，不得把 scRNA-seq 队列当候选。');
  }
  return [
    '你是售前方案台的 GEO 数据集调研助手。根据方案表单中已填的研究需求，制定 GEO 数据集检索策略。',
    ...lines,
    '',
    '请只输出一个 JSON 对象，不要任何多余文字：',
    '{"intent":"disease|disease_drug|contrast","diseaseTerms":["病名及同义词"],"keywords":["检索词"],"contrastTerms":["对比词A","对比词B"],"reason":"一句话理由"}',
    '字段说明：intent=disease(单纯疾病)/disease_drug(疾病+用药，如网药毒理)/contrast(需要对比分组的队列，如复发vs未复发)；',
    'diseaseTerms=病名及同义词，必须保留用户原文疾病；不得包含测序类型、药物或分组词。keywords=检索词，可包含疾病、药物或对比词；疾病条件由系统独立约束。',
    'contrastTerms 仅 intent=contrast 时给：数据集 groups（分组描述）里应出现的对比用词；reason 简述判断依据。',
  ].join('\n');
}

/** 解析策略回复（纯函数）：漂移容错（围栏/散文/字符串关键词/中文键名别名），无效返回 null。 */
export function parseSurveyStrategy(text) {
  const obj = extractJsonObject(text);
  if (!obj) return null;
  const rawKw = obj.keywords !== undefined ? obj.keywords : obj.检索词;
  const keywords = dedupeCap(coerceList(rawKw), SURVEY_MAX_TERMS_PER_ROUND);
  if (!keywords.length) return null;
  const rawIntent = String(
    obj.intent !== undefined ? obj.intent : obj.意图 !== undefined ? obj.意图 : ''
  ).toLowerCase();
  let key = 'disease';
  if (/contrast|对比|分组/.test(rawIntent)) key = 'contrast';
  else if (/drug|药/.test(rawIntent)) key = 'disease_drug';
  let contrastTerms = [];
  if (key === 'contrast') {
    const rawCt = obj.contrastTerms !== undefined ? obj.contrastTerms : obj.对比词;
    contrastTerms = dedupeCap(coerceList(rawCt), 4);
    if (!contrastTerms.length) key = 'disease'; // 没给对比词的「对比意图」不成立，退回单纯疾病
  }
  const reason = String(obj.reason !== undefined ? obj.reason : obj.理由 || '').slice(0, 200);
  const rawDisease = obj.diseaseTerms !== undefined ? obj.diseaseTerms : obj.疾病词;
  const diseaseTerms = dedupeCap(coerceList(rawDisease).map(diseaseQuery).filter((v) => v && !isPlaceholderTerm(v)), SURVEY_MAX_TERMS_PER_ROUND);
  return { intent: { key, label: INTENT_LABELS[key] }, keywords, diseaseTerms, contrastTerms, reason };
}

/* ---------- agent 自评 → 续查决策 ---------- */

/** 自评提示词（纯函数）：给 agent 看已查轮次与结果样例，要求 JSON 决策。 */
export function buildDecisionPrompt(summary) {
  const s = summary || {};
  const rounds = (s.rounds || [])
    .map((r) => `- 第${r.round}轮 关键词[${(r.terms || []).join('、')}] 命中 ${r.found} 条`)
    .join('\n');
  return [
    '你是 GEO 数据集调研 agent。系统已按你的关键词扫描了本地索引，请自评覆盖度（角度对不对、查全没查全）并决定是否继续。',
    `检索意图：${s.intentLabel || '单纯疾病'}`,
    '已检索轮次：',
    rounds || '- （无）',
    `当前合并去重结果共 ${s.total || 0} 条。结果样例（编号+分组描述摘要）：`,
    (s.samples || []).join('\n') || '- （无）',
    '',
    '覆盖足够、或没有更有价值的新词时，只输出：{"action":"stop","reason":"一句话"}',
    '需要补词/换词时，只输出：{"action":"search","terms":["新词1","新词2"],"reason":"一句话"}（terms 不超过 4 个，不要与已检索词重复）',
  ].join('\n');
}

/** 解析自评决策（纯函数）：漂移容错；任何解析不达意都安全停在 stop，绝不空转。 */
export function parseAgentDecision(text) {
  const obj = extractJsonObject(text);
  if (!obj) return { action: 'stop', terms: [], reason: '决策 JSON 解析失败，停止循环' };
  const action = String(obj.action == null ? '' : obj.action).toLowerCase();
  const rawTerms = obj.terms !== undefined ? obj.terms : obj.关键词;
  const terms = dedupeCap(coerceList(rawTerms), SURVEY_MAX_TERMS_PER_ROUND);
  const reason = String(obj.reason == null ? '' : obj.reason).slice(0, 200);
  if (action === 'search' && terms.length) return { action: 'search', terms, reason };
  return {
    action: 'stop',
    terms: [],
    reason: reason || (action === 'search' ? '决策未给有效新词，停止循环' : 'agent 判定覆盖足够'),
  };
}

/* ---------- 合并去重 · 溯源 · 对比排序（纯函数） ---------- */

/** 按 gse 去重合并一轮结果；每条带溯源 hitBy=[{round,term}]（只进服务端日志，前端不上屏）。 */
export function mergeRoundResults(existing, incoming, round, term) {
  const map = new Map();
  for (const r of existing || []) {
    if (r && r.gse) map.set(r.gse, { ...r, hitBy: [...(r.hitBy || [])] });
  }
  for (const r of incoming || []) {
    if (!r || !r.gse) continue;
    const cur = map.get(r.gse);
    if (cur) cur.hitBy.push({ round, term });
    else map.set(r.gse, { ...r, hitBy: [{ round, term }] });
  }
  return [...map.values()];
}

/** 对比分组意图的结果倾向（纯函数）：groups 含任一对比词的排前，其余保持原相对顺序（稳定分区）。 */
export function applyContrastRanking(results, contrastTerms) {
  const terms = (contrastTerms || []).map((t) => String(t || '').toLowerCase()).filter(Boolean);
  if (!terms.length) return [...(results || [])];
  const yes = [];
  const no = [];
  for (const r of results || []) {
    const g = String((r && r.groups) || '').toLowerCase();
    (terms.some((t) => g.includes(t)) ? yes : no).push(r);
  }
  return [...yes, ...no];
}

/** 精选优先终排序（纯函数，工单 DS-GEO-CURATED-001）：精选条目稳定排前，其余保持
    原相对顺序（=对比倾向排序后的 AI 相关度序）。无精选条目时等价原样。 */
export function applyCuratedFirst(results) {
  const yes = [];
  const no = [];
  for (const r of results || []) {
    ((r && r.curated === true) ? yes : no).push(r);
  }
  return [...yes, ...no];
}

/** 循环轨迹摘要（内部）：供自评提示词与服务端日志。 */
function summaryOf(intentLabel, rounds, merged) {
  return {
    intentLabel,
    rounds,
    total: merged.length,
    samples: merged.slice(0, 5).map((r) => `${r.gse}（${String(r.groups || '').slice(0, 40)}）`),
  };
}

/**
 * 服务端编排整条 agentic 循环（LLM 可注入替身，测试不打真模型）：
 * 1 轮策略 + 最多 maxRounds 轮扫描 + 每轮后自评；任何 LLM 故障降级为单轮普通检索
 * （用疾病字段值），响应带 mode:'fallback'。每轮扫描先查精选库（curatedEntries，
 * 工单 DS-GEO-CURATED-001：精选凑满配额秒回不扫全量，不足扫全量补齐，精选优先去重排前）。
 * @returns {{ok:true, mode:'ai'|'fallback', ...}}
 */
export async function runGeoSurvey(opts = {}) {
  const {
    values = {},
    needText = '', // 布局定稿：需求框文字为主需求源，表单值补充上下文
    sampleType = null, // 工单 item 37：检索类型跟数据集组走（'singlecell'|'bulk'|null）
    geoPath,
    llmFactory,
    limit = SURVEY_DEFAULT_LIMIT,
    maxRounds = SURVEY_MAX_ROUNDS,
    perTermLimit = SURVEY_PER_TERM_LIMIT,
    curatedEntries = null, // 精选库条目（serve.mjs 启动加载常驻内存；缺文件降级为 null/空）
    signal,
    timeoutMs = SURVEY_TOTAL_TIMEOUT_MS,
    log = () => {},
  } = opts;
  const trimmedNeed = String(needText == null ? '' : needText).trim();
  const constraints = surveyConstraints(values, trimmedNeed);
  const nonDiseaseValues = Object.entries(realNeedsOf(values)).filter(([k]) => /药|drug/i.test(k)).map(([, v]) => v.toLowerCase());
  const usableDisease = (term) => term && !nonDiseaseValues.includes(term.toLowerCase());
  const effectiveType = sampleTypeOfText(trimmedNeed) ||
    (sampleType === 'singlecell' || sampleType === 'bulk' || sampleType === 'spatial' ? sampleType : null);
  // 终验修复（布局定稿续）：需求框文字与表单值全空（或纯占位）→ 入口即打回，不调 LLM、一次检索都不发
  if (!hasRealNeed(values) && isPlaceholderText(trimmedNeed)) throw noRequirementError();
  if (trimmedNeed && !diseaseQuery(trimmedNeed) && !diseaseQuery(fallbackQueryOf(values))) throw noRequirementError('缺少疾病检索词');
  if (signal && signal.aborted) throw surveyTimeout(timeoutMs);
  const started = Date.now();
  const deadline = started + timeoutMs;
  const left = () => Math.max(1, deadline - Date.now());
  const master = new AbortController();
  const chainAbort = () => master.abort();
  if (signal) signal.addEventListener('abort', chainAbort, { once: true });
  const timer = setTimeout(() => master.abort(), timeoutMs);

  const chat = async (messages) => {
    let to;
    const guard = new Promise((_, reject) => {
      to = setTimeout(() => reject(surveyTimeout(timeoutMs)), left());
    });
    try {
      const llm = llmFactory ? llmFactory() : defaultLlm();
      return await Promise.race([llm.chat(messages, { json: true }), guard]);
    } finally {
      clearTimeout(to);
    }
  };

  const finish = (payload) => {
    const trace = {
      event: 'geo-survey',
      mode: payload.mode,
      intent: payload.intent ? payload.intent.key : null,
      keywords: payload.keywords,
      total: payload.total,
      rounds: payload.rounds,
      elapsedMs: payload.elapsedMs,
    };
    log(trace); // 服务端留痕备查（溯源标注不上前端屏）
    return payload;
  };

  // 工单 DS-GEO-CURATED-001：每轮检索先查精选库（内存常驻，秒回）——精选凑满配额
  // 就不扫 133MB 全量；不足才扫全量补剩余配额，并按 gse 去重（精选版本优先保留）。
  const curatedList = Array.isArray(curatedEntries) ? curatedEntries : [];
  const searchTerm = async (term, limit, opts = {}) => {
    opts = { ...opts, ...constraints, sampleType: effectiveType };
    if (!curatedList.length) {
      const out = await searchGeoLibrary(geoPath, term, limit, opts);
      return out.results;
    }
    const candidates = matchCuratedEntries(curatedList, term).filter((r) => matchesSampleType(r, effectiveType) && (!opts.diseaseTerms?.length || opts.diseaseTerms.some((d) => matchCuratedEntries([r], d).length))).map(r => ({ ...r }));
    await enrichCuratedFlags(geoPath, candidates, opts.signal);
    const hits = candidates.filter(r => matchesSurveyConstraints(r, constraints)).slice(0, limit).map(projectCuratedRecord);
    if (hits.length >= limit) return hits;
    const out = await searchGeoLibrary(geoPath, term, limit, opts);
    return mergeCuratedAndFull(hits, out.results, limit);
  };

  try {
    const runFallback = async (reason) => {
      // 降级取词：疾病字段值优先；无则用短需求框原文（≤12 字病名词级别才可用，长句扫描无意义）
      const shortNeed = diseaseQuery(trimmedNeed);
      const candidate = diseaseQuery(fallbackQueryOf(values)) || (shortNeed.length <= 12 ? shortNeed : '');
      const query = usableDisease(candidate) ? candidate : '';
      if (!query) {
        const e = new Error('表单未填写疾病字段，需求框也没有可用的疾病词，无法降级为普通检索');
        e.code = 'SURVEY_NO_QUERY';
        throw e;
      }
      if (isPlaceholderTerm(query)) throw noRequirementError(`疾病字段值是占位文案「${query}」`);
      if (master.signal.aborted) throw surveyTimeout(timeoutMs);
      const rows = filterBySampleType(
        await searchTerm(query, limit, {
          signal: master.signal,
          timeoutMs: left(),
          diseaseTerms: [query],
        }),
        effectiveType
      );
      return finish({
        ok: true,
        mode: 'fallback',
        fallbackReason: reason,
        intent: null,
        keywords: [query],
        diseaseTerms: [query],
        contrastTerms: [],
        sampleType: effectiveType || null,
        results: rows.slice(0, limit),
        total: Math.min(rows.length, limit),
        rounds: [{ round: 1, terms: [query], found: rows.length, decision: 'stop', reason: '降级单轮普通检索' }],
        elapsedMs: Date.now() - started,
      });
    };

    // ---- 第 1 轮：需求识别 → 检索策略（失败即降级） ----
    let strategy;
    try {
      strategy = parseSurveyStrategy(
        await chat([
          { role: 'system', content: '你是严谨的生信文献调研助手，只输出 JSON。' },
          { role: 'user', content: buildStrategyPrompt(values, trimmedNeed, effectiveType) },
        ])
      );
    } catch (err) {
      return await runFallback(`AI 识别失败（${err && err.message ? err.message : err}）`);
    }
    if (!strategy) return await runFallback('AI 识别失败（策略解析失败，已用普通检索）');
    // 终验修复二（哨兵一）：策略关键词命中占位/字段名字面词 = 识别不出需求 →
    // 立即终止并打回，严禁降级为泛词继续搜（在扫描这些词之前拦下）
    const strategyPlaceholders = placeholderTermsOf(strategy.keywords);
    if (strategyPlaceholders.length) {
      throw noRequirementError(`AI 识别不出需求，关键词是占位词：${strategyPlaceholders.join('、')}`);
    }

    // ---- agentic 循环：查 → 读 → 自评 → 补词 ----
    let merged = [];
    const tried = [];
    const rounds = [];
    const rawAnchor = diseaseQuery(fallbackQueryOf(values));
    const needAnchor = diseaseQuery(trimmedNeed);
    const fallbackAnchor = rawAnchor || (needAnchor.length <= 12 && !isPlaceholderTerm(needAnchor) ? needAnchor : '');
    const broadForAnchor = term => /肺腺癌|lung\s+adenocarcinoma/i.test(fallbackAnchor) && /^(?:肺癌|lung cancer|nsclc|non[-\s]?small[-\s]?cell lung cancer)$/i.test(term);
    const diseaseTerms = dedupeCap([fallbackAnchor, ...strategy.diseaseTerms].filter(term => usableDisease(term) && !broadForAnchor(term)), SURVEY_MAX_TERMS_PER_ROUND);
    if (!diseaseTerms.length) {
      const e = new Error('没有可用的疾病检索词');
      e.code = 'SURVEY_NO_QUERY';
      throw e;
    }
    let pool = strategy.keywords.map(diseaseQuery).filter(Boolean);
    if (!pool.length) pool = [...diseaseTerms];
    for (let round = 1; round <= maxRounds; round++) {
      const terms = dedupeCap(
        pool.filter((t) => !tried.includes(t)),
        SURVEY_MAX_TERMS_PER_ROUND
      );
      if (!terms.length) break;
      let found = 0;
      for (const term of terms) {
        if (master.signal.aborted) throw surveyTimeout(timeoutMs);
        const rows = filterBySampleType(
          await searchTerm(term, perTermLimit, {
            signal: master.signal,
            timeoutMs: left(),
            diseaseTerms,
          }),
          effectiveType
        );
        merged = mergeRoundResults(merged, rows, round, term);
        tried.push(term);
        found += rows.length;
      }
      rounds.push({ round, terms, found });
      if (round >= maxRounds) {
        rounds[round - 1].decision = 'stop';
        rounds[round - 1].reason = `已达轮次上限 ${maxRounds}`;
        break;
      }
      let decision;
      try {
        decision = parseAgentDecision(
          await chat([
            { role: 'system', content: '你是严谨的生信调研 agent，只输出 JSON。' },
            { role: 'user', content: buildDecisionPrompt(summaryOf(strategy.intent.label, rounds, merged)) },
          ])
        );
      } catch (err) {
        decision = { action: 'stop', terms: [], reason: `自评调用失败（${err && err.message ? err.message : err}），保留现有结果` };
      }
      rounds[round - 1].decision = decision.action;
      rounds[round - 1].reason = decision.reason;
      if (decision.action !== 'search') break;
      // 终验修复二（哨兵二）：自评补词命中占位词 → 立即打回，绝不发下一轮扫描
      const decisionPlaceholders = placeholderTermsOf(decision.terms);
      if (decisionPlaceholders.length) {
        throw noRequirementError(`AI 补词是占位词（${decisionPlaceholders.join('、')}），已停止检索`);
      }
      pool = decision.terms.map(diseaseQuery).filter(Boolean);
    }

    // 精选稳定排前（工单 DS-GEO-CURATED-001），其内部与其余条目保持 AI 相关度序
    const results = applyCuratedFirst(applyContrastRanking(merged, strategy.contrastTerms)).slice(
      0,
      limit
    );
    return finish({
      ok: true,
      mode: 'ai',
      intent: strategy.intent,
      keywords: [...tried],
      diseaseTerms,
      contrastTerms: strategy.contrastTerms,
      sampleType: effectiveType || null,
      reason: strategy.reason,
      results,
      total: results.length,
      rounds,
      elapsedMs: Date.now() - started,
    });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', chainAbort);
  }
}
