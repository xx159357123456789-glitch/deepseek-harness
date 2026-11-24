// 售前方案台 · GEO 数据集索引检索 —— 零依赖流式扫描（工单 DS-GEO-AI-SURVEY-001）
// 纯云端普通检索：node:readline 逐行扫描 JSONL 索引，凑满即停，禁止全量读入内存
// （索引约 133MB / 146,258 条，不可常驻）。分层多遍扫描实现「命中层越靠前排越前；
// 同层按原文件顺序」：第 1 遍只收 diseaseKeywords 命中、第 2 遍 terms、第 3 遍 disease，
// 每遍都是独立流式扫描且凑满配额即停——通常第 1 遍即凑满，只读文件头部一小段。
// 匹配逻辑抽成纯函数（matchLayer / projectRecord / collectMatches），单测见
// tests/geo-survey.spec.mjs（fixtures 小样本，任何测试不得全量读真实索引）。
import { createReadStream, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';

/** 本地默认索引路径；云端部署由管家通过 GEO_LIBRARY_PATH 环境变量配置。 */
export const GEO_LOCAL_DEFAULT_PATH = 'D:\\claude\\taolu\\assets\\GEO\\geo-datasets.jsonl';

/** 索引路径解析：环境变量优先（trim 后非空才采用），缺省回落本地默认。 */
export function resolveGeoLibraryPath(env = process.env) {
  const p = String((env && env.GEO_LIBRARY_PATH) || '').trim();
  return p || GEO_LOCAL_DEFAULT_PATH;
}

export const GEO_DEFAULT_LIMIT = 20;
export const GEO_MAX_LIMIT = 50;

/** 检索默认超时：3 遍最坏全扫描 133MB 也应远小于此值；超时给明确错误不装死。 */
export const GEO_SEARCH_TIMEOUT_MS = 60000;

/** 长字段截断（服务端就截，响应不含全文长字段）。 */
export const DISEASE_TRUNCATE = 120;
export const GROUPS_TRUNCATE = 160;

export function truncateText(value, max) {
  const s = String(value == null ? '' : value);
  return s.length > max ? s.slice(0, max) + '…' : s;
}

/**
 * 分层匹配（纯函数）：query 大小写不敏感子串匹配。
 * 返回 0=diseaseKeywords 命中（最优先）、1=terms、2=disease 正文、-1=不命中。
 * 同一条记录只归入最靠前的命中层（跨遍去重由此保证）。
 */
export function matchLayer(record, query) {
  const q = String(query == null ? '' : query).toLowerCase();
  if (!q) return -1;
  const listHas = (list) =>
    (Array.isArray(list) ? list : []).some((e) => String(e == null ? '' : e).toLowerCase().includes(q));
  if (listHas(record && record.diseaseKeywords)) return 0;
  if (listHas(record && record.terms)) return 1;
  if (String((record && record.disease) || '').toLowerCase().includes(q)) return 2;
  return -1;
}

/** 链接白名单：仅 http(s) 外链放行（索引内容按数据对待，不做注入面）。 */
export function safeHttpLink(value) {
  const s = String(value == null ? '' : value).trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

/**
 * 精简投影（纯函数）：只回传前端结果行所需字段；disease/groups 截断；链接过白名单。
 */
export function projectRecord(record) {
  const r = record || {};
  const join = (v) => (Array.isArray(v) ? v.join('、') : String(v == null ? '' : v));
  return {
    gse: String(r.gse || ''),
    disease: truncateText(r.disease, DISEASE_TRUNCATE),
    seqType: join(r.seqType),
    seqTech: String(r.seqTech || ''),
    species: join(r.species),
    tissue: String(r.tissue || ''),
    tumorType: String(r.tumorType || ''),
    hasClinical: r.hasClinical === true,
    hasPrognosis: r.hasPrognosis === true,
    groups: truncateText(r.groups, GROUPS_TRUNCATE),
    geoLink: safeHttpLink(r.geoLink),
    geo2rLink: safeHttpLink(r.geo2rLink),
    pubmedLink: safeHttpLink(r.pubmedLink),
  };
}

function timeoutError(timeoutMs) {
  const e = new Error(`GEO 检索超时（${Math.round(timeoutMs / 1000)}s），已中止`);
  e.code = 'GEO_TIMEOUT';
  return e;
}

/**
 * 分层多遍收集（纯函数）：linesFactory 每次调用返回一个「行字符串」迭代器
 * （真实实现为 readline 接口；测试喂小样本数组迭代器），每遍重新迭代保证同层
 * 按原文件顺序；某层凑满总配额即停，后续遍不再发生。畸形行跳过并计数（skipped），
 * 不因单条坏行否决整次检索。
 * @returns {Promise<{results: object[], scanned: number, skipped: number}>}
 */
export async function collectMatches(linesFactory, query, limit, { signal } = {}) {
  const q = String(query == null ? '' : query).trim();
  const lim = Math.max(1, Math.floor(Number(limit) || GEO_DEFAULT_LIMIT));
  const empty = { results: [], scanned: 0, skipped: 0 };
  if (!q) return empty;
  const throwIfAborted = () => {
    if (signal && signal.aborted) throw timeoutError(0);
  };
  throwIfAborted();
  const buckets = [[], [], []];
  let scanned = 0;
  const badLines = new Set(); // 多遍重扫同一坏行只计一次（skipped 报「坏行数」非「坏行访问次数」）
  const markBad = (text) => badLines.add(text);
  for (let layer = 0; layer < 3; layer++) {
    let have = buckets[0].length + buckets[1].length + buckets[2].length;
    if (have >= lim) break;
    for await (const line of linesFactory()) {
      throwIfAborted();
      scanned += 1;
      const text = String(line).trim();
      if (text === '') continue;
      let record;
      try {
        record = JSON.parse(text);
      } catch {
        markBad(text);
        continue;
      }
      if (!record || typeof record !== 'object' || Array.isArray(record)) {
        markBad(text);
        continue;
      }
      if (matchLayer(record, q) === layer) {
        buckets[layer].push(projectRecord(record));
        have += 1;
        if (have >= lim) break;
      }
    }
  }
  return { results: buckets.flat().slice(0, lim), scanned, skipped: badLines.size };
}

/**
 * 真实文件检索：逐遍新建流（保证每遍从头扫），超时/外部中止经 AbortController 传播，
 * 中止即销毁流不拖泥带水；文件缺失给 GEO_MISSING、读失败给 GEO_READ，均带明确中文错误。
 */
export async function searchGeoLibrary(filePath, query, limit = GEO_DEFAULT_LIMIT, opts = {}) {
  const { signal, timeoutMs = GEO_SEARCH_TIMEOUT_MS } = opts;
  const p = String(filePath || '');
  if (!p || !existsSync(p)) {
    const e = new Error(`GEO 索引文件不存在：${p || '(未配置 GEO_LIBRARY_PATH)'}`);
    e.code = 'GEO_MISSING';
    throw e;
  }
  if (signal && signal.aborted) throw timeoutError(timeoutMs);
  const ctrl = new AbortController();
  const chainAbort = () => ctrl.abort();
  if (signal) signal.addEventListener('abort', chainAbort, { once: true });
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const opened = [];
  ctrl.signal.addEventListener('abort', () => {
    for (const o of opened) o.stream.destroy();
  });
  // 每遍独立开流：第 2/3 遍必须从头扫描，才能拿到「同层按原文件顺序」的全貌
  const openPass = () => {
    const stream = createReadStream(p, { encoding: 'utf8' });
    const rl = createInterface({ input: stream, crlfDelay: Infinity });
    opened.push({ stream, rl });
    return rl;
  };
  try {
    return await collectMatches(openPass, query, limit, { signal: ctrl.signal });
  } catch (err) {
    if (ctrl.signal.aborted) throw timeoutError(timeoutMs);
    const e = new Error(`GEO 索引读取失败：${err && err.message ? err.message : err}`);
    e.code = 'GEO_READ';
    throw e;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', chainAbort);
    for (const o of opened) {
      o.rl.close();
      o.stream.destroy();
    }
  }
}
