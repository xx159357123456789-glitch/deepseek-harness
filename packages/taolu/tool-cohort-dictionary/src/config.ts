/**
 * Validated configuration of the cohort dictionary search capability.
 *
 * Every value is a validated `Config` field changeable from `cordis.yml`, and
 * every one of the five fields is required: a deployment states its own
 * directory and its own limits rather than inheriting hidden defaults. There
 * are no optional fields and no code defaults. Activation checks each numeric
 * bound against the ceiling its own reader enforces, so a deployment cannot
 * configure a payload its reader would reject or an allocation nothing bounds.
 * @module @deepseek-ai/dsh-tool-cohort-dictionary/config
 */

import z from '@deepseek-ai/schemastery'
import type { TaoluCohortConfig } from './types.ts'
import { CONFIG_CEILINGS, WIRE_BOUNDS } from './wire.ts'

/** Config schema; local-mode fields are required, gateway fields carry defaults. */
export const Config: z<TaoluCohortConfig> = z.object({
  gatewayUrl: z.string().default('').description('Base URL of the taolu gateway; empty keeps local mode.'),
  gatewayRequestTimeoutMs: z.natural().default(60000).description('Upper bound on one gateway-mode HTTP request, in ms.'),
  dataDir: z.string().required().description('Directory holding the CHARLS.csv and CLHLS.xlsx dictionaries, read in place.'),
  maxFileBytes: z.natural().required().description('Upper bound on the size of one dictionary file in bytes.'),
  maxRecords: z.natural().required().description('Upper bound on variable entries retained from one dictionary.'),
  maxQueryChars: z.natural().required().description('Upper bound on the keyword text one call may carry.'),
  maxMatches: z.natural().required().description('Upper bound on hits one call reports; the rest are counted and flagged.'),
}) as z<TaoluCohortConfig>

/** Configured fields that must be at least 1. */
const POSITIVE_FIELDS: readonly (keyof TaoluCohortConfig)[] = [
  'maxFileBytes',
  'maxRecords',
  'maxQueryChars',
  'maxMatches',
]

/** Configured fields whose ceiling is a protocol or safety bound. */
const CEILING_FIELDS: readonly (readonly [keyof TaoluCohortConfig, number])[] = [
  ['maxFileBytes', CONFIG_CEILINGS.maxFileBytes],
  ['maxRecords', CONFIG_CEILINGS.maxRecords],
  ['maxQueryChars', CONFIG_CEILINGS.maxQueryChars],
  ['maxMatches', CONFIG_CEILINGS.maxMatches],
]

/**
 * Whether a configuration selects gateway mode: a non-empty {@link
 * TaoluCohortConfig.gatewayUrl}. Configurations built before that field
 * existed carry `undefined`, which reads as local mode.
 * @param config - the configuration to classify.
 * @returns true when the tool must call the gateway instead of reading local dictionaries.
 */
export function isGatewayMode(config: TaoluCohortConfig): boolean {
  return config.gatewayUrl !== undefined && config.gatewayUrl !== ''
}

/**
 * Re-check a validated configuration against the safety ceilings its own
 * readers and allocations depend on.
 *
 * Gateway mode never reads the dictionaries, so its local fields and read
 * bounds are not checked; only the request timeout must be a positive
 * integer. Local mode keeps every original check: a field left at zero would
 * silently read nothing, a bound wider than {@link WIRE_BOUNDS} would write a
 * durable payload the projection then refuses, and a bound wider than {@link
 * CONFIG_CEILINGS} would let a mistyped value drive an unbounded allocation
 * or an unbounded scan. All are configuration errors, so all fail at
 * activation.
 * @param config - the schema-validated configuration.
 * @throws {Error} naming every field that cannot produce a readable record.
 */
export function assertConfigBounds(config: TaoluCohortConfig): void {
  const problems: string[] = []
  if (isGatewayMode(config)) {
    const timeout = config.gatewayRequestTimeoutMs
    if (typeof timeout !== 'number' || !Number.isSafeInteger(timeout) || timeout < 1) {
      problems.push(`gatewayRequestTimeoutMs must be a positive integer, got ${String(timeout)}`)
    }
    if (problems.length > 0) throw new Error(`dsh-tool-cohort-dictionary: invalid configuration: ${problems.join('; ')}`)
    return
  }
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
  if (config.dataDir.trim() === '') problems.push('dataDir must not be blank')
  if (problems.length > 0) throw new Error(`dsh-tool-cohort-dictionary: invalid configuration: ${problems.join('; ')}`)
}

/**
 * Whether a configuration value sits inside its ceiling. Exported for the
 * configuration spec, which asserts the exact-limit and over-limit cases.
 * @param field - the configured field name.
 * @param value - the value to check.
 * @returns true when the value is inside its ceiling.
 */
export function withinConfigCeiling(field: keyof TaoluCohortConfig, value: number): boolean {
  const entry = CEILING_FIELDS.find(([name]) => name === field)
  if (entry === undefined) return true
  return Number.isSafeInteger(value) && value <= entry[1]
}

/** Re-exported so one import gives a deployment both the table and its check. */
export { CONFIG_CEILINGS, WIRE_BOUNDS }
