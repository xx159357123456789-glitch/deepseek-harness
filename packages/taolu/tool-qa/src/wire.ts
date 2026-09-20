/**
 * The protocol and safety bounds every value crossing a durable, wire, or
 * module boundary is held to, and the schemas that enforce them.
 *
 * Three boundaries meet here, and each needs schemas for a different reason:
 *
 * - A qa-service `src` module is an **external module boundary**. The functions
 *   this package calls are typed only by this package's reading of that
 *   service, so every return is validated structurally before a field is read.
 *   These raw schemas tolerate unknown keys, because the service owns its own
 *   envelope and may add one; every field this package reads is required, so a
 *   rename fails instead of reading `undefined`.
 * - `tool/result.meta` and the `taoluQa` projection value are **durable and
 *   wire boundaries**. Their schemas are strict and bounded, so a payload
 *   written by another build, or served to a browser, cannot exceed the size or
 *   the field set this package declares.
 * - A deployment's `Config` is a **trusted input, not a proof**. A mistyped
 *   bound must not become an unbounded payload, so every configurable bound is
 *   checked against the protocol ceiling its own consumer enforces.
 * @module @deepseek-ai/dsh-tool-qa/wire
 */

import { z } from 'zod'
import { QA_ANSWER_TOOL_NAME, QA_KNOWLEDGE_TOOL_NAME, QA_PHENOTYPE_SOURCE_TOOL_NAME, TAOLU_QA_META_VERSION, TAOLU_QA_TOOL_NAMES, QA_TRIAGE_TOOL_NAME } from './constants.ts'

/**
 * Protocol and safety upper bounds for every value this package reads, retains,
 * or configures.
 *
 * These are not deployment tunables. A durable payload is re-validated on every
 * replay and a projection value is served to a browser, so their size must be
 * bounded by this protocol rather than by whichever configuration produced the
 * value. A deployment picks values inside these ceilings; {@link import('./config.ts').assertConfigBounds}
 * rejects a configuration above one at activation.
 */
export const WIRE_BOUNDS = {
  /** Characters in one retained free-text field: an answer, a question, or a quote. */
  text: 4096,
  /** Characters in one identifier: an entry id, a pmid, a tool callId, or an error code. */
  id: 64,
  /** Characters in one conclusion or one error message. */
  message: 2048,
  /** Characters in one limitation, route reason, background, boundary, or advisory line. */
  note: 1024,
  /** Characters in the knowledge-content revision string. */
  revision: 128,
  /** Characters in one timestamp. */
  timestamp: 64,
  /** Items one answer or triage result may retain. */
  items: 64,
  /** Knowledge entries one debug result may retain. */
  entries: 256,
  /** PMIDs one phenotype result may retain. */
  pmids: 128,
  /** Items one qa-service return may carry before this package refuses it. */
  serviceItems: 1000,
  /** Limitations, boundaries, advisories, or checklist lines one retained value may carry. */
  lines: 16,
  /** Terms, source references, or entry ids one retained value may carry. */
  nested: 32,
  /** Distinct callIds one fold state may remember as awaiting a result. */
  pendingCallIds: 32,
  /** Files one `qa_answer` call may carry; a fixed protocol bound, not a config field. */
  answerFiles: 16,
} as const

/**
 * Safety ceilings for the configurable bounds. A deployment picks a value at or
 * below its ceiling; the ceiling exists so a mistyped field cannot become a
 * multi-megabyte tool result or an unbounded fold state.
 */
export const CONFIG_CEILINGS = {
  /**
   * Characters in one request text. This is qa-service's own `MAX_TEXT_LENGTH`,
   * the bound its HTTP endpoints apply before calling the same functions; the
   * consistency spec asserts the pin against the deployed service.
   */
  maxTextChars: 30_000,
  /**
   * Bytes in one scheme file a `qa_answer` call reads. Aligned with the
   * per-file bound `dsh-tool-mr` ships, so every taolu tool refuses the same
   * oversized upload at the same line.
   */
  maxAnswerFileBytes: 67_108_864,
  /** Items a `qa_answer` result may retain. */
  maxAnswerItems: WIRE_BOUNDS.items,
  /** Entries a `qa_knowledge` result may retain. */
  maxKnowledgeEntries: WIRE_BOUNDS.entries,
  /** PMIDs a `qa_phenotype_source` result may retain. */
  maxPmids: WIRE_BOUNDS.pmids,
  /** Characters retained from one field, inside that field's protocol ceiling. */
  maxFieldChars: WIRE_BOUNDS.text,
} as const

/** The seven triage types qa-service classifies into. */
export const triageTypeSchema = z.enum(['A', 'B', 'C', 'D', 'E', 'F', 'G'])

/** One triage type. */
export type TaoluQaTriageType = z.infer<typeof triageTypeSchema>

/** The two outcomes the answer pipeline settles one item with. */
export const itemOutcomeSchema = z.enum(['answered', 'routed'])

/** One answer-pipeline item outcome. */
export type TaoluQaItemOutcome = z.infer<typeof itemOutcomeSchema>

/** How qa-service produced one answer: a generated draft or a verbatim fallback. */
export const answerKindSchema = z.enum(['verbatim', 'generated'])

/** One answer kind. */
export type TaoluQaAnswerKind = z.infer<typeof answerKindSchema>

/** The risk levels a G-class finding carries. */
export const riskLevelSchema = z.enum(['high', 'medium'])

/** The knowledge-entry tracks qa-service defines. */
export const trackSchema = z.enum(['生信', '临床'])

/** The engine that produced one reading. */
export const engineSchema = z.enum(['model', 'local'])

/** One bounded string schema at one protocol bound. */
function bounded(max: number): z.ZodString {
  return z.string().max(max)
}

// ---------------------------------------------------------------------------
// Raw qa-service returns: the external module boundary
// ---------------------------------------------------------------------------

const serviceSourceRefSchema = z.object({ doc: z.string(), quote: z.string() })

const serviceAnswerItemSchema = z.object({
  id: z.string(),
  rawQuestion: z.string(),
  sourceQuote: z.string(),
  background: z.string(),
  type: triageTypeSchema,
  outcome: itemOutcomeSchema,
  answer: z.string().optional(),
  answerKind: answerKindSchema.optional(),
  sourceEntryIds: z.array(z.string()).max(WIRE_BOUNDS.serviceItems).optional(),
  pattern: z.string().nullable().optional(),
  evidence: z.object({
    entryId: z.string(),
    sourceRefs: z.array(serviceSourceRefSchema).max(WIRE_BOUNDS.serviceItems),
    reviewer: z.string().nullable(),
    reviewedAt: z.string().nullable(),
  }).optional(),
  supportingEntryIds: z.array(z.string()).max(WIRE_BOUNDS.serviceItems).optional(),
  boundaries: z.array(z.string()).max(WIRE_BOUNDS.serviceItems).optional(),
  advisories: z.array(z.string()).max(WIRE_BOUNDS.serviceItems).optional(),
  routeTo: z.string().optional(),
  routeReason: z.string().optional(),
})

/** One `answerPackage` return, as qa-service publishes it. */
export const serviceAnswerPackageSchema = z.object({
  engine: engineSchema,
  items: z.array(serviceAnswerItemSchema).max(WIRE_BOUNDS.serviceItems),
  stats: z.object({
    total: z.number().int().nonnegative(),
    answered: z.number().int().nonnegative(),
    routed: z.number().int().nonnegative(),
    byType: z.partialRecord(triageTypeSchema, z.number().int().nonnegative()),
  }),
})

/** One `answerPackage` return. */
export type ServiceAnswerPackage = z.infer<typeof serviceAnswerPackageSchema>

const serviceGFindingSchema = z.object({
  riskLevel: riskLevelSchema,
  presupposedClaims: z.array(z.string()).max(WIRE_BOUNDS.serviceItems),
  fragileSteps: z.array(z.string()).max(WIRE_BOUNDS.serviceItems),
  fallbackAdvice: z.array(z.string()).max(WIRE_BOUNDS.serviceItems),
  clientMessage: z.string(),
})

/** One `triage` return, as qa-service publishes it. */
export const serviceTriageResultSchema = z.object({
  engine: engineSchema,
  modelAvailable: z.boolean(),
  reasoning: z.string().optional(),
  items: z.array(z.object({
    id: z.string(),
    rawQuestion: z.string(),
    background: z.string(),
    type: triageTypeSchema,
    nextAction: z.string(),
    checklist: z.array(z.string()).max(WIRE_BOUNDS.serviceItems),
    g: serviceGFindingSchema.optional(),
    confidence: z.number(),
  })).max(WIRE_BOUNDS.serviceItems),
})

/** One `triage` return. */
export type ServiceTriageResult = z.infer<typeof serviceTriageResultSchema>

/** One `phenotypeSource` return, as qa-service publishes it. */
export const servicePhenotypeResultSchema = z.object({
  outcome: itemOutcomeSchema,
  phenotype: z.string().optional(),
  pmids: z.array(z.string()).max(WIRE_BOUNDS.serviceItems).optional(),
  routeReason: z.string().optional(),
  detail: z.object({
    total: z.number().int().nonnegative(),
    resolved: z.number().int().nonnegative(),
    ambiguous: z.number().int().nonnegative(),
    notFound: z.number().int().nonnegative(),
  }),
})

/** One `phenotypeSource` return. */
export type ServicePhenotypeResult = z.infer<typeof servicePhenotypeResultSchema>

/** The `{ revision, entries }` reading the `GET /v1/knowledge` endpoint serves. */
export const serviceKnowledgeSchema = z.object({
  revision: z.string(),
  entries: z.array(z.object({
    id: z.string(),
    track: trackSchema,
    questionType: z.string(),
    rawQuestion: z.string(),
    background: z.string(),
    terms: z.array(z.string()).max(WIRE_BOUNDS.serviceItems),
    minScore: z.number().int().nonnegative(),
    approvedAnswer: z.string(),
    applicability: z.string(),
    boundaries: z.array(z.string()).max(WIRE_BOUNDS.serviceItems),
    sourceRefs: z.array(serviceSourceRefSchema).max(WIRE_BOUNDS.serviceItems),
    reviewer: z.string().nullable(),
    reviewedAt: z.string().nullable(),
    revision: z.number().int().nonnegative(),
  })).max(WIRE_BOUNDS.serviceItems),
})

/** One `GET /v1/knowledge` reading. */
export type ServiceKnowledge = z.infer<typeof serviceKnowledgeSchema>

/**
 * One `readDocx` return, as qa-service publishes it: the body paragraphs, the
 * comments (each with its author and the paragraph it annotates), and the
 * footnote/endnote/header/footer blocks. Tolerates unknown keys, because the
 * service owns its own envelope.
 */
export const serviceDocxSchema = z.object({
  paragraphs: z.array(z.string()).max(WIRE_BOUNDS.serviceItems),
  comments: z.array(z.object({
    id: z.string(),
    author: z.string(),
    text: z.string(),
    context: z.string(),
  })).max(WIRE_BOUNDS.serviceItems),
  extras: z.array(z.object({
    label: z.string(),
    paragraphs: z.array(z.string()).max(WIRE_BOUNDS.serviceItems),
  })).max(WIRE_BOUNDS.serviceItems),
})

/** One `readDocx` return. */
export type ServiceDocxDoc = z.infer<typeof serviceDocxSchema>

// ---------------------------------------------------------------------------
// Retained records: the durable and wire boundary
// ---------------------------------------------------------------------------

/** One retained source reference: the document and the verbatim quote. */
export const sourceRefSchema = z.object({
  doc: bounded(WIRE_BOUNDS.note),
  quote: bounded(WIRE_BOUNDS.text),
}).strict()

/** One retained source reference. */
export type TaoluQaSourceRef = z.infer<typeof sourceRefSchema>

/**
 * One retained answer-pipeline item.
 *
 * Every field is qa-service's own: `outcome` is that item's settlement,
 * `routeTo`/`routeReason` are its routing decision with the boundary text
 * quoted verbatim, and `boundaries`/`advisories` are the entry's own boundary
 * lines. This package adds no judgement of its own to any of them.
 */
export const answerItemSchema = z.object({
  id: bounded(WIRE_BOUNDS.id),
  type: triageTypeSchema,
  outcome: itemOutcomeSchema,
  rawQuestion: bounded(WIRE_BOUNDS.text),
  sourceQuote: bounded(WIRE_BOUNDS.text),
  background: bounded(WIRE_BOUNDS.note),
  answer: bounded(WIRE_BOUNDS.text).nullable(),
  answerKind: answerKindSchema.nullable(),
  sourceEntryIds: z.array(bounded(WIRE_BOUNDS.id)).max(WIRE_BOUNDS.nested),
  pattern: bounded(WIRE_BOUNDS.note).nullable(),
  evidence: z.object({
    entryId: bounded(WIRE_BOUNDS.id),
    sourceRefs: z.array(sourceRefSchema).max(WIRE_BOUNDS.nested),
    reviewer: bounded(WIRE_BOUNDS.note).nullable(),
    reviewedAt: bounded(WIRE_BOUNDS.timestamp).nullable(),
  }).strict().nullable(),
  supportingEntryIds: z.array(bounded(WIRE_BOUNDS.id)).max(WIRE_BOUNDS.nested),
  boundaries: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.lines),
  advisories: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.lines),
  routeTo: bounded(WIRE_BOUNDS.note).nullable(),
  routeReason: bounded(WIRE_BOUNDS.note).nullable(),
}).strict()

/** One retained answer-pipeline item. */
export type TaoluQaAnswerItem = z.infer<typeof answerItemSchema>

/** The counts qa-service reports for one answer run. */
export const answerStatsSchema = z.object({
  total: z.number().int().nonnegative(),
  answered: z.number().int().nonnegative(),
  routed: z.number().int().nonnegative(),
  byType: z.partialRecord(triageTypeSchema, z.number().int().nonnegative()),
}).strict()

/** The `qa_answer` result: one bounded reading of an answer run. */
export const answerRecordSchema = z.object({
  tool: z.literal(QA_ANSWER_TOOL_NAME),
  metaVersion: z.literal(TAOLU_QA_META_VERSION),
  engine: z.literal('local'),
  conclusion: bounded(WIRE_BOUNDS.message),
  limitations: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.lines),
  stats: answerStatsSchema,
  items: z.array(answerItemSchema).max(WIRE_BOUNDS.items),
  itemsTruncated: z.boolean(),
  fieldsTruncated: z.boolean(),
}).strict()

/** One retained triage item. */
export const triageItemSchema = z.object({
  id: bounded(WIRE_BOUNDS.id),
  rawQuestion: bounded(WIRE_BOUNDS.text),
  background: bounded(WIRE_BOUNDS.note),
  type: triageTypeSchema,
  nextAction: bounded(WIRE_BOUNDS.note),
  checklist: z.array(bounded(WIRE_BOUNDS.text)).max(WIRE_BOUNDS.lines),
  confidence: z.number(),
  g: z.object({
    riskLevel: riskLevelSchema,
    presupposedClaims: z.array(bounded(WIRE_BOUNDS.text)).max(WIRE_BOUNDS.lines),
    fragileSteps: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.lines),
    fallbackAdvice: z.array(bounded(WIRE_BOUNDS.text)).max(WIRE_BOUNDS.lines),
    clientMessage: bounded(WIRE_BOUNDS.text),
  }).strict().nullable(),
}).strict()

/** The `qa_triage` result: one bounded classification reading. */
export const triageRecordSchema = z.object({
  tool: z.literal(QA_TRIAGE_TOOL_NAME),
  metaVersion: z.literal(TAOLU_QA_META_VERSION),
  engine: z.literal('local'),
  conclusion: bounded(WIRE_BOUNDS.message),
  limitations: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.lines),
  items: z.array(triageItemSchema).max(WIRE_BOUNDS.items),
  itemsTruncated: z.boolean(),
  fieldsTruncated: z.boolean(),
}).strict()

/** The `qa_phenotype_source` result: one bounded PMID reading. */
export const phenotypeRecordSchema = z.object({
  tool: z.literal(QA_PHENOTYPE_SOURCE_TOOL_NAME),
  metaVersion: z.literal(TAOLU_QA_META_VERSION),
  engine: z.literal('local'),
  conclusion: bounded(WIRE_BOUNDS.message),
  limitations: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.lines),
  outcome: itemOutcomeSchema,
  phenotype: bounded(WIRE_BOUNDS.note).nullable(),
  pmids: z.array(bounded(WIRE_BOUNDS.id)).max(WIRE_BOUNDS.pmids),
  routeReason: bounded(WIRE_BOUNDS.note).nullable(),
  detail: z.object({
    total: z.number().int().nonnegative(),
    resolved: z.number().int().nonnegative(),
    ambiguous: z.number().int().nonnegative(),
    notFound: z.number().int().nonnegative(),
  }).strict(),
  fieldsTruncated: z.boolean(),
}).strict()

/** One retained approved knowledge entry, as the service's public projection carries it. */
export const knowledgeEntrySchema = z.object({
  id: bounded(WIRE_BOUNDS.id),
  track: trackSchema,
  questionType: bounded(WIRE_BOUNDS.note),
  rawQuestion: bounded(WIRE_BOUNDS.text),
  background: bounded(WIRE_BOUNDS.text),
  terms: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.nested),
  minScore: z.number().int().nonnegative(),
  approvedAnswer: bounded(WIRE_BOUNDS.text),
  applicability: bounded(WIRE_BOUNDS.text),
  boundaries: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.lines),
  sourceRefs: z.array(sourceRefSchema).max(WIRE_BOUNDS.nested),
  reviewer: bounded(WIRE_BOUNDS.note).nullable(),
  reviewedAt: bounded(WIRE_BOUNDS.timestamp).nullable(),
  revision: z.number().int().nonnegative(),
}).strict()

/** One retained approved knowledge entry. */
export type TaoluQaKnowledgeEntry = z.infer<typeof knowledgeEntrySchema>

/** The `qa_knowledge` result: one bounded audit reading of the approved entries. */
export const knowledgeRecordSchema = z.object({
  tool: z.literal(QA_KNOWLEDGE_TOOL_NAME),
  metaVersion: z.literal(TAOLU_QA_META_VERSION),
  engine: z.literal('local'),
  conclusion: bounded(WIRE_BOUNDS.message),
  limitations: z.array(bounded(WIRE_BOUNDS.note)).max(WIRE_BOUNDS.lines),
  revision: bounded(WIRE_BOUNDS.revision),
  entries: z.array(knowledgeEntrySchema).max(WIRE_BOUNDS.entries),
  entriesTruncated: z.boolean(),
  fieldsTruncated: z.boolean(),
}).strict()

/**
 * One retained result, discriminated by the tool that produced it. This is both
 * the tool's canonical value and the payload it persists on `tool/result.meta`:
 * one payload, one schema, one home for the reading.
 */
export const recordSchema = z.discriminatedUnion('tool', [
  answerRecordSchema,
  triageRecordSchema,
  phenotypeRecordSchema,
  knowledgeRecordSchema,
])

/** One retained result. */
export type TaoluQaRecord = z.infer<typeof recordSchema>

/** The `qa_answer` result. */
export type TaoluQaAnswerRecord = z.infer<typeof answerRecordSchema>

/** The `qa_triage` result. */
export type TaoluQaTriageRecord = z.infer<typeof triageRecordSchema>

/** The `qa_phenotype_source` result. */
export type TaoluQaPhenotypeRecord = z.infer<typeof phenotypeRecordSchema>

/** The `qa_knowledge` result. */
export type TaoluQaKnowledgeRecord = z.infer<typeof knowledgeRecordSchema>

/** A settled run's durable status; `running` exists only while a call awaits its result. */
export const durableStatusSchema = z.enum(['completed', 'failed', 'cancelled', 'running'])

/** The presented statuses; `interrupted` is a reading of `running`. */
export const presentedStatusSchema = z.enum(['completed', 'failed', 'cancelled', 'running', 'interrupted'])

/** One retained call and its settlement, as the durable record stores it. */
export const runSchema = z.object({
  callId: bounded(WIRE_BOUNDS.id),
  tool: z.enum(TAOLU_QA_TOOL_NAMES),
  input: z.object({ text: bounded(WIRE_BOUNDS.text) }).strict(),
  status: durableStatusSchema,
  startedAt: z.number(),
  completedAt: z.number().optional(),
  record: recordSchema.optional(),
  error: z.object({
    name: bounded(WIRE_BOUNDS.id).optional(),
    code: bounded(WIRE_BOUNDS.id),
    message: bounded(WIRE_BOUNDS.message),
  }).strict().optional(),
}).strict()

/** One retained call and its settlement. */
export type TaoluQaRun = z.infer<typeof runSchema>

/** One retained call as a client reads it, with its presented status. */
export const presentedRunSchema = runSchema.extend({ status: presentedStatusSchema })

/** One retained call as a client reads it. */
export type TaoluQaPresentedRun = z.infer<typeof presentedRunSchema>

/** The client value of the `taoluQa` projection key. */
export const projectionSchema = z.object({
  metaVersion: z.literal(TAOLU_QA_META_VERSION),
  latest: presentedRunSchema.nullable(),
  pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** The fold state of the `taoluQa` unit, validated before it seeds a fold. */
export const projectionStateSchema = z.object({
  latest: runSchema.nullable(),
  pendingCallIds: z.array(bounded(WIRE_BOUNDS.id)).max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** Validated shape of the persisted `tool/result.meta` payload. */
export const resultMetaSchema = recordSchema
