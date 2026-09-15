/**
 * The configuration boundary: the schema a deployment's row is validated
 * against, the defaults that are protocol terms rather than deployment choices,
 * and the activation check that rejects a bound no reader could honour.
 */

import { describe, expect, it } from 'vitest'
import { Config, MAX_PUBMED_RETRIES, PUBMED_EUTILS_BASE_URL, assertConfigBounds } from '../src/config.ts'
import type { TaoluLitConfig } from '../src/types.ts'
import { CONFIG_CEILINGS } from '../src/wire.ts'
import { litConfig } from './fixtures/stub.ts'

/** The smallest row a deployment can write: every bound stated, nothing defaulted. */
const REQUIRED_ROW = {
  pubmedRequestTimeoutMs: 15000,
  pubmedMaxTopArticles: 10,
  pubmedMaxSimilarTopics: 3,
  pubmedMaxTitleChars: 512,
  pubmedMaxSourceChars: 256,
  pubmedMaxResponseChars: 524288,
  maxQueryChars: 300,
}

/**
 * Validate one deployment row through the plugin's schema.
 * @param row - the configured fields, before defaults apply.
 * @returns the row with every defaulted field filled in.
 */
function parseRow(row: Record<string, unknown>): Record<string, unknown> {
  return Config(row as unknown as TaoluLitConfig) as unknown as Record<string, unknown>
}

describe('config schema', () => {
  it('defaults only the endpoint, the credential, and the retry count', () => {
    const parsed = parseRow(REQUIRED_ROW)
    expect(parsed.pubmedBaseUrl).toBe(PUBMED_EUTILS_BASE_URL)
    expect(parsed.pubmedApiKey).toBe('')
    expect(parsed.pubmedMaxRetries).toBe(MAX_PUBMED_RETRIES)
    expect(MAX_PUBMED_RETRIES).toBe(1)
    expect(parsed.maxQueryChars).toBe(300)
  })

  it('refuses a retry count above the contract ceiling', () => {
    expect(() => parseRow({ ...REQUIRED_ROW, pubmedMaxRetries: 2 })).toThrow()
  })

  it('holds the request bound at its protocol ceiling', () => {
    expect(CONFIG_CEILINGS.maxQueryChars).toBe(300)
    expect(CONFIG_CEILINGS.pubmedMaxTopArticles).toBe(10)
    expect(CONFIG_CEILINGS.pubmedMaxSimilarTopics).toBe(3)
  })
})

describe('activation bounds', () => {
  it('accepts a configuration inside every ceiling', () => {
    expect(() => assertConfigBounds(litConfig())).not.toThrow()
    expect(() => assertConfigBounds(litConfig({ maxQueryChars: 300, pubmedMaxTopArticles: 10 }))).not.toThrow()
  })

  it('rejects a bound that could not produce a readable record', () => {
    expect(() => assertConfigBounds(litConfig({ maxQueryChars: 0 })))
      .toThrow(/maxQueryChars must be a positive integer, got 0/)
    expect(() => assertConfigBounds(litConfig({ pubmedMaxTitleChars: 1.5 })))
      .toThrow(/pubmedMaxTitleChars must be a positive integer/)
    expect(() => assertConfigBounds(litConfig({ pubmedMaxRetries: 2 })))
      .toThrow(/pubmedMaxRetries must be 0 or 1, got 2/)
    expect(() => assertConfigBounds(litConfig({ pubmedMaxRetries: -1 })))
      .toThrow(/pubmedMaxRetries must be 0 or 1/)
  })

  it('rejects a bound wider than the durable schema accepts', () => {
    expect(() => assertConfigBounds(litConfig({ maxQueryChars: 301 })))
      .toThrow(/maxQueryChars must not exceed 300, got 301/)
    expect(() => assertConfigBounds(litConfig({ pubmedMaxTopArticles: 11 })))
      .toThrow(/pubmedMaxTopArticles must not exceed 10, got 11/)
    expect(() => assertConfigBounds(litConfig({ pubmedMaxSimilarTopics: 4 })))
      .toThrow(/pubmedMaxSimilarTopics must not exceed 3, got 4/)
  })

  it('rejects a blank endpoint and names every problem it found', () => {
    expect(() => assertConfigBounds(litConfig({ pubmedBaseUrl: '  ' }))).toThrow(/pubmedBaseUrl must not be blank/)
    expect(() => assertConfigBounds(litConfig({ pubmedBaseUrl: '', maxQueryChars: 0, pubmedMaxTopArticles: 11 })))
      .toThrow(/dsh-tool-literature: invalid configuration: maxQueryChars must be a positive integer, got 0; pubmedMaxTopArticles must not exceed 10, got 11; pubmedBaseUrl must not be blank/)
  })
})
