/**
 * The wire validation of one persisted literature record, and the protocol and
 * safety bounds every value crossing a durable or wire boundary is held to.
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
import { TAOLU_LIT_META_VERSION, TAOLU_LIT_TOOL_NAME } from './constants.ts'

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
  /** Characters in a PubMed search expression. */
  term: 4096,
  /** Characters in a request URL. */
  url: 2048,
  /** Characters in the source locator. */
  locator: 2048,
  /** Characters in an ISO-8601 timestamp or PubMed date text. */
  timestamp: 64,
  /** Characters in the request field. */
  requestField: 300,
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
  query: z.string().max(WIRE_BOUNDS.term),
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

/** The durable status of a run; `running` until a result lands, never `interrupted`. */
export const durableStatusSchema = z.enum(['completed', 'no_results', 'conditional', 'failed', 'cancelled', 'running'])

/** The presented statuses; `interrupted` is a reading of `running`. */
export const presentedStatusSchema = z.enum(['completed', 'no_results', 'conditional', 'failed', 'cancelled', 'running', 'interrupted'])

/**
 * One literature run as the durable record carries it.
 *
 * Every outcome-specific field is optional because one closed object covers all
 * of them: a failed or cancelled run carries none of the measurement fields,
 * and a conditional run carries the fields it actually reached.
 */
export const runSchema = z.object({
  callId: z.string().max(WIRE_BOUNDS.errorCode),
  input: z.object({ diseaseOrTopic: z.string().max(WIRE_BOUNDS.requestField) }).strict(),
  status: durableStatusSchema,
  startedAt: z.number(),
  completedAt: z.number().optional(),
  outcome: outcomeSchema.optional(),
  topic: z.string().max(WIRE_BOUNDS.requestField).optional(),
  query: z.string().max(WIRE_BOUNDS.term).optional(),
  volume: volumeSchema.optional(),
  duplicateCheck: duplicateCheckSchema.optional(),
  topArticles: z.array(articleSchema).max(WIRE_BOUNDS.topArticles).optional(),
  similarTopics: z.array(similarTopicSchema).max(WIRE_BOUNDS.similarTopics).optional(),
  source: sourceSchema.optional(),
  conclusion: z.string().max(WIRE_BOUNDS.errorMessage).optional(),
  limitations: z.array(z.string().max(WIRE_BOUNDS.errorMessage)).min(1).max(WIRE_BOUNDS.limitations).optional(),
  error: z.object({
    name: z.string().max(WIRE_BOUNDS.errorCode).optional(),
    code: z.string().max(WIRE_BOUNDS.errorCode),
    message: z.string().max(WIRE_BOUNDS.errorMessage),
  }).strict().optional(),
}).strict()

/** One literature run as a client reads it, with its presented status. */
export const presentedRunSchema = runSchema.extend({ status: presentedStatusSchema })

/** The client value of the `taoluLit` projection key. */
export const projectionSchema = z.object({
  tool: z.literal(TAOLU_LIT_TOOL_NAME),
  metaVersion: z.literal(TAOLU_LIT_META_VERSION),
  latest: presentedRunSchema.nullable(),
  pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** The fold state of the `taoluLit` unit, validated before it seeds a fold. */
export const projectionStateSchema = z.object({
  latest: runSchema.nullable(),
  pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** Validated shape of the persisted `tool/result.meta` payload. */
export const resultMetaSchema = z.object({
  tool: z.literal(TAOLU_LIT_TOOL_NAME),
  metaVersion: z.literal(TAOLU_LIT_META_VERSION),
  status: settledStatusSchema,
  outcome: outcomeSchema,
  topic: z.string().max(WIRE_BOUNDS.requestField),
  query: z.string().max(WIRE_BOUNDS.term),
  volume: volumeSchema,
  duplicateCheck: duplicateCheckSchema,
  topArticles: z.array(articleSchema).max(WIRE_BOUNDS.topArticles),
  similarTopics: z.array(similarTopicSchema).max(WIRE_BOUNDS.similarTopics),
  source: sourceSchema,
  conclusion: z.string().max(WIRE_BOUNDS.errorMessage),
  limitations: z.array(z.string().max(WIRE_BOUNDS.errorMessage)).min(1).max(WIRE_BOUNDS.limitations),
}).strict()
