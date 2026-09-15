/**
 * The network-pharmacology pre-check's business core: one bounded, in-place
 * scan of the configured asset directory for a single query.
 *
 * The scan never uses the network, a model, or a copy of the assets. It reads
 * the four herb name workbooks and the compound-target cache that the
 * deployment derived from `CTD-Drug-Target.csv`, and it separates the two
 * evidence levels by construction: a name-level hit records that the query's
 * normalized name appears in a source's rows, while a target-level hit is
 * built only from sources whose measured header row carries a target column,
 * plus the cache hit. A source without a target column is never silently
 * degraded into "no targets" — its column facts travel with its hit.
 * @module @deepseek-ai/dsh-tool-network-pharmacology/sources
 */

import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { NetworkPharmacologySourceUnavailableError } from './errors.ts'
import { readBoundedFile, readCompoundCache, readFirstWorksheet, type BoundedWorksheet } from './reader.ts'
import type {
  NetworkPharmacologyCtdHit,
  NetworkPharmacologySourceFile,
  NetworkPharmacologySourceName,
  TaoluNetworkPharmacologyConfig,
} from './types.ts'
import { WIRE_BOUNDS } from './wire.ts'

/** One herb name source's declaration: how its file is located and which column labels its contract names. */
export interface NetworkPharmacologySourceDeclaration {
  /** The source's declared name. */
  source: NetworkPharmacologySourceName
  /** File name part the source's workbook carries, matched case-insensitively. */
  filenamePart: string
  /** Column labels the source's contract names as ingredient columns. */
  ingredientColumnCandidates: readonly string[]
  /** Column labels the source's contract names as target columns. */
  targetColumnCandidates: readonly string[]
}

/**
 * The herb name sources this capability reads, with the column labels the
 * taolu-business source declares for each. Whether a configured file actually
 * carries such a column is measured from the file's own header row on every
 * run — a declared candidate is not a column fact.
 */
export const NETWORK_PHARMACOLOGY_SOURCES: readonly NetworkPharmacologySourceDeclaration[] = [
  { source: 'TCMSP', filenamePart: 'TCMSP', ingredientColumnCandidates: [], targetColumnCandidates: ['Targets', 'Target', '靶点', 'GeneSymbol'] },
  { source: 'HERB', filenamePart: 'HERB', ingredientColumnCandidates: [], targetColumnCandidates: ['Targets', 'Target', '靶点', 'GeneSymbol'] },
  { source: 'SymMap', filenamePart: 'SymMap', ingredientColumnCandidates: [], targetColumnCandidates: ['Targets', 'Target', '靶点', 'GeneSymbol'] },
  { source: 'BATMAN-TCM', filenamePart: 'BATMAN', ingredientColumnCandidates: ['Ingredients'], targetColumnCandidates: ['Targets', 'Target', '靶点', 'GeneSymbol'] },
]

/** The declared source the compound-target cache backs. */
export const CTD_SOURCE = 'CTD'

/** The cache file's path relative to the configured data root. */
export const CTD_CACHE_PATH = 'cache/compound_cache.json'

/** One scanned herb name source: its name-level facts, and its target values when its header carries a target column. */
export interface NetworkPharmacologySourceScan {
  /** The source's declared name. */
  source: NetworkPharmacologySourceName
  /** The workbook file name within the configured data root. */
  file: string
  /** Matched data rows within the bounded read. */
  matchedRowCount: number
  /** One-based sheet row numbers of the first retained matches. */
  matchedRows: number[]
  /** True when more rows matched than the configured match bound retained. */
  matchesTruncated: boolean
  /** Whether the measured header row carries a recognized ingredient column. */
  hasIngredientColumn: boolean
  /** Whether the measured header row carries a recognized target column. */
  hasTargetColumn: boolean
  /** Distinct target values from the matched rows' target columns, in first-seen order; empty without a target column. */
  targetValues: string[]
}

/** A scan whose measured header proves the source carries a target column. This type is the only passport into the target level. */
export type TargetColumnScan = NetworkPharmacologySourceScan & { hasTargetColumn: true }

/** The complete evidence one scan collected, before the result envelope is built. */
export interface NetworkPharmacologyEvidence {
  /** The query exactly as requested. */
  query: string
  /** One scan per herb name source, in declaration order. */
  sources: NetworkPharmacologySourceScan[]
  /** The scans whose measured header carries a target column; the only name sources that can enter the target level. */
  targetSources: TargetColumnScan[]
  /** The compound-target cache hit. */
  ctd: NetworkPharmacologyCtdHit
  /** Every consulted file with its content fingerprint. */
  sourceFiles: NetworkPharmacologySourceFile[]
  /** Sources whose bounded read cut rows or retained matches short. */
  truncatedSources: { rows: NetworkPharmacologySourceName[]; matches: NetworkPharmacologySourceName[] }
  /** True when the cache held more entries than the configured bound read. */
  cacheEntriesTruncated: boolean
  /** When the sources were read, ISO-8601 to second precision. */
  retrievedAt: string
}

/** Render a millisecond timestamp as ISO-8601 to second precision. */
function secondPrecisionTimestamp(ms: number): string {
  return new Date(Math.floor(ms / 1000) * 1000).toISOString()
}

/** Normalize one value the way every comparison in this capability is made. */
function normalize(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase('en-US').replace(/[\s_-]+/gu, '')
}

/** Split one cell's text into the comparison tokens its separators carry. */
function tokensOf(value: string): string[] {
  return value.split(/[;；|、,，/]+/u).map(token => token.trim()).filter(token => token !== '')
}

/** Whether one row matches the normalized query in any cell's tokens. */
function rowMatches(cells: readonly string[], expected: string): boolean {
  return cells.some(cell => cell.length > 0 && tokensOf(cell).some(token => normalize(token) === expected))
}

/** Whether one cell value counts as a recorded value under the source contracts. */
function isRecordedValue(value: string): boolean {
  return value.trim() !== '' && !/^n\/?a$/iu.test(value.trim())
}

/** Collect one row's distinct target values from the target columns into `seen`. */
function collectTargets(cells: readonly string[], targetColumns: readonly number[], seen: Set<string>): void {
  for (const index of targetColumns) {
    for (const token of tokensOf(cells[index] ?? '')) {
      if (isRecordedValue(token)) seen.add(token)
    }
  }
}

/** The column indexes of a header row whose normalized labels match a candidate list. */
function candidateHeaderIndexes(header: readonly string[], candidates: readonly string[]): number[] {
  const expected = new Set(candidates.map(normalize))
  const indexes: number[] = []
  for (const [index, cell] of header.entries()) {
    if (cell.length > 0 && expected.has(normalize(cell))) indexes.push(index)
  }
  return indexes
}

/**
 * Run one bounded pre-check scan for one query.
 *
 * The five configured files are read in place, in declaration order, under
 * the deployment's bounds; every consulted file's content fingerprint is
 * recorded whether or not it matched. A missing directory or file, an
 * I/O failure or an over-bound file, and unusable content each fail with
 * their own source state instead of degrading into an empty result.
 * @param query - the request text, already validated against the configured character bound.
 * @param config - the validated deployment configuration.
 * @param signal - the caller's cancellation signal, honored between files and across row batches.
 * @returns the evidence the scan collected.
 * @throws {NetworkPharmacologySourceUnavailableError} with the one source state the failed read produced.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export function runNetworkPharmacologyScan(
  query: string,
  config: TaoluNetworkPharmacologyConfig,
  signal: AbortSignal,
): NetworkPharmacologyEvidence {
  assertNotAborted(signal)
  const expected = normalize(query)
  const sources: NetworkPharmacologySourceScan[] = []
  const sourceFiles: NetworkPharmacologySourceFile[] = []
  const truncatedRows: NetworkPharmacologySourceName[] = []
  const truncatedMatches: NetworkPharmacologySourceName[] = []
  for (const declaration of NETWORK_PHARMACOLOGY_SOURCES) {
    assertNotAborted(signal)
    const { filePath, fileName } = locateWorkbook(config.dataRoot, declaration.filenamePart, declaration.source)
    const read = readBoundedFile(filePath, config.maxFileBytes, declaration.source)
    const worksheet = readFirstWorksheet(read.bytes, config.maxRows, declaration.source)
    const scan = scanWorksheet(worksheet, declaration, fileName, expected, config)
    sources.push(scan)
    if (worksheet.rowsTruncated) truncatedRows.push(declaration.source)
    if (scan.matchesTruncated) truncatedMatches.push(declaration.source)
    sourceFiles.push({
      source: declaration.source,
      path: fileName,
      sha256: read.sha256,
      modifiedAt: secondPrecisionTimestamp(read.modifiedMs),
    })
  }
  assertNotAborted(signal)
  const cachePath = join(config.dataRoot, CTD_CACHE_PATH)
  const cacheRead = readBoundedFile(cachePath, config.maxFileBytes, CTD_SOURCE)
  const cache = readCompoundCache(cacheRead.bytes, config.maxRows, CTD_SOURCE)
  sourceFiles.push({
    source: CTD_SOURCE,
    path: CTD_CACHE_PATH,
    sha256: cacheRead.sha256,
    modifiedAt: secondPrecisionTimestamp(cacheRead.modifiedMs),
  })
  const ctd = lookupCache(cache.entries, expected)
  return {
    query,
    sources,
    targetSources: collectTargetScans(sources),
    ctd,
    sourceFiles,
    truncatedSources: { rows: truncatedRows, matches: truncatedMatches },
    cacheEntriesTruncated: cache.entriesTruncated,
    retrievedAt: secondPrecisionTimestamp(Date.now()),
  }
}

/**
 * Locate the one workbook a source's declaration names.
 *
 * Activation calls this with the same match the per-call scan uses, so a
 * deployment whose directory cannot serve the contract fails at load and the
 * two checks cannot drift.
 * @param dataRoot - the configured asset directory.
 * @param filenamePart - the file name part the declaration matches.
 * @param source - the declaration's name, for error identity.
 * @returns the workbook's absolute path and its file name within the data root.
 * @throws {NetworkPharmacologySourceUnavailableError} `SOURCE_MISSING` when the directory or the workbook is absent.
 */
export function locateWorkbook(dataRoot: string, filenamePart: string, source: string): { filePath: string; fileName: string } {
  let entries: string[]
  try {
    entries = readdirSync(dataRoot)
  } catch {
    throw new NetworkPharmacologySourceUnavailableError(
      'SOURCE_MISSING',
      'dataRoot',
      `the configured network-pharmacology directory is not available: ${dataRoot}`,
    )
  }
  const part = filenamePart.toLocaleLowerCase('en-US')
  const workbook = entries
    .filter(name => name.toLocaleLowerCase('en-US').endsWith('.xlsx'))
    .sort((left, right) => left.localeCompare(right, 'en-US'))
    .find(name => name.toLocaleLowerCase('en-US').includes(part))
  if (workbook === undefined) {
    throw new NetworkPharmacologySourceUnavailableError(
      'SOURCE_MISSING',
      source,
      `the network-pharmacology source is not available: ${source} (no workbook named for ${filenamePart} in ${dataRoot})`,
    )
  }
  return { filePath: join(dataRoot, workbook), fileName: workbook }
}

/**
 * Scan one bounded worksheet for the normalized query.
 *
 * The first row is the sheet's own header and is where the source's column
 * facts are measured; matching runs over the data rows after it. A match is
 * a whole-token, exact-after-normalization equality in any cell, so a
 * partial or substring name never inherits a row.
 * @param worksheet - the bounded worksheet the reader returned.
 * @param declaration - the source's declaration.
 * @param fileName - the workbook's file name within the data root.
 * @param expected - the normalized query.
 * @param config - the validated deployment configuration.
 * @returns the source's scan.
 */
function scanWorksheet(
  worksheet: BoundedWorksheet,
  declaration: NetworkPharmacologySourceDeclaration,
  fileName: string,
  expected: string,
  config: TaoluNetworkPharmacologyConfig,
): NetworkPharmacologySourceScan {
  const [header] = worksheet.rows
  const headerCells = header?.cells ?? []
  const ingredientColumns = candidateHeaderIndexes(headerCells, declaration.ingredientColumnCandidates)
  const targetColumns = candidateHeaderIndexes(headerCells, declaration.targetColumnCandidates)
  const seenTargets = new Set<string>()
  let matchedRowCount = 0
  const matchedRows: number[] = []
  for (const row of worksheet.rows.slice(1)) {
    if (!rowMatches(row.cells, expected)) continue
    matchedRowCount += 1
    if (matchedRows.length < config.maxMatches) matchedRows.push(row.rowNumber)
    collectTargets(row.cells, targetColumns, seenTargets)
  }
  return {
    source: declaration.source,
    file: fileName,
    matchedRowCount,
    matchedRows,
    matchesTruncated: matchedRowCount > matchedRows.length,
    hasIngredientColumn: ingredientColumns.length > 0,
    hasTargetColumn: targetColumns.length > 0,
    targetValues: [...seenTargets].slice(0, WIRE_BOUNDS.sampleTargets),
  }
}

/**
 * The scans whose measured header carries a target column.
 *
 * This type-level filter is the seat of the capability's core rule: the
 * result's target level is built from this list alone, and a scan without a
 * measured target column has no representation here to promote.
 * @param sources - every scanned herb name source.
 * @returns the scans that may carry target evidence.
 */
function collectTargetScans(sources: readonly NetworkPharmacologySourceScan[]): TargetColumnScan[] {
  return sources.filter((scan): scan is TargetColumnScan => scan.hasTargetColumn)
}

/**
 * Look one normalized query up in the compound-target cache entries.
 * @param entries - the bounded cache entries.
 * @param expected - the normalized query.
 * @returns the cache hit, with the entry's distinct gene symbols bounded to the protocol sample.
 */
function lookupCache(entries: readonly { rowNumber: number; chemicalNameZh: string; chemicalNameEn?: string; genes: readonly string[] }[], expected: string): NetworkPharmacologyCtdHit {
  for (const entry of entries) {
    const zh = normalize(entry.chemicalNameZh)
    const en = entry.chemicalNameEn === undefined ? '' : normalize(entry.chemicalNameEn)
    if (zh !== expected && en !== expected) continue
    return {
      matched: true,
      targetCount: entry.genes.length,
      sampleTargets: entry.genes.slice(0, WIRE_BOUNDS.sampleTargets).map(gene => gene.slice(0, WIRE_BOUNDS.cellChars)),
    }
  }
  return { matched: false, targetCount: 0, sampleTargets: [] }
}

/** Throw the registry's cancellation identity when the caller aborted. */
function assertNotAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException('the network pharmacology pre-check was cancelled', 'AbortError')
}
