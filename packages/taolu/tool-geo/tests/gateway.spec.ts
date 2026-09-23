/**
 * The dual-mode boundary: a non-empty `gatewayUrl` turns one run into a
 * single GET against the taolu gateway's `/api/geo/gse` route, whose 200
 * body is this package's own result JSON. Pins the URL shape (encoded path,
 * optional `gplId` param), the 200 pass-through, the `GATEWAY_ERROR` mapping
 * of non-200 and transport failures, the activation skip of remote-irrelevant
 * local fields, and the unchanged local mode.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { MappingCache } from '../src/cache.ts'
import { assertConfigBounds } from '../src/config.ts'
import { buildMatrixUrl } from '../src/matrix.ts'
import type { FetchLike } from '../src/matrix.ts'
import { runSampleMapping } from '../src/tool.ts'
import type { TaoluGeoResult } from '../src/types.ts'
import { gzipResponse, smallMatrixText, stubFetch } from './fixtures/stub.ts'
import { geoConfig } from './fixtures/stub.ts'

/** One gateway base URL a remote-mode config carries. */
const GATEWAY = 'http://192.168.90.77:3180'

/** One mapped result the gateway answers a 200 with. */
const GATEWAY_BODY: TaoluGeoResult = {
  outcome: 'mapped',
  metaVersion: 1,
  tool: 'taolu_geo_feasibility',
  gseId: 'GSE31210',
  gplId: '',
  sourceUrl: buildMatrixUrl('GSE31210', ''),
  retrievedAt: '2026-09-23T00:00:00.000Z',
  conclusion: 'GSE31210 共 2 个样本。',
  limitations: ['结构基于 series matrix 元数据。'],
  totalSamples: 2,
  groupingKey: 'tissue',
  groups: { tumor: { count: 1, role: 'disease' }, normal: { count: 1, role: 'control' } },
  samples: {
    GSM1: { group: 'tumor', role: 'disease', title: 'one', sourceName: 'tumor tissue' },
    GSM2: { group: 'normal', role: 'control', title: 'two', sourceName: 'normal tissue' },
  },
}

/** One call the stubbed global fetch received. */
interface FetchCall { url: string; headers: Record<string, string>; signal: AbortSignal }

/**
 * Replace the global fetch with a recorder around `handler`.
 * @param handler - produces the Response for one call.
 * @returns the recorded calls and the fetch face `runSampleMapping` takes.
 */
function stubGlobalFetch(handler: (call: FetchCall) => Response | Promise<Response>): { calls: FetchCall[]; fetch: FetchLike } {
  const calls: FetchCall[] = []
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const call: FetchCall = {
      url: String(input),
      headers: (init?.headers ?? {}) as Record<string, string>,
      signal: init?.signal as AbortSignal,
    }
    calls.push(call)
    return await handler(call)
  })
  vi.stubGlobal('fetch', fn)
  return { calls, fetch: fn as unknown as FetchLike }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

/** Run one request in remote mode against the stubbed gateway transport. */
async function runRemote(
  request: { gseId: string; gplId?: string },
  fetch: FetchLike,
  overrides: Record<string, unknown> = {},
): Promise<ReturnType<typeof runSampleMapping> extends Promise<infer T> ? T : never> {
  return await runSampleMapping(request, {
    fetch,
    cache: new MappingCache(60_000),
    config: geoConfig({ gatewayUrl: GATEWAY, ...overrides }),
  }, new AbortController().signal)
}

describe('the gateway request URL', () => {
  it('encodes the gseId into the path and adds no query without a gplId', async () => {
    const stub = stubGlobalFetch(() => new Response(JSON.stringify(GATEWAY_BODY), { status: 200 }))
    await runRemote({ gseId: 'GSE31210' }, stub.fetch)
    expect(stub.calls).toHaveLength(1)
    expect(stub.calls[0]?.url).toBe(`${GATEWAY}/api/geo/gse/GSE31210`)
  })

  it('appends the gplId param only when the input carries a non-empty one', async () => {
    const stub = stubGlobalFetch(() => new Response(JSON.stringify(GATEWAY_BODY), { status: 200 }))
    await runRemote({ gseId: 'GSE31210', gplId: 'GPL570' }, stub.fetch)
    expect(stub.calls[0]?.url).toBe(`${GATEWAY}/api/geo/gse/GSE31210?gplId=GPL570`)
    await runRemote({ gseId: 'GSE31210', gplId: undefined } as { gseId: string }, stub.fetch)
    expect(stub.calls[1]?.url).toBe(`${GATEWAY}/api/geo/gse/GSE31210`)
  })
})

describe('the gateway 200 pass-through', () => {
  it('returns the response body as the settled result without issuing any NCBI request', async () => {
    const stub = stubGlobalFetch(() => new Response(JSON.stringify(GATEWAY_BODY), { status: 200 }))
    const outcome = await runRemote({ gseId: 'GSE31210' }, stub.fetch)
    expect(outcome).toEqual({ kind: 'settled', result: GATEWAY_BODY })
    expect(stub.calls).toHaveLength(1)
  })
})

describe('gateway failure mapping', () => {
  it('maps a non-200 answer to one GATEWAY_ERROR failure', async () => {
    const stub = stubGlobalFetch(() => new Response(JSON.stringify({ error: 'boom', code: 'INVALID_INPUT' }), { status: 400 }))
    const outcome = await runRemote({ gseId: 'GSE31210' }, stub.fetch)
    expect(outcome).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
    if (outcome.kind !== 'failure') throw new Error('unreachable')
    expect(outcome.message).toContain('HTTP 400')
    expect(outcome.message).toContain(`${GATEWAY}/api/geo/gse/GSE31210`)
  })

  it('maps a transport failure to one GATEWAY_ERROR failure', async () => {
    const stub = stubGlobalFetch(() => { throw new Error('connection refused') })
    const outcome = await runRemote({ gseId: 'GSE31210' }, stub.fetch)
    expect(outcome).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
    if (outcome.kind !== 'failure') throw new Error('unreachable')
    expect(outcome.message).toContain('connection refused')
  })

  it('still refuses a malformed gseId before issuing any request', async () => {
    const stub = stubGlobalFetch(() => new Response('{}'))
    const outcome = await runRemote({ gseId: '../etc/passwd' }, stub.fetch)
    expect(outcome).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    expect(stub.calls).toHaveLength(0)
  })
})

describe('activation under a gateway URL', () => {
  it('skips the remote-irrelevant local fields and keeps the gateway timeout check', () => {
    expect(() => assertConfigBounds(geoConfig({
      gatewayUrl: GATEWAY,
      ncbiEmail: 'not-an-address',
      userAgent: '   ',
    }))).not.toThrow()
    expect(() => assertConfigBounds(geoConfig({
      gatewayUrl: GATEWAY,
      gatewayRequestTimeoutMs: 0,
    }))).toThrow(/gatewayRequestTimeoutMs must be a positive integer, got 0/)
  })
})

describe('local mode is unchanged', () => {
  it('still reads NCBI directly when gatewayUrl is empty', async () => {
    const stub = stubFetch(() => gzipResponse(smallMatrixText()))
    const outcome = await runSampleMapping({ gseId: 'GSE100' }, {
      fetch: stub.fetch,
      cache: new MappingCache(60_000),
      config: geoConfig({ gatewayUrl: '' }),
    }, new AbortController().signal)
    expect(outcome).toMatchObject({ kind: 'settled', result: { outcome: 'mapped', totalSamples: 2 } })
    expect(stub.requests).toHaveLength(1)
    expect(stub.requests[0]?.url).toBe(buildMatrixUrl('GSE100', ''))
  })
})
