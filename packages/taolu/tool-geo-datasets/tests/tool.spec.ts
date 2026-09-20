import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { ToolResult } from '@deepseek-ai/dsh-tools'
import {
  GEO_MATCH_CONCLUSION,
  GEO_NO_MATCH_CONCLUSION,
  TAOLU_GEO_DATASET_TOOL_NAME,
} from '../src/constants.ts'
import { TaoluGeoDatasetError, type TaoluGeoDatasetErrorCode } from '../src/errors.ts'
import { readRunInput, taoluGeoDatasetProjectionDefinition, taoluGeoDatasetStatusOf } from '../src/projection.ts'
import { renderResult } from '../src/result.ts'
import {
  geoDatasetResultMeta,
  presentTaoluGeoDatasetCall,
  presentTaoluGeoDatasetResult,
  runGeoDatasetSearch,
  type GeoDatasetArguments,
  type GeoLibraryLoader,
  valueOrThrow,
} from '../src/tool.ts'
import type { TaoluGeoDatasetConfig, TaoluGeoDatasetProjectionState } from '../src/types.ts'
import type { TaoluGeoDatasetResult } from '../src/wire.ts'
import { geoRecord, indexOf } from './fixtures/library.ts'

/** The configuration the deployment rows carry, narrowed for small fixtures. */
const CONFIG: TaoluGeoDatasetConfig = {
  libraryPath: '/fixtures/geo-datasets.jsonl',
  maxLibraryBytes: 1_048_576,
  maxRecords: 100,
  maxTerms: 4,
  maxTermChars: 16,
  maxMatches: 2,
  cacheTtlMs: 60_000,
}

/** Three datasets, one per filter dimension the tool offers. */
const RECORDS = [
  geoRecord({
    gse: 'GSE100',
    disease: '非小细胞肺癌',
    diseaseKeywords: ['非小细胞肺癌'],
    species: ['人'],
    tissue: '肺组织',
    tumorType: '肿瘤',
    seqType: ['转录组'],
    seqTech: '芯片',
    hasClinical: true,
    hasPrognosis: false,
    groups: '肺癌：3例患者，2例对照',
    geoLink: 'geo-100',
    geo2rLink: 'geo2r-100',
    pubmedLink: 'pubmed-100',
  }),
  geoRecord({
    gse: 'GSE200',
    disease: '乳腺癌',
    diseaseKeywords: ['乳腺癌'],
    species: ['人', '小鼠'],
    tissue: '乳腺组织',
    tumorType: '肿瘤',
    seqType: ['单细胞转录组'],
    seqTech: '测序',
    hasClinical: false,
    hasPrognosis: true,
    groups: '乳腺癌：1例患者',
    groupsTruncated: true,
  }),
  geoRecord({
    gse: 'GSE300',
    disease: '某某综合征',
    diseaseKeywords: ['某某综合征'],
    species: [],
    tissue: '血液',
    tumorType: '非肿瘤',
    seqType: ['空间转录组'],
    seqTech: '芯片',
    groups: '某某综合征：2例患者',
  }),
]

/** A loader over records a spec holds in memory. */
function loaderOf(records: readonly ReturnType<typeof geoRecord>[], overrides = {}): GeoLibraryLoader {
  return async () => indexOf(records, overrides)
}

/** A loader that fails the way the index reader does. */
function failingLoader(code: TaoluGeoDatasetErrorCode): GeoLibraryLoader {
  return async () => {
    throw new TaoluGeoDatasetError(code, `stub ${code}`)
  }
}

/** The signal of a call no one cancelled. */
function liveSignal(): AbortSignal {
  return new AbortController().signal
}

/** Run one search and return its settled value. */
async function search(
  args: GeoDatasetArguments,
  loader: GeoLibraryLoader = loaderOf(RECORDS),
  config: TaoluGeoDatasetConfig = CONFIG,
): Promise<TaoluGeoDatasetResult> {
  return valueOrThrow(await runGeoDatasetSearch(args, { loadLibrary: loader, config }, liveSignal()))
}

/** Run one search and return the failure code it settled with. */
async function failureOf(
  args: GeoDatasetArguments,
  loader: GeoLibraryLoader = loaderOf(RECORDS),
  signal: AbortSignal = liveSignal(),
): Promise<string> {
  const outcome = await runGeoDatasetSearch(args, { loadLibrary: loader, config: CONFIG }, signal)
  return outcome.kind === 'failure' ? outcome.code : `settled ${outcome.result.status}`
}

describe('runGeoDatasetSearch', () => {
  it('returns the matching datasets with the index provenance', async () => {
    const result = await search({ diseaseTerms: ['非小细胞肺癌'] })

    expect(result.status).toBe('matches')
    expect(result.conclusion).toBe(GEO_MATCH_CONCLUSION)
    expect(result.datasets.map(dataset => dataset.gse)).toEqual(['GSE100'])
    expect(result.datasets[0]).toMatchObject({
      disease: '非小细胞肺癌',
      species: ['人'],
      matchLevel: 3,
      matchedTerms: ['非小细胞肺癌'],
      groups: '肺癌：3例患者，2例对照',
    })
    expect(result.totalMatched).toBe(1)
    expect(result.provenance).toEqual({
      path: '/fixtures/geo-datasets.jsonl',
      bytes: 4096,
      mtimeMs: 1,
      sha256: 'a'.repeat(64),
      recordsRead: 3,
    })
    expect(result.terms).toEqual([{ term: '非小细胞肺癌', matched: 1 }])
  })

  it('returns the no_match arm with its own conclusion', async () => {
    const result = await search({ diseaseTerms: ['完全不存在的疾病'] })

    expect(result.status).toBe('no_match')
    expect(result.conclusion).toBe(GEO_NO_MATCH_CONCLUSION)
    expect(result.datasets).toEqual([])
    expect(result.totalMatched).toBe(0)
    expect(result.matchTruncated).toBe(false)
    expect(result.terms).toEqual([{ term: '完全不存在的疾病', matched: 0 }])
  })

  it('excludes a dataset for each stated filter that it does not hold', async () => {
    const excludes: readonly GeoDatasetArguments[] = [
      { diseaseTerms: ['非小细胞肺癌'], species: '小鼠' },
      { diseaseTerms: ['非小细胞肺癌'], tissueKeyword: '胃' },
      { diseaseTerms: ['非小细胞肺癌'], seqType: '单细胞转录组' },
      { diseaseTerms: ['非小细胞肺癌'], seqTech: '测序' },
      { diseaseTerms: ['非小细胞肺癌'], tumorType: '非肿瘤' },
      { diseaseTerms: ['非小细胞肺癌'], hasClinical: false },
      { diseaseTerms: ['非小细胞肺癌'], hasPrognosis: true },
    ]
    for (const args of excludes) {
      expect((await search(args)).datasets.map(dataset => dataset.gse)).toEqual([])
    }

    const holds: readonly GeoDatasetArguments[] = [
      { diseaseTerms: ['非小细胞肺癌'], species: '人' },
      { diseaseTerms: ['非小细胞肺癌'], tissueKeyword: '肺' },
      { diseaseTerms: ['非小细胞肺癌'], seqType: '转录组' },
      { diseaseTerms: ['非小细胞肺癌'], seqTech: '芯片' },
      { diseaseTerms: ['非小细胞肺癌'], tumorType: '肿瘤' },
      { diseaseTerms: ['非小细胞肺癌'], hasClinical: true },
      { diseaseTerms: ['非小细胞肺癌'], hasPrognosis: false },
    ]
    for (const args of holds) {
      expect((await search(args)).datasets.map(dataset => dataset.gse)).toEqual(['GSE100'])
    }
  })

  it('never substring-matches a 测序类型 segment', async () => {
    expect((await search({ diseaseTerms: ['某某综合征'], seqType: '转录组' })).datasets).toEqual([])
    expect((await search({ diseaseTerms: ['某某综合征'], seqType: '空间转录组' })).datasets.map(d => d.gse))
      .toEqual(['GSE300'])
  })

  it('never matches a species filter against an empty species list', async () => {
    expect((await search({ diseaseTerms: ['某某综合征'], species: '人' })).datasets).toEqual([])
    expect((await search({ diseaseTerms: ['某某综合征'], species: '大鼠' })).datasets).toEqual([])
    // The dataset without a species is still reachable when the filter is absent.
    expect((await search({ diseaseTerms: ['某某综合征'] })).datasets.map(d => d.gse)).toEqual(['GSE300'])
  })

  it('discloses the match bound, the record bound, and the cut 分组 texts separately', async () => {
    const truncated = await search({ diseaseTerms: ['非小细胞肺癌', '某某综合征'] }, loaderOf(RECORDS), {
      ...CONFIG,
      maxMatches: 1,
    })
    expect(truncated.datasets).toHaveLength(1)
    expect(truncated.totalMatched).toBe(2)
    expect(truncated.matchTruncated).toBe(true)

    const boundedSource = await search({ diseaseTerms: ['非小细胞肺癌'] }, loaderOf(RECORDS, { sourceTruncated: true }))
    expect(boundedSource.sourceTruncated).toBe(true)
    expect(boundedSource.matchTruncated).toBe(false)

    const cutGroups = await search({ diseaseTerms: ['乳腺癌'] })
    expect(cutGroups.recordsTruncated).toBe(1)
    expect(cutGroups.datasets[0]?.groupsTruncated).toBe(true)
    expect(cutGroups.sourceTruncated).toBe(false)
  })

  it('rejects every request that cannot drive a search', async () => {
    const bad: readonly GeoDatasetArguments[] = [
      {},
      { diseaseTerms: [] },
      { diseaseTerms: '非小细胞肺癌' },
      { diseaseTerms: [1] },
      { diseaseTerms: [''] },
      { diseaseTerms: ['   '] },
      { diseaseTerms: ['非小细胞肺癌', '乳腺癌', '某某综合征', '第四个词条', '第五个词条'] },
      { diseaseTerms: ['x'.repeat(CONFIG.maxTermChars + 1)] },
      { diseaseTerms: ['非小细胞肺癌'], species: '猫' },
      { diseaseTerms: ['非小细胞肺癌'], seqType: '蛋白组' },
      { diseaseTerms: ['非小细胞肺癌'], tumorType: '未知' },
      { diseaseTerms: ['非小细胞肺癌'], tissueKeyword: '  ' },
      { diseaseTerms: ['非小细胞肺癌'], seqTech: 7 },
      { diseaseTerms: ['非小细胞肺癌'], hasClinical: '是' },
      { diseaseTerms: ['非小细胞肺癌'], hasPrognosis: 1 },
    ]
    for (const args of bad) {
      expect(await failureOf(args)).toBe('INVALID_INPUT')
    }
    await expect(runGeoDatasetSearch({}, { loadLibrary: loaderOf(RECORDS), config: CONFIG }, liveSignal()))
      .resolves.toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
  })

  it('returns the stable code of every index failure', async () => {
    for (const code of ['SOURCE_MISSING', 'SOURCE_OVER_BOUND', 'INVALID_LIBRARY'] as const) {
      expect(await failureOf({ diseaseTerms: ['非小细胞肺癌'] }, failingLoader(code))).toBe(code)
    }
  })

  it('reports a thrown non-capability error as an invalid library', async () => {
    const loader: GeoLibraryLoader = async () => {
      throw new Error('unexpected')
    }

    expect(await failureOf({ diseaseTerms: ['非小细胞肺癌'] }, loader)).toBe('INVALID_LIBRARY')
    expect(await failureOf({ diseaseTerms: ['非小细胞肺癌'] }, async () => {
      throw 'a string, not an error'
    })).toBe('INVALID_LIBRARY')
  })

  it('reports an index record the wire schema refuses as an invalid library', async () => {
    const records = [geoRecord({ gse: 'G'.repeat(33), disease: '非小细胞肺癌', diseaseKeywords: ['非小细胞肺癌'] })]

    expect(await failureOf({ diseaseTerms: ['非小细胞肺癌'] }, loaderOf(records))).toBe('INVALID_LIBRARY')
  })

  it('stops for a caller who aborted before or during the read', async () => {
    const already = new AbortController()
    already.abort()
    expect(await failureOf({ diseaseTerms: ['非小细胞肺癌'] }, loaderOf(RECORDS), already.signal)).toBe('CANCELLED')

    const during = new AbortController()
    const loader: GeoLibraryLoader = async () => {
      during.abort()
      return indexOf(RECORDS)
    }
    expect(await failureOf({ diseaseTerms: ['非小细胞肺癌'] }, loader, during.signal)).toBe('CANCELLED')

    // A request that never validates is reported as such, whatever the signal says.
    const aborted = new AbortController()
    aborted.abort()
    expect(await failureOf({}, loaderOf(RECORDS), aborted.signal)).toBe('INVALID_INPUT')
  })
})

describe('valueOrThrow', () => {
  it('returns a settled value and throws the stable code of a failure', async () => {
    const result = await search({ diseaseTerms: ['非小细胞肺癌'] })

    expect(valueOrThrow({ kind: 'settled', result })).toBe(result)
    for (const code of ['SOURCE_MISSING', 'SOURCE_OVER_BOUND', 'INVALID_LIBRARY', 'INVALID_INPUT', 'CANCELLED'] as const) {
      const thrown = ((): unknown => {
        try {
          valueOrThrow({ kind: 'failure', code, message: `${code} failure` })
        } catch (error: unknown) {
          return error
        }
        return undefined
      })()
      expect(thrown).toBeInstanceOf(TaoluGeoDatasetError)
      expect((thrown as TaoluGeoDatasetError).code).toBe(code)
      expect((thrown as TaoluGeoDatasetError).name).toBe('TaoluGeoDatasetError')
      expect((thrown as TaoluGeoDatasetError).message).toBe(`${code} failure`)
    }
  })
})

describe('geoDatasetResultMeta', () => {
  it('reads this package\'s envelope and refuses anything else', async () => {
    const result = await search({ diseaseTerms: ['非小细胞肺癌'] })

    expect(geoDatasetResultMeta(result)).toEqual(result)
    expect(geoDatasetResultMeta(undefined)).toBeUndefined()
    expect(geoDatasetResultMeta({ status: 'matches' })).toBeUndefined()
    expect(geoDatasetResultMeta({ ...result, tool: 'other' })).toBeUndefined()
  })
})

describe('presentation', () => {
  it('titles the pending call with the requested terms', () => {
    expect(presentTaoluGeoDatasetCall({ diseaseTerms: ['非小细胞肺癌', '乳腺癌'] })).toMatchObject({
      card: 'generic',
      kind: 'search',
      title: '非小细胞肺癌、乳腺癌',
    })
    expect(presentTaoluGeoDatasetCall({}).title).toBe('GEO datasets')
  })

  it('titles the settled call with the conclusion and lists the accessions', async () => {
    const result = await search({ diseaseTerms: ['非小细胞肺癌'] })
    const presented = presentTaoluGeoDatasetResult({}, {
      content: [{ type: 'text', text: 'rendered' }],
      isError: false,
      meta: result,
    } as unknown as ToolResult)

    expect(presented).toMatchObject({ title: GEO_MATCH_CONCLUSION, rawInput: 'GSE100' })
    expect(presentTaoluGeoDatasetResult({}, {
      content: [],
      isError: true,
      meta: result,
    } as unknown as ToolResult)).toBeUndefined()
    expect(presentTaoluGeoDatasetResult({}, {
      content: [],
      isError: false,
      meta: { status: 'matches' },
    } as unknown as ToolResult)).toBeUndefined()
  })
})

describe('renderResult', () => {
  it('prints the conclusion, the provenance, the counts, and the registered 分组 text', async () => {
    const result = await search({ diseaseTerms: ['乳腺癌'] }, loaderOf(RECORDS, { sourceTruncated: true }))
    const text = renderResult(result)

    expect(text).toContain(GEO_MATCH_CONCLUSION)
    expect(text).toContain('/fixtures/geo-datasets.jsonl')
    expect(text).toContain('a'.repeat(64))
    expect(text).toContain('GSE200')
    expect(text).toContain('乳腺癌：1例患者')
    expect(text).toContain('记录数超过配置上限')
    expect(text).toContain('分组文本在整理时被截断')
    expect(text).toContain('词条命中')
  })

  it('prints the no_match conclusion without a dataset section', async () => {
    const text = renderResult(await search({ diseaseTerms: ['完全不存在的疾病'] }))

    expect(text).toContain(GEO_NO_MATCH_CONCLUSION)
    expect(text).not.toContain('数据集：')
  })
})

/** One durable `tool/call` event of this tool. */
function callEvent(callId: string, args: unknown, name = TAOLU_GEO_DATASET_TOOL_NAME): SessionEvent {
  return {
    type: 'tool/call',
    time: 1,
    data: { turn: 1, step: 1, callId, name, arguments: JSON.stringify(args) },
  } as unknown as SessionEvent
}

/** One durable `tool/result` event of this tool. */
function resultEvent(callId: string, meta: unknown, error?: { name: string; code: string }): SessionEvent {
  return {
    type: 'tool/result',
    time: 2,
    data: {
      message: {
        content: [{ toolCallId: callId, content: [{ type: 'text', text: error === undefined ? 'ok' : 'boom' }], isError: error !== undefined }],
      },
      ...error === undefined ? { meta } : { error },
    },
  } as unknown as SessionEvent
}

/** Fold one event sequence through the registered unit. */
function fold(events: readonly SessionEvent[]): TaoluGeoDatasetProjectionState {
  let state = taoluGeoDatasetProjectionDefinition.init()
  for (const event of events) state = taoluGeoDatasetProjectionDefinition.apply(state, event)
  return state
}

describe('taoluGeoDatasets projection', () => {
  it('folds a call and its result into one completed run', async () => {
    const result = await search({ diseaseTerms: ['非小细胞肺癌'], species: '人' })
    const state = fold([
      callEvent('c1', { diseaseTerms: ['非小细胞肺癌'], species: '人' }),
      resultEvent('c1', result),
    ])

    expect(state.settled).toBe(1)
    expect(state.pendingCallIds).toEqual([])
    expect(state.latest).toMatchObject({
      callId: 'c1',
      status: 'completed',
      startedAt: 1,
      completedAt: 2,
      input: { diseaseTerms: ['非小细胞肺癌'], filters: { species: '人' } },
    })
    expect(state.latest?.result?.datasets[0]?.gse).toBe('GSE100')
    expect(taoluGeoDatasetProjectionDefinition.wire.view(state)).toMatchObject({
      tool: TAOLU_GEO_DATASET_TOOL_NAME,
      pending: 0,
      settled: 1,
    })
  })

  it('ignores traffic that is not this tool\'s', () => {
    const before = taoluGeoDatasetProjectionDefinition.init()

    expect(fold([callEvent('c1', {}, 'other_tool')])).toBe(before)
    expect(fold([{ type: 'session/start', time: 1, data: {} } as unknown as SessionEvent])).toBe(before)
    expect(fold([resultEvent('c9', {})])).toBe(before)
  })

  it('settles a superseded call as history while a later call stays current', () => {
    const state = fold([
      callEvent('c1', { diseaseTerms: ['非小细胞肺癌'] }),
      callEvent('c2', { diseaseTerms: ['乳腺癌'] }),
      resultEvent('c1', { status: 'no_match' }),
    ])

    expect(state.settled).toBe(1)
    expect(state.pendingCallIds).toEqual(['c2'])
    expect(state.latest).toMatchObject({ callId: 'c2', status: 'running' })
  })

  it('folds a no_match result, a cancellation, a failure, and an unreadable payload', async () => {
    const noMatch = await search({ diseaseTerms: ['完全不存在的疾病'] })
    expect(fold([callEvent('c1', {}), resultEvent('c1', noMatch)]).latest?.status).toBe('no_match')
    expect(fold([callEvent('c1', {}), resultEvent('c1', {}, { name: 'TaoluGeoDatasetError', code: 'CANCELLED' })])
      .latest?.status).toBe('cancelled')
    expect(fold([callEvent('c1', {}), resultEvent('c1', {}, { name: 'TaoluGeoDatasetError', code: 'SOURCE_MISSING' })])
      .latest).toMatchObject({ status: 'failed', error: { code: 'SOURCE_MISSING', message: 'boom' } })
    expect(fold([callEvent('c1', {}), resultEvent('c1', {}, { name: 'X', code: 'WHATEVER' })])
      .latest).toMatchObject({ status: 'failed', error: { code: 'WHATEVER' } })
    expect(fold([callEvent('c1', {}), resultEvent('c1', { status: 'matches' })]).latest)
      .toMatchObject({ status: 'failed', error: { code: 'RESULT_UNREADABLE' } })
    // A result that arrives with no code at all is a failure, not a cancellation.
    const noCode = {
      type: 'tool/result',
      time: 2,
      data: { message: { content: [{ toolCallId: 'c1', content: [], isError: true }] } },
    } as unknown as SessionEvent
    expect(fold([callEvent('c1', {}), noCode]).latest).toMatchObject({ status: 'failed', error: { code: 'TOOL_FAILED' } })
  })

  it('bounds the pending call list', () => {
    const events = Array.from({ length: 40 }, (_unused, index) => callEvent(`c${String(index)}`, {}))

    expect(fold(events).pendingCallIds).toHaveLength(32)
  })

  it('reads a run input from the durable arguments, however malformed', () => {
    expect(readRunInput('{"diseaseTerms":["肺癌","乳腺癌"],"species":"人","hasClinical":true}')).toEqual({
      diseaseTerms: ['肺癌', '乳腺癌'],
      filters: { species: '人', hasClinical: true },
    })
    expect(readRunInput('{"diseaseTerms":"肺癌"}')).toEqual({ diseaseTerms: [], filters: {} })
    expect(readRunInput('{"diseaseTerms":["肺癌",3]}')).toEqual({ diseaseTerms: ['肺癌'], filters: {} })
    expect(readRunInput('not json')).toEqual({ diseaseTerms: [], filters: {} })
    expect(readRunInput('[]')).toEqual({ diseaseTerms: [], filters: {} })
  })

  it('presents an interrupted run for a Session that is no longer running', () => {
    expect(taoluGeoDatasetStatusOf(null, true)).toBeNull()
    expect(taoluGeoDatasetStatusOf({ status: 'running' } as never, true)).toBe('running')
    expect(taoluGeoDatasetStatusOf({ status: 'running' } as never, false)).toBe('interrupted')
    expect(taoluGeoDatasetStatusOf({ status: 'completed' } as never, false)).toBe('completed')
  })
})
