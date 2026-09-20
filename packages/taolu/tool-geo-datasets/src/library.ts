/**
 * Reading the built Geo dataset index and retaining it for a configured while.
 *
 * The index is one JSONL file of roughly 132 MB and 146,258 records, so it is
 * read once per process and the derived index is memoized. The memo lives on
 * the plugin fiber — the cache instance a plugin activation creates — rather
 * than in module scope, because registrations are effects and a module-level
 * cache would outlive the fiber that owns it.
 *
 * Every call re-stats the file first: a source removed after activation reports
 * `SOURCE_MISSING`, and a source replaced after activation is rebuilt instead
 * of answered from the stale index. The entry is keyed by path, size, and
 * modification time, and expires after the configured `cacheTtlMs`, because a
 * parsed index of the shipped size accounts for roughly 200 MB of live strings.
 *
 * A cold cache read by concurrent calls may build the index more than once; the
 * retained entry then serves every later call.
 * @module @deepseek-ai/dsh-tool-geo-datasets/library
 */

import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import type { Stats } from 'node:fs'
import { GEO_INDEX_MAX_ENTRIES, GEO_INDEX_MAX_RETAINED_BYTES } from './constants.ts'
import { TaoluGeoDatasetError } from './errors.ts'
import { buildTermIndex, type GeoTermIndex } from './match.ts'
import type { GeoDatasetRecord } from './types.ts'

/** The configured bounds one read of the index is held to. */
export interface GeoLibraryLimits {
  /** Upper bound on the index file's size in bytes. */
  readonly maxLibraryBytes: number
  /** Upper bound on records read from the index. */
  readonly maxRecords: number
}

/** One loaded index and the identity of the bytes it was built from. */
export interface GeoLibraryIndex {
  /** The path this index was read from. */
  readonly path: string
  /** Bytes of the index file this read consumed. */
  readonly bytes: number
  /** Modification time of that file, ms since epoch. */
  readonly mtimeMs: number
  /** SHA-256 of the file bytes this read consumed. */
  readonly sha256: string
  /** The records this read parsed, in file order. */
  readonly records: readonly GeoDatasetRecord[]
  /** The term index over {@link records}. */
  readonly termIndex: GeoTermIndex
  /** Whether the file held more records than the configured record bound. */
  readonly sourceTruncated: boolean
  /** Accounted UTF-8 bytes of the text this index retains. */
  readonly retainedBytes: number
}

/** How much of one process's memory retained index entries may account for. */
export interface GeoIndexRetention {
  /** Index entries one cache may hold at once. */
  readonly entries: number
  /** Accounted UTF-8 bytes of retained records and index keys. */
  readonly bytes: number
}

/**
 * The shipped retention bound: one index, up to 512 MB of accounted text.
 *
 * The index of the shipped library accounts for roughly 200 MB, which is why
 * the entry's lifetime is the configured `cacheTtlMs` rather than the process
 * lifetime.
 */
export const GEO_INDEX_RETENTION: GeoIndexRetention = {
  entries: GEO_INDEX_MAX_ENTRIES,
  bytes: GEO_INDEX_MAX_RETAINED_BYTES,
}

/** One retained index: its identity key and the moment it was stored. */
interface GeoCacheEntry {
  readonly key: string
  readonly storedAt: number
  readonly index: GeoLibraryIndex
}

/** The text fields every record must carry as a string. */
const RECORD_TEXT_FIELDS = [
  'gse', 'disease', 'tissue', 'tumorType', 'seqTech', 'groups', 'geoLink', 'geo2rLink', 'pubmedLink',
] as const

/** The multi-valued fields every record must carry as a string list. */
const RECORD_LIST_FIELDS = ['diseaseKeywords', 'terms', 'species', 'seqType'] as const

/** The flag fields every record must carry as a boolean. */
const RECORD_FLAG_FIELDS = ['hasClinical', 'hasPrognosis', 'groupsTruncated'] as const

/** The failure of a source this call cannot read. */
function missingSource(path: string, cause: unknown): TaoluGeoDatasetError {
  const reason = cause instanceof Error ? cause.message : String(cause)
  return new TaoluGeoDatasetError('SOURCE_MISSING', `the Geo dataset index ${path} cannot be read: ${reason}`)
}

/** The failure of a source wider than the configured byte bound. */
function overBoundSource(path: string, bytes: number, bound: number): TaoluGeoDatasetError {
  return new TaoluGeoDatasetError(
    'SOURCE_OVER_BOUND',
    `the Geo dataset index ${path} is ${String(bytes)} bytes, over the configured ${String(bound)}-byte bound`,
  )
}

/** The failure of one unreadable line of the index. */
function invalidLine(lineNumber: number, problem: string): TaoluGeoDatasetError {
  return new TaoluGeoDatasetError('INVALID_LIBRARY', `line ${String(lineNumber)} of the Geo dataset index ${problem}`)
}

/**
 * Parse one JSONL line into a record, checking the fields the search reads.
 *
 * The file is a durable boundary, where static typing proves nothing, so a
 * drifted or truncated line fails the call by name instead of reaching the
 * index as `undefined`.
 * @param line - one non-empty line of the index.
 * @param lineNumber - the line's one-based number in the file, for the failure message.
 * @returns the parsed record.
 * @throws {TaoluGeoDatasetError} `INVALID_LIBRARY` naming the line and the missing field.
 */
export function parseLibraryRecord(line: string, lineNumber: number): GeoDatasetRecord {
  let parsed: unknown
  try {
    parsed = JSON.parse(line)
  } catch (error: unknown) {
    // `JSON.parse` reports the offset of the first unparsable character, which
    // is the whole reason this line cannot become a record.
    throw invalidLine(lineNumber, `is not JSON: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw invalidLine(lineNumber, 'is not a JSON object')
  }
  const candidate = parsed as Record<string, unknown>
  for (const field of RECORD_TEXT_FIELDS) {
    if (typeof candidate[field] !== 'string') throw invalidLine(lineNumber, `has no string ${field}`)
  }
  for (const field of RECORD_LIST_FIELDS) {
    const value = candidate[field]
    if (!Array.isArray(value) || value.some(entry => typeof entry !== 'string')) {
      throw invalidLine(lineNumber, `has no string list ${field}`)
    }
  }
  for (const field of RECORD_FLAG_FIELDS) {
    if (typeof candidate[field] !== 'boolean') throw invalidLine(lineNumber, `has no boolean ${field}`)
  }
  // Every field this record is read for was checked above; the remaining
  // declared fields are the ones the build writes and the search never reads.
  return candidate as unknown as GeoDatasetRecord
}

/**
 * The accounted size of one retained index.
 *
 * The account is the UTF-8 size of the record lines and of the index's keys,
 * which is what the parsed index actually holds beyond the transient file
 * buffer.
 * @param lines - the record lines the index was parsed from.
 * @param termIndex - the term index built over them.
 * @returns the accounted UTF-8 bytes.
 */
export function measureRetainedBytes(lines: readonly string[], termIndex: GeoTermIndex): number {
  let bytes = 0
  for (const line of lines) bytes += Buffer.byteLength(line, 'utf8')
  for (const key of termIndex.keys()) bytes += Buffer.byteLength(key, 'utf8')
  return bytes
}

/** Whether an index of this accounted size may be retained. */
function retains(retention: GeoIndexRetention, accountedBytes: number): boolean {
  return retention.entries >= 1 && accountedBytes <= retention.bytes
}

/** Read the index file, reporting a source that vanished after the stat. */
async function readIndexBytes(path: string): Promise<Buffer> {
  try {
    return await readFile(path)
  } catch (error: unknown) {
    throw missingSource(path, error)
  }
}

/**
 * Read and parse one index file.
 * @param path - the index path.
 * @param stats - the stat this read was decided on.
 * @param limits - the configured bounds the read is held to.
 * @returns the loaded index.
 * @throws {TaoluGeoDatasetError} `SOURCE_MISSING` when the file vanished, `INVALID_LIBRARY` for a malformed line.
 */
async function readLibrary(path: string, stats: Stats, limits: GeoLibraryLimits): Promise<GeoLibraryIndex> {
  const bytes = await readIndexBytes(path)
  const records: GeoDatasetRecord[] = []
  const lines: string[] = []
  let sourceTruncated = false
  for (const [offset, line] of bytes.toString('utf8').split('\n').entries()) {
    if (line.trim() === '') continue
    if (records.length >= limits.maxRecords) {
      sourceTruncated = true
      break
    }
    records.push(parseLibraryRecord(line, offset + 1))
    lines.push(line)
  }
  const termIndex = buildTermIndex(records)
  return {
    path,
    bytes: stats.size,
    mtimeMs: stats.mtimeMs,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    records,
    termIndex,
    sourceTruncated,
    retainedBytes: measureRetainedBytes(lines, termIndex),
  }
}

/**
 * The process's index memo: one entry, keyed by path, size, and modification
 * time, expiring after the configured lifetime.
 */
export class GeoLibraryCache {
  #entry: GeoCacheEntry | undefined

  /**
   * @param ttlMs - how long a retained index may be served, in milliseconds.
   * @param retention - how much may be retained; the shipped bound by default.
   */
  constructor(
    private readonly ttlMs: number,
    private readonly retention: GeoIndexRetention = GEO_INDEX_RETENTION,
  ) {}

  /** Index entries this cache currently retains. */
  get size(): number {
    return this.#entry === undefined ? 0 : 1
  }

  /** Accounted UTF-8 bytes of the retained index, or 0 when none is retained. */
  get retainedBytes(): number {
    return this.#entry?.index.retainedBytes ?? 0
  }

  /**
   * Drop the retained index.
   *
   * Exported behaviour rather than a private detail: an oversized or superseded
   * entry is dropped through the same path a test drives.
   */
  evict(): void {
    this.#entry = undefined
  }

  /**
   * Serve the index at one path, reading it when the retained one cannot answer.
   *
   * The file is re-statted on every call, so a source removed after activation
   * reports `SOURCE_MISSING` and a source replaced afterwards is rebuilt. An
   * index wider than what this cache may retain answers this call and is
   * dropped, so a drifted library cannot pin memory past the retention bound.
   * @param path - the configured index path.
   * @param limits - the configured bounds the read is held to.
   * @returns the loaded index.
   * @throws {TaoluGeoDatasetError} `SOURCE_MISSING`, `SOURCE_OVER_BOUND`, or `INVALID_LIBRARY`.
   */
  async load(path: string, limits: GeoLibraryLimits): Promise<GeoLibraryIndex> {
    let stats: Stats
    try {
      stats = await stat(path)
    } catch (error: unknown) {
      // The file this entry described is gone, so the entry describes no live
      // source; it is dropped before the read is even attempted.
      this.evict()
      throw missingSource(path, error)
    }
    if (stats.size > limits.maxLibraryBytes) throw overBoundSource(path, stats.size, limits.maxLibraryBytes)
    const key = `${path}\u0000${String(stats.size)}\u0000${String(stats.mtimeMs)}`
    const held = this.#entry
    if (held !== undefined) {
      if (held.key === key && Date.now() - held.storedAt < this.ttlMs) return held.index
      this.evict()
    }
    const index = await readLibrary(path, stats, limits)
    if (retains(this.retention, index.retainedBytes)) {
      this.#entry = { key, storedAt: Date.now(), index }
    }
    return index
  }
}
