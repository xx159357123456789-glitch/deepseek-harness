/**
 * Gateway-mode behavior: the request URL and its keyword encoding, the 200
 * pass-through of the gateway's lookup JSON, the stable `GATEWAY_ERROR`
 * mapping for non-200 answers, unreadable payloads, and network failures, and
 * one local-mode smoke that proves an empty `gatewayUrl` never issues an HTTP
 * request.
 */

import { describe, expect, it, vi, afterEach } from 'vitest'
import { fileURLToPath } from 'node:url'
import { runLookup } from '../src/tool.ts'
import type { TaoluNhanesToolConfig } from '../src/types.ts'

/** The shared fixture dictionary the local-mode smoke reads. */
const FIXTURE = fileURLToPath(new URL('../../nhanes-dictionary/tests/fixtures/dictionary.json', import.meta.url))

const fetchMock = vi.fn()

vi.stubGlobal('fetch', fetchMock)

afterEach(() => {
  fetchMock.mockReset()
})

/** A gateway-mode configuration pointing at one stubbed gateway. */
function gatewayConfig(overrides: Partial<TaoluNhanesToolConfig> = {}): TaoluNhanesToolConfig {
  return {
    gatewayUrl: 'http://192.168.90.77:3180',
    gatewayRequestTimeoutMs: 30_000,
    dataPath: '/unused-in-gateway-mode',
    maxFileBytes: 1,
    maxRecords: 1,
    maxQueryChars: 100,
    maxMatches: 1,
    maxFieldChars: 64,
    ...overrides,
  }
}

/** One settled lookup body the stubbed gateway returns. */
const GATEWAY_LOOKUP = {
  status: 'matched',
  metaVersion: 1,
  tool: 'taolu_nhanes_dictionary_lookup',
  query: '性别',
  matchCount: 1,
  matches: [{
    variableName: 'riagendr', category: 'Demographics', module: 'DEMO_L', summaryEn: 'Gender',
    descriptionZh: '性别', descriptionEn: 'Gender', population: 'All individuals 0 YEARS - 150 YEARS', truncatedFields: [],
  }],
  matchesTruncated: false,
  dictionaryFields: ['所属 Category', '数据模块', '变量名称', '变量简介-英文', '变量详情-中文', '变量详情-英文', '变量针对的调查人群'],
  dictionary: {
    fields: ['所属 Category', '数据模块', '变量名称', '变量简介-英文', '变量详情-中文', '变量详情-英文', '变量针对的调查人群'],
    recordCount: 10,
    distinctVariableNames: 9,
    moduleCount: 8,
    source: { fileName: 'dictionary.json', sha256: '0'.repeat(64), bytes: 2048, readMs: 1 },
  },
  limitations: ['standing limitation'],
}

/** A JSON response stub. */
const jsonResponse = (status: number, body: unknown): Response =>
  ({ status, ok: status === 200, json: async () => body }) as unknown as Response

const signal = (): AbortSignal => new AbortController().signal

describe('gateway mode', () => {
  it('requests the encoded keyword against /api/nhanes/search and settles the 200 body', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, GATEWAY_LOOKUP))
    const outcome = await runLookup(' 性别 ', { config: gatewayConfig() }, signal())
    expect(outcome).toMatchObject({ kind: 'settled' })
    if (outcome.kind === 'settled') {
      expect(outcome.result.status).toBe('completed')
      expect(outcome.result.matches?.[0]?.variableName).toBe('riagendr')
    }
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      'http://192.168.90.77:3180/api/nhanes/search?q=%E6%80%A7%E5%88%AB',
      { signal: expect.any(AbortSignal) },
    )
  })

  it('maps a non-200 gateway answer to the stable GATEWAY_ERROR failure', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: 'boom', code: 'DB_NOT_CONFIGURED' }))
    const outcome = await runLookup('性别', { config: gatewayConfig() }, signal())
    expect(outcome).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
    if (outcome.kind === 'failure') expect(outcome.message).toContain('500')
  })

  it('refuses a 200 body this build cannot read as the upstream envelope', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { ...GATEWAY_LOOKUP, tool: 'someone_else' }))
    const outcome = await runLookup('性别', { config: gatewayConfig() }, signal())
    expect(outcome).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
  })

  it('maps a rejected request to GATEWAY_ERROR and a caller abort to AbortError', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))
    const outcome = await runLookup('性别', { config: gatewayConfig() }, signal())
    expect(outcome).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
    if (outcome.kind === 'failure') expect(outcome.message).toContain('fetch failed')

    fetchMock.mockRejectedValueOnce(new DOMException('aborted', 'AbortError'))
    const controller = new AbortController()
    const pending = runLookup('性别', { config: gatewayConfig() }, controller.signal)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('local mode smoke', () => {
  it('reads the local dictionary and never calls fetch when gatewayUrl is empty', async () => {
    const outcome = await runLookup('bmxbmi', {
      config: {
        gatewayUrl: '',
        dataPath: FIXTURE,
        maxFileBytes: 1024 * 1024,
        maxRecords: 20_000,
        maxQueryChars: 200,
        maxMatches: 500,
        maxFieldChars: 4_096,
      },
    }, signal())
    expect(outcome).toMatchObject({ kind: 'settled' })
    if (outcome.kind === 'settled') expect(outcome.result.status).toBe('completed')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
