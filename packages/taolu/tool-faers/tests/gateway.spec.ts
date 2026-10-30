/**
 * Remote (gateway) mode: the request URL and its encoding, the mapping of the
 * gateway's 400/503 error payloads to `GATEWAY_ERROR`, the 200 record
 * pass-through, and one local-mode smoke proving an absent `gatewayUrl` never
 * issues an HTTP request.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { runSignalPrecheck } from '../src/tool.ts'
import { isGatewayMode } from '../src/config.ts'
import { FAERS_TOOL_NAME } from '../src/constants.ts'
import type { FaersConfig, FaersSignalPrecheckRecord } from '../src/types.ts'

/** One settled record the gateway hands back on 200. */
function gatewayRecord(query: string): FaersSignalPrecheckRecord {
  return {
    tool: 'taolu_faers_signal_precheck',
    metaVersion: 1,
    engine: 'faers-postgres',
    mode: 'drug',
    query,
    outcome: 'completed',
    matchedReportCount: 42,
    sections: [],
    source: { id: 'faers-postgres', locator: 'gateway-host:5432/faers', version: '16.2' },
    retrievedAt: '2026-09-23T08:00:00.000Z',
    conclusion: '结论行。',
    limitations: ['限制行'],
  provenance: {
    sourceId: 'FAERS',
    query: 'aspirin',
    queriedAt: '2026-09-23T08:00:00.000Z',
    dataVersion: '16.2 (fake)',
    toolName: FAERS_TOOL_NAME,
  },
  }
}

/** A JSON `Response` the stubbed fetch resolves with. */
function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** The remote-mode configuration under test. */
function gatewayConfig(overrides: Partial<FaersConfig> = {}): FaersConfig {
  return {
    connectionEnvPrefix: 'FAERS_PG',
    maxRows: 50,
    maxQueryChars: 500,
    requestTimeoutMs: 5_000,
    gatewayUrl: 'http://127.0.0.1:3180',
    gatewayRequestTimeoutMs: 5_000,
    ...overrides,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('runSignalPrecheck gateway mode', () => {
  it('POSTs the mode and keyword as JSON to {gatewayUrl}/api/faers/search and passes a 200 record through', async () => {
    const fetchMock = vi.fn(async (_url?: unknown, _init?: unknown) => jsonResponse(200, gatewayRecord('阿司匹林 aspirin')))
    vi.stubGlobal('fetch', fetchMock)
    const outcome = await runSignalPrecheck(
      { mode: 'drug', query: ' 阿司匹林 aspirin ' },
      gatewayConfig(),
      {},
      new AbortController().signal,
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, { method: string; body: string }]
    expect(url).toBe('http://127.0.0.1:3180/api/faers/search')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toMatchObject({ mode: 'drug', query: '阿司匹林 aspirin' })
    expect(outcome).toEqual({ kind: 'settled', record: gatewayRecord('阿司匹林 aspirin') })
  })

  it('forwards validated filters in the POST body, and none when absent', async () => {
    const fetchMock = vi.fn(async (_url?: unknown, _init?: unknown) => jsonResponse(200, gatewayRecord('ibuprofen')))
    vi.stubGlobal('fetch', fetchMock)
    await runSignalPrecheck(
      { mode: 'drug', query: 'ibuprofen', filters: { sex: 'Female', years: ['2023'] } },
      gatewayConfig(),
      {},
      new AbortController().signal,
    )
    const [, withFilters] = fetchMock.mock.calls[0] as [string, { body: string }]
    expect(JSON.parse(withFilters.body)).toMatchObject({
      mode: 'drug', query: 'ibuprofen', filters: { sex: 'Female', years: ['2023'] },
    })

    await runSignalPrecheck(
      { mode: 'reaction', query: 'headache' },
      gatewayConfig(),
      {},
      new AbortController().signal,
    )
    const [, plain] = fetchMock.mock.calls[1] as [string, { body: string }]
    expect(JSON.parse(plain.body)).toEqual({ mode: 'reaction', query: 'headache' })
  })

  it('settles a 200 body that is not a readable record as GATEWAY_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(200, { not: 'a record' })))
    const outcome = await runSignalPrecheck(
      { mode: 'drug', query: 'aspirin' },
      gatewayConfig(),
      {},
      new AbortController().signal,
    )
    expect(outcome).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
  })

  it('maps the gateway\'s 400 INVALID_INPUT payload to a GATEWAY_ERROR failure carrying the gateway code', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      jsonResponse(400, { error: 'keyword is blank', code: 'INVALID_INPUT' })))
    const outcome = await runSignalPrecheck(
      { mode: 'drug', query: 'aspirin' },
      gatewayConfig(),
      {},
      new AbortController().signal,
    )
    expect(outcome).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
    if (outcome.kind === 'failure') {
      expect(outcome.message).toContain('400')
      expect(outcome.message).toContain('INVALID_INPUT')
      expect(outcome.message).toContain('keyword is blank')
    }
  })

  it('maps the gateway\'s 503 DB_NOT_CONFIGURED payload to a GATEWAY_ERROR failure carrying the gateway code', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      jsonResponse(503, { error: 'PostgreSQL connection not configured in gateway', code: 'DB_NOT_CONFIGURED' })))
    const outcome = await runSignalPrecheck(
      { mode: 'disease', query: '头痛' },
      gatewayConfig(),
      {},
      new AbortController().signal,
    )
    expect(outcome).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
    if (outcome.kind === 'failure') {
      expect(outcome.message).toContain('503')
      expect(outcome.message).toContain('DB_NOT_CONFIGURED')
    }
  })

  it('maps a network failure to GATEWAY_ERROR and a timeout to TIMEOUT', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))
    const outcome = await runSignalPrecheck(
      { mode: 'drug', query: 'aspirin' },
      gatewayConfig(),
      {},
      new AbortController().signal,
    )
    expect(outcome).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
    if (outcome.kind === 'failure') expect(outcome.message).toContain('fetch failed')

    vi.stubGlobal('fetch', vi.fn((_url: string, init?: { signal?: AbortSignal }) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })))
    const timedOut = await runSignalPrecheck(
      { mode: 'drug', query: 'aspirin' },
      gatewayConfig({ gatewayRequestTimeoutMs: 50 }),
      {},
      new AbortController().signal,
    )
    expect(timedOut).toMatchObject({ kind: 'failure', code: 'TIMEOUT' })
  })

  it('keeps the abort identity when the caller cancels a pending gateway request', async () => {
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: { signal?: AbortSignal }) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })))
    const controller = new AbortController()
    const pending = runSignalPrecheck(
      { mode: 'drug', query: 'aspirin' },
      gatewayConfig(),
      {},
      controller.signal,
    )
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('local mode smoke', () => {
  it('never issues an HTTP request and keeps the local credential path when gatewayUrl is absent', async () => {
    const fetchMock = vi.fn(async () => { throw new Error('fetch must not be called in local mode') })
    vi.stubGlobal('fetch', fetchMock)
    const config = gatewayConfig()
    delete (config as Partial<FaersConfig>).gatewayUrl
    expect(isGatewayMode(config)).toBe(false)
    const outcome = await runSignalPrecheck(
      { mode: 'drug', query: 'aspirin' },
      config,
      { FAERS_PG_HOST: '127.0.0.1' },
      new AbortController().signal,
    )
    expect(fetchMock).not.toHaveBeenCalled()
    // The local path fails before any socket opens: the credential variables
    // are incomplete, and no fallback or HTTP detour exists.
    expect(outcome).toMatchObject({ kind: 'failure', code: 'CONFIGURATION' })
  })
})
