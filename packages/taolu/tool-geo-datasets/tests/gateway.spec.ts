import { afterEach, describe, expect, it, vi } from 'vitest'
import { assertConfigBounds, isRemoteConfig } from '../src/config.ts'
import { runGeoDatasetSearch, type GeoDatasetArguments, type GeoLibraryLoader } from '../src/tool.ts'
import type { TaoluGeoDatasetConfig } from '../src/types.ts'
import type { TaoluGeoDatasetResult } from '../src/wire.ts'
import { geoRecord, indexOf } from './fixtures/library.ts'

/** One remote configuration over the same bounds the deployment rows carry. */
const GATEWAY_CONFIG: TaoluGeoDatasetConfig = {
  gatewayUrl: 'http://gateway:3180',
  gatewayRequestTimeoutMs: 60_000,
  libraryPath: '/fixtures/geo-datasets.jsonl',
  maxLibraryBytes: 1_048_576,
  maxRecords: 100,
  maxTerms: 4,
  maxTermChars: 16,
  maxMatches: 2,
  cacheTtlMs: 60_000,
}

/** The local configuration the smoke case runs under; no gateway field at all. */
const LOCAL_CONFIG: TaoluGeoDatasetConfig = {
  libraryPath: '/fixtures/geo-datasets.jsonl',
  maxLibraryBytes: 1_048_576,
  maxRecords: 100,
  maxTerms: 4,
  maxTermChars: 16,
  maxMatches: 2,
  cacheTtlMs: 60_000,
}

/** One record the local-mode smoke search matches. */
const RECORDS = [
  geoRecord({ gse: 'GSE100', disease: '非小细胞肺癌', diseaseKeywords: ['非小细胞肺癌'] }),
]

/** A loader over records a spec holds in memory. */
const loaderOf: GeoLibraryLoader = async () => indexOf(RECORDS)

/** The signal of a call no one cancelled. */
function liveSignal(): AbortSignal {
  return new AbortController().signal
}

/** One minimal gateway answer with the given status and JSON body. */
function gatewayResponse(status: number, body: unknown): Response {
  return { status, json: async () => body } as unknown as Response
}

/** Install one fetch stub and return it, so a spec reads the recorded call. */
function stubFetch(answer: (input: string) => Promise<Response>) {
  const fetchStub = vi.fn(answer)
  vi.stubGlobal('fetch', fetchStub)
  return fetchStub
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('remote Geo dataset search', () => {
  it('calls the gateway endpoint with the comma-joined terms and the stated filters', async () => {
    const fetchStub = stubFetch(async () => gatewayResponse(200, await localResult()))
    const args: GeoDatasetArguments = {
      diseaseTerms: ['非小细胞肺癌', '乳腺癌'],
      species: '人',
      seqType: '转录组',
      hasClinical: true,
    }

    await runGeoDatasetSearch(args, { loadLibrary: loaderOf, config: GATEWAY_CONFIG }, liveSignal())

    expect(fetchStub).toHaveBeenCalledTimes(1)
    const called = new URL(fetchStub.mock.calls[0]![0] as string, 'http://resolved.invalid')
    expect(called.pathname).toBe('/api/geo-datasets/search')
    expect(called.searchParams.get('q')).toBe('非小细胞肺癌,乳腺癌')
    expect(called.searchParams.get('species')).toBe('人')
    expect(called.searchParams.get('seqType')).toBe('转录组')
    expect(called.searchParams.get('hasClinical')).toBe('true')
    // The filters the request omitted stay absent from the query string.
    expect(called.searchParams.has('tissueKeyword')).toBe(false)
    expect(called.searchParams.has('seqTech')).toBe(false)
    expect(called.searchParams.has('tumorType')).toBe(false)
    expect(called.searchParams.has('hasPrognosis')).toBe(false)
  })

  it('URL-encodes the disease terms of the q parameter', async () => {
    const fetchStub = stubFetch(async () => gatewayResponse(200, await localResult()))

    await runGeoDatasetSearch(
      { diseaseTerms: ['肺癌', '乳腺癌'] },
      { loadLibrary: loaderOf, config: GATEWAY_CONFIG },
      liveSignal(),
    )

    const query = (fetchStub.mock.calls[0]![0] as string).split('?')[1]!
    expect(query.startsWith('q=')).toBe(true)
    expect(decodeURIComponent(query)).toBe('q=肺癌,乳腺癌')
  })

  it('returns a 200 answer as the settled result, unchanged', async () => {
    const result = await localResult()
    stubFetch(async () => gatewayResponse(200, result))

    const outcome = await runGeoDatasetSearch(
      { diseaseTerms: ['非小细胞肺癌'] },
      { loadLibrary: loaderOf, config: GATEWAY_CONFIG },
      liveSignal(),
    )

    expect(outcome).toEqual({ kind: 'settled', result })
  })

  it('settles a non-200 answer as one GATEWAY_ERROR naming the gateway error', async () => {
    stubFetch(async () => gatewayResponse(400, { error: 'q must carry at least one non-empty disease term', code: 'INVALID_INPUT' }))

    const outcome = await runGeoDatasetSearch(
      { diseaseTerms: ['非小细胞肺癌'] },
      { loadLibrary: loaderOf, config: GATEWAY_CONFIG },
      liveSignal(),
    )

    expect(outcome).toMatchObject({
      kind: 'failure',
      code: 'GATEWAY_ERROR',
      message: expect.stringContaining('q must carry at least one non-empty disease term'),
    })

    stubFetch(async () => gatewayResponse(500, 'not json'))
    const serverError = await runGeoDatasetSearch(
      { diseaseTerms: ['非小细胞肺癌'] },
      { loadLibrary: loaderOf, config: GATEWAY_CONFIG },
      liveSignal(),
    )
    expect(serverError).toMatchObject({
      kind: 'failure',
      code: 'GATEWAY_ERROR',
      message: expect.stringContaining('status 500'),
    })
  })

  it('settles a network failure and an unreadable 200 answer as GATEWAY_ERROR', async () => {
    stubFetch(async () => {
      throw new TypeError('fetch failed')
    })
    expect(await runGeoDatasetSearch(
      { diseaseTerms: ['非小细胞肺癌'] },
      { loadLibrary: loaderOf, config: GATEWAY_CONFIG },
      liveSignal(),
    )).toMatchObject({
      kind: 'failure',
      code: 'GATEWAY_ERROR',
      message: expect.stringContaining('fetch failed'),
    })

    stubFetch(async () => gatewayResponse(200, { status: 'matches' }))
    expect(await runGeoDatasetSearch(
      { diseaseTerms: ['非小细胞肺癌'] },
      { loadLibrary: loaderOf, config: GATEWAY_CONFIG },
      liveSignal(),
    )).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
  })

  it('reports a caller who aborted before the request as CANCELLED, without calling the gateway', async () => {
    const fetchStub = stubFetch(async () => gatewayResponse(200, await localResult()))
    const aborted = new AbortController()
    aborted.abort()

    const outcome = await runGeoDatasetSearch(
      { diseaseTerms: ['非小细胞肺癌'] },
      { loadLibrary: loaderOf, config: GATEWAY_CONFIG },
      aborted.signal,
    )

    expect(outcome).toMatchObject({ kind: 'failure', code: 'CANCELLED' })
    expect(fetchStub).not.toHaveBeenCalled()
  })

  it('validates the request before the gateway is reached', async () => {
    const fetchStub = stubFetch(async () => gatewayResponse(200, await localResult()))

    const outcome = await runGeoDatasetSearch(
      { diseaseTerms: ['非小细胞肺癌'], species: '猫' },
      { loadLibrary: loaderOf, config: GATEWAY_CONFIG },
      liveSignal(),
    )

    expect(outcome).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    expect(fetchStub).not.toHaveBeenCalled()
  })
})

describe('remote versus local mode', () => {
  it('runs the local index unchanged when no gatewayUrl is configured', async () => {
    const fetchStub = stubFetch(async () => gatewayResponse(200, await localResult()))

    const outcome = await runGeoDatasetSearch(
      { diseaseTerms: ['非小细胞肺癌'] },
      { loadLibrary: loaderOf, config: LOCAL_CONFIG },
      liveSignal(),
    )

    expect(outcome.kind).toBe('settled')
    if (outcome.kind !== 'settled') throw new Error('expected a settled outcome')
    expect(outcome.result.datasets.map((dataset: { gse: string }) => dataset.gse)).toEqual(['GSE100'])
    expect(fetchStub).not.toHaveBeenCalled()
  })

  it('treats a whitespace gatewayUrl as local and a non-blank one as remote', () => {
    expect(isRemoteConfig(LOCAL_CONFIG)).toBe(false)
    expect(isRemoteConfig({ ...LOCAL_CONFIG, gatewayUrl: '   ' })).toBe(false)
    expect(isRemoteConfig({ ...LOCAL_CONFIG, gatewayUrl: 'http://gateway:3180/' })).toBe(true)
  })

  it('skips every local-field rule in remote configuration and checks the request budget', () => {
    expect(() => assertConfigBounds(GATEWAY_CONFIG)).not.toThrow()
    expect(() => assertConfigBounds({
      ...GATEWAY_CONFIG,
      libraryPath: '',
      maxMatches: 0,
    })).not.toThrow()
    expect(() => assertConfigBounds({ ...GATEWAY_CONFIG, gatewayRequestTimeoutMs: 0 }))
      .toThrow(/gatewayRequestTimeoutMs must be a positive integer, got 0/u)
    // An absent budget is the schema's default, which the remote run reads itself.
    const noBudget = { ...GATEWAY_CONFIG }
    delete noBudget.gatewayRequestTimeoutMs
    expect(() => assertConfigBounds(noBudget)).not.toThrow()
    // Local configuration still checks its own fields.
    expect(() => assertConfigBounds({ ...LOCAL_CONFIG, libraryPath: '' })).toThrow(/libraryPath must not be blank/u)
  })
})

/** One settled result built locally, standing in for the gateway's 200 answer. */
async function localResult(): Promise<TaoluGeoDatasetResult> {
  const outcome = await runGeoDatasetSearch(
    { diseaseTerms: ['非小细胞肺癌'] },
    { loadLibrary: loaderOf, config: LOCAL_CONFIG },
    liveSignal(),
  )
  if (outcome.kind !== 'settled') throw new Error(`fixture search failed: ${outcome.code}`)
  return outcome.result
}
