/**
 * Bounded PubMed reading for one route over the existing `ctx.web` fetch
 * capability.
 *
 * The reading has two bounded steps. `esearch.fcgi` supplies the total record
 * count and the identifiers; `efetch.fcgi` supplies the bounded articles
 * themselves, including their abstracts. A search response alone is an index
 * result, not a literature reading, so a route whose article step does not
 * settle produces no verdict at all.
 *
 * This module is the single owner of the PubMed request policy: it builds both
 * requests, bounds every response and retained field, and classifies every
 * failure. There is no second HTTP client and no direct network access here —
 * `ctx.web.fetch` performs retrieval. The article body is read by a targeted
 * field reader rather than a full XML parser: this package adds no runtime
 * dependency, and the only elements it retains (`PMID`, `ArticleTitle`,
 * `AbstractText`) are cut at their configured bounds.
 * @module @deepseek-ai/dsh-tool-route-screening/pubmed
 */

import { deadline, timeoutOf } from '@deepseek-ai/dsh-timeout'
import type { WebFetchResult, WebRuntime } from '@deepseek-ai/dsh-web'
import type { ScreeningArticle } from '@deepseek-ai/dsh-research-rules'
import type { TaoluRouteScreeningConfig } from './types.ts'

/** PubMed database both requests address. */
const PUBMED_DATABASE = 'pubmed'
/** Timeout reason code, so a deadline is distinguishable from caller cancellation. */
const PUBMED_TIMEOUT_CODE = 'TAOLU_ROUTE_SCREENING_PUBMED_TIMEOUT'

/** The failure identity of one unsettled PubMed step. */
export interface PubmedFailure {
  /** Stable failure code, one of the `PUBMED_*` codes. */
  code: string
  /** Human-readable failure detail naming the observed state. */
  message: string
}

/** The evidence one route screening reads from PubMed. */
export interface RouteEvidence {
  /** Total hit count the search reported. */
  count: number
  /** The articles actually read, bounded by the configured per-route ceiling. */
  articles: ScreeningArticle[]
}

/**
 * The outcome of reading one route's evidence. `unavailable` carries the
 * settled search count when the search step alone succeeded, so the failure
 * row can state what was observed without turning it into a verdict.
 */
export type RouteEvidenceOutcome =
  | { kind: 'settled'; evidence: RouteEvidence }
  | { kind: 'unavailable'; failure: PubmedFailure; count: number | null }

/**
 * Compose one route's PubMed search expression.
 *
 * The disease query is the model-supplied phrase or quoted expansion and is
 * wrapped verbatim — quoting, boolean operators, and field tags inside it are
 * the caller's own composition, never rewritten here. The route's evidence
 * query joins it under the same title/abstract field scope; a route whose
 * catalogue entry declares no evidence query (the bibliometric route) searches
 * the disease alone.
 * @param diseaseQuery - the validated, trimmed disease query.
 * @param evidenceQuery - the route's catalogue evidence query, possibly empty.
 * @returns the complete search expression.
 */
export function routeSearchExpression(diseaseQuery: string, evidenceQuery: string): string {
  const disease = `(${diseaseQuery})[Title/Abstract]`
  const evidence = evidenceQuery.trim()
  return evidence === '' ? disease : `${disease} AND (${evidence})[Title/Abstract]`
}

/**
 * The search request URL. `retmode=json` carries the count and the identifier
 * list in one response, and `retmax` bounds the list at the source.
 * @param config - validated PubMed request policy.
 * @param expression - the complete search expression.
 * @returns the absolute request URL.
 */
export function searchRequestUrl(config: TaoluRouteScreeningConfig, expression: string): string {
  const url = new URL('esearch.fcgi', baseUrl(config))
  url.searchParams.set('db', PUBMED_DATABASE)
  url.searchParams.set('term', expression)
  url.searchParams.set('retmode', 'json')
  url.searchParams.set('retmax', String(config.pubmedMaxArticles))
  url.searchParams.set('sort', 'relevance')
  return url.href
}

/**
 * The article request URL for a bounded identifier list. `rettype=abstract`
 * with `retmode=xml` is the request that returns article abstracts; the
 * summary endpoint returns neither.
 * @param config - validated PubMed request policy.
 * @param pmids - identifiers, already bounded by the search request.
 * @returns the absolute request URL.
 */
export function fetchRequestUrl(config: TaoluRouteScreeningConfig, pmids: readonly string[]): string {
  const url = new URL('efetch.fcgi', baseUrl(config))
  url.searchParams.set('db', PUBMED_DATABASE)
  url.searchParams.set('id', pmids.join(','))
  url.searchParams.set('rettype', 'abstract')
  url.searchParams.set('retmode', 'xml')
  return url.href
}

/** The configured base URL, with the trailing slash its relative paths need. */
function baseUrl(config: TaoluRouteScreeningConfig): string {
  return config.pubmedBaseUrl.endsWith('/') ? config.pubmedBaseUrl : `${config.pubmedBaseUrl}/`
}

/**
 * Read one route's evidence.
 *
 * A settled zero-hit search is the complete answer for the expression and
 * skips the article step. Every other step failure settles the route as
 * `unavailable` with its stable code; only caller cancellation throws.
 * @param web - the `ctx.web` runtime whose selected fetch provider performs retrieval.
 * @param expression - the complete search expression.
 * @param config - validated PubMed request policy.
 * @param signal - the caller's cancellation signal.
 * @returns the settled evidence, or the failure that replaced it.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
export async function readRouteEvidence(
  web: WebRuntime,
  expression: string,
  config: TaoluRouteScreeningConfig,
  signal: AbortSignal,
): Promise<RouteEvidenceOutcome> {
  const search = await requestBody(web, searchRequestUrl(config, expression), config, signal)
  if (search.kind === 'failed') return { kind: 'unavailable', failure: search.failure, count: null }
  let found: { count: number; pmids: string[] }
  try {
    found = readSearchBody(search.body, config)
  } catch (error: unknown) {
    return { kind: 'unavailable', failure: { code: 'PUBMED_INVALID_RESPONSE', message: `the PubMed search response is not readable: ${detailOf(error)}` }, count: null }
  }
  if (found.pmids.length === 0) {
    // A positive count with no identifiers is an inconsistent answer: there is
    // nothing to read, so the route fails rather than inventing a verdict.
    if (found.count > 0) {
      return {
        kind: 'unavailable',
        failure: { code: 'PUBMED_INVALID_RESPONSE', message: `PubMed reported ${String(found.count)} matching records but returned no identifiers to read` },
        count: found.count,
      }
    }
    return { kind: 'settled', evidence: { count: found.count, articles: [] } }
  }
  const fetched = await requestBody(web, fetchRequestUrl(config, found.pmids), config, signal)
  if (fetched.kind === 'failed') return { kind: 'unavailable', failure: fetched.failure, count: found.count }
  let articles: ScreeningArticle[]
  try {
    articles = readArticlesBody(fetched.body, config)
  } catch (error: unknown) {
    return { kind: 'unavailable', failure: { code: 'PUBMED_INVALID_RESPONSE', message: `the PubMed article response is not readable: ${detailOf(error)}` }, count: found.count }
  }
  if (articles.length === 0) {
    return {
      kind: 'unavailable',
      failure: { code: 'PUBMED_INVALID_RESPONSE', message: 'the PubMed article response carried no readable article records' },
      count: found.count,
    }
  }
  return { kind: 'settled', evidence: { count: found.count, articles } }
}

/** One request step's outcome. */
type StepResult =
  | { kind: 'ok'; body: string }
  | { kind: 'failed'; failure: PubmedFailure }

/**
 * Issue one request and classify its outcome.
 *
 * No automatic retry: a route whose PubMed step fails settles as a failure the
 * model can re-request, and one tool call never issues more requests than the
 * model asked for. A pre-aborted caller is reported after the provider rejects
 * the already-aborted request — or here, if it still answers — never as a
 * route failure. A provider that capped the decoded body is reported before
 * parsing: the remainder is missing, so a parse of the retained prefix could
 * look like a smaller, complete answer.
 * @param web - the `ctx.web` runtime.
 * @param requestUrl - the absolute request URL.
 * @param config - validated PubMed request policy.
 * @param signal - the caller's cancellation signal.
 * @returns the bounded body, or the failure classification.
 * @throws {DOMException} `AbortError` when the caller aborted.
 */
async function requestBody(
  web: WebRuntime,
  requestUrl: string,
  config: TaoluRouteScreeningConfig,
  signal: AbortSignal,
): Promise<StepResult> {
  using bound = deadline(signal, config.pubmedRequestTimeoutMs, PUBMED_TIMEOUT_CODE)
  let result: WebFetchResult
  try {
    result = await web.fetch({ url: requestUrl }, bound.signal)
  } catch (error: unknown) {
    // Caller cancellation wins over a deadline that fired in the same tick: an
    // aborted run settles cancelled, never as an unavailable source.
    if (signal.aborted) throw abortError()
    const timedOut = timeoutOf(bound.signal, PUBMED_TIMEOUT_CODE) !== undefined
    return {
      kind: 'failed',
      failure: {
        code: 'PUBMED_UNAVAILABLE',
        message: timedOut
          ? `PubMed did not answer within ${String(config.pubmedRequestTimeoutMs)}ms`
          : `PubMed could not be reached: ${detailOf(error)}`,
      },
    }
  }
  if (signal.aborted) throw abortError()
  if (result.statusCode === 429) {
    return { kind: 'failed', failure: { code: 'PUBMED_RATE_LIMITED', message: 'PubMed answered HTTP 429' } }
  }
  if (result.statusCode >= 500) {
    return { kind: 'failed', failure: { code: 'PUBMED_SERVER_ERROR', message: `PubMed answered HTTP ${String(result.statusCode)}` } }
  }
  if (result.statusCode < 200 || result.statusCode >= 300) {
    return { kind: 'failed', failure: { code: 'PUBMED_INVALID_RESPONSE', message: `PubMed answered HTTP ${String(result.statusCode)}` } }
  }
  if (result.truncated) {
    return {
      kind: 'failed',
      failure: {
        code: 'PUBMED_RESPONSE_OVER_BOUND',
        message: `the web provider capped the PubMed response below the configured ${String(config.pubmedMaxResponseChars)}-character bound`,
      },
    }
  }
  const body = result.body.content
  if (body.length > config.pubmedMaxResponseChars) {
    return {
      kind: 'failed',
      failure: { code: 'PUBMED_RESPONSE_OVER_BOUND', message: `the PubMed response exceeded ${String(config.pubmedMaxResponseChars)} characters` },
    }
  }
  return { kind: 'ok', body }
}

/**
 * Read the retained fields from a PubMed search response.
 *
 * A targeted field read of a known shallow JSON object, not a document parser:
 * only `esearchresult.count` and `esearchresult.idlist` are read, and the
 * identifier list is cut at the configured bound.
 * @param body - the decoded response text.
 * @param config - validated PubMed request policy.
 * @returns the count and the bounded identifiers.
 * @throws {Error} when the body is not a counted PubMed search result object.
 */
export function readSearchBody(body: string, config: TaoluRouteScreeningConfig): { count: number; pmids: string[] } {
  const result = readJsonObject(body).esearchresult
  if (!isRecord(result)) throw new Error('the search response holds no esearchresult object')
  const count = readCount(result.count)
  if (count === undefined) throw new Error('the search response carries no usable count')
  const ids = Array.isArray(result.idlist)
    ? result.idlist.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : []
  return { count, pmids: ids.slice(0, config.pubmedMaxArticles) }
}

/** One `PubmedArticle` element's raw inner markup. */
const ARTICLE_BLOCK = /<PubmedArticle\b[^>]*>([\s\S]*?)<\/PubmedArticle>/gu

/**
 * Read the retained articles from a PubMed article response.
 *
 * The reader selects the handful of elements the screening kernel reads and
 * cuts each at its configured bound. An article whose PMID or title is absent
 * is dropped rather than reported with an invented one, and an abstract that
 * PubMed did not return is an empty string, so a title-only record never reads
 * as an abstract-backed one.
 * @param body - the decoded XML response text.
 * @param config - validated PubMed request policy.
 * @returns the bounded articles in document order.
 * @throws {Error} when the body is not a PubMed article set.
 */
export function readArticlesBody(body: string, config: TaoluRouteScreeningConfig): ScreeningArticle[] {
  if (!body.includes('<PubmedArticleSet')) throw new Error('the response holds no PubmedArticleSet element')
  const articles: ScreeningArticle[] = []
  for (const match of body.matchAll(ARTICLE_BLOCK)) {
    if (articles.length >= config.pubmedMaxArticles) break
    const article = readArticleBlock(group(match, 1), config)
    if (article !== undefined) articles.push(article)
  }
  return articles
}

/**
 * One capture group's text. Every pattern this module matches declares its
 * groups without alternation, so a matched group always participates.
 * @param match - one match of the pattern.
 * @param index - the one-based group index.
 * @returns the group's text.
 */
function group(match: RegExpExecArray, index: number): string {
  /* v8 ignore next -- the groups participate by construction; the fallback exists only because noUncheckedIndexedAccess cannot see it */
  return match[index] ?? ''
}

/** Read one `PubmedArticle` block, or undefined when it carries no usable PMID or title. */
function readArticleBlock(block: string, config: TaoluRouteScreeningConfig): ScreeningArticle | undefined {
  const pmid = /<PMID\b[^>]*>([^<]+)<\/PMID>/u.exec(block)?.[1]?.trim().slice(0, 32)
  if (pmid === undefined || pmid === '') return undefined
  const titleMarkup = /<ArticleTitle\b[^>]*>([\s\S]*?)<\/ArticleTitle>/u.exec(block)?.[1]
  const title = titleMarkup === undefined
    ? undefined
    : decodeEntities(stripTags(titleMarkup)).trim().slice(0, config.pubmedMaxTitleChars)
  if (title === undefined || title === '') return undefined
  const rendered: string[] = []
  for (const section of block.matchAll(/<AbstractText\b([^>]*)>([\s\S]*?)<\/AbstractText>/gu)) {
    const text = decodeEntities(stripTags(group(section, 2))).trim()
    if (text === '') continue
    const label = /\bLabel="([^"]*)"/u.exec(group(section, 1))?.[1]?.trim()
    rendered.push(label === undefined || label === '' ? text : `${label}: ${text}`)
  }
  return { pmid, title, abstract: rendered.join(' ').slice(0, config.pubmedMaxAbstractChars) }
}

/** Strip every markup tag from one element's inner text. */
function stripTags(text: string): string {
  return text.replace(/<[^>]*>/gu, '')
}

/** Decode the five named XML entities and numeric character references, once. */
function decodeEntities(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/gu, (entity) => {
    switch (entity) {
      case '&amp;': return '&'
      case '&lt;': return '<'
      case '&gt;': return '>'
      case '&quot;': return '"'
      case '&apos;': return "'"
      default: break
    }
    const code = entity.startsWith('&#x') ? Number.parseInt(entity.slice(3, -1), 16) : Number.parseInt(entity.slice(2, -1), 10)
    // A reference outside the Unicode range cannot be produced; keep the raw
    // text rather than failing the whole read over one malformed entity.
    return code > 0x10FFFF ? entity : String.fromCodePoint(code)
  })
}

/** Whether a parsed value is a plain object record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Parse one response body as a JSON object, or throw a descriptive error. */
function readJsonObject(body: string): Record<string, unknown> {
  let document: unknown
  try {
    document = JSON.parse(body)
  } catch (error: unknown) {
    /* v8 ignore next -- JSON.parse rejects every input with a SyntaxError that carries a message */
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`the response is not JSON (${detail})`, { cause: error })
  }
  if (!isRecord(document)) throw new Error('the response is not a JSON object')
  return document
}

/** Parse PubMed's `count`, which is a decimal string in some responses and a number in others. */
function readCount(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : undefined
  if (typeof value !== 'string' || !/^\d+$/u.test(value)) return undefined
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : undefined
}

/** The message text of one thrown value. */
function detailOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** The abort error the tool registry recognizes as caller cancellation. */
function abortError(): DOMException {
  return new DOMException('the route screening call was cancelled', 'AbortError')
}
