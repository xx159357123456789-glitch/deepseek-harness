var QA_ANSWER_TOOL_NAME = "qa_answer";
var QA_TRIAGE_TOOL_NAME = "qa_triage";
var QA_PHENOTYPE_SOURCE_TOOL_NAME = "qa_phenotype_source";
var QA_KNOWLEDGE_TOOL_NAME = "qa_knowledge";
var TAOLU_QA_TOOL_NAMES = [QA_ANSWER_TOOL_NAME, QA_TRIAGE_TOOL_NAME, QA_PHENOTYPE_SOURCE_TOOL_NAME, QA_KNOWLEDGE_TOOL_NAME];
var TAOLU_QA_META_VERSION = 1;
var QA_ANSWER_FILE_EXTENSIONS = [".docx", ".txt", ".md"];
var TaoluQaError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.code = code;
  }
  code;
};
import { z } from "zod";
var WIRE_BOUNDS = { text: 4096, id: 64, message: 2048, note: 1024, revision: 128, timestamp: 64, items: 64, entries: 256, pmids: 128, serviceItems: 1e3, lines: 16, nested: 32, pendingCallIds: 32, answerFiles: 16 };
var CONFIG_CEILINGS = { maxTextChars: 3e4, maxAnswerFileBytes: 67108864, maxAnswerItems: WIRE_BOUNDS.items, maxKnowledgeEntries: WIRE_BOUNDS.entries, maxPmids: WIRE_BOUNDS.pmids, maxFieldChars: WIRE_BOUNDS.text };
var triageTypeSchema = z.enum(["A", "B", "C", "D", "E", "F", "G"]);
var itemOutcomeSchema = z.enum(["answered", "routed"]);
var answerKindSchema = z.enum(["verbatim", "generated"]);
var riskLevelSchema = z.enum(["high", "medium"]);
var trackSchema = z.enum(["生信", "临床"]);
var engineSchema = z.enum(["model", "local"]);
function bounded(max) {
  return z.string().max(max);
}
var serviceSourceRefSchema = z.object({ doc: z.string(), quote: z.string() });
var serviceAnswerItemSchema = z.object({ id: z.string(), rawQuestion: z.string(), sourceQuote: z.string(), background: z.string(), type: triageTypeSchema, outcome: itemOutcomeSchema, answer: z.string().optional(), answerKind: answerKindSchema.optional(), sourceEntryIds: z.array(z.string()).max(WIRE_BOUNDS.serviceItems).optional(), pattern: z.string().nullable().optional(), evidence: z.object({ entryId: z.string(), sourceRefs: z.array(serviceSourceRefSchema).max(WIRE_BOUNDS.serviceItems), reviewer: z.string().nullable(), reviewedAt: z.string().nullable() }).optional(), supportingEntryIds: z.array(z.string()).max(WIRE_BOUNDS.serviceItems).optional(), boundaries: z.array(z.string()).max(WIRE_BOUNDS.serviceItems).optional(), advisories: z.array(z.string()).max(WIRE_BOUNDS.serviceItems).optional(), routeTo: z.string().optional(), routeReason: z.string().optional() });
var serviceAnswerPackageSchema = z.object({ engine: engineSchema, items: z.array(serviceAnswerItemSchema).max(WIRE_BOUNDS.serviceItems), stats: z.object({ total: z.number().int().nonnegative(), answered: z.number().int().nonnegative(), routed: z.number().int().nonnegative(), byType: z.partialRecord(triageTypeSchema, z.number().int().nonnegative()) }) });
var serviceGFindingSchema = z.object({ riskLevel: riskLevelSchema, presupposedClaims: z.array(z.string()).max(WIRE_BOUNDS.serviceItems), fragileSteps: z.array(z.string()).max(WIRE_BOUNDS.serviceItems), fallbackAdvice: z.array(z.string()).max(WIRE_BOUNDS.serviceItems), clientMessage: z.string() });
var serviceTriageResultSchema = z.object({ engine: engineSchema, modelAvailable: z.boolean(), reasoning: z.string().optional(), items: z.array(z.object({ id: z.string(), rawQuestion: z.string(), background: z.string(), type: triageTypeSchema, nextAction: z.string(), checklist: z.array(z.string()).max(WIRE_BOUNDS.serviceItems), g: serviceGFindingSchema.optional(), confidence: z.number() })).max(WIRE_BOUNDS.serviceItems) });
var servicePhenotypeResultSchema = z.object({ outcome: itemOutcomeSchema, phenotype: z.string().optional(), pmids: z.array(z.string()).max(WIRE_BOUNDS.serviceItems).optional(), routeReason: z.string().optional(), detail: z.object({ total: z.number().int().nonnegative(), resolved: z.number().int().nonnegative(), ambiguous: z.number().int().nonnegative(), notFound: z.number().int().nonnegative() }) });
var serviceKnowledgeSchema = z.object({ revision: z.string(), entries: z.array(z.object({ id: z.string(), track: trackSchema, questionType: z.string(), rawQuestion: z.string(), background: z.string(), terms: z.array(z.string()).max(WIRE_BOUNDS.serviceItems), minScore: z.number().int().nonnegative(), approvedAnswer: z.string(), applicability: z.string(), boundaries: z.array(z.string()).max(WIRE_BOUNDS.serviceItems), sourceRefs: z.array(serviceSourceRefSchema).max(WIRE_BOUNDS.serviceItems), reviewer: z.string().nullable(), reviewedAt: z.string().nullable(), revision: z.number().int().nonnegative() })).max(WIRE_BOUNDS.serviceItems) });
var serviceDocxSchema = z.object({ paragraphs: z.array(z.string()).max(WIRE_BOUNDS.serviceItems), comments: z.array(z.object({ id: z.string(), author: z.string(), text: z.string(), context: z.string() })).max(WIRE_BOUNDS.serviceItems), extras: z.array(z.object({ label: z.string(), paragraphs: z.array(z.string()).max(WIRE_BOUNDS.serviceItems) })).max(WIRE_BOUNDS.serviceItems) });
var sourceRefSchema = z.object({ doc: bounded(WIRE_BOUNDS.note), quote: bounded(WIRE_BOUNDS.text) }).strict();
var answerItemSchema = z.object({ id: bounded(WIRE_BOUNDS.id), type: triageTypeSchema, outcome: itemOutcomeSchema, rawQuestion: bounded(WIRE_BOUNDS.text), sourceQuote: bounded(WIRE_BOUNDS.text), background: bounded(WIRE_BOUNDS.note), answer: bounded(WIRE_BOUNDS.text).nullable(), answerKind: answerKindSchema.nullable(), sourceEntryIds: z.array(bounded(WIRE_BOUNDS.id)).max(WIRE_BOUNDS.nested), pattern: bounded(WIRE_BOUNDS.note).nullable(), evidence: z.object({ entryId: bounded(WIRE_BOUNDS.id), sourceRefs: z.array(sourceRefSchema).max(WIRE_BOUNDS.nested), reviewer: bounded(WIRE_BOUNDS.note).nullable(), reviewedAt: bounded(WIRE_BOUNDS.timestamp).nullable() }).strict().nullable(), supportingEntryIds: z.array(bounded(WIRE_BOUNDS.id)).max(WIRE_BOUNDS.nested), boundaries: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.lines), advisories: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.lines), routeTo: bounded(WIRE_BOUNDS.note).nullable(), routeReason: bounded(WIRE_BOUNDS.note).nullable() }).strict();
var answerStatsSchema = z.object({ total: z.number().int().nonnegative(), answered: z.number().int().nonnegative(), routed: z.number().int().nonnegative(), byType: z.partialRecord(triageTypeSchema, z.number().int().nonnegative()) }).strict();
var answerRecordSchema = z.object({ tool: z.literal(QA_ANSWER_TOOL_NAME), metaVersion: z.literal(TAOLU_QA_META_VERSION), engine: z.literal("local"), conclusion: bounded(WIRE_BOUNDS.message), limitations: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.lines), stats: answerStatsSchema, items: z.array(answerItemSchema).max(WIRE_BOUNDS.items), itemsTruncated: z.boolean(), fieldsTruncated: z.boolean() }).strict();
var triageItemSchema = z.object({ id: bounded(WIRE_BOUNDS.id), rawQuestion: bounded(WIRE_BOUNDS.text), background: bounded(WIRE_BOUNDS.note), type: triageTypeSchema, nextAction: bounded(WIRE_BOUNDS.note), checklist: z.array(bounded(WIRE_BOUNDS.text)).max(WIRE_BOUNDS.lines), confidence: z.number(), g: z.object({ riskLevel: riskLevelSchema, presupposedClaims: z.array(bounded(WIRE_BOUNDS.text)).max(WIRE_BOUNDS.lines), fragileSteps: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.lines), fallbackAdvice: z.array(bounded(WIRE_BOUNDS.text)).max(WIRE_BOUNDS.lines), clientMessage: bounded(WIRE_BOUNDS.text) }).strict().nullable() }).strict();
var triageRecordSchema = z.object({ tool: z.literal(QA_TRIAGE_TOOL_NAME), metaVersion: z.literal(TAOLU_QA_META_VERSION), engine: z.literal("local"), conclusion: bounded(WIRE_BOUNDS.message), limitations: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.lines), items: z.array(triageItemSchema).max(WIRE_BOUNDS.items), itemsTruncated: z.boolean(), fieldsTruncated: z.boolean() }).strict();
var phenotypeRecordSchema = z.object({ tool: z.literal(QA_PHENOTYPE_SOURCE_TOOL_NAME), metaVersion: z.literal(TAOLU_QA_META_VERSION), engine: z.literal("local"), conclusion: bounded(WIRE_BOUNDS.message), limitations: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.lines), outcome: itemOutcomeSchema, phenotype: bounded(WIRE_BOUNDS.note).nullable(), pmids: z.array(bounded(WIRE_BOUNDS.id)).max(WIRE_BOUNDS.pmids), routeReason: bounded(WIRE_BOUNDS.note).nullable(), detail: z.object({ total: z.number().int().nonnegative(), resolved: z.number().int().nonnegative(), ambiguous: z.number().int().nonnegative(), notFound: z.number().int().nonnegative() }).strict(), fieldsTruncated: z.boolean() }).strict();
var knowledgeEntrySchema = z.object({ id: bounded(WIRE_BOUNDS.id), track: trackSchema, questionType: bounded(WIRE_BOUNDS.note), rawQuestion: bounded(WIRE_BOUNDS.text), background: bounded(WIRE_BOUNDS.text), terms: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.nested), minScore: z.number().int().nonnegative(), approvedAnswer: bounded(WIRE_BOUNDS.text), applicability: bounded(WIRE_BOUNDS.text), boundaries: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.lines), sourceRefs: z.array(sourceRefSchema).max(WIRE_BOUNDS.nested), reviewer: bounded(WIRE_BOUNDS.note).nullable(), reviewedAt: bounded(WIRE_BOUNDS.timestamp).nullable(), revision: z.number().int().nonnegative() }).strict();
var knowledgeRecordSchema = z.object({ tool: z.literal(QA_KNOWLEDGE_TOOL_NAME), metaVersion: z.literal(TAOLU_QA_META_VERSION), engine: z.literal("local"), conclusion: bounded(WIRE_BOUNDS.message), limitations: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.lines), revision: bounded(WIRE_BOUNDS.revision), entries: z.array(knowledgeEntrySchema).max(WIRE_BOUNDS.entries), entriesTruncated: z.boolean(), fieldsTruncated: z.boolean() }).strict();
var recordSchema = z.discriminatedUnion("tool", [answerRecordSchema, triageRecordSchema, phenotypeRecordSchema, knowledgeRecordSchema]);
var durableStatusSchema = z.enum(["completed", "failed", "cancelled", "running"]);
var presentedStatusSchema = z.enum(["completed", "failed", "cancelled", "running", "interrupted"]);
var runSchema = z.object({ callId: bounded(WIRE_BOUNDS.id), tool: z.enum(TAOLU_QA_TOOL_NAMES), input: z.object({ text: bounded(WIRE_BOUNDS.text) }).strict(), status: durableStatusSchema, startedAt: z.number(), completedAt: z.number().optional(), record: recordSchema.optional(), error: z.object({ name: bounded(WIRE_BOUNDS.id).optional(), code: bounded(WIRE_BOUNDS.id), message: bounded(WIRE_BOUNDS.message) }).strict().optional() }).strict();
var presentedRunSchema = runSchema.extend({ status: presentedStatusSchema });
var projectionSchema = z.object({ metaVersion: z.literal(TAOLU_QA_META_VERSION), latest: presentedRunSchema.nullable(), pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
var projectionStateSchema = z.object({ latest: runSchema.nullable(), pendingCallIds: z.array(bounded(WIRE_BOUNDS.id)).max(WIRE_BOUNDS.pendingCallIds), settled: z.number().int().nonnegative() }).strict();
var LOCAL_ENGINE_LIMITATION = "The reading comes from qa-service's local rule path, the path its 46-question evaluation measured; this deployment exposes no model path, so a reading produced by one is reported as a failure rather than relabelled.";
var ANSWER_OWNERSHIP_LIMITATION = "qa-service owns question extraction, retrieval, boundary gating, and answer wording; this adapter copies them. An answer is a draft for an internal scheme reviewer to check before any customer reply.";
var TRIAGE_OWNERSHIP_LIMITATION = "The seven-type classification and its next action are qa-service's own decision, reported here without re-derivation.";
var PHENOTYPE_LIMITATIONS = ["Only PMIDs are returned, per the service's own rule: no disease name, journal, impact factor, author, or gene count is added here.", "The lookup reaches Feishu and PubMed through the service's own client rather than the harness web seam, so it needs FEISHU_APP_ID and FEISHU_APP_SECRET in the host environment and follows the service's own request pacing."];
var KNOWLEDGE_LIMITATION = "This is an audit view of the entries qa-service would answer from, not a search interface: it returns the approved entries of the deployment's knowledge file in their read order.";
function retentionFor(limit) {
  let cut = false;
  const text = (value, ceiling) => {
    const max = Math.min(limit, ceiling);
    if (value.length <= max) return value;
    cut = true;
    return value.slice(0, max);
  };
  return { text, maybe: (value, ceiling) => value === null || value === void 0 ? null : text(value, ceiling), list: (value, max) => {
    const values = value ?? [];
    if (values.length <= max) return [...values];
    cut = true;
    return values.slice(0, max);
  }, cut: () => cut };
}
function assertLocalEngine(engine) {
  if (engine === "local") return;
  throw new TaoluQaError("MODEL_PATH_UNSUPPORTED", "qa-service took its model path because OPENAI_API_KEY is set in the host environment; this deployment exposes the local rule path only, so the reading is not published under an engine label it did not use");
}
function truncationLimitation(what, retained, total) {
  return `Only the first ${String(retained)} of ${String(total)} ${what} are retained; the configured bound cut the rest, and every count in this reading still reports the service's own totals.`;
}
function toAnswerRecord(value, config) {
  assertLocalEngine(value.engine);
  const keep = retentionFor(config.maxFieldChars);
  const source = value.items;
  const retained = keep.list(source, Math.min(config.maxAnswerItems, WIRE_BOUNDS.items));
  const items = retained.map((item) => ({ id: keep.text(item.id, WIRE_BOUNDS.id), type: item.type, outcome: item.outcome, rawQuestion: keep.text(item.rawQuestion, WIRE_BOUNDS.text), sourceQuote: keep.text(item.sourceQuote, WIRE_BOUNDS.text), background: keep.text(item.background, WIRE_BOUNDS.note), answer: keep.maybe(item.answer, WIRE_BOUNDS.text), answerKind: item.answerKind ?? null, sourceEntryIds: keep.list(item.sourceEntryIds, WIRE_BOUNDS.nested).map((id) => keep.text(id, WIRE_BOUNDS.id)), pattern: keep.maybe(item.pattern, WIRE_BOUNDS.note), evidence: item.evidence === void 0 ? null : { entryId: keep.text(item.evidence.entryId, WIRE_BOUNDS.id), sourceRefs: keep.list(item.evidence.sourceRefs, WIRE_BOUNDS.nested).map((ref) => ({ doc: keep.text(ref.doc, WIRE_BOUNDS.note), quote: keep.text(ref.quote, WIRE_BOUNDS.text) })), reviewer: keep.maybe(item.evidence.reviewer, WIRE_BOUNDS.note), reviewedAt: keep.maybe(item.evidence.reviewedAt, WIRE_BOUNDS.timestamp) }, supportingEntryIds: keep.list(item.supportingEntryIds, WIRE_BOUNDS.nested).map((id) => keep.text(id, WIRE_BOUNDS.id)), boundaries: keep.list(item.boundaries, WIRE_BOUNDS.lines).map((line) => keep.text(line, WIRE_BOUNDS.note)), advisories: keep.list(item.advisories, WIRE_BOUNDS.lines).map((line) => keep.text(line, WIRE_BOUNDS.note)), routeTo: keep.maybe(item.routeTo, WIRE_BOUNDS.note), routeReason: keep.maybe(item.routeReason, WIRE_BOUNDS.note) }));
  const itemsTruncated = retained.length < source.length;
  return { tool: "qa_answer", metaVersion: 1, engine: "local", conclusion: `qa-service's local rule path read ${String(value.stats.total)} question(s) from this request: ${String(value.stats.answered)} answered and ${String(value.stats.routed)} routed.`, limitations: [LOCAL_ENGINE_LIMITATION, ANSWER_OWNERSHIP_LIMITATION, ...itemsTruncated ? [truncationLimitation("items", items.length, source.length)] : []], stats: value.stats, items, itemsTruncated, fieldsTruncated: keep.cut() };
}
function toTriageRecord(value, config) {
  assertLocalEngine(value.engine);
  const keep = retentionFor(config.maxFieldChars);
  const source = value.items;
  const retained = keep.list(source, WIRE_BOUNDS.items);
  const items = retained.map((item) => ({ id: keep.text(item.id, WIRE_BOUNDS.id), rawQuestion: keep.text(item.rawQuestion, WIRE_BOUNDS.text), background: keep.text(item.background, WIRE_BOUNDS.note), type: item.type, nextAction: keep.text(item.nextAction, WIRE_BOUNDS.note), checklist: keep.list(item.checklist, WIRE_BOUNDS.lines).map((line) => keep.text(line, WIRE_BOUNDS.text)), confidence: item.confidence, g: item.g === void 0 ? null : { riskLevel: item.g.riskLevel, presupposedClaims: keep.list(item.g.presupposedClaims, WIRE_BOUNDS.lines).map((claim) => keep.text(claim, WIRE_BOUNDS.text)), fragileSteps: keep.list(item.g.fragileSteps, WIRE_BOUNDS.lines).map((step) => keep.text(step, WIRE_BOUNDS.note)), fallbackAdvice: keep.list(item.g.fallbackAdvice, WIRE_BOUNDS.lines).map((advice) => keep.text(advice, WIRE_BOUNDS.text)), clientMessage: keep.text(item.g.clientMessage, WIRE_BOUNDS.text) } }));
  const itemsTruncated = retained.length < source.length;
  return { tool: "qa_triage", metaVersion: 1, engine: "local", conclusion: `qa-service's local rule path classified ${String(source.length)} item(s) from this request.`, limitations: [LOCAL_ENGINE_LIMITATION, TRIAGE_OWNERSHIP_LIMITATION, ...itemsTruncated ? [truncationLimitation("items", items.length, source.length)] : []], items, itemsTruncated, fieldsTruncated: keep.cut() };
}
function toPhenotypeRecord(value, config) {
  const keep = retentionFor(config.maxFieldChars);
  const pmids = value.pmids ?? [];
  const bound = Math.min(config.maxPmids, WIRE_BOUNDS.pmids);
  if (pmids.length > bound) {
    throw new TaoluQaError("PMID_OVER_BOUND", `qa-service resolved ${String(pmids.length)} PMIDs for this phenotype, above the configured bound of ${String(bound)}; a trimmed PMID list would not be the answer the service produced`);
  }
  const phenotype = keep.maybe(value.phenotype, WIRE_BOUNDS.note);
  const routeReason = keep.maybe(value.routeReason, WIRE_BOUNDS.note);
  return { tool: "qa_phenotype_source", metaVersion: 1, engine: "local", conclusion: value.outcome === "answered" ? `qa-service resolved ${String(pmids.length)} PMID(s)${phenotype === null ? "" : ` for phenotype "${phenotype}"`}.` : `qa-service returned no PMID for this request: ${routeReason ?? "it reported no route reason"}`, limitations: [LOCAL_ENGINE_LIMITATION, ...PHENOTYPE_LIMITATIONS], outcome: value.outcome, phenotype, pmids: pmids.map((pmid) => keep.text(pmid, WIRE_BOUNDS.id)), routeReason, detail: value.detail, fieldsTruncated: keep.cut() };
}
function toKnowledgeRecord(value, config) {
  const keep = retentionFor(config.maxFieldChars);
  const source = value.entries;
  const retained = keep.list(source, Math.min(config.maxKnowledgeEntries, WIRE_BOUNDS.entries));
  const revision = keep.text(value.revision, WIRE_BOUNDS.revision);
  const entries = retained.map((entry) => ({ id: keep.text(entry.id, WIRE_BOUNDS.id), track: entry.track, questionType: keep.text(entry.questionType, WIRE_BOUNDS.note), rawQuestion: keep.text(entry.rawQuestion, WIRE_BOUNDS.text), background: keep.text(entry.background, WIRE_BOUNDS.text), terms: keep.list(entry.terms, WIRE_BOUNDS.nested).map((term) => keep.text(term, WIRE_BOUNDS.note)), minScore: entry.minScore, approvedAnswer: keep.text(entry.approvedAnswer, WIRE_BOUNDS.text), applicability: keep.text(entry.applicability, WIRE_BOUNDS.text), boundaries: keep.list(entry.boundaries, WIRE_BOUNDS.lines).map((line) => keep.text(line, WIRE_BOUNDS.note)), sourceRefs: keep.list(entry.sourceRefs, WIRE_BOUNDS.nested).map((ref) => ({ doc: keep.text(ref.doc, WIRE_BOUNDS.note), quote: keep.text(ref.quote, WIRE_BOUNDS.text) })), reviewer: keep.maybe(entry.reviewer, WIRE_BOUNDS.note), reviewedAt: keep.maybe(entry.reviewedAt, WIRE_BOUNDS.timestamp), revision: entry.revision }));
  const entriesTruncated = retained.length < source.length;
  return { tool: "qa_knowledge", metaVersion: 1, engine: "local", conclusion: `The approved knowledge revision ${revision} holds ${String(source.length)} entr${source.length === 1 ? "y" : "ies"}.`, limitations: [LOCAL_ENGINE_LIMITATION, KNOWLEDGE_LIMITATION, ...entriesTruncated ? [truncationLimitation("entries", entries.length, source.length)] : []], revision, entries, entriesTruncated, fieldsTruncated: keep.cut() };
}
import { readFileSync, statSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { pathToFileURL } from "node:url";
var MODULE_SOURCES = { answer: "src/answer.ts", docx: "src/docx.ts", triage: "src/triage.ts", phenotype: "src/phenotype.ts", server: "src/server.ts", store: "src/store.ts" };
async function importModule(root, source, names) {
  const url = pathToFileURL(join(root, source)).href;
  let loaded;
  try {
    loaded = await import(url);
  } catch (error) {
    throw new TaoluQaError("SERVICE_UNLOADABLE", `qa-service module ${source} could not be imported: ${messageOf(error)}`);
  }
  const namespace = loaded;
  for (const name of names) {
    if (namespace[name] === void 0) {
      throw new TaoluQaError("SERVICE_UNLOADABLE", `qa-service module ${source} does not export ${name}`);
    }
  }
  return namespace;
}
function exportedFunction(namespace, source, name) {
  const value = namespace[name];
  if (typeof value !== "function") {
    throw new TaoluQaError("SERVICE_UNLOADABLE", `qa-service module ${source} export ${name} is not callable`);
  }
  return value;
}
async function loadService(root) {
  const answer = await importModule(root, MODULE_SOURCES.answer, ["answerPackage"]);
  const docx = await importModule(root, MODULE_SOURCES.docx, ["readDocx"]);
  const triage = await importModule(root, MODULE_SOURCES.triage, ["triage"]);
  const phenotype = await importModule(root, MODULE_SOURCES.phenotype, ["phenotypeSource"]);
  const server = await importModule(root, MODULE_SOURCES.server, ["revisionOf"]);
  const store = await importModule(root, MODULE_SOURCES.store, ["listPublicEntries", "DEFAULT_KB_FILE"]);
  const answerPackage = exportedFunction(answer, MODULE_SOURCES.answer, "answerPackage");
  const readDocx = exportedFunction(docx, MODULE_SOURCES.docx, "readDocx");
  const triageFn = exportedFunction(triage, MODULE_SOURCES.triage, "triage");
  const phenotypeFn = exportedFunction(phenotype, MODULE_SOURCES.phenotype, "phenotypeSource");
  const revisionOf = exportedFunction(server, MODULE_SOURCES.server, "revisionOf");
  const listPublicEntries = exportedFunction(store, MODULE_SOURCES.store, "listPublicEntries");
  const kbFile = store.DEFAULT_KB_FILE;
  return { async answerPackage(text) {
    return validate(serviceAnswerPackageSchema, await call("answer", () => answerPackage(text)), "answerPackage");
  }, async readDocx(path) {
    return validate(serviceDocxSchema, await call("readDocx", () => readDocx(path)), "readDocx");
  }, async triage(text) {
    return validate(serviceTriageResultSchema, await call("triage", () => triageFn(text)), "triage");
  }, async phenotypeSource(text) {
    assertFeishuCredentials();
    return validate(servicePhenotypeResultSchema, await call("phenotypeSource", () => phenotypeFn(text)), "phenotypeSource");
  }, readKnowledge() {
    const reading = { revision: revisionOf(kbFile), entries: listPublicEntries(kbFile) };
    return validate(serviceKnowledgeSchema, reading, "knowledge");
  } };
}
function docxSection(doc) {
  const parts = [];
  if (doc.paragraphs.length > 0) parts.push(doc.paragraphs.join("\n"));
  for (const comment of doc.comments) {
    const context = comment.context.trim() === "" ? "（无锚定段落）" : comment.context;
    parts.push(`docx 批注（作者 ${comment.author}），所评论的正文段落为「${context}」，批注原文如下：`);
    parts.push(comment.text);
  }
  for (const extra of doc.extras) {
    if (extra.paragraphs.length === 0) continue;
    parts.push(`文档附加文本（${extra.label}）：`);
    parts.push(extra.paragraphs.join("\n"));
  }
  return parts.join("\n");
}
async function readAnswerFile(service, path, config) {
  const extension = extname(path).toLowerCase();
  if (!QA_ANSWER_FILE_EXTENSIONS.includes(extension)) {
    throw new TaoluQaError("FILE_TYPE_UNSUPPORTED", `qa_answer reads ${QA_ANSWER_FILE_EXTENSIONS.join(", ")} scheme files only; convert the file to a supported type (got ${extension === "" ? "no extension" : extension}): ${path}`);
  }
  let size;
  try {
    size = statSync(path).size;
  } catch (error) {
    throw new TaoluQaError("FILE_UNREADABLE", `the scheme file could not be reached: ${path}: ${messageOf(error)}`);
  }
  if (size > config.maxAnswerFileBytes) {
    throw new TaoluQaError("FILE_TOO_LARGE", `the scheme file is ${String(size)} bytes, above the ${String(config.maxAnswerFileBytes)}-byte bound: ${path}`);
  }
  let text;
  if (extension === ".docx") {
    try {
      text = docxSection(await service.readDocx(path));
    } catch (error) {
      if (error instanceof TaoluQaError && error.code === "SERVICE_RESULT_INVALID") throw error;
      throw new TaoluQaError("FILE_UNREADABLE", `the scheme file could not be read as docx: ${path}: ${messageOf(error)}`);
    }
  } else {
    try {
      text = readFileSync(path, "utf8");
    } catch (error) {
      throw new TaoluQaError("FILE_UNREADABLE", `the scheme file could not be read: ${path}: ${messageOf(error)}`);
    }
  }
  return { name: basename(path), text };
}
async function assembleAnswerRequest(request, service, config) {
  const parts = [];
  let index = 0;
  for (const path of request.files ?? []) {
    index += 1;
    const section = await readAnswerFile(service, path, config);
    parts.push(`方案材料 ${String(index)}，文件 ${section.name}：`, section.text);
  }
  const text = request.text;
  if (typeof text === "string" && text.trim() !== "") parts.push(text);
  return parts.join("\n\n");
}
function assertFeishuCredentials() {
  const missing = ["FEISHU_APP_ID", "FEISHU_APP_SECRET"].filter((name) => (process.env[name] ?? "").trim() === "");
  if (missing.length > 0) {
    throw new TaoluQaError("FEISHU_CREDENTIALS_MISSING", `the phenotype path reads its Feishu credentials from the host environment, which does not set ${missing.join(", ")}`);
  }
}
async function call(subject, run) {
  try {
    return await run();
  } catch (error) {
    throw new TaoluQaError("SERVICE_FAILED", `qa-service ${subject} raised: ${messageOf(error)}`);
  }
}
function validate(schema, value, subject) {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const detail = parsed.error.issues.map((issue) => `${issue.path.map(String).join(".") || "<root>"}: ${issue.message}`).join("; ");
  throw new TaoluQaError("SERVICE_RESULT_INVALID", `qa-service ${subject} returned a value outside its published contract: ${detail}`);
}
function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}
function isGatewayMode(c) {
  return !!c.gatewayUrl?.trim();
}
var isRemoteMode = isGatewayMode;
function abortError() {
  return new DOMException("the qa call was cancelled", "AbortError");
}
function failure(code, message) {
  return { kind: "failure", code, message };
}
function fromThrown(error) {
  if (error instanceof TaoluQaError) return failure(error.code, error.message);
  return failure("SERVICE_FAILED", error instanceof Error ? error.message : String(error));
}
function checkRequest(text, config) {
  if (text.trim() === "") {
    return failure("INVALID_INPUT", "the request text must be a non-empty string");
  }
  if (text.length > config.maxTextChars) {
    return failure("INVALID_INPUT", `the request text must be at most ${String(config.maxTextChars)} characters`);
  }
  return void 0;
}
function checkAnswerRequest(request, config) {
  const files = request.files ?? [];
  const hasText = typeof request.text === "string" && request.text.trim() !== "";
  if (!hasText && files.length === 0) {
    return failure("INVALID_INPUT", "the request needs pasted text or at least one scheme file");
  }
  if (files.length > WIRE_BOUNDS.answerFiles) {
    return failure("INVALID_INPUT", `the request carries at most ${String(WIRE_BOUNDS.answerFiles)} scheme files, got ${String(files.length)}`);
  }
  if (files.length === 0) return checkRequest(request.text ?? "", config);
  return void 0;
}
async function perform(config, signal, performCall) {
  if (signal.aborted) throw abortError();
  try {
    const service = await loadService(config.qaServiceRoot);
    if (signal.aborted) throw abortError();
    const record = await performCall(service);
    if (signal.aborted) throw abortError();
    return { kind: "settled", record };
  } catch (error) {
    if (error instanceof DOMException) throw error;
    return fromThrown(error);
  }
}
var remoteDocxReader = { async readDocx() {
  throw new TaoluQaError("GATEWAY_ERROR", "reading a .docx scheme file needs the local qa-service checkout, which the gateway deployment does not load; convert the file to .txt or .md, or clear gatewayUrl to run locally");
} };
async function postAnswerPackage(text, config, signal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException("gateway request timed out", "TimeoutError")), config.gatewayRequestTimeoutMs ?? 12e4);
  const onCallerAbort = () => controller.abort(abortError());
  signal.addEventListener("abort", onCallerAbort, { once: true });
  let response;
  try {
    response = await fetch(`${(config.gatewayUrl ?? "").trim().replace(/\/+$/u, "")}/api/qa`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }), signal: controller.signal });
  } catch (error) {
    if (signal.aborted) throw abortError();
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new TaoluQaError("GATEWAY_ERROR", `the qa gateway could not be reached: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onCallerAbort);
  }
  const body = await response.text();
  if (!response.ok) {
    let detail = "";
    try {
      const parsed = JSON.parse(body);
      detail = typeof parsed.code === "string" ? ` (${parsed.code}${typeof parsed.error === "string" ? `: ${parsed.error}` : ""})` : "";
    } catch {
    }
    throw new TaoluQaError("GATEWAY_ERROR", `the qa gateway answered ${String(response.status)} ${response.statusText}${detail}: ${(config.gatewayUrl ?? "").trim()}/api/qa`);
  }
  let json;
  try {
    json = JSON.parse(body);
  } catch (error) {
    throw new TaoluQaError("GATEWAY_ERROR", `the qa gateway's 200 body is not JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const parsedPackage = serviceAnswerPackageSchema.safeParse(json);
  if (!parsedPackage.success) {
    throw new TaoluQaError("SERVICE_RESULT_INVALID", "the qa gateway returned a value outside the service's published contract: " + parsedPackage.error.issues.map((issue) => `${issue.path.map(String).join(".") || "<root>"}: ${issue.message}`).join("; "));
  }
  return parsedPackage.data;
}
async function runRemoteAnswer(request, config, signal) {
  if (signal.aborted) throw abortError();
  try {
    const text = await assembleAnswerRequest(request, remoteDocxReader, config);
    const overBound = checkRequest(text, config);
    if (overBound !== void 0 && overBound.kind === "failure") {
      throw new TaoluQaError(overBound.code, overBound.message);
    }
    const pack = await postAnswerPackage(text, config, signal);
    if (signal.aborted) throw abortError();
    return { kind: "settled", record: toAnswerRecord(pack, config) };
  } catch (error) {
    if (error instanceof DOMException) throw error;
    return fromThrown(error);
  }
}
async function runAnswer(request, config, signal) {
  const rejected = checkAnswerRequest(request, config);
  if (rejected !== void 0) return rejected;
  if (isRemoteMode(config)) return await runRemoteAnswer(request, config, signal);
  return await perform(config, signal, async (service) => {
    const text = await assembleAnswerRequest(request, service, config);
    const overBound = checkRequest(text, config);
    if (overBound !== void 0 && overBound.kind === "failure") {
      throw new TaoluQaError(overBound.code, overBound.message);
    }
    return toAnswerRecord(await service.answerPackage(text), config);
  });
}
async function runTriage(text, config, signal) {
  if (isRemoteMode(config)) {
    return failure("GATEWAY_ERROR", "the gateway deployment exposes no triage endpoint; clear gatewayUrl to run the local qa-service");
  }
  const rejected = checkRequest(text, config);
  if (rejected !== void 0) return rejected;
  return await perform(config, signal, async (service) => toTriageRecord(await service.triage(text), config));
}
async function runPhenotypeSource(text, config, signal) {
  if (isRemoteMode(config)) {
    return failure("GATEWAY_ERROR", "the gateway deployment exposes no phenotype endpoint; clear gatewayUrl to run the local qa-service");
  }
  const rejected = checkRequest(text, config);
  if (rejected !== void 0) return rejected;
  return await perform(config, signal, async (service) => toPhenotypeRecord(await service.phenotypeSource(text), config));
}
async function runKnowledge(config, signal) {
  if (isRemoteMode(config)) {
    return failure("GATEWAY_ERROR", "the gateway deployment exposes no knowledge endpoint; clear gatewayUrl to run the local qa-service");
  }
  return await perform(config, signal, (service) => toKnowledgeRecord(service.readKnowledge(), config));
}
var nullableTextSpec = { required: true, oneOf: [{ type: "string" }, { type: "null" }] };
var textListSpec = { type: "array", required: true, items: { type: "string" } };
var byTypeSpec = { type: "object", required: true, additionalProperties: false, properties: { A: { type: "integer" }, B: { type: "integer" }, C: { type: "integer" }, D: { type: "integer" }, E: { type: "integer" }, F: { type: "integer" }, G: { type: "integer" } } };
var sourceRefSpec = { type: "object", additionalProperties: false, properties: { doc: { type: "string", required: true }, quote: { type: "string", required: true } } };
var answerItemSpec = { type: "object", additionalProperties: false, properties: { id: { type: "string", required: true }, type: { type: "string", required: true, enum: ["A", "B", "C", "D", "E", "F", "G"] }, outcome: { type: "string", required: true, enum: ["answered", "routed"] }, rawQuestion: { type: "string", required: true }, sourceQuote: { type: "string", required: true }, background: { type: "string", required: true }, answer: nullableTextSpec, answerKind: { required: true, oneOf: [{ type: "string", enum: ["verbatim", "generated"] }, { type: "null" }] }, sourceEntryIds: { type: "array", required: true, items: { type: "string" } }, pattern: nullableTextSpec, evidence: { required: true, oneOf: [{ type: "object", additionalProperties: false, properties: { entryId: { type: "string", required: true }, sourceRefs: { type: "array", required: true, items: sourceRefSpec }, reviewer: nullableTextSpec, reviewedAt: nullableTextSpec } }, { type: "null" }] }, supportingEntryIds: { type: "array", required: true, items: { type: "string" } }, boundaries: textListSpec, advisories: textListSpec, routeTo: nullableTextSpec, routeReason: nullableTextSpec } };
var triageItemSpec = { type: "object", additionalProperties: false, properties: { id: { type: "string", required: true }, rawQuestion: { type: "string", required: true }, background: { type: "string", required: true }, type: { type: "string", required: true, enum: ["A", "B", "C", "D", "E", "F", "G"] }, nextAction: { type: "string", required: true }, checklist: textListSpec, confidence: { type: "number", required: true }, g: { required: true, oneOf: [{ type: "object", additionalProperties: false, properties: { riskLevel: { type: "string", required: true, enum: ["high", "medium"] }, presupposedClaims: textListSpec, fragileSteps: textListSpec, fallbackAdvice: textListSpec, clientMessage: { type: "string", required: true } } }, { type: "null" }] } } };
var knowledgeEntrySpec = { type: "object", additionalProperties: false, properties: { id: { type: "string", required: true }, track: { type: "string", required: true, enum: ["生信", "临床"] }, questionType: { type: "string", required: true }, rawQuestion: { type: "string", required: true }, background: { type: "string", required: true }, terms: textListSpec, minScore: { type: "integer", required: true }, approvedAnswer: { type: "string", required: true }, applicability: { type: "string", required: true }, boundaries: textListSpec, sourceRefs: { type: "array", required: true, items: sourceRefSpec }, reviewer: nullableTextSpec, reviewedAt: nullableTextSpec, revision: { type: "integer", required: true } } };
var recordPrefix = { metaVersion: { type: "integer", required: true, const: TAOLU_QA_META_VERSION }, engine: { type: "string", required: true, const: "local" }, conclusion: { type: "string", required: true }, limitations: textListSpec };
var answerOutputSchema = { type: "object", additionalProperties: false, properties: { tool: { type: "string", required: true, const: QA_ANSWER_TOOL_NAME }, ...recordPrefix, stats: { type: "object", required: true, additionalProperties: false, properties: { total: { type: "integer", required: true }, answered: { type: "integer", required: true }, routed: { type: "integer", required: true }, byType: byTypeSpec } }, items: { type: "array", required: true, items: answerItemSpec }, itemsTruncated: { type: "boolean", required: true }, fieldsTruncated: { type: "boolean", required: true } } };
var triageOutputSchema = { type: "object", additionalProperties: false, properties: { tool: { type: "string", required: true, const: QA_TRIAGE_TOOL_NAME }, ...recordPrefix, items: { type: "array", required: true, items: triageItemSpec }, itemsTruncated: { type: "boolean", required: true }, fieldsTruncated: { type: "boolean", required: true } } };
var phenotypeOutputSchema = { type: "object", additionalProperties: false, properties: { tool: { type: "string", required: true, const: QA_PHENOTYPE_SOURCE_TOOL_NAME }, ...recordPrefix, outcome: { type: "string", required: true, enum: ["answered", "routed"] }, phenotype: nullableTextSpec, pmids: { type: "array", required: true, items: { type: "string" } }, routeReason: nullableTextSpec, detail: { type: "object", required: true, additionalProperties: false, properties: { total: { type: "integer", required: true }, resolved: { type: "integer", required: true }, ambiguous: { type: "integer", required: true }, notFound: { type: "integer", required: true } } }, fieldsTruncated: { type: "boolean", required: true } } };
var knowledgeOutputSchema = { type: "object", additionalProperties: false, properties: { tool: { type: "string", required: true, const: QA_KNOWLEDGE_TOOL_NAME }, ...recordPrefix, revision: { type: "string", required: true }, entries: { type: "array", required: true, items: knowledgeEntrySpec }, entriesTruncated: { type: "boolean", required: true }, fieldsTruncated: { type: "boolean", required: true } } };
export { runAnswer, runKnowledge, runPhenotypeSource, runTriage };
