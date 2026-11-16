import { computeCoverage, guardDuration } from './coverage.ts'
import {
  cookieHeaderFromNetscapeFile,
  fetchBilibiliSubtitleTracks,
  fetchBilibiliVideoInfo,
  parseSubtitleJson,
  type KbFetcher,
} from './bilibili-api.ts'
import type { KbSubtitleOutcome, KbSubtitleTrack, KbVideoFetchConfig } from './types.ts'

/** Track preference: ai-zh first, then any zh, then any ai track, then first. */
function rankTrack(track: KbSubtitleTrack): number {
  const lang = track.language.toLowerCase()
  if (lang === 'ai-zh') return 0
  if (lang.includes('zh')) return 1
  if (lang.startsWith('ai-')) return 2
  return 3
}

/**
 * B1: acquire the Bilibili subtitle track with the login-state cookies,
 * measure coverage, and return the verdict. Failure at any stage returns a
 * structured failure (stage + note) instead of throwing — the pipeline records
 * exactly where acquisition stopped (handover §4).
 */
export async function fetchSubtitles(
  url: string,
  config: KbVideoFetchConfig,
  fetcher: KbFetcher,
): Promise<KbSubtitleOutcome> {
  let info
  try {
    info = await fetchBilibiliVideoInfo(url, fetcher)
  } catch (error) {
    return { ok: false, stage: 'metadata', note: String(error instanceof Error ? error.message : error) }
  }

  const duration = guardDuration(info.durationSeconds, config.maxDurationSeconds)
  if (!duration.accepted) {
    return { ok: false, stage: 'duration-limit', note: duration.note ?? 'duration over the cap' }
  }

  let cookieHeader: string
  try {
    cookieHeader = cookieHeaderFromNetscapeFile(config.cookiesPath, 'bilibili.com')
  } catch (error) {
    return { ok: false, stage: 'cookies', note: String(error instanceof Error ? error.message : error) }
  }

  let tracks: Array<{ language: string; isAi: boolean; url: string }>
  try {
    const offered = await fetchBilibiliSubtitleTracks(info, cookieHeader, fetcher)
    tracks = offered.tracks.filter(t => t.url !== '')
  } catch (error) {
    return { ok: false, stage: 'track-list', note: String(error instanceof Error ? error.message : error) }
  }
  if (tracks.length === 0) {
    return { ok: false, stage: 'no-track', note: '登录态下也未列出任何字幕轨（该视频确无字幕）' }
  }

  const track = [...tracks].sort((a, b) => rankTrack(a) - rankTrack(b))[0]
  if (track === undefined) {
    return { ok: false, stage: 'no-track', note: '字幕轨排序后为空' }
  }
  let segments
  try {
    const response = await fetcher(track.url, { headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://www.bilibili.com/' } })
    if (!response.ok) throw new Error(`subtitle HTTP ${response.status}`)
    segments = parseSubtitleJson(await response.text())
  } catch (error) {
    return { ok: false, stage: 'subtitle-download', note: String(error instanceof Error ? error.message : error) }
  }
  if (segments.length === 0) {
    return { ok: false, stage: 'subtitle-empty', note: '字幕轨存在但内容为空' }
  }

  const coverage = computeCoverage(segments, info.durationSeconds, config.coverageFullThreshold)
  return {
    ok: true,
    cid: info.cid,
    track,
    segments,
    coverage: coverage.coverage,
    coverageState: coverage.coverageState,
    durationSeconds: info.durationSeconds,
    title: info.title,
  }
}
