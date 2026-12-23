/**
 * Reading the curated Geo dataset library and retaining it beside the index.
 *
 * The curated library is a second, reviewed JSONL source whose lines carry a
 * different shape than the built index — `diseases` as a string list, one
 * `species`/`seqType` text, a `links` object, and the `verified` gate — so this
 * module projects every accepted line into the record shape the search reads
 * and skips, with a count, every line the gate refuses. A configured source is
 * never answered around: a file that cannot be read fails the call by name,
 * and only the cache reads are shared with the index reader.
 * @module @deepseek-ai/dsh-tool-geo-datasets/curated
 */

import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import type { Stats } from 'node:fs'
import {
  GEO_FIELD_BOUNDS,
  GEO_SEQUENCING_TYPE_SEPARATORS,
  GEO_SEQUENCING_TYPES,
} from './constants.ts'
import { TaoluGeoDatasetError } from './errors.ts'
import {
  GEO_INDEX_RETENTION,
  measureRetainedBytes,
  type GeoIndexRetention,
  type GeoLibraryIndex,
} from './library.ts'
import { buildTermIndex } from './match.ts'
import type { GeoDatasetRecord, GeoSequencingType } from './types.ts'

/** The configured bounds one read of the curated library is held to. */
export interface GeoCuratedLimits {
  /** Upper bound on the curated library file's size in bytes. */
  readonly maxCuratedBytes: number
  /** Upper bound on entries read from the curated library. */
  readonly maxRecords: number
}

/** One loaded curated library and the identity of the bytes it was built from. */
export interface GeoCuratedIndex extends GeoLibraryIndex {
  /** Lines that were neither blank nor a gate-accepted entry, each counted. */
  readonly skippedLines: number
}

/** The failure of a curated source this call cannot read. */
function missingCuratedSource(path: string, cause: unknown): TaoluGeoDatasetError {
  const reason = cause instanceof Error ? cause.message : String(cause)
  return new TaoluGeoDatasetError('SOURCE_MISSING', `the curated Geo dataset library ${path} cannot be read: ${reason}`)
}

/** The failure of a curated source wider than the configured byte bound. */
function overBoundCuratedSource(path: string, bytes: number, bound: number): TaoluGeoDatasetError {
  return new TaoluGeoDatasetError(
    'SOURCE_OVER_BOUND',
    `the curated Geo dataset library ${path} is ${String(bytes)} bytes, over the configured ${String(bound)}-byte bound`,
  )
}

/**
 * One text held to a character and UTF-8 byte bound, cut by characters when it
 * outgrows either.
 * @param text - the text as the line carried it.
 * @param bound - the field's character and byte bound.
 * @returns the retained text.
 */
function withinBound(text: string, bound: { chars: number; bytes: number }): string {
  if (text.length <= bound.chars && Buffer.byteLength(text, 'utf8') <= bound.bytes) return text
  let out = text.slice(0, bound.chars)
  while (out.length > 0 && Buffer.byteLength(out, 'utf8') > bound.bytes) out = out.slice(0, -1)
  return out
}

/**
 * One text joined from the line's list or scalar value, the way the source
 * pipeline joined it.
 * @param value - the raw line value.
 * @returns the joined text.
 */
function joinedText(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map(entry => typeof entry === 'string' ? entry.trim() : '').filter(Boolean).join('、')
  }
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * One link kept only when it is an http(s) URL within the link bound; every
 * other value becomes the empty string rather than a link the wire refuses.
 * @param value - the raw link value.
 * @returns the retained link, or the empty string.
 */
function safeHttpLink(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!/^https?:\/\//iu.test(text)) return ''
  return withinBound(text, GEO_FIELD_BOUNDS.link)
}

/**
 * Project one curated line into the record shape the search reads, or reject
 * it: a line that is not an object, does not carry a strictly verified flag,
 * names no accession, names no disease, or joins a disease text wider than the
 * record bound cannot become a dataset row.
 * @param raw - one non-empty line of the curated library, as parsed JSON.
 * @returns the projected record, or `undefined` when the gate refuses the line.
 */
export function normalizeCuratedRecord(raw: unknown): GeoDatasetRecord | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const candidate = raw as Record<string, unknown>
  if (candidate.verified !== true) return undefined
  const gse = typeof candidate.gse === 'string' ? candidate.gse.trim() : ''
  if (gse === '' || gse.length > GEO_FIELD_BOUNDS.gse.chars || Buffer.byteLength(gse, 'utf8') > GEO_FIELD_BOUNDS.gse.bytes) {
    return undefined
  }
  const diseases = Array.isArray(candidate.diseases)
    ? candidate.diseases.map(entry => typeof entry === 'string' ? entry.trim() : '').filter(Boolean)
    : []
  if (diseases.length === 0) return undefined
  const disease = diseases.join('、')
  if (disease.length > GEO_FIELD_BOUNDS.disease.chars || Buffer.byteLength(disease, 'utf8') > GEO_FIELD_BOUNDS.disease.bytes) {
    return undefined
  }
  const links = typeof candidate.links === 'object' && candidate.links !== null && !Array.isArray(candidate.links)
    ? candidate.links as Record<string, unknown>
    : {}
  const groupsRaw = joinedText(candidate.groups)
  const groups = withinBound(groupsRaw, GEO_FIELD_BOUNDS.groups)
  const speciesText = withinBound(joinedText(candidate.species), GEO_FIELD_BOUNDS.species)
  const species = [...new Set(speciesText.split('、').filter(entry => entry !== ''))]
  const seqTypes = [...new Set(
    joinedText(candidate.seqType)
      .split(GEO_SEQUENCING_TYPE_SEPARATORS)
      .map(entry => entry.trim())
      .filter((entry): entry is GeoSequencingType => (GEO_SEQUENCING_TYPES as readonly string[]).includes(entry)),
  )]
  return {
    gse,
    disease,
    diseaseKeywords: diseases,
    terms: [],
    species,
    tissue: withinBound(joinedText(candidate.tissue), GEO_FIELD_BOUNDS.tissue),
    tumorType: '',
    seqTech: withinBound(joinedText(candidate.seqTech), GEO_FIELD_BOUNDS.seqTech),
    seqType: seqTypes,
    hasClinical: false,
    hasPrognosis: false,
    groups,
    groupsTruncated: groups !== groupsRaw,
    geoLink: safeHttpLink(links.geo),
    geo2rLink: safeHttpLink(links.geo2r),
    pubmedLink: safeHttpLink(links.pubmed),
  }
}

/** One retained curated entry: its identity key and the moment it was stored. */
interface GeoCuratedCacheEntry {
  readonly key: string
  readonly storedAt: number
  readonly index: GeoCuratedIndex
}

/**
 * The process's curated-library memo: one entry, keyed by path, size, and
 * modification time, expiring after the configured lifetime. The retention
 * expression is the index reader's {@link GeoIndexRetention} bound shared by
 * both caches.
 */
export class GeoCuratedCache {
  #entry: GeoCuratedCacheEntry | undefined

  /**
   * @param ttlMs - how long a retained library may be served, in milliseconds.
   * @param retention - how much may be retained; the shipped bound by default.
   */
  constructor(
    private readonly ttlMs: number,
    private readonly retention: GeoIndexRetention = GEO_INDEX_RETENTION,
  ) {}

  /** Curated entries this cache currently retains. */
  get size(): number {
    return this.#entry === undefined ? 0 : 1
  }

  /** Accounted UTF-8 bytes of the retained curated library, or 0 when none is retained. */
  get retainedBytes(): number {
    return this.#entry?.index.retainedBytes ?? 0
  }

  /** Drop the retained curated library. */
  evict(): void {
    this.#entry = undefined
  }

  /**
   * Serve the curated library at one path, reading it when the retained one
   * cannot answer. The file is re-statted on every call, so a source removed
   * after activation reports `SOURCE_MISSING` and a replaced one is rebuilt.
   * @param path - the configured curated library path.
   * @param limits - the configured bounds the read is held to.
   * @returns the loaded curated index.
   * @throws {TaoluGeoDatasetError} `SOURCE_MISSING`, `SOURCE_OVER_BOUND`.
   */
  async load(path: string, limits: GeoCuratedLimits): Promise<GeoCuratedIndex> {
    let stats: Stats
    try {
      stats = await stat(path)
    } catch (error: unknown) {
      this.evict()
      throw missingCuratedSource(path, error)
    }
    if (stats.size > limits.maxCuratedBytes) {
      throw overBoundCuratedSource(path, stats.size, limits.maxCuratedBytes)
    }
    const key = `${path}\u0000${String(stats.size)}\u0000${String(stats.mtimeMs)}`
    const held = this.#entry
    if (held !== undefined) {
      if (held.key === key && Date.now() - held.storedAt < this.ttlMs) return held.index
      this.evict()
    }
    let bytes: Buffer
    try {
      bytes = await readFile(path)
    } catch (error: unknown) {
      throw missingCuratedSource(path, error)
    }
    const records: GeoDatasetRecord[] = []
    const lines: string[] = []
    let skippedLines = 0
    let sourceTruncated = false
    for (const line of bytes.toString('utf8').split('\n')) {
      if (line.trim() === '') continue
      if (records.length >= limits.maxRecords) {
        sourceTruncated = true
        break
      }
      let parsed: unknown
      try {
        parsed = JSON.parse(line) as unknown
      } catch {
        skippedLines += 1
        continue
      }
      const record = normalizeCuratedRecord(parsed)
      if (record === undefined) {
        skippedLines += 1
        continue
      }
      records.push(record)
      lines.push(line)
    }
    const termIndex = buildTermIndex(records)
    const index: GeoCuratedIndex = {
      path,
      bytes: stats.size,
      mtimeMs: stats.mtimeMs,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      records,
      termIndex,
      sourceTruncated,
      skippedLines,
      retainedBytes: measureRetainedBytes(lines, termIndex),
    }
    if (this.retention.entries >= 1 && index.retainedBytes <= this.retention.bytes) {
      this.#entry = { key, storedAt: Date.now(), index }
    }
    return index
  }
}
