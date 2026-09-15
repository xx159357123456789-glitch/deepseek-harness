/**
 * Dictionary reading for the cohort variable search path.
 *
 * Two formats, one contract: `CHARLS.csv` is a GBK-encoded two-column CSV
 * (`列名,含义`) and `CLHLS.xlsx` is the first worksheet of a two-column XLSX
 * workbook (`Variable`,`Label`). This module owns the deployment's read policy
 * (which directory, how many bytes, how many entries are retained), the
 * explicit text decoding, the SHA-256 identity of each read, and the header
 * and row-shape checks that turn silent format drift into `INVALID_SOURCE`.
 * The configured directory is read in place and never copied, and the path
 * itself stays out of every value the caller receives.
 * @module @deepseek-ai/dsh-tool-cohort-dictionary/dictionary
 */

import { createHash } from 'node:crypto'
import { closeSync, fstatSync, openSync, readSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import readXlsxFile from 'read-excel-file/node'
import type { CellValue, SheetData } from 'read-excel-file/node'
import { CHARLS_DICTIONARY_FILE, CLHLS_DICTIONARY_FILE } from './constants.ts'
import { TaoluCohortError } from './errors.ts'
import type { TaoluCohortDictionaryRead, TaoluCohortEncoding, TaoluCohortQueue, TaoluCohortVariable } from './types.ts'

/** The CHARLS CSV header exactly as the source spells it. */
const CHARLS_HEADER = ['列名', '含义'] as const

/** The CLHLS worksheet header exactly as the source spells it. */
const CLHLS_HEADER = ['Variable', 'Label'] as const

/** The UTF-8 byte-order mark a re-encoded CHARLS.csv may carry. */
const UTF8_BOM = Buffer.from([0xEF, 0xBB, 0xBF])

/** The configured read policy for one dictionary read. */
export interface DictionaryReadPolicy {
  /** Directory that holds both dictionary files. */
  dataDir: string
  /** Upper bound on the bytes read from one dictionary file. */
  maxFileBytes: number
  /** Upper bound on variable entries retained from one dictionary. */
  maxRecords: number
}

/**
 * Check both configured dictionary paths without reading or parsing them.
 *
 * Plugin activation calls this so a missing or oversized dictionary fails at
 * load rather than on the first tool call. The same checks run again on every
 * read, because a source can be removed, replaced, or grown past its bound
 * afterwards.
 * @param policy - the dictionary directory and its byte bound.
 * @throws {TaoluCohortError} `SOURCE_MISSING` when a path is not a readable
 * file, or `SOURCE_OVER_BOUND` when it exceeds the byte bound.
 */
export function inspectSources(policy: DictionaryReadPolicy): void {
  for (const file of [CHARLS_DICTIONARY_FILE, CLHLS_DICTIONARY_FILE]) {
    inspectFile(join(policy.dataDir, file), file, policy.maxFileBytes)
  }
}

/** Check one dictionary path without reading it, naming the file in every failure. */
function inspectFile(path: string, file: string, maxFileBytes: number): void {
  let stats
  try {
    stats = statSync(path)
  } catch (error: unknown) {
    throw new TaoluCohortError('SOURCE_MISSING', `the configured ${file} dictionary ${sourceFailureReason(error)}: ${file}`)
  }
  if (!stats.isFile()) {
    throw new TaoluCohortError('SOURCE_MISSING', `the configured ${file} dictionary is not a file: ${file}`)
  }
  assertWithinByteBound(stats.size, file, maxFileBytes)
}

/** Reject a source that exceeds the configured byte bound. */
function assertWithinByteBound(byteSize: number, file: string, maxFileBytes: number): void {
  if (byteSize <= maxFileBytes) return
  throw new TaoluCohortError(
    'SOURCE_OVER_BOUND',
    `the configured ${file} dictionary is ${String(byteSize)} bytes, over the configured ${String(maxFileBytes)}-byte bound`,
  )
}

/**
 * Why a configured dictionary path could not be opened or inspected.
 * @param error - the error the filesystem call threw.
 * @returns the reason text appended to the stable `SOURCE_MISSING` message.
 */
function sourceFailureReason(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | null)?.code
  /* v8 ignore next -- every error statSync/openSync throws on a malformed or missing path carries a code; the crash-safety clause covers a value the signature declares as unknown */
  return code === 'ENOENT' ? 'does not exist' : `cannot be read (${code ?? String(error)})`
}

/** One descriptor's complete bounded content and its version stamp. */
interface SourceBytes {
  bytes: Buffer
  modifiedMs: number
  byteSize: number
}

/**
 * Read one whole dictionary file through a single open descriptor, after
 * checking that descriptor's own size against the byte bound.
 *
 * The file is opened once and every decision is made against that open
 * descriptor: its own stat supplies the version stamp and the size the byte
 * bound is checked against, and the same descriptor is what gets read. A file
 * replaced between any two steps of this function therefore cannot turn the
 * read into an unbounded one — the descriptor names one file, not a path.
 * @param path - the dictionary file's absolute path.
 * @param file - the file's base name, for failure messages.
 * @param maxFileBytes - the configured byte bound.
 * @returns the file's bytes and the descriptor's size and modification time.
 * @throws {TaoluCohortError} `SOURCE_MISSING`, `SOURCE_OVER_BOUND`, or
 * `INVALID_SOURCE` when the descriptor cannot be read completely.
 */
function readSourceBytes(path: string, file: string, maxFileBytes: number): SourceBytes {
  let handle: number
  try {
    handle = openSync(path, 'r')
  } catch (error: unknown) {
    throw new TaoluCohortError('SOURCE_MISSING', `the configured ${file} dictionary ${sourceFailureReason(error)}: ${file}`)
  }
  try {
    const stats = fstatSync(handle)
    if (!stats.isFile()) {
      throw new TaoluCohortError('SOURCE_MISSING', `the configured ${file} dictionary is not a file: ${file}`)
    }
    const byteSize = stats.size
    assertWithinByteBound(byteSize, file, maxFileBytes)
    const bytes = Buffer.alloc(byteSize)
    let read = 0
    while (read < byteSize) {
      const chunk = readSync(handle, bytes, read, byteSize - read, read)
      /* v8 ignore next -- a descriptor fresh from openSync reports the size it holds, so a short read is not constructible without monkey-patching node:fs */
      if (chunk === 0) break
      read += chunk
    }
    /* v8 ignore next 5 -- the loop above ends only at the reported size; reaching a short read needs the same unconstructible truncation */
    if (read !== byteSize) {
      throw new TaoluCohortError(
        'INVALID_SOURCE',
        `the configured ${file} dictionary could not be read completely (${String(read)} of ${String(byteSize)} bytes)`,
      )
    }
    return { bytes, modifiedMs: stats.mtimeMs, byteSize }
  } finally {
    closeSync(handle)
  }
}

/** The SHA-256 identity of one read, lowercase hexadecimal. */
export function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * Decode one dictionary file's bytes as text, with the encoding decision made
 * explicitly instead of by platform default.
 *
 * `CHARLS.csv` is GBK; a deployment may re-encode it as UTF-8, which the file
 * then declares through its byte-order mark. A leading UTF-8 BOM therefore
 * selects UTF-8, and everything else decodes as GBK. A UTF-8 BOM that does not
 * decode as UTF-8, and a GBK file the runtime cannot decode at all (a Node
 * build without the encoding), is an `INVALID_SOURCE` rather than a silent
 * replacement-character read.
 * @param bytes - the complete file bytes.
 * @param file - the file's base name, for failure messages.
 * @returns the decoded text and the encoding that produced it.
 * @throws {TaoluCohortError} `INVALID_SOURCE` when the bytes do not decode.
 */
export function decodeDictionaryText(bytes: Buffer, file: string): { text: string; encoding: TaoluCohortEncoding } {
  if (bytes.subarray(0, UTF8_BOM.length).equals(UTF8_BOM)) {
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(UTF8_BOM.length))
      return { text, encoding: 'utf-8' }
    } catch {
      throw new TaoluCohortError('INVALID_SOURCE', `the configured ${file} dictionary declares a UTF-8 byte-order mark but its text does not decode as UTF-8`)
    }
  }
  let decoder: TextDecoder
  try {
    decoder = new TextDecoder('gbk')
  } catch {
    throw new TaoluCohortError('INVALID_SOURCE', `the configured ${file} dictionary is GBK and this Node build cannot decode GBK (full ICU required)`)
  }
  return { text: decoder.decode(bytes), encoding: 'gbk' }
}

/**
 * Parse CSV text into rows of fields.
 *
 * A quote turns everything up to its closing quote into one field, so a
 * quoted field may carry commas, newlines, and doubled `""` escapes; outside
 * quotes, commas split fields and CR, LF, or CRLF ends the row. The source's
 * trailing newline yields no extra row.
 * @param text - the complete decoded CSV text.
 * @returns every row's fields, in source order.
 */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const endField = (): void => {
    row.push(field)
    field = ''
  }
  const endRow = (): void => {
    endField()
    rows.push(row)
    row = []
  }
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"'
          index += 1
        } else {
          quoted = false
        }
      } else {
        field += character
      }
      continue
    }
    if (character === '"' && field === '') {
      quoted = true
    } else if (character === ',') {
      endField()
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[index + 1] === '\n') index += 1
      endRow()
    } else {
      field += character
    }
  }
  if (field !== '' || row.length > 0) endRow()
  return rows
}

/**
 * Read the CHARLS variable dictionary under the configured bounds.
 * @param policy - the dictionary directory and its read bounds.
 * @returns the dictionary's identity, count report, and retained entries.
 * @throws {TaoluCohortError} `SOURCE_MISSING`, `SOURCE_OVER_BOUND`,
 * `INVALID_SOURCE`, or `EMPTY_SOURCE`.
 */
export function readCharlsDictionary(policy: DictionaryReadPolicy): TaoluCohortDictionaryRead {
  return readCsvDictionary(policy, 'CHARLS', CHARLS_DICTIONARY_FILE, CHARLS_HEADER)
}

/**
 * Read the CLHLS variable dictionary under the configured bounds.
 * @param policy - the dictionary directory and its read bounds.
 * @returns the dictionary's identity, count report, and retained entries.
 * @throws {TaoluCohortError} `SOURCE_MISSING`, `SOURCE_OVER_BOUND`,
 * `INVALID_SOURCE`, or `EMPTY_SOURCE`.
 */
export function readClhlsDictionary(policy: DictionaryReadPolicy): Promise<TaoluCohortDictionaryRead> {
  return readXlsxDictionary(policy, 'CLHLS', CLHLS_DICTIONARY_FILE, CLHLS_HEADER)
}

/** Read the GBK two-column CSV dictionary shape. */
function readCsvDictionary(
  policy: DictionaryReadPolicy,
  queue: TaoluCohortQueue,
  file: string,
  header: readonly string[],
): TaoluCohortDictionaryRead {
  const path = join(policy.dataDir, file)
  const source = readSourceBytes(path, file, policy.maxFileBytes)
  const { text, encoding } = decodeDictionaryText(source.bytes, file)
  const rows = parseCsvRows(text)
  // The header is the file's first row, and a row's number is its one-based
  // position in the file — an interior blank line leaves a gap in `rowNumber`
  // instead of renumbering the rows that follow.
  const first = rows[0]
  if (first === undefined || first.length < header.length || header.some((name, index) => (first[index] ?? '').trim() !== name)) {
    throw new TaoluCohortError('INVALID_SOURCE', `the configured ${file} dictionary header is ${JSON.stringify(first ?? null)}, expected ${JSON.stringify(header)}`)
  }
  const entries: TaoluCohortVariable[] = []
  for (const [rowIndex, fields] of rows.entries()) {
    if (rowIndex === 0) continue
    if (!fields.some(field => field.trim() !== '')) continue
    // The source is a strict two-column dictionary: any other field count is
    // format drift a reader must not silently reshape.
    if (fields.length !== 2) {
      throw new TaoluCohortError('INVALID_SOURCE', `the configured ${file} dictionary row ${String(rowIndex + 1)} has ${String(fields.length)} fields, expected exactly 2`)
    }
    const variable = fields[0]?.trim() ?? ''
    const meaning = fields[1]?.trim() ?? ''
    if (variable === '' || meaning === '') {
      throw new TaoluCohortError('INVALID_SOURCE', `the configured ${file} dictionary row ${String(rowIndex + 1)} has an empty variable name or meaning`)
    }
    entries.push({ variable, meaning, rowNumber: rowIndex + 1 })
  }
  return buildRead(queue, file, source, encoding, entries, policy.maxRecords)
}

/** Read the XLSX two-column dictionary shape from its first worksheet. */
async function readXlsxDictionary(
  policy: DictionaryReadPolicy,
  queue: TaoluCohortQueue,
  file: string,
  header: readonly string[],
): Promise<TaoluCohortDictionaryRead> {
  const path = join(policy.dataDir, file)
  const source = readSourceBytes(path, file, policy.maxFileBytes)
  let sheets: { sheet: string; data: SheetData }[]
  try {
    sheets = await readXlsxFile(source.bytes, { trim: true })
  } catch (error: unknown) {
    /* v8 ignore next -- readXlsxFile rejects with an Error for every unreadable container */
    const reason = error instanceof Error ? error.message : String(error)
    throw new TaoluCohortError('INVALID_SOURCE', `the configured ${file} dictionary is not readable as a workbook: ${reason}`)
  }
  const first = sheets[0]
  if (first === undefined) {
    throw new TaoluCohortError('EMPTY_SOURCE', `the configured ${file} dictionary holds no worksheet`)
  }
  const headerRow = first.data[0]?.map(cellText)
  if (headerRow === undefined || header.length !== 2 || (headerRow[0] ?? '').trim() !== header[0] || (headerRow[1] ?? '').trim() !== header[1]) {
    throw new TaoluCohortError('INVALID_SOURCE', `the configured ${file} dictionary header is ${JSON.stringify(headerRow ?? null)}, expected ${JSON.stringify(header)}`)
  }
  const entries: TaoluCohortVariable[] = []
  for (const [rowIndex, cells] of first.data.entries()) {
    if (rowIndex === 0) continue
    const fields = cells.map(cellText)
    if (!fields.some(field => field.trim() !== '')) continue
    if (fields.length < 2) {
      throw new TaoluCohortError('INVALID_SOURCE', `the configured ${file} dictionary row ${String(rowIndex + 1)} has ${String(fields.length)} columns, expected at least 2`)
    }
    const variable = (fields[0] ?? '').trim()
    const meaning = (fields[1] ?? '').trim()
    if (variable === '' || meaning === '') {
      throw new TaoluCohortError('INVALID_SOURCE', `the configured ${file} dictionary row ${String(rowIndex + 1)} has an empty variable name or meaning`)
    }
    entries.push({ variable, meaning, rowNumber: rowIndex + 1 })
  }
  return buildRead(queue, file, source, 'utf-8', entries, policy.maxRecords)
}

/** Assemble one dictionary read from its source stamp and bounded entries. */
function buildRead(
  queue: TaoluCohortQueue,
  file: string,
  source: SourceBytes,
  encoding: TaoluCohortEncoding,
  entries: TaoluCohortVariable[],
  maxRecords: number,
): TaoluCohortDictionaryRead {
  const retained = entries.slice(0, maxRecords)
  return {
    queue,
    file,
    sha256: sha256Hex(source.bytes),
    byteSize: source.byteSize,
    encoding,
    modifiedAt: new Date(Math.floor(source.modifiedMs / 1000) * 1000).toISOString(),
    records: retained.length,
    recordsTruncated: entries.length > maxRecords,
    entries: retained,
  }
}

/** One worksheet cell as display text, preserving an empty cell's emptiness. */
function cellText(value: CellValue | null): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
  const date: unknown = value
  /* v8 ignore next -- the reader resolves a date-formatted cell to a Date; the fixture writer emits no number format, so this branch has no fixture */
  return date instanceof Date ? date.toISOString() : String(date)
}

/** The two dictionary file names a configured `dataDir` must hold, in queue order. */
export const DICTIONARY_FILES = [CHARLS_DICTIONARY_FILE, CLHLS_DICTIONARY_FILE] as const

/** The dictionary file one queue reads. */
export function dictionaryFileOf(queue: TaoluCohortQueue): string {
  return queue === 'CHARLS' ? CHARLS_DICTIONARY_FILE : CLHLS_DICTIONARY_FILE
}

/** The base name of one configured path; the path itself never leaves the Host. */
export function baseName(path: string): string {
  return basename(path)
}
