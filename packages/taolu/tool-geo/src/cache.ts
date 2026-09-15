/**
 * The in-process mapping cache, migrated from the archived GEOAI
 * `matrix_cache.py`: the same MD5 key derivation and TTL expiry, bounded to
 * the process lifetime instead of an on-disk directory.
 *
 * The archived cache wrote one JSON file per matrix into a directory beside
 * the module; this package has no configurable cache directory (hidden
 * defaults are not configurable bounds), so the cache holds mapped results in
 * memory. A cache hit therefore spans one process, and the deployment states
 * the TTL it wants through `cacheTtlMs`. Only mapped results are cached: a
 * `notFound` or a network failure is never remembered, so a retry after a
 * transient failure always reaches the source again.
 * @module @deepseek-ai/dsh-tool-geo/cache
 */

import { createHash } from 'node:crypto'
import { MAX_CACHE_ENTRIES } from './constants.ts'
import type { TaoluGeoMappedResult } from './types.ts'

/**
 * The cache key for one query, with the archived kernel's exact derivation:
 * `md5("<gse>_<gpl>")` when a platform is stated, `md5("<gse>")` otherwise.
 * @param gseId - the queried series accession.
 * @param gplId - the queried platform accession, or `''` when none.
 * @returns the hex MD5 digest of the key text.
 */
export function cacheKeyFor(gseId: string, gplId: string): string {
  const key = gplId === '' ? gseId : `${gseId}_${gplId}`
  return createHash('md5').update(key, 'utf8').digest('hex')
}

/** One retained mapped result and the instant it entered the cache. */
interface CacheEntry {
  storedAt: number
  result: TaoluGeoMappedResult
}

/**
 * A bounded, TTL-expiring cache of mapped results. At most
 * {@link MAX_CACHE_ENTRIES} results are retained; inserting into a full cache
 * evicts the least recently set entry.
 */
export class MappingCache {
  #entries = new Map<string, CacheEntry>()

  /**
   * @param ttlMs - the configured entry lifetime in milliseconds.
   */
  constructor(private readonly ttlMs: number) {}

  /**
   * Read one mapped result. An entry older than the TTL is removed on read.
   * @param key - a key from {@link cacheKeyFor}.
   * @returns the cached result, or `undefined` on a miss or an expired entry.
   */
  get(key: string): TaoluGeoMappedResult | undefined {
    const entry = this.#entries.get(key)
    if (entry === undefined) return undefined
    if (Date.now() - entry.storedAt >= this.ttlMs) {
      this.#entries.delete(key)
      return undefined
    }
    return entry.result
  }

  /**
   * Store one mapped result. Setting an existing key refreshes its recency.
   * @param key - a key from {@link cacheKeyFor}.
   * @param result - the mapped result to retain.
   */
  set(key: string, result: TaoluGeoMappedResult): void {
    this.#entries.delete(key)
    if (this.#entries.size >= MAX_CACHE_ENTRIES) {
      for (const oldest of this.#entries.keys()) {
        this.#entries.delete(oldest)
        break
      }
    }
    this.#entries.set(key, { storedAt: Date.now(), result })
  }
}
