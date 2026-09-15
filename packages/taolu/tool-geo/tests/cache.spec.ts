/**
 * The migrated `matrix_cache`: the MD5 key derivation matches the archived
 * kernel's key text, entries expire at the configured TTL, a hit answers
 * without a new entry, and the bounded map evicts its oldest entry (V6).
 */

import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { cacheKeyFor, MappingCache } from '../src/cache.ts'
import type { TaoluGeoMappedResult } from '../src/types.ts'

/** A minimal mapped result a cache entry can retain. */
function mappedResult(gseId: string): TaoluGeoMappedResult {
  return {
    outcome: 'mapped',
    metaVersion: 1,
    tool: 'taolu_geo_feasibility',
    gseId,
    gplId: '',
    sourceUrl: `https://ftp.ncbi.nlm.nih.gov/geo/series/x/${gseId}_series_matrix.txt.gz`,
    retrievedAt: '2026-09-13T00:00:00.000Z',
    conclusion: 'conclusion',
    limitations: ['limitation'],
    totalSamples: 2,
    groupingKey: 'tissue',
    groups: { tumor: { count: 1, role: 'disease' }, normal: { count: 1, role: 'control' } },
    samples: { GSM1: { group: 'tumor', role: 'disease', title: 'one', sourceName: 'tumor' } },
  }
}

describe('the MD5 key derivation', () => {
  it('derives md5("<gse>") without a platform and md5("<gse>_<gpl>") with one', () => {
    const md5 = (text: string): string => createHash('md5').update(text, 'utf8').digest('hex')
    expect(cacheKeyFor('GSE31210', '')).toBe(md5('GSE31210'))
    expect(cacheKeyFor('GSE31210', 'GPL570')).toBe(md5('GSE31210_GPL570'))
    // Distinct queries never share an entry.
    expect(cacheKeyFor('GSE31210', '')).not.toBe(cacheKeyFor('GSE31210', 'GPL570'))
  })
})

describe('the TTL behavior', () => {
  it('answers a live entry and drops an expired one on read', async () => {
    const cache = new MappingCache(20)
    const result = mappedResult('GSE1')
    cache.set(cacheKeyFor('GSE1', ''), result)
    expect(cache.get(cacheKeyFor('GSE1', ''))).toBe(result)

    await new Promise(resolve => setTimeout(resolve, 40))
    expect(cache.get(cacheKeyFor('GSE1', ''))).toBeUndefined()
    // The expired entry is gone, not retained as a future hit.
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(cache.get(cacheKeyFor('GSE1', ''))).toBeUndefined()
  })

  it('answers an unknown key with undefined', () => {
    const cache = new MappingCache(60_000)
    expect(cache.get(cacheKeyFor('GSE404', ''))).toBeUndefined()
  })
})

describe('the entry bound', () => {
  it('evicts the least recently set entry when full', () => {
    const cache = new MappingCache(60_000)
    const first = mappedResult('GSE1')
    cache.set(cacheKeyFor('GSE1', ''), first)
    for (let index = 2; index <= 16; index += 1) {
      cache.set(cacheKeyFor(`GSE${String(index)}`, ''), mappedResult(`GSE${String(index)}`))
    }
    expect(cache.get(cacheKeyFor('GSE1', ''))).toBe(first)
    cache.set(cacheKeyFor('GSE17', ''), mappedResult('GSE17'))
    // The oldest entry made room; the newest and a middle entry survive.
    expect(cache.get(cacheKeyFor('GSE1', ''))).toBeUndefined()
    expect(cache.get(cacheKeyFor('GSE8', ''))).toBeDefined()
    expect(cache.get(cacheKeyFor('GSE17', ''))).toBeDefined()
  })

  it('refreshes recency when an existing key is set again', () => {
    const cache = new MappingCache(60_000)
    const refreshed = mappedResult('GSE1')
    cache.set(cacheKeyFor('GSE1', ''), refreshed)
    for (let index = 2; index <= 16; index += 1) {
      cache.set(cacheKeyFor(`GSE${String(index)}`, ''), mappedResult(`GSE${String(index)}`))
    }
    cache.set(cacheKeyFor('GSE1', ''), refreshed)
    cache.set(cacheKeyFor('GSE17', ''), mappedResult('GSE17'))
    expect(cache.get(cacheKeyFor('GSE1', ''))).toBe(refreshed)
    expect(cache.get(cacheKeyFor('GSE2', ''))).toBeUndefined()
  })
})
