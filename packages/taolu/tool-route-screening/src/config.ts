/**
 * Validated configuration of the route screening capability.
 *
 * Every value is a validated `Config` field changeable from `cordis.yml`; none
 * is a code constant that a deployment cannot move. One value carries a
 * default because it is a protocol term rather than a deployment choice: the
 * PubMed E-utilities base URL (an external service address). Every bound is
 * required, and activation checks each one against the safety ceiling its own
 * reader enforces, so a deployment cannot configure a payload its reader would
 * reject or an allocation nothing bounds.
 * @module @deepseek-ai/dsh-tool-route-screening/config
 */

import z from '@deepseek-ai/schemastery'
import type { TaoluRouteScreeningConfig } from './types.ts'

/** The PubMed E-utilities endpoint both reading steps address. */
export const PUBMED_EUTILS_BASE_URL = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/'

/**
 * Safety ceilings for configuration fields whose value drives real work or a
 * real allocation. A deployment picks a value at or below its ceiling; the
 * ceiling exists so a mistyped field cannot become an unbounded buffer or a
 * request that never returns. `pubmedMaxArticles` caps at five because the
 * research-rules kernel screens only the first five articles of a result:
 * reading more would fetch evidence no rule reads.
 */
export const CONFIG_CEILINGS = {
  /** Characters in the disease query. */
  maxQueryChars: 512,
  /** Characters in the draft narrative. */
  maxDraftChars: 32_768,
  /** Cooperative timeout of one PubMed request, ms. */
  pubmedRequestTimeoutMs: 120_000,
  /** Articles read per route. */
  pubmedMaxArticles: 5,
  /** Characters retained from one article title. */
  pubmedMaxTitleChars: 1024,
  /** Characters retained from one article abstract. */
  pubmedMaxAbstractChars: 8192,
  /** Characters read from one PubMed response body. */
  pubmedMaxResponseChars: 1024 * 1024,
} as const

/** Config schema; every bound is required, and activation validates each one. */
export const Config: z<TaoluRouteScreeningConfig> = z.object({
  maxQueryChars: z.natural().required().description('Upper bound on the disease query text one call may carry.'),
  maxDraftChars: z.natural().required().description('Upper bound on the draft narrative one call may carry.'),
  pubmedBaseUrl: z.string().default(PUBMED_EUTILS_BASE_URL).description('PubMed E-utilities base URL.'),
  pubmedRequestTimeoutMs: z.natural().required().description('Cooperative timeout of one PubMed request, ms.'),
  pubmedMaxArticles: z.natural().required()
    .description('Upper bound on articles read per route; the screening rules read at most five.'),
  pubmedMaxTitleChars: z.natural().required().description('Upper bound on characters retained from one article title.'),
  pubmedMaxAbstractChars: z.natural().required().description('Upper bound on characters retained from one article abstract.'),
  pubmedMaxResponseChars: z.natural().required().description('Upper bound on characters read from one PubMed response.'),
})

/** Configured fields that must be at least 1. */
const POSITIVE_FIELDS: readonly (keyof TaoluRouteScreeningConfig)[] = [
  'maxQueryChars',
  'maxDraftChars',
  'pubmedRequestTimeoutMs',
  'pubmedMaxArticles',
  'pubmedMaxTitleChars',
  'pubmedMaxAbstractChars',
  'pubmedMaxResponseChars',
]

/** Configured fields whose ceiling is a protocol or safety bound. */
const CEILING_FIELDS: readonly (readonly [keyof TaoluRouteScreeningConfig, number])[] = [
  ['maxQueryChars', CONFIG_CEILINGS.maxQueryChars],
  ['maxDraftChars', CONFIG_CEILINGS.maxDraftChars],
  ['pubmedRequestTimeoutMs', CONFIG_CEILINGS.pubmedRequestTimeoutMs],
  ['pubmedMaxArticles', CONFIG_CEILINGS.pubmedMaxArticles],
  ['pubmedMaxTitleChars', CONFIG_CEILINGS.pubmedMaxTitleChars],
  ['pubmedMaxAbstractChars', CONFIG_CEILINGS.pubmedMaxAbstractChars],
  ['pubmedMaxResponseChars', CONFIG_CEILINGS.pubmedMaxResponseChars],
]

/**
 * Re-check a validated configuration against the safety ceilings its own
 * reader and allocations depend on.
 *
 * A field left at zero would silently read nothing, and a bound wider than
 * {@link CONFIG_CEILINGS} would let a mistyped value drive an unbounded
 * allocation or an unbounded scan. Both are configuration errors, so both
 * fail at activation.
 * @param config - the schema-validated configuration.
 * @throws {Error} naming every field that cannot produce a readable record.
 */
export function assertConfigBounds(config: TaoluRouteScreeningConfig): void {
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
  if (config.pubmedBaseUrl.trim() === '') problems.push('pubmedBaseUrl must not be blank')
  if (problems.length > 0) throw new Error(`dsh-tool-route-screening: invalid configuration: ${problems.join('; ')}`)
}
