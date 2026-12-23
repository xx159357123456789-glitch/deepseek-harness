/**
 * Remote-mode behavior: a non-blank `gatewayUrl` routes one feasibility run
 * through `GET {gatewayUrl}/api/gbd/check` with the encoded query, passes a
 * 200 body through as this package's own result JSON, and maps every non-200
 * or unsettled request to the `GATEWAY_ERROR` failure. Local mode (blank
 * `gatewayUrl`) keeps its existing fixture-workbook path.
 */

import { provenance } from './fixtures/provenance.ts'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WebFetchResult, WebRuntime } from '@deepseek-ai/dsh-web'
import type { TaoluGbdConfig, TaoluGbdResult } from '../src/types.ts'
import { runFeasibility, type WorkbookReader } from '../src/tool.ts'
import { assertConfigBounds } from '../src/config.ts'
import { readWorkbook } from '../src/workbook.ts'
import { buildWorkbook, type SheetSpec } from './fixtures/xlsx-writer.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
  vi.unstubAllGlobals()
})

/** The local-mode fixture sheet the smoke case reads. */
const GBD_SHEET: SheetSpec = {
  name: 'Sheet1',
  rows: [
    ['\u75be\u75c5\uff08Diseases\uff09'],
    ['\u7ed3\u6838\uff08Tuberculosis\uff09'],
  ],
}

/** A reader that fails the test if remote mode ever reaches the workbook. */
function forbidWorkbook(): WorkbookReader {
  return () => Promise.reject(new Error('remote mode must not read the local workbook'))
}

/** A local-bounds configuration with remote mode switched on. */
function remoteConfig(overrides: Partial<TaoluGbdConfig> = {}): TaoluGbdConfig {
  return {
    dataPath: 'remote-mode-does-not-read-a-workbook.xlsx',
    maxWorkbookBytes: 4 * 1024 * 1024,
    maxWorkbookRows: 100,
    maxRowColumns: 8,
    maxCellChars: 200,
    maxQueryChars: 100,
    maxMatchCandidates: 8,
    pubmedBaseUrl: 'https://eutils.example/entrez/eutils/',
    pubmedRequestTimeoutMs: 1000,
    pubmedMaxRetries: 1,
    pubmedMaxArticles: 4,
    pubmedMaxTitleChars: 200,
    pubmedMaxAbstractChars: 400,
    pubmedMaxSourceChars: 80,
    pubmedMaxResponseChars: 100_000,
    gatewayUrl: 'http://gw.example:3180',
    gatewayRequestTimeoutMs: 120_000,
    ...overrides,
  }
}

/** One settled result body the gateway would return. */
function gatewayResult(): TaoluGbdResult {
  return {
    status: 'completed',
    metaVersion: 1,
    tool: 'taolu_gbd_feasibility',
    provenance,
    conclusion: 'Workbook GBD.xlsx holds an exact match for "Tuberculosis".',
    limitations: ['bounded by the gateway workbook'],
    readingScope: 'titles-abstracts',
  }
}

/** Stub global fetch with a JSON responder and record the request URLs. */
function stubFetch(status: number, body: unknown, recorded: { url: string }[] = []): void {
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    recorded.push({ url: String(input) })
    expect(init?.signal).toBeInstanceOf(AbortSignal)
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    })
  })
}

describe('gateway remote mode', () => {
  it('addresses the gateway check endpoint with the encoded query', async () => {
    const recorded: { url: string }[] = []
    stubFetch(200, gatewayResult(), recorded)
    const outcome = await runFeasibility('lung cancer study', {
      web: forbidWeb(),
      readWorkbook: forbidWorkbook(),
      config: remoteConfig(),
    }, new AbortController().signal)
    expect(recorded).toEqual([{ url: 'http://gw.example:3180/api/gbd/check?q=lung%20cancer%20study' }])
    expect(outcome.kind).toBe('settled')
  })

  it('passes a 200 body through as this package\'s own result', async () => {
    stubFetch(200, gatewayResult())
    const outcome = await runFeasibility('Tuberculosis', {
      web: forbidWeb(),
      readWorkbook: forbidWorkbook(),
      config: remoteConfig({ gatewayUrl: 'http://gw.example:3180/' }),
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result).toEqual(gatewayResult())
  })

  it('maps a non-200 { error, code } body to the GATEWAY_ERROR failure', async () => {
    stubFetch(503, { error: 'upstream PubMed unavailable', code: 'PUBMED_UNAVAILABLE' })
    const outcome = await runFeasibility('Tuberculosis', {
      web: forbidWeb(),
      readWorkbook: forbidWorkbook(),
      config: remoteConfig(),
    }, new AbortController().signal)
    expect(outcome).toMatchObject({
      kind: 'failure',
      code: 'GATEWAY_ERROR',
      message: /upstream PubMed unavailable/u,
    })
  })

  it('maps an unsettled network request to the GATEWAY_ERROR failure', async () => {
    vi.stubGlobal('fetch', async () => { throw new Error('connection refused') })
    const outcome = await runFeasibility('Tuberculosis', {
      web: forbidWeb(),
      readWorkbook: forbidWorkbook(),
      config: remoteConfig(),
    }, new AbortController().signal)
    expect(outcome).toMatchObject({ kind: 'failure', code: 'GATEWAY_ERROR', message: /connection refused/u })
  })

  it('skips every local-field check in remote mode but still bounds the timeout', () => {
    expect(() => assertConfigBounds(remoteConfig({ dataPath: '   ', maxWorkbookRows: 0, pubmedBaseUrl: '   ' })))
      .not.toThrow()
    expect(() => assertConfigBounds(remoteConfig({ gatewayRequestTimeoutMs: 0 })))
      .toThrow(/gatewayRequestTimeoutMs must be a positive integer/u)
    expect(() => assertConfigBounds(remoteConfig({ gatewayUrl: '', dataPath: '   ' }))).toThrow(/dataPath must not be blank/u)
  })
})

describe('gateway local mode', () => {
  it('still reads the fixture workbook and PubMed stub when gatewayUrl is blank', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-taolu-gbd-gw-'))
    roots.push(root)
    const path = join(root, 'GBD.xlsx')
    await writeFile(path, buildWorkbook([GBD_SHEET]))
    vi.stubGlobal('fetch', async () => { throw new Error('local mode must not call global fetch') })
    const config = remoteConfig({ gatewayUrl: '', dataPath: path })
    const outcome = await runFeasibility('Tuberculosis', {
      web: localWebStub(),
      readWorkbook: readWorkbook,
      config,
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.status).toBe('completed')
    expect(outcome.result.readingScope).toBe('titles-abstracts')
  })
})

/** A `ctx.web` stub answering the local-mode PubMed steps for the smoke case. */
function localWebStub(): WebRuntime {
  return {
    async fetch(request: { url: string }): Promise<WebFetchResult> {
      if (request.url.includes('esearch')) {
        return {
          url: request.url,
          statusCode: 200,
          truncated: false,
          body: { kind: 'text', content: JSON.stringify({ esearchresult: { count: '1', idlist: ['1'] } }) },
        }
      }
      const article = '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>1</PMID><Article>'
        + '<Journal><Title>J GBD</Title></Journal><ArticleTitle>TB burden</ArticleTitle>'
        + '<Abstract><AbstractText>Estimates.</AbstractText></Abstract>'
        + '</Article></MedlineCitation></PubmedArticle></PubmedArticleSet>'
      return { url: request.url, statusCode: 200, truncated: false, body: { kind: 'text', content: article } }
    },
  } as unknown as WebRuntime
}

/** A web runtime that fails the test if remote mode reaches the PubMed seam. */
function forbidWeb(): WebRuntime {
  return {
    async fetch(): Promise<WebFetchResult> {
      throw new Error('remote mode must not call the local web runtime')
    },
  } as unknown as WebRuntime
}
