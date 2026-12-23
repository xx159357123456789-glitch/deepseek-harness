// 售前方案台 · GEO 数据集索引检索 —— 零依赖流式扫描（工单 DS-GEO-AI-SURVEY-001）
// 纯云端普通检索：node:readline 逐行扫描 JSONL 索引，凑满即停，禁止全量读入内存
// （索引约 133MB / 146,258 条，不可常驻）。分层多遍扫描实现「命中层越靠前排越前；
// 同层按原文件顺序」：第 1 遍只收 diseaseKeywords 命中、第 2 遍 terms、第 3 遍 disease，
// 每遍都是独立流式扫描且凑满配额即停——通常第 1 遍即凑满，只读文件头部一小段。
// 匹配逻辑抽成纯函数（matchLayer / projectRecord / collectMatches），单测见
// tests/geo-survey.spec.mjs（fixtures 小样本，任何测试不得全量读真实索引）。
import { createReadStream, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { matchesSurveyConstraints, registeredFlag } from './survey-constraints.mjs';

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

/** 长字段截断常量（已停用 2026-11-25 业主裁定：展示文本不截断，超长全文返回）。
    保留导出仅为兼容 geo-curated.mjs 历史导入与既有单测锚（truncateText 纯函数照测）。 */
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
 * 精简投影（纯函数）：只回传前端结果行所需字段；链接过白名单。
 * 2026-11-25 业主裁定：disease/groups 不再截断——长文本原样返回，由前端完整换行展示。
 */
export function projectRecord(record) {
  const r = record || {};
  const join = (v) => (Array.isArray(v) ? v.join('、') : String(v == null ? '' : v));
  return {
    gse: String(r.gse || ''),
    disease: String(r.disease == null ? '' : r.disease),
    seqType: join(r.seqType),
    seqTech: String(r.seqTech || ''),
    species: join(r.species),
    tissue: String(r.tissue || ''),
    tumorType: String(r.tumorType || ''),
    hasClinical: registeredFlag(r.hasClinical ?? r.clinical) === true,
    hasPrognosis: registeredFlag(r.hasPrognosis ?? r.prognosis) === true,
    groups: String(r.groups == null ? '' : r.groups),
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
export function matchesSampleType(record, sampleType) {
  if (!sampleType) return true;
  const text = [record?.seqType, record?.seqTech, record?.type].join(' ');
  const single = /单细胞|sc\s*[- ]?rna|single[-\s]?cell/i.test(text);
  const spatial = /空间|spatial/i.test(text);
  if (sampleType === 'spatial') return spatial;
  if (sampleType === 'singlecell') return single && !spatial;
  if (sampleType === 'bulk') return !single && !spatial && /bulk|rna[-\s]?seq|转录组|expression profiling|\barray\b|microarray|芯片/i.test(text);
  return false;
}

export async function enrichCuratedFlags(filePath, entries, signal) {
  const pending = new Map(entries.map(entry => [String(entry.gse || '').toUpperCase(), entry]));
  if (!pending.size || !filePath || !existsSync(filePath)) return entries;
  const stream = createReadStream(filePath, { encoding: 'utf8' });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  const stop = () => stream.destroy();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    for await (const line of lines) {
      if (signal?.aborted) throw timeoutError(0);
      let record;
      try { record = JSON.parse(line); } catch { continue; }
      const entry = pending.get(String(record?.gse || '').toUpperCase());
      if (!entry) continue;
      for (const [key, alias] of [['hasClinical', 'clinical'], ['hasPrognosis', 'prognosis']]) {
        if (registeredFlag(entry[key]) === null) {
          const flag = registeredFlag(record[key] ?? record[alias]);
          if (flag !== null) entry[key] = flag;
        }
      }
      pending.delete(String(record.gse).toUpperCase());
      if (!pending.size) break;
    }
    if (signal?.aborted) throw timeoutError(0);
    return entries;
  } finally { signal?.removeEventListener('abort', stop); lines.close(); stream.destroy(); }
}

export async function collectMatches(linesFactory, query, limit, { signal, sampleType, diseaseTerms = [], hasClinical, hasPrognosis, tissue } = {}) {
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
      if (matchesSampleType(record, sampleType) && matchesSurveyConstraints(record, { hasClinical, hasPrognosis, tissue }) && (!diseaseTerms.length || diseaseTerms.some((d) => matchLayer(record, d) >= 0)) && matchLayer(record, q) === layer) {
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
export async function searchGeoLibrary(filePath, query, limit = GEO_DEFAULT_LIMIT, opts = {}) {  const { signal, timeoutMs = GEO_SEARCH_TIMEOUT_MS } = opts;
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
    return await collectMatches(openPass, query, limit, { ...opts, signal: ctrl.signal });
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

/**
 * 按 GSE 编号直查（工单 2026-11-25「数据集五项贯通」旧记录补全通道）：
 * readline 逐行流式扫描，命中即停，绝不把 133MB 索引整体读入内存。
 * 编号精确匹配（trim + 大小写不敏感比较，索引统一大写）；坏行跳过照旧。
 * 未命中返回 { found:false, scanned }（调用方如实提示，不去 NCBI 猜字段）。
 */
export async function findByGse(filePath, gse, opts = {}) {
  const { signal, timeoutMs = GEO_SEARCH_TIMEOUT_MS } = opts;
  const want = String(gse == null ? '' : gse).trim().toUpperCase();
  if (!want) {
    const e = new Error('GSE 编号为空');
    e.code = 'GSE_EMPTY';
    throw e;
  }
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
  const stream = createReadStream(p, { encoding: 'utf8' });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });
  ctrl.signal.addEventListener('abort', () => stream.destroy());
  try {
    let scanned = 0;
    for await (const line of rl) {
      if (signal && signal.aborted) throw timeoutError(timeoutMs);
      scanned += 1;
      const text = String(line).trim();
      if (text === '') continue;
      let record;
      try {
        record = JSON.parse(text);
      } catch {
        continue; // 坏行跳过（补全通道不统计坏行，语义是「找到/没找到」）
      }
      if (record && typeof record === 'object' && String(record.gse || '').trim().toUpperCase() === want) {
        return { found: true, record: projectRecord(record), scanned };
      }
    }
    return { found: false, scanned };
  } catch (err) {
    if (ctrl.signal.aborted) throw timeoutError(timeoutMs);
    const e = new Error(`GEO 索引读取失败：${err && err.message ? err.message : err}`);
    e.code = 'GEO_READ';
    throw e;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', chainAbort);
    rl.close();
    stream.destroy();
  }
}
