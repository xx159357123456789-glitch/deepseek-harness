/**
 * The wire validation of one persisted TCGA record, and the protocol bounds
 * every value crossing a durable or wire boundary is held to.
 *
 * `tool/result.meta` and the projection's client value carry values that cross
 * a durable/wire boundary, where static typing proves nothing: the payload may
 * have been written by another build, and the projection serves it to a
 * browser. This module is the single home of those schemas and of the length
 * bounds they enforce.
 *
 * The record data schema is where the zero-patient-row rule lives on the wire:
 * a `.strict()` object whose four keys are the source's literals, so any extra
 * key — any patient-level field — fails validation. The arrays carry no entry
 * bound beyond the migrated `MAX_RECORDS` on `records`, because `sources`
 * mirrors the declared directory's own listing and a wire cap would change the
 * migrated truncation relation.
 * @module @deepseek-ai/dsh-tool-tcga/wire
 */

import { z } from 'zod'
import {
  AUTHORIZATION_STATEMENT,
  CLINICAL_FILE_KEY,
  CLINICAL_RECORD_ROWS_KEY,
  HARD_CODED_SHEET_NAME,
  MAX_RECORDS,
  PRIVACY_CLASSIFICATION_STATEMENT,
  TAOLU_TCGA_META_VERSION,
  TAOLU_TCGA_TOOL_NAME,
  TOPIC_MATCH_CODE_KEY,
  WORKSHEET_KEY,
} from './constants.ts'

/**
 * Protocol length bounds for every string this capability reads or writes
 * across a durable or wire boundary. These are not deployment tunables: a
 * durable payload is re-validated on every replay and a projection value is
 * served to a browser.
 */
export const WIRE_BOUNDS = {
  /** Characters in a queried topic. */
  topic: 512,
  /** Characters in one query term. */
  term: 256,
  /** Query terms one result may carry; the minimal alias table stays far below. */
  queryTerms: 32,
  /** Characters in a record id or title: `tcga-` plus a file name. */
  fileName: 512,
  /** Characters in a source locator path. */
  locator: 1024,
  /** Characters in an ISO-8601 timestamp. */
  timestamp: 64,
  /** Characters in a disease code or the topic-match label. */
  matchCode: 64,
  /** Characters in a conclusion or error message. */
  errorMessage: 2048,
  /** Characters in a statement carried with every result. */
  statement: 512,
  /** Characters in an error code or a tool callId. */
  errorCode: 64,
  /** Distinct callIds one fold state may remember as awaiting a result. */
  pendingCallIds: 32,
} as const

/** The fixed four-key record data object, closed and fully required. */
export const recordDataSchema = z.object({
  [CLINICAL_FILE_KEY]: z.string().min(1).max(WIRE_BOUNDS.fileName),
  [WORKSHEET_KEY]: z.literal(HARD_CODED_SHEET_NAME),
  [CLINICAL_RECORD_ROWS_KEY]: z.string().regex(/^\d+$/u),
  [TOPIC_MATCH_CODE_KEY]: z.string().min(1).max(WIRE_BOUNDS.matchCode),
}).strict()

/** One matched clinical file's record. */
export const recordSchema = z.object({
  id: z.string().min(1).max(WIRE_BOUNDS.fileName),
  title: z.string().min(1).max(WIRE_BOUNDS.fileName),
  data: recordDataSchema,
}).strict()

/** One matched clinical file's source line. */
export const sourceSchema = z.object({
  source: z.string().min(1).max(WIRE_BOUNDS.errorCode),
  locator: z.string().max(WIRE_BOUNDS.locator),
  versionAt: z.string().max(WIRE_BOUNDS.timestamp),
  observedMatchCount: z.number().int().nonnegative(),
}).strict()

/** A settled run that read the declared source. */
export const resultSchema = z.object({
  metaVersion: z.literal(TAOLU_TCGA_META_VERSION),
  tool: z.literal(TAOLU_TCGA_TOOL_NAME),
  topic: z.string().min(1).max(WIRE_BOUNDS.topic),
  queryTerms: z.array(z.string().min(1).max(WIRE_BOUNDS.term)).min(1).max(WIRE_BOUNDS.queryTerms),
  status: z.enum(['matched', 'no_match']),
  matchCount: z.number().int().nonnegative(),
  records: z.array(recordSchema).max(MAX_RECORDS),
  sources: z.array(sourceSchema),
  conclusion: z.string().min(1).max(WIRE_BOUNDS.errorMessage),
  authorization: z.string().min(1).max(WIRE_BOUNDS.statement),
  privacyClassification: z.string().min(1).max(WIRE_BOUNDS.statement),
}).strict()

/** A settled result. */
export type TaoluTcgaResultWire = z.infer<typeof resultSchema>

/** Validated shape of the persisted `tool/result.meta` payload. */
export const resultMetaSchema = resultSchema

/** The durable status of a run; `running` until a result lands. */
export const durableStatusSchema = z.enum(['matched', 'no_match', 'failed', 'cancelled', 'running'])

/** The presented statuses; `interrupted` is a reading of `running`. */
export const presentedStatusSchema = z.enum(['matched', 'no_match', 'failed', 'cancelled', 'running', 'interrupted'])

/**
 * One TCGA run as the durable record carries it.
 *
 * `result` and `outcome` are optional because one closed object covers all
 * states: a running or thrown-failure run carries neither.
 */
export const runSchema = z.object({
  callId: z.string().max(WIRE_BOUNDS.errorCode),
  input: z.object({
    topic: z.string().max(WIRE_BOUNDS.topic),
  }).strict(),
  status: durableStatusSchema,
  startedAt: z.number(),
  completedAt: z.number().optional(),
  outcome: z.enum(['matched', 'no_match']).optional(),
  result: resultSchema.optional(),
  error: z.object({
    name: z.string().max(WIRE_BOUNDS.errorCode).optional(),
    code: z.string().max(WIRE_BOUNDS.errorCode),
    message: z.string().max(WIRE_BOUNDS.errorMessage),
  }).strict().optional(),
}).strict()

/** One TCGA run as a client reads it, with its presented status. */
export const presentedRunSchema = runSchema.extend({ status: presentedStatusSchema })

/** The client value of the `taoluTcga` projection key. */
export const projectionSchema = z.object({
  tool: z.literal(TAOLU_TCGA_TOOL_NAME),
  metaVersion: z.literal(TAOLU_TCGA_META_VERSION),
  latest: presentedRunSchema.nullable(),
  pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** The fold state of the `taoluTcga` unit, validated before it seeds a fold. */
export const projectionStateSchema = z.object({
  latest: runSchema.nullable(),
  pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** The two statements, pinned for the specs that assert them verbatim. */
export const RESULT_STATEMENTS = {
  authorization: AUTHORIZATION_STATEMENT,
  privacyClassification: PRIVACY_CLASSIFICATION_STATEMENT,
} as const
