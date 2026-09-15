/**
 * Fixture `ctx.web` runtime and response builders for the package's specs.
 *
 * The specs drive the real reader and the real tool registry; only the external
 * service is replaced. Every request a run issues lands in `requests`, so a
 * spec can assert both what an answer produced and which requests were — or
 * were not — sent.
 */

import type { TaoluLitConfig } from '../../src/types.ts'
import type { TaoluLitArticle, TaoluLitSimilarTopic, TaoluLitVolume } from '../../src/wire.ts'
import type { WebFetchResult, WebRuntime } from '@deepseek-ai/dsh-web'

/** One request a stub runtime received. */
export interface StubRequest {
  href: string
  url: URL
  signal: AbortSignal | undefined
}

/** What one stub runtime answers with, per request. */
export type StubHandler = (request: StubRequest, call: number) => WebFetchResult | Promise<WebFetchResult>

/** A stub runtime plus every request it received, in order. */
export interface StubWeb {
  web: WebRuntime
  requests: StubRequest[]
  /** The decoded `term` parameter of every search request received. */
  terms: () => string[]
}

/**
 * Build a `ctx.web` runtime whose fetch answers through `handler`.
 * @param handler - produces the response for one request.
 * @returns the runtime, its request log, and a reader for the terms it received.
 */
export function stubWeb(handler: StubHandler): StubWeb {
  const requests: StubRequest[] = []
  const web = {
    async fetch(request: { url: string }, signal?: AbortSignal): Promise<WebFetchResult> {
      const url = new URL(request.url)
      const entry = { href: request.url, url, signal }
      requests.push(entry)
      return await handler(entry, requests.length)
    },
  } as unknown as WebRuntime
  return {
    web,
    requests,
    terms: () => requests.map(request => request.url.searchParams.get('term') ?? ''),
  }
}

/** One text response. */
export function textResponse(url: URL, content: string, statusCode = 200, truncated = false): WebFetchResult {
  return { url: url.href, statusCode, truncated, body: { kind: 'text', content } }
}

/** One `esearch` response carrying a count and, optionally, identifiers. */
export function esearchResponse(url: URL, count: number, idlist: readonly string[] = []): WebFetchResult {
  return textResponse(url, JSON.stringify({ esearchresult: { count: String(count), idlist } }))
}

/** One `esummary` entry as PubMed reports it. */
export interface SummaryEntry {
  title?: string | number | null
  source?: string | number | null
  pubdate?: string | number | null
}

/** One `esummary` response over a pmid-keyed result map. */
export function esummaryResponse(url: URL, entries: Readonly<Record<string, SummaryEntry>>): WebFetchResult {
  return textResponse(url, JSON.stringify({ result: entries }))
}

/** A validated configuration with every bound inside its ceiling. */
export function litConfig(overrides: Partial<TaoluLitConfig> = {}): TaoluLitConfig {
  return {
    pubmedBaseUrl: 'https://eutils.example/entrez/eutils/',
    pubmedApiKey: '',
    pubmedRequestTimeoutMs: 1000,
    pubmedMaxRetries: 1,
    pubmedMaxTopArticles: 10,
    pubmedMaxSimilarTopics: 3,
    pubmedMaxTitleChars: 200,
    pubmedMaxSourceChars: 80,
    pubmedMaxResponseChars: 65536,
    maxQueryChars: 300,
    ...overrides,
  }
}

/** One candidate article as a spec's expected value states it. */
export function article(pmid: string, title: string, journal: string | null, year: string | null): TaoluLitArticle {
  return { pmid, title, journal, year }
}

/** One volume as a spec's expected value states it. */
export function volume(totalResults: number, retrievedAt: string): TaoluLitVolume {
  return { totalResults, source: 'pubmed', retrievedAt }
}

/** One measured neighbouring topic as a spec's expected value states it. */
export function similarTopic(topic: string, totalResults: number, ratio: number): TaoluLitSimilarTopic {
  return { topic, totalResults, ratio }
}
