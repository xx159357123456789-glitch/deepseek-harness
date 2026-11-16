import { readFileSync } from 'node:fs'
import { bilibiliBvId } from '@deepseek-ai/dsh-kb-source-store'

/**
 * Netscape cookies.txt parsing and the Bilibili web APIs used for subtitle
 * acquisition. All HTTP access goes through the injected fetcher so tests run
 * offline; the fetcher shape matches the global `fetch`.
 */

export type KbFetcher = (url: string, init?: RequestInit) => Promise<Response>

/** Read a cookies.txt and return the `Cookie` header value for a domain. */
export function cookieHeaderFromNetscapeFile(cookiesPath: string, domainSuffix: string): string {
  const text = readFileSync(cookiesPath, 'utf8')
  const pairs: string[] = []
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '' || line.startsWith('#')) continue
    const columns = line.split('\t')
    if (columns.length < 7) continue
    const domain = columns[0] ?? ''
    const name = columns[5] ?? ''
    const value = columns[6] ?? ''
    if (!domain.endsWith(domainSuffix)) continue
    pairs.push(`${name}=${value}`)
  }
  return pairs.join('; ')
}

/** Public metadata of one Bilibili video. */
export interface KbBilibiliVideoInfo {
  readonly bvid: string
  readonly aid: string
  readonly cid: string
  readonly title: string
  readonly durationSeconds: number
}

interface ViewApiResponse {
  readonly code: number
  readonly data?: {
    readonly bvid: string
    readonly aid: number
    readonly cid: number
    readonly title: string
    readonly duration: number
  }
}

/**
 * Fetch video metadata via the anonymous view API (probed in KB-M0-002: this
 * endpoint needs no login and answers with aid/cid/duration).
 */
export async function fetchBilibiliVideoInfo(url: string, fetcher: KbFetcher): Promise<KbBilibiliVideoInfo> {
  const bvid = bilibiliBvId(url)
  if (bvid === null) throw new Error(`not a bilibili video URL: ${url}`)
  const response = await fetcher(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
  })
  if (!response.ok) throw new Error(`view API HTTP ${response.status}`)
  const payload = await response.json() as ViewApiResponse
  if (payload.code !== 0 || payload.data === undefined) {
    throw new Error(`view API rejected the request: code ${payload.code}`)
  }
  return {
    bvid: payload.data.bvid,
    aid: String(payload.data.aid),
    cid: String(payload.data.cid),
    title: payload.data.title,
    durationSeconds: payload.data.duration,
  }
}

interface PlayerApiResponse {
  readonly code: number
  readonly data?: {
    readonly need_login_subtitle?: boolean
    readonly subtitle?: {
      readonly subtitles?: Array<{
        readonly lan?: string
        readonly lan_doc?: string
        readonly ai_status?: number
        readonly subtitle_url?: string
      }>
    }
  }
}

/** Subtitle tracks with protocol-relative URLs made absolute. */
export async function fetchBilibiliSubtitleTracks(
  info: KbBilibiliVideoInfo,
  cookieHeader: string,
  fetcher: KbFetcher,
): Promise<{ tracks: Array<{ language: string; isAi: boolean; url: string }>; needLogin: boolean }> {
  const response = await fetcher(
    `https://api.bilibili.com/x/player/wbi/v2?aid=${info.aid}&cid=${info.cid}`,
    { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', Cookie: cookieHeader } },
  )
  if (!response.ok) throw new Error(`player API HTTP ${response.status}`)
  const payload = await response.json() as PlayerApiResponse
  if (payload.code !== 0 || payload.data === undefined) {
    throw new Error(`player API rejected the request: code ${payload.code}`)
  }
  const offered = payload.data.subtitle?.subtitles ?? []
  return {
    tracks: offered.map(t => ({
      language: t.lan ?? 'unknown',
      isAi: (t.lan ?? '').startsWith('ai-') || t.ai_status === 1,
      url: t.subtitle_url === undefined ? '' : (t.subtitle_url.startsWith('//') ? `https:${t.subtitle_url}` : t.subtitle_url),
    })),
    needLogin: payload.data.need_login_subtitle === true,
  }
}

/** One body item of the ai-subtitle JSON (json3-like) payload. */
interface SubtitleJsonBodyItem {
  readonly from?: number
  readonly to?: number
  readonly content?: string
}

/** Parse the downloaded subtitle JSON into timed segments. */
export function parseSubtitleJson(text: string): Array<{ start: number; end: number; text: string }> {
  const payload = JSON.parse(text) as { body?: SubtitleJsonBodyItem[] }
  const body = payload.body ?? []
  return body
    .map(item => ({ start: item.from ?? 0, end: item.to ?? 0, text: (item.content ?? '').trim() }))
    .filter(item => item.text !== '')
}

/** Parse SRT into timed segments (fallback path served by yt-dlp). */
export function parseSrt(text: string): Array<{ start: number; end: number; text: string }> {
  const toSeconds = (stamp: string): number => {
    const parts = stamp.replace(',', '.').split(':').map(Number)
    if (parts.length !== 3 || parts.some(n => Number.isNaN(n))) return Number.NaN
    return (parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0)
  }
  const segments: Array<{ start: number; end: number; text: string }> = []
  for (const block of text.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/).filter(l => l.trim() !== '')
    if (lines.length < 2) continue
    const timing = lines.find(l => l.includes('-->'))
    if (timing === undefined) continue
    const [fromRaw, toRaw] = timing.split('-->').map(s => s.trim())
    const start = toSeconds(fromRaw ?? '')
    const end = toSeconds(toRaw ?? '')
    if (Number.isNaN(start) || Number.isNaN(end)) continue
    const text = lines.filter(l => !l.includes('-->') && !/^\d+$/.test(l)).join(' ').trim()
    if (text === '') continue
    segments.push({ start, end, text })
  }
  return segments
}
