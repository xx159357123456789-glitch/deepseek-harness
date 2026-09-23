/**
 * Gateway-mode behavior: the request URL and its `q` encoding, the stripped
 * pass-through of the 200 body, the failure mapping for non-200 and network
 * errors, caller cancellation, the config-bound skip in remote mode, and a
 * local-mode smoke that proves the local reader still runs when
 * `gatewayUrl` is empty.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { assertConfigBounds } from '../src/config.ts'
import { TAOLU_MR_META_VERSION, TAOLU_MR_TOOL_NAME } from '../src/constants.ts'
import { catalogPolicy, readCatalog } from '../src/catalog.ts'
import { runCatalogSearch, type RunCatalogSearchDeps } from '../src/tool.ts'
import type { TaoluMrConfig } from '../src/types.ts'
import type { TaoluMrResult } from '../src/wire.ts'
import { buildWorkbook, type SheetSpec } from './fixtures/xlsx-writer.ts'

const GATEWAY_URL = 'http://gw.example:3180'

const roots: string[] = []

afterEach(async () => {
  vi.unstubAllGlobals()
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

function configFor(overrides: Partial<TaoluMrConfig> = {}): TaoluMrConfig {
  return {
    catalogDir: '/tmp/unused',
    maxFileBytes: 4 * 1024 * 1024,
    maxRows: 120_000,
    maxQueryChars: 200,
    maxMatches: 16,
    ...overrides,
  }
}

/** Gateway-mode deps: a local reader that must never be reached. */
function gatewayDeps(overrides: Partial<TaoluMrConfig> = {}): RunCatalogSearchDeps {
  const config = configFor({ gatewayUrl: GATEWAY_URL, gatewayRequestTimeoutMs: 150000, ...overrides })
  return {
    config,
    readCatalog: () => {
      throw new Error('the local catalog reader must not run in gateway mode')
    },
  }
}

/** A minimal wire-valid result body, as the gateway's own run would return. */
function resultBody(overrides: Partial<TaoluMrResult> = {}): TaoluMrResult {
  return {
    status: 'matches',
    metaVersion: TAOLU_MR_META_VERSION,
    tool: TAOLU_MR_TOOL_NAME,
    queriedAt: '2026-01-01T00:00:00Z',
    query: 'parkinson',
    conclusion: 'found candidate outcome entries',
    limitations: [],
    sources: [],
    matches: [],
    matchedTotal: 0,
    matchesTruncated: false,
    ...overrides,
  }
}

/** The 200 body the gateway endpoint actually sends: the result plus its two extras. */
function gatewayBody(result: TaoluMrResult): object {
  return { ...result, results: result.matches, totalCatalogRows: 42 }
}

/** Stub the global fetch with a fixed response and capture every request URL. */
function stubFetch(respond: () => Promise<Response> | Response): string[] {
  const urls: string[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL): Promise<Response> => {
    urls.push(String(input))
    return respond()
  })
  return urls
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('gateway mode', () => {
  it('sends the trimmed query percent-encoded, and an empty q for the summary call', async () => {
    const urls = stubFetch(() => jsonResponse(200, gatewayBody(resultBody())))
    await runCatalogSearch('  parkinson disease  ', gatewayDeps(), new AbortController().signal)
    await runCatalogSearch(undefined, gatewayDeps(), new AbortController().signal)
    expect(urls).toEqual([
      `${GATEWAY_URL}/api/mr/search?q=parkinson%20disease`,
      `${GATEWAY_URL}/api/mr/search?q=`,
    ])
  })

  it('returns the 200 body as the settled result with the gateway-only fields stripped', async () => {
    const result = resultBody({
      matches: [{
        source: 'ebi', file: 'EBI.xlsx', sheet: 'ebi-250523', rowNumber: 2, accession: 'GCST009373',
        phenotype: "Parkinson's disease", title: null, population: '9172 European', sampleSize: 9172,
        licenseStatus: 'unknown', matchedField: 'phenotype',
      }],
      matchedTotal: 1,
    })
    stubFetch(() => jsonResponse(200, gatewayBody(result)))
    const outcome = await runCatalogSearch('parkinson', gatewayDeps(), new AbortController().signal)
    expect(outcome.kind).toBe('settled')
    if (outcome.kind !== 'settled') throw new Error('expected a settled outcome')
    expect(outcome.result).toEqual(result)
    expect(Object.keys(outcome.result).sort()).toEqual([
      'conclusion', 'limitations', 'matchedTotal', 'matches', 'matchesTruncated', 'metaVersion', 'queriedAt',
      'query', 'sources', 'status', 'tool',
    ])
    expect('results' in outcome.result).toBe(false)
    expect('totalCatalogRows' in outcome.result).toBe(false)
  })

  it('maps a non-200 response to GATEWAY_ERROR with the gateway error detail', async () => {
    stubFetch(() => jsonResponse(502, { error: 'upstream unavailable', code: 'EUP' }))
    const outcome = await runCatalogSearch('parkinson', gatewayDeps(), new AbortController().signal)
    expect(outcome.kind).toBe('failure')
    if (outcome.kind !== 'failure') throw new Error('expected a failure outcome')
    expect(outcome.code).toBe('GATEWAY_ERROR')
    expect(outcome.message).toContain('502')
    expect(outcome.message).toContain('upstream unavailable')
    expect(outcome.message).toContain('EUP')
  })

  it('maps a non-JSON or unreadable 200 body to GATEWAY_ERROR', async () => {
    stubFetch(() => new Response('<html>proxy error</html>', { status: 200 }))
    const outcome = await runCatalogSearch('parkinson', gatewayDeps(), new AbortController().signal)
    expect(outcome.kind).toBe('failure')
    if (outcome.kind !== 'failure') throw new Error('expected a failure outcome')
    expect(outcome.code).toBe('GATEWAY_ERROR')
    expect(outcome.message).toContain('did not carry a readable catalog-search result')
  })

  it('maps a network failure to GATEWAY_ERROR', async () => {
    stubFetch(() => { throw new TypeError('fetch failed') })
    const outcome = await runCatalogSearch('parkinson', gatewayDeps(), new AbortController().signal)
    expect(outcome.kind).toBe('failure')
    if (outcome.kind !== 'failure') throw new Error('expected a failure outcome')
    expect(outcome.code).toBe('GATEWAY_ERROR')
    expect(outcome.message).toContain('fetch failed')
  })

  it('throws the caller-abort identity when the caller aborted before the run', async () => {
    stubFetch(() => jsonResponse(200, gatewayBody(resultBody())))
    const caller = new AbortController()
    caller.abort()
    await expect(runCatalogSearch('parkinson', gatewayDeps(), caller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })
  })

  it('skips local-bound validation in remote mode but still bounds the gateway timeout', () => {
    // A blank catalogDir and a zero local bound are never inspected remotely.
    assertConfigBounds(configFor({
      catalogDir: '   ',
      maxRows: 0,
      gatewayUrl: GATEWAY_URL,
      gatewayRequestTimeoutMs: 150000,
    }))
    expect(() => {
      assertConfigBounds(configFor({ gatewayUrl: GATEWAY_URL, gatewayRequestTimeoutMs: 0 }))
    }).toThrow(/gatewayRequestTimeoutMs must be a positive integer/)
  })
})

describe('local mode smoke', () => {
  const UKB_SHEET: SheetSpec = {
    name: 'Sheet1',
    rows: [
      ['Phenotype Code', 'Phenotype Description', 'Sex'],
      ['G6_PARKINSON', "Parkinson's disease", 'Both'],
    ],
  }
  const EBI_SHEET: SheetSpec = {
    name: 'ebi-250523',
    rows: [
      ['accessionId', 'title', 'reportedTrait', 'efoTraits', 'discoverySampleAncestry'],
      ['GCST009373', 'Genetic modifiers of Parkinson\'s risk', 'Parkinson\'s disease', 'Parkinson disease', '9172 European'],
    ],
  }
  const FINNGEN_SHEET: SheetSpec = {
    name: 'finngen_R12_manifest',
    rows: [
      ['phenocode', 'phenotype'],
      ['G6_PARKINSON', 'Parkinson disease'],
    ],
  }

  it('still reads the local catalogs when gatewayUrl is empty', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-taolu-mr-gateway-'))
    roots.push(root)
    await Promise.all([
      writeFile(join(root, 'UKB.xlsx'), buildWorkbook([UKB_SHEET])),
      writeFile(join(root, 'EBI.xlsx'), buildWorkbook([EBI_SHEET])),
      writeFile(join(root, 'Finngen-R12.xlsx'), buildWorkbook([FINNGEN_SHEET])),
    ])
    const config = configFor({ catalogDir: root, gatewayUrl: '' })
    stubFetch(() => {
      throw new Error('fetch must not run in local mode')
    })
    const outcome = await runCatalogSearch(
      'parkinson',
      { config, readCatalog: policy => readCatalog(policy ?? catalogPolicy(config)) },
      new AbortController().signal,
    )
    expect(outcome.kind).toBe('settled')
    if (outcome.kind !== 'settled') throw new Error('expected a settled outcome')
    expect(outcome.result.status).toBe('matches')
    expect(outcome.result.matchedTotal).toBe(3)
  })
})
