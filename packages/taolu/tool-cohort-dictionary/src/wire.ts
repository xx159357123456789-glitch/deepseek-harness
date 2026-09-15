/**
 * The wire validation of one persisted cohort-dictionary record, and the
 * protocol and safety bounds every value crossing a durable or wire boundary
 * is held to.
 *
 * `tool/result.meta` and the projection's client value carry values that cross
 * a durable/wire boundary, where static typing proves nothing: the payload may
 * have been written by another build, and the projection serves it to a
 * browser. This module is the single home of those schemas and of the ceilings
 * they enforce, so the producer, the reader, and the deployment configuration
 * all derive from one table.
 * @module @deepseek-ai/dsh-tool-cohort-dictionary/wire
 */

import { z } from 'zod'
import { TAOLU_COHORT_META_VERSION, TAOLU_COHORT_TOOL_NAME } from './constants.ts'

/**
 * Protocol and safety upper bounds for every value and configuration field
 * this capability reads or writes.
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
  /** Reported hits one run may carry, and the configured match ceiling. */
  matches: 64,
  /** Distinct limitations one run may report. */
  limitations: 16,
  /** Dictionary reads one run reports; this capability reads exactly two. */
  sources: 2,
  /** Characters in a dictionary file name. */
  file: 256,
  /** Characters in a lowercase hexadecimal SHA-256 digest. */
  sha256: 64,
  /** Characters in a dictionary variable name. */
  variable: 128,
  /** Characters in a dictionary variable meaning. */
  meaning: 512,
  /** Characters in a queue identifier. */
  queue: 16,
  /** Characters in a text-encoding identifier. */
  encoding: 16,
  /** Characters in a request field, and the configured request ceiling. */
  requestField: 512,
  /** Characters in an error code or tool callId. */
  errorCode: 64,
  /** Characters in an error, failure, or conclusion message. */
  errorMessage: 2048,
  /** Characters in an ISO-8601 timestamp. */
  timestamp: 64,
} as const

/**
 * Safety ceilings for configuration fields whose value drives real work or a
 * real allocation. A deployment picks a value at or below its ceiling; the
 * ceiling exists so a mistyped field cannot become a multi-gigabyte buffer or
 * an unbounded scan.
 */
export const CONFIG_CEILINGS = {
  /** Bytes read from one configured dictionary file. */
  maxFileBytes: 64 * 1024 * 1024,
  /** Variable entries retained from one dictionary. */
  maxRecords: 100_000,
  /** Characters in the request text. */
  maxQueryChars: WIRE_BOUNDS.requestField,
  /** Hits one run may report. */
  maxMatches: WIRE_BOUNDS.matches,
} as const

/** A bounded string schema at one protocol bound. */
function boundedString(max: number): z.ZodString {
  return z.string().max(max)
}

/** The two cohorts this capability covers; one dictionary per queue. */
export const queueSchema = z.enum(['CHARLS', 'CLHLS'])

/** The two cohorts this capability covers; one dictionary per queue. */
export type TaoluCohortQueue = z.infer<typeof queueSchema>

/** The text decoding one dictionary read applied to the file's bytes. */
export const encodingSchema = z.enum(['gbk', 'utf-8'])

/** The text decoding one dictionary read applied to the file's bytes. */
export type TaoluCohortEncoding = z.infer<typeof encodingSchema>

/**
 * One dictionary read's identity and count report: which file, which bytes
 * (SHA-256, size, modification time), which decoding, and how many variable
 * entries it holds. The configured path never leaves the Host; `file` is the
 * base name only.
 */
export interface TaoluCohortSource {
  queue: TaoluCohortQueue
  file: string
  sha256: string
  byteSize: number
  encoding: TaoluCohortEncoding
  modifiedAt: string
  records: number
  /** True when the dictionary declares more entries than the configured record bound retained. */
  recordsTruncated: boolean
}

/** Validates one dictionary read's identity and count report. */
export const sourceSchema: z.ZodType<TaoluCohortSource> = z.object({
  queue: queueSchema,
  file: boundedString(WIRE_BOUNDS.file),
  sha256: boundedString(WIRE_BOUNDS.sha256),
  byteSize: z.number().int().nonnegative(),
  encoding: encodingSchema,
  modifiedAt: boundedString(WIRE_BOUNDS.timestamp),
  records: z.number().int().nonnegative(),
  recordsTruncated: z.boolean(),
}).strict()

/**
 * One dictionary hit: the matched variable, its queue, and the provenance a
 * reader needs to find it again in the source file.
 */
export interface TaoluCohortHit {
  queue: TaoluCohortQueue
  variable: string
  meaning: string
  file: string
  sha256: string
  rowNumber: number
}

/** Validates one dictionary hit. */
export const hitSchema: z.ZodType<TaoluCohortHit> = z.object({
  queue: queueSchema,
  variable: boundedString(WIRE_BOUNDS.variable),
  meaning: boundedString(WIRE_BOUNDS.meaning),
  file: boundedString(WIRE_BOUNDS.file),
  sha256: boundedString(WIRE_BOUNDS.sha256),
  rowNumber: z.number().int().positive(),
}).strict()

/** A settled status; `running` exists only while a call awaits its result. */
export const settledStatusSchema = z.enum(['completed', 'no_match', 'failed', 'cancelled'])

/** The durable status of a run; `running` until a result lands, never `interrupted`. */
export const durableStatusSchema = z.enum(['completed', 'no_match', 'failed', 'cancelled', 'running'])

/** The presented statuses; `interrupted` is a reading of `running`. */
export const presentedStatusSchema = z.enum(['completed', 'no_match', 'failed', 'cancelled', 'running', 'interrupted'])

/** One cohort dictionary search run as the durable record carries it. */
export const runSchema = z.object({
  callId: boundedString(WIRE_BOUNDS.errorCode),
  input: z.object({ keyword: boundedString(WIRE_BOUNDS.requestField) }).strict(),
  status: durableStatusSchema,
  startedAt: z.number(),
  completedAt: z.number().optional(),
  conclusion: boundedString(WIRE_BOUNDS.errorMessage).optional(),
  limitations: z.array(boundedString(WIRE_BOUNDS.errorMessage)).max(WIRE_BOUNDS.limitations).optional(),
  hits: z.array(hitSchema).max(WIRE_BOUNDS.matches).optional(),
  sources: z.array(sourceSchema).length(WIRE_BOUNDS.sources).optional(),
  totalMatches: z.number().int().nonnegative().optional(),
  truncated: z.boolean().optional(),
  error: z.object({
    name: boundedString(WIRE_BOUNDS.errorCode).optional(),
    code: boundedString(WIRE_BOUNDS.errorCode),
    message: boundedString(WIRE_BOUNDS.errorMessage),
  }).strict().optional(),
}).strict()

/** One cohort dictionary search run as a client reads it, with its presented status. */
export const presentedRunSchema = runSchema.extend({ status: presentedStatusSchema })

/** The client value of the `taoluCohortDictionary` projection key. */
export const projectionSchema = z.object({
  tool: z.literal(TAOLU_COHORT_TOOL_NAME),
  metaVersion: z.literal(TAOLU_COHORT_META_VERSION),
  latest: presentedRunSchema.nullable(),
  pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** The fold state of the `taoluCohortDictionary` unit, validated before it seeds a fold. */
export const projectionStateSchema = z.object({
  latest: runSchema.nullable(),
  pendingCallIds: z.array(boundedString(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** Validated shape of the persisted `tool/result.meta` payload. */
export const resultMetaSchema = z.object({
  tool: z.literal(TAOLU_COHORT_TOOL_NAME),
  metaVersion: z.literal(TAOLU_COHORT_META_VERSION),
  status: settledStatusSchema,
  conclusion: boundedString(WIRE_BOUNDS.errorMessage),
  limitations: z.array(boundedString(WIRE_BOUNDS.errorMessage)).max(WIRE_BOUNDS.limitations),
  hits: z.array(hitSchema).max(WIRE_BOUNDS.matches).optional(),
  sources: z.array(sourceSchema).length(WIRE_BOUNDS.sources),
  totalMatches: z.number().int().nonnegative(),
  truncated: z.boolean(),
}).strict()
