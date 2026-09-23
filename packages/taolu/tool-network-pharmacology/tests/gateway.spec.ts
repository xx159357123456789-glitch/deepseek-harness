/**
 * The gateway mode's behavior: every remote call goes to the gateway's
 * netpharm search endpoint with the encoded query, a 200 body passes through
 * unchanged, and every other settlement becomes one stable `GATEWAY_ERROR`.
 * One local-mode smoke pins that an absent `gatewayUrl` never issues a
 * request. `fetch` is stubbed; no network is touched.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { runNetworkPharmacologyFeasibility } from '../src/tool.ts'
import type { NetworkPharmacologyResult } from '../src/types.ts'
import { FIXTURE_HERB, testConfig, writeDataRoot, type FixtureDataRoot } from './fixtures/data-root.ts'

const GATEWAY = 'http://192.168.90.77:3180'

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)

const roots: FixtureDataRoot[] = []

afterEach(() => {
  fetchMock.mockReset()
  void Promise.all(roots.splice(0).map(fixture => fixture.cleanup()))
})

/** A `fetch` stub returning a JSON body once. */
function respondOnce(status: number, body: unknown): void {
  fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify(body), { status }))
}

/** One gateway-mode configuration; the local fields stay present but unused. */
function gatewayConfig(): ReturnType<typeof testConfig> {
  return testConfig('Z:/unused-local-root', { gatewayUrl: GATEWAY, gatewayRequestTimeoutMs: 5_000 })
}

describe('gateway request construction', () => {
  it('issues one GET to the netpharm search endpoint with the encoded query', async () => {
    respondOnce(200, {})
    await runNetworkPharmacologyFeasibility('白芷 artemisinin', gatewayConfig(), new AbortController().signal)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`${GATEWAY}/api/netpharm/search?q=${encodeURIComponent('白芷 artemisinin')}`)
  })

  it('still rejects an invalid query before any request', async () => {
    const outcome = await runNetworkPharmacologyFeasibility('', gatewayConfig(), new AbortController().signal)
    expect(outcome).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('gateway settlement mapping', () => {
  it('returns the 200 body unchanged as the settled result', async () => {
    const body = { query: FIXTURE_HERB, tool: 'taolu_network_pharmacology_feasibility', limitations: ['x'] } as unknown as NetworkPharmacologyResult
    respondOnce(200, body)
    const outcome = await runNetworkPharmacologyFeasibility(FIXTURE_HERB, gatewayConfig(), new AbortController().signal)
    expect(outcome).toEqual({ kind: 'settled', result: body })
  })

  it('maps a non-200 status to GATEWAY_ERROR with the status in the message', async () => {
    respondOnce(502, { error: 'bad gateway', code: 'E_UPSTREAM' })
    const outcome = await runNetworkPharmacologyFeasibility(FIXTURE_HERB, gatewayConfig(), new AbortController().signal)
    expect(outcome).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR', source: 'gateway' })
    if (outcome.kind === 'failure') expect(outcome.message).toContain('502')
  })

  it('maps a network failure to GATEWAY_ERROR', async () => {
    fetchMock.mockImplementationOnce(async () => { throw new TypeError('fetch failed') })
    const outcome = await runNetworkPharmacologyFeasibility(FIXTURE_HERB, gatewayConfig(), new AbortController().signal)
    expect(outcome).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR', source: 'gateway' })
  })

  it('passes caller cancellation through as an abort', async () => {
    fetchMock.mockImplementationOnce((_url: string, init: { signal: AbortSignal }) => new Promise<Response>((_resolve, reject) => {
      init.signal.addEventListener('abort', () => { reject(new DOMException('aborted', 'AbortError')) })
    }))
    const caller = new AbortController()
    const pending = runNetworkPharmacologyFeasibility(FIXTURE_HERB, gatewayConfig(), caller.signal)
    caller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('local mode', () => {
  it('reads the fixture data root without any network request', async () => {
    const fixture = await writeDataRoot()
    roots.push(fixture)
    const outcome = await runNetworkPharmacologyFeasibility(FIXTURE_HERB, testConfig(fixture.root), new AbortController().signal)
    expect(outcome.kind).toBe('settled')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
