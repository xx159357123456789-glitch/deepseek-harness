/**
 * The wire validation of the literature records, and the protocol and safety
 * bounds every value crossing a durable or wire boundary is held to.
 *
 * `tool/result.meta` and the projection's client value carry values that cross
 * a durable/wire boundary, where static typing proves nothing: the payload may
 * have been written by another build, and the projection serves it to a
 * browser. This module is the single home of those schemas and of the ceilings
 * they enforce, so the producer, the reader, and the deployment configuration
 * all derive from one table.
 * @module @deepseek-ai/dsh-tool-literature/wire
 */

import { z } from 'zod'
import {
  TAOLU_LIT_DECOMPOSE_TOOL_NAME,
  TAOLU_LIT_EXECUTE_TOOL_NAME,
  TAOLU_LIT_EXPAND_TOOL_NAME,
  TAOLU_LIT_META_VERSION,
  TAOLU_LIT_TOOL_NAME,
} from './constants.ts'

/**
 * Protocol and safety upper bounds for every value and configuration field this
 * capability reads or writes.
 *
 * These are not deployment tunables. A durable payload is re-validated on every
 * replay and a projection value is served to a browser, so their size must be
 * bounded by the protocol rather than by whichever configuration produced the
 * value; and a configuration is a trusted input, not a proof, so a mistyped
 * bound must not become an unbounded allocation. A deployment configures its
 * own values inside these ceilings, and {@link import('./config.ts').assertConfigBounds}
 * rejects a configuration above one at activation.
 */
export const WIRE_BOUNDS = {
  /** Distinct callIds one fold state may remember as awaiting a result. */
  pendingCallIds: 32,
  /** Distinct limitations one run may report. */
  limitations: 16,
  /** Distinct candidate articles one run may report, and the configured ceiling. */
  topArticles: 10,
  /** Distinct similar topics one run may report, and the configured ceiling. */
  similarTopics: 3,
  /** Characters in a PMID. */
  pmid: 64,
  /** Characters in a retained article title. */
  title: 1024,
  /** Characters in a retained journal name. */
  journal: 512,
  /** Characters in a retained publication year. */
  year: 8,
  /**
   * Characters in one term slot, one expansion term, or one relayed proposal
   * field. A slot is a single searchable concept, never a whole expression, so
   * this bound is far below {@link WIRE_BOUNDS.query}.
   */
  term: 128,
  /**
   * Characters in the PubMed expression a caller confirmed. A hand-edited
   * expression is an authoritative input, so its bound is the protocol's rather
   * than a deployment's, and no configured field can move it.
   */
  query: 4096,
  /**
   * Characters in an expression this capability derives: a confirmed expression
   * followed by the fixed bibliometric conjunction. Derived expressions are
   * longer than their input, so they carry a bound of their own instead of
   * being held to {@link WIRE_BOUNDS.query}.
   */
  derivedQuery: 4608,
  /** Characters in a request URL. */
  url: 2048,
  /**
   * Characters in the source locator, which restates the request URL, the
   * expression that was sent, the publication-date range, and the retrieval
   * instant.
   */
  locator: 8192,
  /** Characters in an ISO-8601 timestamp or PubMed date text. */
  timestamp: 64,
  /** Characters in the topic a drafting call carries. */
  requestField: 300,
  /** Distinct term slots one draft or one plan may carry. */
  terms: 8,
  /** Distinct `omit` entries one plan may carry. */
  omitEntries: 32,
  /** Distinct synonyms, and distinct MeSH terms, one slot may propose. */
  proposalTerms: 8,
  /** Distinct expansion terms one slot may contribute to the expression. */
  slotExpansions: 24,
  /** Characters in an error code, a PMID, or a tool callId. */
  errorCode: 64,
  /** Characters in a failure or conclusion message. */
  errorMessage: 1024,
} as const

/**
 * Safety ceilings for the configuration fields whose value drives real work or
 * a real allocation. A deployment picks a value at or below its ceiling; the
 * ceiling exists so a mistyped field cannot become a multi-megabyte buffer, a
 * request that never returns, or a report wider than the durable schema below
 * accepts.
 */
export const CONFIG_CEILINGS = {
  /** Characters in the request text. */
  maxQueryChars: WIRE_BOUNDS.requestField,
  /** Cooperative timeout of one PubMed request, ms. */
  pubmedRequestTimeoutMs: 120_000,
  /** Candidate articles one run reads. */
  pubmedMaxTopArticles: WIRE_BOUNDS.topArticles,
  /** Similar topics one run measures. */
  pubmedMaxSimilarTopics: WIRE_BOUNDS.similarTopics,
  /** Characters retained from one article title. */
  pubmedMaxTitleChars: WIRE_BOUNDS.title,
  /** Characters retained from one journal name. */
  pubmedMaxSourceChars: WIRE_BOUNDS.journal,
  /** Characters read from one PubMed response body. */
  pubmedMaxResponseChars: 1024 * 1024,
} as const

/**
 * The PubMed request policy the reader reads, already validated at plugin
 * activation. Declared here beside the ceilings so the reader and the
 * configuration check describe one set of fields.
 */
export interface PubmedConfig {
  /** PubMed E-utilities base URL; the request paths are protocol-owned. */
  pubmedBaseUrl: string
  /** Optional NCBI API key; a rate-limit upgrade that is never persisted. */
  pubmedApiKey: string
  /** Cooperative timeout of one PubMed request, ms. */
  pubmedRequestTimeoutMs: number
  /** Automatic retries after a temporary PubMed failure. */
  pubmedMaxRetries: number
  /** Upper bound on candidate articles one run reads. */
  pubmedMaxTopArticles: number
  /** Upper bound on similar topics one run measures. */
  pubmedMaxSimilarTopics: number
  /** Upper bound on characters retained from one article title. */
  pubmedMaxTitleChars: number
  /** Upper bound on characters retained from one journal name. */
  pubmedMaxSourceChars: number
  /** Upper bound on characters read from one PubMed response body. */
  pubmedMaxResponseChars: number
}

/** The outcome of one settled run, as the durable record and the result state it. */
export const outcomeSchema = z.enum(['completed', 'no_results', 'conditional'])

/** The strength of the bibliometric coverage evidence one run reached. */
export const evidenceLevelSchema = z.enum([
  'no_coverage_found',
  'possible_coverage',
  'clear_coverage',
  'indeterminate',
])

/** The strength of the bibliometric coverage evidence one run reached. */
export type TaoluLitEvidenceLevel = z.infer<typeof evidenceLevelSchema>

/** One candidate article, as the run read it from PubMed. */
export const articleSchema = z.object({
  pmid: z.string().max(WIRE_BOUNDS.pmid),
  title: z.string().max(WIRE_BOUNDS.title),
  journal: z.string().max(WIRE_BOUNDS.journal).nullable(),
  year: z.string().max(WIRE_BOUNDS.year).nullable(),
}).strict()

/** One candidate article, as the run read it from PubMed. */
export type TaoluLitArticle = z.infer<typeof articleSchema>

/** One measured neighbouring topic and its bibliometric count. */
export const similarTopicSchema = z.object({
  topic: z.string().max(WIRE_BOUNDS.title),
  totalResults: z.number().int().nonnegative(),
  ratio: z.number().finite().nonnegative(),
}).strict()

/** One measured neighbouring topic and its bibliometric count. */
export type TaoluLitSimilarTopic = z.infer<typeof similarTopicSchema>

/** The article volume one run measured. */
export const volumeSchema = z.object({
  totalResults: z.number().int().nonnegative(),
  source: z.literal('pubmed'),
  retrievedAt: z.string().max(WIRE_BOUNDS.timestamp),
}).strict()

/** The article volume one run measured. */
export type TaoluLitVolume = z.infer<typeof volumeSchema>

/** The repetition pre-check one run reached. */
export const duplicateCheckSchema = z.object({
  query: z.string().max(WIRE_BOUNDS.derivedQuery),
  totalResults: z.number().int().nonnegative(),
  evidenceLevel: evidenceLevelSchema,
}).strict()

/** The repetition pre-check one run reached. */
export type TaoluLitDuplicateCheck = z.infer<typeof duplicateCheckSchema>

/** The source one run read from. */
export const sourceSchema = z.object({
  id: z.string().max(WIRE_BOUNDS.errorCode),
  locator: z.string().max(WIRE_BOUNDS.locator),
  version: z.number().int().positive(),
}).strict()

/** The source one run read from. */
export type TaoluLitSource = z.infer<typeof sourceSchema>

/** The outcome of one settled run. */
export type TaoluLitOutcome = z.infer<typeof outcomeSchema>

/** A settled outcome; `running` exists only while a call awaits its result. */
export const settledStatusSchema = z.enum(['completed', 'no_results', 'conditional', 'failed', 'cancelled'])

/** The durable status of a call; `running` until a result lands, never `interrupted`. */
export const durableStatusSchema = z.enum(['completed', 'no_results', 'conditional', 'failed', 'cancelled', 'running'])

/** The presented statuses; `interrupted` is a reading of `running`. */
export const presentedStatusSchema = z.enum(['completed', 'no_results', 'conditional', 'failed', 'cancelled', 'running', 'interrupted'])

/** The operator one plan places between two neighbouring term slots. */
export const relationSchema = z.enum(['AND', 'OR', 'NOT'])

/** The operator one plan places between two neighbouring term slots. */
export type TaoluLitRelation = z.infer<typeof relationSchema>

/**
 * One term slot as the expansion step relayed it: the subject text, and the
 * English proposal the model made for it. `translated`, `synonyms`, and
 * `meshTerms` are proposals, not orders — a curated entry for the subject text
 * replaces all three.
 */
export const planTermSchema = z.object({
  text: z.string().max(WIRE_BOUNDS.term),
  translated: z.string().max(WIRE_BOUNDS.term).optional(),
  synonyms: z.array(z.string().max(WIRE_BOUNDS.term)).max(WIRE_BOUNDS.proposalTerms).optional(),
  meshTerms: z.array(z.string().max(WIRE_BOUNDS.term)).max(WIRE_BOUNDS.proposalTerms).optional(),
}).strict()

/** One term slot as the expansion step relayed it. */
export type TaoluLitPlanTerm = z.infer<typeof planTermSchema>

/** One normalized draft: the topic, its term slots, and the operators between them. */
export const draftSchema = z.object({
  topic: z.string().max(WIRE_BOUNDS.requestField),
  terms: z.array(z.string().max(WIRE_BOUNDS.term)).min(1).max(WIRE_BOUNDS.terms),
  relations: z.array(relationSchema).max(WIRE_BOUNDS.terms - 1),
}).strict()

/** One normalized draft. */
export type TaoluLitDraft = z.infer<typeof draftSchema>

/** One term slot as the expansion step resolved it. */
export const planSlotSchema = z.object({
  /** The slot's subject text, as the caller relayed it. */
  term: z.string().max(WIRE_BOUNDS.term),
  /** The English concept this slot searches, or `null` when the capability has none. */
  translated: z.string().max(WIRE_BOUNDS.term).nullable(),
  /** Every term this slot contributes to the expression, in proposal order, after curation and `omit`. */
  expansions: z.array(z.string().max(WIRE_BOUNDS.term)).max(WIRE_BOUNDS.slotExpansions),
  /**
   * `unresolved` marks a slot whose expansions carry no English term. Such a
   * slot contributes nothing to the expression, and the Han text it was relayed
   * with is never sent to a source.
   */
  resolution: z.enum(['resolved', 'unresolved']),
}).strict()

/** One term slot as the expansion step resolved it. */
export type TaoluLitPlanSlot = z.infer<typeof planSlotSchema>

/** One expansion plan: every slot's resolved terms, and the expression they assemble. */
export const planSchema = z.object({
  topic: z.string().max(WIRE_BOUNDS.requestField),
  relations: z.array(relationSchema).max(WIRE_BOUNDS.terms - 1),
  slots: z.array(planSlotSchema).min(1).max(WIRE_BOUNDS.terms),
  /**
   * The assembled expression, or `null` when a slot is unresolved: an
   * expression that left such a slot out would state a boolean structure the
   * caller never asked for.
   */
  query: z.string().max(WIRE_BOUNDS.query).nullable(),
  /** The `omit` entries that matched no expansion term, in input order. */
  unmatchedOmit: z.array(z.string().max(WIRE_BOUNDS.term)).max(WIRE_BOUNDS.omitEntries),
}).strict()

/** One expansion plan. */
export type TaoluLitPlan = z.infer<typeof planSchema>

/** The invocation one execution call carried, as the durable `tool/call` arguments stated it. */
export const runInputSchema = z.object({
  /**
   * The topic the call is about: the execution call's `topic`, or the historical
   * single-tool call's `diseaseOrTopic`, which states the same fact.
   */
  topic: z.string().max(WIRE_BOUNDS.requestField),
  /** The expression the execution call confirmed; empty for the historical call, which derived one. */
  query: z.string().max(WIRE_BOUNDS.query),
  /** The English seed term the execution call scoped its candidate searches with; empty when it named none. */
  primaryTerm: z.string().max(WIRE_BOUNDS.term),
}).strict()

/** The invocation one execution call carried. */
export type TaoluLitRunInput = z.infer<typeof runInputSchema>

/** The arguments one drafting call carried, as the durable `tool/call` event stored them. */
export const draftArgsSchema = z.object({
  topic: z.string().max(WIRE_BOUNDS.requestField),
  terms: z.array(z.string().max(WIRE_BOUNDS.term)).max(WIRE_BOUNDS.terms),
  relations: z.array(relationSchema).max(WIRE_BOUNDS.terms),
}).strict()

/** The arguments one drafting call carried. */
export type TaoluLitDraftArgs = z.infer<typeof draftArgsSchema>

/** The arguments one expansion call carried, as the durable `tool/call` event stored them. */
export const planArgsSchema = z.object({
  topic: z.string().max(WIRE_BOUNDS.requestField),
  terms: z.array(planTermSchema).max(WIRE_BOUNDS.terms),
  relations: z.array(relationSchema).max(WIRE_BOUNDS.terms),
  omit: z.array(z.string().max(WIRE_BOUNDS.term)).max(WIRE_BOUNDS.omitEntries),
}).strict()

/** The arguments one expansion call carried. */
export type TaoluLitPlanArgs = z.infer<typeof planArgsSchema>

/** The durable failure identity of one call, or the one this fold recorded itself. */
export const stepErrorSchema = z.object({
  name: z.string().max(WIRE_BOUNDS.errorCode).optional(),
  code: z.string().max(WIRE_BOUNDS.errorCode),
  message: z.string().max(WIRE_BOUNDS.errorMessage),
}).strict()

/**
 * The lifecycle every folded call shares: its durable identity, its status, the
 * two Session times that bound it, and the failure that replaced its record.
 */
export const stepSchema = z.object({
  callId: z.string().max(WIRE_BOUNDS.errorCode),
  status: durableStatusSchema,
  startedAt: z.number(),
  completedAt: z.number().optional(),
  error: stepErrorSchema.optional(),
}).strict()

/** One durable literature run as the fold stores it. */
export const runSchema = stepSchema.extend({
  tool: z.enum([TAOLU_LIT_EXECUTE_TOOL_NAME, TAOLU_LIT_TOOL_NAME]),
  input: runInputSchema,
  outcome: outcomeSchema.optional(),
  topic: z.string().max(WIRE_BOUNDS.requestField).optional(),
  query: z.string().max(WIRE_BOUNDS.query).optional(),
  volume: volumeSchema.optional(),
  duplicateCheck: duplicateCheckSchema.optional(),
  topArticles: z.array(articleSchema).max(WIRE_BOUNDS.topArticles).optional(),
  similarTopics: z.array(similarTopicSchema).max(WIRE_BOUNDS.similarTopics).optional(),
  source: sourceSchema.optional(),
  conclusion: z.string().max(WIRE_BOUNDS.errorMessage).optional(),
  limitations: z.array(z.string().max(WIRE_BOUNDS.errorMessage)).min(1).max(WIRE_BOUNDS.limitations).optional(),
}).strict()

/** One drafting call as the fold stores it. */
export const draftRecordSchema = stepSchema.extend({
  tool: z.literal(TAOLU_LIT_DECOMPOSE_TOOL_NAME),
  input: draftArgsSchema,
  /** The normalized draft this step recorded; absent while the call runs and after a refusal. */
  draft: draftSchema.optional(),
}).strict()

/** One expansion call as the fold stores it. */
export const planRecordSchema = stepSchema.extend({
  tool: z.literal(TAOLU_LIT_EXPAND_TOOL_NAME),
  input: planArgsSchema,
  /** The expansion this step produced; absent while the call runs and after a refusal. */
  plan: planSchema.optional(),
}).strict()

/** One literature run as a client reads it, with its presented status. */
export const presentedRunSchema = runSchema.extend({ status: presentedStatusSchema })

/** The client value of the `taoluLit` projection key. */
export const projectionSchema = z.object({
  metaVersion: z.literal(TAOLU_LIT_META_VERSION),
  draft: draftRecordSchema.nullable(),
  plan: planRecordSchema.nullable(),
  run: presentedRunSchema.nullable(),
  pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** The fold state of the `taoluLit` unit, validated before it seeds a fold. */
export const projectionStateSchema = z.object({
  draft: draftRecordSchema.nullable(),
  plan: planRecordSchema.nullable(),
  run: runSchema.nullable(),
  pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** The `tool/result.meta` payload of one drafting call. */
export const draftMetaSchema = z.object({
  tool: z.literal(TAOLU_LIT_DECOMPOSE_TOOL_NAME),
  metaVersion: z.literal(TAOLU_LIT_META_VERSION),
  draft: draftSchema,
}).strict()

/** The `tool/result.meta` payload of one drafting call. */
export type TaoluLitDraftMeta = z.infer<typeof draftMetaSchema>

/** The `tool/result.meta` payload of one expansion call. */
export const planMetaSchema = z.object({
  tool: z.literal(TAOLU_LIT_EXPAND_TOOL_NAME),
  metaVersion: z.literal(TAOLU_LIT_META_VERSION),
  plan: planSchema,
}).strict()

/** The `tool/result.meta` payload of one expansion call. */
export type TaoluLitPlanMeta = z.infer<typeof planMetaSchema>

/**
 * Validated shape of the persisted `tool/result.meta` payload of one execution
 * call. The historical tool name is admitted beside the current one so a run
 * recorded by an earlier build still reads back with every field it carried.
 */
export const resultMetaSchema = z.object({
  tool: z.enum([TAOLU_LIT_EXECUTE_TOOL_NAME, TAOLU_LIT_TOOL_NAME]),
  metaVersion: z.literal(TAOLU_LIT_META_VERSION),
  status: settledStatusSchema,
  outcome: outcomeSchema,
  topic: z.string().max(WIRE_BOUNDS.requestField),
  query: z.string().max(WIRE_BOUNDS.query),
  volume: volumeSchema,
  duplicateCheck: duplicateCheckSchema,
  topArticles: z.array(articleSchema).max(WIRE_BOUNDS.topArticles),
  similarTopics: z.array(similarTopicSchema).max(WIRE_BOUNDS.similarTopics),
  source: sourceSchema,
  conclusion: z.string().max(WIRE_BOUNDS.errorMessage),
  limitations: z.array(z.string().max(WIRE_BOUNDS.errorMessage)).min(1).max(WIRE_BOUNDS.limitations),
}).strict()
