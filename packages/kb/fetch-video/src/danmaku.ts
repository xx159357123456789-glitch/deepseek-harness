import type { KbDanmakuResult, KbFetcher } from './types.ts'

export type { KbFetcher } from './types.ts'

/**
 * B3: danmaku as assist corpus. Anonymous danmaku was probed 15/15 fetchable
 * (KB-M0-002); it is viewer commentary, never a substitute for subtitles, and
 * is returned only as auxiliary evidence with its count.
 */
export async function fetchDanmaku(
  cid: string,
  fetcher: KbFetcher,
  sampleLimit = 50,
): Promise<KbDanmakuResult> {
  try {
    const response = await fetcher(`https://comment.bilibili.com/${encodeURIComponent(cid)}.xml`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
    })
    if (!response.ok) return { ok: false, count: 0, sample: [], note: `danmaku HTTP ${response.status}` }
    const xml = await response.text()
    const texts: string[] = []
    for (const match of xml.matchAll(/<d[^>]*>([^<]*)<\/d>/g)) {
      const decoded = decodeXmlEntities(match[1] ?? '').trim()
      if (decoded !== '') texts.push(decoded)
    }
    return {
      ok: true,
      count: texts.length,
      sample: texts.slice(0, sampleLimit),
      note: texts.length === 0 ? '弹幕为空（该视频无弹幕）' : null,
    }
  } catch (error) {
    return { ok: false, count: 0, sample: [], note: String(error instanceof Error ? error.message : error) }
  }
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, '\'')
    .replace(/&amp;/g, '&')
}
