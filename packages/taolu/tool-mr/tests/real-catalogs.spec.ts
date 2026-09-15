/**
 * Acceptance run over the real configured catalogs (UKB.xlsx, EBI.xlsx,
 * Finngen-R12.xlsx) in place. The directory comes from
 * `TAOLU_MR_CATALOG_DIR`, defaulting to this deployment's asset path; when the
 * directory does not exist the spec skips, so a machine without the assets is
 * not a failure while a machine with them proves the read path end to end.
 *
 * Assertions pin the shipped catalogs' exact row counts: a changed export is
 * a drift this spec must flag, not absorb.
 */

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readCatalog } from '../src/catalog.ts'
import { runCatalogSearch } from '../src/tool.ts'
import type { TaoluMrConfig } from '../src/types.ts'

const REAL_DIR = process.env.TAOLU_MR_CATALOG_DIR ?? 'D:/claude/taolu/assets/孟德尔随机化'
const AVAILABLE = existsSync(join(REAL_DIR, 'UKB.xlsx'))
  && existsSync(join(REAL_DIR, 'EBI.xlsx'))
  && existsSync(join(REAL_DIR, 'Finngen-R12.xlsx'))

const config: TaoluMrConfig = {
  catalogDir: REAL_DIR,
  maxFileBytes: 64 * 1024 * 1024,
  maxRows: 250_000,
  maxQueryChars: 512,
  maxMatches: 64,
}

describe.skipIf(!AVAILABLE)('real MR catalogs', () => {
  it('reads all three catalogs and reports their exact counts and provenance', async () => {
    const { stamps } = await readCatalog(config)
    expect(stamps.map(stamp => [stamp.file, stamp.totalDataRows, stamp.rowsTruncated])).toEqual([
      ['UKB.xlsx', 11930, false],
      ['EBI.xlsx', 96245, false],
      ['Finngen-R12.xlsx', 2469, false],
    ])
    const ebi = stamps.find(stamp => stamp.source === 'ebi')
    // The shipped export carries no agreedToCc0 column; the read says so
    // instead of implying licensing is unverified-but-probably-fine.
    expect(ebi?.license).toEqual({ columnPresent: false, agreed: null, notAgreed: null, undeclared: null })
    for (const stamp of stamps) {
      expect(stamp.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(stamp.modifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
      expect(stamp.byteSize).toBeGreaterThan(0)
    }
  })

  it('finds candidate outcome GWAS entries with source provenance', async () => {
    const outcome = await runCatalogSearch('parkinson', { config, readCatalog: policy => readCatalog(policy) }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled outcome')
    expect(outcome.result.status).toBe('matches')
    expect(outcome.result.matchedTotal).toBeGreaterThan(0)
    const match = outcome.result.matches[0]
    expect(match).toBeDefined()
    expect(match?.file).toMatch(/\.xlsx$/)
    expect(match?.rowNumber).toBeGreaterThan(1)
    expect(outcome.result.sources.every(source => /^[0-9a-f]{64}$/.test(source.sha256))).toBe(true)
  })

  it('asks for an English name for a Chinese disease name instead of returning zero rows', async () => {
    const outcome = await runCatalogSearch('帕金森病', { config, readCatalog: policy => readCatalog(policy) }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled outcome')
    expect(outcome.result.status).toBe('need_english_query')
    expect(outcome.result.conclusion).toContain('English')
    expect(outcome.result.sources.every(source => source.totalDataRows > 0)).toBe(true)
  })

  it('declares the EBI licensing status on matches and names the trimmed column', async () => {
    const outcome = await runCatalogSearch('parkinson', { config, readCatalog: policy => readCatalog(policy) }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled outcome')
    for (const match of outcome.result.matches.filter(entry => entry.source === 'ebi')) {
      expect(match.licenseStatus).toBe('unknown')
    }
    expect(outcome.result.limitations.some(line => line.includes('does not carry the agreedToCc0 column'))).toBe(true)
  })
})
