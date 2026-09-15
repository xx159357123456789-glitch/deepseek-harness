/**
 * The real-source acceptance (V10): one live request against
 * `https://ftp.ncbi.nlm.nih.gov` for a real series, through the exact reader
 * and tool body the unit specs drive. Self-skipping like the repository's
 * real-API suites: set `TAOLU_GEO_REAL=1` to run it; without the variable the
 * suite reports one skipped test and issues no request.
 */

import { describe, expect, it } from 'vitest'
import { MappingCache } from '../src/cache.ts'
import { runSampleMapping, renderResult } from '../src/tool.ts'
import { geoConfig } from './fixtures/stub.ts'

const RUN_REAL = process.env.TAOLU_GEO_REAL === '1'

describe.skipIf(!RUN_REAL)('a real NCBI request', () => {
  it('maps GSE31210 from the live series matrix and records the source', async () => {
    const outcome = await runSampleMapping({ gseId: 'GSE31210' }, {
      fetch: (url, init) => fetch(url, init),
      cache: new MappingCache(604_800_000),
      config: geoConfig({
        ncbiEmail: 'dsh-verification@example.org',
        requestTimeoutMs: 60_000,
        // The metadata section is a few hundred kilobytes; the reader cuts at
        // the table marker long before the 57 MB expression table.
        maxMatrixBytes: 33_554_432,
        userAgent: 'DSH-Tool-Geo-Acceptance',
      }),
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error(`expected a settled run, got ${outcome.code}: ${outcome.message}`)
    const result = outcome.result
    if (result.outcome !== 'mapped') {
      throw new Error(`expected a mapped run, got ${result.outcome}: ${result.detail} at ${result.sourceUrl}`)
    }
    // The live answer must agree with the archived kernel's recorded output
    // for the same series: the golden fixture's structure.
    expect(result.totalSamples).toBe(246)
    expect(result.groupingKey).toBe('tissue')
    expect(result.groups).toEqual({
      'primary lung tumor': { count: 226, role: 'disease' },
      'normal lung': { count: 20, role: 'control' },
    })
    expect(result.sourceUrl).toBe('https://ftp.ncbi.nlm.nih.gov/geo/series/GSE31nnn/GSE31210/matrix/GSE31210_series_matrix.txt.gz')
    expect(result.retrievedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/u)
    // Report the V10 evidence explicitly.
    console.log(`V10 real-source: sourceUrl=${result.sourceUrl} retrievedAt=${result.retrievedAt} totalSamples=${String(result.totalSamples)}`)
    expect(renderResult(result)).toContain('总样本数：246')
  }, 120_000)
})
