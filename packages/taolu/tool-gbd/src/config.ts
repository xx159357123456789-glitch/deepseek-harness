/**
 * Validated configuration of the GBD feasibility capability.
 *
 * Every value is a validated `Config` field changeable from `cordis.yml`; none
 * is a code constant that a deployment cannot move. Two values carry a default
 * because they are protocol terms rather than deployment choices: the PubMed
 * E-utilities base URL (an external service address) and the automatic retry
 * count (this capability's contract allows at most one). Every bound is
 * required, and activation checks each one against the protocol or safety
 * ceiling its own reader enforces, so a deployment cannot configure a payload
 * its reader would reject or an allocation nothing bounds.
 * @module @deepseek-ai/dsh-tool-gbd/config
 */

import z from '@deepseek-ai/schemastery'
import type { TaoluGbdConfig } from './types.ts'
import { CONFIG_CEILINGS, WIRE_BOUNDS } from './wire.ts'

/** The PubMed E-utilities endpoint both reading steps address. */
export const PUBMED_EUTILS_BASE_URL = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/'

/**
 * Automatic retries after a temporary PubMed failure. One is the contract
 * ceiling: a second automatic retry would let one call issue more requests
 * than the model asked for.
 */
export const MAX_PUBMED_RETRIES = 1

/**
 * Default gateway request timeout, ms. The gateway's own per-call budget is
 * 90s, so the client timeout starts above it; remote mode answers long runs
 * instead of racing them to an earlier deadline.
 */
export const DEFAULT_GATEWAY_REQUEST_TIMEOUT_MS = 120_000

/** Config schema; every bound is required, and activation validates each one. */
export const Config: z<TaoluGbdConfig> = z.object({
  dataPath: z.string().required().description('Absolute or deployment-resolved path of the GBD classification workbook.'),
  maxWorkbookBytes: z.natural().required().description('Upper bound on the configured workbook size in bytes.'),
  maxWorkbookRows: z.natural().required().description('Upper bound on worksheet rows read from the first sheet.'),
  maxRowColumns: z.natural().required().description('Upper bound on columns retained per source row.'),
  maxCellChars: z.natural().required().description('Upper bound on characters retained from one cell.'),
  maxQueryChars: z.natural().required().description('Upper bound on the disease or topic text one call may carry.'),
  maxMatchCandidates: z.natural().required().description('Upper bound on exact matches one call reports.'),
  pubmedBaseUrl: z.string().default(PUBMED_EUTILS_BASE_URL).description('PubMed E-utilities base URL.'),
  pubmedRequestTimeoutMs: z.natural().required().description('Cooperative timeout of one PubMed request, ms.'),
  pubmedMaxRetries: z.natural().max(MAX_PUBMED_RETRIES).default(MAX_PUBMED_RETRIES)
    .description('Automatic retries after a temporary PubMed failure; at most 1.'),
  pubmedMaxArticles: z.natural().required().description('Upper bound on articles one verification reads.'),
  pubmedMaxTitleChars: z.natural().required().description('Upper bound on characters retained from one article title.'),
  pubmedMaxAbstractChars: z.natural().required().description('Upper bound on characters retained from one article abstract.'),
  pubmedMaxSourceChars: z.natural().required().description('Upper bound on characters retained from one journal or source name.'),
  pubmedMaxResponseChars: z.natural().required().description('Upper bound on characters read from one PubMed response.'),
  gatewayUrl: z.string().default('').description('Base URL of the remote-mode gateway; empty keeps local workbook mode.'),
  gatewayRequestTimeoutMs: z.natural().default(DEFAULT_GATEWAY_REQUEST_TIMEOUT_MS)
    .description('Timeout of one gateway request in remote mode, ms; at least the gateway 90s budget.'),
}) as z<TaoluGbdConfig>

/** Configured fields that must be at least 1. */
const POSITIVE_FIELDS: readonly (keyof TaoluGbdConfig)[] = [
  'maxWorkbookBytes',
  'maxWorkbookRows',
  'maxRowColumns',
  'maxCellChars',
  'maxQueryChars',
  'maxMatchCandidates',
  'pubmedRequestTimeoutMs',
  'pubmedMaxArticles',
  'pubmedMaxTitleChars',
  'pubmedMaxAbstractChars',
  'pubmedMaxSourceChars',
  'pubmedMaxResponseChars',
]

/** Configured fields whose ceiling is a protocol or safety bound. */
const CEILING_FIELDS: readonly (readonly [keyof TaoluGbdConfig, number])[] = [
  ['maxWorkbookBytes', CONFIG_CEILINGS.maxWorkbookBytes],
  ['maxWorkbookRows', CONFIG_CEILINGS.maxWorkbookRows],
  ['maxRowColumns', CONFIG_CEILINGS.maxRowColumns],
  ['maxCellChars', CONFIG_CEILINGS.maxCellChars],
  ['maxQueryChars', CONFIG_CEILINGS.maxQueryChars],
  ['maxMatchCandidates', CONFIG_CEILINGS.maxMatchCandidates],
  ['pubmedRequestTimeoutMs', CONFIG_CEILINGS.pubmedRequestTimeoutMs],
  ['pubmedMaxArticles', CONFIG_CEILINGS.pubmedMaxArticles],
  ['pubmedMaxTitleChars', CONFIG_CEILINGS.pubmedMaxTitleChars],
  ['pubmedMaxAbstractChars', CONFIG_CEILINGS.pubmedMaxAbstractChars],
  ['pubmedMaxSourceChars', CONFIG_CEILINGS.pubmedMaxSourceChars],
  ['pubmedMaxResponseChars', CONFIG_CEILINGS.pubmedMaxResponseChars],
]

/**
 * Re-check a validated configuration against the protocol and safety ceilings
 * its own reader and allocations depend on.
 *
 * A field left at zero would silently read nothing, a bound wider than
 * {@link WIRE_BOUNDS} would write a durable payload the projection then
 * refuses, and a bound wider than {@link CONFIG_CEILINGS} would let a mistyped
 * value drive an unbounded allocation or an unbounded scan. All three are
 * configuration errors, so all three fail at activation.
 * @param config - the schema-validated configuration.
 * @throws {Error} naming every field that cannot produce a readable record.
 */
export function assertConfigBounds(config: TaoluGbdConfig): void {
  if ((config.gatewayUrl ?? '').trim() !== '') {
    // Remote mode executes in the gateway, which carries its own validated
    // configuration; only the request timeout is read here.
    const timeout = config.gatewayRequestTimeoutMs
    if (typeof timeout !== 'number' || !Number.isSafeInteger(timeout) || timeout < 1) {
      throw new Error(`dsh-tool-gbd: invalid configuration: gatewayRequestTimeoutMs must be a positive integer, got ${String(timeout)}`)
    }
    return
  }
  const problems: string[] = []
  for (const field of POSITIVE_FIELDS) {
    const value = config[field]
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
      problems.push(`${field} must be a positive integer, got ${String(value)}`)
    }
  }
  if (!Number.isSafeInteger(config.pubmedMaxRetries) || config.pubmedMaxRetries < 0 || config.pubmedMaxRetries > MAX_PUBMED_RETRIES) {
    problems.push(`pubmedMaxRetries must be 0 or ${String(MAX_PUBMED_RETRIES)}, got ${String(config.pubmedMaxRetries)}`)
  }
  for (const [field, ceiling] of CEILING_FIELDS) {
    const value = config[field]
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value > ceiling) {
      problems.push(`${field} must not exceed ${String(ceiling)}, got ${String(value)}`)
    }
  }
  if (config.dataPath.trim() === '') problems.push('dataPath must not be blank')
  if (config.pubmedBaseUrl.trim() === '') problems.push('pubmedBaseUrl must not be blank')
  if (problems.length > 0) throw new Error(`dsh-tool-gbd: invalid configuration: ${problems.join('; ')}`)
}

/**
 * Whether a configuration value sits inside its ceiling. Exported for the
 * configuration spec, which asserts the exact-limit and over-limit cases.
 * @param field - the configured field name.
 * @param value - the value to check.
 * @returns true when the value is inside its ceiling.
 */
export function withinConfigCeiling(field: keyof TaoluGbdConfig, value: number): boolean {
  const entry = CEILING_FIELDS.find(([name]) => name === field)
  if (entry === undefined) return true
  return Number.isSafeInteger(value) && value <= entry[1]
}

/** Re-exported so one import gives a deployment both the table and its check. */
export { CONFIG_CEILINGS, WIRE_BOUNDS }
