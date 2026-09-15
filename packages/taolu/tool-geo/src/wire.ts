/**
 * The wire validation of one persisted GEO record, and the protocol and
 * safety bounds every value crossing a durable or wire boundary is held to.
 *
 * `tool/result.meta` and the projection's client value carry values that cross
 * a durable/wire boundary, where static typing proves nothing: the payload may
 * have been written by another build, and the projection serves it to a
 * browser. This module is the single home of those schemas and of the ceilings
 * they enforce. The two sample maps are bounded here by a `refine`, because a
 * JSON record schema cannot state an entry-count bound.
 * @module @deepseek-ai/dsh-tool-geo/wire
 */

import { z } from 'zod'
import { TAOLU_GEO_META_VERSION, TAOLU_GEO_TOOL_NAME } from './constants.ts'

/**
 * Protocol and safety upper bounds for every value this capability reads or
 * writes across a durable or wire boundary. These are not deployment
 * tunables: a durable payload is re-validated on every replay and a projection
 * value is served to a browser, so their size must be bounded by the protocol.
 */
export const WIRE_BOUNDS = {
  /** Characters in a series accession. */
  gseId: 16,
  /** Characters in a platform accession. */
  gplId: 16,
  /** Characters in a grouping key or group label. */
  groupLabel: 512,
  /** Characters in a retained sample title. */
  title: 1024,
  /** Characters in a retained sample source name. */
  sourceName: 512,
  /** Sample entries one mapped result may carry, and the configured ceiling. */
  samples: 5000,
  /** Characters in a request URL. */
  url: 2048,
  /** Characters in an ISO-8601 timestamp. */
  timestamp: 64,
  /** Characters in a failure detail or conclusion message. */
  errorMessage: 1024,
  /** Distinct limitations one run may report. */
  limitations: 8,
  /** Characters in an error code or a tool callId. */
  errorCode: 64,
  /** Distinct callIds one fold state may remember as awaiting a result. */
  pendingCallIds: 32,
} as const

/**
 * Safety ceilings for the configuration fields whose value drives real work
 * or a real allocation. A deployment picks a value at or below its ceiling;
 * the ceiling exists so a mistyped field cannot become an unbounded download,
 * an unbounded map, or a report wider than the durable schema accepts.
 */
export const CONFIG_CEILINGS = {
  /** Cooperative timeout of one outbound request, ms. */
  requestTimeoutMs: 120_000,
  /** Lifetime of one cache entry, ms; 30 days. */
  cacheTtlMs: 2_592_000_000,
  /** Sample entries one run may read; the durable schema's own bound. */
  maxSamples: WIRE_BOUNDS.samples,
  /** Bytes one response may transfer, compressed and inflated alike; 64 MiB. */
  maxMatrixBytes: 64 * 1024 * 1024,
} as const

/** Role value a group or sample carries. */
export const groupRoleSchema = z.enum(['control', 'disease', ''])

/** One group of the mapped sample structure. */
export const groupSummarySchema = z.object({
  count: z.number().int().positive(),
  role: groupRoleSchema,
}).strict()

/** One group of the mapped sample structure. */
export type TaoluGeoGroupSummaryWire = z.infer<typeof groupSummarySchema>

/** One sample record of the mapped sample structure. */
export const sampleRecordSchema = z.object({
  group: z.string().max(WIRE_BOUNDS.groupLabel),
  role: groupRoleSchema,
  title: z.string().max(WIRE_BOUNDS.title),
  sourceName: z.string().max(WIRE_BOUNDS.sourceName),
}).strict()

/** One sample record of the mapped sample structure. */
export type TaoluGeoSampleRecordWire = z.infer<typeof sampleRecordSchema>

/** Fields every settled result carries, whatever it measured. */
const commonResultFields = {
  metaVersion: z.literal(TAOLU_GEO_META_VERSION),
  tool: z.literal(TAOLU_GEO_TOOL_NAME),
  gseId: z.string().max(WIRE_BOUNDS.gseId),
  gplId: z.string().max(WIRE_BOUNDS.gplId),
  sourceUrl: z.string().max(WIRE_BOUNDS.url),
  retrievedAt: z.string().max(WIRE_BOUNDS.timestamp),
  conclusion: z.string().min(1).max(WIRE_BOUNDS.errorMessage),
  limitations: z.array(z.string().min(1).max(WIRE_BOUNDS.errorMessage)).min(1).max(WIRE_BOUNDS.limitations),
} as const

/**
 * A mapped sample structure. `totalSamples` is positive because a matrix
 * without sample rows settles as `parseError`: no success path exists that a
 * reader could mistake for "zero samples".
 */
export const mappedResultSchema = z.object({
  outcome: z.literal('mapped'),
  ...commonResultFields,
  totalSamples: z.number().int().positive(),
  groupingKey: z.string().max(WIRE_BOUNDS.groupLabel),
  groups: z.record(z.string().max(WIRE_BOUNDS.groupLabel), groupSummarySchema),
  samples: z.record(z.string().max(WIRE_BOUNDS.gplId), sampleRecordSchema),
}).strict().refine(
  value => Object.keys(value.samples).length <= WIRE_BOUNDS.samples,
  { message: `samples carries more than ${String(WIRE_BOUNDS.samples)} entries` },
)

/** A mapped sample structure. */
export type TaoluGeoMappedResultWire = z.infer<typeof mappedResultSchema>

/** A settled run that measured nothing. */
export const unavailableResultSchema = z.object({
  outcome: z.enum(['notFound', 'networkError', 'parseError', 'limitExceeded']),
  ...commonResultFields,
  detail: z.string().min(1).max(WIRE_BOUNDS.errorMessage),
}).strict()

/** A settled run that measured nothing. */
export type TaoluGeoUnavailableResultWire = z.infer<typeof unavailableResultSchema>

/** One settled result: the measured structure, or the distinct failure state. */
export const resultSchema = z.discriminatedUnion('outcome', [mappedResultSchema, unavailableResultSchema])

/** One settled result. */
export type TaoluGeoResultWire = z.infer<typeof resultSchema>

/** Validated shape of the persisted `tool/result.meta` payload. */
export const resultMetaSchema = resultSchema

/** The durable status of a run; `running` until a result lands. */
export const durableStatusSchema = z.enum(['completed', 'unavailable', 'failed', 'cancelled', 'running'])

/** The presented statuses; `interrupted` is a reading of `running`. */
export const presentedStatusSchema = z.enum(['completed', 'unavailable', 'failed', 'cancelled', 'running', 'interrupted'])

/**
 * One GEO run as the durable record carries it.
 *
 * `result` and `outcome` are optional because one closed object covers all
 * states: a running or thrown-failure run carries neither.
 */
export const runSchema = z.object({
  callId: z.string().max(WIRE_BOUNDS.errorCode),
  input: z.object({
    gseId: z.string().max(WIRE_BOUNDS.gseId),
    gplId: z.string().max(WIRE_BOUNDS.gplId).optional(),
  }).strict(),
  status: durableStatusSchema,
  startedAt: z.number(),
  completedAt: z.number().optional(),
  outcome: z.enum(['mapped', 'notFound', 'networkError', 'parseError', 'limitExceeded']).optional(),
  result: resultSchema.optional(),
  error: z.object({
    name: z.string().max(WIRE_BOUNDS.errorCode).optional(),
    code: z.string().max(WIRE_BOUNDS.errorCode),
    message: z.string().max(WIRE_BOUNDS.errorMessage),
  }).strict().optional(),
}).strict()

/** One GEO run as a client reads it, with its presented status. */
export const presentedRunSchema = runSchema.extend({ status: presentedStatusSchema })

/** The client value of the `taoluGeo` projection key. */
export const projectionSchema = z.object({
  tool: z.literal(TAOLU_GEO_TOOL_NAME),
  metaVersion: z.literal(TAOLU_GEO_META_VERSION),
  latest: presentedRunSchema.nullable(),
  pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** The fold state of the `taoluGeo` unit, validated before it seeds a fold. */
export const projectionStateSchema = z.object({
  latest: runSchema.nullable(),
  pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()
