/**
 * DOI verification and citation lookup over CrossRef and doi.org, following
 * the `verify_dois` and `crossref_lookup` helpers of the Open-Science
 * literature-review skill kernel (resources/skills/literature-review/kernel.py
 * in the Open-Science checkout).
 *
 * Retrieval goes through the existing `ctx.web` fetch capability, as the
 * PubMed reader does; there is no second HTTP client and no direct network
 * access here. The `ctx.web` request carries a URL alone, so the doi.org
 * fallback issues a plain GET rather than the kernel's redirectless HEAD: a
 * registered DOI then answers below 400 (its redirect target, or the origin's
 * 2xx/3xx) and an unregistered one answers 404, which preserves the verdict
 * semantics. Those semantics are the kernel's: `ok: true` resolves, `ok:
 * false` does not resolve and is likely fabricated or mistyped, and `ok:
 * null` could not be verified and must not be flagged as fabricated.
 * @module @deepseek-ai/dsh-tool-literature/doi-verify
 */

import { z } from 'zod'
import type { WebFetchResult, WebRuntime } from '@deepseek-ai/dsh-web'

/** Response of one DOI verification, or the reason it is inconclusive. */
export interface DoiVerification {
  /** `true` resolves, `false` likely fabricated or mistyped, `null` unverified. */
  ok: boolean | null
  title?: string
  authors?: string | null
  year?: number | null
  journal?: string
  /** Present only on a CrossRef hit: `true` flags retraction-related metadata. */
  retracted?: boolean | null
  /** Which registry decided the verdict. */
  registry?: 'crossref' | 'non-crossref'
  error?: string
}

/** One CrossRef bibliographic lookup hit, or `null` when nothing matched. */
export interface CrossrefLookup {
  doi: string | null
  title: string
  authors: string | null
  year: number | null
  score: number | null
}

/** Policy for one verification or lookup run: timeouts and response bounds. */
export interface DoiVerifyConfig {
  /** Cooperative timeout of one request, ms. */
  requestTimeoutMs: number
  /** Characters retained from a title or journal name. */
  maxFieldChars: number
  /** Characters of the response body a parse may read. */
  maxResponseChars: number
}

/** Default policy for a verification run. */
export const DEFAULT_DOI_VERIFY_CONFIG: DoiVerifyConfig = {
  requestTimeoutMs: 15_000,
  maxFieldChars: 512,
  maxResponseChars: 65536,
}

/** The fields this module reads from a CrossRef `message` record. */
const crossrefMessageSchema = z.object({
  title: z.array(z.string()).nullish(),
  'container-title': z.array(z.string()).nullish(),
  author: z.array(z.object({
    family: z.string().nullish(),
    name: z.string().nullish(),
  })).nullish(),
  published: z.object({
    'date-parts': z.array(z.array(z.number().nullish())).nullish(),
  }).nullish(),
  subtype: z.string().nullish(),
  'updated-by': z.array(z.object({ type: z.string().nullish() })).nullish(),
  'update-to': z.array(z.object({ type: z.string().nullish() })).nullish(),
  DOI: z.string().nullish(),
  score: z.number().nullish(),
})

/** The fields this module reads from a CrossRef works-list response. */
const crossrefListSchema = z.object({
  message: z.object({
    items: z.array(crossrefMessageSchema),
  }),
})

/** The fields this module reads from a CrossRef single-work response. */
const crossrefWorkSchema = z.object({ message: crossrefMessageSchema })

/**
 * The kernel's DOI suffix policy: no registration agency uses empty, dot, or
 * dot-dot path segments. The whole string is decoded first, so an encoded
 * `%2E%2E` surfaces as a `..` segment.
 */
function hasDotSegment(doi: string): boolean {
  const decoded = decodeURIComponent(doi)
  return decoded.split('/').slice(1).some(seg => seg === '' || seg === '.' || seg === '..')
}

/**
 * URL-encode a DOI path, unquoting each segment first so a pre-encoded
 * `%28` stays single-encoded (callers may pass either form).
 * @param doi - the DOI.
 * @returns the encoded DOI path.
 */
export function encodeDoiPath(doi: string): string {
  return doi.split('/')
    .map(seg => {
      // urllib quote(safe="") also encodes these marks, which encodeURIComponent leaves bare.
      return encodeURIComponent(decodeURIComponent(seg)).replace(/[()'!*~]/g, ch => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)
    })
    .join('/')
}

/** Collapse an author list to the kernel's note form: first three names, then `et al.` */
function shortAuthors(names: readonly (string | null | undefined)[]): string | null {
  const kept = names.map(n => n?.trim() ?? '').filter(n => n !== '')
  if (kept.length === 0) return null
  const more = names.length > 3 || kept.length < names.length
  return kept.slice(0, 3).join('; ') + (more ? ' et al.' : '')
}

/** The publication year from a CrossRef `message` record, or `null`. */
function crossrefYear(message: z.infer<typeof crossrefMessageSchema>): number | null {
  const first = message.published?.['date-parts']?.[0]?.[0]
  return typeof first === 'number' && Number.isSafeInteger(first) ? first : null
}

/** Retraction-related metadata from the fields the kernel checks. */
function isRetracted(message: z.infer<typeof crossrefMessageSchema>): boolean {
  const types = [...message['updated-by'] ?? [], ...message['update-to'] ?? []]
    .map(u => u.type ?? '')
  if (types.some(t => t.toLowerCase().includes('retract'))) return true
  if ((message.subtype ?? '').toLowerCase() === 'retraction') return true
  return (message.title?.[0] ?? '').toUpperCase().startsWith('RETRACTED')
}

/**
 * Fetch a URL and return the parsed JSON body, or `null` on any failure:
 * a non-2xx status, an over-bound body, or an unparsable body all read as
 * "this lookup obtained nothing", which the callers classify further.
 */
async function fetchJson(web: WebRuntime, url: string, config: DoiVerifyConfig, signal: AbortSignal): Promise<unknown> {
  let result: WebFetchResult
  try {
    result = await web.fetch({ url }, AbortSignal.any([signal, AbortSignal.timeout(config.requestTimeoutMs)]))
  } catch {
    return null
  }
  if (result.statusCode < 200 || result.statusCode >= 300) return null
  const body = result.body.content
  if (body.length > config.maxResponseChars) return null
  try {
    return JSON.parse(body) as unknown
  } catch {
    return null
  }
}

/**
 * GET a doi.org URL and return its final status: the seam follows redirects,
 * so a registered DOI lands below 400 and an unregistered one answers 404.
 * @returns the status code, or `null` when no status could be obtained.
 */
async function resolveStatus(web: WebRuntime, url: string, config: DoiVerifyConfig, signal: AbortSignal): Promise<number | null> {
  try {
    const result = await web.fetch({ url }, AbortSignal.any([signal, AbortSignal.timeout(config.requestTimeoutMs)]))
    return result.statusCode
  } catch {
    return null
  }
}

/**
 * Verify each DOI against CrossRef, with a doi.org fallback for
 * DataCite/mEDRA/arXiv DOIs — the kernel's `verify_dois`.
 * @param web - the `ctx.web` runtime whose selected fetch provider performs retrieval.
 * @param dois - the DOIs to verify; one result per input, in input order.
 * @param config - request policy; omit for the defaults.
 * @param signal - the caller's cancellation signal.
 * @returns one {@link DoiVerification} per input DOI.
 */
export async function verifyDois(
  web: WebRuntime,
  dois: readonly string[],
  config: DoiVerifyConfig = DEFAULT_DOI_VERIFY_CONFIG,
  signal: AbortSignal = new AbortController().signal,
): Promise<DoiVerification[]> {
  const results: DoiVerification[] = []
  for (const raw of dois) {
    const doi = raw.trim()
    // Reject up-front so a server/CDN that dot-segment-normalizes cannot make a
    // fabricated identifier appear to resolve.
    if (hasDotSegment(doi)) {
      results.push({ ok: false, error: 'dot-segment in DOI' })
      continue
    }
    const encoded = encodeDoiPath(doi)
    const work = await fetchJson(web, `https://api.crossref.org/works/${encoded}`, config, signal)
    const parsed = crossrefWorkSchema.safeParse(work)
    if (parsed.success) {
      const m = parsed.data.message
      const journal = (m['container-title']?.[0] ?? '').slice(0, config.maxFieldChars)
      results.push({
        ok: true,
        title: (m.title?.[0] ?? '').slice(0, config.maxFieldChars),
        authors: shortAuthors((m.author ?? []).map(a => a.family ?? a.name ?? '')),
        year: crossrefYear(m),
        ...(journal === '' ? {} : { journal }),
        retracted: isRetracted(m),
        registry: 'crossref',
      })
      continue
    }
    // CrossRef miss or transient — doi.org is the authoritative resolver
    // across all registration agencies, so its verdict decides `ok`.
    const code = await resolveStatus(web, `https://doi.org/${encoded}`, config, signal)
    if (code !== null && code >= 200 && code < 400) {
      results.push({ ok: true, registry: 'non-crossref', retracted: null })
    } else if (code === 404) {
      results.push({ ok: false })
    } else {
      results.push({ ok: null, error: 'unverified (network)', retracted: null })
    }
  }
  return results
}

/**
 * Find a DOI from a free-text citation (author/title/year) — the kernel's
 * `crossref_lookup`: the alternative to guessing a DOI.
 * @param web - the `ctx.web` runtime.
 * @param refString - the citation text.
 * @param config - request policy; omit for the defaults.
 * @param signal - the caller's cancellation signal.
 * @returns the top CrossRef match, or `null` when nothing matched or the lookup failed.
 */
export async function crossrefLookup(
  web: WebRuntime,
  refString: string,
  config: DoiVerifyConfig = DEFAULT_DOI_VERIFY_CONFIG,
  signal: AbortSignal = new AbortController().signal,
): Promise<CrossrefLookup | null> {
  const url = `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(refString)}&rows=1`
  const body = await fetchJson(web, url, config, signal)
  const parsed = crossrefListSchema.safeParse(body)
  if (!parsed.success) return null
  const m = parsed.data.message.items[0]
  if (m === undefined) return null
  return {
    doi: m.DOI ?? null,
    title: (m.title?.[0] ?? '').slice(0, config.maxFieldChars),
    authors: shortAuthors((m.author ?? []).map(a => a.family ?? a.name ?? '')),
    year: crossrefYear(m),
    score: m.score ?? null,
  }
}
