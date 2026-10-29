/**
 * The wire validation of one persisted NHANES-dictionary record, and the
 * protocol and safety bounds every value crossing a durable or wire boundary
 * is held to.
 *
 * `tool/result.meta` and the projection's client value carry values that cross
 * a durable/wire boundary, where static typing proves nothing: the payload may
 * have been written by another build, and the projection serves it to a
 * browser. This module is the single home of those schemas and of the ceilings
 * they enforce, so the producer, the reader, and the deployment configuration
 * all derive from one table.
 * @module @deepseek-ai/dsh-tool-nhanes-dictionary/wire
 */

import { z } from 'zod'
import { TAOLU_NHANES_META_VERSION, TAOLU_NHANES_TOOL_NAME } from './constants.ts'

/**
 * Protocol and safety upper bounds for every value and configuration field
 * this capability reads or writes. These are not deployment tunables: a
 * durable payload is re-validated on every replay and a projection value is
 * served to a browser, so their size is bounded by the protocol rather than by
 * whichever configuration produced the value.
 */
export const WIRE_BOUNDS = {
  /** Distinct callIds one fold state may remember as awaiting a result. */
  pendingCallIds: 32,
  /** Reported match rows one run may carry, and the configured match ceiling. */
  matches: 500,
  /** Distinct limitations one run may report. */
  limitations: 16,
  /** Fields the dictionary loader requires; exactly the seven known ones. */
  dictionaryFields: 7,
  /** Characters in a dictionary file name. */
  file: 256,
  /** Characters in a lowercase hexadecimal SHA-256 digest. */
  sha256: 64,
  /** Characters in one bounded match field; the configured per-field ceiling. */
  fieldChars: 4096,
  /** Characters in a request field, and the configured request ceiling. */
  requestField: 512,
  /** Characters in an error code or tool callId. */
  errorCode: 64,
  /** Characters in an error, failure, or conclusion message. */
  errorMessage: 2048,
} as const

/**
 * Safety ceilings for configuration fields whose value drives real work or a
 * real allocation. They mirror the gateway's own `nhanes` bound block, so a
 * local deployment and the gateway it fronts hold the same ceilings.
 */
export const CONFIG_CEILINGS = {
  /** Bytes read from the configured dictionary file. */
  maxFileBytes: 64 * 1024 * 1024,
  /** Records the dictionary may carry. */
  maxRecords: 200_000,
  /** Characters in the request text. */
  maxQueryChars: WIRE_BOUNDS.requestField,
  /** Match rows one run may report. */
  maxMatches: WIRE_BOUNDS.matches,
  /** Characters retained from one field of one match row. */
  maxFieldChars: WIRE_BOUNDS.fieldChars,
} as const

/** A bounded string schema at one protocol bound. */
function boundedString(max: number): z.ZodString {
  return z.string().max(max)
}

/** One matched record as the durable record carries it, every field bounded. */
export const matchSchema = z.object({
  variableName: boundedString(WIRE_BOUNDS.fieldChars),
  category: boundedString(WIRE_BOUNDS.fieldChars),
  module: boundedString(WIRE_BOUNDS.fieldChars),
  summaryEn: boundedString(WIRE_BOUNDS.fieldChars),
  descriptionZh: boundedString(WIRE_BOUNDS.fieldChars),
  descriptionEn: boundedString(WIRE_BOUNDS.fieldChars),
  population: boundedString(WIRE_BOUNDS.fieldChars),
  truncatedFields: z.array(boundedString(WIRE_BOUNDS.fieldChars)),
}).strict()

/** One matched record as the durable record carries it, every field bounded. */
export type TaoluNhanesMatchRow = z.infer<typeof matchSchema>

/** Identity of the dictionary file one lookup read. */
export const dictionarySourceSchema = z.object({
  fileName: boundedString(WIRE_BOUNDS.file),
  sha256: boundedString(WIRE_BOUNDS.sha256),
  bytes: z.number().int().nonnegative(),
  readMs: z.number().int().nonnegative(),
}).strict()

/** The structure the dictionary loader measured from the file itself. */
export const dictionarySchema = z.object({
  fields: z.array(boundedString(WIRE_BOUNDS.fieldChars)).length(WIRE_BOUNDS.dictionaryFields),
  recordCount: z.number().int().nonnegative(),
  distinctVariableNames: z.number().int().nonnegative(),
  moduleCount: z.number().int().nonnegative(),
  source: dictionarySourceSchema,
}).strict()

/** The measured dictionary structure, as the wire validation carries it. */
export type TaoluNhanesDictionaryWire = z.infer<typeof dictionarySchema>

/** A settled status; `running` exists only while a call awaits its result. */
export const settledStatusSchema = z.enum(['completed', 'no_match', 'failed', 'cancelled'])

/** The durable status of a run; `running` until a result lands, never `interrupted`. */
export const durableStatusSchema = z.enum(['completed', 'no_match', 'failed', 'cancelled', 'running'])

/** The presented statuses; `interrupted` is a reading of `running`. */
export const presentedStatusSchema = z.enum(['completed', 'no_match', 'failed', 'cancelled', 'running', 'interrupted'])

/** One NHANES dictionary lookup run as the durable record carries it. */
export const runSchema = z.object({
  callId: boundedString(WIRE_BOUNDS.errorCode),
  input: z.object({ keyword: boundedString(WIRE_BOUNDS.requestField) }).strict(),
  status: durableStatusSchema,
  startedAt: z.number(),
  completedAt: z.number().optional(),
  conclusion: boundedString(WIRE_BOUNDS.errorMessage).optional(),
  limitations: z.array(boundedString(WIRE_BOUNDS.errorMessage)).max(WIRE_BOUNDS.limitations).optional(),
  matches: z.array(matchSchema).max(WIRE_BOUNDS.matches).optional(),
  matchCount: z.number().int().nonnegative().optional(),
  matchesTruncated: z.boolean().optional(),
  dictionaryFields: z.array(boundedString(WIRE_BOUNDS.fieldChars)).max(WIRE_BOUNDS.dictionaryFields).optional(),
  dictionary: dictionarySchema.optional(),
  error: z.object({
    name: boundedString(WIRE_BOUNDS.errorCode).optional(),
    code: boundedString(WIRE_BOUNDS.errorCode),
    message: boundedString(WIRE_BOUNDS.errorMessage),
  }).strict().optional(),
}).strict()

/** One run as a client reads it, with its presented status. */
export const presentedRunSchema = runSchema.extend({ status: presentedStatusSchema })

/** The client value of the `taoluNhanesDictionary` projection key. */
export const projectionSchema = z.object({
  tool: z.literal(TAOLU_NHANES_TOOL_NAME),
  metaVersion: z.literal(TAOLU_NHANES_META_VERSION),
  latest: presentedRunSchema.nullable(),
  pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** The fold state of the `taoluNhanesDictionary` unit, validated before it seeds a fold. */
export const projectionStateSchema = z.object({
  latest: runSchema.nullable(),
  pendingCallIds: z.array(boundedString(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** Validated shape of the persisted `tool/result.meta` payload. */
export const resultMetaSchema = z.object({
  tool: z.literal(TAOLU_NHANES_TOOL_NAME),
  metaVersion: z.literal(TAOLU_NHANES_META_VERSION),
  status: settledStatusSchema.exclude(['failed', 'cancelled']),
  conclusion: boundedString(WIRE_BOUNDS.errorMessage),
  limitations: z.array(boundedString(WIRE_BOUNDS.errorMessage)).max(WIRE_BOUNDS.limitations),
  matches: z.array(matchSchema).max(WIRE_BOUNDS.matches).optional(),
  matchCount: z.number().int().nonnegative(),
  matchesTruncated: z.boolean(),
  dictionaryFields: z.array(boundedString(WIRE_BOUNDS.fieldChars)).max(WIRE_BOUNDS.dictionaryFields),
  dictionary: dictionarySchema,
}).strict()
