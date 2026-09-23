/**
 * The remote (gateway) execution mode of `taolu_tcga_availability`: the
 * request URL and its encoding, the mapping of a 200 body into the settled
 * local envelope, the `GATEWAY_ERROR` vocabulary for non-200 and network
 * failures, and a local-mode smoke run that never touches `fetch`.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AUTHORIZATION_STATEMENT,
  FILENAME_TOPIC_MATCH_LABEL,
  PRIVACY_CLASSIFICATION_STATEMENT,
  TCGA_SOURCE_LABEL,
} from '../src/constants.ts'
import { TaoluTcgaError } from '../src/errors.ts'
import { runTaoluTcgaAvailabilityViaGateway, TCGA_AVAILABILITY_PATH } from '../src/gateway.ts'
import { runTaoluTcgaAvailability } from '../src/tool.ts'
import type { TaoluTcgaDeclarations } from '../src/result.ts'
import type { TaoluTcgaConfig } from '../src/types.ts'
import { resultSchema } from '../src/wire.ts'
import { disposeTrees, writeClinicalTree } from './fixtures/tree.ts'

/** The declarations the composed tool always carries. */
const DECLARATIONS: TaoluTcgaDeclarations = {
  authorization: AUTHORIZATION_STATEMENT,
  privacyClassification: PRIVACY_CLASSIFICATION_STATEMENT,
}

/** Remote-mode config for one gateway base URL. */
function gatewayConfig(gatewayUrl: string, gatewayRequestTimeoutMs = 60000): TaoluTcgaConfig {
  return { dataDir: '', gatewayUrl, gatewayRequestTimeoutMs }
}

/** One gateway 200 body over the given files. */
function gatewayBody(query: string, files: { fileName: string; rowCount: number; modifiedAt: string }[]): {
  query: string
  totalMatches: number
  files: { fileName: string; sheet: string; rowCount: number; fields: string[]; modifiedAt: string; rowsTruncated: boolean }[]
  privacyStatus: string
  limitations: string[]
} {
  return {
    query,
    totalMatches: files.length,
    files: files.map(file => ({ ...file, sheet: 'Sheet 1', fields: ['patient_id', 'vital_status'], rowsTruncated: false })),
    privacyStatus: 'authorized_by_owner_privacy_classification_pending',
    limitations: ['行数 ≠ 合格样本量'],
  }
}

/** A `Response`-like value sufficient for the run path. */
function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** The single captured fetch call's requested URL. */
function requestedUrl(): string {
  const calls = vi.mocked(fetch).mock.calls
  expect(calls).toHaveLength(1)
  return String(calls[0]?.[0])
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('the remote request', () => {
  it('calls the availability route with the topic URL-encoded', async () => {
    const fetchMock = vi.fn<() => Promise<Response>>().mockResolvedValue(jsonResponse(200, gatewayBody('乳腺癌 肝癌', [])))
    vi.stubGlobal('fetch', fetchMock)
    await runTaoluTcgaAvailabilityViaGateway({ topic: '乳腺癌 肝癌' }, gatewayConfig('http://192.168.90.77:3180'), DECLARATIONS, new AbortController().signal)
    expect(requestedUrl()).toBe(`http://192.168.90.77:3180${TCGA_AVAILABILITY_PATH}?q=${encodeURIComponent('乳腺癌 肝癌')}`)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('throws INVALID_INPUT for an empty topic before any request', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(runTaoluTcgaAvailabilityViaGateway({ topic: '   ' }, gatewayConfig('http://gw'), DECLARATIONS, new AbortController().signal))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects the caller abort before any request', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    controller.abort()
    await expect(runTaoluTcgaAvailabilityViaGateway({ topic: '乳腺癌' }, gatewayConfig('http://gw'), DECLARATIONS, controller.signal))
      .rejects.toThrowError(/cancelled/)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('the 200 mapping', () => {
  it('maps a matched body into the settled local envelope, term and code derived locally', async () => {
    vi.stubGlobal('fetch', vi.fn<() => Promise<Response>>().mockResolvedValue(jsonResponse(200, gatewayBody('乳腺癌', [
      { fileName: 'TCGA-BRCA_clinical.xlsx', rowCount: 4, modifiedAt: '2026-09-01T08:00:00.000Z' },
      { fileName: '队列-乳腺癌临床.xlsx', rowCount: 2, modifiedAt: '2026-09-02T09:30:00.000Z' },
    ]))))
    const result = await runTaoluTcgaAvailabilityViaGateway({ topic: '乳腺癌' }, gatewayConfig('http://gw'), DECLARATIONS, new AbortController().signal)
    // 本地纯字典推导 queryTerms 与疾病码，映射后结果与本地模式同构
    expect(result.queryTerms).toEqual(['乳腺癌', 'Breast cancer', 'breast neoplasms'])
    expect(result.status).toBe('matched')
    expect(result.matchCount).toBe(2)
    expect(result.records).toEqual([
      {
        id: 'tcga-TCGA-BRCA_clinical.xlsx',
        title: 'TCGA-BRCA_clinical.xlsx',
        data: {
          '临床数据文件': 'TCGA-BRCA_clinical.xlsx',
          '工作表': 'Sheet 1' as const,
          '临床记录行数': '4',
          '主题匹配代码': 'BRCA',
        },
      },
      {
        id: 'tcga-队列-乳腺癌临床.xlsx',
        title: '队列-乳腺癌临床.xlsx',
        data: {
          '临床数据文件': '队列-乳腺癌临床.xlsx',
          '工作表': 'Sheet 1' as const,
          '临床记录行数': '2',
          '主题匹配代码': 'BRCA',
        },
      },
    ])
    expect(result.sources).toEqual([
      { source: TCGA_SOURCE_LABEL, locator: 'TCGA-BRCA_clinical.xlsx', versionAt: '2026-09-01T08:00:00.000Z', observedMatchCount: 4 },
      { source: TCGA_SOURCE_LABEL, locator: '队列-乳腺癌临床.xlsx', versionAt: '2026-09-02T09:30:00.000Z', observedMatchCount: 2 },
    ])
    expect(result.authorization).toBe(AUTHORIZATION_STATEMENT)
    expect(result.privacyClassification).toBe(PRIVACY_CLASSIFICATION_STATEMENT)
    expect(result.conclusion).toContain('文件数不等于可行样本量')
    // 映射后的值过同一 wire schema：模型可见结构不变
    expect(resultSchema.safeParse(result).success).toBe(true)
  })

  it('maps an unknown-topic body as no_match with the topic-match label', async () => {
    vi.stubGlobal('fetch', vi.fn<() => Promise<Response>>().mockResolvedValue(jsonResponse(200, gatewayBody('肺癌', [
      { fileName: 'GSE-肺癌随访清单.xlsx', rowCount: 1, modifiedAt: '2026-09-01T08:00:00.000Z' },
    ]))))
    const result = await runTaoluTcgaAvailabilityViaGateway({ topic: '肺癌' }, gatewayConfig('http://gw'), DECLARATIONS, new AbortController().signal)
    expect(result.status).toBe('matched')
    expect(result.matchCount).toBe(1)
    expect(result.records[0]?.data['主题匹配代码']).toBe(FILENAME_TOPIC_MATCH_LABEL)
  })

  it('keeps matchCount complete while the gateway reports truncated files', async () => {
    const files = Array.from({ length: 7 }, (_, index) => ({ fileName: `TCGA-BRCA_${String(index + 1)}.xlsx`, rowCount: 1, modifiedAt: '2026-09-01T08:00:00.000Z' }))
    const body = { ...gatewayBody('乳腺癌', files), totalMatches: 9, matchesTruncated: true as const, note: 'matched 9 files; reporting the first 5' }
    body.files = body.files.slice(0, 5)
    vi.stubGlobal('fetch', vi.fn<() => Promise<Response>>().mockResolvedValue(jsonResponse(200, body)))
    const result = await runTaoluTcgaAvailabilityViaGateway({ topic: '乳腺癌' }, gatewayConfig('http://gw'), DECLARATIONS, new AbortController().signal)
    expect(result.matchCount).toBe(9)
    expect(result.records).toHaveLength(5)
    expect(result.sources).toHaveLength(5)
  })
})

describe('the GATEWAY_ERROR vocabulary', () => {
  it('maps a non-200 answer with its body detail', async () => {
    vi.stubGlobal('fetch', vi.fn<() => Promise<Response>>().mockResolvedValue(jsonResponse(500, { error: 'TCGA directory not found', code: 'SOURCE_MISSING' })))
    try {
      await runTaoluTcgaAvailabilityViaGateway({ topic: '乳腺癌' }, gatewayConfig('http://gw'), DECLARATIONS, new AbortController().signal)
      expect.unreachable('expected GATEWAY_ERROR')
    } catch (error) {
      expect(error).toBeInstanceOf(TaoluTcgaError)
      expect((error as TaoluTcgaError).code).toBe('GATEWAY_ERROR')
      expect((error as TaoluTcgaError).message).toContain('HTTP 500')
      expect((error as TaoluTcgaError).message).toContain('TCGA directory not found')
    }
  })

  it('maps a network failure', async () => {
    vi.stubGlobal('fetch', vi.fn<() => Promise<Response>>().mockRejectedValue(new TypeError('fetch failed')))
    await expect(runTaoluTcgaAvailabilityViaGateway({ topic: '乳腺癌' }, gatewayConfig('http://gw'), DECLARATIONS, new AbortController().signal))
      .rejects.toMatchObject({ code: 'GATEWAY_ERROR' })
  })

  it('maps a non-JSON 200 body', async () => {
    vi.stubGlobal('fetch', vi.fn<() => Promise<Response>>().mockResolvedValue(new Response('<html>not json</html>', { status: 200 })))
    await expect(runTaoluTcgaAvailabilityViaGateway({ topic: '乳腺癌' }, gatewayConfig('http://gw'), DECLARATIONS, new AbortController().signal))
      .rejects.toMatchObject({ code: 'GATEWAY_ERROR' })
  })

  it('maps a timeout as GATEWAY_ERROR, not cancellation', async () => {
    const controller = new AbortController()
    vi.stubGlobal('fetch', vi.fn((_url: string | URL | Request, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('This operation was aborted', 'AbortError')))
    })))
    await expect(runTaoluTcgaAvailabilityViaGateway({ topic: '乳腺癌' }, gatewayConfig('http://gw', 20), DECLARATIONS, controller.signal))
      .rejects.toMatchObject({ code: 'GATEWAY_ERROR' })
  })
})

describe('local mode is untouched', () => {
  afterEach(async () => {
    await disposeTrees()
  })

  it('still reads the declared directory with no fetch involvement', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const tree = await writeClinicalTree([{ name: 'TCGA-BRCA_clinical.xlsx', rows: [['p1', 'breast', 'alive'], ['p2', 'breast', 'dead']] }])
    const result = await runTaoluTcgaAvailability({ topic: '乳腺癌' }, { dataDir: tree.dataDir, gatewayUrl: '', gatewayRequestTimeoutMs: 60000 }, DECLARATIONS, new AbortController().signal)
    expect(result.status).toBe('matched')
    expect(result.matchCount).toBe(1)
    expect(result.records[0]?.data['临床记录行数']).toBe('2')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
