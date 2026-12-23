var GEO_SEQUENCING_TYPES = ["转录组", "单细胞转录组", "空间转录组"];
var GEO_GROUPS_BOUND = 6e3;
var GEO_FIELD_BOUNDS = { gse: { chars: 32, bytes: 32 }, disease: { chars: 4096, bytes: 8192 }, diseaseKeywords: { chars: 4096, bytes: 8192 }, terms: { chars: 4096, bytes: 12288 }, species: { chars: 128, bytes: 256 }, tissue: { chars: 2048, bytes: 6144 }, tumorType: { chars: 64, bytes: 192 }, seqTech: { chars: 256, bytes: 512 }, seqType: { chars: 64, bytes: 192 }, clinical: { chars: 1024, bytes: 3072 }, prognosis: { chars: 256, bytes: 768 }, groups: { chars: GEO_GROUPS_BOUND, bytes: 32768 }, link: { chars: 256, bytes: 1024 } };
var TAOLU_GEO_DATASET_TOOL_NAME = "taolu_geo_dataset_search";
var TAOLU_GEO_DATASET_META_VERSION = 1;
var GEO_SPECIES = ["人", "小鼠", "大鼠"];
var GEO_TUMOR_TYPES = ["肿瘤", "非肿瘤"];
var GEO_DISEASE_SPLIT = /[、，,／/()（）]/u;
var GEO_SCORE_LEVEL_WEIGHT = 100;
var GEO_SCORE_RANK_WEIGHT = 25;
var GEO_SCORE_COVERAGE_BASE = 200;
var GEO_TERM_COVERAGE_LIMIT = 2e4;
var GEO_INDEX_MAX_ENTRIES = 1;
var GEO_INDEX_MAX_RETAINED_BYTES = 512 * 1024 * 1024;
var GEO_MATCH_CONCLUSION = "结果来自部署整理的 GEO 数据集索引快照，不是 GEO 全量、也不实时；样本数与分组文本是整理表登记内容，未经 NCBI 核验；核验某个 GSE 的样本结构请调用 taolu_geo_feasibility。";
var GEO_NO_MATCH_CONCLUSION = "该索引中没有数据集登记了这些疾病词条；这只是这份索引的情况，不代表 GEO 上没有相关数据集。";
var isCuratedConfig = (c) => !!c.curatedPath;
var isRemoteConfig = (c) => !!c.gatewayUrl;
var TaoluGeoDatasetError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
};
var DISEASE_FAMILIES = { "关节炎": { "类风湿关节炎": { aliases: ["类风湿关节炎", "类风湿性关节炎", "rheumatoid arthritis", "RA", "类风关", "rheumatoid arthritis"], related_but_different: ["幼年特发性关节炎", "JIA", "sJIA", "成人斯蒂尔病", "Adult-onset Still's disease"], excludes: ["骨关节炎", "OA", "osteoarthritis", "银屑病关节炎", "PsA", "psoriatic arthritis", "痛风性关节炎", "gouty arthritis", "强直性脊柱炎", "AS", "ankylosing spondylitis", "反应性关节炎", "reactive arthritis", "感染性关节炎", "septic arthritis"] }, "骨关节炎": { aliases: ["骨关节炎", "骨关节病", "退行性骨关节病", "osteoarthritis", "OA", "degenerative joint disease", "骨性关节炎"], related_but_different: ["类风湿关节炎", "RA"], excludes: ["类风湿关节炎", "RA", "rheumatoid arthritis", "痛风", "gout"] }, "痛风性关节炎": { aliases: ["痛风性关节炎", "痛风", "gout", "gouty arthritis", "高尿酸血症性关节炎"], related_but_different: ["假性痛风", "pseudogout", "CPPD"], excludes: ["类风湿关节炎", "RA", "骨关节炎", "OA"] }, "强直性脊柱炎": { aliases: ["强直性脊柱炎", "ankylosing spondylitis", "AS", "脊柱关节病", "spondyloarthropathy"], related_but_different: ["银屑病关节炎", "PsA", "反应性关节炎", "reactive arthritis", "炎症性肠病相关性关节炎"], excludes: ["类风湿关节炎", "RA", "骨关节炎", "OA"] }, "银屑病关节炎": { aliases: ["银屑病关节炎", "psoriatic arthritis", "PsA", "牛皮癣关节炎", "关节型银屑病"], related_but_different: ["强直性脊柱炎", "AS", "类风湿关节炎", "RA"], excludes: ["骨关节炎", "OA", "痛风", "gout"] } }, "肺癌": { "非小细胞肺癌": { aliases: ["非小细胞肺癌", "non-small cell lung cancer", "NSCLC", "非小细胞肺癌NSCLC"], related_but_different: ["肺腺癌", "LUAD", "lung adenocarcinoma", "肺鳞癌", "SCC", "squamous cell carcinoma of lung", "大细胞肺癌", "large cell lung cancer"], excludes: ["小细胞肺癌", "SCLC", "small cell lung cancer", "燕麦细胞癌", "oat cell carcinoma"] }, "肺腺癌": { aliases: ["肺腺癌", "lung adenocarcinoma", "LUAD", "LADC", "pulmonary adenocarcinoma", "支气管肺泡癌", "bronchioloalveolar carcinoma", "BAC"], related_but_different: ["非小细胞肺癌", "NSCLC", "浸润性肺腺癌", "invasive lung adenocarcinoma", "原位腺癌", "AIS", "微浸润腺癌", "MIA"], excludes: ["小细胞肺癌", "SCLC", "肺鳞癌", "squamous cell carcinoma", "大细胞肺癌"] }, "肺鳞癌": { aliases: ["肺鳞癌", "肺鳞状细胞癌", "squamous cell carcinoma of lung", "lung SCC", "SCC", "肺表皮样癌"], related_but_different: ["非小细胞肺癌", "NSCLC"], excludes: ["肺腺癌", "LUAD", "小细胞肺癌", "SCLC"] }, "小细胞肺癌": { aliases: ["小细胞肺癌", "small cell lung cancer", "SCLC", "肺小细胞癌", "燕麦细胞癌", "oat cell carcinoma"], related_but_different: ["大细胞神经内分泌癌", "LCNEC"], excludes: ["非小细胞肺癌", "NSCLC", "non-small cell lung cancer", "肺腺癌", "LUAD", "肺鳞癌"] } }, "糖尿病": { "1型糖尿病": { aliases: ["1型糖尿病", "一型糖尿病", "I型糖尿病", "type 1 diabetes", "type 1 diabetes mellitus", "T1DM", "T1D", "胰岛素依赖型糖尿病", "IDDM", "青少年糖尿病", "juvenile diabetes"], related_but_different: ["LADA", "latent autoimmune diabetes in adults"], excludes: ["2型糖尿病", "T2DM", "T2D", "type 2 diabetes", "妊娠糖尿病", "GDM", "gestational diabetes"] }, "2型糖尿病": { aliases: ["2型糖尿病", "二型糖尿病", "II型糖尿病", "type 2 diabetes", "type 2 diabetes mellitus", "T2DM", "T2D", "非胰岛素依赖型糖尿病", "NIDDM", "成人型糖尿病"], related_but_different: ["代谢综合征", "metabolic syndrome", "胰岛素抵抗", "insulin resistance"], excludes: ["1型糖尿病", "T1DM", "T1D", "type 1 diabetes", "妊娠糖尿病", "GDM"] }, "妊娠糖尿病": { aliases: ["妊娠糖尿病", "妊娠期糖尿病", "gestational diabetes", "gestational diabetes mellitus", "GDM"], related_but_different: ["糖尿病合并妊娠"], excludes: ["1型糖尿病", "T1DM", "2型糖尿病", "T2DM"] }, "糖尿病足": { aliases: ["糖尿病足", "糖尿病足病", "糖尿病足溃疡", "diabetic foot", "DF", "DFU", "diabetic foot ulcer", "糖尿病足坏疽", "diabetic gangrene"], related_but_different: ["糖尿病周围神经病变", "DPN", "糖尿病周围血管病变"], excludes: [] } }, "肝炎": { "乙型肝炎": { aliases: ["乙型肝炎", "乙肝", "hepatitis B", "HB", "慢性乙型肝炎", "CHB", "chronic hepatitis B", "HBV感染", "hepatitis B virus"], related_but_different: ["丁型肝炎", "hepatitis D", "HDV"], excludes: ["丙型肝炎", "HCV", "hepatitis C", "甲型肝炎", "HAV", "hepatitis A", "戊型肝炎", "HEV", "hepatitis E", "自身免疫性肝炎", "AIH", "autoimmune hepatitis"] }, "丙型肝炎": { aliases: ["丙型肝炎", "丙肝", "hepatitis C", "HC", "慢性丙型肝炎", "chronic hepatitis C", "HCV感染", "hepatitis C virus"], related_but_different: [], excludes: ["乙型肝炎", "HBV", "hepatitis B", "甲型肝炎", "HAV", "自身免疫性肝炎", "AIH"] }, "自身免疫性肝炎": { aliases: ["自身免疫性肝炎", "autoimmune hepatitis", "AIH", "自身免疫性肝病"], related_but_different: ["原发性胆汁性胆管炎", "PBC", "原发性硬化性胆管炎", "PSC"], excludes: ["乙型肝炎", "HBV", "丙型肝炎", "HCV", "酒精性肝炎", "alcoholic hepatitis"] } }, "心脑血管": { "脑梗死": { aliases: ["脑梗死", "脑梗塞", "缺血性脑卒中", "cerebral infarction", "ischemic stroke", "脑血栓形成", "cerebral thrombosis", "脑栓塞", "cerebral embolism"], related_but_different: ["短暂性脑缺血发作", "TIA", "transient ischemic attack", "腔隙性脑梗死", "lacunar infarction"], excludes: ["脑出血", "cerebral hemorrhage", "intracerebral hemorrhage", "蛛网膜下腔出血", "SAH", "subarachnoid hemorrhage"] }, "冠心病": { aliases: ["冠心病", "冠状动脉粥样硬化性心脏病", "coronary heart disease", "CHD", "coronary artery disease", "CAD", "心肌缺血", "myocardial ischemia", "心绞痛", "angina pectoris", "急性冠脉综合征", "ACS", "acute coronary syndrome"], related_but_different: ["心肌梗死", "MI", "myocardial infarction", "AMI", "acute myocardial infarction"], excludes: ["心力衰竭", "heart failure", "HF", "心肌病", "cardiomyopathy", "心瓣膜病", "valvular heart disease"] }, "高血压": { aliases: ["高血压", "高血压病", "原发性高血压", "hypertension", "essential hypertension", "HTN"], related_but_different: ["继发性高血压", "secondary hypertension", "高血压肾病", "hypertensive nephropathy", "高血压心脏病", "hypertensive heart disease"], excludes: ["低血压", "hypotension", "肺动脉高压", "pulmonary hypertension"] }, "心力衰竭": { aliases: ["心力衰竭", "心衰", "heart failure", "HF", "充血性心力衰竭", "CHF", "congestive heart failure", "射血分数降低的心衰", "HFrEF", "射血分数保留的心衰", "HFpEF"], related_but_different: ["急性心力衰竭", "acute heart failure", "慢性心力衰竭", "chronic heart failure"], excludes: ["冠心病", "CHD", "心肌梗死", "MI"] }, "心房颤动": { aliases: ["心房颤动", "房颤", "atrial fibrillation", "AF", "Afib", "持续性房颤", "persistent atrial fibrillation", "阵发性房颤", "paroxysmal atrial fibrillation"], related_but_different: ["心房扑动", "atrial flutter", "AFL", "室上性心动过速", "SVT"], excludes: ["室性心动过速", "ventricular tachycardia", "VT", "心室颤动", "ventricular fibrillation", "VF"] } } };
var MATCH_NONE = 0;
var MATCH_SECONDARY = 1;
var MATCH_PRIMARY = 2;
var MATCH_EXACT = 3;
var SEPARATOR_CHARS = new Set(["（", "(", "、", "，", ",", ";", "；", "/", " ", "	"]);
var SEPARATORS = /[、，,;；]+|（|）|\(|\)|\/|和|及|与|合并|伴|合并有/;
var PAREN_ABBREV = /([^(（]+?)[（(]([^)）]+)[)）]/g;
var NON_EMPTY = /\S/;
var STRIP = /^[\s\u001c-\u001f\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+|[\s\u001c-\u001f\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/g;
function strip(text) {
  return text.replace(STRIP, "");
}
function hasContent(text) {
  return NON_EMPTY.test(text);
}
function compareCodePoints(left, right) {
  const shared = Math.min(left.length, right.length);
  for (let index = 0; index < shared; index += 1) {
    const difference = (left.codePointAt(index) ?? 0) - (right.codePointAt(index) ?? 0);
    if (difference !== 0) return difference;
  }
  return left.length - right.length;
}
function sortedByCodePoint(values) {
  return [...values].sort(compareCodePoints);
}
function buildLookupTables(families) {
  const synonyms = new Map();
  const excludes = new Map();
  const aliases = new Map();
  const register = (key, canonical) => {
    const candidates = aliases.get(key);
    if (candidates === void 0) {
      aliases.set(key, [canonical]);
    } else if (!candidates.includes(canonical)) {
      candidates.push(canonical);
    }
  };
  for (const diseases of Object.values(families)) {
    for (const [canonical, info] of Object.entries(diseases)) {
      const entrySynonyms = new Set(info.aliases);
      entrySynonyms.add(canonical);
      synonyms.set(canonical, entrySynonyms);
      excludes.set(canonical, new Set(info.excludes));
      for (const alias of info.aliases) register(alias.toLowerCase(), canonical);
      register(canonical.toLowerCase(), canonical);
    }
  }
  return { synonyms, excludes, aliases };
}
var SHIPPED_LOOKUP = buildLookupTables(DISEASE_FAMILIES);
function resolveCanonical(lookup, name) {
  return lookup.aliases.get(strip(name).toLowerCase())?.[0];
}
function getSynonyms(diseaseName, lookup = SHIPPED_LOOKUP) {
  const canonical = resolveCanonical(lookup, diseaseName);
  if (canonical === void 0) return [diseaseName];
  return sortedByCodePoint(lookup.synonyms.get(canonical) ?? []);
}
function splitParts(text) {
  const parts = [];
  for (const segment of text.split(SEPARATORS)) {
    if (hasContent(segment)) parts.push(strip(segment));
  }
  return parts;
}
function splitDiseaseNames(diseaseText) {
  if (!hasContent(diseaseText)) return [];
  const text = strip(diseaseText);
  const matches = [...text.matchAll(PAREN_ABBREV)];
  let parts;
  if (matches.length > 0) {
    let rewritten = text;
    const abbreviations = [];
    for (const match of [...matches].reverse()) {
      rewritten = rewritten.slice(0, match.index) + strip(match[1] ?? "") + rewritten.slice(match.index + match[0].length);
      abbreviations.push(strip(match[2] ?? ""));
    }
    parts = [...splitParts(rewritten), ...abbreviations];
  } else {
    parts = splitParts(text);
  }
  const seen = new Set();
  const result = [];
  for (const part of parts) {
    if (!seen.has(part)) {
      seen.add(part);
      result.push(part);
    }
  }
  return result;
}
function computeMatchLevel(diseaseText, targetSynonyms) {
  if (!hasContent(diseaseText) || targetSynonyms.length === 0) return MATCH_NONE;
  const synonymSet = new Set(targetSynonyms.map((synonym) => synonym.toLowerCase()));
  const parts = splitDiseaseNames(diseaseText);
  if (parts.length === 0) return MATCH_NONE;
  const textLower = strip(diseaseText).toLowerCase();
  if (synonymSet.has(textLower)) return MATCH_EXACT;
  const matchedIndices = [];
  for (const [index, part] of parts.entries()) {
    if (synonymSet.has(part.toLowerCase())) matchedIndices.push(index);
  }
  if (matchedIndices.length === 0) {
    for (const synonym of targetSynonyms) {
      const synonymLower = synonym.toLowerCase();
      if (synonymLower.length < 2) continue;
      const position = textLower.indexOf(synonymLower);
      if (position < 0) continue;
      const endPosition = position + synonymLower.length;
      const atStart = position === 0;
      if (endPosition >= textLower.length) return atStart ? MATCH_PRIMARY : MATCH_SECONDARY;
      const next = textLower[endPosition];
      if (next !== void 0 && SEPARATOR_CHARS.has(next)) return atStart ? MATCH_PRIMARY : MATCH_SECONDARY;
    }
    return MATCH_NONE;
  }
  const firstMatch = matchedIndices[0] ?? 0;
  if (firstMatch === 0 && parts.length === 1) return MATCH_EXACT;
  if (firstMatch === 0) return MATCH_PRIMARY;
  return MATCH_SECONDARY;
}
function indexTermsOf(record) {
  return [...record.diseaseKeywords, ...record.terms, ...record.disease.split(GEO_DISEASE_SPLIT)];
}
function buildTermIndex(records) {
  const index = new Map();
  for (const [position, record] of records.entries()) {
    for (const raw of indexTermsOf(record)) {
      const key = raw.trim().toLowerCase();
      if (key === "") continue;
      const bucket = index.get(key);
      if (bucket === void 0) index.set(key, [position]);
      else if (bucket[bucket.length - 1] !== position) bucket.push(position);
    }
  }
  return index;
}
function expandTerm(term) {
  const keys = [];
  for (const synonym of getSynonyms(term)) {
    const key = synonym.trim().toLowerCase();
    if (key !== "" && !keys.includes(key)) keys.push(key);
  }
  return keys;
}
function candidatePositions(keys, index) {
  const seen = new Set();
  for (const key of keys) {
    for (const position of index.get(key) ?? []) seen.add(position);
  }
  return [...seen].sort((left, right) => left - right);
}
function relevanceOf(level, termCount, termRank, datasetsCovered) {
  return level * GEO_SCORE_LEVEL_WEIGHT + (termCount - termRank) * GEO_SCORE_RANK_WEIGHT + Math.max(0, GEO_SCORE_COVERAGE_BASE - datasetsCovered);
}
function matchesFilters(record, filters) {
  if (filters.species !== void 0 && !record.species.includes(filters.species)) return false;
  if (filters.tissueKeyword !== void 0 && !record.tissue.toLowerCase().includes(filters.tissueKeyword.toLowerCase())) return false;
  if (filters.seqType !== void 0 && !record.seqType.some((segment) => segment === filters.seqType)) return false;
  if (filters.seqTech !== void 0 && record.seqTech !== filters.seqTech) return false;
  if (filters.tumorType !== void 0 && record.tumorType !== filters.tumorType) return false;
  if (filters.hasClinical !== void 0 && record.hasClinical !== filters.hasClinical) return false;
  if (filters.hasPrognosis !== void 0 && record.hasPrognosis !== filters.hasPrognosis) return false;
  return true;
}
function byRelevance(left, right) {
  return right.score - left.score || (left.gse < right.gse ? -1 : left.gse > right.gse ? 1 : 0);
}
function selectMatches(terms, records, index, eligible, limits) {
  const accumulated = new Map();
  const termReport = [];
  for (const [rank, term] of terms.entries()) {
    const synonyms = expandTerm(term);
    const candidates = candidatePositions(synonyms, index);
    let matched = 0;
    if (candidates.length <= limits.coverageLimit) {
      for (const position of candidates) {
        const record = records[position];
        if (record === void 0 || !eligible(record)) continue;
        matched += 1;
        const level = computeMatchLevel(record.disease, synonyms);
        const score = relevanceOf(level, terms.length, rank, candidates.length);
        const current = accumulated.get(record.gse);
        if (current === void 0) {
          accumulated.set(record.gse, { record, score, level, terms: [term] });
          continue;
        }
        if (!current.terms.includes(term)) current.terms.push(term);
        if (score > current.score) {
          current.score = score;
          current.level = level;
          current.record = record;
        }
      }
    }
    termReport.push({ term, matched });
  }
  const allRanked = [...accumulated.values()].map((match) => ({ record: match.record, gse: match.record.gse, score: match.score, level: match.level, matchedTerms: match.terms })).sort(byRelevance);
  return { ranked: allRanked.slice(0, limits.maxMatches), allRanked, totalMatched: accumulated.size, termReport };
}
function mergeSelections(curated, full, maxMatches) {
  const seen = new Set();
  const allRanked = [];
  for (const entry of [...curated.allRanked, ...full.allRanked]) {
    if (seen.has(entry.gse)) continue;
    seen.add(entry.gse);
    allRanked.push(entry);
  }
  const termReport = full.termReport.map((report) => ({ term: report.term, matched: allRanked.filter((entry) => entry.matchedTerms.includes(report.term)).length }));
  return { ranked: allRanked.slice(0, maxMatches), allRanked, totalMatched: allRanked.length, termReport };
}
import { z } from "zod";
var WIRE_BOUNDS = { matches: 200, terms: 8, term: { chars: 64, bytes: 192 }, listValues: 32, sha256Hex: { chars: 64, bytes: 64 }, path: { chars: 4096, bytes: 12288 }, message: { chars: 1024, bytes: 3072 }, errorCode: { chars: 64, bytes: 64 }, pendingCallIds: 32, gse: GEO_FIELD_BOUNDS.gse, disease: GEO_FIELD_BOUNDS.disease, species: GEO_FIELD_BOUNDS.species, tissue: GEO_FIELD_BOUNDS.tissue, tumorType: GEO_FIELD_BOUNDS.tumorType, seqTech: GEO_FIELD_BOUNDS.seqTech, seqType: GEO_FIELD_BOUNDS.seqType, groups: GEO_FIELD_BOUNDS.groups, link: GEO_FIELD_BOUNDS.link };
var CONFIG_CEILINGS = { maxLibraryBytes: 268435456, maxCuratedBytes: 67108864, maxRecords: 25e4, maxTerms: WIRE_BOUNDS.terms, maxTermChars: WIRE_BOUNDS.term.chars, maxMatches: WIRE_BOUNDS.matches, cacheTtlMs: 864e5 };
function boundedText(bound) {
  return z.string().max(bound.chars).refine((value) => Buffer.byteLength(value, "utf8") <= bound.bytes);
}
var datasetMatchSchema = z.object({ gse: boundedText(WIRE_BOUNDS.gse), disease: boundedText(WIRE_BOUNDS.disease), species: z.array(boundedText(WIRE_BOUNDS.species)).max(WIRE_BOUNDS.listValues), tissue: boundedText(WIRE_BOUNDS.tissue), tumorType: boundedText(WIRE_BOUNDS.tumorType), seqTech: boundedText(WIRE_BOUNDS.seqTech), seqType: z.array(boundedText(WIRE_BOUNDS.seqType)).max(GEO_SEQUENCING_TYPES.length), hasClinical: z.boolean(), hasPrognosis: z.boolean(), groups: boundedText(WIRE_BOUNDS.groups), groupsTruncated: z.boolean(), geoLink: boundedText(WIRE_BOUNDS.link), geo2rLink: boundedText(WIRE_BOUNDS.link), pubmedLink: boundedText(WIRE_BOUNDS.link), score: z.number().int().nonnegative(), matchLevel: z.number().int().min(0).max(3), matchedTerms: z.array(boundedText(WIRE_BOUNDS.term)).max(WIRE_BOUNDS.terms) }).strict();
var provenanceSchema = z.object({ path: boundedText(WIRE_BOUNDS.path), bytes: z.number().int().nonnegative(), mtimeMs: z.number().nonnegative(), sha256: boundedText(WIRE_BOUNDS.sha256Hex), recordsRead: z.number().int().nonnegative() }).strict();
var curatedSourceSchema = z.object({ path: boundedText(WIRE_BOUNDS.path), bytes: z.number().int().nonnegative(), mtimeMs: z.number().nonnegative(), sha256: boundedText(WIRE_BOUNDS.sha256Hex), recordsRead: z.number().int().nonnegative(), skippedLines: z.number().int().nonnegative(), sourceTruncated: z.boolean(), curatedMatches: z.number().int().nonnegative() }).strict();
var termReportSchema = z.object({ term: boundedText(WIRE_BOUNDS.term), matched: z.number().int().nonnegative() }).strict();
var statusSchema = z.enum(["matches", "no_match"]);
var resultSchema = z.object({ status: statusSchema, metaVersion: z.literal(TAOLU_GEO_DATASET_META_VERSION), tool: z.literal(TAOLU_GEO_DATASET_TOOL_NAME), conclusion: boundedText(WIRE_BOUNDS.message), datasets: z.array(datasetMatchSchema).max(WIRE_BOUNDS.matches), totalMatched: z.number().int().nonnegative(), matchTruncated: z.boolean(), sourceTruncated: z.boolean(), recordsTruncated: z.number().int().nonnegative(), terms: z.array(termReportSchema).max(WIRE_BOUNDS.terms), provenance: provenanceSchema, curatedSource: curatedSourceSchema.optional() }).strict();
var presentedStatusSchema = z.enum(["completed", "no_match", "failed", "cancelled", "running", "interrupted"]);
var runSchema = z.object({ callId: z.string().max(WIRE_BOUNDS.errorCode.chars), input: z.object({ diseaseTerms: z.array(boundedText(WIRE_BOUNDS.term)).max(WIRE_BOUNDS.terms), filters: z.object({ species: boundedText(WIRE_BOUNDS.species).optional(), tissueKeyword: boundedText(WIRE_BOUNDS.tissue).optional(), seqType: boundedText(WIRE_BOUNDS.seqType).optional(), seqTech: boundedText(WIRE_BOUNDS.seqTech).optional(), tumorType: boundedText(WIRE_BOUNDS.tumorType).optional(), hasClinical: z.boolean().optional(), hasPrognosis: z.boolean().optional() }).strict() }).strict(), status: z.enum(["completed", "no_match", "failed", "cancelled", "running"]), startedAt: z.number(), completedAt: z.number().optional(), result: resultSchema.optional(), error: z.object({ name: z.string().max(WIRE_BOUNDS.errorCode.chars).optional(), code: z.string().max(WIRE_BOUNDS.errorCode.chars), message: boundedText(WIRE_BOUNDS.message) }).strict().optional() }).strict();
var presentedRunSchema = runSchema.extend({ status: presentedStatusSchema });
var projectionSchema = z.object({ tool: z.literal(TAOLU_GEO_DATASET_TOOL_NAME), metaVersion: z.literal(TAOLU_GEO_DATASET_META_VERSION), latest: presentedRunSchema.nullable(), pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
var projectionStateSchema = z.object({ latest: runSchema.nullable(), pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.errorCode.chars)).max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
function buildResult(input) {
  const datasets = input.selection.ranked.map((ranked) => ({ gse: ranked.record.gse, disease: ranked.record.disease, species: [...ranked.record.species], tissue: ranked.record.tissue, tumorType: ranked.record.tumorType, seqTech: ranked.record.seqTech, seqType: [...ranked.record.seqType], hasClinical: ranked.record.hasClinical, hasPrognosis: ranked.record.hasPrognosis, groups: ranked.record.groups, groupsTruncated: ranked.record.groupsTruncated, geoLink: ranked.record.geoLink, geo2rLink: ranked.record.geo2rLink, pubmedLink: ranked.record.pubmedLink, score: ranked.score, matchLevel: ranked.level, matchedTerms: [...ranked.matchedTerms] }));
  const totalMatched = input.selection.totalMatched;
  return resultSchema.parse({ status: datasets.length === 0 ? "no_match" : "matches", metaVersion: TAOLU_GEO_DATASET_META_VERSION, tool: TAOLU_GEO_DATASET_TOOL_NAME, conclusion: datasets.length === 0 ? GEO_NO_MATCH_CONCLUSION : GEO_MATCH_CONCLUSION, datasets, totalMatched, matchTruncated: totalMatched > datasets.length, sourceTruncated: input.index.sourceTruncated, recordsTruncated: datasets.filter((dataset) => dataset.groupsTruncated).length, terms: input.selection.termReport.map((report) => ({ term: report.term, matched: report.matched })), provenance: { path: input.index.path, bytes: input.index.bytes, mtimeMs: input.index.mtimeMs, sha256: input.index.sha256, recordsRead: input.index.records.length }, ...input.curatedSource === void 0 ? {} : { curatedSource: input.curatedSource } });
}
function invalidInput(message) {
  return new TaoluGeoDatasetError("INVALID_INPUT", message);
}
function optionalFilter(field, value, admitted) {
  if (value === void 0) return void 0;
  if (typeof value !== "string") throw invalidInput(`${field} must be a string`);
  const trimmed = value.trim();
  if (trimmed === "") throw invalidInput(`${field} must not be blank`);
  if (admitted !== void 0 && !admitted.includes(trimmed)) {
    throw invalidInput(`${field} must be one of ${admitted.join(", ")}, got ${trimmed}`);
  }
  return trimmed;
}
function optionalFlag(field, value) {
  if (value === void 0) return void 0;
  if (typeof value !== "boolean") throw invalidInput(`${field} must be a boolean`);
  return value;
}
function validateRequest(request, config) {
  const supplied = request.diseaseTerms;
  if (!Array.isArray(supplied)) throw invalidInput("diseaseTerms must be an array of disease terms");
  if (supplied.length === 0) throw invalidInput("diseaseTerms must carry at least one disease term");
  if (supplied.length > config.maxTerms) {
    throw invalidInput(`diseaseTerms must carry at most ${String(config.maxTerms)} terms, got ${String(supplied.length)}`);
  }
  const terms = [];
  for (const entry of supplied) {
    if (typeof entry !== "string") throw invalidInput("every diseaseTerms entry must be a string");
    const term = entry.trim();
    if (term === "") throw invalidInput("every diseaseTerms entry must not be blank");
    if (term.length > config.maxTermChars) {
      throw invalidInput(`every diseaseTerms entry must be at most ${String(config.maxTermChars)} characters`);
    }
    terms.push(term);
  }
  const species = optionalFilter("species", request.species, GEO_SPECIES);
  const tissueKeyword = optionalFilter("tissueKeyword", request.tissueKeyword, void 0);
  const seqType = optionalFilter("seqType", request.seqType, GEO_SEQUENCING_TYPES);
  const seqTech = optionalFilter("seqTech", request.seqTech, void 0);
  const tumorType = optionalFilter("tumorType", request.tumorType, GEO_TUMOR_TYPES);
  const hasClinical = optionalFlag("hasClinical", request.hasClinical);
  const hasPrognosis = optionalFlag("hasPrognosis", request.hasPrognosis);
  const filters = {};
  if (species !== void 0) filters.species = species;
  if (tissueKeyword !== void 0) filters.tissueKeyword = tissueKeyword;
  if (seqType !== void 0) filters.seqType = seqType;
  if (seqTech !== void 0) filters.seqTech = seqTech;
  if (tumorType !== void 0) filters.tumorType = tumorType;
  if (hasClinical !== void 0) filters.hasClinical = hasClinical;
  if (hasPrognosis !== void 0) filters.hasPrognosis = hasPrognosis;
  return { terms, filters };
}
function failure(code, message) {
  return { kind: "failure", code, message };
}
function fromThrown(error) {
  if (error instanceof TaoluGeoDatasetError) return failure(error.code, error.message);
  return failure("INVALID_LIBRARY", error instanceof Error ? error.message : String(error));
}
async function runGeoDatasetSearch(request, deps, signal) {
  let validated;
  try {
    validated = validateRequest(request, deps.config);
  } catch (error) {
    return fromThrown(error);
  }
  if (signal.aborted) return cancelled();
  if (isRemoteConfig(deps.config)) return runRemoteGeoDatasetSearch(validated, deps.config, signal);
  const curatedEnabled = isCuratedConfig(deps.config);
  let curatedIndex;
  if (curatedEnabled) {
    if (deps.loadCurated === void 0) {
      return failure("INVALID_LIBRARY", "the curated library path is configured but no curated reader is mounted");
    }
    try {
      curatedIndex = await deps.loadCurated(deps.config.curatedPath.trim(), { maxCuratedBytes: deps.config.maxCuratedBytes ?? 0, maxRecords: deps.config.maxRecords });
    } catch (error) {
      return fromThrown(error);
    }
    if (signal.aborted) return cancelled();
  }
  let index;
  try {
    index = await deps.loadLibrary(deps.config.libraryPath, { maxLibraryBytes: deps.config.maxLibraryBytes, maxRecords: deps.config.maxRecords });
  } catch (error) {
    return fromThrown(error);
  }
  if (signal.aborted) return cancelled();
  const eligible = (record) => matchesFilters(record, validated.filters);
  const limits = { maxMatches: deps.config.maxMatches, coverageLimit: GEO_TERM_COVERAGE_LIMIT };
  const curatedSelection = curatedIndex === void 0 ? void 0 : selectMatches(validated.terms, curatedIndex.records, curatedIndex.termIndex, eligible, limits);
  const selection = curatedSelection === void 0 ? selectMatches(validated.terms, index.records, index.termIndex, eligible, limits) : mergeSelections(curatedSelection, selectMatches(validated.terms, index.records, index.termIndex, eligible, limits), deps.config.maxMatches);
  try {
    const curatedGses = curatedSelection === void 0 ? void 0 : new Set(curatedSelection.allRanked.map((entry) => entry.gse));
    return { kind: "settled", result: buildResult({ selection, index, ...curatedIndex === void 0 || curatedGses === void 0 ? {} : { curatedSource: { path: curatedIndex.path, bytes: curatedIndex.bytes, mtimeMs: curatedIndex.mtimeMs, sha256: curatedIndex.sha256, recordsRead: curatedIndex.records.length, skippedLines: curatedIndex.skippedLines, sourceTruncated: curatedIndex.sourceTruncated, curatedMatches: selection.ranked.filter((entry) => curatedGses.has(entry.gse)).length } } }) };
  } catch (error) {
    return fromThrown(error);
  }
}
function cancelled() {
  return failure("CANCELLED", "the Geo dataset search call was cancelled");
}
function remoteSearchUrl(gatewayUrl, validated) {
  const base = gatewayUrl.trim().replace(/\/+$/u, "");
  const params = new URLSearchParams();
  params.set("q", validated.terms.join(","));
  const filters = validated.filters;
  if (filters.species !== void 0) params.set("species", filters.species);
  if (filters.tissueKeyword !== void 0) params.set("tissueKeyword", filters.tissueKeyword);
  if (filters.seqType !== void 0) params.set("seqType", filters.seqType);
  if (filters.seqTech !== void 0) params.set("seqTech", filters.seqTech);
  if (filters.tumorType !== void 0) params.set("tumorType", filters.tumorType);
  if (filters.hasClinical !== void 0) params.set("hasClinical", String(filters.hasClinical));
  if (filters.hasPrognosis !== void 0) params.set("hasPrognosis", String(filters.hasPrognosis));
  return `${base}/api/geo-datasets/search?${params.toString()}`;
}
function gatewayFailure(message) {
  return failure("GATEWAY_ERROR", `the GEO dataset gateway request failed: ${message}`);
}
async function runRemoteGeoDatasetSearch(validated, config, signal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.gatewayRequestTimeoutMs ?? 6e4);
  const abortWithCaller = () => controller.abort();
  signal.addEventListener("abort", abortWithCaller, { once: true });
  try {
    let response;
    try {
      response = await fetch(remoteSearchUrl(config.gatewayUrl ?? "", validated), { signal: controller.signal });
    } catch (error) {
      if (signal.aborted) return cancelled();
      return gatewayFailure(error instanceof Error ? error.message : String(error));
    }
    if (response.status !== 200) {
      const body = await response.json().catch(() => void 0);
      const detail = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string" ? body.error : `status ${String(response.status)}`;
      return gatewayFailure(detail);
    }
    const payload = await response.json().catch(() => void 0);
    const parsed = resultSchema.safeParse(payload);
    if (!parsed.success) return gatewayFailure("the answer is not one readable Geo dataset result");
    return { kind: "settled", result: parsed.data };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abortWithCaller);
  }
}
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
var GEO_INDEX_RETENTION = { entries: GEO_INDEX_MAX_ENTRIES, bytes: GEO_INDEX_MAX_RETAINED_BYTES };
var RECORD_TEXT_FIELDS = ["gse", "disease", "tissue", "tumorType", "seqTech", "groups", "geoLink", "geo2rLink", "pubmedLink"];
var RECORD_LIST_FIELDS = ["diseaseKeywords", "terms", "species", "seqType"];
var RECORD_FLAG_FIELDS = ["hasClinical", "hasPrognosis", "groupsTruncated"];
function missingSource(path, cause) {
  const reason = cause instanceof Error ? cause.message : String(cause);
  return new TaoluGeoDatasetError("SOURCE_MISSING", `the Geo dataset index ${path} cannot be read: ${reason}`);
}
function overBoundSource(path, bytes, bound) {
  return new TaoluGeoDatasetError("SOURCE_OVER_BOUND", `the Geo dataset index ${path} is ${String(bytes)} bytes, over the configured ${String(bound)}-byte bound`);
}
function invalidLine(lineNumber, problem) {
  return new TaoluGeoDatasetError("INVALID_LIBRARY", `line ${String(lineNumber)} of the Geo dataset index ${problem}`);
}
function parseLibraryRecord(line, lineNumber) {
  let parsed;
  try {
    parsed = JSON.parse(line);
  } catch (error) {
    throw invalidLine(lineNumber, `is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw invalidLine(lineNumber, "is not a JSON object");
  }
  const candidate = parsed;
  for (const field of RECORD_TEXT_FIELDS) {
    if (typeof candidate[field] !== "string") throw invalidLine(lineNumber, `has no string ${field}`);
  }
  for (const field of RECORD_LIST_FIELDS) {
    const value = candidate[field];
    if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
      throw invalidLine(lineNumber, `has no string list ${field}`);
    }
  }
  for (const field of RECORD_FLAG_FIELDS) {
    if (typeof candidate[field] !== "boolean") throw invalidLine(lineNumber, `has no boolean ${field}`);
  }
  return candidate;
}
function measureRetainedBytes(lines, termIndex) {
  let bytes = 0;
  for (const line of lines) bytes += Buffer.byteLength(line, "utf8");
  for (const key of termIndex.keys()) bytes += Buffer.byteLength(key, "utf8");
  return bytes;
}
function retains(retention, accountedBytes) {
  return retention.entries >= 1 && accountedBytes <= retention.bytes;
}
async function readIndexBytes(path) {
  try {
    return await readFile(path);
  } catch (error) {
    throw missingSource(path, error);
  }
}
async function readLibrary(path, stats, limits) {
  const bytes = await readIndexBytes(path);
  const records = [];
  const lines = [];
  let sourceTruncated = false;
  for (const [offset, line] of bytes.toString("utf8").split("\n").entries()) {
    if (line.trim() === "") continue;
    if (records.length >= limits.maxRecords) {
      sourceTruncated = true;
      break;
    }
    records.push(parseLibraryRecord(line, offset + 1));
    lines.push(line);
  }
  const termIndex = buildTermIndex(records);
  return { path, bytes: stats.size, mtimeMs: stats.mtimeMs, sha256: createHash("sha256").update(bytes).digest("hex"), records, termIndex, sourceTruncated, retainedBytes: measureRetainedBytes(lines, termIndex) };
}
var GeoLibraryCache = class {
  constructor(ttlMs, retention = GEO_INDEX_RETENTION) {
    this.ttlMs = ttlMs;
    this.retention = retention;
  }
  ttlMs;
  retention;
  #entry;
  get size() {
    return this.#entry === void 0 ? 0 : 1;
  }
  get retainedBytes() {
    return this.#entry?.index.retainedBytes ?? 0;
  }
  evict() {
    this.#entry = void 0;
  }
  async load(path, limits) {
    let stats;
    try {
      stats = await stat(path);
    } catch (error) {
      this.evict();
      throw missingSource(path, error);
    }
    if (stats.size > limits.maxLibraryBytes) throw overBoundSource(path, stats.size, limits.maxLibraryBytes);
    const key = `${path}\0${String(stats.size)}\0${String(stats.mtimeMs)}`;
    const held = this.#entry;
    if (held !== void 0) {
      if (held.key === key && Date.now() - held.storedAt < this.ttlMs) return held.index;
      this.evict();
    }
    const index = await readLibrary(path, stats, limits);
    if (retains(this.retention, index.retainedBytes)) {
      this.#entry = { key, storedAt: Date.now(), index };
    }
    return index;
  }
};
export { GeoLibraryCache, runGeoDatasetSearch };
