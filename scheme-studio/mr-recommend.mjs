import { defaultLlm } from './qa-engine/llm.mjs';

export const MR_RECOMMEND_TIMEOUT_MS = 35000;
export const MR_RECOMMEND_LIMIT = 5;
export const MR_RECOMMEND_CANDIDATE_CAP = 60;

export const MR_RANK_WEIGHTS = Object.freeze({
  startsWord: 60,
  traitContains: 40,
  idContains: 10,
  european: 8,
  logSample: 3,
  bothSexes: 5,
  lengthPenalty: 0.15,
});

export function isChineseText(text) {
  return /[一-鿿]/.test(String(text ?? ''));
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function recommendationTimeout(ms) {
  const e = new Error(`MR推荐超时（预算 ${Math.round(ms / 1000)}s）`);
  e.code = 'MR_RECOMMEND_TIMEOUT';
  return e;
}

/** Filter both AI and fallback candidates by EBI European ancestry or the owner-set UKB/FinnGen default. */
export function europeanEligible(row) {
  return row.source !== 'ebi' || /european/i.test(String(row.population ?? ''));
}

/** Rank catalogue records by the best matching query term for shortlists and offline fallback. */
export function rankMrMatches(matches, query, weights = MR_RANK_WEIGHTS) {
  const terms = (Array.isArray(query) ? query : [query]).map(t => String(t ?? '').trim().toLowerCase()).filter(Boolean);
  if (!terms.length) return [...(matches || [])];
  const scored = (matches || []).map(row => {
    const trait = String(row.trait ?? '').trim().toLowerCase();
    const id = String(row.id ?? '').trim().toLowerCase();
    const sample = (Number(row.cases) || 0) + (Number(row.controls) || 0);
    const european = row.source === 'ebi' ? /european/i.test(String(row.population ?? '')) : true;
    let best = -Infinity;
    for (const q of terms) {
      const startsWord = new RegExp('(?:^|[;:,（(\\s-])' + escapeRegExp(q)).test(trait);
      const value = (startsWord ? weights.startsWord : 0)
        + (trait.includes(q) ? weights.traitContains : 0)
        + (id.includes(q) ? weights.idContains : 0)
        + (european ? weights.european : 0)
        + Math.log10(1 + sample) * weights.logSample
        + ((row.sex === 'both_sexes' || !row.sex) ? weights.bothSexes : 0)
        - Math.min(trait.length, 120) * weights.lengthPenalty;
      if (value > best) best = value;
    }
    return { row, value: best };
  }).sort((a, b) => b.value - a.value || String(a.row.trait).localeCompare(String(b.row.trait)));
  return scored.map(x => x.row);
}

/** 三目录真实直查合并（按key去重，上限保护，不翻页不扫全量）。 */
export function collectCandidates(catalog, terms, cap = MR_RECOMMEND_CANDIDATE_CAP) {
  const map = new Map();
  for (const term of terms) {
    for (const source of ['ebi', 'ukb', 'finngen']) {
      const { results } = catalog.search({ source, query: term, page: 1, pageSize: 100 });
      for (const row of results) if (!map.has(row.key)) map.set(row.key, row);
    }
  }
  return [...map.values()].slice(0, cap);
}

export function buildTranslatePrompt(text) {
  return [
    '你是严谨的生信检索助手，只输出 JSON。',
    `把疾病名转成GWAS目录英文检索词（同义词可多给）。输入（中英文均可）：${String(text).slice(0, 200)}`,
    '只输出：{"terms":["English term1","English term2"]}，最多3个；输入已是英文时给原词及常见同义词/变体拼写。',
  ].join('\n');
}

export function buildRerankPrompt(disease, terms, candidates) {
  const list = candidates.map((r, i) => `${i + 1}. key=${r.key} | ${r.id} | ${r.trait || '未提供'} | ${r.source} | 人群=${r.population || '未提供'} | 性别=${r.sex || ''} | 病例=${r.cases ?? ''} 对照=${r.controls ?? ''}`);
  return [
    '你是严谨的MR数据集推荐助手，只输出 JSON。',
    `用户疾病：${String(disease).slice(0, 200)}（英文检索词：${terms.join('、')}）`,
    '以下是本地真实GWAS目录候选（已限定欧洲人群或业主默认欧洲）：',
    ...list,
    `从中选出与疾病最匹配的最多${MR_RECOMMEND_LIMIT}条，按匹配度排序，逐条给不超过40字的推荐理由。`,
    '只输出：{"picks":[{"key":"候选列表中原样的key","reason":"理由"}]}。只能使用候选列表中出现过的key，禁止编造编号。',
  ].join('\n');
}

/** 宽松JSON提取：容忍```围栏与前后散文；失败返回null（与geo-survey同款容错）。 */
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

/** 解析翻译词：数组/字符串兜底切分、去重上限3、过滤非字符串；无有效词返回null。 */
export function parseTranslatedTerms(text) {
  const obj = extractJsonObject(text);
  if (!obj) return null;
  const raw = obj.terms !== undefined ? obj.terms : obj.检索词;
  const list = (Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,，、;；|\n]+/) : [])
    .map(x => String(x == null ? '' : x).trim()).filter(Boolean);
  const out = [];
  for (const term of list) if (!out.includes(term)) out.push(term);
  return out.length ? out.slice(0, 3) : null;
}

/** 解析重排picks：去重保序、上限5、理由截断；无有效key返回null。 */
export function parseRecommendPicks(text) {
  const obj = extractJsonObject(text);
  if (!obj) return null;
  const raw = Array.isArray(obj.picks) ? obj.picks : [];
  const out = [];
  for (const item of raw) {
    const key = item && typeof item.key === 'string' ? item.key.trim() : '';
    if (!key || out.some(p => p.key === key)) continue;
    out.push({ key, reason: String(item.reason == null ? '' : item.reason).slice(0, 120) });
    if (out.length >= MR_RECOMMEND_LIMIT) break;
  }
  return out.length ? out : null;
}

/** Return validated shortlists with at most two injected-model requests; failures return labelled local fallback. */
export async function runMrRecommendation(opts = {}) {
  const {
    diseaseText,
    catalog,
    llmFactory,
    signal,
    timeoutMs = MR_RECOMMEND_TIMEOUT_MS,
    limit = MR_RECOMMEND_LIMIT,
    log = () => {},
  } = opts;
  const text = String(diseaseText ?? '').trim();
  if (!text || text.length > 200) {
    const e = new Error('请先填写疾病名称或编号（≤200字符）');
    e.code = 'MR_RECOMMEND_NO_QUERY';
    throw e;
  }
  const chinese = isChineseText(text);
  const started = Date.now();
  const master = new AbortController();
  const timer = setTimeout(() => master.abort(), timeoutMs);
  const left = () => Math.max(1, timeoutMs - (Date.now() - started));
  const chat = async messages => {
    if (master.signal.aborted) throw recommendationTimeout(timeoutMs);
    const llm = llmFactory ? llmFactory() : defaultLlm();
    let to;
    const guard = new Promise((_, reject) => { to = setTimeout(() => reject(recommendationTimeout(timeoutMs)), left()); });
    try {
      return await Promise.race([llm.chat(messages, { json: true }), guard]);
    } finally { clearTimeout(to); }
  };
  const fallback = (reason, rows) => {
    const pool = (rows ?? directRows).filter(europeanEligible);
    const payload = {
      mode: 'fallback',
      fallbackReason: reason,
      dropped: 0,
      englishTerms: [text],
      ...(chinese ? { chineseNote: '需模型转译，当前英文检索' } : {}),
      ...(!pool.length ? { emptyReason: '本地目录中没有符合欧洲默认的匹配条目；已如实返回空，不做猜测。' } : {}),
      results: rankMrMatches(pool, text).slice(0, limit).map(record => ({ record })),
    };
    log({ event: 'mr-recommend', mode: 'fallback', reason, total: payload.results.length, elapsedMs: Date.now() - started });
    return payload;
  };
  try {
    if (signal?.aborted) throw recommendationTimeout(timeoutMs);
    const directRows = collectCandidates(catalog, [text], 400);
    let searchTerms = [text];
    try {
      const terms = parseTranslatedTerms(await chat([
        { role: 'system', content: '你是严谨的生信检索助手，只输出 JSON。' },
        { role: 'user', content: buildTranslatePrompt(text) },
      ]));
      if (terms?.length) searchTerms = terms;
    } catch (err) {
      return fallback(`模型检索词翻译失败（${err?.message || err}）`, directRows);
    }
    if (signal?.aborted) throw recommendationTimeout(timeoutMs);
    const eligible = collectCandidates(catalog, searchTerms, 400).filter(europeanEligible);
    if (!eligible.length) {
      const payload = {
        mode: 'ai',
        dropped: 0,
        englishTerms: searchTerms,
        results: [],
        emptyReason: '本地目录中没有符合欧洲默认的匹配条目；已如实返回空，不做猜测。',
      };
      log({ event: 'mr-recommend', mode: 'ai', empty: true, terms: searchTerms, elapsedMs: Date.now() - started });
      return payload;
    }
    let picks;
    try {
      picks = parseRecommendPicks(await chat([
        { role: 'system', content: '你是严谨的MR数据集推荐助手，只输出 JSON。' },
        { role: 'user', content: buildRerankPrompt(text, searchTerms, rankMrMatches(eligible, searchTerms)) },
      ]));
    } catch (err) {
      return fallback(`模型重排失败（${err?.message || err}）`, eligible);
    }
    if (!picks) return fallback('模型重排输出解析失败，已用本地规则排序', eligible);
    const byKey = new Map(eligible.map(row => [row.key, row]));
    const results = [];
    let dropped = 0;
    for (const pick of picks) {
      const record = byKey.get(pick.key) ?? catalog.lookup(pick.key);
      if (!record || !europeanEligible(record)) { dropped += 1; continue; }
      results.push({ record, reason: pick.reason });
    }
    if (!results.length) return fallback(`模型返回的编号均不在目录内（丢弃${dropped}条），已用本地规则排序`, eligible);
    const payload = {
      mode: 'ai',
      results: results.slice(0, limit),
      dropped,
      englishTerms: searchTerms,
      ...(dropped ? { droppedNote: `已丢弃${dropped}条目录外编号（防幻觉闸）` } : {}),
    };
    log({ event: 'mr-recommend', mode: 'ai', total: payload.results.length, dropped, terms: searchTerms, elapsedMs: Date.now() - started });
    return payload;
  } finally {
    clearTimeout(timer);
  }
}
