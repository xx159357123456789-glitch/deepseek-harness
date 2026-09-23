/**
 * Validated configuration of the qa adapter.
 *
 * Every value is a validated `Config` field changeable from `cordis.yml`; none
 * is a code constant a deployment cannot move. There is no default for
 * `qaServiceRoot`, because no machine or repository location for a qa-service
 * checkout exists. Every bound is required, and activation checks each one
 * against the protocol ceiling its own consumer enforces, so a deployment
 * cannot configure a tool result its own schema would reject.
 * @module @deepseek-ai/dsh-tool-qa/config
 */

import z from '@deepseek-ai/schemastery'
import type { TaoluQaConfig } from './types.ts'
import { CONFIG_CEILINGS, WIRE_BOUNDS } from './wire.ts'

/** Config schema; the local bounds are required, and activation validates every bound. */
export const Config: z<TaoluQaConfig> = z.object({
  qaServiceRoot: z.string().default('')
    .description('Directory of the qa-service checkout whose src modules this plugin loads; required in local mode, unused when gatewayUrl selects remote mode.'),
  gatewayUrl: z.string().default('')
    .description('Base URL of the taolu gateway; empty (default) runs the local qa-service checkout, any non-blank value routes qa_answer through POST {gatewayUrl}/api/qa.'),
  gatewayRequestTimeoutMs: z.natural().default(120000)
    .description('Milliseconds one remote qa_answer request may run before it aborts as GATEWAY_ERROR.'),
  maxTextChars: z.natural().required()
    .description('Upper bound on characters in one request text; must not exceed the service text bound.'),
  maxAnswerFileBytes: z.natural().required()
    .description('Upper bound on bytes in one scheme file a qa_answer call reads; must not exceed the deployment ceiling.'),
  maxAnswerItems: z.natural().required()
    .description('Upper bound on answer items one qa_answer result retains.'),
  maxKnowledgeEntries: z.natural().required()
    .description('Upper bound on knowledge entries one qa_knowledge result retains.'),
  maxPmids: z.natural().required()
    .description('Upper bound on PMIDs one qa_phenotype_source answer may resolve.'),
  maxFieldChars: z.natural().required()
    .description('Upper bound on characters retained from one field.'),
}) as z<TaoluQaConfig>

/** Configured fields that must be at least 1. */
const POSITIVE_FIELDS: readonly (keyof TaoluQaConfig)[] = [
  'maxTextChars',
  'maxAnswerFileBytes',
  'maxAnswerItems',
  'maxKnowledgeEntries',
  'maxPmids',
  'maxFieldChars',
]

/** Configured fields whose ceiling is a protocol or safety bound. */
const CEILING_FIELDS: readonly (readonly [keyof TaoluQaConfig, number])[] = [
  ['maxTextChars', CONFIG_CEILINGS.maxTextChars],
  ['maxAnswerFileBytes', CONFIG_CEILINGS.maxAnswerFileBytes],
  ['maxAnswerItems', CONFIG_CEILINGS.maxAnswerItems],
  ['maxKnowledgeEntries', CONFIG_CEILINGS.maxKnowledgeEntries],
  ['maxPmids', CONFIG_CEILINGS.maxPmids],
  ['maxFieldChars', CONFIG_CEILINGS.maxFieldChars],
]

/**
 * Whether a configuration selects remote mode: `gatewayUrl` carries a non-blank
 * URL, so `qa_answer` runs through the gateway and the local checkout is
 * neither checked at activation nor loaded per call.
 * @param config - the configuration to read `gatewayUrl` from.
 * @returns true when the deployment routes through the gateway.
 */
export function isRemoteMode(config: Pick<TaoluQaConfig, 'gatewayUrl'>): boolean {
  return typeof config.gatewayUrl === 'string' && config.gatewayUrl.trim() !== ''
}

/**
 * Re-check a validated configuration against the ceilings its own reader, its
 * own schemas, and the service's own request bound enforce.
 *
 * A field left at zero would silently retain nothing, a bound wider than
 * {@link WIRE_BOUNDS} would produce a payload the package's own schema then
 * refuses, and `maxTextChars` above the service's `MAX_TEXT_LENGTH` would send
 * the service a request its HTTP endpoints reject. All three are configuration
 * errors, so all three fail at activation. In remote mode the local checkout is
 * not required, so its blank check is skipped; the request timeout keeps its
 * positive check in both modes.
 * @param config - the schema-validated configuration.
 * @throws {Error} naming every field that cannot produce a valid reading.
 */
export function assertConfigBounds(config: TaoluQaConfig): void {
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
  const timeout = config.gatewayRequestTimeoutMs ?? 120000
  if (!Number.isSafeInteger(timeout) || timeout < 1) {
    problems.push(`gatewayRequestTimeoutMs must be a positive integer, got ${String(timeout)}`)
  }
  if (!isRemoteMode(config) && config.qaServiceRoot.trim() === '') problems.push('qaServiceRoot must not be blank')
  if (problems.length > 0) throw new Error(`dsh-tool-qa: invalid configuration: ${problems.join('; ')}`)
}

/**
 * Whether a configuration value sits inside its ceiling. Exported for the
 * configuration spec, which asserts the exact-limit and over-limit cases.
 * @param field - the configured field name.
 * @param value - the value to check.
 * @returns true when the value is inside its ceiling.
 */
export function withinConfigCeiling(field: keyof TaoluQaConfig, value: number): boolean {
  const entry = CEILING_FIELDS.find(([name]) => name === field)
  if (entry === undefined) return true
  return Number.isSafeInteger(value) && value <= entry[1]
}

/** Re-exported so one import gives a deployment both the table and its check. */
export { CONFIG_CEILINGS, WIRE_BOUNDS }
