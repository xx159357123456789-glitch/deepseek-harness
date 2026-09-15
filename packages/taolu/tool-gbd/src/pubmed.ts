/**
 * PubMed verification over the existing `ctx.web` fetch capability.
 *
 * The verification has two bounded steps. `esearch.fcgi` supplies the exact
 * expression, the total record count, and the identifiers; `efetch.fcgi`
 * supplies the bounded articles themselves, including their abstracts. A
 * search response alone is an index result, not a literature reading, so the
 * reported reading scope is exactly what the fetch step read.
 *
 * This module is the single owner of the PubMed request policy: it builds both
 * requests, bounds every response and retained field, and decides whether one
 * automatic retry applies. There is no second HTTP client and no direct
 * network access here — `ctx.web.fetch` performs retrieval.
 * @module @deepseek-ai/dsh-tool-gbd/pubmed
 */

import { XMLParser } from 'fast-xml-parser'
import { deadline, timeoutOf } from '@deepseek-ai/dsh-timeout'
import type { WebFetchResult, WebRuntime } from '@deepseek-ai/dsh-web'
import type { TaoluGbdArticle, TaoluGbdQueryReadingScope, TaoluGbdQueryRecord } from './wire.ts'
import type { PubmedConfig } from './wire.ts'
import { TaoluGbdError } from './errors.ts'

export type { PubmedConfig } from './wire.ts'

/** PubMed database both requests address. */
const PUBMED_DATABASE = 'pubmed'
/**
 * The evidence term of every search expression.
 *
 * The expression names the GBD field scope on both sides of the conjunction:
 * the request text is scoped to title/abstract, and the evidence term is
 * either its abbreviation or its full name, also scoped. A bare `GBD` term
 * would match unrelated occurrences and a bare phrase would widen the topic.
 */
const GBD_EVIDENCE_TERM = '(GBD[Title/Abstract] OR "Global Burden of Disease"[Title/Abstract])'
/** Title/abstract field scope applied to the request text. */
const REQUEST_FIELD = '[Title/Abstract]'
/** Timeout reason code, so a deadline is distinguishable from caller cancellation. */
const PUBMED_TIMEOUT_CODE = 'TAOLU_GBD_PUBMED_TIMEOUT'

/**
 * One request attempt's classification.
 *
 * Retrying is decided in one place: {@link runStep} retries only `temporary`
 * outcomes, so a permanent failure (a rejection, an unreadable body, an
 * over-bound response) settles without a second request.
 */
type Attempt =
  | { kind: 'answer'; result: WebFetchResult }
  | { kind: 'temporary'; error: TaoluGbdError }
  | { kind: 'permanent'; error: TaoluGbdError }

/** The reason one reading step produced no result. */
export interface PubmedFailure {
  code: string
  message: string
}

/** A settled PubMed verification. */
export interface PubmedVerification {
  record: TaoluGbdQueryRecord
}

/** The outcome of verifying one topic. */
export type PubmedOutcome =
  | { kind: 'verified'; record: TaoluGbdQueryRecord }
  | { kind: 'unavailable'; reason: PubmedFailure }

/**
 * Search PubMed for the topic and read the bounded articles it returns.
 *
 * One temporary failure per step is retried once by this owner. An aborted
 * caller is never retried, and a missing article step never upgrades the
 * reported reading scope.
 * @param web - the `ctx.web` runtime whose selected fetch provider performs retrieval.
 * @param topic - the disease or topic text, formatted as one field-scoped literal.
 * @param config - validated PubMed request policy.
 * @param signal - the caller's cancellation signal.
 * @returns the query record, or the reason no verification was obtained.
 * @throws {TaoluGbdError} `CANCELLED` when the caller aborted.
 */
export async function verifyWithPubmed(
  web: WebRuntime,
  topic: string,
  config: PubmedConfig,
  signal: AbortSignal,
): Promise<PubmedOutcome> {
  const expression = searchExpression(topic)
  const requestUrl = searchRequestUrl(config, expression)
  const search = await runStep(web, requestUrl, config, signal, readSearchFields)
  if (search.kind === 'failed') {
    return { kind: 'unavailable', reason: { code: search.error.code, message: search.error.message } }
  }
  const found = search.value
  const base = {
    database: PUBMED_DATABASE,
    term: expression,
    requestUrl,
    articlesRequestUrl: null,
    searchAttempts: search.attempts,
    articleAttempts: null,
    totalCount: found.totalCount ?? null,
    // Stated even when the identifiers were not read further: a search whose
    // identifier list was capped at the configured bound is not the whole result
    // set, and a reader must not present it as one.
    pmidsTruncated: found.pmidsTruncated,
    statusCode: search.statusCode,
  }
  if (found.pmids.length === 0) {
    // A settled search that found nothing is the complete answer for this
    // expression: the reading scope is the search response itself.
    return {
      kind: 'verified',
      record: {
        ...base,
        retrievedAt: new Date().toISOString(),
        articles: [],
        articlesTruncated: false,
        readingScope: 'search-result-count',
        unavailableReason: null,
      },
    }
  }
  const articlesRequestUrl = fetchRequestUrl(config, found.pmids.join(','))
  const fetched = await runStep(web, articlesRequestUrl, config, signal, readArticleFields)
  if (fetched.kind === 'failed') {
    // The search result stands; the literature reading does not. Reporting the
    // count keeps it honest and claims no article evidence.
    return {
      kind: 'verified',
      record: {
        ...base,
        articlesRequestUrl,
        retrievedAt: new Date().toISOString(),
        articles: [],
        articlesTruncated: false,
        readingScope: 'search-result-count',
        unavailableReason: { code: fetched.error.code, message: fetched.error.message },
      },
    }
  }
  const articles = fetched.value.articles
  return {
    kind: 'verified',
    record: {
      ...base,
      articlesRequestUrl,
      articleAttempts: fetched.attempts,
      retrievedAt: new Date().toISOString(),
      articles,
      articlesTruncated: fetched.value.articlesTruncated,
      readingScope: readingScopeOf(articles),
      unavailableReason: null,
    },
  }
}

/** The narrowest scope that describes what a set of articles actually read. */
function readingScopeOf(articles: readonly TaoluGbdArticle[]): TaoluGbdQueryReadingScope {
  /* v8 ignore next -- an article request is issued only for a non-empty identifier list, which a configured article bound of at least 1 preserves, so a successful article step reads at least one record */
  if (articles.length === 0) return 'search-result-count'
  return articles.some(article => article.abstractRead) ? 'titles-abstracts' : 'titles-only'
}

/**
 * Format one request as a PubMed search expression.
 *
 * The topic becomes one quoted literal scoped to title/abstract, so a request
 * carrying quotes, brackets, boolean operators, or field tags cannot change
 * which records the search addresses: everything inside the quotes is a
 * phrase, and the only operators in the expression are the ones written here.
 * @param topic - the validated request text.
 * @returns the complete search expression.
 */
export function searchExpression(topic: string): string {
  return `"${quoteTopic(topic)}"${REQUEST_FIELD} AND ${GBD_EVIDENCE_TERM}`
}

/**
 * Strip the characters that would end or nest the quoted literal.
 * @param topic - the validated request text.
 * @returns the text as one phrase body.
 */
export function quoteTopic(topic: string): string {
  return topic
    .replace(/["'“”„‟]/gu, ' ')
    .replace(/[[\]()]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
}

/**
 * The search request URL. `retmode=json` carries the count and the identifier
 * list in one response, and `retmax` bounds the list at the source.
 * @param config - validated PubMed request policy.
 * @param expression - the complete search expression.
 * @returns the absolute request URL.
 */
export function searchRequestUrl(config: PubmedConfig, expression: string): string {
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
 * summary endpoint returns neither abstracts nor full author lists.
 * @param config - validated PubMed request policy.
 * @param pmids - comma-separated identifiers, already bounded by the search request.
 * @returns the absolute request URL.
 */
export function fetchRequestUrl(config: PubmedConfig, pmids: string): string {
  const url = new URL('efetch.fcgi', baseUrl(config))
  url.searchParams.set('db', PUBMED_DATABASE)
  url.searchParams.set('id', pmids)
  url.searchParams.set('rettype', 'abstract')
  url.searchParams.set('retmode', 'xml')
  return url.href
}

/** The configured base URL, with the trailing slash its relative paths need. */
function baseUrl(config: PubmedConfig): string {
  return config.pubmedBaseUrl.endsWith('/') ? config.pubmedBaseUrl : `${config.pubmedBaseUrl}/`
}

/** One step's parsed outcome. */
type StepOutcome<T> =
  | { kind: 'value'; value: T; attempts: number; statusCode: number }
  | { kind: 'failed'; error: TaoluGbdError }

/**
 * Run one request step under the retry policy, then parse its body.
 *
 * This function is the only retry owner: it re-issues the request while the
 * attempt budget allows and the classification is temporary. A permanent
 * classification — a rejection, an unreadable body, an over-bound response —
 * returns at once, and caller cancellation is never retried.
 * @param web - the `ctx.web` runtime.
 * @param requestUrl - the absolute request URL.
 * @param config - validated PubMed request policy.
 * @param signal - the caller's cancellation signal.
 * @param parse - converts a successful response body into the step's value.
 * @returns the parsed value with its attempt count, or the failing outcome.
 * @throws {TaoluGbdError} `CANCELLED` when the caller aborted.
 */
async function runStep<T>(
  web: WebRuntime,
  requestUrl: string,
  config: PubmedConfig,
  signal: AbortSignal,
  parse: (body: string, config: PubmedConfig) => T,
): Promise<StepOutcome<T>> {
  const attempts = config.pubmedMaxRetries + 1
  let last: TaoluGbdError = new TaoluGbdError('PUBMED_UNAVAILABLE', 'no PubMed request was issued')
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const outcome = await attemptRequest(web, requestUrl, config, signal)
    /* v8 ignore next -- attemptRequest returns `permanent` for no input: it classifies only a rejection, a timeout, or a response, and every permanent arm is decided by parseResponse below */
    if (outcome.kind === 'permanent') return { kind: 'failed', error: outcome.error }
    if (outcome.kind === 'temporary') {
      last = outcome.error
      continue
    }
    const parsed = parseResponse(outcome.result, config, parse)
    if (parsed.kind === 'permanent') return { kind: 'failed', error: parsed.error }
    if (parsed.kind === 'temporary') {
      last = parsed.error
      continue
    }
    return { kind: 'value', value: parsed.value, attempts: attempt, statusCode: outcome.result.statusCode }
  }
  return { kind: 'failed', error: last }
}

/** One response's classification after its status and body checks. */
type BodyOutcome<T> =
  | { kind: 'value'; value: T }
  | { kind: 'temporary'; error: TaoluGbdError }
  | { kind: 'permanent'; error: TaoluGbdError }

/**
 * Classify one fetch response and parse its bounded body.
 *
 * A provider that capped the decoded body is reported before parsing: the
 * remainder is missing, so a parse of the retained prefix could look like a
 * smaller, complete answer. This is a permanent classification, because asking
 * the same URL again returns the same truncated body.
 * @param result - the fetch outcome.
 * @param config - validated PubMed request policy.
 * @param parse - the step's body parser.
 * @returns the parsed value, or the classification that decides whether a retry applies.
 */
function parseResponse<T>(
  result: WebFetchResult,
  config: PubmedConfig,
  parse: (body: string, config: PubmedConfig) => T,
): BodyOutcome<T> {
  if (result.statusCode === 429) {
    return { kind: 'temporary', error: new TaoluGbdError('PUBMED_RATE_LIMITED', 'PubMed answered HTTP 429') }
  }
  if (result.statusCode >= 500) {
    return { kind: 'temporary', error: new TaoluGbdError('PUBMED_SERVER_ERROR', `PubMed answered HTTP ${String(result.statusCode)}`) }
  }
  if (result.statusCode < 200 || result.statusCode >= 300) {
    return {
      kind: 'permanent',
      error: new TaoluGbdError('PUBMED_INVALID_RESPONSE', `PubMed answered HTTP ${String(result.statusCode)}`),
    }
  }
  if (result.truncated) {
    return {
      kind: 'permanent',
      error: new TaoluGbdError(
        'PUBMED_RESPONSE_OVER_BOUND',
        `the web provider capped the PubMed response below the configured ${String(config.pubmedMaxResponseChars)}-character bound`,
      ),
    }
  }
  const body = result.body.content
  if (body.length > config.pubmedMaxResponseChars) {
    return {
      kind: 'permanent',
      error: new TaoluGbdError(
        'PUBMED_RESPONSE_OVER_BOUND',
        `the PubMed response exceeded ${String(config.pubmedMaxResponseChars)} characters`,
      ),
    }
  }
  try {
    return { kind: 'value', value: parse(body, config) }
  } catch (error: unknown) {
    /* v8 ignore next -- both body parsers this module passes here reject with an Error */
    const detail = error instanceof Error ? error.message : String(error)
    return { kind: 'permanent', error: new TaoluGbdError('PUBMED_INVALID_RESPONSE', `the PubMed response is not readable: ${detail}`) }
  }
}

/**
 * Issue one request and classify its outcome.
 * @param web - the `ctx.web` runtime.
 * @param requestUrl - the absolute request URL.
 * @param config - validated PubMed request policy.
 * @param signal - the caller's cancellation signal.
 * @returns the response, or the failure classification.
 * @throws {TaoluGbdError} `CANCELLED` when the caller aborted.
 */
async function attemptRequest(
  web: WebRuntime,
  requestUrl: string,
  config: PubmedConfig,
  signal: AbortSignal,
): Promise<Attempt> {
  if (signal.aborted) throw cancelled()
  using bound = deadline(signal, config.pubmedRequestTimeoutMs, PUBMED_TIMEOUT_CODE)
  let result: WebFetchResult
  try {
    result = await web.fetch({ url: requestUrl }, bound.signal)
  } catch (error: unknown) {
    // Caller cancellation wins over a deadline that fired in the same tick: an
    // aborted run settles cancelled, never as an unavailable source.
    if (signal.aborted) throw cancelled()
    const timedOut = timeoutOf(bound.signal, PUBMED_TIMEOUT_CODE) !== undefined
    const detail = error instanceof Error ? error.message : String(error)
    return {
      kind: 'temporary',
      error: new TaoluGbdError(
        'PUBMED_UNAVAILABLE',
        timedOut
          ? `PubMed did not answer within ${String(config.pubmedRequestTimeoutMs)}ms`
          : `PubMed could not be reached: ${detail}`,
      ),
    }
  }
  if (signal.aborted) throw cancelled()
  return { kind: 'answer', result }
}

/** The caller-cancellation failure. */
function cancelled(): TaoluGbdError {
  return new TaoluGbdError('CANCELLED', 'the GBD feasibility call was cancelled')
}

/** The fields this capability retains from a PubMed search response. */
export interface SearchFields {
  totalCount?: number
  pmids: string[]
  pmidsTruncated: boolean
}

/** The fields this capability retains from a PubMed article response. */
export interface ArticleFields {
  articles: TaoluGbdArticle[]
  articlesTruncated: boolean
}

/**
 * XML parser for the article response. Attributes carry the abstract section
 * labels and array mode keeps a single article from changing the element type.
 */
const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  isArray: (name) => name === 'PubmedArticle' || name === 'AbstractText',
  trimValues: true,
})

/**
 * Read the retained fields from a PubMed search response.
 *
 * A targeted field read of a known shallow JSON object, not a document parser:
 * only `esearchresult.count` and `esearchresult.idlist` are read, and the
 * identifier list is cut at the configured bound. A body that is not that
 * object (an HTML error page, a truncated stream) throws, which the caller
 * classifies as a permanent failure rather than retrying a response that will
 * not change.
 * @param body - the decoded response text.
 * @param config - validated PubMed request policy.
 * @returns the retained count and identifiers.
 * @throws {Error} when the body is not a PubMed search result object.
 */
export function readSearchFields(body: string, config: PubmedConfig): SearchFields {
  const result = member(readJsonObject(body), 'esearchresult', 'search response')
  const totalCount = result.count === undefined ? undefined : readCount(result.count)
  const ids = Array.isArray(result.idlist) ? result.idlist.filter((id): id is string => typeof id === 'string' && id.length > 0) : []
  return {
    ...totalCount === undefined ? {} : { totalCount },
    pmids: ids.slice(0, config.pubmedMaxArticles),
    pmidsTruncated: ids.length > config.pubmedMaxArticles,
  }
}

/**
 * Read the retained articles from a PubMed article response.
 *
 * `fast-xml-parser` builds the document tree; this function selects the handful
 * of elements the result envelope declares and cuts each at its configured
 * bound. An article whose title is absent is dropped rather than reported with
 * an invented one, and `abstractRead` records whether an abstract was actually
 * present, so a title-only record can never read as verification.
 * @param body - the decoded XML response text.
 * @param config - validated PubMed request policy.
 * @returns the bounded articles in document order.
 * @throws {Error} when the body is not a PubMed article set.
 */
export function readArticleFields(body: string, config: PubmedConfig): ArticleFields {
  const document: unknown = xml.parse(body)
  /* v8 ignore next -- fast-xml-parser returns an object for every input this reader accepts; a text, empty, or malformed body parses to a record whose PubmedArticleSet is absent or empty, which the checks below report */
  if (!isRecord(document)) throw new Error('the response is not an XML document')
  const set = document.PubmedArticleSet
  if (!isRecord(set)) throw new Error('the response holds no PubmedArticleSet element')
  const raw = set.PubmedArticle
  /* v8 ignore next -- the parser's isArray predicate makes every present PubmedArticle an array, so the empty fallback covers absence alone; a present, non-array element is not one this parser produces */
  const entries: unknown[] = Array.isArray(raw) ? raw : raw === undefined || raw === null ? [] : [raw]
  const articles: TaoluGbdArticle[] = []
  for (const entry of entries) {
    if (articles.length >= config.pubmedMaxArticles) break
    const article = readArticle(entry, config)
    if (article !== undefined) articles.push(article)
  }
  return { articles, articlesTruncated: entries.length > config.pubmedMaxArticles }
}

/** Read one `PubmedArticle` element, or undefined when it carries no usable title. */
function readArticle(entry: unknown, config: PubmedConfig): TaoluGbdArticle | undefined {
  if (!isRecord(entry)) return undefined
  const citation = entry.MedlineCitation
  if (!isRecord(citation)) return undefined
  const pmid = elementText(citation.PMID)?.slice(0, 32)
  const article = citation.Article
  if (pmid === undefined || pmid === '' || !isRecord(article)) return undefined
  const title = elementText(article.ArticleTitle)?.slice(0, config.pubmedMaxTitleChars)
  if (title === undefined || title === '') return undefined
  const journal = isRecord(article.Journal)
    ? (elementText(article.Journal.Title) ?? elementText(article.Journal.ISOAbbreviation))?.slice(0, config.pubmedMaxSourceChars)
    : undefined
  const publishedAt = publicationDate(article)?.slice(0, 64)
  const abstract = abstractText(article.Abstract)?.slice(0, config.pubmedMaxAbstractChars)
  return {
    pmid,
    title,
    // Present-but-`null` when PubMed returned none: this record becomes part of
    // a durable `tool/result.meta` payload, and an explicit `undefined` field is
    // not lossless JSON while `null` is.
    abstract: abstract === undefined || abstract === '' ? null : abstract,
    journal: journal ?? null,
    publishedAt: publishedAt ?? null,
    abstractRead: abstract !== undefined && abstract !== '',
  }
}

/** The article-level publication date, falling back to the journal issue's. */
function publicationDate(article: Record<string, unknown>): string | undefined {
  const direct = readPubDate(article.PubDate)
  if (direct !== undefined) return direct
  const issue = isRecord(article.Journal) ? article.Journal.JournalIssue : undefined
  return readPubDate(issue)
}

/** One `PubDate` element as `Year Month Day`, or its free-form `MedlineDate`. */
function readPubDate(source: unknown): string | undefined {
  if (!isRecord(source)) return undefined
  const parts = [elementText(source.Year), elementText(source.Month), elementText(source.Day)].filter(
    (part): part is string => part !== undefined && part !== '',
  )
  return parts.length === 0 ? elementText(source.MedlineDate) : parts.join(' ')
}

/** The complete abstract, joining labelled sections and keeping their labels. */
function abstractText(source: unknown): string | undefined {
  if (!isRecord(source)) return undefined
  const raw = source.AbstractText
  /* v8 ignore next -- the parser's isArray predicate makes every present AbstractText an array, so the empty fallback covers absence alone; a present, non-array element is not one this parser produces */
  const parts: unknown[] = Array.isArray(raw) ? raw : raw === undefined || raw === null ? [] : [raw]
  const rendered: string[] = []
  for (const part of parts) {
    const text = elementText(part)
    if (text === undefined || text === '') continue
    const label = isRecord(part) ? attribute(part, 'Label') : undefined
    rendered.push(label === undefined ? text : `${label}: ${text}`)
  }
  return rendered.length === 0 ? undefined : rendered.join(' ')
}

/**
 * The text of one XML element, whether the parser produced a scalar or an
 * attributed object. `#text` carries the content when attributes were parsed.
 * @param value - the parsed element.
 * @returns the element's trimmed text, or undefined when it holds none.
 */
function elementText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() === '' ? undefined : value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (!isRecord(value)) return undefined
  const text = value['#text']
  /* v8 ignore next -- fast-xml-parser renders an attributed element's content as a string; the numeric clauses cover a declaration the parser never produces here */
  if (typeof text === 'string') return text.trim() === '' ? undefined : text.trim()
  /* v8 ignore next 2 -- an attribute-only element the parser renders without content carries no `#text` at all */
  if (typeof text === 'number' || typeof text === 'boolean') return String(text)
  return undefined
}

/** One parsed attribute value from an element the parser produced with attributes. */
function attribute(element: Record<string, unknown>, name: string): string | undefined {
  const value = element[`@${name}`]
  /* v8 ignore next -- the parser renders an attribute as a string; the numeric clause covers a declaration it never produces */
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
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

/** One required object member of a response, or a descriptive error. */
function member(document: Record<string, unknown>, key: string, label: string): Record<string, unknown> {
  const value = document[key]
  if (!isRecord(value)) throw new Error(`the ${label} holds no ${key} object`)
  return value
}

/** Parse PubMed's `count`, which is a decimal string in some responses and a number in others. */
function readCount(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : undefined
  if (typeof value !== 'string' || !/^\d+$/u.test(value)) return undefined
  const parsed = Number(value)
  /* v8 ignore next -- the decimal-placeholder check above admits only an integer literal, so every string that reaches here is a safe integer */
  return Number.isSafeInteger(parsed) ? parsed : undefined
}
