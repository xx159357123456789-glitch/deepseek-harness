/**
 * The protocol and safety bounds every value this capability reads or writes
 * is held to, the tool's declared output schema, and the structural validation
 * one persisted metadata payload passes before a reader uses it.
 *
 * These bounds are not deployment tunables. A tool result is validated by the
 * registry against the declared schema and its metadata is read back from the
 * durable record, so their size and field set are fixed by this protocol; a
 * deployment configures its own values inside {@link CONFIG_CEILINGS}, and
 * `assertConfigBounds` rejects a configuration above one at activation.
 * @module @deepseek-ai/dsh-tool-network-pharmacology/wire
 */

import { z } from 'zod'
import { TAOLU_NETWORK_PHARMACOLOGY_META_VERSION, TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME } from './constants.ts'
import type {
  NetworkPharmacologyCtdHit,
  NetworkPharmacologyMeta,
  NetworkPharmacologyNameSourceHit,
  NetworkPharmacologyTargetSourceHit,
} from './types.ts'

/**
 * Protocol upper bounds for every value this capability reads, retains, or
 * writes.
 */
export const WIRE_BOUNDS = {
  /** Herb name sources one run reads; the source table is closed. */
  nameSources: 4,
  /** Characters in one source name or backing file's declared source label. */
  sourceName: 32,
  /** Characters in one file path relative to the configured data root. */
  path: 256,
  /** Characters in one SHA-256 hex digest. */
  sha256: 64,
  /** Characters in one ISO-8601 timestamp. */
  timestamp: 64,
  /** Files one run may list as consulted. */
  sourceFiles: 8,
  /** Characters in the request field, and the configured request ceiling. */
  query: 200,
  /** Sample targets one target-level hit may retain. */
  sampleTargets: 20,
  /** Target-level source hits one run may retain. */
  targetSources: 4,
  /** Characters in one cell's text, retained or matched. */
  cellChars: 360,
  /** Characters of one cell's text the matcher scans, before retention cuts it. */
  matchCellChars: 4096,
  /** Shared-string entries one workbook's table may resolve. */
  sharedStrings: 262_144,
  /** Uncompressed bytes one workbook part may inflate to. */
  inflatedEntryBytes: 64 * 1024 * 1024,
  /** Columns one worksheet row may carry. */
  columns: 64,
  /** Limitations one run may report. */
  limitations: 16,
  /** Characters in one limitation line. */
  limitationChars: 1024,
  /** Characters in one error code. */
  errorCode: 64,
  /** Characters in one error message. */
  errorMessage: 1024,
  /** Distinct callIds one fold state may remember as awaiting a result. */
  pendingCallIds: 32,
} as const

/**
 * Safety ceilings for the configurable bounds. A deployment picks a value at
 * or below its ceiling; the ceiling exists so a mistyped field cannot become
 * an unbounded read, an unbounded scan, or a call that never returns.
 */
export const CONFIG_CEILINGS = {
  /** Bytes read from any one configured file. */
  maxFileBytes: 64 * 1024 * 1024,
  /** Data rows read per source scan, including cache entries. */
  maxRows: 2_000_000,
  /** Characters in the request text; the request contract is 1–200 characters. */
  maxQueryChars: WIRE_BOUNDS.query,
  /** Matched rows retained per source scan. */
  maxMatches: 50,
  /** Cooperative timeout budget of one call, ms. */
  requestTimeoutMs: 120_000,
} as const

/** The declared herb source enum, shared by both evidence levels of the output schema. */
const sourceSpec = { type: 'string', required: true, enum: ['TCMSP', 'HERB', 'SymMap', 'BATMAN-TCM'] } as const

/** The declared sample-target array, shared by both evidence levels of the output schema. */
const sampleSpec = { type: 'array', required: true, items: { type: 'string' } } as const

/** The tool's declared output schema; the body and this schema drift together or a spec fails. */
export const outputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    query: { type: 'string', required: true },
    metaVersion: { type: 'integer', required: true, const: TAOLU_NETWORK_PHARMACOLOGY_META_VERSION },
    tool: { type: 'string', required: true, const: TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME },
    nameLevel: {
      type: 'object',
      required: true,
      additionalProperties: false,
      properties: {
        sources: {
          type: 'array',
          required: true,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              source: sourceSpec,
              matched: { type: 'boolean', required: true },
              hasIngredientColumn: { type: 'boolean', required: true },
              hasTargetColumn: { type: 'boolean', required: true },
            },
          },
        },
      },
    },
    targetLevel: {
      type: 'object',
      required: true,
      additionalProperties: false,
      properties: {
        sources: {
          type: 'array',
          required: true,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              source: sourceSpec,
              targetCount: { type: 'integer', required: true },
              sampleTargets: sampleSpec,
            },
          },
        },
        ctd: {
          type: 'object',
          required: true,
          additionalProperties: false,
          properties: {
            matched: { type: 'boolean', required: true },
            targetCount: { type: 'integer', required: true },
            sampleTargets: sampleSpec,
          },
        },
      },
    },
    limitations: { type: 'array', required: true, items: { type: 'string' } },
    sourceFiles: {
      type: 'array',
      required: true,
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          source: { type: 'string', required: true },
          path: { type: 'string', required: true },
          sha256: { type: 'string', required: true },
          modifiedAt: { type: 'string', required: true },
        },
      },
    },
    retrievedAt: { type: 'string', required: true },
  },
} as const

/** One name-level source hit as the durable payload carries it. */
export const nameSourceHitSchema: z.ZodType<NetworkPharmacologyNameSourceHit> = z.object({
  source: z.enum(['TCMSP', 'HERB', 'SymMap', 'BATMAN-TCM']),
  matched: z.boolean(),
  hasIngredientColumn: z.boolean(),
  hasTargetColumn: z.boolean(),
}).strict()

/** One target-level source hit as the durable payload carries it. */
export const targetSourceHitSchema: z.ZodType<NetworkPharmacologyTargetSourceHit> = z.object({
  source: z.enum(['TCMSP', 'HERB', 'SymMap', 'BATMAN-TCM']),
  targetCount: z.number().int().nonnegative(),
  sampleTargets: z.array(z.string().max(WIRE_BOUNDS.cellChars)).max(WIRE_BOUNDS.sampleTargets),
}).strict()

/** The CTD compound-target cache hit as the durable payload carries it. */
export const ctdHitSchema: z.ZodType<NetworkPharmacologyCtdHit> = z.object({
  matched: z.boolean(),
  targetCount: z.number().int().nonnegative(),
  sampleTargets: z.array(z.string().max(WIRE_BOUNDS.cellChars)).max(WIRE_BOUNDS.sampleTargets),
}).strict()

/**
 * The durable `tool/result.meta` payload one settled call persists, and the
 * value the `taoluNetworkPharmacology` Session projection folds.
 *
 * `limitations` is never empty: every run states the standing boundaries of
 * the capability, whatever it matched.
 */
export const metaSchema: z.ZodType<NetworkPharmacologyMeta> = z.object({
  tool: z.literal(TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME),
  metaVersion: z.literal(TAOLU_NETWORK_PHARMACOLOGY_META_VERSION),
  query: z.string().min(1).max(WIRE_BOUNDS.query),
  nameLevel: z.object({
    sources: z.array(nameSourceHitSchema).max(WIRE_BOUNDS.nameSources),
  }).strict(),
  targetLevel: z.object({
    sources: z.array(targetSourceHitSchema).max(WIRE_BOUNDS.targetSources),
    ctd: ctdHitSchema,
  }).strict(),
  limitations: z.array(z.string().min(1).max(WIRE_BOUNDS.limitationChars)).min(1).max(WIRE_BOUNDS.limitations),
  retrievedAt: z.string().min(1).max(WIRE_BOUNDS.timestamp),
}).strict()

/**
 * Narrow a durable `tool/result.meta` value to this package's envelope.
 *
 * The validator is structural because the envelope crosses a durable boundary
 * where static typing proves nothing: the payload may have been written by
 * another build, and the projection serves it to a browser. Malformed,
 * foreign, or over-bound values return `undefined` so a reader reports an
 * unreadable record instead of throwing during a replay.
 * @param meta - the opaque durable metadata value.
 * @returns the validated envelope, or `undefined` when it is not one.
 */
export function validateMeta(meta: unknown): NetworkPharmacologyMeta | undefined {
  const parsed = metaSchema.safeParse(meta)
  return parsed.success ? parsed.data : undefined
}

/** The durable status of a run; `running` until a result lands. */
export const durableStatusSchema = z.enum(['completed', 'failed', 'cancelled', 'running'])

/** The presented statuses; `interrupted` is a reading of `running`. */
export const presentedStatusSchema = z.enum(['completed', 'failed', 'cancelled', 'running', 'interrupted'])

/**
 * One pre-check run as the durable record carries it.
 *
 * `result` is optional because one closed object covers all states: a running
 * or thrown-failure run carries none.
 */
export const runSchema = z.object({
  callId: z.string().max(WIRE_BOUNDS.errorCode),
  input: z.object({
    query: z.string().max(WIRE_BOUNDS.query),
  }).strict(),
  status: durableStatusSchema,
  startedAt: z.number(),
  completedAt: z.number().optional(),
  result: metaSchema.optional(),
  error: z.object({
    name: z.string().max(WIRE_BOUNDS.errorCode).optional(),
    code: z.string().max(WIRE_BOUNDS.errorCode),
    message: z.string().max(WIRE_BOUNDS.errorMessage),
  }).strict().optional(),
}).strict()

/** One pre-check run as a client reads it, with its presented status. */
export const presentedRunSchema = runSchema.extend({ status: presentedStatusSchema })

/** The client value of the `taoluNetworkPharmacology` projection key. */
export const projectionSchema = z.object({
  tool: z.literal(TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME),
  metaVersion: z.literal(TAOLU_NETWORK_PHARMACOLOGY_META_VERSION),
  latest: presentedRunSchema.nullable(),
  pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** The fold state of the `taoluNetworkPharmacology` unit, validated before it seeds a fold. */
export const projectionStateSchema = z.object({
  latest: runSchema.nullable(),
  pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.errorCode)).max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()
