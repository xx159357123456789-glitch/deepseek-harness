/**
 * Validated configuration of the MR catalog search.
 *
 * Every field is a `Config` value changeable from `cordis.yml`; none is a
 * code constant a deployment cannot move. The local read bounds carry no
 * default: an unusable catalog directory or a missing bound fails at
 * activation, never at the first tool call. The two gateway fields default to
 * local mode, so an existing configuration changes behavior only by setting
 * `gatewayUrl`. Activation re-checks each numeric bound against the ceiling
 * its reader depends on, so a deployment cannot configure a read its own wire
 * validation would reject.
 * @module @deepseek-ai/dsh-tool-mr/config
 */

import z from '@deepseek-ai/schemastery'
import type { TaoluMrConfig } from './types.ts'
import { CONFIG_CEILINGS, WIRE_BOUNDS } from './wire.ts'

/** Config schema; every field is required. */
export const Config: z<TaoluMrConfig> = z.object({
  catalogDir: z.string().required().description('Directory holding the three catalog workbooks, read in place.'),
  maxFileBytes: z.natural().required().description('Upper bound on one catalog file size in bytes.'),
  maxRows: z.natural().required().description('Upper bound on data rows examined from one catalog first worksheet.'),
  maxQueryChars: z.natural().required().description('Upper bound on the query text one call may carry.'),
  maxMatches: z.natural().required().description('Upper bound on matches one call reports.'),
  gatewayUrl: z.string().default('').description('Gateway base URL; non-empty routes every run through its '
    + 'GET /api/mr/search endpoint instead of reading local catalogs. Empty keeps local mode.'),
  gatewayRequestTimeoutMs: z.natural().default(150000).description('Upper bound on one gateway HTTP request in '
    + 'milliseconds; above the gateway\'s own 120s call budget.'),
}) as z<TaoluMrConfig>

/** Configured numeric fields that must be at least 1. */
const POSITIVE_FIELDS: readonly (keyof Omit<TaoluMrConfig, 'catalogDir' | 'gatewayUrl' | 'gatewayRequestTimeoutMs'>)[] = [
  'maxFileBytes',
  'maxRows',
  'maxQueryChars',
  'maxMatches',
]

/** Configured numeric fields whose ceiling is a protocol or safety bound. */
const CEILING_FIELDS
: readonly (readonly [keyof Omit<TaoluMrConfig, 'catalogDir' | 'gatewayUrl' | 'gatewayRequestTimeoutMs'>, number])[] = [
  ['maxFileBytes', CONFIG_CEILINGS.maxFileBytes],
  ['maxRows', CONFIG_CEILINGS.maxRows],
  ['maxQueryChars', CONFIG_CEILINGS.maxQueryChars],
  ['maxMatches', CONFIG_CEILINGS.maxMatches],
]

/**
 * Re-check a validated configuration against the protocol and safety ceilings
 * its own reads and allocations depend on.
 *
 * A bound left at zero would silently read or report nothing, and a bound
 * wider than its ceiling would let a mistyped value drive an unbounded read or
 * a payload the wire schema rejects. Both are configuration errors, so both
 * fail at activation.
 * @param config - the schema-validated configuration.
 * @throws {Error} naming every field that cannot produce a readable result.
 */
export function assertConfigBounds(config: TaoluMrConfig): void {
  const problems: string[] = []
  if (config.gatewayRequestTimeoutMs !== undefined
    && (!Number.isSafeInteger(config.gatewayRequestTimeoutMs) || config.gatewayRequestTimeoutMs < 1)) {
    problems.push(`gatewayRequestTimeoutMs must be a positive integer, got ${String(config.gatewayRequestTimeoutMs)}`)
  }
  // Gateway mode reads no local catalogs, so the local-directory checks stay
  // local-only; a remote deployment's local fields are never inspected.
  if ((config.gatewayUrl ?? '').trim() === '') {
    for (const field of POSITIVE_FIELDS) {
      const value = config[field]
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
        problems.push(`${field} must be a positive integer, got ${String(value)}`)
      }
    }
    for (const [field, ceiling] of CEILING_FIELDS) {
      const value = config[field]
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value > ceiling) {
        problems.push(`${field} must not exceed ${String(ceiling)}, got ${String(value)}`)
      }
    }
    if (config.catalogDir.trim() === '') problems.push('catalogDir must not be blank')
  }
  if (problems.length > 0) throw new Error(`dsh-tool-mr: invalid configuration: ${problems.join('; ')}`)
}

/** Re-exported so one import gives a deployment both the table and its check. */
export { CONFIG_CEILINGS, WIRE_BOUNDS }
