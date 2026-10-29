/**
 * Validated configuration of the FAERS signal precheck.
 *
 * Every field is a required, validated `Config` field changeable from
 * `cordis.yml`; none is a code constant a deployment cannot move. There is no
 * default for `connectionEnvPrefix`: the deployment names the credential
 * prefix it injected, and this package reads exactly those five variables and
 * nothing else. Activation checks each numeric bound against the protocol
 * ceiling its own consumer enforces, so a deployment cannot configure a
 * payload its own schema would reject.
 * @module @deepseek-ai/dsh-tool-faers/config
 */

import z from '@deepseek-ai/schemastery'
import type { FaersConfig } from './types.ts'
import { CONFIG_CEILINGS, WIRE_BOUNDS } from './wire.ts'

/** Environment-variable names this capability may never spell out at runtime. */
const PREFIX_PATTERN = /^[A-Z][A-Z0-9_]{0,63}$/u

/** Config schema; every field is required, and activation validates every bound. */
export const Config: z<FaersConfig> = z.object({
  connectionEnvPrefix: z.string().required()
    .description('Prefix of the five environment variables carrying the FAERS PostgreSQL credentials '
      + '(HOST/PORT/USER/PASSWORD/DATABASE). No other credential source is ever read. '
      + 'Unused in remote mode (a non-empty gatewayUrl).'),
  maxRows: z.natural().required()
    .description('Row bound one facet query may return, bound server-side by LIMIT. '
      + 'Its ceiling is the wire\'s per-family facet bound: a wider limit produces readings the record validation refuses.'),
  maxQueryChars: z.natural().required()
    .description('Character bound on one search keyword.'),
  requestTimeoutMs: z.natural().required()
    .description('Cooperative timeout of one precheck call — connect, authentication, and every query — in ms.'),
  gatewayUrl: z.string().default('')
    .description('Base URL of the taolu gateway. Empty (default) runs local mode against the FAERS '
      + 'PostgreSQL; non-empty sends every call as POST {gatewayUrl}/api/faers/search with a JSON body '
      + '({ mode, query, filters? }) and reads no local credential.'),
  gatewayRequestTimeoutMs: z.natural().default(60000)
    .description('Cooperative timeout of one gateway request in remote mode, in ms. Default 60000.'),
}) as z<FaersConfig>

/**
 * Whether the configuration routes calls through the taolu gateway instead of
 * a local PostgreSQL connection.
 * @param config - the validated configuration.
 * @returns true in remote (gateway) mode.
 */
export function isGatewayMode(config: FaersConfig): boolean {
  return config.gatewayUrl !== undefined && config.gatewayUrl !== ''
}

/** Configured fields that must be at least 1. */
const POSITIVE_FIELDS: readonly (keyof FaersConfig)[] = [
  'maxRows',
  'maxQueryChars',
  'requestTimeoutMs',
]

/** Configured fields whose ceiling is a protocol or safety bound. */
const CEILING_FIELDS: readonly (readonly [keyof FaersConfig, number])[] = [
  ['maxRows', CONFIG_CEILINGS.maxRows],
  ['maxQueryChars', CONFIG_CEILINGS.maxQueryChars],
  ['requestTimeoutMs', CONFIG_CEILINGS.requestTimeoutMs],
]

/**
 * Re-check a validated configuration against the ceilings its own reader and
 * schema enforce.
 *
 * A bound left at zero would silently read nothing, a bound wider than
 * {@link CONFIG_CEILINGS} would let one call produce a payload the tool's own
 * validation refuses, and a prefix outside the credential-variable namespace
 * would make the five variable names unreadable. All are configuration
 * errors, so all fail at activation.
 * @param config - the schema-validated configuration.
 * @throws {Error} naming every field that cannot produce a valid reading.
 */
export function assertConfigBounds(config: FaersConfig): void {
  const problems: string[] = []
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
  if (isGatewayMode(config)) {
    // Remote mode never reads the credential prefix, so its namespace check is
    // remote-irrelevant; the gateway timeout replaces it as the checked bound.
    const timeout = config.gatewayRequestTimeoutMs
    if (typeof timeout !== 'number' || !Number.isSafeInteger(timeout) || timeout < 1) {
      problems.push(`gatewayRequestTimeoutMs must be a positive integer, got ${String(timeout)}`)
    }
  } else if (!PREFIX_PATTERN.test(config.connectionEnvPrefix)) {
    problems.push(`connectionEnvPrefix must match ${String(PREFIX_PATTERN)}, got ${JSON.stringify(config.connectionEnvPrefix)}`)
  }
  if (problems.length > 0) throw new Error(`dsh-tool-faers: invalid configuration: ${problems.join('; ')}`)
}

/**
 * Whether a configuration value sits inside its ceiling. Exported for the
 * configuration spec, which asserts the exact-limit and over-limit cases.
 * @param field - the configured field name.
 * @param value - the value to check.
 * @returns true when the value is inside its ceiling.
 */
export function withinConfigCeiling(field: keyof FaersConfig, value: number): boolean {
  const entry = CEILING_FIELDS.find(([name]) => name === field)
  if (entry === undefined) return true
  return Number.isSafeInteger(value) && value <= entry[1]
}

/** Re-exported so one import gives a deployment both the table and its check. */
export { CONFIG_CEILINGS, WIRE_BOUNDS }
