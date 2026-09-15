/**
 * A fixture data root for this package's specs: four herb name workbooks and
 * the compound-target cache, written into a temp directory the spec owns.
 *
 * The workbooks mirror the real assets' measured shapes — name-list workbooks
 * without ingredient or target columns, and a BATMAN workbook whose
 * ingredient list can be paired with a target column — so the specs exercise
 * the two evidence levels against the same column facts the deployment sees.
 *
 * Test-only.
 */

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TaoluNetworkPharmacologyConfig } from '../../src/types.ts'
import { buildWorkbookBytes, type FixtureCell, type FixtureCompression } from './xlsx-writer.ts'

/** The workbook files one data root carries, keyed by declared source. */
export type FixtureSource = 'TCMSP' | 'HERB' | 'SymMap' | 'BATMAN-TCM'

/** Options one fixture data root is written with. */
export interface DataRootOptions {
  /** Give the BATMAN workbook a measured target column beside its ingredient list. */
  batmanTargets?: boolean
  /** Sources whose workbook (or the cache) is omitted, for the missing-source states. */
  omit?: readonly (FixtureSource | 'cache')[]
  /** Replacement bytes for one workbook, for unusable-content states. */
  corrupt?: { source: FixtureSource; bytes: Buffer }
  /** Replacement text for the cache, for unusable-content states. */
  cacheText?: string
  /** Repeat the matched herb row this many extra times in the given source, for truncation states. */
  repeatMatch?: { source: FixtureSource; times: number }
  /** Entry compression of the workbooks. */
  compression?: FixtureCompression
  /** Cell encoding of the workbooks. */
  mode?: 'shared' | 'inline'
}

/** One written fixture data root, with the cleanup its specs must call. */
export interface FixtureDataRoot {
  /** The temp directory the files were written to. */
  root: string
  /** Removes the directory and every file in it. */
  cleanup: () => Promise<void>
}

/** The workbook file names the fixture writes, mirroring the real assets' naming. */
const FILE_NAMES: Record<FixtureSource, string> = {
  TCMSP: '网药药物名称-TCMSP-20240618.xlsx',
  HERB: '网药药物名称-HERB-20260217.xlsx',
  SymMap: '网药药物名称-SymMap-20260217.xlsx',
  'BATMAN-TCM': '网药药物名称-BATMAN2.0-20260217.xlsx',
}

/** The herb the fixtures match on. */
export const FIXTURE_HERB = '白芷'

/**
 * Write one fixture data root.
 * @param options - the shapes the spec needs.
 * @returns the directory and its cleanup.
 */
export async function writeDataRoot(options: DataRootOptions = {}): Promise<FixtureDataRoot> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-netpharm-data-'))
  const omit = options.omit ?? []
  await mkdir(join(root, 'cache'), { recursive: true })
  const writes: Promise<unknown>[] = []
  if (!omit.includes('TCMSP')) {
    writes.push(writeWorkbook(root, 'TCMSP', tcmspSheet(), options))
  }
  if (!omit.includes('HERB')) {
    writes.push(writeWorkbook(root, 'HERB', herbSheet(), options))
  }
  if (!omit.includes('SymMap')) {
    writes.push(writeWorkbook(root, 'SymMap', symmapSheet(), options))
  }
  if (!omit.includes('BATMAN-TCM')) {
    writes.push(writeWorkbook(root, 'BATMAN-TCM', batmanSheet(options), options))
  }
  if (!omit.includes('cache')) {
    writes.push(writeFile(join(root, 'cache', 'compound_cache.json'), options.cacheText ?? defaultCacheText(), 'utf8'))
  }
  await Promise.all(writes)
  if (options.corrupt !== undefined) {
    await writeFile(join(root, FILE_NAMES[options.corrupt.source]), options.corrupt.bytes)
  }
  return {
    root,
    cleanup: async () => { await rm(root, { recursive: true, force: true }) },
  }
}

/** A validated configuration pointing at one fixture data root. */
export function testConfig(root: string, overrides: Partial<TaoluNetworkPharmacologyConfig> = {}): TaoluNetworkPharmacologyConfig {
  return {
    dataRoot: root,
    maxFileBytes: 8 * 1024 * 1024,
    maxRows: 20_000,
    maxQueryChars: 200,
    maxMatches: 50,
    requestTimeoutMs: 5_000,
    ...overrides,
  }
}

/** Write one source's workbook, applying the repeat-match option. */
async function writeWorkbook(root: string, source: FixtureSource, rows: readonly FixtureCell[][], options: DataRootOptions): Promise<void> {
  await writeFile(join(root, FILE_NAMES[source]), buildWorkbookBytes({ name: 'Sheet1', rows }, options))
}

/** The TCMSP name list: a Chinese and a pinyin column, no ingredient or target column. */
function tcmspSheet(): FixtureCell[][] {
  return [['herb_cn_name', 'herb_pinyin'], [FIXTURE_HERB, 'Baizhi'], ['黄芪', 'Huangqi']]
}

/** The HERB name list with its alias and English columns. */
function herbSheet(): FixtureCell[][] {
  return [
    ['Herb_id', 'Herb_cn_name', 'Herb_en_name'],
    ['HERB00001', FIXTURE_HERB, 'Angelica dahurica'],
    ['HERB00002', '黄芪', 'Milkvetch'],
  ]
}

/** The SymMap name list. */
function symmapSheet(): FixtureCell[][] {
  return [['Herb_id', 'Chinese_name', 'Pinyin_name'], ['1', FIXTURE_HERB, 'Baizhi']]
}

/**
 * The BATMAN workbook: pinyin, Chinese, English, and Latin names plus the
 * ingredient list, and — when the options ask for it — a target column the
 * header measurement can find.
 */
function batmanSheet(options: DataRootOptions): FixtureCell[][] {
  const header = ['Pinyin.Name', 'Chinese.Name', 'English.Name', 'Latin.Name', 'Ingredients']
  if (options.batmanTargets === true) header.push('Targets')
  const rows: FixtureCell[][] = [header]
  const matched = options.batmanTargets === true
    ? ['Baizhi', FIXTURE_HERB, 'Angelica dahurica', 'A. dahurica', 'imp-1|imp-2', 'AKT1;TP53|STAT3']
    : ['Baizhi', FIXTURE_HERB, 'Angelica dahurica', 'A. dahurica', 'imp-1|imp-2']
  rows.push(matched)
  rows.push(['Huangqi', '黄芪', 'Milkvetch', 'A. membranaceus', 'imp-3'])
  const repeat = options.repeatMatch
  if (repeat !== undefined && repeat.source === 'BATMAN-TCM') {
    for (let index = 0; index < repeat.times; index += 1) {
      const row: FixtureCell[] = [`Baizhi ${String(index)}`, FIXTURE_HERB, `Angelica ${String(index)}`, 'A. dahurica', `imp-r${String(index)}`]
      if (options.batmanTargets === true) row.push(`GENE${String(index)}`)
      rows.push(row)
    }
  }
  return rows
}

/** Append repeated rows in the sources whose workbooks the option names, so a scan has more matches than a bound retains. */
function withRepeats(rows: FixtureCell[][], header: readonly string[]): FixtureCell[][] {
  return rows
}

/** The default cache text: one Chinese-named entry with three genes, one English-named entry with one. */
function defaultCacheText(): string {
  return JSON.stringify([
    {
      chemical_name: '花生四烯酸',
      targets: [{
        chemicalName: 'arachidonic acid',
        targets: [{ geneSymbol: 'AKT1', source: 'CTD' }, { geneSymbol: 'ALB', source: 'CTD' }, { geneSymbol: 'APOB', source: 'CTD' }],
      }],
    },
    {
      chemical_name: 'Artemisinin',
      targets: [{ chemicalName: 'artemisinin', targets: [{ geneSymbol: 'NR1I2', source: 'CTD' }] }],
    },
  ])
}
