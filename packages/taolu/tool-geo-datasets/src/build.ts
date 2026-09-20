/**
 * The pure build logic behind the Geo dataset library.
 *
 * One workbook of reviewed GEO shipments becomes one JSONL record per dataset:
 * blacklisted rows are dropped, the rest are merged by `数据集`, disease and
 * group terms are extracted, the prognosis flag is enriched from the clinical
 * text, sequencing types are checked against the closed vocabulary, and every
 * field is held to its bound. Reading the workbook bytes is the only input, so
 * the CLI and the unit tests drive the same functions.
 * @module @deepseek-ai/dsh-tool-geo-datasets/build
 */

import { createHash } from 'node:crypto'
import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import readXlsxFile from 'read-excel-file/node'
import type { CellValue } from 'read-excel-file/node'
import {
  GEO_BLACKLIST_VALUE,
  GEO_FIELD_BOUNDS,
  GEO_FLAG_YES,
  GEO_GROUP_SEPARATOR,
  GEO_GROUPS_BOUND,
  GEO_PROGNOSIS_KEYWORDS,
  GEO_SEQUENCING_TYPE_SEPARATORS,
  GEO_SEQUENCING_TYPES,
  GEO_TERM_BOUND,
  GEO_WORKBOOK_HEADERS,
} from './constants.ts'
import type { GeoBound } from './constants.ts'
import type { GeoDatasetRecord, GeoRecordAccumulator, GeoSequencingType } from './types.ts'

/** One data row of the source workbook, as the columns the merge reads. */
export interface GeoWorkbookRow {
  disease: string
  tumorType: string
  gse: string
  species: string
  tissue: string
  seqTech: string
  seqType: string
  groups: string
  clinical: string
  prognosis: string
  geoLink: string
  geo2rLink: string
  pubmedLink: string
  blacklisted: boolean
}

/** What one build read of the workbook observed. */
export interface GeoBuildStats {
  /** Data rows the worksheet held, excluding its header row. */
  rowsRead: number
  /** Rows dropped because `是否是黑名单数据集` was `是`. */
  blacklisted: number
  /** Rows dropped because `数据集` was empty, so they name no dataset to merge into. */
  rowsWithoutGse: number
  /** `测序类型` tokens outside the vocabulary; a non-zero value always fails the build. */
  unknownVocabulary: number
  /** Records whose joined `分组` text was cut at the character bound. */
  groupsTruncated: number
}

/** One workbook's complete build: its dataset records and what the read observed. */
export interface GeoLibraryBuild {
  /** One record per `数据集`, in first-appearance order. */
  records: GeoDatasetRecord[]
  stats: GeoBuildStats
}

/**
 * Whether a clinical text names a survival endpoint.
 *
 * A record whose `是否有临床信息` text names any {@link GEO_PROGNOSIS_KEYWORDS}
 * marker counts as holding prognosis information, whatever its own prognosis
 * column says. This is the port of the source pipeline's enrichment step.
 * @param clinicalText - the row's `是否有临床信息` text.
 * @returns `true` when the text names at least one endpoint.
 */
export function namesPrognosisEndpoint(clinicalText: string): boolean {
  const text = clinicalText.toLowerCase()
  return GEO_PROGNOSIS_KEYWORDS.some(keyword => text.includes(keyword.toLowerCase()))
}

/**
 * Normalize a `物种` cell into its names.
 *
 * The column stores JSON-ish arrays (`["人", "小鼠"]`), an empty array for an
 * unknown species, and occasionally a bare name, so the cell is unwrapped and
 * split rather than parsed as JSON.
 * @param text - the raw `物种` cell text.
 * @returns the species names in cell order, deduplicated case-insensitively.
 */
export function normalizeSpecies(text: string): string[] {
  const inner = text.trim().replace(/^\[/u, '').replace(/\]$/u, '')
  const names: string[] = []
  const seen = new Set<string>()
  for (const part of inner.split(',')) {
    const name = part.trim().replace(/^"/u, '').replace(/"$/u, '').trim()
    const key = name.toLowerCase()
    if (key === '' || seen.has(key)) continue
    seen.add(key)
    names.push(name)
  }
  return names
}

/**
 * Split a `测序类型` cell into vocabulary members.
 * @param text - the raw `测序类型` cell text.
 * @param fail - called with the offending token when one is outside the vocabulary; it must not return.
 * @returns the vocabulary members the cell names, without duplicates.
 * @throws Whatever `fail` throws, so the build reports the token and its dataset.
 */
export function normalizeSequencingTypes(
  text: string,
  fail: (token: string) => never,
): GeoSequencingType[] {
  const types: GeoSequencingType[] = []
  for (const part of text.split(GEO_SEQUENCING_TYPE_SEPARATORS)) {
    const token = part.trim()
    if (token === '') continue
    const known = GEO_SEQUENCING_TYPES.find(candidate => candidate === token)
    if (known === undefined) fail(token)
    if (!types.includes(known)) types.push(known)
  }
  return types
}

/**
 * Extract disease terms from a `疾病` cell.
 *
 * This is the port of `step2_build_index.py`: the cell splits on `、`, `，`, and
 * `,`, and each `中文（English, ALT）` part contributes its Chinese name plus
 * every comma- or slash-separated alias of two or more characters inside the
 * parentheses.
 * @param text - the raw `疾病` cell text.
 * @returns the terms in source order.
 */
export function extractDiseaseKeywords(text: string): string[] {
  const terms: string[] = []
  for (const raw of text.split(/[、，,]/u)) {
    const part = raw.trim()
    if (part === '') continue
    const parenthesized = /^(.+?)（(.+?)）/u.exec(part)
    if (parenthesized === null) {
      if (part.length >= 2) terms.push(part)
      continue
    }
    const chinese = (parenthesized[1] ?? '').trim()
    if (chinese !== '') terms.push(chinese)
    for (const alias of (parenthesized[2] ?? '').split(/[,/]/u)) {
      const trimmed = alias.trim()
      if (trimmed.length >= 2) terms.push(trimmed)
    }
  }
  return terms
}

/**
 * Extract disease terms from a `分组` cell.
 *
 * This is the port of `step2_build_index.py`: the cell splits on `；` and `;`,
 * each segment must carry an example count and must not start with `分为`, and
 * the term is the text before the segment's first full-width or half-width
 * colon, with a leading list number removed.
 * @param text - the raw `分组` cell text.
 * @returns the terms in source order.
 */
export function extractGroupTerms(text: string): string[] {
  const terms: string[] = []
  for (const raw of text.split(/[；;]/u)) {
    const segment = raw.trim()
    if (segment === '' || segment.startsWith('分为') || !segment.includes('例')) continue
    const colon = /^(.+?)[:：]/u.exec(segment)
    if (colon === null) continue
    const name = (colon[1] ?? '').replace(/^\d+[、.]/u, '').trim()
    if (name.length >= 2) terms.push(name)
  }
  return terms
}

/**
 * The longest prefix of a text that fits a character and byte bound.
 *
 * Both counts grow with the prefix, so the search bisects the boundaries
 * between characters instead of walking the text: a truncated `分组` text costs
 * a logarithmic number of byte counts rather than one per character.
 * @param text - the text to truncate.
 * @param bound - the character and UTF-8 byte bound the prefix must satisfy.
 * @returns the longest fitting prefix, which is the text itself when it fits.
 */
export function truncateToBound(text: string, bound: GeoBound): string {
  const fits = (end: number): boolean => {
    const candidate = text.slice(0, end)
    return candidate.length <= bound.chars && Buffer.byteLength(candidate, 'utf8') <= bound.bytes
  }
  const length = text.length
  if (fits(length)) return text
  let low = 0
  let high = length
  while (low < high) {
    const middle = low + Math.floor((high - low + 1) / 2)
    if (fits(middle)) low = middle
    else high = middle - 1
  }
  return text.slice(0, low)
}

/** One field's measured size against the bound it must satisfy. */
interface BoundViolation {
  field: string
  value: string
  bound: GeoBound
  chars: number
  bytes: number
}

/** Check one string field, recording the violation instead of throwing. */
function checkText(field: string, value: string, bound: GeoBound, violations: BoundViolation[]): void {
  const chars = value.length
  const bytes = Buffer.byteLength(value, 'utf8')
  if (chars > bound.chars || bytes > bound.bytes) violations.push({ field, value, bound, chars, bytes })
}

/** Check one multi-valued field's joined length and each of its entries. */
function checkValues(
  field: string,
  values: readonly string[],
  bound: GeoBound,
  violations: BoundViolation[],
): void {
  checkText(field, values.join(GEO_GROUP_SEPARATOR), bound, violations)
  for (const value of values) checkText(field, value, GEO_TERM_BOUND, violations)
}

/**
 * Fail when any field of a record is over its bound.
 *
 * Truncation is not a fallback here: only `分组` may be cut, and the record then
 * carries `groupsTruncated`. Every other field over its bound is a source-drift
 * signal, so the build names the field, its measured size, and the record's
 * accession instead of writing a quietly shortened value.
 * @param record - the merged record to check.
 * @throws {RangeError} naming the offending field, its size, and the record's GSE id.
 */
export function assertRecordBounds(record: GeoDatasetRecord): void {
  const violations: BoundViolation[] = []
  checkText('gse', record.gse, GEO_FIELD_BOUNDS.gse, violations)
  checkText('disease', record.disease, GEO_FIELD_BOUNDS.disease, violations)
  checkText('tissue', record.tissue, GEO_FIELD_BOUNDS.tissue, violations)
  checkText('tumorType', record.tumorType, GEO_FIELD_BOUNDS.tumorType, violations)
  checkText('seqTech', record.seqTech, GEO_FIELD_BOUNDS.seqTech, violations)
  checkText('groups', record.groups, GEO_FIELD_BOUNDS.groups, violations)
  checkText('geoLink', record.geoLink, GEO_FIELD_BOUNDS.link, violations)
  checkText('geo2rLink', record.geo2rLink, GEO_FIELD_BOUNDS.link, violations)
  checkText('pubmedLink', record.pubmedLink, GEO_FIELD_BOUNDS.link, violations)
  checkValues('diseaseKeywords', record.diseaseKeywords, GEO_FIELD_BOUNDS.diseaseKeywords, violations)
  checkValues('terms', record.terms, GEO_FIELD_BOUNDS.terms, violations)
  checkValues('species', record.species, GEO_FIELD_BOUNDS.species, violations)
  checkValues('seqType', record.seqType, GEO_FIELD_BOUNDS.seqType, violations)
  const first = violations[0]
  if (first === undefined) return
  throw new RangeError(
    `the Geo record ${record.gse} holds a ${first.field} value of ${String(first.chars)} characters `
    + `and ${String(first.bytes)} bytes, over the ${String(first.bound.chars)}-character `
    + `and ${String(first.bound.bytes)}-byte bound: ${first.value.slice(0, 120)}`,
  )
}

/** One worksheet's data rows and the name of the sheet they came from. */
export interface GeoWorkbookSheet {
  /** The parsed worksheet's name. */
  sheet: string
  /** Every row, the header row first; an empty cell reads as `null`. */
  rows: readonly (readonly (CellValue | null)[])[]
}

/**
 * Read the workbook bytes' first worksheet.
 *
 * The `sheets: [1]` list keeps the workbook's other sheets unparsed, exactly as
 * the MR catalog reader does. The shipped workbook is 36 MB and 171,376 rows,
 * so a caller launches Node with `--stack-size=4000`; the reader overflows the
 * default stack on it.
 * @param bytes - the complete workbook file bytes.
 * @returns the worksheet's name and its rows.
 * @throws {Error} when the bytes are not a workbook, or hold no worksheet.
 */
export async function readWorkbookSheet(bytes: Buffer): Promise<GeoWorkbookSheet> {
  // read-excel-file 9.3.10's `Options` type does not declare `sheets`, though the
  // runtime honors it; the widening stays local to this call so every other
  // option is still checked.
  const options: { trim: boolean; sheets: number[] } = { trim: true, sheets: [1] }
  const sheets: { sheet: string; data: (CellValue | null)[][] }[] = await readXlsxFile(bytes, options)
  const first = sheets[0]
  /* v8 ignore next -- a parsed workbook with `sheets: [1]` always reports the sheet it was asked for */
  if (first === undefined) throw new Error('the Geo workbook holds no worksheet')
  return { sheet: first.sheet, rows: first.data }
}

/** One cell as trimmed display text. */
function cellText(value: CellValue | null | undefined): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value)
  /* v8 ignore next -- read-excel-file's date cells are numbers, so its cell union has no residual member here */
  return String(value as unknown)
}

/**
 * Project one worksheet into the rows the merge reads.
 *
 * The header row names the columns, so a drifted export fails here instead of
 * merging empty strings into every record.
 * @param sheet - one parsed worksheet.
 * @returns one {@link GeoWorkbookRow} per data row, in sheet order.
 * @throws {Error} naming the column(s) the workbook is missing.
 */
export function toWorkbookRows(sheet: GeoWorkbookSheet): GeoWorkbookRow[] {
  const header = (sheet.rows[0] ?? []).map(cell => cellText(cell))
  const missing = GEO_WORKBOOK_HEADERS.filter(name => !header.includes(name))
  if (missing.length > 0) {
    throw new Error(
      `the Geo workbook is missing the required column(s) ${missing.join(', ')}; found: ${header.join(', ')}`,
    )
  }
  const column = (name: string): number => header.indexOf(name)
  const at = {
    disease: column('疾病'),
    tumorType: column('肿瘤|非肿瘤'),
    gse: column('数据集'),
    species: column('物种'),
    tissue: column('组织来源'),
    seqTech: column('测序技术'),
    seqType: column('测序类型'),
    groups: column('分组'),
    clinical: column('是否有临床信息'),
    prognosis: column('是否有预后信息'),
    geoLink: column('geo详情页链接'),
    geo2rLink: column('geo2r链接'),
    pubmedLink: column('pubmed链接'),
    blacklist: column('是否是黑名单数据集'),
  }
  const rows: GeoWorkbookRow[] = []
  for (const cells of sheet.rows.slice(1)) {
    const cell = (index: number): string => cellText(cells[index])
    rows.push({
      disease: cell(at.disease),
      tumorType: cell(at.tumorType),
      gse: cell(at.gse),
      species: cell(at.species),
      tissue: cell(at.tissue),
      seqTech: cell(at.seqTech),
      seqType: cell(at.seqType),
      groups: cell(at.groups),
      clinical: cell(at.clinical),
      prognosis: cell(at.prognosis),
      geoLink: cell(at.geoLink),
      geo2rLink: cell(at.geo2rLink),
      pubmedLink: cell(at.pubmedLink),
      blacklisted: cell(at.blacklist) === GEO_BLACKLIST_VALUE,
    })
  }
  return rows
}

/** One empty accumulator for a dataset first seen on this row. */
function startRecord(row: GeoWorkbookRow): GeoRecordAccumulator {
  return {
    gse: row.gse,
    disease: row.disease,
    tumorType: row.tumorType,
    tissue: row.tissue,
    seqTech: row.seqTech,
    species: new Map<string, string>(),
    seqType: new Set<GeoSequencingType>(),
    diseaseKeywords: new Map<string, string>(),
    terms: new Map<string, string>(),
    groupParts: [],
    groupChars: 0,
    groupsTruncated: false,
    hasClinical: false,
    hasPrognosis: false,
    geoLink: '',
    geo2rLink: '',
    pubmedLink: '',
  }
}

/**
 * Add one term under its deduplication key.
 *
 * The key is the trimmed lowercase text, and the value the first spelling that
 * produced it, so terms deduplicate case-insensitively while the record keeps
 * the source's casing.
 */
function addUnique(target: Map<string, string>, value: string): void {
  const key = value.trim().toLowerCase()
  if (key === '' || target.has(key)) return
  target.set(key, value.trim())
}

/** One source term list, appended to its dataset's accumulator. */
type TermExtractor = (text: string) => string[]

/** One row's contribution, appended to its dataset's accumulator. */
function mergeRow(
  accumulator: GeoRecordAccumulator,
  row: GeoWorkbookRow,
  diseaseKeywordsOf: TermExtractor,
  fail: (token: string, gse: string) => never,
): void {
  for (const name of normalizeSpecies(row.species)) addUnique(accumulator.species, name)
  for (const type of normalizeSequencingTypes(row.seqType, token => fail(token, row.gse))) {
    accumulator.seqType.add(type)
  }
  for (const keyword of diseaseKeywordsOf(row.disease)) addUnique(accumulator.diseaseKeywords, keyword)
  for (const term of extractGroupTerms(row.groups)) addUnique(accumulator.terms, term)
  if (row.clinical === GEO_FLAG_YES) accumulator.hasClinical = true
  if (row.prognosis === GEO_FLAG_YES || namesPrognosisEndpoint(row.clinical)) accumulator.hasPrognosis = true
  if (accumulator.geoLink === '') accumulator.geoLink = row.geoLink
  if (accumulator.geo2rLink === '') accumulator.geo2rLink = row.geo2rLink
  if (accumulator.pubmedLink === '') accumulator.pubmedLink = row.pubmedLink
  if (row.groups === '' || accumulator.groupsTruncated) return
  const addition = accumulator.groupParts.length === 0 ? row.groups : GEO_GROUP_SEPARATOR + row.groups
  accumulator.groupParts.push(row.groups)
  accumulator.groupChars += addition.length
  if (accumulator.groupChars > GEO_GROUPS_BOUND) accumulator.groupsTruncated = true
}

/** Finish one accumulator into a bounded record. */
function finishRecord(accumulator: GeoRecordAccumulator): GeoDatasetRecord {
  const record: GeoDatasetRecord = {
    gse: accumulator.gse,
    disease: accumulator.disease,
    diseaseKeywords: [...accumulator.diseaseKeywords.values()],
    terms: [...accumulator.terms.values()],
    species: [...accumulator.species.values()],
    tissue: accumulator.tissue,
    tumorType: accumulator.tumorType,
    seqTech: accumulator.seqTech,
    seqType: [...accumulator.seqType],
    hasClinical: accumulator.hasClinical,
    hasPrognosis: accumulator.hasPrognosis,
    groups: truncateToBound(accumulator.groupParts.join(GEO_GROUP_SEPARATOR), GEO_FIELD_BOUNDS.groups),
    groupsTruncated: accumulator.groupsTruncated,
    geoLink: accumulator.geoLink,
    geo2rLink: accumulator.geo2rLink,
    pubmedLink: accumulator.pubmedLink,
  }
  assertRecordBounds(record)
  return record
}

/**
 * Merge one worksheet's rows into the dataset library.
 *
 * Rows are dropped when they are blacklisted or name no dataset; the rest merge
 * into one record per `数据集` in first-appearance order, and every resulting
 * record must satisfy its bounds.
 * @param rows - the projected workbook rows.
 * @returns one record per dataset and what the read observed.
 * @throws {Error} when a `测序类型` token is outside the vocabulary, naming the token and its dataset.
 * @throws {RangeError} when a record violates a field bound.
 */
export function buildGeoLibrary(rows: readonly GeoWorkbookRow[]): GeoLibraryBuild {
  const accumulators = new Map<string, GeoRecordAccumulator>()
  const stats: GeoBuildStats = {
    rowsRead: rows.length,
    blacklisted: 0,
    rowsWithoutGse: 0,
    unknownVocabulary: 0,
    groupsTruncated: 0,
  }
  for (const row of rows) {
    if (row.blacklisted) {
      stats.blacklisted += 1
      continue
    }
    if (row.gse === '') {
      stats.rowsWithoutGse += 1
      continue
    }
    let accumulator = accumulators.get(row.gse)
    if (accumulator === undefined) {
      accumulator = startRecord(row)
      accumulators.set(row.gse, accumulator)
    }
    mergeRow(accumulator, row, extractDiseaseKeywords, (token, gse) => {
      stats.unknownVocabulary += 1
      throw new Error(`the Geo dataset ${gse} names an unknown 测序类型: ${token}`)
    })
  }
  const records = [...accumulators.values()].map(finishRecord)
  stats.groupsTruncated = records.filter(record => record.groupsTruncated).length
  return { records, stats }
}

/** One source file's identity and content. */
export interface GeoSourceBytes {
  /** The whole file, as read. */
  bytes: Buffer
  /** The SHA-256 of {@link bytes}, as lowercase hex. */
  sha256: string
}

/**
 * Read a workbook file and stamp it.
 *
 * The whole file is buffered because `read-excel-file` parses buffers only, and
 * the digest is taken over exactly those bytes, so the summary line identifies
 * the content the records came from.
 * @param path - the workbook path to read.
 * @returns the file's bytes and their SHA-256.
 * @throws Whatever `openSync` or `readSync` throws when the path is unreadable.
 */
export function readSourceBytes(path: string): GeoSourceBytes {
  const handle = openSync(path, 'r')
  try {
    const byteSize = fstatSync(handle).size
    const bytes = Buffer.alloc(byteSize)
    let read = 0
    while (read < byteSize) {
      const chunk = readSync(handle, bytes, read, byteSize - read, read)
      if (chunk === 0) break
      read += chunk
    }
    return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') }
  } finally {
    closeSync(handle)
  }
}
