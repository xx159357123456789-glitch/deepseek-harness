/**
 * Behavior of the route-screening run: PubMed query construction, the bounded
 * esearch/efetch read, the per-rule green/yellow/red verdicts, the red-line
 * draft refusal, and the per-route honest failures.
 *
 * PubMed is a stub `ctx.web` runtime that records the request URLs it was asked
 * for and replays canned esearch/efetch responses; no spec touches the network.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { WebFetchResult, WebRuntime } from '@deepseek-ai/dsh-web'
import { ROUTE_IDS } from '@deepseek-ai/dsh-research-rules'
import { assertConfigBounds, CONFIG_CEILINGS } from '../src/config.ts'
import { TAOLU_ROUTE_SCREENING_META_VERSION, TAOLU_ROUTE_SCREENING_TOOL_NAME } from '../src/constants.ts'
import { fetchRequestUrl, readArticlesBody, readRouteEvidence, readSearchBody, routeSearchExpression, searchRequestUrl } from '../src/pubmed.ts'
import { resolveRouteIds, runScreening, type RunScreeningDeps } from '../src/screening.ts'
import { applyTaoluRouteScreeningTool, presentRouteScreeningCall, presentRouteScreeningResult, renderResult } from '../src/tool.ts'
import type { TaoluRouteScreeningConfig, TaoluRouteScreeningResult } from '../src/types.ts'

const contexts: Context[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(async ctx => ctx.fiber.dispose()))
})

/** A validated configuration over the stub PubMed endpoint. */
function configFor(overrides: Partial<TaoluRouteScreeningConfig> = {}): TaoluRouteScreeningConfig {
  return {
    maxQueryChars: 200,
    maxDraftChars: 4000,
    pubmedBaseUrl: 'https://eutils.example/entrez/eutils/',
    pubmedRequestTimeoutMs: 1000,
    pubmedMaxArticles: 5,
    pubmedMaxTitleChars: 200,
    pubmedMaxAbstractChars: 400,
    pubmedMaxResponseChars: 100_000,
    ...overrides,
  }
}

/** One recorded fetch, so a spec can assert the exact request URL. */
interface Recorded {
  url: string
  signal: AbortSignal | undefined
}

/** One stubbed reply: a result, a transport failure, or a request that never answers. */
type Reply = WebFetchResult | 'reject' | 'hang'

/**
 * A `ctx.web` stub whose responses come from the request URL.
 * @param respond - maps one request URL to its reply.
 * @param recorded - sink for the request URLs the reader issued.
 * @returns the runtime the reader fetches through.
 */
function webStub(respond: (url: string) => Reply, recorded: Recorded[] = []): WebRuntime {
  return {
    fetch(request: { url: string }, signal?: AbortSignal): Promise<WebFetchResult> {
      recorded.push({ url: request.url, signal })
      const reply = respond(request.url)
      if (reply === 'reject') return Promise.reject(new Error('network down'))
      if (reply === 'hang') {
        return new Promise((_, reject) => {
          signal?.addEventListener('abort', () => { reject(new Error('request aborted')) })
        })
      }
      return Promise.resolve(reply)
    },
  } as unknown as WebRuntime
}

/** One successful `esearch` response carrying the given identifiers. */
function searchResponse(pmids: readonly string[], count: number | string): WebFetchResult {
  return {
    url: 'https://eutils.example/entrez/eutils/esearch.fcgi',
    statusCode: 200,
    truncated: false,
    body: { kind: 'text', content: JSON.stringify({ esearchresult: { count, idlist: [...pmids] } }) },
  }
}

/** One successful `efetch` response carrying the given articles. */
function fetchResponse(articles: readonly { pmid: string; title: string; abstract?: string }[]): WebFetchResult {
  const body = '<?xml version="1.0" ?><PubmedArticleSet>'
    + articles.map(article => `<PubmedArticle><MedlineCitation><PMID>${article.pmid}</PMID><Article>`
      + `<ArticleTitle>${article.title}</ArticleTitle>`
      + (article.abstract === undefined ? '' : `<Abstract><AbstractText>${article.abstract}</AbstractText></Abstract>`)
      + '</Article></MedlineCitation></PubmedArticle>').join('')
    + '</PubmedArticleSet>'
  return { url: 'https://eutils.example/entrez/eutils/efetch.fcgi', statusCode: 200, truncated: false, body: { kind: 'text', content: body } }
}

/** A response with one HTTP status and no body. */
function statusResponse(statusCode: number): WebFetchResult {
  return { url: 'https://eutils.example/', statusCode, truncated: false, body: { kind: 'text', content: '' } }
}

/** The three breast-cancer GBD articles the acceptance scenario reads. */
const GBD_ARTICLES = [
  { pmid: '38000001', title: 'GBD 2021 breast cancer burden estimates', abstract: 'We used GBD data to estimate the breast cancer burden.' },
  { pmid: '38000002', title: 'Breast cancer mortality in the Global Burden of Disease study', abstract: 'Based on GBD 2021, breast cancer deaths were analysed.' },
  { pmid: '38000003', title: 'Breast cancer incidence trends from GBD', abstract: 'Incidence was derived from GBD records for breast cancer.' },
] as const

/** A stub that answers the breast-cancer GBD search and article requests. */
function gbdWeb(recorded: Recorded[] = []): WebRuntime {
  return webStub(url => url.includes('esearch.fcgi')
    ? searchResponse(GBD_ARTICLES.map(article => article.pmid), 3)
    : fetchResponse(GBD_ARTICLES), recorded)
}

/** One deps bundle over the given stub. */
function depsFor(web: WebRuntime, overrides: Partial<TaoluRouteScreeningConfig> = {}): RunScreeningDeps {
  return { web, config: configFor(overrides) }
}

/** The settled result of one breast-cancer GBD screening run, or a test failure. */
async function settledGbd(
  overrides: Partial<TaoluRouteScreeningConfig> = {},
): Promise<{ result: TaoluRouteScreeningResult; recorded: Recorded[] }> {
  const recorded: Recorded[] = []
  const outcome = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd'] }, depsFor(gbdWeb(recorded), overrides), new AbortController().signal)
  if (outcome.kind !== 'settled') throw new Error(`expected a settled run, got ${outcome.kind}`)
  return { result: outcome.result, recorded }
}

/** Narrow one entry to its screened arm, or fail the test. */
function screenedOf(
  result: TaoluRouteScreeningResult,
  routeId: string,
): Extract<TaoluRouteScreeningResult['routes'][number], { status: 'green' | 'yellow' | 'red' }> {
  const entry = result.routes.find(route => route.routeId === routeId)
  if (entry === undefined || entry.status === 'failed') throw new Error(`expected a screened entry for ${routeId}`)
  return entry
}

describe('query construction', () => {
  it('joins the disease query and the route evidence query under one field scope', () => {
    expect(routeSearchExpression('breast cancer', 'GBD')).toBe('(breast cancer)[Title/Abstract] AND (GBD)[Title/Abstract]')
    expect(routeSearchExpression('"breast cancer" OR "breast carcinoma"', 'Mendelian randomization'))
      .toBe('("breast cancer" OR "breast carcinoma")[Title/Abstract] AND (Mendelian randomization)[Title/Abstract]')
  })

  it('leaves the disease query as the whole expression when the route declares no evidence query', () => {
    expect(routeSearchExpression('breast cancer', '')).toBe('(breast cancer)[Title/Abstract]')
  })
})

describe('response readers', () => {
  it('reads the search count and the bounded identifier list', () => {
    expect(readSearchBody(JSON.stringify({ esearchresult: { count: '7', idlist: ['1', '2'] } }), configFor())).toEqual({ count: 7, pmids: ['1', '2'] })
    expect(readSearchBody(JSON.stringify({ esearchresult: { count: 9, idlist: ['1', 2, '', '3'] } }), configFor())).toEqual({ count: 9, pmids: ['1', '3'] })
    expect(readSearchBody(JSON.stringify({ esearchresult: { count: '7', idlist: ['1', '2', '3', '4'] } }), configFor({ pubmedMaxArticles: 2 }))).toEqual({ count: 7, pmids: ['1', '2'] })
    expect(readSearchBody(JSON.stringify({ esearchresult: { count: '0' } }), configFor())).toEqual({ count: 0, pmids: [] })
  })

  it('rejects a search body that is not a counted PubMed result', () => {
    expect(() => readSearchBody('not json', configFor())).toThrow(/not JSON/u)
    expect(() => readSearchBody('[1]', configFor())).toThrow(/not a JSON object/u)
    expect(() => readSearchBody('{}', configFor())).toThrow(/esearchresult/u)
    expect(() => readSearchBody(JSON.stringify({ esearchresult: { idlist: [] } }), configFor())).toThrow(/count/u)
    // A count must be a safe non-negative integer, as a number or a decimal string.
    expect(() => readSearchBody(JSON.stringify({ esearchresult: { count: 1.5, idlist: [] } }), configFor())).toThrow(/count/u)
    expect(() => readSearchBody(JSON.stringify({ esearchresult: { count: '1.5', idlist: [] } }), configFor())).toThrow(/count/u)
    expect(() => readSearchBody(JSON.stringify({ esearchresult: { count: '99999999999999999999999', idlist: [] } }), configFor())).toThrow(/count/u)
  })

  it('joins request paths onto a base URL with or without a trailing slash', () => {
    const withSlash = searchRequestUrl(configFor(), '(x)[Title/Abstract]')
    const noSlash = searchRequestUrl(configFor({ pubmedBaseUrl: 'https://eutils.example/entrez/eutils' }), '(x)[Title/Abstract]')
    expect(noSlash).toBe(withSlash)
    expect(withSlash).toContain('esearch.fcgi?')
    const fetch = fetchRequestUrl(configFor({ pubmedBaseUrl: 'https://eutils.example/entrez/eutils' }), ['1', '2'])
    expect(fetch).toContain('efetch.fcgi?')
    expect(new URL(fetch).searchParams.get('id')).toBe('1,2')
  })

  it('classifies a provider failure that is not an Error', async () => {
    // A provider may fail with anything; the reader still owes a stable code.
    // The synchronous throw stands in for one (tests deliberately exercise
    // non-Error throws; the spec-lane override allows them).
    const web = {
      fetch(): Promise<WebFetchResult> {
        throw 'raw failure'
      },
    } as unknown as WebRuntime
    const outcome = await readRouteEvidence(web, '(x)[Title/Abstract]', configFor(), new AbortController().signal)
    if (outcome.kind !== 'unavailable') throw new Error('expected an unavailable outcome')
    expect(outcome.failure.code).toBe('PUBMED_UNAVAILABLE')
    expect(outcome.failure.message).toContain('raw failure')
  })

  it('reads bounded articles, decoding entities and keeping section labels', () => {
    const body = '<?xml version="1.0" ?><PubmedArticleSet>'
      + '<PubmedArticle><MedlineCitation><PMID> 38000001 </PMID><Article>'
      + '<ArticleTitle>GBD &amp; breast <i>cancer</i> &#8212; a&#x2014;z &quot;q&quot; &apos;s&apos; &#x110000;</ArticleTitle>'
      + '<Abstract><AbstractText Label="BACKGROUND">We used GBD data.</AbstractText><AbstractText>Results &lt;here&gt;.</AbstractText><AbstractText Label="">Plain section.</AbstractText><AbstractText>   </AbstractText></Abstract>'
      + '</Article></MedlineCitation></PubmedArticle>'
      + '<PubmedArticle><MedlineCitation><PMID>38000002</PMID><Article>'
      + '<ArticleTitle>Title only record</ArticleTitle>'
      + '</Article></MedlineCitation></PubmedArticle>'
      + '<PubmedArticle><MedlineCitation><Article><ArticleTitle>No pmid record</ArticleTitle></Article></MedlineCitation></PubmedArticle>'
      + '<PubmedArticle><MedlineCitation><PMID>38000004</PMID><Article></Article></MedlineCitation></PubmedArticle>'
      + '<PubmedArticle><MedlineCitation><PMID>   </PMID><Article><ArticleTitle>Whitespace pmid record</ArticleTitle></Article></MedlineCitation></PubmedArticle>'
      + '</PubmedArticleSet>'
    const articles = readArticlesBody(body, configFor())
    // A character reference beyond the Unicode range stays raw rather than
    // failing the read; the whitespace-only section and the unretainable
    // records drop out.
    expect(articles).toEqual([
      { pmid: '38000001', title: 'GBD & breast cancer — a—z "q" \'s\' &#x110000;', abstract: 'BACKGROUND: We used GBD data. Results <here>. Plain section.' },
      { pmid: '38000002', title: 'Title only record', abstract: '' },
    ])
  })

  it('cuts retained fields at the configured character bounds', () => {
    const body = '<?xml version="1.0" ?><PubmedArticleSet>'
      + '<PubmedArticle><MedlineCitation><PMID>38000001</PMID><Article>'
      + `<ArticleTitle>${'t'.repeat(50)}</ArticleTitle>`
      + `<Abstract><AbstractText>${'a'.repeat(50)}</AbstractText></Abstract>`
      + '</Article></MedlineCitation></PubmedArticle></PubmedArticleSet>'
    const articles = readArticlesBody(body, configFor({ pubmedMaxTitleChars: 10, pubmedMaxAbstractChars: 12 }))
    expect(articles[0]?.title).toBe('t'.repeat(10))
    expect(articles[0]?.abstract).toBe('a'.repeat(12))
  })

  it('rejects a body that is not a PubMed article set', () => {
    expect(() => readArticlesBody('<html>error page</html>', configFor())).toThrow(/PubmedArticleSet/u)
  })
})

describe('the screening verdicts', () => {
  it('screens breast cancer on the gbd route green with the evidence PMIDs', async () => {
    const { result, recorded } = await settledGbd()
    expect(result).toMatchObject({
      status: 'completed',
      metaVersion: TAOLU_ROUTE_SCREENING_META_VERSION,
      tool: TAOLU_ROUTE_SCREENING_TOOL_NAME,
      diseaseQuery: 'breast cancer',
    })
    expect(result.screenedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u)
    const entry = screenedOf(result, 'gbd')
    expect(entry).toMatchObject({ routeName: 'GBD', status: 'green', count: 3 })
    expect(entry.reason).toContain('检索到直接相关文献')
    expect(entry.evidencePmids).toEqual(['38000001', '38000002', '38000003'])
    expect(entry.searchTerm).toBe('(breast cancer)[Title/Abstract] AND (GBD)[Title/Abstract]')
    expect(entry.retrievedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/u)

    // The trace: one esearch for the count and identifiers, one efetch for the bounded articles.
    expect(recorded).toHaveLength(2)
    const search = new URL(recorded[0]!.url)
    expect(search.pathname).toContain('esearch.fcgi')
    expect(search.searchParams.get('db')).toBe('pubmed')
    expect(search.searchParams.get('term')).toBe('(breast cancer)[Title/Abstract] AND (GBD)[Title/Abstract]')
    expect(search.searchParams.get('retmode')).toBe('json')
    expect(search.searchParams.get('retmax')).toBe('5')
    const fetch = new URL(recorded[1]!.url)
    expect(fetch.pathname).toContain('efetch.fcgi')
    expect(fetch.searchParams.get('id')).toBe('38000001,38000002,38000003')
    expect(fetch.searchParams.get('rettype')).toBe('abstract')
    expect(fetch.searchParams.get('retmode')).toBe('xml')
  })

  it('distinguishes a settled zero-hit search from a failure: gbd with count 0 is red, and no article request is issued', async () => {
    const recorded: Recorded[] = []
    const web = webStub(() => searchResponse([], 0), recorded)
    const outcome = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd'] }, depsFor(web), new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    const entry = screenedOf(outcome.result, 'gbd')
    expect(entry.status).toBe('red')
    expect(entry.reason).toContain('未检索到直接相关文献凭证')
    expect(entry.count).toBe(0)
    expect(entry.evidencePmids).toEqual([])
    expect(recorded).toHaveLength(1)
  })

  it('applies the direct-literature threshold to the mr route', async () => {
    const run = async (pmids: readonly string[], count: number): Promise<TaoluRouteScreeningResult> => {
      const web = webStub(url => url.includes('esearch.fcgi')
        ? searchResponse(pmids, count)
        : fetchResponse(pmids.map(pmid => ({ pmid, title: 'Mendelian randomization of breast cancer', abstract: 'A Mendelian randomization study.' }))))
      const outcome = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['mr'] }, depsFor(web), new AbortController().signal)
      if (outcome.kind !== 'settled') throw new Error('expected a settled run')
      return outcome.result
    }
    const green = screenedOf(await run(['38100001', '38100002', '38100003'], 3), 'mr')
    expect(green.status).toBe('green')
    expect(green.reason).toContain('达到 3 篇')
    const yellow = screenedOf(await run(['38100001', '38100002'], 2), 'mr')
    expect(yellow.status).toBe('yellow')
    expect(yellow.reason).toContain('仅检索到 2 篇')
    const red = screenedOf(await run([], 0), 'mr')
    expect(red.status).toBe('red')
  })

  it('applies the volume threshold to the bibliometric route, whose catalog entry declares no evidence query', async () => {
    const recorded: Recorded[] = []
    const web = webStub(url => url.includes('esearch.fcgi')
      ? searchResponse(['38200001'], 350)
      : fetchResponse([{ pmid: '38200001', title: 'A breast cancer bibliometric analysis', abstract: 'A bibliometric study.' }]), recorded)
    const outcome = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['bibliometric'] }, depsFor(web), new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    const green = screenedOf(outcome.result, 'bibliometric')
    expect(green.status).toBe('green')
    expect(green.reason).toContain('达到 300 篇门槛')
    expect(green.searchTerm).toBe('(breast cancer)[Title/Abstract]')
    expect(new URL(recorded[0]!.url).searchParams.get('term')).toBe('(breast cancer)[Title/Abstract]')

    const coldWeb = webStub(url => url.includes('esearch.fcgi')
      ? searchResponse(['38200009'], 250)
      : fetchResponse([{ pmid: '38200009', title: 'A breast cancer review', abstract: 'A clinical study.' }]))
    const cold = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['bibliometric'] }, depsFor(coldWeb), new AbortController().signal)
    if (cold.kind !== 'settled') throw new Error('expected a settled run')
    const coldEntry = screenedOf(cold.result, 'bibliometric')
    expect(coldEntry.status).toBe('yellow')
    expect(coldEntry.reason).toContain('未达到 300 篇门槛')
  })

  it('screens the geo_gse routes on the first articles for a GSE accession', async () => {
    const withGse = webStub(url => url.includes('esearch.fcgi')
      ? searchResponse(['38300001'], 4)
      : fetchResponse([{ pmid: '38300001', title: 'Breast cancer transcriptomics', abstract: 'The dataset is available as GSE123456 in GEO.' }]))
    const green = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['transcriptomics'] }, depsFor(withGse), new AbortController().signal)
    if (green.kind !== 'settled') throw new Error('expected a settled run')
    expect(screenedOf(green.result, 'transcriptomics').status).toBe('green')
    expect(screenedOf(green.result, 'transcriptomics').reason).toContain('GSE 数据集凭证')

    const noGse = webStub(url => url.includes('esearch.fcgi')
      ? searchResponse(['38300001'], 4)
      : fetchResponse([{ pmid: '38300001', title: 'Breast cancer transcriptomics', abstract: 'No accession here.' }]))
    const yellow = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['transcriptomics'] }, depsFor(noGse), new AbortController().signal)
    if (yellow.kind !== 'settled') throw new Error('expected a settled run')
    expect(screenedOf(yellow.result, 'transcriptomics').status).toBe('yellow')
  })

  it('keeps the duplicate_check routes yellow whatever PubMed reports', async () => {
    const web = webStub(url => url.includes('esearch.fcgi')
      ? searchResponse(['38400001'], 40)
      : fetchResponse([{ pmid: '38400001', title: 'Network pharmacology of breast cancer', abstract: 'A network pharmacology analysis.' }]))
    const outcome = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['network_pharmacology'] }, depsFor(web), new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    const entry = screenedOf(outcome.result, 'network_pharmacology')
    expect(entry.status).toBe('yellow')
    expect(entry.reason).toContain('查重')
    expect(entry.count).toBe(40)
  })

  it('screens the requested subset in catalogue order, and all fourteen routes by default', async () => {
    const web = webStub((url) => {
      if (url.includes('efetch.fcgi')) return fetchResponse([{ pmid: '38500001', title: 'A breast cancer study', abstract: '' }])
      const term = new URL(url).searchParams.get('term') ?? ''
      if (term.includes('Mendelian')) return searchResponse(['38500001'], 2)
      return searchResponse(['38500001'], 3)
    })
    const outcome = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd', 'mr'] }, depsFor(web), new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    // `mr` precedes `gbd` in the catalogue, so the input order does not decide the output order.
    expect(outcome.result.routes.map(route => route.routeId)).toEqual(['mr', 'gbd'])

    const everything = await runScreening({ diseaseQuery: 'breast cancer' }, depsFor(webStub(() => searchResponse([], 0))), new AbortController().signal)
    if (everything.kind !== 'settled') throw new Error('expected a settled run')
    expect(everything.result.routes.map(route => route.routeId)).toEqual([...ROUTE_IDS])
    expect(everything.result.routes).toHaveLength(14)
  })
})

describe('honest per-route failures', () => {
  it('marks a route failed when PubMed cannot be reached, never green', async () => {
    const outcome = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd'] }, depsFor(webStub(() => 'reject')), new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    const entry = outcome.result.routes[0]
    if (entry?.status !== 'failed') throw new Error('expected a failed entry')
    expect(entry.failureCode).toBe('PUBMED_UNAVAILABLE')
    expect(entry.failureReason).toContain('network down')
    expect(entry.count).toBeNull()
    expect(outcome.result.conclusion).toContain('失败 1')
  })

  it('marks a route failed when PubMed does not answer inside the request timeout', async () => {
    const deps = depsFor(webStub(() => 'hang'), { pubmedRequestTimeoutMs: 20 })
    const outcome = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd'] }, deps, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    const entry = outcome.result.routes[0]
    if (entry?.status !== 'failed') throw new Error('expected a failed entry')
    expect(entry.failureCode).toBe('PUBMED_UNAVAILABLE')
    expect(entry.failureReason).toContain('did not answer within 20ms')
  })

  it('classifies the PubMed HTTP statuses', async () => {
    const run = async (statusCode: number): Promise<TaoluRouteScreeningResult> => {
      const outcome = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd'] }, depsFor(webStub(() => statusResponse(statusCode))), new AbortController().signal)
      if (outcome.kind !== 'settled') throw new Error('expected a settled run')
      return outcome.result
    }
    const entryOf = (
      result: TaoluRouteScreeningResult,
    ): Extract<TaoluRouteScreeningResult['routes'][number], { status: 'failed' }> => {
      const entry = result.routes[0]
      if (entry?.status !== 'failed') throw new Error('expected a failed entry')
      return entry
    }
    expect(entryOf(await run(429)).failureCode).toBe('PUBMED_RATE_LIMITED')
    expect(entryOf(await run(502)).failureCode).toBe('PUBMED_SERVER_ERROR')
    expect(entryOf(await run(404)).failureCode).toBe('PUBMED_INVALID_RESPONSE')
    expect(entryOf(await run(100)).failureCode).toBe('PUBMED_INVALID_RESPONSE')
  })

  it('refuses a response the provider capped or one over the configured bound', async () => {
    const truncated: WebFetchResult = { url: 'https://eutils.example/', statusCode: 200, truncated: true, body: { kind: 'text', content: '{}' } }
    const capped = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd'] }, depsFor(webStub(() => truncated)), new AbortController().signal)
    if (capped.kind !== 'settled') throw new Error('expected a settled run')
    expect(capped.result.routes[0]?.status).toBe('failed')
    const oversized = webStub(() => {
      const response = searchResponse([], 0)
      return { ...response, body: { kind: 'text', content: 'x'.repeat(300) } }
    })
    const over = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd'] }, depsFor(oversized, { pubmedMaxResponseChars: 100 }), new AbortController().signal)
    if (over.kind !== 'settled') throw new Error('expected a settled run')
    const entry = over.result.routes[0]
    if (entry?.status !== 'failed') throw new Error('expected a failed entry')
    expect(entry.failureCode).toBe('PUBMED_RESPONSE_OVER_BOUND')
  })

  it('refuses an inconsistent or unreadable search response', async () => {
    const run = async (reply: Reply): Promise<TaoluRouteScreeningResult> => {
      const outcome = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd'] }, depsFor(webStub(() => reply)), new AbortController().signal)
      if (outcome.kind !== 'settled') throw new Error('expected a settled run')
      return outcome.result
    }
    // A positive count with no identifiers leaves nothing to read: the route fails rather than inventing a verdict.
    const noIds = await run(searchResponse([], 5))
    const noIdsEntry = noIds.routes[0]
    if (noIdsEntry?.status !== 'failed') throw new Error('expected a failed entry')
    expect(noIdsEntry.failureCode).toBe('PUBMED_INVALID_RESPONSE')
    expect(noIdsEntry.count).toBe(5)

    const malformed = await run({ ...statusResponse(200), body: { kind: 'text', content: 'not json' } })
    expect(malformed.routes[0]?.status).toBe('failed')

    const noCount = await run({ ...statusResponse(200), body: { kind: 'text', content: JSON.stringify({ esearchresult: { idlist: [] } }) } })
    expect(noCount.routes[0]?.status).toBe('failed')
  })

  it('carries the settled count when only the article request fails', async () => {
    const web = webStub(url => url.includes('esearch.fcgi') ? searchResponse(['38000001'], 5) : 'reject')
    const outcome = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd'] }, depsFor(web), new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    const entry = outcome.result.routes[0]
    if (entry?.status !== 'failed') throw new Error('expected a failed entry')
    expect(entry.failureCode).toBe('PUBMED_UNAVAILABLE')
    expect(entry.count).toBe(5)
  })

  it('fails the route when the article response holds no readable article records', async () => {
    const notASet = webStub(url => url.includes('esearch.fcgi')
      ? searchResponse(['38000001'], 1)
      : { ...statusResponse(200), body: { kind: 'text', content: '<html>error</html>' } })
    const badSet = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd'] }, depsFor(notASet), new AbortController().signal)
    if (badSet.kind !== 'settled') throw new Error('expected a settled run')
    expect(badSet.result.routes[0]?.status).toBe('failed')

    const noReadable = webStub(url => url.includes('esearch.fcgi')
      ? searchResponse(['38000001'], 1)
      : { ...statusResponse(200), body: { kind: 'text', content: '<?xml version="1.0" ?><PubmedArticleSet><PubmedArticle><MedlineCitation><Article><ArticleTitle></ArticleTitle></Article></MedlineCitation></PubmedArticle></PubmedArticleSet>' } })
    const empty = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd'] }, depsFor(noReadable), new AbortController().signal)
    if (empty.kind !== 'settled') throw new Error('expected a settled run')
    const entry = empty.result.routes[0]
    if (entry?.status !== 'failed') throw new Error('expected a failed entry')
    expect(entry.failureReason).toContain('no readable article')
  })

  it('keeps screening the remaining routes after one route fails', async () => {
    const web = webStub((url) => {
      const term = new URL(url).searchParams.get('term') ?? ''
      if (url.includes('esearch.fcgi') && term.includes('Mendelian')) return 'reject'
      if (url.includes('esearch.fcgi')) return searchResponse(GBD_ARTICLES.map(article => article.pmid), 3)
      return fetchResponse(GBD_ARTICLES)
    })
    const outcome = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['mr', 'gbd'] }, depsFor(web), new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.routes[0]?.status).toBe('failed')
    expect(outcome.result.routes[1]?.status).toBe('green')
    expect(outcome.result.conclusion).toContain('失败 1')
  })
})

describe('the efetch bound', () => {
  it('bounds the identifier list and the retained articles at the configured count', async () => {
    const recorded: Recorded[] = []
    const web = webStub(url => url.includes('esearch.fcgi')
      ? searchResponse(['38000001', '38000002', '38000003', '38000004'], 4)
      : fetchResponse([
        { pmid: '38000001', title: 'GBD breast cancer one', abstract: 'We used GBD data.' },
        { pmid: '38000002', title: 'GBD breast cancer two', abstract: 'We used GBD data.' },
        { pmid: '38000003', title: 'GBD breast cancer three', abstract: 'We used GBD data.' },
        { pmid: '38000004', title: 'GBD breast cancer four', abstract: 'We used GBD data.' },
      ]), recorded)
    const outcome = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd'] }, depsFor(web, { pubmedMaxArticles: 2 }), new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    const entry = screenedOf(outcome.result, 'gbd')
    expect(entry.evidencePmids).toEqual(['38000001', '38000002'])
    expect(new URL(recorded[0]!.url).searchParams.get('retmax')).toBe('2')
    expect(new URL(recorded[1]!.url).searchParams.get('id')).toBe('38000001,38000002')
  })
})

describe('the red-line draft check', () => {
  it('accepts a draft whose numbers all trace to the run evidence', async () => {
    const outcome = await runScreening(
      { diseaseQuery: 'breast cancer', routeIds: ['gbd'], draftText: 'GBD 路线检索到 3 篇直接相关文献，首篇证据 PMID 38000001。' },
      depsFor(gbdWeb()),
      new AbortController().signal,
    )
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    // One count fact plus three PMID facts.
    expect(outcome.result.draftCheck).toEqual({ facts: 4 })
  })

  it('refuses a draft whose number traces to no evidence with a stable code', async () => {
    const outcome = await runScreening(
      { diseaseQuery: 'breast cancer', routeIds: ['gbd'], draftText: '该方向已有 12 篇 GBD 研究发表。' },
      depsFor(gbdWeb()),
      new AbortController().signal,
    )
    if (outcome.kind !== 'failure') throw new Error('expected a refused run')
    expect(outcome.code).toBe('REDLINE_VIOLATION')
    expect(outcome.message).toContain('数字 12 在事实区无出处')
  })

  it('refuses a draft that cites a number belonging to a failed route', async () => {
    const outcome = await runScreening(
      { diseaseQuery: 'breast cancer', routeIds: ['gbd'], draftText: 'GBD 路线检索到 5 篇文献。' },
      depsFor(webStub(() => 'reject')),
      new AbortController().signal,
    )
    if (outcome.kind !== 'failure') throw new Error('expected a refused run')
    expect(outcome.code).toBe('REDLINE_VIOLATION')
  })

  it('rejects an over-bound draft before any PubMed request', async () => {
    const recorded: Recorded[] = []
    const outcome = await runScreening(
      { diseaseQuery: 'breast cancer', routeIds: ['gbd'], draftText: 'x'.repeat(100) },
      depsFor(gbdWeb(recorded), { maxDraftChars: 50 }),
      new AbortController().signal,
    )
    if (outcome.kind !== 'failure') throw new Error('expected a refused run')
    expect(outcome.code).toBe('INVALID_INPUT')
    expect(recorded).toHaveLength(0)
  })
})

describe('input validation', () => {
  it('rejects a blank, over-bound, or CJK disease query', async () => {
    const blank = await runScreening({ diseaseQuery: '   ' }, depsFor(gbdWeb()), new AbortController().signal)
    if (blank.kind !== 'failure') throw new Error('expected a failure')
    expect(blank.code).toBe('INVALID_INPUT')
    const over = await runScreening({ diseaseQuery: 'x'.repeat(300) }, depsFor(gbdWeb()), new AbortController().signal)
    if (over.kind !== 'failure') throw new Error('expected a failure')
    expect(over.code).toBe('INVALID_INPUT')
    const cjk = await runScreening({ diseaseQuery: '乳腺癌' }, depsFor(gbdWeb()), new AbortController().signal)
    if (cjk.kind !== 'failure') throw new Error('expected a failure')
    expect(cjk.code).toBe('INVALID_INPUT')
    expect(cjk.message).toContain('English')
  })

  it('rejects an empty subset and an unknown route id, and dedupes repeats', async () => {
    const empty = await runScreening({ diseaseQuery: 'breast cancer', routeIds: [] }, depsFor(gbdWeb()), new AbortController().signal)
    if (empty.kind !== 'failure') throw new Error('expected a failure')
    expect(empty.code).toBe('INVALID_INPUT')
    const unknown = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd', 'not-a-route'] }, depsFor(gbdWeb()), new AbortController().signal)
    if (unknown.kind !== 'failure') throw new Error('expected a failure')
    expect(unknown.code).toBe('INVALID_INPUT')
    expect(unknown.message).toContain('not-a-route')
    const twice = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd', 'gbd'] }, depsFor(gbdWeb()), new AbortController().signal)
    if (twice.kind !== 'settled') throw new Error('expected a settled run')
    expect(twice.result.routes).toHaveLength(1)
  })

  it('resolves the route subset explicitly', () => {
    expect(resolveRouteIds(undefined)).toEqual({ kind: 'ok', ids: [...ROUTE_IDS] })
    expect(resolveRouteIds(['gbd', 'mr'])).toEqual({ kind: 'ok', ids: ['mr', 'gbd'] })
    const invalid = resolveRouteIds(['bogus'])
    if (invalid.kind !== 'invalid') throw new Error('expected an invalid resolution')
    expect(invalid.message).toContain('bogus')
  })
})

describe('cancellation', () => {
  it('aborts the whole call as caller cancellation on a pre-aborted signal', async () => {
    const preAborted = new AbortController()
    preAborted.abort()
    await expect(runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd'] }, depsFor(gbdWeb()), preAborted.signal))
      .rejects.toSatisfy(error => error instanceof DOMException && error.name === 'AbortError')
  })

  it('reports caller cancellation however the in-flight request settles', async () => {
    // Abort while the first of two routes has its article request in flight,
    // and the provider rejects: the catch arm reports caller cancellation.
    const rejecting = new AbortController()
    const rejectWeb = webStub((url) => {
      if (url.includes('efetch.fcgi')) {
        rejecting.abort()
        return 'reject'
      }
      return searchResponse(['38000001'], 1)
    })
    await expect(runScreening({ diseaseQuery: 'breast cancer', routeIds: ['mr', 'gbd'] }, depsFor(rejectWeb), rejecting.signal))
      .rejects.toSatisfy(error => error instanceof DOMException && error.name === 'AbortError')

    // Same abort, but the provider's late answer still resolves: the
    // post-fetch check reports caller cancellation.
    const resolving = new AbortController()
    const resolveWeb = webStub((url) => {
      if (url.includes('efetch.fcgi')) resolving.abort()
      return url.includes('esearch.fcgi')
        ? searchResponse(['38000001'], 1)
        : fetchResponse([{ pmid: '38000001', title: 'GBD breast cancer', abstract: 'We used GBD data.' }])
    })
    await expect(runScreening({ diseaseQuery: 'breast cancer', routeIds: ['mr', 'gbd'] }, depsFor(resolveWeb), resolving.signal))
      .rejects.toSatisfy(error => error instanceof DOMException && error.name === 'AbortError')
  })

  it('aborts a direct evidence read on a pre-aborted signal', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(readRouteEvidence(gbdWeb(), '(breast cancer)[Title/Abstract]', configFor(), controller.signal))
      .rejects.toSatisfy(error => error instanceof DOMException && error.name === 'AbortError')
  })
})

describe('configuration', () => {
  it('accepts a valid configuration and rejects unusable bounds at activation', () => {
    expect(() => { assertConfigBounds(configFor()) }).not.toThrow()
    expect(() => { assertConfigBounds(configFor({ maxQueryChars: 0 })) }).toThrow(/maxQueryChars must be a positive integer/u)
    const overCeiling = configFor({ pubmedMaxArticles: CONFIG_CEILINGS.pubmedMaxArticles + 1 })
    expect(() => { assertConfigBounds(overCeiling) }).toThrow(/pubmedMaxArticles must not exceed/u)
    expect(() => { assertConfigBounds(configFor({ pubmedBaseUrl: '  ' })) }).toThrow(/pubmedBaseUrl must not be blank/u)
  })

  it('pins the article ceiling to the five articles the screening rules read', () => {
    expect(CONFIG_CEILINGS.pubmedMaxArticles).toBe(5)
  })
})

describe('through the real tool registry', () => {
  /** Mount the tool on a real registry over the given stub web runtime. */
  async function registryFor(web: WebRuntime, overrides: Partial<TaoluRouteScreeningConfig> = {}): Promise<Context> {
    const ctx = new Context()
    contexts.push(ctx)
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    applyTaoluRouteScreeningTool(ctx, configFor(overrides), { web })
    return ctx
  }

  it('settles the breast-cancer gbd call with a schema-validated green verdict', async () => {
    const ctx = await registryFor(gbdWeb())
    const executed = await ctx.tools.execute({
      callId: ToolCallId('screen-1'),
      name: TAOLU_ROUTE_SCREENING_TOOL_NAME,
      arguments: { diseaseQuery: 'breast cancer', routeIds: ['gbd'] },
      signal: new AbortController().signal,
    })
    expect(executed.isError).toBe(false)
    const value = executed.value as unknown as TaoluRouteScreeningResult
    expect(value.metaVersion).toBe(TAOLU_ROUTE_SCREENING_META_VERSION)
    const entry = value.routes[0]
    if (entry?.status !== 'green') throw new Error('expected a green verdict')
    expect(entry.evidencePmids).toEqual(['38000001', '38000002', '38000003'])
    const text = executed.content[0]
    expect(text?.type).toBe('text')
    if (text?.type === 'text') {
      expect(text.text).toContain('绿灯')
      expect(text.text).toContain('38000001')
    }
  })

  it('refuses an unknown route id at argument validation', async () => {
    const ctx = await registryFor(gbdWeb())
    const executed = await ctx.tools.execute({
      callId: ToolCallId('screen-2'),
      name: TAOLU_ROUTE_SCREENING_TOOL_NAME,
      arguments: { diseaseQuery: 'breast cancer', routeIds: ['not-a-route'] },
      signal: new AbortController().signal,
    })
    expect(executed.isError).toBe(true)
  })

  it('refuses an untraceable draft with the stable error identity', async () => {
    const ctx = await registryFor(gbdWeb())
    const executed = await ctx.tools.execute({
      callId: ToolCallId('screen-3'),
      name: TAOLU_ROUTE_SCREENING_TOOL_NAME,
      arguments: { diseaseQuery: 'breast cancer', routeIds: ['gbd'], draftText: '该方向已有 99 篇研究。' },
      signal: new AbortController().signal,
    })
    expect(executed.isError).toBe(true)
    expect(executed.error?.info).toMatchObject({ name: 'TaoluRouteScreeningError', code: 'REDLINE_VIOLATION' })
  })

  it('refuses a blank disease query with the stable error identity', async () => {
    const ctx = await registryFor(gbdWeb())
    const executed = await ctx.tools.execute({
      callId: ToolCallId('screen-4'),
      name: TAOLU_ROUTE_SCREENING_TOOL_NAME,
      arguments: { diseaseQuery: '  ' },
      signal: new AbortController().signal,
    })
    expect(executed.isError).toBe(true)
    expect(executed.error?.info).toMatchObject({ name: 'TaoluRouteScreeningError', code: 'INVALID_INPUT' })
  })

  it('presents calls through the registered definition', async () => {
    const ctx = await registryFor(gbdWeb())
    const definition = ctx.tools.get(TAOLU_ROUTE_SCREENING_TOOL_NAME)
    expect(definition?.presentCall?.({ diseaseQuery: 'breast cancer' }))
      .toMatchObject({ card: 'generic', title: '路线筛查：breast cancer' })
    expect(definition?.presentResult?.({ diseaseQuery: 'breast cancer' }, { content: [], isError: false }))
      .toMatchObject({ card: 'generic', title: '路线筛查：breast cancer' })
    expect(definition?.presentResult?.({ diseaseQuery: 'breast cancer' }, { content: [], isError: true })).toBeUndefined()
  })

  it('declares the call concurrency-safe and removes the tool with the fiber', async () => {
    const ctx = await registryFor(gbdWeb())
    const definition = ctx.tools.get(TAOLU_ROUTE_SCREENING_TOOL_NAME)
    // The registry wrapper validates the arguments before delegating, so the
    // probe passes a valid call shape.
    expect(definition?.isConcurrencySafe?.({ diseaseQuery: 'breast cancer' })).toBe(true)
    const tools = ctx.tools
    await ctx.fiber.dispose()
    contexts.pop()
    expect(tools.get(TAOLU_ROUTE_SCREENING_TOOL_NAME)).toBeUndefined()
  })
})

describe('presentation and model-facing text', () => {
  it('renders the per-route verdict lines with their evidence and failures', async () => {
    // Four row kinds in one run: mr yellow below its threshold, seer failed at
    // the search step (no count), gbd green, faers failed at the article step
    // with its settled search count carried.
    const web = webStub((url) => {
      const parsed = new URL(url)
      if (url.includes('esearch.fcgi')) {
        const term = parsed.searchParams.get('term') ?? ''
        if (term.includes('Mendelian')) return searchResponse(['38100001', '38100002'], 2)
        if (term.includes('SEER')) return 'reject'
        if (term.includes('FAERS')) return searchResponse(['38600001'], 9)
        return searchResponse(GBD_ARTICLES.map(article => article.pmid), 3)
      }
      const id = parsed.searchParams.get('id') ?? ''
      if (id.startsWith('386')) return 'reject'
      if (id.startsWith('381')) {
        return fetchResponse([
          { pmid: '38100001', title: 'Mendelian randomization of breast cancer', abstract: 'A Mendelian randomization study.' },
          { pmid: '38100002', title: 'Another Mendelian randomization study on breast cancer', abstract: 'An MR study.' },
        ])
      }
      return fetchResponse(GBD_ARTICLES)
    })
    const outcome = await runScreening(
      { diseaseQuery: 'breast cancer', routeIds: ['mr', 'seer', 'gbd', 'faers'], draftText: 'GBD 路线检索到 3 篇文献。' },
      depsFor(web),
      new AbortController().signal,
    )
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.routes.map(route => route.status)).toEqual(['yellow', 'failed', 'green', 'failed'])
    const text = renderResult(outcome.result)
    expect(text).toContain('绿灯（green）')
    expect(text).toContain('黄灯（yellow）')
    expect(text).toContain('38000001')
    expect(text).toContain('失败（failed）')
    expect(text).toContain('PUBMED_UNAVAILABLE')
    expect(text).toContain('定居前 esearch 报告 9 篇命中')
    expect(text).toContain('成文检查：通过')
    expect(text).toContain('限制：')
  })

  it('renders a settled search with no evidence PMIDs as none', async () => {
    const outcome = await runScreening({ diseaseQuery: 'breast cancer', routeIds: ['gbd'] }, depsFor(webStub(() => searchResponse([], 0))), new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(renderResult(outcome.result)).toContain('证据 PMID：无')
  })

  it('presents the pending and completed cards from the disease query and the conclusion', async () => {
    expect(presentRouteScreeningCall({ diseaseQuery: 'breast cancer' })).toEqual({
      card: 'generic',
      title: '路线筛查：breast cancer',
      kind: 'search',
      rawInput: 'breast cancer',
    })
    const { result } = await settledGbd()
    const presented = presentRouteScreeningResult({ diseaseQuery: 'breast cancer' }, { content: [{ type: 'text', text: renderResult(result) }], isError: false })
    expect(presented?.card).toBe('generic')
    if (presented?.card === 'generic') expect(presented.title).toContain('breast cancer')
    expect(presentRouteScreeningResult({ diseaseQuery: 'breast cancer' }, { content: [], isError: false })?.card).toBe('generic')
    expect(presentRouteScreeningResult({ diseaseQuery: 'breast cancer' }, { content: [], isError: true })).toBeUndefined()
  })
})
