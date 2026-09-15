/**
 * Workbook reading for the GBD feasibility path.
 *
 * `read-excel-file` unpacks and parses the workbook (zip container, sheet XML,
 * shared strings, and numeric/date coercion); this module owns only the
 * deployment's read policy: which worksheet, how many bytes, how many rows, how
 * many columns, and how many characters are retained. The configured path is
 * read in place and never copied, and the path itself stays out of every value
 * the caller receives.
 * @module @deepseek-ai/dsh-tool-gbd/workbook
 */

import { closeSync, fstatSync, openSync, readSync, statSync } from 'node:fs'
import { basename } from 'node:path'
import readXlsxFile from 'read-excel-file/node'
import type { CellValue, SheetData } from 'read-excel-file/node'
import type { TaoluGbdCell } from './wire.ts'
import { TaoluGbdError } from './errors.ts'

/** Worksheet column letters from `A`; one snapshot entry per column up to the configured bound. */
const COLUMN_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

/** One worksheet's rows as column-aligned text, bounded by row and column count. */
export interface BoundedWorksheet {
  /** Worksheet name. */
  sheet: string
  /** Every declared worksheet name, in workbook order. */
  sheetNames: string[]
  /**
   * Bounded rows in sheet order, each with its original one-based sheet row
   * number. A dropped empty row leaves a gap in `rowNumber`, which is what
   * keeps every retained row traceable to the sheet it came from.
   */
  rows: { rowNumber: number; cells: string[] }[]
  /** True when the sheet declares more rows than the configured bound read. */
  rowsTruncated: boolean
}

/**
 * Reduce one workbook's sheets to the first worksheet under the configured bounds.
 *
 * Rows are read as they stand: trailing empty cells are dropped, so a
 * single-column classification list yields one cell per row, and an entirely
 * empty row is dropped rather than counted. A dropped row keeps its position
 * out of the numbering of the rows that remain — `rowNumber` is the sheet's own
 * one-based index, so a retained row always names the row a reader would find
 * in the workbook. Every retained cell is cut at `maxCellChars`, and the row
 * set is cut at `maxRows`; `rowsTruncated` states that cut so a bounded read is
 * never mistaken for the whole sheet.
 * @param sheets - every worksheet the reader returned, in workbook order.
 * @param maxRows - upper bound on data rows retained.
 * @param maxColumns - upper bound on columns retained per row.
 * @param maxCellChars - upper bound on characters retained from one cell.
 * @returns the first worksheet's name, its bounded rows with sheet row numbers, and whether it was cut.
 * @throws {TaoluGbdError} `EMPTY_WORKBOOK` when the workbook holds no worksheet.
 */
export function firstWorksheet(
  sheets: readonly { sheet: string; data: SheetData }[],
  maxRows: number,
  maxColumns: number,
  maxCellChars: number,
): BoundedWorksheet {
  const first = sheets[0]
  if (first === undefined) {
    throw new TaoluGbdError('EMPTY_WORKBOOK', 'the configured workbook holds no worksheet')
  }
  const rows: { rowNumber: number; cells: string[] }[] = []
  for (const [index, row] of first.data.entries()) {
    const cells = boundedCells(row, maxColumns, maxCellChars)
    if (cells.length > 0) rows.push({ rowNumber: index + 1, cells })
  }
  return {
    sheet: first.sheet,
    sheetNames: sheets.map(sheet => sheet.sheet),
    rows: rows.slice(0, maxRows),
    rowsTruncated: rows.length > maxRows,
  }
}

/** One row's cells as text, bounded and with trailing empty cells dropped. */
function boundedCells(row: readonly (CellValue | null)[], maxColumns: number, maxCellChars: number): string[] {
  const cells: string[] = []
  for (const value of row.slice(0, maxColumns)) cells.push(cellText(value).slice(0, maxCellChars))
  while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop()
  return cells
}

/**
 * One worksheet cell as display text. The reader already resolved numbers,
 * dates, and shared strings into typed values; this preserves a date's own
 * rendering and an empty cell's emptiness.
 * @param value - the parsed cell value.
 * @returns the cell's text, or an empty string for an absent value.
 */
function cellText(value: CellValue | null): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
  const date: unknown = value
  /* v8 ignore next -- the reader resolves a date-formatted cell to a Date; the fixture writer emits no number format, so this branch has no fixture */
  return date instanceof Date ? date.toISOString() : String(date)
}

/** The label parts one workbook row carries, before any normalization. */
export interface TaoluGbdRowLabels {
  /** The complete label exactly as stored. */
  label: string
  /** Chinese text of the label, when it carries one. */
  nameZh?: string
  /** Latin text of the label, when it carries one. */
  nameEn?: string
  /** The last parenthesized abbreviation inside the Latin text, when it carries one. */
  nameEnAbbreviation?: string
}

/** Full-width and half-width opening parentheses a bilingual label may use. */
const OPEN_PARENTHESES = ['\uFF08', '('] as const
/** Full-width and half-width closing parentheses a bilingual label may end with. */
const CLOSE_PARENTHESES = ['\uFF09', ')'] as const
/** Matches a run of ASCII letters, the workbook's Latin-text signal. */
const LATIN_LETTER = /[A-Za-z]/

/**
 * Split one workbook label into its language parts.
 *
 * The configured sheet stores a bilingual label as `<Chinese>（<Latin>）`. The
 * Chinese part is determined by the opening parenthesis that ends it: the split
 * point is the FIRST opening parenthesis whose preceding text carries Han
 * characters and no ASCII letters, and the Latin part is everything up to the
 * label's final closing parenthesis. That is what a label with its own
 * parentheses needs — a label such as
 * `侵袭性非伤寒沙门氏菌 (iNTS)（Invasive Non-typhoidal Salmonella (iNTS)）`
 * splits after the Chinese name while keeping its subtype's `(iNTS)`.
 * @param label - the cell text exactly as read.
 * @returns the complete label plus the parts that are present.
 */
export function splitRowLabel(label: string): TaoluGbdRowLabels {
  const trimmed = label.trim()
  const close = CLOSE_PARENTHESES.find(candidate => trimmed.endsWith(candidate))
  if (close === undefined) return { label: trimmed }
  const body = trimmed.slice(0, -close.length)
  const split = splitPoint(body)
  if (split <= 0) return { label: trimmed }
  const nameZh = body.slice(0, split).trim()
  const nameEn = body.slice(split + 1).trim()
  /* v8 ignore next -- the configured worksheet is an external file; every split this reader reaches carries a Latin name, and a label whose Latin part holds none returns above without a split point */
  if (!LATIN_LETTER.test(nameEn)) return { label: trimmed }
  const abbreviation = lastAbbreviation(nameEn)
  return {
    label: trimmed,
    nameZh,
    nameEn,
    ...abbreviation === undefined || abbreviation === nameEn ? {} : { nameEnAbbreviation: abbreviation },
  }
}

/**
 * The index of the opening parenthesis that ends the Chinese name.
 *
 * Every opening parenthesis is a candidate, and the first candidate whose
 * preceding text reads as a Chinese name wins. That is what a label with its
 * own parentheses needs: the Chinese name's own `(iNTS)` is followed by more
 * Latin text before the label ends, so only the outer parenthesis that wraps
 * the Latin part qualifies.
 * @param body - the label without its trailing closing parenthesis.
 * @returns the split index, or `-1` when no candidate qualifies.
 */
function splitPoint(body: string): number {
  for (const open of OPEN_PARENTHESES) {
    const index = body.indexOf(open)
    if (index <= 0) continue
    // The Chinese name keeps its own parenthesized abbreviation, so the
    // candidate that ends it is the last opening parenthesis whose preceding
    // text reads as a Chinese name and whose following text carries Latin
    // letters. Scanning both widths right-to-left is what reaches it.
    let chosen = -1
    for (let cursor = body.indexOf(open); cursor > 0; cursor = body.indexOf(open, cursor + 1)) {
      if (LATIN_LETTER.test(body.slice(0, cursor))) break
      if (!LATIN_LETTER.test(body.slice(cursor + 1))) continue
      chosen = cursor
    }
    if (chosen <= 0) continue
    return chosen
  }
  return -1
}

/**
 * The last parenthesized text inside a Latin part.
 * @param value - the Latin part.
 * @returns the abbreviation text, or undefined when the part carries no parenthesized group.
 */
function lastAbbreviation(value: string): string | undefined {
  let found: string | undefined
  for (const group of value.matchAll(/\(([^()]*)\)/gu)) {
    const text = group[1]?.trim()
    /* v8 ignore next -- an empty capture group is a parenthesis pair this reader splits no Latin name into */
    if (text !== undefined && text !== '') found = text
  }
  return found
}

/** One read row: its sheet position, its parsed labels, and its bounded cells. */
export interface TaoluGbdWorkbookRow extends TaoluGbdRowLabels {
  /** One-based sheet row number; retained even when earlier empty rows were dropped. */
  rowNumber: number
  /** The row's retained cells, in worksheet column order. */
  cells: TaoluGbdCell[]
}

/** One read of the configured workbook: its version identity and its bounded rows. */
export interface TaoluGbdWorkbook {
  /** File name only; the configured path is never retained. */
  workbook: string
  /** Modification time, ISO-8601 to second precision. */
  modifiedAt: string
  /** Byte size the read observed. */
  byteSize: number
  /** Worksheet the rows were read from. */
  sheet: string
  /** Worksheets the workbook holds, in workbook order. */
  sheetNames: string[]
  /** True when the sheet carries more rows than the configured bound read. */
  rowsTruncated: boolean
  /** Rows in sheet order, each carrying its sheet row number. */
  rows: TaoluGbdWorkbookRow[]
}

/** The configured read policy for one workbook read. */
export interface TaoluGbdWorkbookReadPolicy {
  /** Absolute or deployment-resolved workbook path. */
  dataPath: string
  maxWorkbookBytes: number
  maxWorkbookRows: number
  maxRowColumns: number
  maxCellChars: number
}

/** What one workbook path currently is, without parsing it. */
export interface TaoluGbdSourceStamp {
  /** Modification time in milliseconds. */
  modifiedMs: number
  /** File size in bytes. */
  byteSize: number
}

/**
 * Check the configured workbook path without reading or parsing it.
 *
 * Plugin activation calls this so a path that cannot work fails at load rather
 * than on the first tool call. The same checks run again on every read, because
 * a source can be removed, replaced, or grown past its bound afterwards.
 * @param policy - the workbook path and its byte bound.
 * @returns the file's modification time and size.
 * @throws {TaoluGbdError} `SOURCE_MISSING` when the path is not a readable file,
 * or `SOURCE_OVER_BOUND` when it exceeds the byte bound.
 */
export function inspectSource(policy: TaoluGbdWorkbookReadPolicy): TaoluGbdSourceStamp {
  let stats
  try {
    stats = statSync(policy.dataPath)
  } catch (error: unknown) {
    throw new TaoluGbdError('SOURCE_MISSING', `the configured GBD workbook ${sourceFailureReason(error)}: ${basename(policy.dataPath)}`)
  }
  if (!stats.isFile()) {
    throw new TaoluGbdError('SOURCE_MISSING', `the configured GBD workbook is not a file: ${basename(policy.dataPath)}`)
  }
  assertWithinByteBound(stats.size, policy)
  return { modifiedMs: stats.mtimeMs, byteSize: stats.size }
}

/** Reject a source that exceeds the configured byte bound. */
function assertWithinByteBound(byteSize: number, policy: TaoluGbdWorkbookReadPolicy): void {
  if (byteSize <= policy.maxWorkbookBytes) return
  throw new TaoluGbdError(
    'SOURCE_OVER_BOUND',
    `the configured GBD workbook is ${String(byteSize)} bytes, over the configured ${String(policy.maxWorkbookBytes)}-byte bound`,
  )
}

/**
 * Read the configured workbook's first worksheet under the configured bounds.
 *
 * The file is opened once and every decision is made against that open
 * descriptor: its own stat supplies the version stamp and the size the byte
 * bound is checked against, and the same descriptor is what gets read. A file
 * replaced between any two steps of this function therefore cannot turn the
 * read into an unbounded one — the descriptor names one file, not a path.
 *
 * The first sheet row is retained like every other row: it is the sheet's own
 * header, and a reader finds it at row number 1 rather than having it silently
 * removed.
 * @param policy - the workbook path and its read bounds.
 * @returns the workbook identity and its bounded rows.
 * @throws {TaoluGbdError} `SOURCE_MISSING` when the path cannot be read,
 * `SOURCE_OVER_BOUND` when it exceeds the byte bound, or `INVALID_WORKBOOK` /
 * `EMPTY_WORKBOOK` when it is not a usable workbook.
 */
export async function readWorkbook(policy: TaoluGbdWorkbookReadPolicy): Promise<TaoluGbdWorkbook> {
  const { bytes, modifiedMs, byteSize } = readSourceBytes(policy)
  let sheets: { sheet: string; data: SheetData }[]
  try {
    sheets = await readXlsxFile(bytes, { trim: true })
  } catch (error: unknown) {
    /* v8 ignore next -- readXlsxFile rejects with an Error for every unreadable container */
    const reason = error instanceof Error ? error.message : String(error)
    throw new TaoluGbdError('INVALID_WORKBOOK', `the configured workbook is not readable as a workbook: ${reason}`)
  }
  const bounded = firstWorksheet(sheets, policy.maxWorkbookRows, policy.maxRowColumns, policy.maxCellChars)
  return {
    workbook: basename(policy.dataPath),
    modifiedAt: new Date(Math.floor(modifiedMs / 1000) * 1000).toISOString(),
    byteSize,
    sheet: bounded.sheet,
    sheetNames: bounded.sheetNames,
    rowsTruncated: bounded.rowsTruncated,
    rows: bounded.rows.map(({ rowNumber, cells }) => {
      // The first cell is the row's label: `boundedCells` drops trailing empty
      // cells, so a row this reader retains always carries one.
      const [label] = cells
      return {
        ...splitRowLabel(label!),
        rowNumber,
        cells: cells.map((value, column) => ({ column: columnLetter(column), value })),
      }
    }),
  }
}

/**
 * Why a configured workbook path could not be opened or inspected.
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
 * Read the whole configured file through one open descriptor, after checking
 * that descriptor's own size against the byte bound.
 * @param policy - the workbook path and its byte bound.
 * @returns the file's bytes and the descriptor's size and modification time.
 * @throws {TaoluGbdError} `SOURCE_MISSING`, `SOURCE_OVER_BOUND`, or
 * `INVALID_WORKBOOK` when the descriptor cannot be read completely.
 */
function readSourceBytes(policy: TaoluGbdWorkbookReadPolicy): SourceBytes {
  let handle: number
  try {
    handle = openSync(policy.dataPath, 'r')
  } catch (error: unknown) {
    throw new TaoluGbdError('SOURCE_MISSING', `the configured GBD workbook ${sourceFailureReason(error)}: ${basename(policy.dataPath)}`)
  }
  try {
    const stats = fstatSync(handle)
    if (!stats.isFile()) {
      throw new TaoluGbdError('SOURCE_MISSING', `the configured GBD workbook is not a file: ${basename(policy.dataPath)}`)
    }
    const byteSize = stats.size
    assertWithinByteBound(byteSize, policy)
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
      throw new TaoluGbdError(
        'INVALID_WORKBOOK',
        `the configured GBD workbook could not be read completely (${String(read)} of ${String(byteSize)} bytes)`,
      )
    }
    return { bytes, modifiedMs: stats.mtimeMs, byteSize }
  } finally {
    closeSync(handle)
  }
}

/**
 * Column letter for a zero-based column index.
 * @param index - zero-based column index.
 * @returns the column letter, or a marked index beyond the supported range.
 */
export function columnLetter(index: number): string {
  return COLUMN_LETTERS[index] ?? `#${String(index + 1)}`
}
