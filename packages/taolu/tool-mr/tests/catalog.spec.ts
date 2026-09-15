/**
 * Behavior of catalog reading: the count report, the file provenance (SHA-256,
 * modification time, sheet, row bounds), header-drift rejection, the licensing
 * column's presence and absence, and the UKB placeholder rows.
 *
 * Fixtures are written to a temp directory per test through the test-only XLSX
 * writer, so the reader is exercised end to end.
 */

import { createHash } from 'node:crypto'
import { mkdtemp, rm, readFile, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { inspectCatalogs, readCatalog } from '../src/catalog.ts'
import { TaoluMrError } from '../src/errors.ts'
import type { TaoluMrConfig } from '../src/types.ts'
import { buildWorkbook, type SheetSpec } from './fixtures/xlsx-writer.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** The shipped UKB shape: a placeholder documentation row plus coded phenotypes. */
const UKB_SHEET: SheetSpec = {
  name: 'Sheet1',
  rows: [
    ['Phenotype Code', 'Phenotype Description', 'Sex'],
    ['N/A', 'README', 'N/A'],
    ['G6_PARKINSON', "Parkinson's disease", 'Both'],
    ['K11_CHOLECYST', 'Cholecystitis', 'Both'],
  ],
}

/** The GWAS Catalog export shape with its licensing column. */
const EBI_LICENSED_SHEET: SheetSpec = {
  name: 'ebi-250523',
  rows: [
    ['accessionId', 'title', 'reportedTrait', 'efoTraits', 'discoverySampleAncestry', 'agreedToCc0'],
    ['GCST009373', 'Genetic modifiers of Parkinson\'s disease', 'Parkinson\'s disease in GBA mutation carriers', 'Parkinson disease', '9172 European', 'yes'],
    ['GCST009374', 'Serum urate and gout', 'Gout', 'gout', '4607 European', 'no'],
    ['GCST009375', 'Body mass index', 'Body mass index', 'body mass index', 'NA', ''],
  ],
}

/** The shipped EBI.xlsx shape: the same table with the licensing column trimmed away. */
const EBI_TRIMMED_SHEET: SheetSpec = {
  name: 'ebi-250523',
  rows: [
    ['accessionId', 'title', 'reportedTrait', 'efoTraits', 'discoverySampleAncestry'],
    ['GCST009373', 'Genetic modifiers of Parkinson\'s disease', 'Parkinson\'s disease in GBA mutation carriers', 'Parkinson disease', '9172 European'],
    ['GCST009375', 'Body mass index', 'Body mass index', 'body mass index', 'NA'],
  ],
}

/** The Finngen R12 manifest shape. */
const FINNGEN_SHEET: SheetSpec = {
  name: 'finngen_R12_manifest',
  rows: [
    ['phenocode', 'phenotype'],
    ['G6_PARKINSON', 'Parkinson disease'],
    ['I9_GOUT', 'Gout'],
  ],
}

/**
 * Write one fixture workbook to a fresh temp directory.
 * @param file - the catalog file name.
 * @param sheet - the worksheet to write.
 * @returns the directory holding exactly that one catalog file.
 */
async function writeCatalogDir(file: string, sheet: SheetSpec): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-taolu-mr-'))
  roots.push(root)
  await writeFile(join(root, file), buildWorkbook([sheet]))
  return root
}

/** Write all three fixture catalogs into one fresh directory. */
async function writeAllCatalogs(ebi: SheetSpec = EBI_TRIMMED_SHEET): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-taolu-mr-'))
  roots.push(root)
  await Promise.all([
    writeFile(join(root, 'UKB.xlsx'), buildWorkbook([UKB_SHEET])),
    writeFile(join(root, 'EBI.xlsx'), buildWorkbook([ebi])),
    writeFile(join(root, 'Finngen-R12.xlsx'), buildWorkbook([FINNGEN_SHEET])),
  ])
  return root
}

/** A validated configuration pointing at one fixture directory. */
function configFor(catalogDir: string, overrides: Partial<TaoluMrConfig> = {}): TaoluMrConfig {
  return { catalogDir, maxFileBytes: 4 * 1024 * 1024, maxRows: 120_000, maxQueryChars: 200, maxMatches: 16, ...overrides }
}

describe('catalog reading', () => {
  it('reads all three catalogs and reports their counts and file provenance', async () => {
    const dir = await writeAllCatalogs()
    const { stamps, rows } = await readCatalog(configFor(dir))

    expect(stamps.map(stamp => stamp.source)).toEqual(['ukb', 'ebi', 'finngen'])
    expect(stamps.map(stamp => stamp.file)).toEqual(['UKB.xlsx', 'EBI.xlsx', 'Finngen-R12.xlsx'])
    expect(stamps.map(stamp => stamp.totalDataRows)).toEqual([3, 2, 2])
    expect(stamps.map(stamp => stamp.sheet)).toEqual(['Sheet1', 'ebi-250523', 'finngen_R12_manifest'])
    expect(stamps.every(stamp => !stamp.rowsTruncated)).toBe(true)
    // The UKB placeholder row is counted on its stamp, not normalized into a row.
    expect(rows.length).toBe(2 + 2 + 2)

    for (const stamp of stamps) {
      const bytes = await readFile(join(dir, stamp.file))
      expect(stamp.sha256).toBe(createHash('sha256').update(bytes).digest('hex'))
      expect(stamp.sha256).toMatch(/^[0-9a-f]{64}$/)
      const stats = await stat(join(dir, stamp.file))
      expect(stamp.byteSize).toBe(stats.size)
      expect(stamp.modifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    }
    // The configured directory path stays out of the reported values.
    expect(JSON.stringify({ stamps, rows })).not.toContain(dir)
  })

  it('counts UKB placeholder rows instead of matching them', async () => {
    const dir = await writeAllCatalogs()
    const { stamps, rows } = await readCatalog(configFor(dir))
    const ukb = stamps.find(stamp => stamp.source === 'ukb')
    expect(ukb?.rowsWithoutAccession).toBe(1)
    expect(rows.filter(row => row.source === 'ukb').map(row => row.accession)).toEqual(['G6_PARKINSON', 'K11_CHOLECYST'])
  })

  it('parses sample size only from an EBI ancestry text with a leading count', async () => {
    const dir = await writeAllCatalogs(EBI_LICENSED_SHEET)
    const { rows } = await readCatalog(configFor(dir))
    const parkinson = rows.find(row => row.accession === 'GCST009373')
    expect(parkinson?.population).toBe('9172 European')
    expect(parkinson?.sampleSize).toBe(9172)
    const bmi = rows.find(row => row.accession === 'GCST009375')
    expect(bmi?.population).toBe('NA')
    expect(bmi?.sampleSize).toBeNull()
    const ukb = rows.find(row => row.source === 'ukb')
    expect(ukb?.population).toBeNull()
    expect(ukb?.sampleSize).toBeNull()
    const finngen = rows.find(row => row.source === 'finngen')
    expect(finngen?.population).toBeNull()
    expect(finngen?.sampleSize).toBeNull()
  })

  it('declares licensing per row when the agreedToCc0 column is present', async () => {
    const dir = await writeAllCatalogs(EBI_LICENSED_SHEET)
    const { stamps, rows } = await readCatalog(configFor(dir))
    const ebi = stamps.find(stamp => stamp.source === 'ebi')
    expect(ebi?.license).toEqual({ columnPresent: true, agreed: 1, notAgreed: 1, undeclared: 1 })
    const byAccession = new Map(rows.filter(row => row.source === 'ebi').map(row => [row.accession, row.licenseStatus]))
    expect(byAccession.get('GCST009373')).toBe('cc0-agreed')
    expect(byAccession.get('GCST009374')).toBe('cc0-not-agreed')
    expect(byAccession.get('GCST009375')).toBe('undeclared')
  })

  it('reports licensing as unknown, never silently absent, when the column was trimmed away', async () => {
    const dir = await writeAllCatalogs(EBI_TRIMMED_SHEET)
    const { stamps, rows } = await readCatalog(configFor(dir))
    const ebi = stamps.find(stamp => stamp.source === 'ebi')
    expect(ebi?.license).toEqual({ columnPresent: false, agreed: null, notAgreed: null, undeclared: null })
    for (const row of rows.filter(row => row.source === 'ebi')) {
      expect(row.licenseStatus).toBe('unknown')
    }
  })

  it('marks a catalog truncated when it declares more rows than the bound reads', async () => {
    const dir = await writeAllCatalogs()
    const { stamps } = await readCatalog(configFor(dir, { maxRows: 2 }))
    const ukb = stamps.find(stamp => stamp.source === 'ukb')
    expect(ukb?.totalDataRows).toBe(3)
    expect(ukb?.rowsRead).toBe(2)
    expect(ukb?.rowsTruncated).toBe(true)
    const others = stamps.filter(stamp => stamp.source !== 'ukb')
    expect(others.every(stamp => !stamp.rowsTruncated)).toBe(true)
  })

  it('fails activation with SOURCE_MISSING for a missing catalog file', async () => {
    const dir = await writeCatalogDir('UKB.xlsx', UKB_SHEET)
    expect(() => { inspectCatalogs(configFor(dir)) }).toThrow(TaoluMrError)
    expect(() => { inspectCatalogs(configFor(dir)) }).toThrow(/EBI\.xlsx/)
    try {
      inspectCatalogs(configFor(dir))
      expect.unreachable()
    } catch (error: unknown) {
      expect((error as TaoluMrError).code).toBe('SOURCE_MISSING')
    }
  })

  it('fails activation with SOURCE_OVER_BOUND for a catalog over the byte bound', async () => {
    const dir = await writeAllCatalogs()
    try {
      inspectCatalogs(configFor(dir, { maxFileBytes: 8 }))
      expect.unreachable()
    } catch (error: unknown) {
      expect((error as TaoluMrError).code).toBe('SOURCE_OVER_BOUND')
    }
  })

  it('fails with INVALID_CATALOG when a required column was drifted away', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-taolu-mr-'))
    roots.push(root)
    await Promise.all([
      writeFile(join(root, 'UKB.xlsx'), buildWorkbook([UKB_SHEET])),
      writeFile(join(root, 'EBI.xlsx'), buildWorkbook([{
        name: 'ebi-250523',
        rows: [['accessionId', 'reportedTrait'], ['GCST009373', 'Parkinson\'s disease']],
      }])),
      writeFile(join(root, 'Finngen-R12.xlsx'), buildWorkbook([FINNGEN_SHEET])),
    ])
    try {
      await readCatalog(configFor(root))
      expect.unreachable()
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(TaoluMrError)
      expect((error as TaoluMrError).code).toBe('INVALID_CATALOG')
      expect((error as Error).message).toContain('discoverySampleAncestry')
    }
  })
})
