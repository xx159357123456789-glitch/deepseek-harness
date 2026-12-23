/**
 * Validated configuration of the Geo dataset search.
 *
 * Every field is a required `Config` value changeable from `cordis.yml`; none
 * is a code constant a deployment cannot move. No default exists for any field:
 * an unusable index path or a missing bound fails at activation, never at the
 * first tool call. Activation also re-checks each numeric bound against the
 * ceiling its own reads and payloads depend on, so a deployment cannot
 * configure a result its own wire validation would reject.
 * @module @deepseek-ai/dsh-tool-geo-datasets/config
 */

import z from '@deepseek-ai/schemastery'
import type { TaoluGeoDatasetConfig } from './types.ts'
import { CONFIG_CEILINGS } from './wire.ts'

/** Config schema; local-mode fields are required, gateway fields default. */
export const Config: z<TaoluGeoDatasetConfig> = z.object({
  gatewayUrl: z.string().default('').description('Base URL of the taolu gateway; empty runs the local index.'),
  gatewayRequestTimeoutMs: z.natural().default(60_000).description('Budget of one remote gateway request, in milliseconds.'),
  curatedPath: z.string().default('').description('Path of the curated Geo dataset library; empty runs the search without it.'),
  maxCuratedBytes: z.natural().default(0).description('Upper bound on the curated library file size in bytes, consulted while curatedPath is set.'),
  libraryPath: z.string().required().description('The built JSONL index to read, in place.'),
  maxLibraryBytes: z.natural().required().description('Upper bound on the index file size in bytes.'),
  maxRecords: z.natural().required().description('Upper bound on records read from the index.'),
  maxTerms: z.natural().required().description('Upper bound on disease terms one request may carry.'),
  maxTermChars: z.natural().required().description('Upper bound on characters in one disease term.'),
  maxMatches: z.natural().required().description('Upper bound on datasets one result reports.'),
  cacheTtlMs: z.natural().required().description('Lifetime of the retained index, in milliseconds.'),
})

/** The configured local numeric fields, whose values must be positive integers. */
type GeoNumericField = Exclude<
  keyof TaoluGeoDatasetConfig,
  'libraryPath' | 'gatewayUrl' | 'gatewayRequestTimeoutMs' | 'curatedPath' | 'maxCuratedBytes'
>

/** One configured field and the clause its value violates, or `undefined` when it holds. */
type GeoConfigRule = readonly [field: keyof TaoluGeoDatasetConfig, violates: (config: TaoluGeoDatasetConfig) => string | undefined]

/**
 * The rule that one configured bound must be a positive integer no wider than
 * its protocol ceiling.
 * @param field - the configured numeric field.
 * @param ceiling - the widest value the field's own reads and payloads admit.
 * @returns the field's rule, whose clause names the ceiling and the observed value.
 */
function withinCeiling(field: GeoNumericField, ceiling: number): GeoConfigRule {
  return [field, (config) => {
    const value = config[field]
    if (Number.isSafeInteger(value) && value > 0 && value <= ceiling) return undefined
    return `must be a positive integer no greater than ${String(ceiling)}, got ${String(value)}`
  }]
}

/**
 * The rules a remote (gateway) configuration is checked against: every local
 * field is inert, so only the request budget must hold.
 */
const REMOTE_RULES: readonly GeoConfigRule[] = [
  ['gatewayRequestTimeoutMs', (config) => {
    const value = config.gatewayRequestTimeoutMs
    // An absent budget is the schema's 60,000 default, which the remote run reads itself.
    if (value === undefined || value === null || (Number.isSafeInteger(value) && value > 0)) return undefined
    return `must be a positive integer, got ${String(value)}`
  }],
]

/**
 * The single rule table this configuration is checked against.
 *
 * One entry per configured field, and no rule text outside it: a new field is
 * added here rather than to a second list that could fall out of step with the
 * schema.
 */
const CONFIG_RULES: readonly GeoConfigRule[] = [
  ['libraryPath', config => config.libraryPath.trim() === '' ? 'must not be blank' : undefined],
  withinCeiling('maxLibraryBytes', CONFIG_CEILINGS.maxLibraryBytes),
  withinCeiling('maxRecords', CONFIG_CEILINGS.maxRecords),
  withinCeiling('maxTerms', CONFIG_CEILINGS.maxTerms),
  withinCeiling('maxTermChars', CONFIG_CEILINGS.maxTermChars),
  withinCeiling('maxMatches', CONFIG_CEILINGS.maxMatches),
  withinCeiling('cacheTtlMs', CONFIG_CEILINGS.cacheTtlMs),
  ['maxCuratedBytes', config => {
    // The curated bound is inert until a path selects the library, so it is
    // checked exactly then, against its own ceiling.
    if (!isCuratedConfig(config)) return undefined
    const value = config.maxCuratedBytes
    if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= CONFIG_CEILINGS.maxCuratedBytes) {
      return undefined
    }
    return `must be a positive integer no greater than ${String(CONFIG_CEILINGS.maxCuratedBytes)}, got ${String(value)} when curatedPath is set`
  }],
]

/**
 * Whether the deployment runs its searches through the taolu gateway rather
 * than a local index: any non-blank `gatewayUrl` selects remote mode.
 * @param config - the schema-validated configuration.
 * @returns `true` when the tool must call the gateway.
 */
export function isRemoteConfig(config: TaoluGeoDatasetConfig): boolean {
  return config.gatewayUrl !== undefined && config.gatewayUrl !== null && config.gatewayUrl.trim() !== ''
}

/**
 * Whether the deployment runs its searches over a curated library ahead of the
 * index: any non-blank `curatedPath` selects it.
 * @param config - the schema-validated configuration.
 * @returns `true` when the tool must read the curated library first.
 */
export function isCuratedConfig(config: TaoluGeoDatasetConfig): boolean {
  const path = config.curatedPath
  return typeof path === 'string' && path.trim() !== ''
}

/**
 * Re-check a validated configuration against the protocol and safety ceilings
 * its own reads and payloads depend on.
 *
 * A bound left at zero would silently read or report nothing, and a bound wider
 * than its ceiling would let a mistyped value drive an unbounded read or a
 * payload the wire schema rejects. Both are configuration errors, so both fail
 * at activation. A remote configuration skips every local-field rule, because
 * the index behind them is the gateway's, not this deployment's.
 * @param config - the schema-validated configuration.
 * @throws {Error} naming every field that cannot produce a readable result.
 */
export function assertConfigBounds(config: TaoluGeoDatasetConfig): void {
  const rules = isRemoteConfig(config) ? REMOTE_RULES : CONFIG_RULES
  const violations: string[] = []
  for (const [field, violates] of rules) {
    const clause = violates(config)
    if (clause !== undefined) violations.push(`${field} ${clause}`)
  }
  if (violations.length > 0) {
    throw new Error(`dsh-tool-geo-datasets: invalid configuration: ${violations.join('; ')}`)
  }
}

/** Re-exported so one import gives a deployment both the ceilings and their check. */
export { CONFIG_CEILINGS, WIRE_BOUNDS } from './wire.ts'
