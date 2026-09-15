/**
 * The series-matrix reader and parser migrated from the archived GEOAI kernel
 * (`geo_sample_mapper.py`), rebuilt as bounded async steps.
 *
 * Three facts shape this module. Every request URL is checked against
 * `ALLOWED_OUTBOUND_PREFIXES` in the same operation that issues it. The
 * response is a gzip file whose metadata section is all the capability needs,
 * so the reader inflates stream-wise and cuts at
 * `!series_matrix_table_begin`, never transferring the expression table
 * behind it. And the archived kernel's `except Exception: return []` — which
 * reported a network failure as "no matrix file" — is replaced by a closed
 * outcome union: `notFound` (HTTP 404 only), `networkError` (timeouts,
 * connection failures, other non-2xx answers), and `parseError` (content
 * arrived but is not a readable gzip matrix) are distinct values, and none of
 * them is shaped like a successful extraction.
 * @module @deepseek-ai/dsh-tool-geo/matrix
 */

import { Readable, Transform, Writable, type TransformCallback } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGunzip } from 'node:zlib'
import { deadline, timeoutOf } from '@deepseek-ai/dsh-timeout'
import {
  ALLOWED_OUTBOUND_PREFIXES,
  CONTROL_INDICATORS,
  GROUPING_CARDINALITY_ANCHOR,
  MAX_GROUPING_VALUES,
  MIN_GROUPING_VALUES,
  SERIES_MATRIX_TABLE_BEGIN,
} from './constants.ts'
import { WIRE_BOUNDS } from './wire.ts'
import type { TaoluGeoConfig, TaoluGeoGroupRole, TaoluGeoGroupSummary, TaoluGeoSampleRecord } from './types.ts'

/** Timeout reason code, so a deadline is distinguishable from caller cancellation. */
export const GEO_FETCH_TIMEOUT_CODE = 'TAOLU_GEO_FETCH_TIMEOUT'

/** The fetch face this capability issues requests through; injected for specs. */
export type FetchLike = (url: string, init: {
  headers: Record<string, string>
  signal: AbortSignal
}) => Promise<Response>

/** One bounded request's outcome. `notFound` is HTTP 404 and nothing else. */
export type MatrixFetchOutcome =
  | { kind: 'lines'; lines: string[]; url: string }
  | { kind: 'notFound'; url: string; detail: string }
  | { kind: 'networkError'; url: string; detail: string }
  | { kind: 'parseError'; url: string; detail: string }
  | { kind: 'limitExceeded'; url: string; detail: string }

/** The multi-platform discovery's outcome. */
export type DiscoveryOutcome =
  | { kind: 'platforms'; platforms: string[]; url: string }
  | { kind: 'notFound'; url: string; detail: string }
  | { kind: 'networkError'; url: string; detail: string }
  | { kind: 'limitExceeded'; url: string; detail: string }

/** The sample structure one matrix parses into. */
export interface ExtractedMapping {
  /** Number of samples the matrix reports; at least 1. */
  totalSamples: number
  /** The characteristics field the grouping heuristic selected, `''` when none. */
  groupingKey: string
  /** Group label to summary, widest count first. */
  groups: Record<string, TaoluGeoGroupSummary>
  /** Sample accession to record, in matrix column order. */
  samples: Record<string, TaoluGeoSampleRecord>
}

/** What parsing one metadata section produced. */
export type ExtractionOutcome =
  | { kind: 'mapped'; mapping: ExtractedMapping }
  | { kind: 'parseError'; detail: string }
  | { kind: 'limitExceeded'; detail: string }

/**
 * Build the series-matrix URL, exactly the archived kernel's address scheme:
 * the series prefix with `nnn` filled in, the series directory, and the
 * optional platform-specific file.
 * @param gseId - a validated series accession.
 * @param gplId - the platform accession, or `''` for the platform-free file.
 * @returns the absolute matrix URL.
 */
export function buildMatrixUrl(gseId: string, gplId: string): string {
  const prefix = gseId.slice(0, -3)
  const file = gplId === '' ? `${gseId}_series_matrix.txt.gz` : `${gseId}-${gplId}_series_matrix.txt.gz`
  return `https://ftp.ncbi.nlm.nih.gov/geo/series/${prefix}nnn/${gseId}/matrix/${file}`
}

/**
 * Build the matrix directory URL the multi-platform discovery lists.
 * @param gseId - a validated series accession.
 * @returns the absolute directory URL.
 */
export function buildMatrixListUrl(gseId: string): string {
  const prefix = gseId.slice(0, -3)
  return `https://ftp.ncbi.nlm.nih.gov/geo/series/${prefix}nnn/${gseId}/matrix/`
}

/**
 * Check one URL against the outbound allowlist before anything is issued.
 * @param url - the URL a request is about to address.
 * @throws {Error} when the URL does not start with an allowed origin prefix.
 */
export function assertAllowedOutboundUrl(url: string): void {
  for (const prefix of ALLOWED_OUTBOUND_PREFIXES) {
    if (url.startsWith(prefix)) return
  }
  throw new Error(`outbound URL ${JSON.stringify(url)} is not on the allowlist`)
}

/**
 * The request identity header: the configured token plus the configured
 * contact address, in the shape the archived kernel sent
 * (`GEO-Dataset-Search (contact)`).
 * @param config - validated deployment configuration.
 * @returns the `user-agent` header value.
 */
export function userAgentFor(config: TaoluGeoConfig): string {
  return `${config.userAgent} (${config.ncbiEmail})`
}

/** Sentinel: the metadata section ended, so the transfer is cut here. */
class TableReached extends Error {
  constructor() {
    super('the series-matrix table began')
  }
}

/** Sentinel: the compressed stream exceeded its byte bound. */
class CompressedOverBound extends Error {
  constructor() {
    super('the compressed response exceeded the byte bound')
  }
}

/** Sentinel: the inflated stream exceeded its byte bound. */
class DecompressedOverBound extends Error {
  constructor() {
    super('the inflated response exceeded the byte bound')
  }
}

/** Transform that refuses a compressed stream wider than its bound. */
class ByteCapTransform extends Transform {
  #total = 0

  /**
   * @param maxBytes - the compressed-stream byte bound.
   */
  constructor(private readonly maxBytes: number) {
    super()
  }

  /**
   * Forward one chunk or cut the stream.
   * @param chunk - one compressed chunk.
   * @param _encoding - unused encoding argument.
   * @param callback - completion callback carrying the bound sentinel.
   */
  override _transform(chunk: Buffer, _encoding: string, callback: TransformCallback): void {
    this.#total += chunk.byteLength
    if (this.#total > this.maxBytes) {
      callback(new CompressedOverBound())
      return
    }
    callback(null, chunk)
  }
}

/**
 * Writable that decodes, splits rows, and stops at the table marker. Invalid
 * UTF-8 sequences are replaced, matching the archived kernel's
 * `decode('utf-8', errors='replace')`.
 */
class MetadataLineSink extends Writable {
  /** Metadata rows collected before the table marker. */
  readonly lines: string[] = []
  #buffer = ''
  #decodedBytes = 0

  /**
   * @param maxBytes - the inflated-stream byte bound.
   */
  constructor(private readonly maxBytes: number) {
    super()
  }

  /**
   * Decode one inflated chunk, emit complete rows, and stop at the marker.
   * @param chunk - one inflated chunk.
   * @param _encoding - unused encoding argument.
   * @param callback - completion callback carrying the cut or bound sentinel.
   */
  override _write(chunk: Buffer, _encoding: string, callback: (error?: Error | null) => void): void {
    this.#decodedBytes += chunk.byteLength
    if (this.#decodedBytes > this.maxBytes) {
      callback(new DecompressedOverBound())
      return
    }
    this.#buffer += chunk.toString('utf8')
    let index = this.#buffer.indexOf('\n')
    while (index >= 0) {
      const line = this.#buffer.slice(0, index)
      this.#buffer = this.#buffer.slice(index + 1)
      const stripped = line.replace(/[\r\n]+$/u, '')
      if (stripped.trim().toLowerCase() === SERIES_MATRIX_TABLE_BEGIN) {
        callback(new TableReached())
        return
      }
      this.lines.push(stripped)
      index = this.#buffer.indexOf('\n')
    }
    callback()
  }

  /**
   * Flush the trailing row of a stream that never reached the marker.
   * @param callback - completion callback.
   */
  override _final(callback: (error?: Error | null) => void): void {
    const line = this.#buffer.replace(/[\r\n]+$/u, '')
    if (line.trim() !== '') this.lines.push(line)
    this.#buffer = ''
    callback()
  }
}

/**
 * The failure variants the plain (non-gzip) pipeline can reach: without a
 * zlib stage there is nothing that can fail to inflate.
 */
type PlainTransferOutcome =
  | { kind: 'lines'; lines: string[]; url: string }
  | { kind: 'networkError'; url: string; detail: string }
  | { kind: 'limitExceeded'; url: string; detail: string }

/**
 * Transfer one gzip response body into metadata rows under both byte bounds.
 *
 * The compressed and the inflated byte counters are checked chunk-wise, and
 * the pipeline is torn down as soon as the table marker appears, so the
 * source stops sending. A body that is not a readable gzip file is a
 * `parseError`, not an absence.
 * @param body - the response body stream.
 * @param url - the URL the body came from, carried onto failures.
 * @param maxBytes - the byte bound applied to the compressed and the inflated stream.
 * @returns the metadata rows, or the bounded failure the transfer hit.
 */
async function readGzipLines(
  body: ReadableStream<Uint8Array>,
  url: string,
  maxBytes: number,
): Promise<Extract<MatrixFetchOutcome, { kind: 'lines' | 'networkError' | 'parseError' | 'limitExceeded' }>> {
  const sink = new MetadataLineSink(maxBytes)
  try {
    const source = Readable.fromWeb(body as import('node:stream/web').ReadableStream<Uint8Array>)
    await pipeline(source, new ByteCapTransform(maxBytes), createGunzip(), sink)
    return { kind: 'lines', lines: sink.lines, url }
  } catch (error: unknown) {
    if (error instanceof TableReached) return { kind: 'lines', lines: sink.lines, url }
    if (error instanceof CompressedOverBound) {
      return { kind: 'limitExceeded', url, detail: `the compressed response exceeded the configured ${String(maxBytes)}-byte bound` }
    }
    if (error instanceof DecompressedOverBound) {
      return { kind: 'limitExceeded', url, detail: `the inflated response exceeded the configured ${String(maxBytes)}-byte bound` }
    }
    const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : ''
    const detail = error instanceof Error ? error.message : String(error)
    // zlib failures carry a `Z_*` code or the header-check message; everything
    // else on this path is the transfer itself failing.
    if (code.startsWith('Z_') || detail.includes('header')) {
      return { kind: 'parseError', url, detail: `the response is not a readable gzip matrix: ${detail}` }
    }
    return { kind: 'networkError', url, detail: `the response body could not be read: ${detail}` }
  }
}

/**
 * Transfer one plain-text response body into rows under the byte bound, the
 * directory listing's pipeline.
 * @param body - the response body stream.
 * @param url - the URL the body came from, carried onto failures.
 * @param maxBytes - the byte bound applied to the transfer.
 * @returns the rows, or the bounded failure the transfer hit.
 */
async function readPlainLines(
  body: ReadableStream<Uint8Array>,
  url: string,
  maxBytes: number,
): Promise<PlainTransferOutcome> {
  const sink = new MetadataLineSink(maxBytes)
  try {
    const source = Readable.fromWeb(body as import('node:stream/web').ReadableStream<Uint8Array>)
    await pipeline(source, new ByteCapTransform(maxBytes), sink)
    return { kind: 'lines', lines: sink.lines, url }
  } catch (error: unknown) {
    if (error instanceof TableReached) return { kind: 'lines', lines: sink.lines, url }
    if (error instanceof CompressedOverBound) {
      return { kind: 'limitExceeded', url, detail: `the response exceeded the configured ${String(maxBytes)}-byte bound` }
    }
    const detail = error instanceof Error ? error.message : String(error)
    return { kind: 'networkError', url, detail: `the response body could not be read: ${detail}` }
  }
}

/**
 * Fetch one bounded body and hand it to the caller's reader. The allowlist
 * check runs here, the deadline fuses caller cancellation with the configured
 * timeout, HTTP 404 is the only `notFound`, and every other non-2xx status is
 * a `networkError`.
 * @param fetch - the fetch face to issue the request through.
 * @param url - the absolute URL to read.
 * @param config - validated deployment configuration.
 * @param signal - the caller's cancellation signal.
 * @param readBody - turns the response body into the step's rows, with the
 * failure type that reader can reach.
 * @returns the rows, or the distinct failure the fetch hit.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
async function fetchBounded<T extends MatrixFetchOutcome>(
  fetch: FetchLike,
  url: string,
  config: TaoluGeoConfig,
  signal: AbortSignal,
  readBody: (body: ReadableStream<Uint8Array>) => Promise<T>,
): Promise<T> {
  assertAllowedOutboundUrl(url)
  using bound = deadline(signal, config.requestTimeoutMs, GEO_FETCH_TIMEOUT_CODE)
  if (signal.aborted) throw abortError()
  let response: Response
  try {
    response = await fetch(url, { headers: { 'user-agent': userAgentFor(config) }, signal: bound.signal })
  } catch (error: unknown) {
    // Caller cancellation wins over a deadline that fired in the same tick.
    if (signal.aborted) throw abortError()
    const timedOut = timeoutOf(bound.signal, GEO_FETCH_TIMEOUT_CODE) !== undefined
    const detail = error instanceof Error ? error.message : String(error)
    return {
      kind: 'networkError',
      url,
      detail: timedOut
        ? `the request did not answer within ${String(config.requestTimeoutMs)}ms`
        : `the request could not be reached: ${detail}`,
    } as T
  }
  if (signal.aborted) throw abortError()
  if (response.status === 404) return { kind: 'notFound', url, detail: `the source answered HTTP 404 for ${url}` } as T
  if (!response.ok) return { kind: 'networkError', url, detail: `the source answered HTTP ${String(response.status)}` } as T
  if (response.body === null) return { kind: 'networkError', url, detail: 'the response carried no body' } as T
  return await readBody(response.body)
}

/**
 * Fetch one series matrix and return its metadata rows under every bound.
 *
 * This is the single matrix request owner. The allowlist check runs here, the
 * deadline fuses caller cancellation with the configured timeout, HTTP 404 is
 * the only `notFound`, every other non-2xx status is a `networkError`, and a
 * body that is not a readable gzip file is a `parseError`.
 * @param fetch - the fetch face to issue the request through.
 * @param url - the absolute matrix URL to read.
 * @param config - validated deployment configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the metadata rows, or the distinct failure the fetch hit.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function fetchMatrixLines(
  fetch: FetchLike,
  url: string,
  config: TaoluGeoConfig,
  signal: AbortSignal,
): Promise<MatrixFetchOutcome> {
  return await fetchBounded(fetch, url, config, signal, body => readGzipLines(body, url, config.maxMatrixBytes))
}

/**
 * Discover the platform-specific matrix files of a multi-platform series.
 *
 * The archived kernel wrapped this step in `except Exception: return []`,
 * which turned a failed directory read into "no matrix files" and, one step
 * later, into a false `notFound`. The fix is the outcome union: a directory
 * read that does not complete stays a `networkError` and never becomes a
 * `notFound`.
 * @param fetch - the fetch face to issue the request through.
 * @param gseId - a validated series accession.
 * @param config - validated deployment configuration.
 * @param signal - the caller's cancellation signal.
 * @returns the platform ids the directory lists, or the distinct failure.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function discoverMultiGplPlatforms(
  fetch: FetchLike,
  gseId: string,
  config: TaoluGeoConfig,
  signal: AbortSignal,
): Promise<DiscoveryOutcome> {
  const url = buildMatrixListUrl(gseId)
  // The directory listing is a plain-text index, not a gzip file, so its
  // failure union cannot carry a parse error.
  const outcome = await fetchBounded(fetch, url, config, signal, body => readPlainLines(body, url, config.maxMatrixBytes))
  if (outcome.kind !== 'lines') return outcome
  const pattern = new RegExp(`${gseId}-(GPL\\d+)_series_matrix\\.txt\\.gz`, 'gu')
  const platforms = [...outcome.lines.join('\n').matchAll(pattern)]
    .map(match => match[1])
    .filter((platform): platform is string => platform !== undefined)
  return { kind: 'platforms', platforms, url }
}

/**
 * The `AbortError` the tool registry recognizes as caller cancellation.
 * @returns the cancellation error.
 */
export function abortError(): DOMException {
  return new DOMException('the GEO sample-structure call was cancelled', 'AbortError')
}

/**
 * Whether a value contains any control indicator, with the archived kernel's
 * substring semantics.
 * @param label - the group label or characteristics value.
 * @returns whether a control indicator occurs in the lower-cased value.
 */
function hasControlIndicator(label: string): boolean {
  const lower = label.toLowerCase()
  return CONTROL_INDICATORS.some(indicator => lower.includes(indicator))
}

/**
 * The preliminary role of one group label.
 * @param label - the group label, possibly empty.
 * @returns `control` when an indicator occurs in the label, `disease` otherwise.
 */
function classifyRole(label: string): TaoluGeoGroupRole {
  return hasControlIndicator(label) ? 'control' : 'disease'
}

/**
 * The grouping key whose distinct values best separate the samples: the
 * archived kernel's heuristic — among the characteristics keys with a
 * moderate distinct-value count, prefer keys whose values contain a control
 * indicator, then the cardinality closest to the anchor, then the earlier row.
 * @param parsedRows - one `(key, value)` pair per sample, for every
 * characteristics row.
 * @returns the selected key, or `''` when no key qualifies.
 */
function determineGroupingKey(parsedRows: readonly (readonly [string, string])[][]): string {
  const candidates: { key: string; uniqueCount: number; hasControl: boolean }[] = []
  for (const row of parsedRows) {
    const key = row[0]?.[0]
    if (key === undefined || key === '') continue
    const uniqueValues = new Set(row.map(([, value]) => value).filter(value => value !== ''))
    const uniqueCount = uniqueValues.size
    if (uniqueCount < MIN_GROUPING_VALUES || uniqueCount > MAX_GROUPING_VALUES) continue
    candidates.push({ key, uniqueCount, hasControl: [...uniqueValues].some(value => hasControlIndicator(value)) })
  }
  if (candidates.length === 0) return ''
  // Array.prototype.sort is stable, so earlier characteristics rows win ties,
  // matching the archived kernel's stable sort over insertion-ordered rows.
  candidates.sort((a, b) =>
    (a.hasControl === b.hasControl ? 0 : a.hasControl ? -1 : 1)
    || (Math.abs(a.uniqueCount - GROUPING_CARDINALITY_ANCHOR) - Math.abs(b.uniqueCount - GROUPING_CARDINALITY_ANCHOR)),
  )
  // candidates is non-empty here, so the tuple view makes the leading element
  // total without a branch.
  const [best] = candidates as [NonNullable<(typeof candidates)[number]>, ...(typeof candidates)[]]
  return best.key
}

/**
 * Split one metadata row into its quoted column values. The first column is
 * the tag name; the archived kernel's whitespace-trim and quote-strip order is
 * preserved.
 * @param lines - the metadata rows.
 * @param tag - the row tag to read, matched case-insensitively.
 * @returns one value list per matching row.
 */
function extractTagValues(lines: readonly string[], tag: string): string[][] {
  const tagLower = tag.toLowerCase()
  const rows: string[][] = []
  for (const line of lines) {
    if (!line.toLowerCase().startsWith(tagLower)) continue
    const values = line.split('\t').slice(1)
      .map(part => part.trim().replace(/^"+/u, '').replace(/"+$/u, ''))
    if (values.length > 0) rows.push(values)
  }
  return rows
}

/**
 * Split one characteristics row into `(key, value)` pairs per sample,
 * splitting on the first ASCII or fullwidth colon.
 * @param values - the row's column values, one per sample.
 * @returns one pair per sample; an empty-key pair for a blank value.
 */
function parseCharacteristicsRow(values: readonly string[]): [string, string][] {
  const pairs: [string, string][] = []
  for (const raw of values) {
    const value = raw.trim().replace(/^"+/u, '').replace(/"+$/u, '')
    if (value === '') {
      pairs.push(['', ''])
      continue
    }
    const ascii = value.indexOf(':')
    const fullwidth = value.indexOf('：')
    const separatorIndex = ascii >= 0 && (fullwidth < 0 || ascii < fullwidth) ? ascii : fullwidth
    if (separatorIndex < 0) {
      pairs.push(['', value])
      continue
    }
    const separatorLength = separatorIndex === fullwidth && fullwidth !== ascii ? '：'.length : 1
    pairs.push([value.slice(0, separatorIndex).trim(), value.slice(separatorIndex + separatorLength).trim()])
  }
  return pairs
}

/**
 * Parse one matrix's metadata rows into the sample structure. This is the
 * deterministic core of the archived `extract_sample_mapping`, with two
 * deliberate differences: the per-sample raw `characteristics` values are
 * dropped (privacy — only the derived grouping label and role survive), and a
 * matrix reporting more samples than `maxSamples` is a bounded refusal rather
 * than a truncated answer.
 * @param lines - the metadata rows of one series matrix.
 * @param maxSamples - the configured sample-count bound.
 * @returns the mapped structure, or the distinct failure the matrix earned.
 */
export function extractSampleMapping(lines: readonly string[], maxSamples: number): ExtractionOutcome {
  const accessionRows = extractTagValues(lines, '!sample_geo_accession')
  const accessionRow = accessionRows[0]
  if (accessionRow === undefined) {
    return { kind: 'parseError', detail: 'the series matrix carries no sample accession row' }
  }
  const gsmIds = accessionRow
  if (gsmIds.length > maxSamples) {
    return {
      kind: 'limitExceeded',
      detail: `the matrix reports ${String(gsmIds.length)} samples, above the configured maxSamples bound of ${String(maxSamples)}`,
    }
  }
  const sampleCount = gsmIds.length

  const titleRows = extractTagValues(lines, '!sample_title')
  const titles = titleRows[0] ?? Array.from({ length: sampleCount }, () => '')
  const sourceRows = extractTagValues(lines, '!sample_source_name_ch1')
  const sourceNames = sourceRows[0] ?? Array.from({ length: sampleCount }, () => '')

  const characteristicsRows = extractTagValues(lines, '!sample_characteristics_ch1')
    .map(values => parseCharacteristicsRow(values))
  for (const row of characteristicsRows) {
    if (row.length < sampleCount) row.push(...Array.from({ length: sampleCount - row.length }, () => ['', ''] as [string, string]))
  }

  const sampleLabels: Record<string, string>[] = Array.from({ length: sampleCount }, () => ({}))
  for (const row of characteristicsRows) {
    const key = row[0]?.[0]
    if (key === undefined || key === '') continue
    for (const [index, [, value]] of row.entries()) {
      const labels = sampleLabels[index] ?? {}
      if (index < sampleCount && value !== '') labels[key] = value
    }
  }

  const groupingKey = determineGroupingKey(characteristicsRows)

  const samples: Record<string, TaoluGeoSampleRecord> = {}
  const groupCounts = new Map<string, number>()
  for (const [index, gsm] of gsmIds.entries()) {
    const label = groupingKey === '' ? '' : sampleLabels[index]?.[groupingKey] ?? ''
    const role = label === '' ? '' : classifyRole(label)
    groupCounts.set(label, (groupCounts.get(label) ?? 0) + 1)
    samples[gsm] = {
      group: label.slice(0, WIRE_BOUNDS.groupLabel),
      role,
      title: (titles[index] ?? '').slice(0, WIRE_BOUNDS.title),
      sourceName: (sourceNames[index] ?? '').slice(0, WIRE_BOUNDS.sourceName),
    }
  }

  // Widest count first, first-seen order breaking ties: the archived kernel's
  // `Counter.most_common()` order, which the golden fixture preserves.
  const groups: Record<string, TaoluGeoGroupSummary> = {}
  for (const [label, count] of [...groupCounts.entries()].sort((a, b) => b[1] - a[1])) {
    groups[label.slice(0, WIRE_BOUNDS.groupLabel)] = { count, role: label === '' ? '' : classifyRole(label) }
  }

  return {
    kind: 'mapped',
    mapping: {
      totalSamples: sampleCount,
      groupingKey: groupingKey.slice(0, WIRE_BOUNDS.groupLabel),
      groups,
      samples,
    },
  }
}
