var TAOLU_LIT_DECOMPOSE_TOOL_NAME = "taolu_literature_decompose_topic";
var TAOLU_LIT_EXPAND_TOOL_NAME = "taolu_literature_expand_plan";
var TAOLU_LIT_EXECUTE_TOOL_NAME = "taolu_literature_execute_query";
var TAOLU_LIT_TOOL_NAME = "taolu_literature_feasibility";
var TAOLU_LIT_META_VERSION = 1;
var TRANSLATION_UNAVAILABLE = "TRANSLATION_UNAVAILABLE";
var BIBLIOMETRIC_TERMS = ["bibliometrics", "bibliometric", "bibliometry", "scientometrics", "scientometric", "citation analysis", "citation study", "knowledge mapping", "science mapping"];
var DUPLICATE_VOLUME_THRESHOLD = 300;
var BIBLIOMETRIC_SHARE_CLEAR_MIN = 0.7;
var BIBLIOMETRIC_SHARE_RISK_MIN = 0.3;
var MIN_SEED_TERM_CHARS = 3;
var MAX_SEED_TERM_CHARS = 120;
var CANDIDATE_TOPIC_STOPWORDS = new Set([...BIBLIOMETRIC_TERMS.map((term) => term.toLocaleLowerCase("en-US")), "humans", "human", "female", "male", "adult", "aged", "middle aged", "review", "analysis", "study", "research", "citespace", "vosviewer", "visualization", "visualisation"]);
var CJK_TEXT = /[\u3400-\u9fff]/u;
var CURATED_TOPIC_TRANSLATIONS = { "中医": { translatedKeyword: "Traditional Chinese Medicine", synonyms: ["Chinese medicine", "TCM"], meshTerms: ["Medicine, Chinese Traditional"], source: "taolu.curated-research-terms", sourceVersion: "v1" }, "中医药": { translatedKeyword: "Traditional Chinese Medicine", synonyms: ["Chinese medicine", "TCM"], meshTerms: ["Medicine, Chinese Traditional"], source: "taolu.curated-research-terms", sourceVersion: "v1" }, "针灸": { translatedKeyword: "Acupuncture", synonyms: ["acupuncture therapy"], meshTerms: ["Acupuncture Therapy"], source: "taolu.curated-research-terms", sourceVersion: "v1" }, "电针": { translatedKeyword: "Electroacupuncture", synonyms: ["electro-acupuncture", "electro acupuncture"], meshTerms: ["Electroacupuncture"], source: "taolu.curated-research-terms", sourceVersion: "v1" }, "非药物治疗": { translatedKeyword: "Non-pharmacological therapy", synonyms: ["nonpharmacological treatment", "non-drug therapy"], meshTerms: ["Nonpharmacological interventions"], source: "taolu.curated-research-terms", sourceVersion: "v1" }, "乳腺癌": { translatedKeyword: "Breast cancer", synonyms: ["breast carcinoma", "breast neoplasm"], meshTerms: ["Breast Neoplasms"], source: "taolu.curated-disease-terms", sourceVersion: "v1" }, "肺癌": { translatedKeyword: "Lung cancer", synonyms: ["pulmonary carcinoma", "lung neoplasm"], meshTerms: ["Lung Neoplasms"], source: "taolu.curated-disease-terms", sourceVersion: "v1" }, "结直肠癌": { translatedKeyword: "Colorectal cancer", synonyms: ["colon cancer", "rectal cancer"], meshTerms: ["Colorectal Neoplasms"], source: "taolu.curated-disease-terms", sourceVersion: "v1" }, "糖尿病": { translatedKeyword: "Diabetes mellitus", synonyms: ["diabetes"], meshTerms: ["Diabetes Mellitus"], source: "taolu.curated-disease-terms", sourceVersion: "v1" }, "高血压": { translatedKeyword: "Hypertension", synonyms: ["high blood pressure"], meshTerms: ["Hypertension"], source: "taolu.curated-disease-terms", sourceVersion: "v1" }, "脑卒中": { translatedKeyword: "Stroke", synonyms: ["cerebrovascular accident", "cerebral infarction"], meshTerms: ["Stroke"], source: "taolu.curated-disease-terms", sourceVersion: "v1" }, "抑郁症": { translatedKeyword: "Depression", synonyms: ["depressive disorder"], meshTerms: ["Depression"], source: "taolu.curated-disease-terms", sourceVersion: "v1" }, "阿尔茨海默病": { translatedKeyword: "Alzheimer's disease", synonyms: ["Alzheimer disease", "senile dementia"], meshTerms: ["Alzheimer Disease"], source: "taolu.curated-disease-terms", sourceVersion: "v1" } };
var STANDING_LIMITATION = "文献量或数量接近不构成重复的充分证据：PubMed 命中数与文献计量命中比例只作查重风险提示，必须人工阅读论文才能确认选题是否重复。";
var NOT_PERFORMED_LIMITATION = "本次未执行文献计量覆盖检索：duplicateCheck.totalResults 显示 0 表示该检索未执行，不是文献计量学命中数。";
var NO_RESULT_LIMITATION = "文献计量覆盖检索已发出但未取得结果：duplicateCheck.totalResults 显示 0 表示本次未读到命中数，不是文献计量学命中数。";
var PUBMED_SOURCE_ID = "pubmed";
var PUBMED_SOURCE_VERSION = 1;
import { z } from "zod";
var WIRE_BOUNDS = { pendingCallIds: 32, limitations: 16, topArticles: 10, similarTopics: 3, pmid: 64, title: 1024, journal: 512, year: 8, term: 128, query: 4096, derivedQuery: 4608, url: 2048, locator: 8192, timestamp: 64, requestField: 300, terms: 8, omitEntries: 32, proposalTerms: 8, slotExpansions: 24, errorCode: 64, errorMessage: 1024 };
var CONFIG_CEILINGS = { maxQueryChars: WIRE_BOUNDS.requestField, pubmedRequestTimeoutMs: 12e4, pubmedMaxTopArticles: WIRE_BOUNDS.topArticles, pubmedMaxSimilarTopics: WIRE_BOUNDS.similarTopics, pubmedMaxTitleChars: WIRE_BOUNDS.title, pubmedMaxSourceChars: WIRE_BOUNDS.journal, pubmedMaxResponseChars: 1024 * 1024 };
var outcomeSchema = z.enum(["completed", "no_results", "conditional"]);
var evidenceLevelSchema = z.enum(["no_coverage_found", "possible_coverage", "clear_coverage", "indeterminate"]);
var articleSchema = z.object({ pmid: z.string().max(WIRE_BOUNDS.pmid), title: z.string().max(WIRE_BOUNDS.title), journal: z.string().max(WIRE_BOUNDS.journal).nullable(), year: z.string().max(WIRE_BOUNDS.year).nullable() }).strict();
var similarTopicSchema = z.object({ topic: z.string().max(WIRE_BOUNDS.title), totalResults: z.number().int().nonnegative(), ratio: z.number().finite().nonnegative() }).strict();
var volumeSchema = z.object({ totalResults: z.number().int().nonnegative(), source: z.literal("pubmed"), retrievedAt: z.string().max(WIRE_BOUNDS.timestamp) }).strict();
var duplicateCheckSchema = z.object({ query: z.string().max(WIRE_BOUNDS.derivedQuery), totalResults: z.number().int().nonnegative(), evidenceLevel: evidenceLevelSchema }).strict();
var sourceSchema = z.object({ id: z.string().max(WIRE_BOUNDS.errorCode), locator: z.string().max(WIRE_BOUNDS.locator), version: z.number().int().positive() }).strict();
var settledStatusSchema = z.enum(["completed", "no_results", "conditional", "failed", "cancelled"]);
var durableStatusSchema = z.enum(["completed", "no_results", "conditional", "failed", "cancelled", "running"]);
var presentedStatusSchema = z.enum(["completed", "no_results", "conditional", "failed", "cancelled", "running", "interrupted"]);
var relationSchema = z.enum(["AND", "OR", "NOT"]);
var planTermSchema = z.object({ text: z.string().max(WIRE_BOUNDS.term), translated: z.string().max(WIRE_BOUNDS.term).optional(), synonyms: z.array(z.string().max(WIRE_BOUNDS.term)).max(WIRE_BOUNDS.proposalTerms).optional(), meshTerms: z.array(z.string().max(WIRE_BOUNDS.term)).max(WIRE_BOUNDS.proposalTerms).optional() }).strict();
var draftSchema = z.object({ topic: z.string().max(WIRE_BOUNDS.requestField), terms: z.array(z.string().max(WIRE_BOUNDS.term)).min(1).max(WIRE_BOUNDS.terms), relations: z.array(relationSchema).max(WIRE_BOUNDS.terms - 1) }).strict();
var planSlotSchema = z.object({ term: z.string().max(WIRE_BOUNDS.term), translated: z.string().max(WIRE_BOUNDS.term).nullable(), expansions: z.array(z.string().max(WIRE_BOUNDS.term)).max(WIRE_BOUNDS.slotExpansions), resolution: z.enum(["resolved", "unresolved"]) }).strict();
var planSchema = z.object({ topic: z.string().max(WIRE_BOUNDS.requestField), relations: z.array(relationSchema).max(WIRE_BOUNDS.terms - 1), slots: z.array(planSlotSchema).min(1).max(WIRE_BOUNDS.terms), query: z.string().max(WIRE_BOUNDS.query).nullable(), unmatchedOmit: z.array(z.string().max(WIRE_BOUNDS.term)).max(WIRE_BOUNDS.omitEntries) }).strict();
var runInputSchema = z.object({ topic: z.string().max(WIRE_BOUNDS.requestField), query: z.string().max(WIRE_BOUNDS.query), primaryTerm: z.string().max(WIRE_BOUNDS.term) }).strict();
var draftArgsSchema = z.object({ topic: z.string().max(WIRE_BOUNDS.requestField), terms: z.array(z.string().max(WIRE_BOUNDS.term)).max(WIRE_BOUNDS.terms), relations: z.array(relationSchema).max(WIRE_BOUNDS.terms) }).strict();
var planArgsSchema = z.object({ topic: z.string().max(WIRE_BOUNDS.requestField), terms: z.array(planTermSchema).max(WIRE_BOUNDS.terms), relations: z.array(relationSchema).max(WIRE_BOUNDS.terms), omit: z.array(z.string().max(WIRE_BOUNDS.term)).max(WIRE_BOUNDS.omitEntries) }).strict();
var stepErrorSchema = z.object({ name: z.string().max(WIRE_BOUNDS.errorCode).optional(), code: z.string().max(WIRE_BOUNDS.errorCode), message: z.string().max(WIRE_BOUNDS.errorMessage) }).strict();
var stepSchema = z.object({ callId: z.string().max(WIRE_BOUNDS.errorCode), status: durableStatusSchema, startedAt: z.number(), completedAt: z.number().optional(), error: stepErrorSchema.optional() }).strict();
var runSchema = stepSchema.extend({ tool: z.enum([TAOLU_LIT_EXECUTE_TOOL_NAME, TAOLU_LIT_TOOL_NAME]), input: runInputSchema, outcome: outcomeSchema.optional(), topic: z.string().max(WIRE_BOUNDS.requestField).optional(), query: z.string().max(WIRE_BOUNDS.query).optional(), volume: volumeSchema.optional(), duplicateCheck: duplicateCheckSchema.optional(), topArticles: z.array(articleSchema).max(WIRE_BOUNDS.topArticles).optional(), similarTopics: z.array(similarTopicSchema).max(WIRE_BOUNDS.similarTopics).optional(), source: sourceSchema.optional(), conclusion: z.string().max(WIRE_BOUNDS.errorMessage).optional(), limitations: z.array(z.string().max(WIRE_BOUNDS.errorMessage)).min(1).max(WIRE_BOUNDS.limitations).optional() }).strict();
var draftRecordSchema = stepSchema.extend({ tool: z.literal(TAOLU_LIT_DECOMPOSE_TOOL_NAME), input: draftArgsSchema, draft: draftSchema.optional() }).strict();
var planRecordSchema = stepSchema.extend({ tool: z.literal(TAOLU_LIT_EXPAND_TOOL_NAME), input: planArgsSchema, plan: planSchema.optional() }).strict();
var presentedRunSchema = runSchema.extend({ status: presentedStatusSchema });
var projectionSchema = z.object({ metaVersion: z.literal(TAOLU_LIT_META_VERSION), draft: draftRecordSchema.nullable(), plan: planRecordSchema.nullable(), run: presentedRunSchema.nullable(), pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
var projectionStateSchema = z.object({ draft: draftRecordSchema.nullable(), plan: planRecordSchema.nullable(), run: runSchema.nullable(), pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
var draftMetaSchema = z.object({ tool: z.literal(TAOLU_LIT_DECOMPOSE_TOOL_NAME), metaVersion: z.literal(TAOLU_LIT_META_VERSION), draft: draftSchema }).strict();
var planMetaSchema = z.object({ tool: z.literal(TAOLU_LIT_EXPAND_TOOL_NAME), metaVersion: z.literal(TAOLU_LIT_META_VERSION), plan: planSchema }).strict();
var resultMetaSchema = z.object({ tool: z.enum([TAOLU_LIT_EXECUTE_TOOL_NAME, TAOLU_LIT_TOOL_NAME]), metaVersion: z.literal(TAOLU_LIT_META_VERSION), status: settledStatusSchema, outcome: outcomeSchema, topic: z.string().max(WIRE_BOUNDS.requestField), query: z.string().max(WIRE_BOUNDS.query), volume: volumeSchema, duplicateCheck: duplicateCheckSchema, topArticles: z.array(articleSchema).max(WIRE_BOUNDS.topArticles), similarTopics: z.array(similarTopicSchema).max(WIRE_BOUNDS.similarTopics), source: sourceSchema, conclusion: z.string().max(WIRE_BOUNDS.errorMessage), limitations: z.array(z.string().max(WIRE_BOUNDS.errorMessage)).min(1).max(WIRE_BOUNDS.limitations) }).strict();
function normalizeTopic(value) {
  return value.trim().replace(/\s+/gu, " ");
}
function containsCjk(value) {
  return CJK_TEXT.test(value);
}
function resolveTopicTerms(topic) {
  if (!containsCjk(topic)) return { kind: "resolved", term: topic, terms: [topic] };
  const curated = CURATED_TOPIC_TRANSLATIONS[topic.toLocaleLowerCase("en-US")];
  if (curated === void 0) return { kind: "untranslated" };
  return { kind: "resolved", term: curated.translatedKeyword, terms: dedupeTerms([curated.translatedKeyword, ...curated.synonyms, ...curated.meshTerms]) };
}
function dedupeTerms(terms) {
  const seen = new Set();
  const result = [];
  for (const rawTerm of terms) {
    const term = rawTerm.trim();
    const key = term.toLowerCase();
    if (term === "" || seen.has(key)) continue;
    seen.add(key);
    result.push(term);
  }
  return result;
}
function removeSubsetTerms(terms) {
  const normalizedTerms = dedupeTerms(terms);
  return normalizedTerms.filter((candidate, index) => !normalizedTerms.some((other, otherIndex) => {
    if (index === otherIndex || !other.includes(",")) return false;
    return other.length > candidate.length && other.toLowerCase().startsWith(candidate.toLowerCase());
  }));
}
function groupExpression(terms) {
  return `(${terms.map((term) => quotePubmedTerm(term)).join(" OR ")})`;
}
function assembleQuery(groups, relations) {
  let expression = groupExpression(groups[0]);
  for (const [index, operator] of relations.entries()) {
    expression = `(${expression} ${operator} ${groupExpression(groups[index + 1])})`;
  }
  return expression;
}
function refused(code, message) {
  return { kind: "refused", code, message };
}
function normalizeStructure(topic, slotTexts, relations, maxTopicChars) {
  const normalizedTopic = normalizeTopic(topic);
  if (normalizedTopic.length === 0) {
    return refused("INVALID_TOPIC", "the topic must be a non-empty string");
  }
  if (normalizedTopic.length > maxTopicChars) {
    return refused("INVALID_TOPIC", `the topic must be at most ${String(maxTopicChars)} characters`);
  }
  if (slotTexts.length < 1 || slotTexts.length > WIRE_BOUNDS.terms) {
    return refused("TERMS_OUT_OF_BOUNDS", `terms must carry 1 to ${String(WIRE_BOUNDS.terms)} term slots, got ${String(slotTexts.length)}`);
  }
  if (relations.length !== slotTexts.length - 1) {
    return refused("RELATIONS_LENGTH_MISMATCH", `relations must carry ${String(slotTexts.length - 1)} operators for ${String(slotTexts.length)} term slots, got ${String(relations.length)}`);
  }
  const terms = [];
  const seen = new Set();
  for (const raw of slotTexts) {
    const position = terms.length + 1;
    const term = normalizeTopic(raw);
    if (term === "") return refused("EMPTY_TERM_SLOT", `term slot ${String(position)} is blank`);
    if (term.length > WIRE_BOUNDS.term) {
      return refused("TERM_TOO_LONG", `term slot ${String(position)} must be at most ${String(WIRE_BOUNDS.term)} characters`);
    }
    const key = term.toLocaleLowerCase("en-US");
    if (seen.has(key)) return refused("DUPLICATE_TERM_SLOT", `term slot ${String(position)} repeats「${term}」`);
    seen.add(key);
    terms.push(term);
  }
  return { kind: "structure", topic: normalizedTopic, terms, relations: [...relations] };
}
function normalizeDraft(input, maxTopicChars) {
  const structure = normalizeStructure(input.topic, input.terms, input.relations, maxTopicChars);
  if (structure.kind === "refused") return structure;
  return { kind: "draft", draft: { topic: structure.topic, terms: structure.terms, relations: structure.relations } };
}
function normalizeOmitEntries(omit) {
  const seen = new Set();
  const entries = [];
  for (const raw of omit) {
    const entry = raw.trim();
    if (entry === "" || seen.has(entry)) continue;
    seen.add(entry);
    entries.push(entry);
  }
  return entries;
}
function expandPlan(input, maxTopicChars) {
  const structure = normalizeStructure(input.topic, input.terms.map((term) => term.text), input.relations, maxTopicChars);
  if (structure.kind === "refused") return structure;
  const omit = normalizeOmitEntries(input.omit);
  const omitted = new Set(omit);
  const matched = new Set();
  const slots = [];
  for (const [index, term] of structure.terms.entries()) {
    const proposal = input.terms[index];
    const proposedConcept = proposal.translated?.trim() ?? "";
    const proposedSynonyms = proposal.synonyms ?? [];
    const proposedMeshTerms = proposal.meshTerms ?? [];
    const position = index + 1;
    for (const value of [proposedConcept, ...proposedSynonyms, ...proposedMeshTerms]) {
      if (value.trim().length > WIRE_BOUNDS.term) {
        return refused("TERM_TOO_LONG", `term slot ${String(position)} proposes a term longer than ${String(WIRE_BOUNDS.term)} characters`);
      }
    }
    if (proposedSynonyms.length > WIRE_BOUNDS.proposalTerms || proposedMeshTerms.length > WIRE_BOUNDS.proposalTerms) {
      return refused("TERMS_OUT_OF_BOUNDS", `term slot ${String(position)} proposes at most ${String(WIRE_BOUNDS.proposalTerms)} synonyms and ${String(WIRE_BOUNDS.proposalTerms)} MeSH terms`);
    }
    const proposed = [proposedConcept, ...proposedSynonyms, ...proposedMeshTerms];
    const hasEnglishProposal = proposed.some((value) => value.trim() !== "" && !containsCjk(value));
    const curated = hasEnglishProposal ? void 0 : CURATED_TOPIC_TRANSLATIONS[term.toLocaleLowerCase("en-US")];
    const concept = hasEnglishProposal ? proposedConcept !== "" && !containsCjk(proposedConcept) ? proposedConcept : containsCjk(term) ? "" : term : curated?.translatedKeyword ?? (containsCjk(term) ? "" : term);
    const synonyms = curated?.synonyms ?? proposedSynonyms;
    const meshTerms = curated?.meshTerms ?? proposedMeshTerms;
    const searchable = removeSubsetTerms([concept, ...synonyms, ...meshTerms].filter((value) => !containsCjk(value)));
    for (const value of searchable) if (omitted.has(value)) matched.add(value);
    const expansions = searchable.filter((value) => !omitted.has(value));
    if (searchable.length > 0 && expansions.length === 0) {
      return refused("EMPTY_TERM_GROUP", `term slot ${String(position)}「${term}」lost every expansion term to omit`);
    }
    slots.push({ term, translated: concept === "" ? null : concept, expansions, resolution: expansions.length === 0 ? "unresolved" : "resolved" });
  }
  const complete = slots.every((slot) => slot.resolution === "resolved");
  return { kind: "plan", plan: { topic: structure.topic, relations: structure.relations, slots, query: complete ? assembleQuery(slots.map((slot) => slot.expansions), structure.relations) : null, unmatchedOmit: omit.filter((entry) => !matched.has(entry)) } };
}
function quotePubmedTerm(term) {
  return `"${term.replace(/"/gu, "")}"[Title/Abstract]`;
}
function duplicateQuery(literatureQuery) {
  return `(${literatureQuery}) AND (${BIBLIOMETRIC_TERMS.map((term) => `"${term}"`).join(" OR ")})`;
}
function candidateTopicQuery(topic, seed) {
  return `(${quotePubmedTerm(topic)}) AND (${quotePubmedTerm(seed)})`;
}
function titleCandidateTerm(title) {
  const candidate = title.replace(/bibliometric(?:s|al)?|scientometric(?:s|al)?|citation analysis/giu, " ").replace(/\b(?:a|an|the|and|or|of|in|with|using|based|on|for|from|to|review|analysis|study|research|mapping)\b/giu, " ").replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/gu, " ").trim();
  const normalized = candidate.toLocaleLowerCase("en-US");
  return candidate.length >= MIN_SEED_TERM_CHARS && candidate.length <= MAX_SEED_TERM_CHARS && !normalized.includes("citespace") && !normalized.includes("vosviewer") && !normalized.includes("visualization") ? candidate : void 0;
}
function buildCandidateSeeds(titles, maxSeeds) {
  const terms = new Map();
  for (const title of titles) {
    const term = titleCandidateTerm(title);
    if (term === void 0) continue;
    const key = term.toLocaleLowerCase("en-US");
    if (CANDIDATE_TOPIC_STOPWORDS.has(key)) continue;
    if ([...CANDIDATE_TOPIC_STOPWORDS].some((stopword) => key.includes(stopword))) continue;
    const current = terms.get(key) ?? { display: term, count: 0 };
    current.count += 1;
    terms.set(key, current);
  }
  return [...terms.values()].sort((left, right) => right.count - left.count || left.display.localeCompare(right.display)).slice(0, maxSeeds).map((item) => item.display);
}
function duplicateEvidenceLevel(userCount, candidateCount) {
  if (candidateCount === 0) return "no_coverage_found";
  const share = candidateCount / userCount;
  if (share >= BIBLIOMETRIC_SHARE_CLEAR_MIN) return "clear_coverage";
  return share >= BIBLIOMETRIC_SHARE_RISK_MIN ? "possible_coverage" : "no_coverage_found";
}
function publicationYearSpan(years) {
  const known = years.filter((year) => year !== null).sort();
  if (known.length === 0) return "unknown";
  const first = known[0];
  const last = known[known.length - 1];
  return first === last ? first : `${first}-${last}`;
}
var TaoluLitError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
};
var PUBMED_DATABASE = "pubmed";
var API_KEY_PARAM = "api_key";
async function searchPubmed(web, expression, retmax, config, signal) {
  const requestUrl = searchRequestUrl(config, expression, retmax);
  return await runStep(web, requestUrl, config, signal, (body) => readSearchFields(body, retmax));
}
async function readArticleSummaries(web, pmids, config, signal) {
  const requestUrl = summaryRequestUrl(config, pmids);
  return await runStep(web, requestUrl, config, signal, (body) => readSummaryFields(body, pmids, config));
}
function searchRequestUrl(config, expression, retmax) {
  const url = new URL("esearch.fcgi", baseUrl(config));
  url.searchParams.set("db", PUBMED_DATABASE);
  url.searchParams.set("term", expression);
  url.searchParams.set("retmode", "json");
  url.searchParams.set("retmax", String(retmax));
  url.searchParams.set("sort", "relevance");
  applyApiKey(url, config);
  return url.href;
}
function summaryRequestUrl(config, pmids) {
  const url = new URL("esummary.fcgi", baseUrl(config));
  url.searchParams.set("db", PUBMED_DATABASE);
  url.searchParams.set("id", pmids.join(","));
  url.searchParams.set("retmode", "json");
  applyApiKey(url, config);
  return url.href;
}
function redactedUrl(requestUrl) {
  const url = new URL(requestUrl);
  if (!url.searchParams.has(API_KEY_PARAM)) return requestUrl;
  url.searchParams.delete(API_KEY_PARAM);
  return url.href;
}
function baseUrl(config) {
  return config.pubmedBaseUrl.endsWith("/") ? config.pubmedBaseUrl : `${config.pubmedBaseUrl}/`;
}
function applyApiKey(url, config) {
  if (config.pubmedApiKey === "") return;
  url.searchParams.set(API_KEY_PARAM, config.pubmedApiKey);
}
async function runStep(web, requestUrl, config, signal, parse) {
  const attempts = config.pubmedMaxRetries + 1;
  let last = new TaoluLitError("PUBMED_UNAVAILABLE", "no PubMed request was issued");
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const outcome = await attemptRequest(web, requestUrl, config, signal);
    if (outcome.kind === "temporary") {
      last = outcome.error;
      continue;
    }
    const parsed = parseResponse(outcome.result, config, parse);
    if (parsed.kind === "temporary") {
      last = parsed.error;
      continue;
    }
    if (parsed.kind === "permanent") return unavailable(parsed.error);
    return { kind: "answer", value: parsed.value, requestUrl: redactedUrl(requestUrl), attempts: attempt, statusCode: outcome.result.statusCode };
  }
  return unavailable(last);
}
function unavailable(error) {
  return { kind: "unavailable", reason: { code: error.code, message: error.message } };
}
function parseResponse(result, config, parse) {
  if (result.statusCode === 429) {
    return { kind: "temporary", error: new TaoluLitError("PUBMED_RATE_LIMITED", "PubMed answered HTTP 429") };
  }
  if (result.statusCode >= 500) {
    return { kind: "temporary", error: new TaoluLitError("PUBMED_SERVER_ERROR", `PubMed answered HTTP ${String(result.statusCode)}`) };
  }
  if (result.statusCode < 200 || result.statusCode >= 300) {
    return { kind: "permanent", error: new TaoluLitError("PUBMED_INVALID_RESPONSE", `PubMed answered HTTP ${String(result.statusCode)}`) };
  }
  if (result.truncated) {
    return { kind: "permanent", error: new TaoluLitError("PUBMED_RESPONSE_OVER_BOUND", `the web provider capped the PubMed response below the configured ${String(config.pubmedMaxResponseChars)}-character bound`) };
  }
  const body = result.body.content;
  if (body.length > config.pubmedMaxResponseChars) {
    return { kind: "permanent", error: new TaoluLitError("PUBMED_RESPONSE_OVER_BOUND", `the PubMed response exceeded ${String(config.pubmedMaxResponseChars)} characters`) };
  }
  try {
    return { kind: "value", value: parse(body) };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { kind: "permanent", error: new TaoluLitError("PUBMED_INVALID_RESPONSE", `the PubMed response is not readable: ${detail}`) };
  }
}
async function attemptRequest(web, requestUrl, config, signal) {
  if (signal.aborted) throw cancelled();
  const bound = { signal: AbortSignal.any([signal, AbortSignal.timeout(config.pubmedRequestTimeoutMs ?? config.requestTimeoutMs)]) };
  let result;
  try {
    result = await web.fetch({ url: requestUrl }, bound.signal);
  } catch (error) {
    if (signal.aborted) throw cancelled();
    const timedOut = bound.signal.aborted;
    const detail = error instanceof Error ? error.message : String(error);
    return { kind: "temporary", error: new TaoluLitError("PUBMED_UNAVAILABLE", timedOut ? `PubMed did not answer within ${String(config.pubmedRequestTimeoutMs)}ms` : `PubMed could not be reached: ${detail}`) };
  }
  if (signal.aborted) throw cancelled();
  return { kind: "answer", result };
}
function cancelled() {
  return new TaoluLitError("CANCELLED", "the literature feasibility call was cancelled");
}
function readSearchFields(body, retmax) {
  const document = readJsonObject(body);
  const result = document.esearchresult;
  if (!isRecord(result)) throw new Error("the search response holds no esearchresult object");
  const totalCount = readCount(result.count);
  const ids = Array.isArray(result.idlist) ? result.idlist.filter((id) => typeof id === "string" && id !== "") : [];
  return { totalCount, pmids: ids.slice(0, retmax) };
}
function readSummaryFields(body, pmids, config) {
  const document = readJsonObject(body);
  const result = document.result;
  if (!isRecord(result)) throw new Error("the summary response holds no result object");
  return pmids.map((pmid) => {
    const summary = result[pmid];
    const fields = isRecord(summary) ? summary : {};
    const title = readText(fields.title) ?? `PubMed article ${pmid}`;
    const journal = readText(fields.source);
    const year = readYear(readText(fields.pubdate));
    return { pmid: pmid.slice(0, WIRE_BOUNDS.pmid), title: title.slice(0, config.pubmedMaxTitleChars), journal: journal === void 0 ? null : journal.slice(0, config.pubmedMaxSourceChars), year: year === null ? null : year.slice(0, WIRE_BOUNDS.year) };
  });
}
function readText(value) {
  if (typeof value !== "string") return void 0;
  const trimmed = value.trim();
  return trimmed === "" ? void 0 : trimmed;
}
function readYear(pubdate) {
  const match = /^\d{4}/u.exec(pubdate ?? "");
  return match === null ? null : match[0];
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function readJsonObject(body) {
  let document;
  try {
    document = JSON.parse(body);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`the response is not JSON (${detail})`, { cause: error });
  }
  if (!isRecord(document)) throw new Error("the response is not a JSON object");
  return document;
}
function readCount(value) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return value;
  if (typeof value === "string" && /^\d+$/u.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed)) return parsed;
  }
  throw new Error("the PubMed search response count is missing or malformed");
}
var EVIDENCE_LABEL = { no_coverage_found: "未发现文献计量学覆盖", possible_coverage: "可能存在文献计量学覆盖", clear_coverage: "存在明确的文献计量学覆盖", indeterminate: "未确定" };
async function runFeasibility(request, deps, signal) {
  const { config } = deps;
  const topic = normalizeTopic(request.topic);
  if (topic.length === 0) return failedOutcome("INVALID_INPUT", "the topic must be a non-empty string");
  if (topic.length > config.maxQueryChars) {
    return failedOutcome("INVALID_INPUT", `the topic must be at most ${String(config.maxQueryChars)} characters`);
  }
  const query = request.query;
  if (query.trim() === "") return failedOutcome("INVALID_INPUT", "the confirmed query must be a non-empty string");
  if (query.length > WIRE_BOUNDS.query) {
    return failedOutcome("INVALID_INPUT", `the confirmed query must be at most ${String(WIRE_BOUNDS.query)} characters`);
  }
  if (signal.aborted) throw abortError();
  const measured = await searchPubmed(deps.web, query, 0, config, signal);
  if (measured.kind === "unavailable") return failedOutcome(measured.reason.code, measured.reason.message);
  const retrievedAt = now();
  const requestUrl = measured.requestUrl;
  const totalResults = measured.value.totalCount;
  const check = duplicateQuery(query);
  const primaryTerm = resolvePrimaryTerm(request.primaryTerm, topic);
  const shared = { topic, query, check, requestUrl, retrievedAt };
  if (totalResults === 0) return { kind: "settled", result: noResultsResult({ ...shared, totalResults }) };
  if (totalResults <= DUPLICATE_VOLUME_THRESHOLD) {
    return { kind: "settled", result: belowThresholdResult({ ...shared, totalResults }) };
  }
  const duplicated = await searchPubmed(deps.web, check, config.pubmedMaxTopArticles, config, signal);
  if (duplicated.kind === "unavailable") {
    return { kind: "settled", result: measuredResult({ ...shared, totalResults, duplicateCount: 0, evidenceLevel: "indeterminate", topArticles: [], similarTopics: [], preCheckNoResult: true, ...primaryTerm === void 0 ? { seedUnresolved: true } : {}, failure: duplicated.reason }) };
  }
  const duplicateCount = duplicated.value.totalCount;
  let evidenceLevel = duplicateEvidenceLevel(totalResults, duplicateCount);
  let topArticles = [];
  let articleFailure;
  const identifiersMissing = duplicateCount > 0 && duplicated.value.pmids.length === 0;
  if (duplicated.value.pmids.length > 0) {
    const summaries = await readArticleSummaries(deps.web, duplicated.value.pmids, config, signal);
    if (summaries.kind === "unavailable") {
      evidenceLevel = "indeterminate";
      articleFailure = summaries.reason;
    } else {
      topArticles = summaries.value;
    }
  }
  const similar = primaryTerm === void 0 ? { topics: [], failedSeeds: 0 } : await measureSimilarTopics(deps.web, primaryTerm, topArticles, totalResults, config, signal);
  return { kind: "settled", result: measuredResult({ ...shared, totalResults, duplicateCount, evidenceLevel, topArticles, similarTopics: similar.topics, ...articleFailure === void 0 ? {} : { failure: articleFailure }, ...similar.failedSeeds === 0 ? {} : { failedSeeds: similar.failedSeeds }, ...identifiersMissing ? { identifiersMissing } : {}, ...primaryTerm === void 0 ? { seedUnresolved: true } : {} }) };
}
function resolvePrimaryTerm(primaryTerm, topic) {
  const proposed = primaryTerm?.trim() ?? "";
  if (proposed !== "") return proposed;
  const resolution = resolveTopicTerms(topic);
  return resolution.kind === "resolved" ? resolution.term : void 0;
}
async function measureSimilarTopics(web, term, articles, userCount, config, signal) {
  const seeds = buildCandidateSeeds(articles.map((article) => article.title), config.pubmedMaxSimilarTopics);
  const topics = [];
  let failedSeeds = 0;
  for (const seed of seeds) {
    const answer = await searchPubmed(web, candidateTopicQuery(term, seed), 0, config, signal);
    if (answer.kind === "unavailable") {
      failedSeeds += 1;
      continue;
    }
    const count = answer.value.totalCount;
    topics.push({ topic: seed, totalResults: count, ratio: count / userCount });
  }
  return { topics, failedSeeds };
}
function measuredResult(input) {
  const resolved = input.evidenceLevel !== "indeterminate";
  const conclusion = resolved ? `PubMed 命中「${input.topic}」相关文献 ${String(input.totalResults)} 篇；文献计量检索式命中 ${String(input.duplicateCount)} 篇（覆盖判定：${EVIDENCE_LABEL[input.evidenceLevel]}）。该初判基于文献量 ${String(input.totalResults)} 与命中数 ${String(input.duplicateCount)}，不构成选题重复的充分证据。` : `PubMed 命中「${input.topic}」相关文献 ${String(input.totalResults)} 篇；重复性初判为未确定，本次未完成文献计量覆盖判定。`;
  return envelope({ outcome: resolved ? "completed" : "conditional", topic: input.topic, query: input.query, totalResults: input.totalResults, duplicateCheck: { query: input.check, totalResults: input.duplicateCount, evidenceLevel: input.evidenceLevel }, topArticles: input.topArticles, similarTopics: input.similarTopics, conclusion, limitations: [STANDING_LIMITATION, ...input.preCheckNoResult === true ? [NO_RESULT_LIMITATION] : [], ...input.failure === void 0 ? [] : [`文献计量覆盖检索或候选文献读取未完成（${input.failure.code}），重复性检查为未决。`], ...input.identifiersMissing === true ? ["文献计量检索式有命中，但来源未返回标识，因此未读取候选文献。"] : [], ...input.seedUnresolved === true ? [SEED_UNRESOLVED_LIMITATION] : [], ...input.failedSeeds === void 0 ? [] : [`有 ${String(input.failedSeeds)} 个候选主题的计数检索未完成，未列入 similarTopics。`]], locator: locatorOf(input.requestUrl, input.query, input.retrievedAt, publicationYearSpan(input.topArticles.map((article) => article.year))), retrievedAt: input.retrievedAt });
}
var SEED_UNRESOLVED_LIMITATION = `${TRANSLATION_UNAVAILABLE}: 未取得可核验的英文主题词，本次未执行相似选题检索；similarTopics 为空表示该步未执行，不是没有相邻方向。`;
function noResultsResult(input) {
  return envelope({ outcome: "no_results", topic: input.topic, query: input.query, totalResults: input.totalResults, duplicateCheck: { query: input.check, totalResults: 0, evidenceLevel: "no_coverage_found" }, topArticles: [], similarTopics: [], conclusion: `PubMed 在检索式 ${input.query} 下没有命中任何记录。这只说明所配置来源在该检索式下无命中，不代表现实中不存在相关研究。`, limitations: ["文献计量检索式是本次检索式的合取，其命中集合是本次结果的子集，命中数必然为 0，因此未单独发出检索。", STANDING_LIMITATION], locator: locatorOf(input.requestUrl, input.query, input.retrievedAt, "unknown"), retrievedAt: input.retrievedAt });
}
function belowThresholdResult(input) {
  return envelope({ outcome: "completed", topic: input.topic, query: input.query, totalResults: input.totalResults, duplicateCheck: { query: input.check, totalResults: 0, evidenceLevel: "indeterminate" }, topArticles: [], similarTopics: [], conclusion: `PubMed 命中「${input.topic}」相关文献 ${String(input.totalResults)} 篇，未超过重复性初判阈值 ${String(DUPLICATE_VOLUME_THRESHOLD)}，本次未执行文献计量覆盖检索，重复性初判为未确定。`, limitations: [`文献量 ${String(input.totalResults)} 未超过 ${String(DUPLICATE_VOLUME_THRESHOLD)}，未触发文献计量覆盖检索。`, NOT_PERFORMED_LIMITATION, STANDING_LIMITATION], locator: locatorOf(input.requestUrl, input.query, input.retrievedAt, "unknown"), retrievedAt: input.retrievedAt });
}
function envelope(input) {
  return { outcome: input.outcome, metaVersion: TAOLU_LIT_META_VERSION, tool: TAOLU_LIT_EXECUTE_TOOL_NAME, topic: input.topic, query: input.query, volume: { totalResults: input.totalResults, source: "pubmed", retrievedAt: input.retrievedAt }, duplicateCheck: input.duplicateCheck, topArticles: input.topArticles, similarTopics: input.similarTopics, conclusion: input.conclusion, limitations: input.limitations, source: { id: PUBMED_SOURCE_ID, locator: input.locator, version: PUBMED_SOURCE_VERSION } };
}
function locatorOf(requestUrl, query, retrievedAt, yearSpan) {
  return `pubmed:esearch url=${requestUrl} term=${query} publication-date-range=${yearSpan} retrieved-at=${retrievedAt}`;
}
function failedOutcome(code, message) {
  return { kind: "failure", code, message };
}
function abortError() {
  return new DOMException("the literature feasibility call was cancelled", "AbortError");
}
function now() {
  return (new Date()).toISOString();
}
export { expandPlan, normalizeDraft, runFeasibility };
