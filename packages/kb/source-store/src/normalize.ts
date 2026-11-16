import { createHash } from 'node:crypto'

/**
 * URL normalization and platform detection for ingest idempotency.
 *
 * The idempotency key is the normalized URL plus the content hash (handover
 * §7): the same URL with unchanged content reuses the existing source, and the
 * same URL with changed content becomes a new version. Normalization removes
 * share/tracking decoration only — never anything that can select different
 * content (the Bilibili `p` page parameter is kept).
 */

const TRACKING_PARAM_PREFIXES = [
  'utm_',
  'spm_',
  'share_',
  'vd_source',
  'fr=',
  'from=',
  'refer=',
  'ref=',
  'fbclid',
  'gclid',
  'icg',
  'rid',
] as const

/** Query parameters that select real content and survive normalization. */
const KEPT_BILIBILI_PARAMS = new Set(['p'])

export class KbNormalizeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'KbNormalizeError'
  }
}

/**
 * Detect the platform from the URL. Bilibili is the exercised platform of this
 * milestone; everything else is `web` until a dedicated fetcher exists.
 */
export function detectPlatform(url: string): 'bilibili' | 'web' {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new KbNormalizeError(`not an absolute URL: ${url}`)
  }
  const host = parsed.hostname.toLowerCase()
  if (host.endsWith('bilibili.com') || host.endsWith('b23.tv')) return 'bilibili'
  return 'web'
}

function isTrackingParam(key: string): boolean {
  const lower = key.toLowerCase()
  return TRACKING_PARAM_PREFIXES.some(p => lower === p || lower.startsWith(p))
}

/**
 * Normalize a source URL: lowercase host, drop the fragment and tracking
 * params, keep Bilibili's `p` page selector, sort remaining params, drop the
 * default port, and strip a trailing slash on an empty path.
 */
export function normalizeUrl(rawUrl: string): string {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new KbNormalizeError(`not an absolute URL: ${rawUrl}`)
  }
  parsed.hash = ''
  parsed.hostname = parsed.hostname.toLowerCase()
  if ((parsed.protocol === 'http:' && parsed.port === '80') || (parsed.protocol === 'https:' && parsed.port === '443')) {
    parsed.port = ''
  }

  const kept: Array<[string, string]> = []
  const platform = detectPlatform(rawUrl)
  for (const [key, value] of parsed.searchParams.entries()) {
    const keepsValue = (platform === 'bilibili' && KEPT_BILIBILI_PARAMS.has(key.toLowerCase())) ||
      (!isTrackingParam(key) && !key.startsWith('spm_'))
    if (keepsValue) kept.push([key, value])
  }
  kept.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
  parsed.search = ''
  for (const [key, value] of kept) parsed.searchParams.append(key, value)

  let out = parsed.toString()
  if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
    parsed.pathname = parsed.pathname.slice(0, -1)
    out = parsed.toString()
  }
  return out
}

/** SHA-256 hex digest of the snapshot text — the content half of the idempotency key. */
export function contentHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** Extract the Bilibili BV id from a Bilibili URL, or null elsewhere. */
export function bilibiliBvId(url: string): string | null {
  if (detectPlatform(url) !== 'bilibili') return null
  const match = /\/video\/(BV[0-9A-Za-z]{10})/.exec(url)
  return match?.[1] ?? null
}
