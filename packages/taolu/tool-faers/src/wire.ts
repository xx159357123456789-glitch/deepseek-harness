/**
 * The protocol and safety bounds every value this capability reads, retains,
 * or configures is held to.
 *
 * These are not deployment tunables. A durable record is re-validated on every
 * replay and served to clients, so its size is bounded by this protocol rather
 * than by whichever configuration produced the value. A deployment picks
 * values inside these ceilings; {@link import('./config.ts').assertConfigBounds}
 * rejects a configuration above one at activation.
 *
 * Two bounds are pinned to the upstream pure logic this package adapts: one
 * keyword is at most 500 characters and one facet family holds at most 50
 * values, the same ceilings `faers-drug-search.ts` and
 * `faers-report-exploration.ts` enforced upstream.
 * @module @deepseek-ai/dsh-tool-faers/wire
 */

import { z } from 'zod'
import { FAERS_ENGINE, FAERS_META_VERSION, FAERS_MODES, FAERS_TOOL_NAME } from './constants.ts'
import type { FaersReportBucket } from './faers-report-exploration.ts'
import type { FaersSection, FaersSignalPrecheckRecord, FaersSourceSnapshot } from './types.ts'

/** Protocol and safety upper bounds for every value crossing a boundary. */
export const WIRE_BOUNDS = {
  /** Characters in one search keyword: the upstream keyword bound. */
  keyword: 500,
  /** Characters in one source snapshot field: the upstream safe-text bound. */
  snapshotText: 2_000,
  /** Buckets one facet family may carry: the upstream facet ceiling. */
  facetValues: 50,
  /** Characters in one facet label. */
  label: 500,
  /** Values one filter array may carry. */
  filterValues: 32,
  /** Characters in one filter value. */
  filterValue: 200,
  /** Facet families one record may carry. */
  sections: 4,
  /** Characters in one conclusion. */
  conclusion: 2_048,
  /** Limitation lines one record may carry. */
  limitationLines: 4,
  /** Characters in one limitation line. */
  limitation: 512,
  /** Columns one query result may declare. */
  columns: 8,
  /** Characters retained from the server's reported version string. */
  serverVersion: 128,
  /** Characters in one retrieval timestamp. */
  timestamp: 64,
  /** Characters in one error code. */
  errorCode: 64,
  /** Characters in one failure message. */
  errorMessage: 1024,
  /** Distinct callIds one fold state may remember as awaiting a result. */
  pendingCallIds: 32,
} as const

/**
 * Safety ceilings for the configurable bounds. A deployment picks a value at
 * or below its ceiling; the ceiling exists so a mistyped field cannot turn one
 * call into an unbounded scan or a multi-megabyte tool result.
 *
 * The timeout ceiling is measured, not aspirational: against the deployment's
 * FAERS PostgreSQL, one common-drug `drug` mode call (count + PT + SOC facets)
 * runs about 100 s end to end, so the ceiling leaves threefold headroom over
 * that measurement.
 */
export const CONFIG_CEILINGS = {
  /**
   * Rows one facet query may return. This is the wire's per-family facet bound:
   * a wider configured limit produces readings the record validation refuses,
   * so the ceiling caps it rather than pretending the payload is writable.
   */
  maxRows: WIRE_BOUNDS.facetValues,
  /** Characters in one keyword, at the upstream keyword bound. */
  maxQueryChars: WIRE_BOUNDS.keyword,
  /** Milliseconds one call may run, covering connect, auth, and every query. */
  requestTimeoutMs: 300_000,
} as const

/** The deadline reason code, so a timeout is distinguishable from caller cancellation. */
export const FAERS_TIMEOUT_CODE = 'FAERS_REQUEST_TIMEOUT'

/** The `application_name` the wire client announces to the server. */
export const FAERS_APPLICATION_NAME = 'taolu-faers'

/** The source identity one record carries. */
export const faersSourceSchema: z.ZodType<FaersSourceSnapshot> = z.object({
  id: z.string().max(WIRE_BOUNDS.snapshotText),
  locator: z.string().max(WIRE_BOUNDS.snapshotText),
  version: z.string().max(WIRE_BOUNDS.snapshotText),
}).strict()

/** The wire reader for one run's filters echo: bounded, every field optional. */
export const faersFiltersSchema = z.object({
  sex: z.enum(['Female', 'Male']).optional(),
  ageMin: z.number().int().min(0).max(120).optional(),
  ageMax: z.number().int().min(0).max(120).optional(),
  years: z.array(z.string().min(1).max(WIRE_BOUNDS.filterValue)).max(WIRE_BOUNDS.filterValues).optional(),
  countries: z.array(z.string().min(1).max(WIRE_BOUNDS.filterValue)).max(WIRE_BOUNDS.filterValues).optional(),
  routes: z.array(z.string().min(1).max(WIRE_BOUNDS.filterValue)).max(WIRE_BOUNDS.filterValues).optional(),
  doseForms: z.array(z.string().min(1).max(WIRE_BOUNDS.filterValue)).max(WIRE_BOUNDS.filterValues).optional(),
  indication: z.string().min(1).max(WIRE_BOUNDS.keyword).optional(),
}).strict()

/** One facet family's bucket: the label and the report count it matched. */
export const faersBucketSchema: z.ZodType<FaersReportBucket> = z.object({
  label: z.string().min(1).max(WIRE_BOUNDS.label),
  reportCount: z.number().int().nonnegative(),
}).strict()

/** One facet family of a reading. */
export const faersSectionSchema: z.ZodType<FaersSection> = z.object({
  kind: z.enum(['reaction_soc', 'reaction_pt', 'indication', 'drug']),
  buckets: z.array(faersBucketSchema).max(WIRE_BOUNDS.facetValues),
}).strict()

/**
 * The record one settled call persists on `tool/result.meta`, and the value
 * the `taoluFaers` Session projection folds.
 *
 * `limitations` is never empty: every reading states the report-count
 * disclaimer beside its own limits.
 */
export const faersRecordSchema: z.ZodType<FaersSignalPrecheckRecord> = z.object({
  tool: z.literal(FAERS_TOOL_NAME),
  metaVersion: z.literal(FAERS_META_VERSION),
  engine: z.literal(FAERS_ENGINE),
  mode: z.enum(FAERS_MODES),
  query: z.string().min(1).max(WIRE_BOUNDS.keyword),
  outcome: z.enum(['completed', 'no_match']),
  matchedReportCount: z.number().int().nonnegative().nullable(),
  sections: z.array(faersSectionSchema).max(WIRE_BOUNDS.sections),
  source: faersSourceSchema,
  retrievedAt: z.string().min(1).max(WIRE_BOUNDS.timestamp),
  conclusion: z.string().min(1).max(WIRE_BOUNDS.conclusion),
  limitations: z.array(z.string().min(1).max(WIRE_BOUNDS.limitation)).min(1).max(WIRE_BOUNDS.limitationLines),
  provenance: z.object({
    sourceId: z.string().max(WIRE_BOUNDS.snapshotText),
    query: z.string().min(1).max(WIRE_BOUNDS.keyword),
    queriedAt: z.string().min(1).max(WIRE_BOUNDS.timestamp),
    dataVersion: z.string().max(WIRE_BOUNDS.serverVersion),
    toolName: z.string().min(1).max(WIRE_BOUNDS.snapshotText),
  }).strict(),
}).strict()

/**
 * Narrow a durable `tool/result.meta` value to this package's record.
 *
 * This is the durable/wire reader, and it is stricter than the display-only
 * `faersMetaFromResult` in `./tool`: the projection serves this value to a
 * browser, where a payload written by another build must be refused rather
 * than presented. Malformed, foreign, or over-bound values return `undefined`.
 * @param meta - the opaque durable metadata value.
 * @returns the validated record, or `undefined` when it is not one.
 */
export function faersResultMeta(meta: unknown): FaersSignalPrecheckRecord | undefined {
  const parsed = faersRecordSchema.safeParse(meta)
  return parsed.success ? parsed.data : undefined
}

/** The durable status of a run; `running` until a result lands. */
export const durableStatusSchema = z.enum(['completed', 'no_match', 'failed', 'cancelled', 'running'])

/** The presented statuses; `interrupted` is a reading of `running`. */
export const presentedStatusSchema = z.enum(['completed', 'no_match', 'failed', 'cancelled', 'running', 'interrupted'])

/**
 * One FAERS run as the durable record carries it.
 *
 * `result` is optional because one closed object covers all states: a running
 * or thrown-failure run carries none.
 */
export const runSchema = z.object({
  callId: z.string().max(WIRE_BOUNDS.errorCode),
  input: z.object({
    mode: z.string().max(WIRE_BOUNDS.label),
    query: z.string().max(WIRE_BOUNDS.keyword),
    // The filters a drug-mode call carried; absent on older records and on
    // calls that set none. The result record itself is unchanged by them.
    filters: faersFiltersSchema.optional(),
  }).strict(),
  status: durableStatusSchema,
  startedAt: z.number(),
  completedAt: z.number().optional(),
  result: faersRecordSchema.optional(),
  error: z.object({
    name: z.string().max(WIRE_BOUNDS.errorCode).optional(),
    code: z.string().max(WIRE_BOUNDS.errorCode),
    message: z.string().max(WIRE_BOUNDS.errorMessage),
  }).strict().optional(),
}).strict()

/** One FAERS run as a client reads it, with its presented status. */
export const presentedRunSchema = runSchema.extend({ status: presentedStatusSchema })

/** The client value of the `taoluFaers` projection key. */
export const projectionSchema = z.object({
  tool: z.literal(FAERS_TOOL_NAME),
  metaVersion: z.literal(FAERS_META_VERSION),
  latest: presentedRunSchema.nullable(),
  pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** The fold state of the `taoluFaers` unit, validated before it seeds a fold. */
export const projectionStateSchema = z.object({
  latest: runSchema.nullable(),
  pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()
