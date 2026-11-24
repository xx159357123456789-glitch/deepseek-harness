/* DS-调研一期 · 文献计量学 SaaS 内核（零依赖；旧版 packages/taolu/tool-literature 逻辑移植）
   方法论纪律（自 assets/taolu/skills/bibliometrics.md 一条不少）：
   · 先出检索式确认稿，用户明确确认才执行；改任何一项重新确认；
   · N=0 只说明该检索式本次无结果，不查 B；1≤N≤300 不查 B（B/ share 记未查询）；
     N>300 才查 B=(Q) AND (M)，share=B/N 同给小数与百分比；
   · 阈值（300 篇、0.3/0.7）是内部启发式不是学术标准；share 低仍需人工核对；
   · 绝不说「没人做过/冷门/空白」；B=0 只能说计量词组未命中；未查询的 B 不写成 0；
   · 查询失败/限流/超时 ≠ 零命中；无法取得有效响应就停止并说明未完成；
   · 每次记录实际调用时间与检索参数。
   移植自 packages/taolu/tool-literature/src/{constants,analyze,pubmed}.ts（只读参考，逻辑重写）。 */

/* ---------- 产品规则常量（与旧版 constants.ts 逐字一致） ---------- */

/** 九个计量词组（旧版 BIBLIOMETRIC_TERMS 逐字移植，重复预检的证据词清单）。 */
export const BIBLIOMETRIC_TERMS = [
  'bibliometrics',
  'bibliometric',
  'bibliometry',
  'scientometrics',
  'scientometric',
  'citation analysis',
  'citation study',
  'knowledge mapping',
  'science mapping',
];

/** 总量阈值：N 超过它才追加计量词组检索。 */
export const VOLUME_THRESHOLD = 300;
/** share 三档阈值：≥0.7 覆盖清晰；≥0.3 存在覆盖风险；否则未发现覆盖。 */
export const SHARE_CLEAR_MIN = 0.7;
export const SHARE_RISK_MIN = 0.3;

/** PubMed E-utilities 基址（旧版 PUBMED_EUTILS_BASE_URL）。 */
export const EUTILS_BASE = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
/** NCBI 调用规范的工具标识与联系邮箱（占位常量，部署时由管家替换真实邮箱）。 */
export const NCBI_TOOL = 'taolu-bibliometrics';
export const NCBI_EMAIL = 'contact@example.org';

/** 纪律文案（旧版 limitation 文案逐字移植）：每次结果都随附。 */
export const STANDING_LIMITATION =
  '文献量或数量接近不构成重复的充分证据：PubMed 命中数与文献计量命中比例只作查重风险提示，必须人工阅读论文才能确认选题是否重复。';
export const NOT_PERFORMED_LIMITATION =
  '本次未执行文献计量覆盖检索：duplicateCheck.totalResults 显示 0 表示该检索未执行，不是文献计量学命中数。';
export const NO_RESULT_LIMITATION =
  '文献计量覆盖检索已发出但未取得结果：duplicateCheck.totalResults 显示 0 表示本次未读到命中数，不是文献计量学命中数。';

/* ---------- 纯函数：主题归一与检索式装配（旧版 analyze.ts 同语义重写） ---------- */

export function normalizeTopic(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/gu, ' ');
}

export function containsCjk(value) {
  return /[㐀-鿿]/u.test(String(value || ''));
}

/** PubMed 短语：剥内部引号后加引号并限定 Title/Abstract（旧版 quotePubmedTerm）。 */
export function quotePubmedTerm(term) {
  return `"${String(term || '').replace(/"/gu, '')}"[Title/Abstract]`;
}

/** 同槽同义词 OR 成一组（旧版 groupExpression）。 */
export function groupExpression(terms) {
  return `(${(terms || []).map((t) => quotePubmedTerm(t)).join(' OR ')})`;
}

/** 词槽组按关系左结合装配完整检索式（旧版 assembleQuery：括号位置由此函数固定）。 */
export function assembleQuery(groups, relations) {
  let expression = groupExpression(groups[0]);
  (relations || []).forEach((operator, index) => {
    expression = `(${expression} ${operator} ${groupExpression(groups[index + 1])})`;
  });
  return expression;
}

/** 计量词组检索式：B = (Q) AND ("t1" OR … "t9")（旧版 duplicateQuery）。 */
export function duplicateQuery(literatureQuery) {
  return `(${literatureQuery}) AND (${BIBLIOMETRIC_TERMS.map((t) => `"${t}"`).join(' OR ')})`;
}

/* ---------- 三档结论（阈值是内部启发式，文案必须注明） ---------- */

/** share 计算：B/N 的小数与百分比；B 未查询或 N≤0 → null。 */
export function shareOf(totalCount, duplicateCount) {
  if (duplicateCount == null || totalCount == null || totalCount <= 0) return null;
  const decimal = duplicateCount / totalCount;
  return { decimal, percent: `${(decimal * 100).toFixed(1)}%` };
}

/** 体量分支：no_results（N=0，不查 B）/ below_threshold（1≤N≤300，不查 B）/ measure（N>300）。 */
export function volumeLevel(totalCount) {
  if (totalCount === 0) return 'no_results';
  if (totalCount <= VOLUME_THRESHOLD) return 'below_threshold';
  return 'measure';
}

/** 三档结论（旧版 duplicateEvidenceLevel 同阈值）；文案注明内部启发式。 */
export function evidenceLevel(share) {
  if (share == null) return 'indeterminate';
  if (share.decimal >= SHARE_CLEAR_MIN) return 'clear_coverage';
  return share.decimal >= SHARE_RISK_MIN ? 'possible_coverage' : 'no_coverage_found';
}

export function tierText(level) {
  switch (level) {
    case 'clear_coverage':
      return '该主题下较高比例文献为文献计量研究：关注已有工作，不判定重复（阈值 0.7 为内部启发式，非学术标准）';
    case 'possible_coverage':
      return '存在一定比例文献计量研究：选题需人工核对（阈值 0.3 为内部启发式，非学术标准）';
    case 'no_coverage_found':
      return '计量词组命中比例低：仍需人工核对，不能据此断言「没人做过」（内部启发式）';
    case 'indeterminate':
      return '计量词组检索未取得有效结果：share 无法计算，本次不结论';
    case 'below_threshold':
      return `总量不超过 ${VOLUME_THRESHOLD} 篇：按规则未执行计量覆盖检索，体量本身即本次结论`;
    case 'no_results':
      return '该检索式本次无结果：只说明该检索式无命中，不查计量词组';
    default:
      return '';
  }
}

/* ---------- eutils 请求（旧版 pubmed.ts 同策略精简：tool/email 标识 + 限速由外层限流器保证） ---------- */

/** esearch 请求 URL（db/term/retmode=json/retmax/sort=relevance + tool/email 标识）。 */
export function searchRequestUrl({ query, retmax = 0, base = EUTILS_BASE, apiKey = '' }) {
  const url = new URL('esearch.fcgi', base.endsWith('/') ? base : `${base}/`);
  url.searchParams.set('db', 'pubmed');
  url.searchParams.set('term', query);
  url.searchParams.set('retmode', 'json');
  url.searchParams.set('retmax', String(retmax));
  url.searchParams.set('sort', 'relevance');
  url.searchParams.set('tool', NCBI_TOOL);
  url.searchParams.set('email', NCBI_EMAIL);
  if (apiKey) url.searchParams.set('api_key', apiKey);
  return url.href;
}

/** esummary 请求 URL（候选文献摘要）。 */
export function summaryRequestUrl({ pmids, base = EUTILS_BASE, apiKey = '' }) {
  const url = new URL('esummary.fcgi', base.endsWith('/') ? base : `${base}/`);
  url.searchParams.set('db', 'pubmed');
  url.searchParams.set('id', (pmids || []).join(','));
  url.searchParams.set('retmode', 'json');
  url.searchParams.set('tool', NCBI_TOOL);
  url.searchParams.set('email', NCBI_EMAIL);
  if (apiKey) url.searchParams.set('api_key', apiKey);
  return url.href;
}

/** esearch 响应体 → { totalCount, pmids }（旧版 readSearchFields 同口径）。 */
export function readSearchFields(body) {
  let document_;
  try {
    document_ = JSON.parse(body);
  } catch (err) {
    throw new Error(`PubMed 响应不是 JSON（${err.message}）`);
  }
  const result = document_ && document_.esearchresult;
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new Error('PubMed 检索响应缺少 esearchresult 对象（可能返回了错误页）');
  }
  const raw = result.count;
  let totalCount;
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) totalCount = raw;
  else if (typeof raw === 'string' && /^\d+$/u.test(raw)) totalCount = Number(raw);
  if (totalCount === undefined) throw new Error('PubMed 检索响应的 count 缺失或格式异常');
  const pmids = Array.isArray(result.idlist)
    ? result.idlist.filter((id) => typeof id === 'string' && id !== '')
    : [];
  return { totalCount, pmids };
}

/** esummary 响应体 → 候选文献 [{pmid,title,journal,year}]（旧版 readSummaryFields 同口径精简）。 */
export function readSummaryFields(body, pmids) {
  let document_;
  try {
    document_ = JSON.parse(body);
  } catch (err) {
    throw new Error(`PubMed 响应不是 JSON（${err.message}）`);
  }
  const result = document_ && document_.result;
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new Error('PubMed 摘要响应缺少 result 对象');
  }
  return (pmids || []).map((pmid) => {
    const s = result[pmid];
    const f = s && typeof s === 'object' && !Array.isArray(s) ? s : {};
    const title = typeof f.title === 'string' && f.title.trim() ? f.title.trim() : `PubMed article ${pmid}`;
    const journal = typeof f.source === 'string' && f.source.trim() ? f.source.trim() : null;
    const ym = /^\d{4}/u.exec(typeof f.pubdate === 'string' ? f.pubdate : '');
    return { pmid, title, journal, year: ym ? ym[0] : null };
  });
}

/* 限速器（NCBI 无 key ≤3 次/秒 → 请求间隔 ≥400ms；队列串行，跨端点共享一个实例）。 */
export function createRateLimiter(minIntervalMs = 400) {
  let nextFree = 0;
  let tail = Promise.resolve();
  return {
    /** 等到本请求的合规时隙；返回 Promise，resolve 即可发请求。 */
    ready() {
      const job = tail.then(async () => {
        const now = Date.now();
        const wait = Math.max(0, nextFree - now);
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        nextFree = Date.now() + minIntervalMs;
      });
      tail = job.catch(() => {});
      return job;
    },
  };
}

/* 单次 eutils 请求（带超时；429/5xx/非 2xx/超时各自分类，端点负责拼接「不是零命中」语义）。
   超时用 Promise.race 兜底：注入的 fetch 替身可能不理会 abort 信号（测试实测教训）。 */
export async function eutilsFetch({ url, timeoutMs = 15000, fetchImpl = globalThis.fetch }) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const e = new Error(`PubMed 请求超时（${timeoutMs}ms）`);
      e.name = 'AbortError';
      e.code = 'TIMEOUT';
      reject(e);
    }, timeoutMs);
  });
  timeoutPromise.catch(() => {}); // 竞速落定后再触发不得成为 unhandledRejection
  try {
    const res = await Promise.race([fetchImpl(url, { signal: null }), timeoutPromise]);
    const status = res.status;
    const body = await Promise.race([res.text(), timeoutPromise]);
    if (status === 429) {
      const e = new Error('PubMed 限流（HTTP 429）');
      e.code = 'RATE_LIMITED';
      throw e;
    }
    if (status >= 500) {
      const e = new Error(`PubMed 服务端错误（HTTP ${status}）`);
      e.code = 'SERVER_ERROR';
      throw e;
    }
    if (status < 200 || status >= 300) {
      const e = new Error(`PubMed 响应异常（HTTP ${status}）`);
      e.code = 'INVALID_RESPONSE';
      throw e;
    }
    return { status, body };
  } catch (err) {
    // 分类错误（RATE_LIMITED/SERVER_ERROR/INVALID_RESPONSE/TIMEOUT）原样上抛；仅传输层错误包一层
    if (err && err.code) throw err;
    const e = new Error(`PubMed 请求失败（${err && err.message ? err.message : '未知'}）`);
    e.code = 'UNAVAILABLE';
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- LLM 检索式起草（旧版 decompose_topic 的 LLM 职责） ---------- */

/** 起草提示词：中文主题 → 中英文词槽 + 布尔关系（JSON；词槽间 AND，同槽同义词 OR）。 */
export function litDraftPrompt(topic) {
  const t = normalizeTopic(topic);
  return [
    {
      role: 'system',
      content:
        '你是医学文献检索专家。把用户的中文研究主题拆解为 PubMed 检索词槽：每个词槽含中文词与若干英文同义词（含规范译名与常见变体），词槽之间用 AND 连接。只输出 JSON，不要解释。' +
        'JSON 形如 {"slots":[{"cn":"中文词","en":["English term 1","English term 2"]}],"relations":["AND"]}；' +
        'relations 数量必须比 slots 少 1；slots 数量 1 到 4；en 里只放英文，不放中文。',
    },
    { role: 'user', content: `研究主题：${t}` },
  ];
}

/** 起草回复解析：JSON 容错 → 结构校验（槽 1-4、每槽 cn 非空 + en 纯英文非空、relations=slots-1 且只含 AND/OR）。 */
export function parseLitDraft(reply) {
  let s = String(reply || '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  let data;
  try {
    data = JSON.parse(s);
  } catch (err) {
    return { ok: false, reason: `模型输出不是合法 JSON（${err.message}）` };
  }
  const slots = Array.isArray(data && data.slots) ? data.slots : null;
  if (!slots || slots.length < 1 || slots.length > 4) {
    return { ok: false, reason: '词槽数量必须是 1 到 4' };
  }
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    const cn = slot && typeof slot.cn === 'string' ? slot.cn.trim() : '';
    const en = Array.isArray(slot && slot.en) ? slot.en : [];
    if (!cn) return { ok: false, reason: `词槽 ${i + 1} 缺少中文词` };
    const cleanEn = en
      .map((x) => (typeof x === 'string' ? x.trim() : ''))
      .filter((x) => x && !containsCjk(x));
    if (!cleanEn.length) return { ok: false, reason: `词槽 ${i + 1}（${cn}）没有可用的英文检索词` };
    slots[i] = { cn, en: [...new Set(cleanEn)] };
  }
  const relations = Array.isArray(data && data.relations) ? data.relations : [];
  const bad = relations.some((r) => r !== 'AND' && r !== 'OR');
  if (bad || relations.length !== slots.length - 1) {
    return { ok: false, reason: `布尔关系必须是 AND/OR 且数量比词槽少 1（got ${relations.length}，需 ${slots.length - 1}）` };
  }
  return { ok: true, draft: { slots, relations } };
}

/* ---------- 邻近主题（旧版 curated 表逐字移植 + 标题种子提取） ---------- */

/** 中文主题的精选英文对照表（旧版 CURATED_TOPIC_TRANSLATIONS 逐字移植）。 */
export const CURATED_TOPIC_TRANSLATIONS = {
  中医: { translatedKeyword: 'Traditional Chinese Medicine', synonyms: ['Chinese medicine', 'TCM'], meshTerms: ['Medicine, Chinese Traditional'] },
  中医药: { translatedKeyword: 'Traditional Chinese Medicine', synonyms: ['Chinese medicine', 'TCM'], meshTerms: ['Medicine, Chinese Traditional'] },
  针灸: { translatedKeyword: 'Acupuncture', synonyms: ['acupuncture therapy'], meshTerms: ['Acupuncture Therapy'] },
  电针: { translatedKeyword: 'Electroacupuncture', synonyms: ['electro-acupuncture', 'electro acupuncture'], meshTerms: ['Electroacupuncture'] },
  非药物治疗: { translatedKeyword: 'Non-pharmacological therapy', synonyms: ['nonpharmacological treatment', 'non-drug therapy'], meshTerms: ['Nonpharmacological interventions'] },
  乳腺癌: { translatedKeyword: 'Breast cancer', synonyms: ['breast carcinoma', 'breast neoplasm'], meshTerms: ['Breast Neoplasms'] },
  肺癌: { translatedKeyword: 'Lung cancer', synonyms: ['pulmonary carcinoma', 'lung neoplasm'], meshTerms: ['Lung Neoplasms'] },
  结直肠癌: { translatedKeyword: 'Colorectal cancer', synonyms: ['colon cancer', 'rectal cancer'], meshTerms: ['Colorectal Neoplasms'] },
  糖尿病: { translatedKeyword: 'Diabetes Mellitus', synonyms: ['diabetes'], meshTerms: ['Diabetes Mellitus'] },
  高血压: { translatedKeyword: 'Hypertension', synonyms: ['high blood pressure'], meshTerms: ['Hypertension'] },
  脑卒中: { translatedKeyword: 'Stroke', synonyms: ['cerebrovascular accident', 'cerebral infarction'], meshTerms: ['Stroke'] },
  抑郁症: { translatedKeyword: 'Depression', synonyms: ['depressive disorder'], meshTerms: ['Depression'] },
  阿尔茨海默病: { translatedKeyword: "Alzheimer's disease", synonyms: ['Alzheimer disease', 'senile dementia'], meshTerms: ['Alzheimer Disease'] },
};

const CANDIDATE_TOPIC_STOPWORDS = new Set([
  ...BIBLIOMETRIC_TERMS.map((t) => t.toLowerCase()),
  'humans',
  'human',
  'female',
  'male',
  'adult',
  'aged',
  'middle aged',
  'review',
  'analysis',
  'study',
  'research',
  'citespace',
  'vosviewer',
  'visualization',
  'visualisation',
]);

/** 邻近主题种子：主题解析（拉丁主题=自身；中文主题查精选表；查不到=无种子，如实上报）。 */
export function resolvePrimaryTerm(topic, named) {
  const proposed = String(named || '').trim();
  if (proposed) return proposed;
  const t = normalizeTopic(topic);
  if (!containsCjk(t)) return t || undefined;
  const curated = CURATED_TOPIC_TRANSLATIONS[t.toLowerCase()];
  return curated ? curated.translatedKeyword : undefined;
}

/** 从一篇候选文献标题提取邻近主题种子（旧版 titleCandidateTerm 同规则精简）。 */
export function titleCandidateTerm(title) {
  let s = String(title || '');
  s = s.replace(/\[[^\]]*\]/gu, ' ');
  for (const term of BIBLIOMETRIC_TERMS) s = s.replace(new RegExp(term, 'giu'), ' ');
  const words = s
    .split(/[^\p{L}\p{N}+-]+/u)
    .filter((w) => w.length >= 3 && !CANDIDATE_TOPIC_STOPWORDS.has(w.toLowerCase()) && !containsCjk(w));
  return words.length ? words[0] : undefined;
}

/** 邻近主题候选（去重，最多 maxSeeds 个）。 */
export function buildCandidateSeeds(titles, maxSeeds = 5) {
  const seen = new Set();
  const out = [];
  for (const title of titles || []) {
    const seed = titleCandidateTerm(title);
    if (!seed) continue;
    const key = seed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(seed);
    if (out.length >= maxSeeds) break;
  }
  return out;
}

/* ---------- 文件名默认值段提取（并入指令 2026-11-23：STEP3 文件名默认值） ----------
   台账无「客户名」独立列：客户名取自文件名原文的「日期-客户名-」前缀段
   （生煎包/Shine/何祥宇/Janice/Lcccccc 实测形态）；客户段含「+」（方案结构段，如
   「5+肿瘤」）或纯数字不算客户。无前缀（如 MIMIC 标准行）→ 客户段为空跳过。 */
export function customerFromFileName(name) {
  const m = String(name || '')
    .trim()
    .match(/^\d{6,8}-([^-+\s]{1,12}|[A-Za-z][A-Za-z0-9_]* ?)-/);
  return m ? m[1].trim() : '';
}
