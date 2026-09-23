/**
 * Validated configuration of the network-pharmacology pre-check.
 *
 * Every value is a required `Config` field changeable from `cordis.yml`, and
 * none has a machine or repository default: a deployment states its data root
 * and its own limits rather than inheriting hidden ones. Activation checks
 * each bound against the ceiling its own reader enforces, so a deployment
 * cannot configure a read its reader would reject or an allocation nothing
 * bounds.
 * @module @deepseek-ai/dsh-tool-network-pharmacology/config
 */

import z from '@deepseek-ai/schemastery'
import type { TaoluNetworkPharmacologyConfig } from './types.ts'
import { CONFIG_CEILINGS } from './wire.ts'

/** Default of {@link TaoluNetworkPharmacologyConfig.gatewayRequestTimeoutMs}; also the schema default. */
export const GATEWAY_REQUEST_TIMEOUT_MS_DEFAULT = 120_000

/** Whether a configuration selects the remote gateway mode over the local in-place mode. */
export function isGatewayMode(config: TaoluNetworkPharmacologyConfig): boolean {
  return config.gatewayUrl !== undefined && config.gatewayUrl.trim() !== ''
}

/** Config schema; the local-mode fields are required, the gateway fields default to local mode. */
export const Config: z<TaoluNetworkPharmacologyConfig> = z.object({
  dataRoot: z.string().required().description('Absolute path of the read-only network-pharmacology asset directory, read in place and never copied.'),
  maxFileBytes: z.natural().required().description('Upper bound on the bytes read from any one configured file.'),
  maxRows: z.natural().required().description('Upper bound on rows read per source scan — worksheet rows including the header row, and cache entries.'),
  maxQueryChars: z.natural().required().description('Upper bound on the query text one call may carry.'),
  maxMatches: z.natural().required().description('Upper bound on matched rows retained per source scan.'),
  requestTimeoutMs: z.natural().required().description('Cooperative timeout budget of one call, ms.'),
  gatewayUrl: z.string().default('').description('Base URL of the remote taolu gateway; empty or omitted selects the local in-place mode.'),
  gatewayRequestTimeoutMs: z.natural().default(GATEWAY_REQUEST_TIMEOUT_MS_DEFAULT).description('Timeout of one remote gateway request, ms.'),
}) as z<TaoluNetworkPharmacologyConfig>

/** Configured fields that must be at least 1 — exactly the numeric fields, which are also the ceiling fields. */
const POSITIVE_FIELDS: readonly (keyof TaoluNetworkPharmacologyConfig)[]
  = Object.keys(CONFIG_CEILINGS) as readonly (keyof TaoluNetworkPharmacologyConfig)[]

/** Configured fields whose ceiling is a protocol or safety bound, paired with that bound. */
const CEILING_FIELDS = Object.entries(CONFIG_CEILINGS) as readonly (readonly [keyof TaoluNetworkPharmacologyConfig, number])[]

/**
 * Re-check a validated configuration against the safety ceilings its own
 * readers depend on.
 *
 * A bound left at zero would silently read nothing, a bound wider than
 * {@link CONFIG_CEILINGS} would let a mistyped value drive an unbounded read
 * or an unbounded scan, and a blank `dataRoot` can never name a directory.
 * All are configuration errors, so all fail at activation. Gateway mode skips
 * every local-field check — no file is read — while its own request timeout
 * stays checked.
 * @param config - the schema-validated configuration.
 * @throws {Error} naming every field that cannot produce a bounded read.
 */
export function assertConfigBounds(config: TaoluNetworkPharmacologyConfig): void {
  const problems: string[] = []
  const timeout = config.gatewayRequestTimeoutMs
  if (timeout !== undefined && (!Number.isSafeInteger(timeout) || timeout < 1)) {
    problems.push(`gatewayRequestTimeoutMs must be a positive integer, got ${String(timeout)}`)
  }
  if (!isGatewayMode(config)) {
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
    if (config.dataRoot.trim() === '') problems.push('dataRoot must not be blank')
  }
  if (problems.length > 0) throw new Error(`dsh-tool-network-pharmacology: invalid configuration: ${problems.join('; ')}`)
}

/**
 * Whether a configuration value sits inside its ceiling. Exported for the
 * configuration spec, which asserts the exact-limit and over-limit cases.
 * @param field - the configured field name.
 * @param value - the value to check.
 * @returns true when the value is inside its ceiling.
 */
export function withinConfigCeiling(field: keyof TaoluNetworkPharmacologyConfig, value: number): boolean {
  const entry = CEILING_FIELDS.find(([name]) => name === field)
  if (entry === undefined) return true
  return Number.isSafeInteger(value) && value <= entry[1]
}
