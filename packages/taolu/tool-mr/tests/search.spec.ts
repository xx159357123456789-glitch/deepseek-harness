/**
 * Behavior of the search run: keyword hits with their provenance, the CJK
 * language barrier, the licensing declaration, the standing boundary
 * statement, the no-match and summary statuses, and wire-schema drift.
 *
 * Fixtures are the same workbook shapes the catalog spec writes; the run is
 * exercised through `runCatalogSearch`, the same entry the tool body calls.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { catalogPolicy, readCatalog } from '../src/catalog.ts'
import { runCatalogSearch, type RunCatalogSearchDeps } from '../src/tool.ts'
import type { TaoluMrConfig } from '../src/types.ts'
import { resultSchema } from '../src/wire.ts'
import { buildWorkbook, type SheetSpec } from './fixtures/xlsx-writer.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

const UKB_SHEET: SheetSpec = {
  name: 'Sheet1',
  rows: [
    ['Phenotype Code', 'Phenotype Description', 'Sex'],
    ['N/A', 'README', 'N/A'],
    ['G6_PARKINSON', "Parkinson's disease", 'Both'],
    ['I9_GOUT', 'Gout', 'Both'],
  ],
}

const EBI_LICENSED_SHEET: SheetSpec = {
  name: 'ebi-250523',
  rows: [
    ['accessionId', 'title', 'reportedTrait', 'efoTraits', 'discoverySampleAncestry', 'agreedToCc0'],
    ['GCST009373', 'Genetic modifiers of Parkinson\'s risk', 'Parkinson\'s disease in GBA mutation carriers', 'Parkinson disease', '9172 European', 'yes'],
    ['GCST009374', 'Serum urate and gout', 'Gout', 'gout', '4607 European', 'no'],
    ['GCST009375', 'Body mass index', 'Body mass index', 'body mass index', 'NA', ''],
  ],
}

/** A reportedTrait without the disease term, whose efoTraits alone carries it. */
const EBI_EFO_ONLY_SHEET: SheetSpec = {
  name: 'ebi-250523',
  rows: [
    ['accessionId', 'title', 'reportedTrait', 'efoTraits', 'discoverySampleAncestry'],
    ['GCST009376', 'Metabolomics of ageing', 'Age at onset of movement disorder', 'Parkinson disease', '2200 European'],
  ],
}

const FINNGEN_SHEET: SheetSpec = {
  name: 'finngen_R12_manifest',
  rows: [
    ['phenocode', 'phenotype'],
    ['G6_PARKINSON', 'Parkinson disease'],
  ],
}

async function writeAllCatalogs(ebi: SheetSpec = EBI_LICENSED_SHEET): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-taolu-mr-search-'))
  roots.push(root)
  await Promise.all([
    writeFile(join(root, 'UKB.xlsx'), buildWorkbook([UKB_SHEET])),
    writeFile(join(root, 'EBI.xlsx'), buildWorkbook([ebi])),
    writeFile(join(root, 'Finngen-R12.xlsx'), buildWorkbook([FINNGEN_SHEET])),
  ])
  return root
}

function configFor(catalogDir: string, overrides: Partial<TaoluMrConfig> = {}): TaoluMrConfig {
  return { catalogDir, maxFileBytes: 4 * 1024 * 1024, maxRows: 120_000, maxQueryChars: 200, maxMatches: 16, ...overrides }
}

/** Build the run dependencies against one fixture directory, reading through the production reader. */
function depsBuilder(dir: string, overrides: Partial<TaoluMrConfig> = {}): RunCatalogSearchDeps {
  const config = configFor(dir, overrides)
  return { config, readCatalog: policy => readCatalog(policy ?? catalogPolicy(config)) }
}

describe('catalog search', () => {
  it('hits matching entries and carries file, sheet, and row provenance', async () => {
    const dir = await writeAllCatalogs()
    const outcome = await runCatalogSearch('parkinson', depsBuilder(dir), new AbortController().signal)
    expect(outcome.kind).toBe('settled')
    if (outcome.kind !== 'settled') return
    expect(outcome.result.status).toBe('matches')
    expect(outcome.result.matchedTotal).toBe(3)
    const bySource = new Map(outcome.result.matches.map(match => [match.source, match]))
    expect(bySource.get('ukb')?.accession).toBe('G6_PARKINSON')
    expect(bySource.get('ukb')?.matchedField).toBe('phenotype')
    expect(bySource.get('ebi')?.matchedField).toBe('phenotype')
    expect(bySource.get('ebi')?.rowNumber).toBe(2)
    expect(bySource.get('ebi')?.population).toBe('9172 European')
    expect(bySource.get('ebi')?.sampleSize).toBe(9172)
    expect(bySource.get('finngen')?.matchedField).toBe('phenotype')
    for (const match of outcome.result.matches) {
      expect(match.file).toMatch(/\.xlsx$/)
      expect(match.sheet.length).toBeGreaterThan(0)
      expect(match.rowNumber).toBeGreaterThan(1)
    }
  })

  it('matches a term that only the EFO trait field carries', async () => {
    const dir = await writeAllCatalogs(EBI_EFO_ONLY_SHEET)
    const outcome = await runCatalogSearch('parkinson disease', depsBuilder(dir), new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled outcome')
    const ebi = outcome.result.matches.find(match => match.source === 'ebi')
    expect(ebi?.matchedField).toBe('efoTrait')
    expect(ebi?.accession).toBe('GCST009376')
  })

  it('caps reported matches and states the truncation', async () => {
    const dir = await writeAllCatalogs()
    const outcome = await runCatalogSearch('parkinson', depsBuilder(dir, { maxMatches: 1 }), new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled outcome')
    expect(outcome.result.matchedTotal).toBe(3)
    expect(outcome.result.matches.length).toBe(1)
    expect(outcome.result.matchesTruncated).toBe(true)
    expect(outcome.result.limitations.some(line => line.includes('first 1'))).toBe(true)
  })

  it('asks for an English name for a CJK query instead of returning an empty scan', async () => {
    const dir = await writeAllCatalogs()
    const outcome = await runCatalogSearch('帕金森病', depsBuilder(dir), new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled outcome')
    expect(outcome.result.status).toBe('need_english_query')
    expect(outcome.result.matches).toEqual([])
    expect(outcome.result.query).toBe('帕金森病')
    expect(outcome.result.conclusion).toContain('English')
    expect(outcome.result.conclusion).toContain('not a finding')
    // The catalogs are loaded and their counts travel with the response, so
    // the language barrier can never be read as "the catalogs hold nothing".
    expect(outcome.result.sources.map(source => source.totalDataRows)).toEqual([3, 3, 1])
    expect(outcome.result.sources.every(source => source.totalDataRows > 0)).toBe(true)
  })

  it('reports each EBI entry\'s licensing status and declares the trimmed column', async () => {
    const dir = await writeAllCatalogs()
    const outcome = await runCatalogSearch('gout', depsBuilder(dir), new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled outcome')
    const match = outcome.result.matches.find(entry => entry.source === 'ebi')
    expect(match?.licenseStatus).toBe('cc0-not-agreed')
    const ebi = outcome.result.sources.find(source => source.source === 'ebi')
    expect(ebi?.license).toEqual({ columnPresent: true, agreed: 1, notAgreed: 1, undeclared: 1 })
    expect(outcome.result.limitations.some(line => line.includes('agreedToCc0') && line.includes('1 agreed to CC0'))).toBe(true)
  })

  it('names the missing licensing column when the export was trimmed', async () => {
    const dir = await writeAllCatalogs({
      name: 'ebi-250523',
      rows: EBI_LICENSED_SHEET.rows.map(row => row.slice(0, 5)),
    })
    const outcome = await runCatalogSearch('parkinson', depsBuilder(dir), new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled outcome')
    for (const match of outcome.result.matches.filter(entry => entry.source === 'ebi')) {
      expect(match.licenseStatus).toBe('unknown')
    }
    expect(outcome.result.limitations.some(line => line.includes('does not carry the agreedToCc0 column'))).toBe(true)
  })

  it('carries the standing boundary statement on every settled result', async () => {
    const dir = await writeAllCatalogs()
    for (const query of ['parkinson', 'zzznothere', '帕金森病', undefined]) {
      const outcome = await runCatalogSearch(query, depsBuilder(dir), new AbortController().signal)
      if (outcome.kind !== 'settled') continue
      expect(outcome.result.limitations[0]).toContain('not evidence that usable instrumental variables exist')
      expect(outcome.result.limitations[0]).toContain('sample overlap')
      expect(outcome.result.limitations[0]).toContain('causal claim')
    }
  })

  it('reports a no-match as a statement about these catalogs only', async () => {
    const dir = await writeAllCatalogs()
    const outcome = await runCatalogSearch('zzznothere', depsBuilder(dir), new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled outcome')
    expect(outcome.result.status).toBe('no_match')
    expect(outcome.result.matchedTotal).toBe(0)
    expect(outcome.result.conclusion).toContain('not a claim that no suitable GWAS exists')
  })

  it('summarizes the catalogs when no keyword is given', async () => {
    const dir = await writeAllCatalogs()
    const outcome = await runCatalogSearch(undefined, depsBuilder(dir), new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled outcome')
    expect(outcome.result.status).toBe('catalog_summary')
    expect(outcome.result.query).toBeNull()
    expect(outcome.result.conclusion).toContain('UKB.xlsx: 3 data rows')
    expect(outcome.result.conclusion).toContain('EBI.xlsx: 3 data rows')
    expect(outcome.result.conclusion).toContain('Finngen-R12.xlsx: 1 data rows')
  })

  it('rejects a query over the configured character bound', async () => {
    const dir = await writeAllCatalogs()
    const outcome = await runCatalogSearch('a'.repeat(201), depsBuilder(dir), new AbortController().signal)
    expect(outcome.kind).toBe('failure')
    if (outcome.kind !== 'failure') throw new Error('expected a failure outcome')
    expect(outcome.code).toBe('INVALID_INPUT')
    expect(outcome.message).toContain('at most 200')
  })

  it('fits every settled status into the wire schema', async () => {
    const dir = await writeAllCatalogs()
    for (const query of ['parkinson', 'zzznothere', '帕金森病', undefined]) {
      const outcome = await runCatalogSearch(query, depsBuilder(dir), new AbortController().signal)
      if (outcome.kind !== 'settled') continue
      const parsed = resultSchema.safeParse(outcome.result)
      expect(parsed.success).toBe(true)
    }
  })
})
