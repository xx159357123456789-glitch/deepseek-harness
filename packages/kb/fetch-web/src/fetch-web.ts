import { JSDOM } from 'jsdom'
import { Readability } from '@mozilla/readability'

/**
 * C: generic web acquisition. Bounded HTML fetch, readability-based main-text
 * extraction, and the metadata the pipeline stores beside the snapshot. The
 * extraction failure path returns the stage that failed instead of a guess.
 */

export type KbWebFetcher = (url: string, init?: RequestInit) => Promise<Response>

export interface KbWebFetchConfig {
  /** Response size cap in bytes; larger responses fail as oversized. */
  readonly maxBytes: number
  /** Whole-fetch timeout in milliseconds. */
  readonly timeoutMs: number
}

export const DEFAULT_WEB_FETCH_CONFIG: KbWebFetchConfig = {
  maxBytes: 5 * 1024 * 1024,
  timeoutMs: 30_000,
}

export interface KbWebExtractResult {
  readonly ok: boolean
  readonly stage: string
  readonly note: string | null
  readonly title: string
  readonly text: string
  /** Page-declared language (html lang attribute), when present. */
  readonly language: string | null
  /** Excerpt count used as a sanity signal, not a quality verdict. */
  readonly textLength: number
}

/**
 * Fetch one page and extract its main text with Readability over jsdom. A
 * non-2xx response, an oversized body, or an extraction that yields no text
 * each fail at a distinct stage so the pipeline records where it stopped.
 */
export async function fetchWebPage(
  url: string,
  config: KbWebFetchConfig,
  fetcher: KbWebFetcher = fetch,
): Promise<KbWebExtractResult> {
  let response: Response
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), config.timeoutMs)
    response = await fetcher(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; KB-ingest/0.1)' },
      signal: controller.signal,
      redirect: 'follow',
    })
    clearTimeout(timer)
  } catch (error) {
    return { ok: false, stage: 'http', note: String(error instanceof Error ? error.message : error), title: '', text: '', language: null, textLength: 0 }
  }
  if (!response.ok) {
    return { ok: false, stage: 'http', note: `HTTP ${response.status}`, title: '', text: '', language: null, textLength: 0 }
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('html')) {
    return { ok: false, stage: 'content-type', note: `unsupported content type: ${contentType || 'missing'}`, title: '', text: '', language: null, textLength: 0 }
  }

  const buffer = await response.arrayBuffer()
  if (buffer.byteLength > config.maxBytes) {
    return { ok: false, stage: 'oversized', note: `response ${buffer.byteLength} bytes over the ${config.maxBytes} cap`, title: '', text: '', language: null, textLength: 0 }
  }

  const html = new TextDecoder('utf-8').decode(buffer)
  let document: Document
  try {
    document = new JSDOM(html, { url: response.url === '' ? url : response.url }).window.document
  } catch (error) {
    return { ok: false, stage: 'parse', note: String(error instanceof Error ? error.message : error), title: '', text: '', language: null, textLength: 0 }
  }

  const language = document.documentElement.getAttribute('lang')
  let article
  try {
    article = new Readability(document.cloneNode(true) as Document).parse()
  } catch (error) {
    return { ok: false, stage: 'extract', note: String(error instanceof Error ? error.message : error), title: '', text: '', language: null, textLength: 0 }
  }
  const text = (article?.textContent ?? '').trim()
  const title = (article?.title ?? '').trim()
  if (text === '') {
    return { ok: false, stage: 'extract-empty', note: 'readability produced no main text', title, text: '', language, textLength: 0 }
  }
  return { ok: true, stage: 'ok', note: null, title, text, language, textLength: text.length }
}
