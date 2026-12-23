// 售前方案台 · GEO 精选数据集库（工单 DS-GEO-CURATED-001）
// 业务实战验证过的优质数据集前置为离线精选库（正库 assets/GEO/curated-library.jsonl，
// 约 3.5k 行小文件，启动一次性加载常驻内存），AI 调研每轮检索先查它（秒回、质量保障），
// 不足再扫 133MB 全量索引。加载即逐行校验（verified 严格 true + gse + 非空疾病数组），
// 坏行跳过并计数；文件缺失/读失败一律降级为「无精选模式」并在日志注明，绝不崩启动。
// 匹配/投影/合并全部抽成纯函数，单测见 tests/geo-survey.spec.mjs（fixtures 小样本，
// 任何测试不得碰真实精选库/全量索引文件）。
import { readFileSync, existsSync } from 'node:fs';
import { safeHttpLink } from './geo-search.mjs';
import { registeredFlag } from './survey-constraints.mjs';

/** 本地默认精选库路径；云端部署由管家通过 CURATED_LIBRARY_PATH 环境变量配置。 */
export const CURATED_LOCAL_DEFAULT_PATH = 'D:\\sqtl\\assets\\GEO\\curated-library.jsonl';

/** 精选库路径解析：环境变量优先（trim 后非空才采用），缺省回落本地默认。 */
export function resolveCuratedLibraryPath(env = process.env) {
  const p = String((env && env.CURATED_LIBRARY_PATH) || '').trim();
  return p || CURATED_LOCAL_DEFAULT_PATH;
}

/* 数据线交付契约（正库每行）：
   {"gse","diseases":[],"species","tissue","groups","seqType","seqTech",
    "links":{geo,geo2r,pubmed},"curated":true,"verified":true,"fieldSource","warnings":[]} */

/**
 * 入库行门禁 + 规整（纯函数）：verified 必须严格 true；gse 与非空 diseases 硬性必填
 * （疾病标签非空是验收硬口径；隔离区行 verified:false 到这里自然被跳过）。
 * 五件套（物种/组织/分组/测序类型/平台）容错规整——数组拼接、trim、缺失置空串，
 * 「待补」行照收不误杀。不合格返回 null（调用方跳过并计数）。
 */
export function normalizeCuratedRecord(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (raw.verified !== true) return null;
  const gse = String(raw.gse == null ? '' : raw.gse).trim();
  if (!gse) return null;
  const diseases = (Array.isArray(raw.diseases) ? raw.diseases : [])
    .map((d) => String(d == null ? '' : d).trim())
    .filter(Boolean);
  if (!diseases.length) return null;
  const one = (v) =>
    Array.isArray(v)
      ? v.map((x) => String(x == null ? '' : x).trim()).filter(Boolean).join('、')
      : String(v == null ? '' : v).trim();
  const links =
    raw.links && typeof raw.links === 'object' && !Array.isArray(raw.links) ? raw.links : {};
  return {
    gse,
    diseases,
    species: one(raw.species),
    tissue: one(raw.tissue),
    groups: one(raw.groups),
    seqType: one(raw.seqType),
    seqTech: one(raw.seqTech),
    ...(registeredFlag(raw.hasClinical ?? raw.clinical) !== null ? { hasClinical: registeredFlag(raw.hasClinical ?? raw.clinical) } : {}),
    ...(registeredFlag(raw.hasPrognosis ?? raw.prognosis) !== null ? { hasPrognosis: registeredFlag(raw.hasPrognosis ?? raw.prognosis) } : {}),
    links,
    fieldSource: String(raw.fieldSource == null ? '' : raw.fieldSource).trim(),
    warnings: (Array.isArray(raw.warnings) ? raw.warnings : [])
      .map((w) => String(w == null ? '' : w).trim())
      .filter(Boolean),
  };
}

/**
 * 加载精选库（启动时一次性，全量常驻内存）：文件缺失/读失败 → exists:false 降级，
 * 不崩；坏行（坏 JSON/门禁不过）跳过并计数。
 * @returns {{exists:boolean, entries:object[], skipped:number, path:string, reason?:string}}
 */
export function loadCuratedLibrary(filePath) {
  const p = String(filePath || '');
  if (!p || !existsSync(p)) {
    return { exists: false, entries: [], skipped: 0, path: p, reason: '文件不存在' };
  }
  let text;
  try {
    text = readFileSync(p, 'utf8');
  } catch (err) {
    return {
      exists: false,
      entries: [],
      skipped: 0,
      path: p,
      reason: `读取失败（${err && err.message ? err.message : err}）`,
    };
  }
  const entries = [];
  let skipped = 0;
  for (const line of String(text).split(/\r?\n/)) {
    const t = line.trim();
    if (t === '') continue;
    let raw = null;
    try {
      raw = JSON.parse(t);
    } catch {
      raw = null;
    }
    const rec = normalizeCuratedRecord(raw);
    if (!rec) {
      skipped += 1;
      continue;
    }
    entries.push(rec);
  }
  return { exists: true, entries, skipped, path: p };
}

/**
 * 精选匹配（纯函数）：查询词对 diseases[] 大小写不敏感包含匹配；完全相等（相关度 2）
 * 排前于包含命中（相关度 1），同相关度保持库内原序。物种/组织等非疾病字段不参与匹配。
 */
export function matchCuratedEntries(entries, query, limit = null) {
  const q = String(query == null ? '' : query).trim().toLowerCase();
  if (!q) return [];
  const scored = [];
  (entries || []).forEach((e, idx) => {
    const list = e && Array.isArray(e.diseases) ? e.diseases : [];
    let score = 0;
    for (const d of list) {
      const dl = String(d == null ? '' : d).trim().toLowerCase();
      if (!dl) continue;
      if (dl === q) score = Math.max(score, 2);
      else if (dl.includes(q)) score = Math.max(score, 1);
    }
    if (score > 0) scored.push({ e, score, idx });
  });
  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const out = scored.map((x) => x.e);
  const lim = Number(limit);
  return Number.isFinite(lim) && lim >= 1 ? out.slice(0, Math.floor(lim)) : out;
}

/**
 * 精选条目投影（纯函数）：与 searchGeoLibrary 结果行同构（前端表格零改动复用），
 * 另带 curated:true（前端编号列「精选」徽章的依据）；链接过 http(s) 白名单。
 * 2026-11-25 业主裁定：disease/groups 不再截断（与全量投影同口径，长文本完整换行展示）。
 */
export function projectCuratedRecord(rec) {
  const r = rec || {};
  const one = (v) => (Array.isArray(v) ? v.join('、') : String(v == null ? '' : v));
  const links =
    r.links && typeof r.links === 'object' && !Array.isArray(r.links) ? r.links : {};
  return {
    gse: String(r.gse || ''),
    disease: one(r.diseases),
    seqType: one(r.seqType),
    seqTech: String(r.seqTech == null ? '' : r.seqTech),
    species: one(r.species),
    tissue: String(r.tissue == null ? '' : r.tissue),
    tumorType: '',
    hasClinical: registeredFlag(r.hasClinical ?? r.clinical) === true,
    hasPrognosis: registeredFlag(r.hasPrognosis ?? r.prognosis) === true,
    groups: one(r.groups),
    geoLink: safeHttpLink(links.geo),
    geo2rLink: safeHttpLink(links.geo2r),
    pubmedLink: safeHttpLink(links.pubmed),
    curated: true,
  };
}

/**
 * 精选 + 全量合并去重（纯函数）：精选在前优先保留（同 gse 的全量版本不覆盖精选条目），
 * 全量新命中按原序接后；limit 钳制。
 */
export function mergeCuratedAndFull(curatedResults, fullResults, limit = null) {
  const merged = [];
  const seen = new Set();
  for (const r of [...(curatedResults || []), ...(fullResults || [])]) {
    const gse = r && r.gse;
    if (!gse || seen.has(gse)) continue;
    seen.add(gse);
    merged.push(r);
  }
  const lim = Number(limit);
  return Number.isFinite(lim) && lim >= 1 ? merged.slice(0, Math.floor(lim)) : merged;
}
