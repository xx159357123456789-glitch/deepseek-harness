/**
 * Validated configuration of the literature feasibility capability.
 *
 * Every bound is a validated `Config` field changeable from `cordis.yml`; none
 * is a code constant a deployment cannot move. Two values carry a default
 * because they are protocol terms rather than deployment choices: the PubMed
 * E-utilities base URL (an external service address) and the automatic retry
 * count (this capability's contract allows at most one). Activation checks each
 * bound against the protocol ceiling its own reader enforces, so a deployment
 * cannot configure a payload the durable schema would reject.
 * @module @deepseek-ai/dsh-tool-literature/config
 */

import z from '@deepseek-ai/schemastery'
import type { TaoluLitConfig } from './types.ts'
import { CONFIG_CEILINGS } from './wire.ts'

/** The PubMed E-utilities endpoint every reading step addresses. */
export const PUBMED_EUTILS_BASE_URL = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/'

/**
 * Automatic retries after a temporary PubMed failure. One is the contract
 * ceiling: a second automatic retry would let one call issue more requests than
 * the model asked for.
 */
export const MAX_PUBMED_RETRIES = 1

/**
 * Config schema; every bound is required and activation validates each one.
 * `pubmedApiKey` defaults to the empty string, which is the unauthenticated
 * rate the deployment then runs at.
 */
export const Config: z<TaoluLitConfig> = z.object({
  pubmedBaseUrl: z.string().default(PUBMED_EUTILS_BASE_URL).description('PubMed E-utilities base URL.'),
  pubmedApiKey: z.string().default('').description('Optional NCBI API key; raises the request rate limit and is never persisted.'),
  pubmedRequestTimeoutMs: z.natural().required().description('Cooperative timeout of one PubMed request, ms.'),
  pubmedMaxRetries: z.natural().max(MAX_PUBMED_RETRIES).default(MAX_PUBMED_RETRIES)
    .description('Automatic retries after a temporary PubMed failure; at most 1.'),
  pubmedMaxTopArticles: z.natural().required().description('Upper bound on candidate articles one run reads.'),
  pubmedMaxSimilarTopics: z.natural().required().description('Upper bound on similar topics one run measures.'),
  pubmedMaxTitleChars: z.natural().required().description('Upper bound on characters retained from one article title.'),
  pubmedMaxSourceChars: z.natural().required().description('Upper bound on characters retained from one journal name.'),
  pubmedMaxResponseChars: z.natural().required().description('Upper bound on characters read from one PubMed response.'),
  maxQueryChars: z.natural().required().description('Upper bound on the disease or topic text one call may carry.'),
}) as z<TaoluLitConfig>

/** Configured fields that must be at least 1. */
const POSITIVE_FIELDS: readonly (keyof TaoluLitConfig)[] = [
  'pubmedRequestTimeoutMs',
  'pubmedMaxTopArticles',
  'pubmedMaxSimilarTopics',
  'pubmedMaxTitleChars',
  'pubmedMaxSourceChars',
  'pubmedMaxResponseChars',
  'maxQueryChars',
]

/** Configured fields whose ceiling is a protocol or safety bound. */
const CEILING_FIELDS: readonly (readonly [keyof TaoluLitConfig, number])[] = [
  ['pubmedRequestTimeoutMs', CONFIG_CEILINGS.pubmedRequestTimeoutMs],
  ['pubmedMaxTopArticles', CONFIG_CEILINGS.pubmedMaxTopArticles],
  ['pubmedMaxSimilarTopics', CONFIG_CEILINGS.pubmedMaxSimilarTopics],
  ['pubmedMaxTitleChars', CONFIG_CEILINGS.pubmedMaxTitleChars],
  ['pubmedMaxSourceChars', CONFIG_CEILINGS.pubmedMaxSourceChars],
  ['pubmedMaxResponseChars', CONFIG_CEILINGS.pubmedMaxResponseChars],
  ['maxQueryChars', CONFIG_CEILINGS.maxQueryChars],
]

/**
 * Re-check a validated configuration against the protocol and safety ceilings
 * its own reader depends on.
 *
 * A field left at zero would silently read nothing, a bound wider than
 * {@link CONFIG_CEILINGS} would write a durable payload the wire schemas then
 * refuse, and a non-integer bound would drive an unbounded allocation. All three
 * are configuration errors, so all three fail at activation.
 * @param config - the schema-validated configuration.
 * @throws {Error} naming every field that cannot produce a readable record.
 */
export function assertConfigBounds(config: TaoluLitConfig): void {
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
  if (config.pubmedBaseUrl.trim() === '') problems.push('pubmedBaseUrl must not be blank')
  if (problems.length > 0) throw new Error(`dsh-tool-literature: invalid configuration: ${problems.join('; ')}`)
}
