/**
 * Remote mode: `qa_answer` through `POST {gatewayUrl}/api/qa` — the URL, the
 * POST method and JSON body, the 200 pass-through against the local reading,
 * the error mapping, and the local-mode smoke beside it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONFIG_CEILINGS } from '../src/wire.ts'
import { assertConfigBounds, isRemoteMode } from '../src/config.ts'
import { runAnswer, runKnowledge, runPhenotypeSource, runTriage } from '../src/tool.ts'
import { apply } from '../src/index.ts'
import { answerItem, answerPackage, loadScript, SERVICE_ROOT, type FixtureScript } from './fixtures/service.ts'
import type { Context } from '@deepseek-ai/cordis'
import type { TaoluQaConfig } from '../src/types.ts'

let fixture: FixtureScript

beforeEach(async () => {
  fixture = await loadScript()
  fixture.reset()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

/** A configuration with the gateway fields, in either mode. */
function configFor(overrides: Partial<TaoluQaConfig> = {}): TaoluQaConfig {
  return {
    qaServiceRoot: SERVICE_ROOT,
    gatewayUrl: '',
    gatewayRequestTimeoutMs: 120000,
    maxTextChars: CONFIG_CEILINGS.maxTextChars,
    maxAnswerItems: CONFIG_CEILINGS.maxAnswerItems,
    maxKnowledgeEntries: CONFIG_CEILINGS.maxKnowledgeEntries,
    maxPmids: CONFIG_CEILINGS.maxPmids,
    maxFieldChars: CONFIG_CEILINGS.maxFieldChars,
    maxAnswerFileBytes: CONFIG_CEILINGS.maxAnswerFileBytes,
    ...overrides,
  }
}

/** A signal that never aborts. */
const live = (): AbortSignal => new AbortController().signal

/** One gateway 200 response carrying an answer package. */
const gatewayOk = (body: unknown): Response =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

describe('remote request shape', () => {
  it('POSTs the request text as JSON to {gatewayUrl}/api/qa', async () => {
    const fetchMock = vi.fn(async () => gatewayOk(answerPackage([answerItem()])))
    vi.stubGlobal('fetch', fetchMock)

    const outcome = await runAnswer({ text: '暴露变量的界定' }, configFor({ gatewayUrl: 'http://192.168.90.77:3180/' }), live())

    expect(outcome.kind).toBe('settled')
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://192.168.90.77:3180/api/qa')
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>)['content-type']).toBe('application/json')
    expect(JSON.parse(init.body as string)).toEqual({ text: '暴露变量的界定' })
  })

  it('applies the request checks before the gateway is reached', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const outcome = await runAnswer({ text: '   ' }, configFor({ gatewayUrl: 'http://gw:3180' }), live())

    expect(outcome).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('the 200 pass-through', () => {
  it('settles the same record the local mode produces from the same package', async () => {
    const pack = answerPackage([answerItem({ answer: '以是否接受 RRT 为二分类暴露。', sourceEntryIds: ['kb-hist-ckd-01'] })])
    vi.stubGlobal('fetch', vi.fn(async () => gatewayOk(pack)))
    const remote = await runAnswer({ text: '暴露变量的界定' }, configFor({ gatewayUrl: 'http://gw:3180' }), live())

    fixture.script.answer = pack
    const local = await runAnswer({ text: '暴露变量的界定' }, configFor(), live())

    expect(remote.kind).toBe('settled')
    expect(local.kind).toBe('settled')
    if (remote.kind !== 'settled' || local.kind !== 'settled') throw new Error('expected settled runs')
    // The gateway returns service.answerPackage(text) unchanged, so the same
    // conversion must produce the same durable record in both modes.
    expect(remote.record).toEqual(local.record)
    expect(remote.record.stats).toEqual({ total: 1, answered: 1, routed: 0, byType: { A: 1 } })
    expect(remote.record.tool).toBe('qa_answer')
  })

  it('refuses a 200 body outside the service contract', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => gatewayOk({ engine: 'local', items: [], stats: {} })))

    const outcome = await runAnswer({ text: 'x' }, configFor({ gatewayUrl: 'http://gw:3180' }), live())

    expect(outcome).toMatchObject({ kind: 'failure', code: 'SERVICE_RESULT_INVALID' })
  })
})

describe('error mapping', () => {
  it('maps a non-200 status with the gateway error envelope to GATEWAY_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify({ error: 'text must be a non-empty string', code: 'INVALID_INPUT' }), { status: 400 })))

    const outcome = await runAnswer({ text: 'x' }, configFor({ gatewayUrl: 'http://gw:3180' }), live())

    expect(outcome).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
    expect(outcome.kind === 'failure' ? outcome.message : '').toContain('400')
    expect(outcome.kind === 'failure' ? outcome.message : '').toContain('INVALID_INPUT')
  })

  it('maps an unreachable gateway to GATEWAY_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed') }))

    const outcome = await runAnswer({ text: 'x' }, configFor({ gatewayUrl: 'http://gw:3180' }), live())

    expect(outcome).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
    expect(outcome.kind === 'failure' ? outcome.message : '').toContain('fetch failed')
  })

  it('reports a caller abort as cancellation, not a gateway failure', async () => {
    const fetchMock = vi.fn((_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal!.reason))
      }))
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    const pending = runAnswer({ text: 'x' }, configFor({ gatewayUrl: 'http://gw:3180' }), controller.signal)
    // Abort only after the request is in flight, so the listener the adapter
    // registered is the one the caller's abort reaches.
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    controller.abort()
    await expect(pending).rejects.toThrow(/cancelled/u)
  })
})

describe('the tools without a gateway endpoint', () => {
  it('fails triage, phenotype, and knowledge with GATEWAY_ERROR in remote mode', async () => {
    const config = configFor({ gatewayUrl: 'http://gw:3180' })
    expect(await runTriage('什么是 WGCNA', config, live()))
      .toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
    expect(await runPhenotypeSource('铁死亡', config, live()))
      .toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
    expect(await runKnowledge(config, live()))
      .toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
  })
})

describe('configuration and activation', () => {
  it('skips the local checkout requirements in remote mode and keeps them locally', () => {
    const remote = configFor({ gatewayUrl: 'http://gw:3180', qaServiceRoot: '' })
    expect(isRemoteMode(remote)).toBe(true)
    expect(() => assertConfigBounds(remote)).not.toThrow()
    expect(() => assertConfigBounds({ ...remote, gatewayUrl: '   ' })).toThrow(/qaServiceRoot must not be blank/u)
    expect(() => assertConfigBounds({ ...remote, gatewayRequestTimeoutMs: 0 })).toThrow(/gatewayRequestTimeoutMs/u)
  })

  it('activates in remote mode without a checkout and registers the projection and tools', () => {
    const registered: string[] = []
    const ctx = {
      sessionProjections: { register: () => registered.push('projection') },
      tools: { register: () => { registered.push('tool'); return () => registered.pop() } },
    } as unknown as Context

    expect(() => apply(ctx, configFor({ gatewayUrl: 'http://gw:3180', qaServiceRoot: '/absent' }))).not.toThrow()
    expect(registered).toContain('projection')
    expect(registered).toContain('tool')
  })
})

describe('local mode smoke', () => {
  it('still answers through the checked-in fixture service with no gatewayUrl', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    fixture.script.answer = answerPackage([answerItem()])

    const outcome = await runAnswer({ text: '暴露变量的界定' }, configFor(), live())

    expect(outcome.kind).toBe('settled')
    expect(outcome.kind === 'settled' ? outcome.record.engine : '').toBe('local')
    expect(fixture.calls).toEqual(['暴露变量的界定'])
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
