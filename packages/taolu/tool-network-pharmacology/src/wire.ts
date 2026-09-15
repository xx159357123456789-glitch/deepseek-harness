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

/** Whether one value is a bounded string. */
function isBoundedString(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length <= max
}

/** Whether one value is a non-negative safe integer. */
function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** Whether one value is a bounded string array. */
function isBoundedStringArray(value: unknown, maxItems: number, maxChars: number): value is string[] {
  return Array.isArray(value) && value.length <= maxItems && value.every(item => isBoundedString(item, maxChars))
}

/** Whether one value is a name-level source hit. */
function isNameSourceHit(value: unknown): value is NetworkPharmacologyNameSourceHit {
  if (typeof value !== 'object' || value === null) return false
  const hit = value as Record<string, unknown>
  return isBoundedString(hit['source'], WIRE_BOUNDS.sourceName)
    && typeof hit['matched'] === 'boolean'
    && typeof hit['hasIngredientColumn'] === 'boolean'
    && typeof hit['hasTargetColumn'] === 'boolean'
}

/** Whether one value is a target-level source hit. */
function isTargetSourceHit(value: unknown): value is NetworkPharmacologyTargetSourceHit {
  if (typeof value !== 'object' || value === null) return false
  const hit = value as Record<string, unknown>
  return isBoundedString(hit['source'], WIRE_BOUNDS.sourceName)
    && isCount(hit['targetCount'])
    && isBoundedStringArray(hit['sampleTargets'], WIRE_BOUNDS.sampleTargets, WIRE_BOUNDS.cellChars)
}

/** Whether one value is a CTD cache hit. */
function isCtdHit(value: unknown): value is NetworkPharmacologyCtdHit {
  if (typeof value !== 'object' || value === null) return false
  const hit = value as Record<string, unknown>
  return typeof hit['matched'] === 'boolean'
    && isCount(hit['targetCount'])
    && isBoundedStringArray(hit['sampleTargets'], WIRE_BOUNDS.sampleTargets, WIRE_BOUNDS.cellChars)
}

/**
 * Narrow a durable `tool/result.meta` value to this package's envelope.
 *
 * The validator is structural because the envelope crosses a durable boundary
 * where static typing proves nothing: the payload may have been written by
 * another build. Malformed, foreign, or over-bound values return `undefined`
 * so a reader reports an unreadable record instead of throwing during a
 * replay.
 * @param meta - the opaque durable metadata value.
 * @returns the validated envelope, or `undefined` when it is not one.
 */
export function validateMeta(meta: unknown): NetworkPharmacologyMeta | undefined {
  if (typeof meta !== 'object' || meta === null) return undefined
  const value = meta as Record<string, unknown>
  if (value['tool'] !== TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME) return undefined
  if (value['metaVersion'] !== TAOLU_NETWORK_PHARMACOLOGY_META_VERSION) return undefined
  if (!isBoundedString(value['query'], WIRE_BOUNDS.query)) return undefined
  if (!isBoundedString(value['retrievedAt'], WIRE_BOUNDS.timestamp)) return undefined
  const nameLevel = value['nameLevel']
  if (typeof nameLevel !== 'object' || nameLevel === null) return undefined
  const nameSources = (nameLevel as Record<string, unknown>)['sources']
  if (!Array.isArray(nameSources) || nameSources.length > WIRE_BOUNDS.nameSources || !nameSources.every(isNameSourceHit)) {
    return undefined
  }
  const targetLevel = value['targetLevel']
  if (typeof targetLevel !== 'object' || targetLevel === null) return undefined
  const targetRecord = targetLevel as Record<string, unknown>
  const targetSources = targetRecord['sources']
  if (!Array.isArray(targetSources) || targetSources.length > WIRE_BOUNDS.targetSources || !targetSources.every(isTargetSourceHit)) {
    return undefined
  }
  if (!isCtdHit(targetRecord['ctd'])) return undefined
  if (!isBoundedStringArray(value['limitations'], WIRE_BOUNDS.limitations, WIRE_BOUNDS.limitationChars)) return undefined
  if (value['limitations'].length === 0) return undefined
  return {
    tool: TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME,
    metaVersion: TAOLU_NETWORK_PHARMACOLOGY_META_VERSION,
    query: value['query'],
    nameLevel: { sources: nameSources },
    targetLevel: { sources: targetSources, ctd: targetRecord['ctd'] },
    limitations: value['limitations'],
    retrievedAt: value['retrievedAt'],
  }
}
