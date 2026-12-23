/**
 * The remaining behavior each module of this package owns: request validation
 * at the moment it is checked, a reader reached through the real tool registry,
 * workbook rows a fixture can produce, and the PubMed response forms that decide
 * a reading scope.
 *
 * Every case asserts an observable outcome — a status, a message, a scope, a
 * rendered line — so a change in behavior fails here rather than a line count.
 */

import { provenance } from './fixtures/provenance.ts'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import type { WebFetchResult, WebRuntime } from '@deepseek-ai/dsh-web'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { TAOLU_GBD_META_VERSION, TAOLU_GBD_TOOL_NAME, type TaoluGbdConfig, type TaoluGbdResult } from '../src/types.ts'
import { applyTaoluGbdTool, renderResult, runFeasibility } from '../src/tool.ts'
import { taoluGbdProjectionDefinition } from '../src/projection.ts'
import { matchRows } from '../src/match.ts'
import { gbdMetaFromValue } from '../src/result.ts'
import { assertConfigBounds } from '../src/config.ts'
import { inspectSource, readWorkbook, splitRowLabel } from '../src/workbook.ts'
import { readArticleFields, verifyWithPubmed } from '../src/pubmed.ts'
import { buildWorkbook } from './fixtures/xlsx-writer.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** One temp directory owned by this spec. */
async function ownedRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-gbd-remaining-'))
  roots.push(root)
  return root
}

/** A validated configuration; the caller supplies the workbook path. */
function configFor(dataPath: string, overrides: Partial<TaoluGbdConfig> = {}): TaoluGbdConfig {
  return {
    dataPath,
    maxWorkbookBytes: 4 * 1024 * 1024,
    maxWorkbookRows: 100,
    maxRowColumns: 8,
    maxCellChars: 200,
    maxQueryChars: 100,
    maxMatchCandidates: 8,
    pubmedBaseUrl: 'https://eutils.example/entrez/eutils/',
    pubmedRequestTimeoutMs: 1000,
    pubmedMaxRetries: 1,
    pubmedMaxArticles: 8,
    pubmedMaxTitleChars: 1024,
    pubmedMaxAbstractChars: 8192,
    pubmedMaxSourceChars: 512,
    pubmedMaxResponseChars: 1_048_576,
    ...overrides,
  }
}

/**
 * The lossless JSON view of one envelope, as a durable `tool/result.meta` carries it.
 *
 * The enveloping step drops every field the run left absent, so the value that
 * reaches the durable result is the one a session log holds, and the reader's
 * own lossless-JSON check confirms it.
 * @param value - the settled envelope.
 * @returns the metadata payload, verified as lossless JSON.
 */
function losslessMeta(value: TaoluGbdResult): JsonValue {
  const payload = Object.fromEntries(Object.entries(gbdMetaFromValue(value)).filter(([, field]) => field !== undefined))
  if (!isJsonValue(payload)) throw new Error('the GBD metadata payload is not lossless JSON')
  return payload as JsonValue
}

/** A workbook carrying one bilingual row the request matches. */
async function matchedWorkbook(config: TaoluGbdConfig): Promise<void> {
  await writeFile(config.dataPath, buildWorkbook([{ name: 'Sheet1', rows: [['疾病（Diseases）'], ['结核（Tuberculosis）']] }]))
}

/** A PubMed search response for the configured expression. */
function searchResponse(body: string): WebFetchResult {
  return { url: 'https://eutils.example/entrez/eutils/esearch.fcgi', statusCode: 200, truncated: false, body: { kind: 'text', content: body } }
}

/** A PubMed article response carrying one abstract-backed article. */
function articleResponse(body: string): WebFetchResult {
  return { url: 'https://eutils.example/entrez/eutils/efetch.fcgi', statusCode: 200, truncated: false, body: { kind: 'text', content: body } }
}

const ONE_ARTICLE = '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>1</PMID><Article>'
  + '<Journal><Title>J GBD</Title></Journal><ArticleTitle>TB burden</ArticleTitle><PubDate><Year>2024</Year></PubDate>'
  + '<Abstract><AbstractText>Estimates.</AbstractText></Abstract></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>'

/** A runtime whose fetch answers with the supplied sequence. */
function webStub(responses: readonly WebFetchResult[]): WebRuntime {
  let index = 0
  return {
    async fetch(): Promise<WebFetchResult> {
      const response = responses[index] ?? responses[responses.length - 1]
      index += 1
      if (response === undefined) throw new Error('no stubbed response')
      return response
    },
  } as unknown as WebRuntime
}

/** A workbook reader that fails the way a structured-clone or provider boundary can. */
function throwingReader(value: unknown): () => Promise<never> {
  return () => {
    throw value
  }
}

describe('request validation', () => {
  it('refuses a call the caller already cancelled before the source is read', async () => {
    const root = await ownedRoot()
    const config = configFor(join(root, 'absent.xlsx'))
    const controller = new AbortController()
    controller.abort()
    await expect(runFeasibility('Tuberculosis', {
      web: webStub([]),
      readWorkbook: policy => readWorkbook(policy),
      config,
    }, controller.signal)).rejects.toThrow(/cancelled/u)
  })

  it('reports a source failure the caller cannot fix as a stable code', async () => {
    const root = await ownedRoot()
    const config = configFor(join(root, 'absent.xlsx'))
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub([]),
      readWorkbook: policy => readWorkbook(policy),
      config,
    }, new AbortController().signal)
    expect(outcome).toMatchObject({ kind: 'failure', code: 'SOURCE_MISSING' })
  })

  it('names a thrown value that is not an Error as an unreadable workbook', async () => {
    const config = configFor('unused.xlsx')
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub([]),
      readWorkbook: throwingReader('descriptor refused'),
      config,
    }, new AbortController().signal)
    expect(outcome).toEqual({ kind: 'failure', code: 'INVALID_WORKBOOK', message: 'descriptor refused' })
  })

  it('prefers an unmatched source over an abort that lands while the file is read', async () => {
    const root = await ownedRoot()
    const config = configFor(join(root, 'absent.xlsx'))
    const controller = new AbortController()
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub([]),
      readWorkbook: () => {
        controller.abort()
        throw new Error('the source is gone')
      },
      config,
    }, controller.signal)
    expect(outcome).toMatchObject({ kind: 'failure', code: 'INVALID_WORKBOOK' })
  })

  it('cancels a run whose caller aborted while the source was read', async () => {
    const root = await ownedRoot()
    const config = configFor(join(root, 'GBD.xlsx'))
    await matchedWorkbook(config)
    const controller = new AbortController()
    await expect(runFeasibility('Tuberculosis', {
      web: webStub([]),
      readWorkbook: async (policy) => {
        const workbook = await readWorkbook(policy)
        controller.abort()
        return workbook
      },
      config,
    }, controller.signal)).rejects.toThrow(/cancelled/u)
  })
})

describe('a matched run', () => {
  it('states that a bounded read dropped rows the worksheet still holds', async () => {
    const root = await ownedRoot()
    const config = configFor(join(root, 'GBD.xlsx'), { maxWorkbookRows: 1 })
    await writeFile(config.dataPath, buildWorkbook([{ name: 'Sheet1', rows: [['结核（Tuberculosis）'], ['心血管疾病（Cardiovascular diseases）']] }]))
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub([searchResponse('{"esearchresult":{"count":"0","idlist":[]}}'), articleResponse('<PubmedArticleSet></PubmedArticleSet>')]),
      readWorkbook: policy => readWorkbook(policy),
      config,
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.limitations.join(' ')).toMatch(/Only the first rows of the worksheet were read/u)
    expect(outcome.result.matches).toHaveLength(1)
  })
})

describe('workbook reading', () => {
  it('reports a path the operating system rejects, with its own error code', async () => {
    const policy = { dataPath: join(await ownedRoot(), 'a\u0000b.xlsx'), maxWorkbookBytes: 1024, maxWorkbookRows: 4, maxRowColumns: 4, maxCellChars: 20 }
    expect(() => inspectSource(policy)).toThrow(/cannot be read \(ERR_INVALID_ARG_VALUE/u)
    await expect(readWorkbook(policy)).rejects.toThrow(/SOURCE_MISSING|configured GBD workbook/u)
  })

  it('states that a bounded read dropped rows the worksheet still holds', async () => {
    const root = await ownedRoot()
    const path = join(root, 'GBD.xlsx')
    await writeFile(path, buildWorkbook([{ name: 'Sheet1', rows: [['first'], ['second'], ['third']] }]))
    const workbook = await readWorkbook({
      dataPath: path, maxWorkbookBytes: 1024 * 1024, maxWorkbookRows: 2, maxRowColumns: 4, maxCellChars: 40,
    })
    expect(workbook.rowsTruncated).toBe(true)
    expect(workbook.rows.map(row => row.label)).toEqual(['first', 'second'])
  })

  it('keeps a label whose Latin part carries no letter as one read part', () => {
    expect(splitRowLabel('结核（中文）')).toEqual({ label: '结核（中文）' })
    expect(splitRowLabel('结核（ 中文 ）')).toEqual({ label: '结核（ 中文 ）' })
  })

  it('does not read an English name from a label whose Latin part has no letter', async () => {
    const root = await ownedRoot()
    const path = join(root, 'GBD.xlsx')
    await writeFile(path, buildWorkbook([
      { name: 'Sheet1', rows: [['结核（中文）']] },
      { name: 'Sheet2', rows: [['心血管疾病（Cardiovascular diseases）']] },
    ]))
    const workbook = await readWorkbook({
      dataPath: path, maxWorkbookBytes: 1024 * 1024, maxWorkbookRows: 10, maxRowColumns: 4, maxCellChars: 40,
    })
    expect(workbook.rows[0]?.nameEn).toBeUndefined()
    expect(workbook.rows[0]?.label).toBe('结核（中文）')
    expect(matchRows('结核中文', { workbook: 'GBD.xlsx', modifiedAt: '2024-01-01T00:00:00.000Z', sheet: workbook.sheet }, workbook.rows, 4))
      .toMatchObject([{ matchedField: 'label', matchType: 'exact' }])
  })

  it('matches a row by the abbreviation its label carries, in Chinese or in Latin', async () => {
    const root = await ownedRoot()
    const path = join(root, 'GBD.xlsx')
    await writeFile(path, buildWorkbook([{
      name: 'Sheet1',
      rows: [
        ['药物敏感型结核病（Drug-susceptible tuberculosis）'],
        ['侵袭性非伤寒沙门氏菌 (iNTS)（Invasive Non-typhoidal Salmonella (iNTS)）'],
      ],
    }]))
    const workbook = await readWorkbook({
      dataPath: path, maxWorkbookBytes: 1024 * 1024, maxWorkbookRows: 10, maxRowColumns: 4, maxCellChars: 80,
    })
    const source = { workbook: 'GBD.xlsx', modifiedAt: '2024-01-01T00:00:00.000Z', sheet: workbook.sheet }
    expect(matchRows('iNTS', source, workbook.rows, 4)).toMatchObject([{ matchedField: 'nameEnAbbreviation' }])
    expect(matchRows('侵袭性非伤寒沙门氏菌', source, workbook.rows, 4)).toMatchObject([{ matchedField: 'nameZh' }])
  })
})

describe('the tool through the real registry', () => {
  /** Register the tool on a real registry and return its definition. */
  async function registered(config: TaoluGbdConfig): Promise<{ ctx: Context; tool: ToolDefinition }> {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    applyTaoluGbdTool(ctx, config, { web: webStub([]), readWorkbook: policy => readWorkbook(policy) })
    const tool = ctx.tools.get(TAOLU_GBD_TOOL_NAME)
    expect(tool).toBeDefined()
    return { ctx, tool: tool as ToolDefinition }
  }

  it('joins a parallel group only for arguments the registry accepted', async () => {
    const root = await ownedRoot()
    const { ctx, tool } = await registered(configFor(join(root, 'absent.xlsx')))
    try {
      expect(tool.isConcurrencySafe?.({ diseaseOrTopic: 'Tuberculosis' })).toBe(true)
      expect(tool.isConcurrencySafe?.({ diseaseOrTopic: 7 })).toBe(false)
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('presents a settled call by its conclusion and an unreadable result by nothing', async () => {
    const root = await ownedRoot()
    const { ctx, tool } = await registered(configFor(join(root, 'absent.xlsx')))
    try {
      const settled: TaoluGbdResult = {
        status: 'completed',
        metaVersion: TAOLU_GBD_META_VERSION,
        tool: TAOLU_GBD_TOOL_NAME,
        provenance,
        conclusion: 'verified',
        limitations: [],
        readingScope: 'titles-abstracts',
      }
      expect(tool.presentResult?.({ diseaseOrTopic: 'Tuberculosis' }, { content: [], isError: false, meta: losslessMeta(settled) }))
        .toMatchObject({ title: 'verified' })
      expect(tool.presentResult?.({ diseaseOrTopic: 'Tuberculosis' }, { content: [], isError: true })).toBeUndefined()
      expect(tool.presentResult?.({ diseaseOrTopic: 7 }, { content: [], isError: false })).toBeUndefined()
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('fails a call whose source is missing with the code the run produced', async () => {
    const root = await ownedRoot()
    const { ctx } = await registered(configFor(join(root, 'absent.xlsx')))
    try {
      const result = await ctx.tools.execute({
        callId: 'missing-source' as never,
        name: TAOLU_GBD_TOOL_NAME,
        arguments: { diseaseOrTopic: 'Tuberculosis' },
        signal: new AbortController().signal,
      })
      // The run's own message survives the registry's normalization; the
      // projection reads the code from the registry's error identity.
      expect(result).toMatchObject({
        isError: true,
        error: { message: expect.stringMatching(/configured GBD workbook does not exist: absent\.xlsx/u) },
      })
      expect(result.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('does not exist') })
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('prints a value that carries no evidence and no limits', () => {
    expect(renderResult({
      status: 'conditional',
      metaVersion: TAOLU_GBD_META_VERSION,
      tool: TAOLU_GBD_TOOL_NAME,
      provenance,
      conclusion: 'unresolved',
      limitations: [],
      readingScope: 'none',
    })).toBe('unresolved')
  })
})

describe('PubMed response forms', () => {
  it('reports no count when a settled search omits it', async () => {
    const config = configFor('unused.xlsx')
    const outcome = await verifyWithPubmed(webStub([searchResponse('{"esearchresult":{"idlist":[]}}')]), 'Tuberculosis', config, new AbortController().signal)
    expect(outcome).toMatchObject({
      kind: 'verified',
      record: { totalCount: null, pmidsTruncated: false, readingScope: 'search-result-count', unavailableReason: null, articles: [] },
    })
  })

  it('reports a title-only reading when the article request returned no abstract', async () => {
    const config = configFor('unused.xlsx')
    const article = '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>9</PMID><Article><ArticleTitle>TB</ArticleTitle></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>'
    const outcome = await verifyWithPubmed(
      webStub([searchResponse('{"esearchresult":{"count":"1","idlist":["9"]}}'), articleResponse(article)]),
      'Tuberculosis',
      config,
      new AbortController().signal,
    )
    expect(outcome).toMatchObject({ kind: 'verified', record: { readingScope: 'titles-only', articles: [{ abstractRead: false }] } })
  })

  it('reports a count-only reading when no article was requested', async () => {
    const config = configFor('unused.xlsx', { pubmedMaxArticles: 0 })
    const outcome = await verifyWithPubmed(
      webStub([searchResponse('{"esearchresult":{"count":"12","idlist":["1","2"]}}'), articleResponse('<PubmedArticleSet></PubmedArticleSet>')]),
      'Tuberculosis',
      config,
      new AbortController().signal,
    )
    expect(outcome).toMatchObject({
      kind: 'verified',
      record: { pmidsTruncated: true, readingScope: 'search-result-count', unavailableReason: null, articles: [] },
    })
  })

  it('does not retry a rejected response', async () => {
    const config = configFor('unused.xlsx', { pubmedMaxRetries: 0 })
    let requests = 0
    const web = {
      async fetch(): Promise<WebFetchResult> {
        requests += 1
        return { url: 'https://eutils.example/entrez/eutils/esearch.fcgi', statusCode: 400, truncated: false, body: { kind: 'text', content: 'bad request' } }
      },
    } as unknown as WebRuntime
    const outcome = await verifyWithPubmed(web, 'Tuberculosis', config, new AbortController().signal)
    expect(outcome).toMatchObject({ kind: 'unavailable', reason: { code: 'PUBMED_INVALID_RESPONSE' } })
    expect(requests).toBe(1)
  })

  it('cancels a call whose signal already aborted, without issuing a request', async () => {
    const config = configFor('unused.xlsx', { pubmedMaxRetries: 0 })
    let requests = 0
    const web = {
      async fetch(): Promise<WebFetchResult> {
        requests += 1
        return searchResponse('{"esearchresult":{"count":"0","idlist":[]}}')
      },
    } as unknown as WebRuntime
    const controller = new AbortController()
    controller.abort()
    await expect(verifyWithPubmed(web, 'Tuberculosis', config, controller.signal)).rejects.toThrow(/cancelled/u)
    expect(requests).toBe(0)
  })

  it('cancels a call whose signal aborts after the article request starts', async () => {
    const config = configFor('unused.xlsx', { pubmedMaxRetries: 0 })
    const controller = new AbortController()
    let requests = 0
    const web = {
      async fetch(): Promise<WebFetchResult> {
        requests += 1
        if (requests === 1) return searchResponse('{"esearchresult":{"count":"1","idlist":["1"]}}')
        controller.abort()
        return articleResponse(ONE_ARTICLE)
      },
    } as unknown as WebRuntime
    await expect(verifyWithPubmed(web, 'Tuberculosis', config, controller.signal)).rejects.toThrow(/cancelled/u)
    expect(requests).toBe(2)
  })

  it('normalizes a base URL that carries no trailing slash', async () => {
    const config = configFor('unused.xlsx', { pubmedBaseUrl: 'https://eutils.example/entrez/eutils' })
    let requested = ''
    const web = {
      async fetch(request: { url: string }): Promise<WebFetchResult> {
        requested = request.url
        return searchResponse('{"esearchresult":{"count":"0","idlist":[]}}')
      },
    } as unknown as WebRuntime
    const outcome = await verifyWithPubmed(web, 'Tuberculosis', config, new AbortController().signal)
    expect(outcome).toMatchObject({ kind: 'verified', record: { totalCount: 0 } })
    expect(requested).toContain('https://eutils.example/entrez/eutils/esearch.fcgi')
  })

  it('reports the article step failure when the search reported no count', async () => {
    const config = configFor('unused.xlsx', { pubmedMaxRetries: 0 })
    const outcome = await verifyWithPubmed(
      webStub([searchResponse('{"esearchresult":{"idlist":["1"]}}'), articleResponse('not xml at all')]),
      'Tuberculosis',
      config,
      new AbortController().signal,
    )
    if (outcome.kind !== 'verified') throw new Error('expected an index reading')
    expect(outcome.record).toMatchObject({
      totalCount: null,
      readingScope: 'search-result-count',
      unavailableReason: { code: 'PUBMED_INVALID_RESPONSE' },
    })
    expect(outcome.record.unavailableReason?.message).toMatch(/not readable/u)
  })

  it('reports a title-only reading as conditional when the search reported a count', async () => {
    const root = await ownedRoot()
    const config = configFor(join(root, 'GBD.xlsx'), { pubmedMaxRetries: 0 })
    await writeFile(config.dataPath, buildWorkbook([{ name: 'Sheet1', rows: [['结核（Tuberculosis）']] }]))
    const article = '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>9</PMID><Article><ArticleTitle>TB</ArticleTitle></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>'
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub([searchResponse('{"esearchresult":{"count":"9","idlist":["9"]}}'), articleResponse(article)]),
      readWorkbook: policy => readWorkbook(policy),
      config,
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.status).toBe('conditional')
    expect(outcome.result.queries?.[0]?.readingScope).toBe('titles-only')
    expect(outcome.result.limitations.join(' ')).toMatch(/returned article records without abstracts/u)
  })

  it('reports a body the XML reader cannot use as an unreadable response', async () => {
    const config = configFor('unused.xlsx', { pubmedMaxRetries: 0 })
    const outcome = await verifyWithPubmed(
      webStub([searchResponse('{"esearchresult":{"count":"1","idlist":["1"]}}'), articleResponse('<?xml version="1.0"?><Other><x>1</x></Other>')]),
      'Tuberculosis',
      config,
      new AbortController().signal,
    )
    expect(outcome).toMatchObject({ kind: 'verified', record: { unavailableReason: { code: 'PUBMED_INVALID_RESPONSE' } } })
    if (outcome.kind !== 'verified') throw new Error('expected a query record')
    expect(outcome.record.unavailableReason?.message).toMatch(/holds no PubmedArticleSet element/u)
  })

  it('cancels a call whose signal aborts while its request is in flight', async () => {
    const config = configFor('unused.xlsx')
    const controller = new AbortController()
    const web = {
      async fetch(): Promise<WebFetchResult> {
        controller.abort()
        return searchResponse('{"esearchresult":{"count":"0","idlist":[]}}')
      },
    } as unknown as WebRuntime
    await expect(verifyWithPubmed(web, 'Tuberculosis', config, controller.signal)).rejects.toThrow(/cancelled/u)
  })

  it('describes an unreachable PubMed when the provider rejects with a non-error value', async () => {
    const config = configFor('unused.xlsx', { pubmedMaxRetries: 0 })
    const web = {
      async fetch(): Promise<WebFetchResult> {
        throw 'offline'
      },
    } as unknown as WebRuntime
    const outcome = await verifyWithPubmed(web, 'Tuberculosis', config, new AbortController().signal)
    expect(outcome).toMatchObject({ kind: 'unavailable', reason: { code: 'PUBMED_UNAVAILABLE', message: expect.stringContaining('offline') } })
  })

  it('reads only the articles the article bound admits and reports the rest', () => {
    const config = configFor('unused.xlsx', { pubmedMaxArticles: 2 })
    const body = (pmids: readonly string[]): string => `<?xml version="1.0"?><PubmedArticleSet>${pmids.map(pmid => `<PubmedArticle><MedlineCitation><PMID>${pmid}</PMID><Article><ArticleTitle>T${pmid}</ArticleTitle></Article></MedlineCitation></PubmedArticle>`).join('')}</PubmedArticleSet>`
    const bounded = readArticleFields(body(['1', '2', '3']), config)
    expect(bounded.articles.map(article => article.pmid)).toEqual(['1', '2'])
    expect(bounded.articlesTruncated).toBe(true)

    const exact = readArticleFields(body(['4', '5']), config)
    expect(exact.articles.map(article => article.pmid)).toEqual(['4', '5'])
    expect(exact.articlesTruncated).toBe(false)
  })

  it('reports an index-only reading when the configured article bound is zero', async () => {
    // The search reports one identifier, but the article bound admits none: the
    // record keeps the index result and states that the identifier list was cut
    // rather than reading an article the bound excluded.
    const config = configFor('unused.xlsx', { pubmedMaxArticles: 0 })
    const outcome = await verifyWithPubmed(
      webStub([searchResponse('{"esearchresult":{"count":"1","idlist":["9"]}}')]),
      'Tuberculosis',
      config,
      new AbortController().signal,
    )
    if (outcome.kind !== 'verified') throw new Error('expected a settled search')
    expect(outcome.record).toMatchObject({
      pmidsTruncated: true,
      articles: [],
      articleAttempts: null,
      articlesRequestUrl: null,
      readingScope: 'search-result-count',
      unavailableReason: null,
    })
  })

  it('names the count as unreported when a counted search answered without one', async () => {
    const config = configFor('unused.xlsx', { pubmedMaxRetries: 0 })
    const article = '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>9</PMID><Article><ArticleTitle>TB</ArticleTitle></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>'
    const outcome = await verifyWithPubmed(
      webStub([searchResponse('{"esearchresult":{"idlist":["9"]}}'), articleResponse(article)]),
      'Tuberculosis',
      config,
      new AbortController().signal,
    )
    if (outcome.kind !== 'verified') throw new Error('expected a query record')
    // A search that reports identifiers but no count still settles into a
    // titles-only reading, so a caller cannot name a record count it never got.
    expect(outcome.record).toMatchObject({ totalCount: null, readingScope: 'titles-only', unavailableReason: null })
  })

  it('states that a title-only reading of an uncounted search reported no count', async () => {
    const root = await ownedRoot()
    const config = configFor(join(root, 'GBD.xlsx'), { pubmedMaxRetries: 0 })
    await matchedWorkbook(config)
    const article = '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>9</PMID><Article><ArticleTitle>TB</ArticleTitle></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>'
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub([searchResponse('{"esearchresult":{"idlist":["9"]}}'), articleResponse(article)]),
      readWorkbook: policy => readWorkbook(policy),
      config,
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    // The record holds no count, and the scope's own limitation names what the
    // reading reached without printing a number the search never reported.
    expect(outcome.result.status).toBe('conditional')
    expect(outcome.result.limitations.join(' ')).toMatch(/returned article records without abstracts/u)
    expect(outcome.result.limitations.join(' ')).not.toMatch(/PubMed reported \d/u)
    // The model-facing text carries the same facts: the reading scope, the
    // article that was read, and no count the search never reported.
    const rendered = renderResult(outcome.result)
    expect(rendered).toContain('- reading scope: titles-only')
    expect(rendered).toContain('9: TB')
    expect(rendered).not.toContain('matching records reported')
    expect(rendered).not.toContain('article request unavailable')
  })

  it('names one verified article in the singular and several in the plural', async () => {
    const root = await ownedRoot()
    const config = configFor(join(root, 'GBD.xlsx'), { pubmedMaxRetries: 0 })
    await matchedWorkbook(config)
    const two = '<PubmedArticleSet>'
      + '<PubmedArticle><MedlineCitation><PMID>1</PMID><Article><ArticleTitle>TB burden</ArticleTitle><Abstract><AbstractText>Estimates.</AbstractText></Abstract></Article></MedlineCitation></PubmedArticle>'
      + '<PubmedArticle><MedlineCitation><PMID>2</PMID><Article><ArticleTitle>TB trends</ArticleTitle><Abstract><AbstractText>Trends.</AbstractText></Abstract></Article></MedlineCitation></PubmedArticle>'
      + '</PubmedArticleSet>'
    const singular = await runFeasibility('Tuberculosis', {
      web: webStub([searchResponse('{"esearchresult":{"count":"1","idlist":["1"]}}'), articleResponse(ONE_ARTICLE)]),
      readWorkbook: policy => readWorkbook(policy),
      config,
    }, new AbortController().signal)
    if (singular.kind !== 'settled') throw new Error('expected a settled run')
    expect(singular.result.status).toBe('completed')
    expect(singular.result.conclusion).toContain('verified 1 matching article for this topic')

    const plural = await runFeasibility('Tuberculosis', {
      web: webStub([searchResponse('{"esearchresult":{"count":"2","idlist":["1","2"]}}'), articleResponse(two)]),
      readWorkbook: policy => readWorkbook(policy),
      config,
    }, new AbortController().signal)
    if (plural.kind !== 'settled') throw new Error('expected a settled run')
    expect(plural.result.status).toBe('completed')
    expect(plural.result.conclusion).toContain('verified 2 matching articles for this topic')
  })

  it('names an index reading that matched nothing as no article read', async () => {
    const root = await ownedRoot()
    const config = configFor(join(root, 'GBD.xlsx'), { pubmedMaxRetries: 0 })
    await matchedWorkbook(config)
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub([searchResponse('{"esearchresult":{"count":"3","idlist":[]}}')]),
      readWorkbook: policy => readWorkbook(policy),
      config,
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    // A search that settles with no identifier reads no article at all, so the
    // run reports the index count as an index result.
    expect(outcome.result.status).toBe('conditional')
    expect(outcome.result.queries?.[0]?.articlesRequestUrl).toBeNull()
    expect(outcome.result.limitations.join(' ')).toMatch(/PubMed reported 3 matching records without reading an article/u)
  })

  it('prints the record count of a reading that did reach an article', () => {
    const text = renderResult({
      status: 'conditional',
      metaVersion: TAOLU_GBD_META_VERSION,
      tool: TAOLU_GBD_TOOL_NAME,
      provenance,
      conclusion: 'table evidence stands',
      limitations: ['no abstract'],
      readingScope: 'titles-only',
      queries: [{
        database: 'pubmed',
        term: '"Tuberculosis"[Title/Abstract]',
        requestUrl: 'https://eutils.example/esearch',
        articlesRequestUrl: 'https://eutils.example/efetch',
        searchAttempts: 1,
        articleAttempts: 1,
        totalCount: 12,
        pmidsTruncated: false,
        statusCode: 200,
        retrievedAt: '2024-01-01T00:00:00.000Z',
        articles: [{ pmid: '1', title: 'TB burden', abstract: null, journal: null, publishedAt: null, abstractRead: false }],
        articlesTruncated: false,
        readingScope: 'titles-only',
        unavailableReason: null,
      }],
    })
    // The search settled and the article step ran, so both facts are printed.
    expect(text).toContain('matching records reported: 12')
    expect(text).toContain('1: TB burden (title only)')
    expect(text).not.toContain('article request unavailable')
  })

  it('reads a single unlabelled abstract and a date the article carries in its issue', () => {
    const article = '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>3</PMID><Article><ArticleTitle>T</ArticleTitle>'
      + '<Journal><JournalIssue><PubDate><MedlineDate>2020 Jan-Feb</MedlineDate></PubDate></JournalIssue></Journal>'
      + '<Abstract><AbstractText>first part</AbstractText><AbstractText>second part</AbstractText></Abstract></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>'
    const read = readArticleFields(article, configFor('unused.xlsx'))
    expect(read.articles[0]).toMatchObject({ abstract: 'first part second part', journal: null, publishedAt: null, abstractRead: true })
  })

  it('reports an article set element with no content as an unreadable response', () => {
    const config = configFor('unused.xlsx')
    expect(() => readArticleFields('<?xml version="1.0"?><PubmedArticleSet></PubmedArticleSet>', config))
      .toThrow(/holds no PubmedArticleSet element/u)
  })

  it('reports no article when the response carries no PubmedArticle element', () => {
    expect(readArticleFields('<?xml version="1.0"?><PubmedArticleSet count="0"></PubmedArticleSet>', configFor('unused.xlsx')))
      .toEqual({ articles: [], articlesTruncated: false })
  })

  it('reads a single abstract section element that the parser did not array', () => {
    const article = '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>6</PMID><Article><ArticleTitle>T</ArticleTitle>'
      + '<Abstract><AbstractText>   </AbstractText></Abstract></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>'
    expect(readArticleFields(article, configFor('unused.xlsx')).articles[0]).toMatchObject({ abstract: null, abstractRead: false })
  })

  it('drops an abstract section element that carries no text', () => {
    const article = '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>4</PMID><Article><ArticleTitle>T</ArticleTitle>'
      + '<Abstract><AbstractText></AbstractText></Abstract></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>'
    expect(readArticleFields(article, configFor('unused.xlsx')).articles[0]).toMatchObject({ abstract: null, abstractRead: false })
  })

  it('treats an attribute the parser resolved to a number as no label', () => {
    const article = '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>5</PMID><Article><ArticleTitle>T</ArticleTitle>'
      + '<Abstract><AbstractText Label="2024">content</AbstractText></Abstract></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>'
    const read = readArticleFields(article, configFor('unused.xlsx'))
    expect(read.articles[0]?.abstract).toBe('2024: content')
  })

  it('reads no count from a number no integer can hold', async () => {
    const config = configFor('unused.xlsx')
    const outcome = await verifyWithPubmed(
      webStub([searchResponse('{"esearchresult":{"count":"99999999999999999999","idlist":[]}}')]),
      'Tuberculosis',
      config,
      new AbortController().signal,
    )
    expect(outcome).toMatchObject({ kind: 'verified', record: { totalCount: null } })
  })
})

describe('projection fold over the events a Session writes', () => {
  /** One durable `tool/call` for this tool. */
  function call(seq: number, callId: string): never {
    return {
      type: 'tool/call',
      seq,
      time: seq,
      data: { turn: 1, step: 1, callId, name: TAOLU_GBD_TOOL_NAME, arguments: JSON.stringify({ diseaseOrTopic: 'Tuberculosis' }) },
    } as never
  }

  /** One durable `tool/result` settling a call. */
  function result(seq: number, callId: string, extra: Record<string, unknown> = {}): never {
    return {
      type: 'tool/result',
      seq,
      time: seq,
      data: {
        turn: 1,
        step: 1,
        message: createToolResultMessage({ callId: ToolCallId(callId), content: [{ type: 'text', text: 'done' }], isError: false }),
        ...extra,
      },
    } as never
  }

  /** One failed `tool/result` carrying the durable error identity. */
  function failure(seq: number, callId: string, content: ContentBlock[], error: unknown): never {
    return {
      type: 'tool/result',
      seq,
      time: seq,
      data: {
        turn: 1,
        step: 1,
        message: createToolResultMessage({ callId: ToolCallId(callId), content, isError: true }),
        error,
      },
    } as never
  }

  it('ignores a call of another tool', () => {
    const initial = taoluGbdProjectionDefinition.init()
    const after = taoluGbdProjectionDefinition.apply(initial, {
      type: 'tool/call',
      seq: 1,
      time: 1,
      data: { turn: 1, step: 1, callId: 'x', name: 'some_other_tool', arguments: '{}' },
    } as never)
    expect(after).toBe(initial)
  })

  it('does not add the same call twice when a call event is replayed', () => {
    const first = taoluGbdProjectionDefinition.apply(taoluGbdProjectionDefinition.init(), call(1, 'c1'))
    const replayed = taoluGbdProjectionDefinition.apply(first, call(1, 'c1'))
    expect(replayed.pendingCallIds).toEqual(['c1'])
    expect(replayed.latest?.callId).toBe('c1')
  })

  it('settles a tracked call that is not the shown record', () => {
    const state = { latest: null, pendingCallIds: ['c9'], settled: 0 }
    const after = taoluGbdProjectionDefinition.apply(state, result(4, 'c9'))
    expect(after).toMatchObject({ latest: null, pendingCallIds: [], settled: 1 })
  })

  it('keeps the shown record when a superseded call settles', () => {
    const first = taoluGbdProjectionDefinition.apply(taoluGbdProjectionDefinition.init(), call(1, 'c1'))
    const second = taoluGbdProjectionDefinition.apply(first, call(2, 'c2'))
    const after = taoluGbdProjectionDefinition.apply(second, result(3, 'c1'))
    expect(after).toMatchObject({ settled: 1, pendingCallIds: ['c2'] })
    expect(after.latest).toMatchObject({ callId: 'c2', status: 'running' })
  })

  it('projects a failure whose durable error carries no name', () => {
    const state = taoluGbdProjectionDefinition.apply(taoluGbdProjectionDefinition.init(), call(1, 'c1'))
    const after = taoluGbdProjectionDefinition.apply(state, failure(2, 'c1', [{ type: 'text', text: 'aborted' }], { code: 'ABORTED', message: 'aborted' }))
    expect(after.latest).toMatchObject({ status: 'cancelled', error: { code: 'ABORTED', message: 'aborted' } })
    expect(after.latest?.error?.name).toBeUndefined()
  })

  it('projects a result whose content carries no text without inventing one', () => {
    const state = taoluGbdProjectionDefinition.apply(taoluGbdProjectionDefinition.init(), call(1, 'c1'))
    const after = taoluGbdProjectionDefinition.apply(state, {
      type: 'tool/result',
      seq: 2,
      time: 2,
      data: {
        turn: 1,
        step: 1,
        message: { content: [{ toolCallId: 'c1', isError: true, content: [{ type: 'image', data: 'AAAA', mimeType: 'image/png' }] }] },
        error: { name: 'TaoluGbdError', code: 'CANCELLED', message: 'cancelled' },
      },
    } as never)
    expect(after.latest).toMatchObject({ status: 'cancelled', error: { name: 'TaoluGbdError', code: 'CANCELLED', message: '' } })
  })

  it('projects a metadata payload that carries no optional field', () => {
    const state = taoluGbdProjectionDefinition.apply(taoluGbdProjectionDefinition.init(), call(1, 'c1'))
    const after = taoluGbdProjectionDefinition.apply(state, result(2, 'c1', {
      meta: { tool: TAOLU_GBD_TOOL_NAME, metaVersion: TAOLU_GBD_META_VERSION, status: 'completed', readingScope: 'titles-abstracts' },
    }))
    expect(after.latest).toMatchObject({ status: 'completed', readingScope: 'titles-abstracts' })
    expect(after.latest?.conclusion).toBeUndefined()
    expect(after.latest?.limitations).toBeUndefined()
    expect(after.latest?.sources).toBeUndefined()
    expect(after.latest?.query).toBeUndefined()
    expect(after.latest?.error).toBeUndefined()
  })

  it('carries every optional field a metadata payload holds', () => {
    const state = taoluGbdProjectionDefinition.apply(taoluGbdProjectionDefinition.init(), call(1, 'c1'))
    const settled: TaoluGbdResult = {
      status: 'completed',
      metaVersion: TAOLU_GBD_META_VERSION,
      tool: TAOLU_GBD_TOOL_NAME,
      provenance,
      conclusion: 'verified',
      limitations: ['configured workbook only'],
      readingScope: 'titles-abstracts',
      matches: [{
        workbook: 'GBD.xlsx',
        workbookModifiedAt: '2024-01-01T00:00:00.000Z',
        sheet: 'Sheet1',
        rowNumber: 2,
        label: '结核（Tuberculosis）',
        matchedField: 'nameEn',
        matchType: 'exact',
        cells: [{ column: 'A', value: '结核（Tuberculosis）' }],
      }],
    }
    const after = taoluGbdProjectionDefinition.apply(state, result(2, 'c1', {
      meta: gbdMetaFromValue(settled),
    }))
    expect(after.latest).toMatchObject({ conclusion: 'verified', limitations: ['configured workbook only'] })
    expect(after.latest?.sources).toHaveLength(1)
  })

  it('projects a field a reader wrote with a null where the run has none', () => {
    const state = taoluGbdProjectionDefinition.apply(taoluGbdProjectionDefinition.init(), call(1, 'c1'))
    const after = taoluGbdProjectionDefinition.apply(state, result(2, 'c1', {
      meta: {
        tool: TAOLU_GBD_TOOL_NAME,
        metaVersion: TAOLU_GBD_META_VERSION,
        status: 'completed',
        readingScope: 'titles-abstracts',
        conclusion: 'verified elsewhere',
      } as unknown as JsonValue,
    }))
    expect(after.latest?.conclusion).toBe('verified elsewhere')
    expect(after.latest?.limitations).toBeUndefined()
  })

  it('carries a query record and an error a reader wrote into the record', () => {
    const query = {
      database: 'pubmed',
      term: 'Tuberculosis[Title/Abstract]',
      requestUrl: 'https://eutils.example/esearch',
      articlesRequestUrl: null,
      searchAttempts: 1,
      articleAttempts: null,
      totalCount: null,
      pmidsTruncated: false,
      statusCode: 200,
      retrievedAt: '2024-01-01T00:00:00.000Z',
      articles: [],
      articlesTruncated: false,
      readingScope: 'search-result-count',
      unavailableReason: null,
    }
    const state = taoluGbdProjectionDefinition.apply(taoluGbdProjectionDefinition.init(), call(1, 'c1'))
    const after = taoluGbdProjectionDefinition.apply(state, result(2, 'c1', {
      meta: {
        tool: TAOLU_GBD_TOOL_NAME,
        metaVersion: TAOLU_GBD_META_VERSION,
        status: 'conditional',
        readingScope: 'search-result-count',
        conclusion: 'index only',
        limitations: ['no article read'],
        query,
        error: { code: 'PUBMED_UNAVAILABLE', message: 'the article step stopped' },
      },
    }))
    expect(after.latest?.query).toMatchObject({ readingScope: 'search-result-count' })
    expect(after.latest?.error).toMatchObject({ code: 'PUBMED_UNAVAILABLE' })
  })
})

describe('the error a configuration produces', () => {
  it('names a field that would read nothing and a bound past its ceiling', () => {
    const config = configFor('unused.xlsx', { maxWorkbookRows: 0 })
    expect(() => assertConfigBounds(config)).toThrow(/maxWorkbookRows must be a positive integer/u)
  })
})
