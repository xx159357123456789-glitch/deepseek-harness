/**
 * PubMed reading over the existing `ctx.web` fetch capability.
 *
 * The reader has two bounded steps. `esearch.fcgi` supplies the total record
 * count for an expression and, when asked, the leading identifiers;
 * `esummary.fcgi` supplies the candidate articles those identifiers name. There
 * is no third step: the archived implementation's `efetch` call existed to
 * carry abstracts and keywords, and no field of this capability's result states
 * either.
 *
 * This module is the single owner of the PubMed request policy: it builds both
 * requests, bounds every response and retained field, and decides whether one
 * automatic retry applies. There is no second HTTP client and no direct network
 * access here — `ctx.web.fetch` performs retrieval.
 * @module @deepseek-ai/dsh-tool-literature/pubmed
 */

import { deadline, timeoutOf } from '@deepseek-ai/dsh-timeout'
import type { WebFetchResult, WebRuntime } from '@deepseek-ai/dsh-web'
import type { TaoluLitArticle } from './wire.ts'
import type { PubmedConfig } from './wire.ts'
import { WIRE_BOUNDS } from './wire.ts'
import { TaoluLitError, type TaoluLitErrorCode } from './errors.ts'

export type { PubmedConfig } from './wire.ts'

/** PubMed database both requests address. */
const PUBMED_DATABASE = 'pubmed'
/** Timeout reason code, so a deadline is distinguishable from caller cancellation. */
const PUBMED_TIMEOUT_CODE = 'TAOLU_LIT_PUBMED_TIMEOUT'
/** The one query parameter that must never reach a durable record. */
const API_KEY_PARAM = 'api_key'

/** The reason one reading step produced no result. */
export interface PubmedFailure {
  code: TaoluLitErrorCode
  message: string
}

/** One settled PubMed step, or the reason no answer was obtained. */
export type PubmedAnswer<T> =
  | {
    kind: 'answer'
    value: T
    /**
     * The request URL this answer came from, with the optional API key removed.
     * This module redacts it before an answer leaves, so no caller has to
     * remember to, and the key cannot reach a durable record through any field
     * of any value this module returns.
     */
    requestUrl: string
    /** Requests issued for this step, including retries. */
    attempts: number
    statusCode: number
  }
  | { kind: 'unavailable'; reason: PubmedFailure }

/** What one `esearch` response carries. */
export interface SearchAnswer {
  /** The total record count PubMed reports for the expression. */
  totalCount: number
  /** The leading identifiers, absent when the request asked for none. */
  pmids: string[]
}

/**
 * One request attempt's classification. A transport failure and a deadline are
 * temporary; every response, whatever its status, is an answer whose body check
 * decides the retry.
 */
type Attempt =
  | { kind: 'answer'; result: WebFetchResult }
  | { kind: 'temporary'; error: TaoluLitError }

/** One response's classification after its status and body checks. */
type BodyOutcome<T> =
  | { kind: 'value'; value: T }
  | { kind: 'temporary'; error: TaoluLitError }
  | { kind: 'permanent'; error: TaoluLitError }

/**
 * Run one `esearch` step: the record count for an expression, plus its leading
 * identifiers when `retmax` is positive.
 * @param web - the `ctx.web` runtime whose selected fetch provider performs retrieval.
 * @param expression - the complete PubMed search expression.
 * @param retmax - identifiers to retain; 0 asks for the count alone.
 * @param config - validated PubMed request policy.
 * @param signal - the caller's cancellation signal.
 * @returns the count and identifiers, or the reason no answer was obtained.
 * @throws {TaoluLitError} `CANCELLED` when the caller aborted.
 */
export async function searchPubmed(
  web: WebRuntime,
  expression: string,
  retmax: number,
  config: PubmedConfig,
  signal: AbortSignal,
): Promise<PubmedAnswer<SearchAnswer>> {
  const requestUrl = searchRequestUrl(config, expression, retmax)
  return await runStep(web, requestUrl, config, signal, body => readSearchFields(body, retmax))
}

/**
 * Run one `esummary` step for a bounded identifier list.
 * @param web - the `ctx.web` runtime.
 * @param pmids - the identifiers to read, already bounded by the caller.
 * @param config - validated PubMed request policy.
 * @param signal - the caller's cancellation signal.
 * @returns one article per identifier, or the reason no answer was obtained.
 * @throws {TaoluLitError} `CANCELLED` when the caller aborted.
 */
export async function readArticleSummaries(
  web: WebRuntime,
  pmids: readonly string[],
  config: PubmedConfig,
  signal: AbortSignal,
): Promise<PubmedAnswer<TaoluLitArticle[]>> {
  const requestUrl = summaryRequestUrl(config, pmids)
  return await runStep(web, requestUrl, config, signal, body => readSummaryFields(body, pmids, config))
}

/**
 * The `esearch` request URL. `retmode=json` carries the count and the
 * identifier list in one response, and `retmax` bounds the list at the source.
 * @param config - validated PubMed request policy.
 * @param expression - the complete search expression.
 * @param retmax - identifiers to request; 0 asks for the count alone.
 * @returns the absolute request URL.
 */
export function searchRequestUrl(config: PubmedConfig, expression: string, retmax: number): string {
  const url = new URL('esearch.fcgi', baseUrl(config))
  url.searchParams.set('db', PUBMED_DATABASE)
  url.searchParams.set('term', expression)
  url.searchParams.set('retmode', 'json')
  url.searchParams.set('retmax', String(retmax))
  url.searchParams.set('sort', 'relevance')
  applyApiKey(url, config)
  return url.href
}

/**
 * The `esummary` request URL for a bounded identifier list.
 * @param config - validated PubMed request policy.
 * @param pmids - comma-separated identifiers.
 * @returns the absolute request URL.
 */
export function summaryRequestUrl(config: PubmedConfig, pmids: readonly string[]): string {
  const url = new URL('esummary.fcgi', baseUrl(config))
  url.searchParams.set('db', PUBMED_DATABASE)
  url.searchParams.set('id', pmids.join(','))
  url.searchParams.set('retmode', 'json')
  applyApiKey(url, config)
  return url.href
}

/**
 * The request URL as a returned value may carry it: the optional API key is
 * removed, because a recorded URL outlives the deployment's credential. Only
 * the request builders below ever hold the keyed form, and this function is
 * applied inside {@link runStep} so no exported answer carries it.
 * @param requestUrl - an absolute request URL this module built.
 * @returns the URL without its API key parameter.
 */
function redactedUrl(requestUrl: string): string {
  const url = new URL(requestUrl)
  if (!url.searchParams.has(API_KEY_PARAM)) return requestUrl
  url.searchParams.delete(API_KEY_PARAM)
  return url.href
}

/** The configured base URL, with the trailing slash its relative paths need. */
function baseUrl(config: PubmedConfig): string {
  return config.pubmedBaseUrl.endsWith('/') ? config.pubmedBaseUrl : `${config.pubmedBaseUrl}/`
}

/** Add the optional API key; an empty key leaves the request unauthenticated. */
function applyApiKey(url: URL, config: PubmedConfig): void {
  if (config.pubmedApiKey === '') return
  url.searchParams.set(API_KEY_PARAM, config.pubmedApiKey)
}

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
 * @throws {TaoluLitError} `CANCELLED` when the caller aborted.
 */
async function runStep<T>(
  web: WebRuntime,
  requestUrl: string,
  config: PubmedConfig,
  signal: AbortSignal,
  parse: (body: string) => T,
): Promise<PubmedAnswer<T>> {
  const attempts = config.pubmedMaxRetries + 1
  let last: TaoluLitError = new TaoluLitError('PUBMED_UNAVAILABLE', 'no PubMed request was issued')
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const outcome = await attemptRequest(web, requestUrl, config, signal)
    if (outcome.kind === 'temporary') {
      last = outcome.error
      continue
    }
    const parsed = parseResponse(outcome.result, config, parse)
    if (parsed.kind === 'temporary') {
      last = parsed.error
      continue
    }
    if (parsed.kind === 'permanent') return unavailable(parsed.error)
    return {
      kind: 'answer',
      value: parsed.value,
      // Redacted here rather than by the caller: every answer this module
      // returns is safe to record.
      requestUrl: redactedUrl(requestUrl),
      attempts: attempt,
      statusCode: outcome.result.statusCode,
    }
  }
  return unavailable(last)
}

/** One stable failure outcome. */
function unavailable(error: TaoluLitError): PubmedAnswer<never> {
  return { kind: 'unavailable', reason: { code: error.code, message: error.message } }
}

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
function parseResponse<T>(result: WebFetchResult, config: PubmedConfig, parse: (body: string) => T): BodyOutcome<T> {
  if (result.statusCode === 429) {
    return { kind: 'temporary', error: new TaoluLitError('PUBMED_RATE_LIMITED', 'PubMed answered HTTP 429') }
  }
  if (result.statusCode >= 500) {
    return { kind: 'temporary', error: new TaoluLitError('PUBMED_SERVER_ERROR', `PubMed answered HTTP ${String(result.statusCode)}`) }
  }
  if (result.statusCode < 200 || result.statusCode >= 300) {
    return {
      kind: 'permanent',
      error: new TaoluLitError('PUBMED_INVALID_RESPONSE', `PubMed answered HTTP ${String(result.statusCode)}`),
    }
  }
  if (result.truncated) {
    return {
      kind: 'permanent',
      error: new TaoluLitError(
        'PUBMED_RESPONSE_OVER_BOUND',
        `the web provider capped the PubMed response below the configured ${String(config.pubmedMaxResponseChars)}-character bound`,
      ),
    }
  }
  const body = result.body.content
  if (body.length > config.pubmedMaxResponseChars) {
    return {
      kind: 'permanent',
      error: new TaoluLitError(
        'PUBMED_RESPONSE_OVER_BOUND',
        `the PubMed response exceeded ${String(config.pubmedMaxResponseChars)} characters`,
      ),
    }
  }
  try {
    return { kind: 'value', value: parse(body) }
  } catch (error: unknown) {
    /* v8 ignore next -- both body parsers this module passes here reject with an Error */
    const detail = error instanceof Error ? error.message : String(error)
    return { kind: 'permanent', error: new TaoluLitError('PUBMED_INVALID_RESPONSE', `the PubMed response is not readable: ${detail}`) }
  }
}

/**
 * Issue one request and classify its outcome.
 * @param web - the `ctx.web` runtime.
 * @param requestUrl - the absolute request URL.
 * @param config - validated PubMed request policy.
 * @param signal - the caller's cancellation signal.
 * @returns the response, or the failure classification.
 * @throws {TaoluLitError} `CANCELLED` when the caller aborted.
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
      error: new TaoluLitError(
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
function cancelled(): TaoluLitError {
  return new TaoluLitError('CANCELLED', 'the literature feasibility call was cancelled')
}

/**
 * Read the retained fields from a PubMed search response.
 *
 * A targeted field read of a known shallow JSON object, not a document parser:
 * only `esearchresult.count` and `esearchresult.idlist` are read. A body that is
 * not that object (an HTML error page, a truncated stream) throws, which the
 * caller classifies as a permanent failure rather than retrying a response that
 * will not change.
 * @param body - the decoded response text.
 * @param retmax - identifiers requested; the retained list is cut at this bound.
 * @returns the reported count and the retained identifiers.
 * @throws {Error} when the body is not a PubMed search result object.
 */
export function readSearchFields(body: string, retmax: number): SearchAnswer {
  const document = readJsonObject(body)
  const result = document.esearchresult
  if (!isRecord(result)) throw new Error('the search response holds no esearchresult object')
  const totalCount = readCount(result.count)
  const ids = Array.isArray(result.idlist)
    ? result.idlist.filter((id): id is string => typeof id === 'string' && id !== '')
    : []
  return { totalCount, pmids: ids.slice(0, retmax) }
}

/**
 * Read the retained articles from a PubMed summary response.
 *
 * The archived reader produced one entry per requested identifier, and kept a
 * placeholder title when the source reported none; both are preserved here so a
 * candidate that PubMed indexed without a title still appears as the record
 * that was read. Journal and year are present-but-`null` when the source
 * reported neither: this record becomes part of a durable `tool/result.meta`
 * payload, and an explicit `undefined` field is not lossless JSON while `null`
 * is.
 * @param body - the decoded response text.
 * @param pmids - the identifiers the request asked for, in request order.
 * @param config - validated PubMed request policy.
 * @returns one bounded article per requested identifier.
 * @throws {Error} when the body is not a PubMed summary object.
 */
export function readSummaryFields(body: string, pmids: readonly string[], config: PubmedConfig): TaoluLitArticle[] {
  const document = readJsonObject(body)
  const result = document.result
  if (!isRecord(result)) throw new Error('the summary response holds no result object')
  return pmids.map((pmid) => {
    const summary = result[pmid]
    const fields = isRecord(summary) ? summary : {}
    const title = readText(fields.title) ?? `PubMed article ${pmid}`
    const journal = readText(fields.source)
    const year = readYear(readText(fields.pubdate))
    return {
      pmid: pmid.slice(0, WIRE_BOUNDS.pmid),
      title: title.slice(0, config.pubmedMaxTitleChars),
      journal: journal === undefined ? null : journal.slice(0, config.pubmedMaxSourceChars),
      year: year === null ? null : year.slice(0, WIRE_BOUNDS.year),
    }
  })
}

/** One trimmed, non-empty string field, or undefined when the source carries none. */
function readText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed === '' ? undefined : trimmed
}

/** The four-digit publication year of a PubMed date text, or `null` when it holds none. */
function readYear(pubdate: string | undefined): string | null {
  const match = /^\d{4}/u.exec(pubdate ?? '')
  return match === null ? null : match[0]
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

/** Parse PubMed's required `count`, which is a decimal string in some responses and a number in others. */
function readCount(value: unknown): number {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
  if (typeof value === 'string' && /^\d+$/u.test(value)) {
    const parsed = Number(value)
    /* v8 ignore next -- the decimal-placeholder check above admits only an integer literal, so every string that reaches here is a safe integer */
    if (Number.isSafeInteger(parsed)) return parsed
  }
  throw new Error('the PubMed search response count is missing or malformed')
}
