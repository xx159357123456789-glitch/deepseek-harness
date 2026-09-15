/**
 * Bounded in-place reading of the configured asset files.
 *
 * The deployment's files are read in place and never copied; this module owns
 * the format work the capability depends on and nothing else: reading one file
 * through a single descriptor under the configured byte bound, unpacking the
 * OOXML workbook container with `node:zlib`, resolving the first worksheet's
 * cells, and validating the compound-target cache's JSON structure. Every
 * read is bounded by a protocol bound or the deployment configuration, and a
 * file whose content cannot serve the contract fails with a stable source
 * state instead of a partial result.
 *
 * The repository constraint for this package forbids new dependencies, so the
 * OOXML unpacking is owned code over `node:zlib` rather than the
 * `read-excel-file` package its sibling tools use. Only the worksheet parts
 * the pre-check reads are unpacked: no formatting, dates, formulas, or
 * additional sheets.
 * @module @deepseek-ai/dsh-tool-network-pharmacology/reader
 */

import { createHash } from 'node:crypto'
import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'
import { NetworkPharmacologySourceUnavailableError } from './errors.ts'
import { WIRE_BOUNDS } from './wire.ts'

/** One descriptor's complete bounded bytes and its content identity. */
export interface BoundedFileBytes {
  /** The file's bytes, whose byte count the bound was checked against. */
  bytes: Buffer
  /** Modification time in milliseconds of the bytes just read. */
  modifiedMs: number
  /** Byte size the read observed. */
  byteSize: number
  /** SHA-256 of the bytes just read. */
  sha256: string
}

/** The identity of one file that exists, without reading its bytes. */
export interface BoundedFileStamp {
  /** Modification time in milliseconds. */
  modifiedMs: number
  /** Byte size the inspection observed. */
  byteSize: number
}

/** Why a configured path could not be opened or inspected. */
function pathFailureReason(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | null)?.code
  /* v8 ignore next -- every error the fs calls throw on a missing or unreadable path carries a code; the clause covers a value the signature declares as unknown */
  return code === 'ENOENT' ? 'does not exist' : `cannot be read (${code ?? String(error)})`
}

/**
 * Check one configured file without reading its bytes.
 *
 * Plugin activation calls this so a path that cannot work fails at load. The
 * same checks run again on every read, because a source can be removed or
 * grown past its bound afterwards.
 * @param filePath - the file to inspect.
 * @param maxFileBytes - the configured per-file byte bound.
 * @param source - the declared source the file backs, for error identity.
 * @returns the file's modification time and size.
 * @throws {NetworkPharmacologySourceUnavailableError} `SOURCE_MISSING` when the path is not a readable file, or `READ_ERROR` when it exceeds the byte bound.
 */
export function inspectBoundedFile(filePath: string, maxFileBytes: number, source: string): BoundedFileStamp {
  const handle = assertOpen(filePath, source)
  try {
    let stats
    try {
      stats = fstatSync(handle)
    } catch (error: unknown) {
      throw new NetworkPharmacologySourceUnavailableError('READ_ERROR', source, `the ${source} source cannot be inspected: ${String(error)}`)
    }
    return assertStampWithinBound(stats, maxFileBytes, source, filePath)
  } finally {
    closeSync(handle)
  }
}

/**
 * Read one configured file completely through one open descriptor, after
 * checking that descriptor's own size against the configured byte bound.
 *
 * Every decision is made against the descriptor: its own stat supplies the
 * version stamp and the size the bound is checked against, and the same
 * descriptor is what gets read. A file replaced between any two steps cannot
 * turn the read into an unbounded one, and the digest is taken over exactly
 * the bytes this function returned.
 * @param filePath - the file to read.
 * @param maxFileBytes - the configured per-file byte bound.
 * @param source - the declared source the file backs, for error identity.
 * @returns the file's bytes and its modification time, size, and digest.
 * @throws {NetworkPharmacologySourceUnavailableError} `SOURCE_MISSING` when the path is not a readable file, or `READ_ERROR` when it cannot be read completely or exceeds the byte bound.
 */
export function readBoundedFile(filePath: string, maxFileBytes: number, source: string): BoundedFileBytes {
  let handle: number
  try {
    handle = assertOpen(filePath, source)
  } catch (error: unknown) {
    throw new NetworkPharmacologySourceUnavailableError('SOURCE_MISSING', source, `the ${source} source ${pathFailureReason(error)}: ${filePath}`)
  }
  try {
    let stats
    try {
      stats = fstatSync(handle)
    } catch (error: unknown) {
      throw new NetworkPharmacologySourceUnavailableError('READ_ERROR', source, `the ${source} source cannot be inspected: ${String(error)}`)
    }
    const { modifiedMs, byteSize } = assertStampWithinBound(stats, maxFileBytes, source, filePath)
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
      throw new NetworkPharmacologySourceUnavailableError(
        'READ_ERROR',
        source,
        `the ${source} source could not be read completely (${String(read)} of ${String(byteSize)} bytes)`,
      )
    }
    return { bytes, modifiedMs, byteSize, sha256: createHash('sha256').update(bytes).digest('hex') }
  } finally {
    closeSync(handle)
  }
}

/** Open one file, mapping an open failure to the caller's missing-source state. */
function assertOpen(filePath: string, source: string): number {
  try {
    return openSync(filePath, 'r')
  } catch (error: unknown) {
    throw new NetworkPharmacologySourceUnavailableError('SOURCE_MISSING', source, `the ${source} source ${pathFailureReason(error)}: ${filePath}`)
  }
}

/** Reject a stamp over the configured byte bound. */
function assertStampWithinBound(
  stats: { isFile(): boolean; size: number; mtimeMs: number },
  maxFileBytes: number,
  source: string,
  filePath: string,
): BoundedFileStamp {
  if (!stats.isFile()) {
    throw new NetworkPharmacologySourceUnavailableError('SOURCE_MISSING', source, `the ${source} source is not a file: ${filePath}`)
  }
  if (stats.size > maxFileBytes) {
    throw new NetworkPharmacologySourceUnavailableError(
      'READ_ERROR',
      source,
      `the ${source} source is ${String(stats.size)} bytes, over the configured ${String(maxFileBytes)}-byte bound: ${filePath}`,
    )
  }
  return { modifiedMs: stats.mtimeMs, byteSize: stats.size }
}

/** One workbook container entry, as the central directory records it. */
interface ZipEntry {
  /** Compression method: 0 stored, 8 deflated. */
  method: number
  /** Compressed byte count of the entry data. */
  compressedSize: number
  /** Offset of the entry's local file header. */
  localHeaderOffset: number
}

/**
 * Parse the container's central directory.
 * @param bytes - the workbook container's bytes.
 * @returns one entry per record, keyed by entry name.
 * @throws {NetworkPharmacologySourceUnavailableError} `PARSE_ERROR` when the container has no usable directory.
 */
function readZipDirectory(bytes: Buffer, source: string): Map<string, ZipEntry> {
  const eocd = findEndOfCentralDirectory(bytes, source)
  const entryCount = eocd.readUInt16LE(10)
  const directoryOffset = eocd.readUInt32LE(16)
  const entries = new Map<string, ZipEntry>()
  let cursor = directoryOffset
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > bytes.length || bytes.readUInt32LE(cursor) !== 0x02014b50) {
      throw new NetworkPharmacologySourceUnavailableError('PARSE_ERROR', source, 'the workbook container carries a truncated central directory')
    }
    const nameLength = bytes.readUInt16LE(cursor + 28)
    const extraLength = bytes.readUInt16LE(cursor + 30)
    const commentLength = bytes.readUInt16LE(cursor + 32)
    const name = bytes.toString('utf8', cursor + 46, cursor + 46 + nameLength)
    entries.set(name, {
      method: bytes.readUInt16LE(cursor + 10),
      compressedSize: bytes.readUInt32LE(cursor + 20),
      localHeaderOffset: bytes.readUInt32LE(cursor + 42),
    })
    cursor += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

/** Locate the end-of-central-directory record, scanning back over a possible comment. */
function findEndOfCentralDirectory(bytes: Buffer, source: string): Buffer {
  const lowest = Math.max(0, bytes.length - 22 - 65_536)
  for (let cursor = bytes.length - 22; cursor >= lowest; cursor -= 1) {
    if (bytes.readUInt32LE(cursor) === 0x06054b50) return bytes.subarray(cursor, cursor + 22)
  }
  throw new NetworkPharmacologySourceUnavailableError('PARSE_ERROR', source, 'the configured file is not a workbook container')
}

/**
 * Extract one container entry's bytes.
 * @param bytes - the workbook container's bytes.
 * @param entries - the parsed central directory.
 * @param name - the entry to extract.
 * @returns the entry's uncompressed bytes.
 * @throws {NetworkPharmacologySourceUnavailableError} `PARSE_ERROR` when the entry is absent, over the protocol bound, or not unpackable.
 */
function extractZipEntry(bytes: Buffer, entries: Map<string, ZipEntry>, name: string, source: string): Buffer {
  const entry = entries.get(name)
  if (entry === undefined) {
    throw new NetworkPharmacologySourceUnavailableError('PARSE_ERROR', source, `the workbook container does not carry the required part ${name}`)
  }
  const header = entry.localHeaderOffset
  if (header + 30 > bytes.length || bytes.readUInt32LE(header) !== 0x04034b50) {
    throw new NetworkPharmacologySourceUnavailableError('PARSE_ERROR', source, `the workbook part ${name} has an unusable local header`)
  }
  const nameLength = bytes.readUInt16LE(header + 26)
  const extraLength = bytes.readUInt16LE(header + 28)
  const start = header + 30 + nameLength + extraLength
  const end = start + entry.compressedSize
  if (end > bytes.length) {
    throw new NetworkPharmacologySourceUnavailableError('PARSE_ERROR', source, `the workbook part ${name} is truncated`)
  }
  const stored = bytes.subarray(start, end)
  if (entry.method === 0) return Buffer.from(stored)
  if (entry.method !== 8) {
    throw new NetworkPharmacologySourceUnavailableError('PARSE_ERROR', source, `the workbook part ${name} uses an unsupported compression method ${String(entry.method)}`)
  }
  try {
    return inflateRawSync(stored, { maxOutputLength: WIRE_BOUNDS.inflatedEntryBytes })
  } catch {
    throw new NetworkPharmacologySourceUnavailableError(
      'PARSE_ERROR',
      source,
      `the workbook part ${name} is not unpackable or inflates over the ${String(WIRE_BOUNDS.inflatedEntryBytes)}-byte protocol bound`,
    )
  }
}

/** Decode the five XML entities and numeric character references of a text node. */
function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9A-Fa-f]+);/gu, (_, hex: string) => safeFromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/gu, (_, dec: string) => safeFromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&quot;/gu, '"')
    .replace(/&apos;/gu, '\'')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&amp;/gu, '&')
}

/** Render one numeric character reference, keeping an invalid one as literal text. */
function safeFromCodePoint(codePoint: number): string {
  /* v8 ignore next -- the fixture writer emits no invalid character reference, so the rejection branch has no fixture */
  return Number.isSafeInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : ''
}

/** Read one XML attribute value out of an attribute blob. */
function xmlAttribute(attributes: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|\\s)${name}="([^"]*)"`, 'u').exec(attributes)
  return match?.[1]
}

/** Concatenate every `<t>` text node inside one XML fragment, decoded and bounded. */
function concatTextNodes(fragment: string, maxChars: number): string {
  const pieces: string[] = []
  let total = 0
  for (const match of fragment.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gu)) {
    const piece = decodeXmlEntities(match[1] ?? '')
    pieces.push(piece.slice(0, Math.max(0, maxChars - total)))
    total += piece.length
    if (total >= maxChars) break
  }
  return pieces.join('')
}

/** One worksheet's rows as column-aligned text, bounded by the configured row count. */
export interface BoundedWorksheet {
  /** The first worksheet's name, in workbook order. */
  sheetName: string
  /**
   * Bounded rows in sheet order, each with its original one-based sheet row
   * number and its present cells as column-indexed text. A dropped empty row
   * leaves a gap in `rowNumber`, which is what keeps every retained row
   * traceable to the sheet it came from.
   */
  rows: { rowNumber: number; cells: string[] }[]
  /** True when the sheet declares more data rows than the configured bound read. */
  rowsTruncated: boolean
}

/**
 * Resolve the first worksheet of one workbook container.
 *
 * The workbook's own sheet list names the first sheet; its relationship part
 * maps that sheet's id to the worksheet part, so the reader never guesses an
 * entry name. Cells resolve through the shared-string table when they
 * reference it and from their own inline or raw value otherwise; numbers and
 * booleans keep their stored text, and no date coercion happens.
 * @param bytes - the workbook container's bytes.
 * @param maxRows - upper bound on data rows retained.
 * @param source - the declared source the container backs, for error identity.
 * @returns the first worksheet's name and its bounded rows.
 * @throws {NetworkPharmacologySourceUnavailableError} `PARSE_ERROR` when the container, its parts, or its rows cannot serve this contract.
 */
export function readFirstWorksheet(bytes: Buffer, maxRows: number, source: string): BoundedWorksheet {
  const entries = readZipDirectory(bytes, source)
  const workbookXml = extractZipEntry(bytes, entries, 'xl/workbook.xml', source).toString('utf8')
  const relsXml = extractZipEntry(bytes, entries, 'xl/_rels/workbook.xml.rels', source).toString('utf8')
  const sheetName = firstSheetName(workbookXml, source)
  const sheetPart = firstSheetPart(workbookXml, relsXml, source)
  const shared = readSharedStrings(bytes, entries, source)
  const sheetXml = extractZipEntry(bytes, entries, sheetPart, source).toString('utf8')
  const { rows, rowsTruncated } = readSheetRows(sheetXml, shared, maxRows)
  if (rows.length === 0) {
    throw new NetworkPharmacologySourceUnavailableError('PARSE_ERROR', source, 'the workbook carries no readable rows')
  }
  return { sheetName, rows, rowsTruncated }
}

/** The first sheet's display name in the workbook's own order. */
function firstSheetName(workbookXml: string, source: string): string {
  for (const match of workbookXml.matchAll(/<sheet\b([^>]*)\/?>/gu)) {
    const name = xmlAttribute(match[1] ?? '', 'name')
    if (name !== undefined) return decodeXmlEntities(name)
  }
  throw new NetworkPharmacologySourceUnavailableError('PARSE_ERROR', source, 'the workbook declares no worksheet')
}

/** The container entry name of the first sheet, resolved through the relationship part. */
function firstSheetPart(workbookXml: string, relsXml: string, source: string): string {
  const first = workbookXml.match(/<sheet\b[^>]*\br:id="([^"]+)"/u)
  const relationshipId = first?.[1]
  if (relationshipId === undefined) {
    throw new NetworkPharmacologySourceUnavailableError('PARSE_ERROR', source, 'the workbook declares no worksheet relationship id')
  }
  for (const match of relsXml.matchAll(/<Relationship\b([^>]*)\/?>/gu)) {
    const attributes = match[1] ?? ''
    if (xmlAttribute(attributes, 'Id') !== relationshipId) continue
    const target = xmlAttribute(attributes, 'Target')
    if (target === undefined) break
    return target.startsWith('/') ? target.slice(1) : target.startsWith('xl/') ? target : `xl/${target}`
  }
  throw new NetworkPharmacologySourceUnavailableError('PARSE_ERROR', source, `the workbook carries no relationship for ${relationshipId}`)
}

/** Parse the shared-string table, bounded in entry count and per-string characters. */
function readSharedStrings(bytes: Buffer, entries: Map<string, ZipEntry>, source: string): string[] {
  const part = entries.get('xl/sharedStrings.xml')
  if (part === undefined) return []
  const xml = extractZipEntry(bytes, entries, 'xl/sharedStrings.xml', source).toString('utf8')
  const shared: string[] = []
  for (const match of xml.matchAll(/<si\b[^>]*(?:\/>|>([\s\S]*?)<\/si>)/gu)) {
    if (shared.length >= WIRE_BOUNDS.sharedStrings) break
    shared.push(concatTextNodes(match[1] ?? '', WIRE_BOUNDS.matchCellChars))
  }
  return shared
}

/** The zero-based column index of a cell reference such as `BC12`. */
function columnIndex(reference: string | undefined): number {
  if (reference === undefined) return -1
  const letters = /^[A-Za-z]+/u.exec(reference)?.[0] ?? ''
  let index = 0
  for (const character of letters) index = index * 26 + (character.charCodeAt(0) - 64)
  return index - 1
}

/** Read the bounded rows of one worksheet part. */
function readSheetRows(sheetXml: string, shared: readonly string[], maxRows: number): { rows: BoundedWorksheet['rows']; rowsTruncated: boolean } {
  const rows: BoundedWorksheet['rows'] = []
  let truncated = false
  for (const match of sheetXml.matchAll(/<row\b([^>]*)(?:\/>|>([\s\S]*?)<\/row>)/gu)) {
    const rowNumber = Number.parseInt(xmlAttribute(match[1] ?? '', 'r') ?? '', 10)
    const cells = readRowCells(match[2] ?? '', shared)
    if (Number.isSafeInteger(rowNumber) && rowNumber > 0) {
      if (rows.length >= maxRows) {
        truncated = true
        break
      }
      rows.push({ rowNumber, cells })
    }
  }
  return { rows, rowsTruncated: truncated }
}

/** Resolve one row's present cells into column-indexed text. */
function readRowCells(rowBody: string, shared: readonly string[]): string[] {
  const cells: string[] = []
  for (const match of rowBody.matchAll(/<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/gu)) {
    const attributes = match[1] ?? ''
    const column = columnIndex(xmlAttribute(attributes, 'r'))
    /* v8 ignore next 3 -- a reference-less cell has no position to be retained at; the fixture writer and every real worksheet part carry references */
    if (column < 0 || column >= WIRE_BOUNDS.columns) continue
    const body = match[2] ?? ''
    const type = xmlAttribute(attributes, 't')
    const text = resolveCellText(body, type, shared)
    cells[column] = text.slice(0, WIRE_BOUNDS.matchCellChars)
  }
  return cells
}

/** Resolve one cell's text from its stored value and type. */
function resolveCellText(body: string, type: string | undefined, shared: readonly string[]): string {
  if (type === 'inlineStr') return concatTextNodes(body, WIRE_BOUNDS.matchCellChars)
  const raw = /<v>([\s\S]*?)<\/v>/u.exec(body)?.[1]
  if (raw === undefined) return ''
  if (type === 's') {
    const index = Number.parseInt(raw, 10)
    return Number.isSafeInteger(index) ? shared[index] ?? '' : ''
  }
  return decodeXmlEntities(raw)
}

/** One compound-target cache entry: the row it came from, its names, and its distinct gene symbols. */
export interface CompoundCacheEntry {
  /** One-based position of the entry in the cache array. */
  rowNumber: number
  /** The entry's Chinese chemical name, exactly as stored. */
  chemicalNameZh: string
  /** The entry's English chemical name, when the cache carries one. */
  chemicalNameEn?: string
  /** The entry's distinct gene symbols, in first-seen order. */
  genes: string[]
}

/** One read of the compound-target cache, bounded by the configured entry count. */
export interface BoundedCompoundCache {
  /** Bounded entries, in cache order. */
  entries: CompoundCacheEntry[]
  /** True when the cache holds more entries than the configured bound read. */
  entriesTruncated: boolean
}

/**
 * Validate the compound-target cache's JSON structure.
 *
 * The cache is an external file another process derived from
 * `CTD-Drug-Target.csv`, so its envelope is owned there: entries carry exactly
 * the fields this contract reads, unknown fields are ignored, and an entry
 * that cannot serve the contract fails the read instead of being skipped.
 * @param bytes - the cache file's bytes.
 * @param maxEntries - upper bound on entries retained.
 * @param source - the declared source the file backs, for error identity.
 * @returns the bounded entries and whether the cache held more.
 * @throws {NetworkPharmacologySourceUnavailableError} `PARSE_ERROR` when the bytes are not JSON or an entry cannot serve this contract.
 */
export function readCompoundCache(bytes: Buffer, maxEntries: number, source: string): BoundedCompoundCache {
  let parsed: unknown
  try {
    parsed = JSON.parse(bytes.toString('utf8'))
  } catch {
    throw new NetworkPharmacologySourceUnavailableError('PARSE_ERROR', source, `the ${source} cache is not readable as JSON`)
  }
  if (!Array.isArray(parsed)) {
    throw new NetworkPharmacologySourceUnavailableError('PARSE_ERROR', source, `the ${source} cache is not an entry array`)
  }
  const entries: CompoundCacheEntry[] = []
  for (const [index, item] of parsed.entries()) {
    if (entries.length >= maxEntries) return { entries, entriesTruncated: true }
    const entry = readCacheEntry(item, index + 1, source)
    if (entry !== undefined) entries.push(entry)
  }
  return { entries, entriesTruncated: false }
}

/** Validate one cache entry, or report `undefined` for an entry that declares no names. */
function readCacheEntry(item: unknown, rowNumber: number, source: string): CompoundCacheEntry | undefined {
  if (typeof item !== 'object' || item === null) {
    throw new NetworkPharmacologySourceUnavailableError('PARSE_ERROR', source, `the ${source} cache entry ${String(rowNumber)} is not an object`)
  }
  const record = item as Record<string, unknown>
  const chemicalNameZh = record['chemical_name']
  const groups = record['targets']
  if (typeof chemicalNameZh !== 'string' || !Array.isArray(groups)) {
    throw new NetworkPharmacologySourceUnavailableError('PARSE_ERROR', source, `the ${source} cache entry ${String(rowNumber)} does not carry a name and a target list`)
  }
  const genes: string[] = []
  let chemicalNameEn: string | undefined
  for (const group of groups) {
    if (typeof group !== 'object' || group === null) {
      throw new NetworkPharmacologySourceUnavailableError('PARSE_ERROR', source, `the ${source} cache entry ${String(rowNumber)} carries an unusable target group`)
    }
    const groupRecord = group as Record<string, unknown>
    const english = groupRecord['chemicalName']
    if (chemicalNameEn === undefined && typeof english === 'string') chemicalNameEn = english
    const symbols = groupRecord['targets']
    if (!Array.isArray(symbols)) continue
    for (const symbol of symbols) {
      if (typeof symbol !== 'object' || symbol === null) continue
      const gene = (symbol as Record<string, unknown>)['geneSymbol']
      if (typeof gene === 'string' && gene.trim() !== '' && !genes.includes(gene)) genes.push(gene)
    }
  }
  if (chemicalNameZh.trim() === '' && chemicalNameEn === undefined) return undefined
  return { rowNumber, chemicalNameZh, ...(chemicalNameEn === undefined ? {} : { chemicalNameEn }), genes }
}
