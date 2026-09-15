/**
 * The tool body: every outcome it can reach, the requests each outcome issues
 * and does not issue, and the invariants the archived kernel broke. V1 pins
 * the three failure states as mutually distinct and unlike any "zero
 * samples"; V3 pins validation that refuses without a request; V4 pins the
 * allowlist on every issued request; V6 pins the cache hit that repeats no
 * request.
 */

import { describe, expect, it } from 'vitest'
import { NO_GROUPING_LIMITATION, NO_CONTROL_LIMITATION, STANDING_LIMITATION, TAOLU_GEO_TOOL_NAME } from '../src/constants.ts'
import { MappingCache } from '../src/cache.ts'
import { buildMatrixListUrl, buildMatrixUrl } from '../src/matrix.ts'
import { geoMetaFromValue } from '../src/result.ts'
import { presentTaoluGeoCall, presentTaoluGeoResult, renderResult, runSampleMapping } from '../src/tool.ts'
import type { TaoluGeoRunOutcome } from '../src/tool.ts'
import type { TaoluGeoResult } from '../src/types.ts'
import { resultSchema } from '../src/wire.ts'
import { goldenMatrixLines, loadGolden } from './fixtures/golden.ts'
import { geoConfig, gzipResponse, smallMatrixText, stubFetch, textResponse } from './fixtures/stub.ts'

/** The matrix address the golden fixture's run reads. */
const GOLDEN_URL = buildMatrixUrl('GSE31210', '')

/** The matrix directory the GSE31210 discovery lists. */
const GOLDEN_DIR = buildMatrixListUrl('GSE31210')

/**
 * A fetch face serving the golden matrix through the real gzip path.
 * @returns the stubbed fetch.
 */
function goldenFetch(): ReturnType<typeof stubFetch> {
  return stubFetch(() => gzipResponse(goldenMatrixLines().join('\n')))
}

/** Run one request against a stub and require a settled result. */
async function settle(
  fetch: ReturnType<typeof stubFetch>['fetch'],
  request: { gseId: string; gplId?: string },
): Promise<TaoluGeoResult> {
  const outcome: TaoluGeoRunOutcome = await runSampleMapping(request, {
    fetch,
    cache: new MappingCache(60_000),
    config: geoConfig(),
  }, new AbortController().signal)
  if (outcome.kind !== 'settled') throw new Error(`expected a settled run, got ${outcome.code}: ${outcome.message}`)
  return outcome.result
}

describe('a mapped run over the golden fixture', () => {
  it('answers 246 samples in two groups through the real gzip path', async () => {
    const golden = loadGolden()
    const stub = goldenFetch()
    const result = await settle(stub.fetch, { gseId: 'GSE31210' })
    expect(result.outcome).toBe('mapped')
    if (result.outcome !== 'mapped') throw new Error('unreachable')
    expect(result.tool).toBe(TAOLU_GEO_TOOL_NAME)
    expect(result.metaVersion).toBe(1)
    expect(result.totalSamples).toBe(246)
    expect(result.groupingKey).toBe(golden.grouping_key)
    expect(Object.entries(result.groups)).toEqual(Object.entries(golden.groups))
    expect(result.samples.GSM773540).toEqual({
      group: 'primary lung tumor',
      role: 'disease',
      title: 'KH024',
      sourceName: 'frozen tissue of primary lung tumors',
    })
    expect(result.gplId).toBe('')
    expect(result.sourceUrl).toBe(GOLDEN_URL)
    expect(result.retrievedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/u)
    expect(result.conclusion).toContain('246')
    expect(result.conclusion).toContain('tissue')
    expect(result.limitations).toContain(STANDING_LIMITATION)
    expect(stub.requests).toHaveLength(1)
    expect(stub.requests[0]?.url).toBe(GOLDEN_URL)

    // The envelope the projection persists validates as-is.
    expect(resultSchema.safeParse(geoMetaFromValue(result)).success).toBe(true)
  })

  it('renders an unlabeled structure when no grouping key qualifies', async () => {
    const text = [
      '!Sample_geo_accession\t"GSM1"\t"GSM2"',
      '!Sample_title\t"one"\t"two"',
      '!series_matrix_table_begin',
    ].join('\n')
    const result = await settle(stubFetch(() => gzipResponse(text)).fetch, { gseId: 'GSE101' })
    if (result.outcome !== 'mapped') throw new Error('expected a mapped result')
    expect(result.groupingKey).toBe('')
    expect(result.limitations).toContain(NO_GROUPING_LIMITATION)
    expect(result.limitations).toContain(NO_CONTROL_LIMITATION)
    expect(result.conclusion).toContain('未能在 characteristics 中确定分组字段')
    const rendered = renderResult(result)
    expect(rendered).toContain('分组字段：（未确定）')
    expect(rendered).toContain('- （未标注）：2 例（角色未标注）')
  })

  it('states no control-group limitation when no group reads as control', async () => {
    const text = [
      '!Sample_geo_accession\t"GSM1"\t"GSM2"',
      '!Sample_characteristics_ch1\t"treatment: drugA"\t"treatment: drugB"',
      '!series_matrix_table_begin',
    ].join('\n')
    const result = await settle(stubFetch(() => gzipResponse(text)).fetch, { gseId: 'GSE100' })
    if (result.outcome !== 'mapped') throw new Error('expected a mapped result')
    expect(result.limitations.some(limitation => limitation.includes('未检测到任何对照组分组'))).toBe(true)
    expect(result.limitations).not.toContain('未能在 characteristics 字段中确定分组字段')
  })

  it('keeps a requested platform in the result when its file is used', async () => {
    const golden = loadGolden()
    const platformUrl = buildMatrixUrl('GSE31210', 'GPL570')
    const stub = stubFetch((request) => {
      if (request.url === GOLDEN_URL) return textResponse('no file', 404)
      return gzipResponse(goldenMatrixLines().join('\n'))
    })
    const result = await settle(stub.fetch, { gseId: 'GSE31210', gplId: 'GPL570' })
    if (result.outcome !== 'mapped') throw new Error('expected a mapped result')
    expect(result.gplId).toBe('GPL570')
    expect(result.sourceUrl).toBe(platformUrl)
    expect(result.totalSamples).toBe(golden.total_samples)
    expect(stub.requests.map(request => request.url)).toEqual([GOLDEN_URL, platformUrl])
  })
})

describe('the three failure states and the bounds (V1)', () => {
  it('reports a 404 at every address as notFound, distinct from every other failure', async () => {
    const stub = stubFetch(() => textResponse('no file', 404))
    const result = await settle(stub.fetch, { gseId: 'GSE999' })
    expect(result).toMatchObject({ outcome: 'notFound', gseId: 'GSE999', sourceUrl: buildMatrixUrl('GSE999', '') })
    if (result.outcome !== 'notFound') throw new Error('unreachable')
    expect(result.detail).toContain('HTTP 404')
    expect(result.conclusion).toContain('不代表该数据集不存在')
    expect(result.conclusion).toContain('只说明所配置来源在该地址没有此文件')
    // The platform-free matrix, the discovery directory: no platform request
    // exists without a stated gplId.
    expect(stub.requests).toHaveLength(2)
    expect(stub.requests[1]?.url).toBe(buildMatrixListUrl('GSE999'))
    assertNoSampleFields(result)
  })

  it('reports a transport failure as networkError, distinct from notFound', async () => {
    const stub = stubFetch(() => {
      throw new Error('connection reset')
    })
    const result = await settle(stub.fetch, { gseId: 'GSE999' })
    expect(result).toMatchObject({ outcome: 'networkError', sourceUrl: buildMatrixUrl('GSE999', '') })
    if (result.outcome !== 'networkError') throw new Error('unreachable')
    expect(result.detail).toContain('connection reset')
    expect(result.conclusion).toContain('可重试')
    assertNoSampleFields(result)
  })

  it('reports a non-matrix body as parseError, distinct from both', async () => {
    const stub = stubFetch(() => textResponse('<html>not gzip</html>'))
    const result = await settle(stub.fetch, { gseId: 'GSE999' })
    expect(result).toMatchObject({ outcome: 'parseError' })
    if (result.outcome !== 'parseError') throw new Error('unreachable')
    expect(result.detail).toContain('not a readable gzip matrix')
    assertNoSampleFields(result)
  })

  it('reports a matrix above the sample bound as limitExceeded', async () => {
    const golden = loadGolden()
    const stub = stubFetch(() => gzipResponse(goldenMatrixLines().join('\n')))
    const outcome = await runSampleMapping({ gseId: 'GSE31210' }, {
      fetch: stub.fetch,
      cache: new MappingCache(60_000),
      config: geoConfig({ maxSamples: 100 }),
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result).toMatchObject({ outcome: 'limitExceeded' })
    if (outcome.result.outcome !== 'limitExceeded') throw new Error('unreachable')
    expect(outcome.result.detail).toContain('maxSamples bound of 100')
    assertNoSampleFields(outcome.result)
    expect(golden.total_samples).toBe(246)
  })

  it('produces pairwise-distinct failure states, none shaped like a success', async () => {
    const notFound = await settle(stubFetch(() => textResponse('x', 404)).fetch, { gseId: 'GSE999' })
    const networkError = await settle(stubFetch(() => { throw new Error('down') }).fetch, { gseId: 'GSE999' })
    const parseError = await settle(stubFetch(() => textResponse('junk')).fetch, { gseId: 'GSE999' })
    const outcomes = [notFound.outcome, networkError.outcome, parseError.outcome]
    expect(new Set(outcomes).size).toBe(3)
    for (const result of [notFound, networkError, parseError]) {
      // No failure path carries a sample field or a zero-sample success.
      expect('totalSamples' in result).toBe(false)
      expect('samples' in result).toBe(false)
      expect('groups' in result).toBe(false)
      expect(resultSchema.safeParse(geoMetaFromValue(result)).success).toBe(true)
    }
    // The reverse control: the mapped fixture outcome differs from all three.
    const mapped = await settle(goldenFetch().fetch, { gseId: 'GSE31210' })
    expect(mapped.outcome).toBe('mapped')
    expect(new Set([...outcomes, mapped.outcome]).size).toBe(4)
  })
})

/** The archived-kernel fix: a failed discovery can never become a notFound. */
describe('the multi-platform discovery', () => {
  it('reports a failed directory read as networkError, never as notFound', async () => {
    const stub = stubFetch((request) => {
      if (request.url === GOLDEN_URL) return textResponse('no file', 404)
      // The directory listing request fails to connect.
      throw new Error('connection refused')
    })
    const result = await settle(stub.fetch, { gseId: 'GSE31210' })
    expect(result.outcome).toBe('networkError')
    if (result.outcome !== 'networkError') throw new Error('unreachable')
    expect(result.sourceUrl).toBe(GOLDEN_DIR)
    expect(result.detail).toContain('connection refused')
    assertNoSampleFields(result)
  })

  it('picks the first listed platform when the directory answers with files', async () => {
    const listing = [
      '<a href="GSE31210-GPL570_series_matrix.txt.gz">GSE31210-GPL570_series_matrix.txt.gz</a>',
      '<a href="GSE31210-GPL96_series_matrix.txt.gz">GSE31210-GPL96_series_matrix.txt.gz</a>',
    ].join('\n')
    const stub = stubFetch((request) => {
      if (request.url === GOLDEN_URL) return textResponse('no file', 404)
      if (request.url === GOLDEN_DIR) return textResponse(listing)
      return gzipResponse(smallMatrixText())
    })
    const result = await settle(stub.fetch, { gseId: 'GSE31210' })
    expect(result).toMatchObject({ outcome: 'mapped', gplId: 'GPL570', totalSamples: 2, groupingKey: 'tissue' })
    expect(stub.requests.map(request => request.url)).toEqual([GOLDEN_URL, GOLDEN_DIR, buildMatrixUrl('GSE31210', 'GPL570')])
  })

  it('prefers the requested platform when the directory lists it', async () => {
    const listing = '<a href="GSE31210-GPL96_series_matrix.txt.gz">GSE31210-GPL96_series_matrix.txt.gz</a>\n'
      + '<a href="GSE31210-GPL570_series_matrix.txt.gz">GSE31210-GPL570_series_matrix.txt.gz</a>'
    const gplUrl = buildMatrixUrl('GSE31210', 'GPL570')
    const stub = stubFetch((request, call) => {
      if (request.url === GOLDEN_URL) return textResponse('no file', 404)
      if (request.url === GOLDEN_DIR) return textResponse(listing)
      // Call 2 is the direct platform attempt, which 404s; call 4 is the
      // discovery's pick of the same address, which answers.
      return call === 2 ? textResponse('no file', 404) : gzipResponse(smallMatrixText())
    })
    const result = await settle(stub.fetch, { gseId: 'GSE31210', gplId: 'GPL570' })
    expect(result).toMatchObject({ outcome: 'mapped', gplId: 'GPL570' })
    expect(stub.requests.map(request => request.url)).toEqual([GOLDEN_URL, gplUrl, GOLDEN_DIR, gplUrl])
  })

  it('reports a directory without matching files as notFound at the canonical address', async () => {
    const stub = stubFetch((request) => {
      if (request.url === GOLDEN_URL) return textResponse('no file', 404)
      return textResponse('<html>empty directory</html>')
    })
    const result = await settle(stub.fetch, { gseId: 'GSE31210' })
    expect(result).toMatchObject({ outcome: 'notFound', sourceUrl: GOLDEN_URL })
    assertNoSampleFields(result)
  })
})

describe('input validation without a request (V3)', () => {
  it('refuses every malformed gseId before issuing anything', async () => {
    for (const gseId of ['', 'GSE', 'gse31210', 'GSE31210a', 'GSE 31210', '../etc/passwd', '31210', `${'GSE'}${'9'.repeat(300)}`]) {
      const stub = stubFetch(() => textResponse('x'))
      const outcome = await runSampleMapping({ gseId }, {
        fetch: stub.fetch,
        cache: new MappingCache(60_000),
        config: geoConfig(),
      }, new AbortController().signal)
      expect(outcome).toEqual({
        kind: 'failure',
        code: 'INVALID_INPUT',
        message: `gseId must match ^GSE\\d+$ and be at most 16 characters, got ${JSON.stringify(gseId.slice(0, 32))}`,
      })
      expect(stub.requests).toHaveLength(0)
    }
  })

  it('refuses a malformed gplId before issuing anything', async () => {
    for (const gplId of ['', 'GPLx', 'gpl570', '../etc', 'GPL']) {
      const stub = stubFetch(() => textResponse('x'))
      const outcome = await runSampleMapping({ gseId: 'GSE31210', gplId }, {
        fetch: stub.fetch,
        cache: new MappingCache(60_000),
        config: geoConfig(),
      }, new AbortController().signal)
      expect(outcome).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
      expect(stub.requests).toHaveLength(0)
    }
  })

  it('accepts a valid gplId and rethrows caller cancellation', async () => {
    const controller = new AbortController()
    controller.abort()
    const stub = goldenFetch()
    await expect(runSampleMapping({ gseId: 'GSE31210' }, {
      fetch: stub.fetch,
      cache: new MappingCache(60_000),
      config: geoConfig(),
    }, controller.signal)).rejects.toThrow(/cancelled/)
    expect(stub.requests).toHaveLength(0)
  })
})

describe('the cache (V6)', () => {
  it('answers an identical query from the cache without issuing a request', async () => {
    const stub = goldenFetch()
    const cache = new MappingCache(60_000)
    const deps = { fetch: stub.fetch, cache, config: geoConfig() }
    const first = await runSampleMapping({ gseId: 'GSE31210' }, deps, new AbortController().signal)
    const second = await runSampleMapping({ gseId: 'GSE31210' }, deps, new AbortController().signal)
    expect(first).toMatchObject({ kind: 'settled' })
    expect(second).toEqual(first)
    expect(stub.requests).toHaveLength(1)
  })

  it('caches per platform key: a stated GPL re-requests', async () => {
    const golden = loadGolden()
    const stub = stubFetch((request) => {
      if (request.url === GOLDEN_URL) return textResponse('no file', 404)
      return gzipResponse(goldenMatrixLines().join('\n'))
    })
    const cache = new MappingCache(60_000)
    const deps = { fetch: stub.fetch, cache, config: geoConfig() }
    await runSampleMapping({ gseId: 'GSE31210' }, deps, new AbortController().signal)
    await runSampleMapping({ gseId: 'GSE31210', gplId: 'GPL570' }, deps, new AbortController().signal)
    expect(stub.requests.length).toBeGreaterThanOrEqual(3)
  })

  it('never caches a failure: a retry reaches the source again', async () => {
    let calls = 0
    const stub = stubFetch(() => {
      calls += 1
      return calls === 1 ? textResponse('down', 503) : gzipResponse(smallMatrixText())
    })
    const cache = new MappingCache(60_000)
    const deps = { fetch: stub.fetch, cache, config: geoConfig() }
    const first = await runSampleMapping({ gseId: 'GSE100' }, deps, new AbortController().signal)
    const second = await runSampleMapping({ gseId: 'GSE100' }, deps, new AbortController().signal)
    expect(first).toMatchObject({ kind: 'settled', result: { outcome: 'networkError' } })
    expect(second).toMatchObject({ kind: 'settled', result: { outcome: 'mapped', totalSamples: 2 } })
    expect(stub.requests).toHaveLength(2)
  })
})

describe('the allowlist on every issued request (V4)', () => {
  it('issues only allowlisted URLs across the mapped, discovery, and failure paths', async () => {
    const allowed = ['https://ftp.ncbi.nlm.nih.gov/', 'https://www.ncbi.nlm.nih.gov/']
    const stub = stubFetch((request) => {
      expect(allowed.some(prefix => request.url.startsWith(prefix))).toBe(true)
      if (request.url === GOLDEN_URL) return textResponse('no file', 404)
      return textResponse('<a href="GSE31210-GPL570_series_matrix.txt.gz">x</a>')
    })
    await settle(stub.fetch, { gseId: 'GSE31210' })
    expect(stub.requests.length).toBeGreaterThanOrEqual(2)
    for (const request of stub.requests) {
      expect(allowed.some(prefix => request.url.startsWith(prefix))).toBe(true)
    }
  })
})

describe('presentation and rendering', () => {
  it('renders the conclusion, the source, the structure, and the limits', async () => {
    const result = await settle(goldenFetch().fetch, { gseId: 'GSE31210' })
    const text = renderResult(result)
    expect(text).toContain('来源：https://ftp.ncbi.nlm.nih.gov/geo/series/GSE31nnn/GSE31210/matrix/GSE31210_series_matrix.txt.gz')
    expect(text).toContain('总样本数：246')
    expect(text).toContain('分组字段：tissue')
    expect(text).toContain('- primary lung tumor：226 例（disease）')
    expect(text).toContain('- normal lung：20 例（control）')
    expect(text).toContain('限制：')
  })

  it('renders a failure state with its distinct status and detail', async () => {
    const result = await settle(stubFetch(() => textResponse('x', 404)).fetch, { gseId: 'GSE999' })
    const text = renderResult(result)
    expect(text).toContain('状态：notFound')
    expect(text).toContain('详情：')
    expect(text).not.toContain('总样本数')
  })

  it('titles a pending call by its accession and reads the settled conclusion for its card', async () => {
    expect(presentTaoluGeoCall({ gseId: 'GSE31210' }))
      .toEqual({ card: 'generic', title: 'GSE31210', kind: 'search', rawInput: 'GSE31210' })
    const result = await settle(goldenFetch().fetch, { gseId: 'GSE31210' })
    expect(presentTaoluGeoResult({ gseId: 'GSE31210' }, { content: [], isError: false, meta: geoMetaFromValue(result) as never }))
      .toEqual({ card: 'generic', title: result.conclusion, kind: 'search' })
    expect(presentTaoluGeoResult({ gseId: 'GSE31210' }, { content: [], isError: true })).toBeUndefined()
    expect(presentTaoluGeoResult({ gseId: 'GSE31210' }, { content: [], isError: false, meta: { tool: TAOLU_GEO_TOOL_NAME } })).toBeUndefined()
  })
})

/**
 * Assert that a failure result carries none of the mapped arm's fields: the
 * structural half of "no failure is shaped like zero samples".
 * @param result - the settled result to check.
 */
function assertNoSampleFields(result: TaoluGeoResult): void {
  expect('totalSamples' in result).toBe(false)
  expect('samples' in result).toBe(false)
  expect('groups' in result).toBe(false)
  expect('groupingKey' in result).toBe(false)
}
