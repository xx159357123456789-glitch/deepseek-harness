/**
 * Catalog reading for the MR candidate-outcome search.
 *
 * `read-excel-file` unpacks and parses each workbook; this module owns the
 * deployment's read policy and the three catalogs' normalization: which single
 * worksheet is parsed, how many bytes and rows are bounded, which header
 * columns each source must carry, and how one row becomes the accession,
 * phenotype, population, sample size, and licensing status a result reports.
 * The configured files are read in place and never copied, and the configured
 * directory path itself stays out of every value the caller receives.
 * @module @deepseek-ai/dsh-tool-mr/catalog
 */

import { createHash } from 'node:crypto'
import { closeSync, fstatSync, openSync, readSync, statSync } from 'node:fs'
import { join } from 'node:path'
import readXlsxFile from 'read-excel-file/node'
import type { CellValue, SheetData } from 'read-excel-file/node'
import { CATALOG_FILES, REQUIRED_HEADERS } from './constants.ts'
import { TaoluMrError } from './errors.ts'
import type { CatalogSourceId, TaoluMrConfig } from './types.ts'
import { WIRE_BOUNDS } from './wire.ts'
import type { TaoluMrLicenseStatus, TaoluMrMatchedField, TaoluMrSourceStamp } from './wire.ts'

/** The configured read policy for one catalog-directory read. */
export interface TaoluMrCatalogReadPolicy {
  /** Directory holding the three catalog workbooks. */
  catalogDir: string
  maxFileBytes: number
  maxRows: number
}

/** One normalized catalog row, before any query is matched against it. */
export interface CatalogRow {
  source: CatalogSourceId
  /** File name only; the configured directory path is never retained. */
  file: string
  sheet: string
  /** One-based worksheet row number; the header is row 1. */
  rowNumber: number
  accession: string
  phenotype: string
  /** Publication title where the source carries one. */
  title: string | null
  /** Raw discovery-ancestry text where the source carries it. */
  population: string | null
  /** Sample size parsed from the ancestry text's leading count, else `null`. */
  sampleSize: number | null
  licenseStatus: TaoluMrLicenseStatus
  /** EFO trait text the query can also match, where the source carries it. */
  efoTrait: string | null
}

/** The searchable text fields of one row, most specific citation field first. */
const SEARCH_FIELDS: readonly (readonly [TaoluMrMatchedField, (row: CatalogRow) => string | null])[] = [
  ['phenotype', row => row.phenotype],
  ['efoTrait', row => row.efoTrait],
  ['accession', row => row.accession],
]

/**
 * Which of a row's text fields contains the normalized query term.
 * @param term - the normalized query text.
 * @param row - one normalized catalog row.
 * @returns the matched field name, or `undefined` when no field matches.
 */
export function matchRow(term: string, row: CatalogRow): TaoluMrMatchedField | undefined {
  for (const [field, read] of SEARCH_FIELDS) {
    const value = read(row)
    if (value !== null && value.toLowerCase().includes(term)) return field
  }
  return undefined
}

/**
 * Check the three configured catalog paths without reading or parsing them.
 *
 * Plugin activation calls this so a missing or oversized catalog fails at load
 * rather than on the first tool call. The same checks run again on every read,
 * because a source can be removed or grown past its bound afterwards.
 * @param policy - the catalog directory and its byte bound.
 * @throws {TaoluMrError} `SOURCE_MISSING` when a path is not a readable file,
 * or `SOURCE_OVER_BOUND` when it exceeds the byte bound.
 */
export function inspectCatalogs(policy: TaoluMrCatalogReadPolicy): void {
  for (const { file } of CATALOG_FILES) inspectOne(policy, file)
}

/** Check one configured catalog path without reading it. */
function inspectOne(policy: TaoluMrCatalogReadPolicy, file: string): void {
  const path = join(policy.catalogDir, file)
  let stats
  try {
    stats = statSync(path)
  } catch (error: unknown) {
    throw new TaoluMrError('SOURCE_MISSING', `the configured MR catalog ${sourceFailureReason(error)}: ${file}`)
  }
  if (!stats.isFile()) {
    throw new TaoluMrError('SOURCE_MISSING', `the configured MR catalog is not a file: ${file}`)
  }
  if (stats.size > policy.maxFileBytes) {
    throw new TaoluMrError(
      'SOURCE_OVER_BOUND',
      `the configured MR catalog ${file} is ${String(stats.size)} bytes, over the configured ${String(policy.maxFileBytes)}-byte bound`,
    )
  }
}

/** One catalog file's full read: its stamp and its normalized rows. */
export interface CatalogRead {
  /** One stamp per configured file, in the fixed catalog order. */
  stamps: TaoluMrSourceStamp[]
  /** Every normalized row the row bound retained, in catalog and sheet order. */
  rows: CatalogRow[]
}

/**
 * Read the three configured catalogs' first worksheets under the configured
 * bounds and normalize them.
 *
 * Each file is opened once and every decision is made against that open
 * descriptor: its own stat supplies the version stamp, the SHA-256 is taken
 * over the bytes actually read, and only the first worksheet is parsed, so a
 * workbook that declares extra sheets costs nothing. Header columns are
 * validated on every read, so a drifted export fails with `INVALID_CATALOG`
 * instead of reading `undefined` fields.
 * @param policy - the catalog directory and its bounds.
 * @returns one stamp per file and every retained normalized row.
 * @throws {TaoluMrError} `SOURCE_MISSING`, `SOURCE_OVER_BOUND`, or
 * `INVALID_CATALOG` when a configured catalog cannot be read as itself.
 */
export async function readCatalog(policy: TaoluMrCatalogReadPolicy): Promise<CatalogRead> {
  const stamps: TaoluMrSourceStamp[] = []
  const rows: CatalogRow[] = []
  for (const { source, file } of CATALOG_FILES) {
    const read = await readCatalogFile(policy, source, file)
    stamps.push(read.stamp)
    rows.push(...read.rows)
  }
  return { stamps, rows }
}

/** Read one catalog file's first worksheet and normalize its rows. */
async function readCatalogFile(
  policy: TaoluMrCatalogReadPolicy,
  source: CatalogSourceId,
  file: string,
): Promise<{ stamp: TaoluMrSourceStamp; rows: CatalogRow[] }> {
  inspectOne(policy, file)
  const { bytes, modifiedMs, byteSize } = readSourceBytes(join(policy.catalogDir, file), file, policy.maxFileBytes)
  const sheet = await parseFirstWorksheet(bytes, file)
  const header = (sheet.data[0] ?? []).map(cellValue => cellText(cellValue))
  const missing = REQUIRED_HEADERS[source].filter(name => !header.includes(name))
  if (missing.length > 0) {
    throw new TaoluMrError(
      'INVALID_CATALOG',
      `the configured MR catalog ${file} is missing the required column(s) ${missing.join(', ')}; found: ${header.join(', ')}`,
    )
  }
  const indexOf = (name: string): number => header.indexOf(name)
  const [accessionHeader, phenotypeHeader] = REQUIRED_HEADERS[source]
  const accessionColumn = indexOf(accessionHeader)
  const phenotypeColumn = indexOf(phenotypeHeader)
  const titleColumn = source === 'ebi' ? indexOf('title') : -1
  const ancestryColumn = source === 'ebi' ? indexOf('discoverySampleAncestry') : -1
  const efoColumn = source === 'ebi' ? indexOf('efoTraits') : -1
  const licenseColumn = source === 'ebi' ? indexOf('agreedToCc0') : -1

  const totalDataRows = Math.max(sheet.data.length - 1, 0)
  const examined = sheet.data.slice(1, 1 + policy.maxRows)
  const rows: CatalogRow[] = []
  let rowsWithoutAccession = 0
  let agreed = 0
  let notAgreed = 0
  let undeclared = 0
  for (const [index, cells] of examined.entries()) {
    const accession = cellText(cells[accessionColumn] ?? null)
    // The UKB sheet carries documentation rows whose code is the catalog's own
    // `N/A` placeholder; they name no phenotype and are counted, not matched.
    if (accession === '' || accession === 'N/A') {
      rowsWithoutAccession += 1
      continue
    }
    let licenseStatus: TaoluMrLicenseStatus = 'unknown'
    if (licenseColumn >= 0) {
      const value = cellText(cells[licenseColumn] ?? null).toLowerCase()
      if (value === 'yes') {
        licenseStatus = 'cc0-agreed'
        agreed += 1
      } else if (value === 'no') {
        licenseStatus = 'cc0-not-agreed'
        notAgreed += 1
      } else {
        licenseStatus = 'undeclared'
        undeclared += 1
      }
    }
    const population = ancestryColumn >= 0
      ? nullIfEmpty(cellText(cells[ancestryColumn] ?? null).slice(0, WIRE_BOUNDS.population))
      : null
    rows.push({
      source,
      file,
      sheet: sheet.sheet,
      rowNumber: index + 2,
      accession: accession.slice(0, WIRE_BOUNDS.accession),
      phenotype: cellText(cells[phenotypeColumn] ?? null).slice(0, WIRE_BOUNDS.phenotype),
      title: titleColumn >= 0
        ? nullIfEmpty(cellText(cells[titleColumn] ?? null).slice(0, WIRE_BOUNDS.title))
        : null,
      population,
      sampleSize: leadingSampleSize(population),
      licenseStatus,
      efoTrait: efoColumn >= 0 ? nullIfEmpty(cellText(cells[efoColumn] ?? null)) : null,
    })
  }
  return {
    stamp: {
      source,
      file,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      modifiedAt: new Date(Math.floor(modifiedMs / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/u, 'Z'),
      byteSize,
      sheet: sheet.sheet,
      totalDataRows,
      rowsRead: examined.length,
      rowsTruncated: totalDataRows > policy.maxRows,
      rowsWithoutAccession,
      license: {
        columnPresent: licenseColumn >= 0,
        agreed: licenseColumn >= 0 ? agreed : null,
        notAgreed: licenseColumn >= 0 ? notAgreed : null,
        undeclared: licenseColumn >= 0 ? undeclared : null,
      },
    },
    rows,
  }
}

/** The text, or `null` when it is empty. */
function nullIfEmpty(value: string): string | null {
  return value === '' ? null : value
}

/**
 * The leading integer of a catalog ancestry text, read as that entry's initial
 * sample size. The GWAS Catalog writes the discovery count as the text's first
 * token (`"9172 European"`); anything else parses as absent rather than guessed.
 * @param population - the raw ancestry text.
 * @returns the sample size, or `null` when the text carries no leading count.
 */
function leadingSampleSize(population: string | null): number | null {
  if (population === null) return null
  const match = /^([\d,]+)(\s|$)/.exec(population)
  const digits = match?.[1] ?? ''
  if (digits === '') return null
  const value = Number(digits.replaceAll(',', ''))
  return Number.isSafeInteger(value) && value >= 0 ? value : null
}

/** One worksheet cell as display text. */
function cellText(value: CellValue | null): string {
  if (value === null) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
  return value instanceof Date ? value.toISOString() : String(value)
}

/**
 * Parse only the first worksheet of one catalog's bytes.
 *
 * The `sheets: [1]` option is what keeps a workbook's other sheets unparsed:
 * the shipped UKB.xlsx declares a second, million-row sheet that this reader
 * must never pay for.
 * @param bytes - the complete catalog file bytes.
 * @param file - the file name, for the error message.
 * @returns the worksheet's name and rows.
 * @throws {TaoluMrError} `INVALID_CATALOG` when the bytes are not a workbook.
 */
async function parseFirstWorksheet(bytes: Buffer, file: string): Promise<{ sheet: string; data: SheetData }> {
  // The runtime honors a `sheets` list (it maps each entry to the workbook's
  // relation id and parses only those sheets, returning their names), but
  // read-excel-file 9.3.10's `Options` type does not declare it, so the
  // one-option widening is local to this call; a structurally-typed variable,
  // not a cast, keeps every other option checked.
  const options: { trim: boolean; sheets: number[] } = { trim: true, sheets: [1] }
  let sheets: { sheet: string; data: SheetData }[]
  try {
    sheets = await readXlsxFile(bytes, options)
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new TaoluMrError('INVALID_CATALOG', `the configured MR catalog ${file} is not readable as a workbook: ${reason}`)
  }
  const first = sheets[0]
  if (first === undefined) {
    throw new TaoluMrError('INVALID_CATALOG', `the configured MR catalog ${file} holds no worksheet`)
  }
  return { sheet: first.sheet, data: first.data }
}

/** Why a configured catalog path could not be opened or inspected. */
function sourceFailureReason(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | null)?.code
  /* v8 ignore next -- every error statSync throws on a malformed or missing path carries a
     code; the crash-safety clause covers a value the signature declares as unknown */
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
 * that descriptor's own size against the byte bound. A file replaced between
 * any two steps of this function therefore cannot turn the read into an
 * unbounded one — the descriptor names one file, not a path.
 * @param path - the configured file path.
 * @param file - the file name, for the error messages.
 * @param maxFileBytes - the configured byte bound.
 * @returns the file's bytes and the descriptor's size and modification time.
 * @throws {TaoluMrError} `SOURCE_MISSING`, `SOURCE_OVER_BOUND`, or
 * `INVALID_CATALOG` when the descriptor cannot be read completely.
 */
function readSourceBytes(path: string, file: string, maxFileBytes: number): SourceBytes {
  let handle: number
  try {
    handle = openSync(path, 'r')
  } catch (error: unknown) {
    throw new TaoluMrError('SOURCE_MISSING', `the configured MR catalog ${sourceFailureReason(error)}: ${file}`)
  }
  try {
    const stats = fstatSync(handle)
    if (!stats.isFile()) {
      throw new TaoluMrError('SOURCE_MISSING', `the configured MR catalog is not a file: ${file}`)
    }
    const byteSize = stats.size
    if (byteSize > maxFileBytes) {
      throw new TaoluMrError(
        'SOURCE_OVER_BOUND',
        `the configured MR catalog ${file} is ${String(byteSize)} bytes, over the configured ${String(maxFileBytes)}-byte bound`,
      )
    }
    const bytes = Buffer.alloc(byteSize)
    let read = 0
    while (read < byteSize) {
      const chunk = readSync(handle, bytes, read, byteSize - read, read)
      /* v8 ignore next -- a descriptor fresh from openSync reports the size it holds, so a
         short read is not constructible without monkey-patching node:fs */
      if (chunk === 0) break
      read += chunk
    }
    /* v8 ignore next 5 -- the loop above ends only at the reported size; reaching a short read needs the same unconstructible truncation */
    if (read !== byteSize) {
      throw new TaoluMrError(
        'INVALID_CATALOG',
        `the configured MR catalog ${file} could not be read completely (${String(read)} of ${String(byteSize)} bytes)`,
      )
    }
    return { bytes, modifiedMs: stats.mtimeMs, byteSize }
  } finally {
    closeSync(handle)
  }
}

/** The directory read policy one configuration describes. */
export function catalogPolicy(config: TaoluMrConfig): TaoluMrCatalogReadPolicy {
  return { catalogDir: config.catalogDir, maxFileBytes: config.maxFileBytes, maxRows: config.maxRows }
}
