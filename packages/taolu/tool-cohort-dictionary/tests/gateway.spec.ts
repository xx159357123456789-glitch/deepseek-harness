/**
 * Gateway-mode behavior: the request URL and its keyword encoding, the 200
 * pass-through of the gateway's result JSON, the stable `GATEWAY_ERROR`
 * mapping for non-200 and network failures, and one local-mode smoke that
 * proves an empty `gatewayUrl` never issues an HTTP request.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readCharlsDictionary, readClhlsDictionary } from '../src/dictionary.ts'
import { runSearch } from '../src/tool.ts'
import type { TaoluCohortConfig, TaoluCohortResult } from '../src/types.ts'
import { charlsCsvGbk } from './fixtures/charls-csv.ts'
import { buildWorkbook } from './fixtures/xlsx-writer.ts'

const roots: string[] = []

const fetchMock = vi.fn()

vi.stubGlobal('fetch', fetchMock)

afterEach(async () => {
  fetchMock.mockReset()
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** A gateway-mode configuration pointing at one stubbed gateway. */
function gatewayConfig(overrides: Partial<TaoluCohortConfig> = {}): TaoluCohortConfig {
  return {
    gatewayUrl: 'http://192.168.90.77:3180',
    gatewayRequestTimeoutMs: 30_000,
    dataDir: '/unused-in-gateway-mode',
    maxFileBytes: 1,
    maxRecords: 1,
    maxQueryChars: 100,
    maxMatches: 1,
    ...overrides,
  }
}

/** One settled result body the stubbed gateway returns. */
const GATEWAY_RESULT: TaoluCohortResult = {
  status: 'completed',
  metaVersion: 1,
  tool: 'taolu_cohort_variable_search',
  conclusion: '已在 CHARLS 与 CLHLS 变量字典（CHARLS 1 条、CLHLS 1 条）中检索关键词「性别」，共命中 1 个变量。',
  limitations: ['license declaration', 'evidence declaration', 'scope declaration'],
  hits: [{ queue: 'CHARLS', variable: 'gender', meaning: '性别', file: 'CHARLS.csv', sha256: '0'.repeat(64), rowNumber: 2 }],
  sources: [
    { queue: 'CHARLS', file: 'CHARLS.csv', sha256: '0'.repeat(64), byteSize: 1, encoding: 'gbk', modifiedAt: '2026-01-01T00:00:00.000Z', records: 1, recordsTruncated: false },
  ],
  totalMatches: 1,
  truncated: false,
}

/** A JSON response stub. */
const jsonResponse = (status: number, body: unknown): Response =>
  ({ status, ok: status === 200, json: async () => body }) as unknown as Response

const signal = (): AbortSignal => new AbortController().signal

describe('gateway mode', () => {
  it('requests the encoded keyword against /api/cohort/search and passes the 200 body through', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, GATEWAY_RESULT))
    const outcome = await runSearch(' 性别 ', {
      readDictionaries: vi.fn(),
      config: gatewayConfig(),
    }, signal())
    expect(outcome).toEqual({ kind: 'settled', result: GATEWAY_RESULT })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      'http://192.168.90.77:3180/api/cohort/search?q=%E6%80%A7%E5%88%AB',
      { signal: expect.any(AbortSignal) },
    )
  })

  it('maps a non-200 gateway answer to the stable GATEWAY_ERROR failure', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(500, { error: 'boom', code: 'DB_NOT_CONFIGURED' }))
    const outcome = await runSearch('性别', { readDictionaries: vi.fn(), config: gatewayConfig() }, signal())
    expect(outcome).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
    if (outcome.kind === 'failure') expect(outcome.message).toContain('500')
  })

  it('maps a rejected request to GATEWAY_ERROR and a caller abort to AbortError', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))
    const outcome = await runSearch('性别', { readDictionaries: vi.fn(), config: gatewayConfig() }, signal())
    expect(outcome).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR' })
    if (outcome.kind === 'failure') expect(outcome.message).toContain('fetch failed')

    fetchMock.mockRejectedValueOnce(new DOMException('aborted', 'AbortError'))
    const controller = new AbortController()
    const pending = runSearch('性别', { readDictionaries: vi.fn(), config: gatewayConfig() }, controller.signal)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('local mode smoke', () => {
  it('reads the local dictionaries and never calls fetch when gatewayUrl is empty', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-cohort-gateway-'))
    roots.push(root)
    await writeFile(join(root, 'CHARLS.csv'), charlsCsvGbk())
    await writeFile(join(root, 'CLHLS.xlsx'), buildWorkbook([{ name: 'Sheet1', rows: [['Variable', 'Label'], ['trueage_18', 'validated age']] }]))
    const config: TaoluCohortConfig = {
      gatewayUrl: '',
      dataDir: root,
      maxFileBytes: 4 * 1024 * 1024,
      maxRecords: 100_000,
      maxQueryChars: 100,
      maxMatches: 8,
    }
    const outcome = await runSearch('性别', {
      async readDictionaries(policy) {
        return { charls: readCharlsDictionary(policy), clhls: await readClhlsDictionary(policy) }
      },
      config,
    }, signal())
    expect(outcome).toMatchObject({ kind: 'settled' })
    if (outcome.kind !== 'settled') return
    expect(outcome.result.status).toBe('completed')
    expect(outcome.result.hits?.[0]).toMatchObject({ queue: 'CHARLS', variable: 'gender' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
