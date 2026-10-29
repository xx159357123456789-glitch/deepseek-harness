/**
 * Validated configuration of the NHANES dictionary lookup tool.
 *
 * The five local fields are the upstream `TaoluNhanesConfig` fields (including
 * `maxFieldChars`); gateway fields carry defaults. Activation checks each
 * numeric bound against the ceiling the wire validation enforces, so a
 * deployment cannot configure a payload its own reader would reject.
 * @module @deepseek-ai/dsh-tool-nhanes-dictionary/config
 */

import z from '@deepseek-ai/schemastery'
import type { TaoluNhanesToolConfig } from './types.ts'
import { CONFIG_CEILINGS, WIRE_BOUNDS } from './wire.ts'

/** Config schema; local-mode fields are required, gateway fields carry defaults. */
export const Config: z<TaoluNhanesToolConfig> = z.object({
  gatewayUrl: z.string().default('').description('Base URL of the taolu gateway; empty keeps local mode.'),
  gatewayRequestTimeoutMs: z.natural().default(60000).description('Upper bound on one gateway-mode HTTP request, in ms.'),
  dataPath: z.string().required().description('Absolute path of the NHANES variable dictionary JSON, read in place.'),
  maxFileBytes: z.natural().required().description('Upper bound on the size of the dictionary file in bytes.'),
  maxRecords: z.natural().required().description('Upper bound on records the dictionary may carry.'),
  maxQueryChars: z.natural().required().description('Upper bound on the keyword text one call may carry.'),
  maxMatches: z.natural().required().description('Upper bound on match rows one call reports; the rest are counted and flagged.'),
  maxFieldChars: z.natural().required().description('Upper bound on characters retained from one field of one match row.'),
}) as z<TaoluNhanesToolConfig>

/** The local bound fields a deployment configures; gateway fields are excluded. */
type LocalBoundField = 'maxFileBytes' | 'maxRecords' | 'maxQueryChars' | 'maxMatches' | 'maxFieldChars'

/** Configured local fields that must be at least 1. */
const POSITIVE_FIELDS: readonly LocalBoundField[] = [
  'maxFileBytes',
  'maxRecords',
  'maxQueryChars',
  'maxMatches',
  'maxFieldChars',
]

/** Configured local fields whose ceiling is a protocol or safety bound. */
const CEILING_FIELDS: readonly (readonly [LocalBoundField, number])[] = [
  ['maxFileBytes', CONFIG_CEILINGS.maxFileBytes],
  ['maxRecords', CONFIG_CEILINGS.maxRecords],
  ['maxQueryChars', CONFIG_CEILINGS.maxQueryChars],
  ['maxMatches', CONFIG_CEILINGS.maxMatches],
  ['maxFieldChars', CONFIG_CEILINGS.maxFieldChars],
]

/**
 * Whether a configuration selects gateway mode: a non-empty {@link
 * TaoluNhanesToolConfig.gatewayUrl}. Configurations built before that field
 * existed carry `undefined`, which reads as local mode.
 * @param config - the configuration to classify.
 * @returns true when the tool must call the gateway instead of reading the local dictionary.
 */
export function isGatewayMode(config: TaoluNhanesToolConfig): boolean {
  return config.gatewayUrl !== undefined && config.gatewayUrl !== ''
}

/**
 * Re-check a validated configuration against the safety ceilings its own
 * reader and wire validation depend on.
 *
 * Gateway mode never reads the dictionary, so its local fields and read bounds
 * are not checked; only the request timeout must be a positive integer. Local
 * mode keeps every check: a field left at zero would silently read nothing and
 * a bound wider than {@link WIRE_BOUNDS} would write a durable payload the
 * projection then refuses. All are configuration errors, so all fail at
 * activation.
 * @param config - the schema-validated configuration.
 * @throws {Error} naming every field that cannot produce a readable record.
 */
export function assertConfigBounds(config: TaoluNhanesToolConfig): void {
  const problems: string[] = []
  if (isGatewayMode(config)) {
    const timeout = config.gatewayRequestTimeoutMs
    if (typeof timeout !== 'number' || !Number.isSafeInteger(timeout) || timeout < 1) {
      problems.push(`gatewayRequestTimeoutMs must be a positive integer, got ${String(timeout)}`)
    }
    if (problems.length > 0) throw new Error(`dsh-tool-nhanes-dictionary: invalid configuration: ${problems.join('; ')}`)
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
  if (config.dataPath.trim() === '') problems.push('dataPath must not be blank')
  if (problems.length > 0) throw new Error(`dsh-tool-nhanes-dictionary: invalid configuration: ${problems.join('; ')}`)
}

/**
 * Whether a configuration value sits inside its ceiling. Exported for the
 * configuration spec, which asserts the exact-limit and over-limit cases.
 * @param field - the configured field name.
 * @param value - the value to check.
 * @returns true when the value is inside its ceiling.
 */
export function withinConfigCeiling(field: LocalBoundField, value: number): boolean {
  const entry = CEILING_FIELDS.find(([name]) => name === field)
  if (entry === undefined) return true
  return Number.isSafeInteger(value) && value <= entry[1]
}

/** Re-exported so one import gives a deployment both the table and its check. */
export { CONFIG_CEILINGS, WIRE_BOUNDS }
