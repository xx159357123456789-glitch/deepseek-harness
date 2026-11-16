import { describe, expect, it } from 'vitest'
import { computeCoverage, guardDuration } from '../src/coverage.ts'
import { parseSrt, parseSubtitleJson, cookieHeaderFromNetscapeFile } from '../src/bilibili-api.ts'
import { fetchSubtitles } from '../src/subtitles.ts'
import { fetchDanmaku } from '../src/danmaku.ts'
import { writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CONFIG = {
  cookiesPath: 'unused-in-most-tests',
  maxDurationSeconds: 3600,
  coverageFullThreshold: 0.7,
}

describe('computeCoverage', () => {
  it('marks below-threshold coverage as partial (the 7%/19% probe finding)', () => {
    const segments = [{ start: 0, end: 147, text: '前两分钟的话' }]
    expect(computeCoverage(segments, 1983, 0.7)).toEqual({ coverage: 147 / 1983, coverageState: 'partial' })
  })

  it('marks near-full coverage as full', () => {
    const segments = [{ start: 0, end: 706, text: '全程' }]
    expect(computeCoverage(segments, 713, 0.7).coverageState).toBe('full')
  })

  it('treats empty segments or zero duration as partial, never full', () => {
    expect(computeCoverage([], 100, 0.7).coverageState).toBe('partial')
    expect(computeCoverage([{ start: 0, end: 5, text: 'x' }], 0, 0.7).coverageState).toBe('partial')
  })

  it('caps coverage at 1 when the last segment overruns the duration', () => {
    expect(computeCoverage([{ start: 0, end: 120, text: 'x' }], 100, 0.7).coverage).toBe(1)
  })
})

describe('guardDuration (B4)', () => {
  it('accepts sources within the 60-minute cap', () => {
    expect(guardDuration(3600, 3600).accepted).toBe(true)
    expect(guardDuration(120, 3600).accepted).toBe(true)
  })

  it('rejects longer sources with a persistent explanation', () => {
    const result = guardDuration(3900, 3600)
    expect(result.accepted).toBe(false)
    expect(result.note).toContain('65')
    expect(result.note).toContain('60')
  })
})

describe('subtitle payload parsers', () => {
  it('parses the ai-subtitle JSON into timed segments', () => {
    const json = JSON.stringify({ body: [
      { from: 0.2, to: 1.4, content: ' 第一句 ' },
      { from: 1.4, to: 2.0, content: '' },
      { from: 2.0, to: 3.1, content: '第二句' },
      { bad: true },
    ] })
    expect(parseSubtitleJson(json)).toEqual([
      { start: 0.2, end: 1.4, text: '第一句' },
      { start: 2.0, end: 3.1, text: '第二句' },
    ])
  })

  it('parses SRT fallback output', () => {
    const srt = [
      '1',
      '00:00:01,000 --> 00:00:02,500',
      '你好世界',
      '',
      '2',
      '00:00:03,000 --> 00:00:04,200',
      '第二行1',
      '第二行2',
    ].join('\n')
    expect(parseSrt(srt)).toEqual([
      { start: 1, end: 2.5, text: '你好世界' },
      { start: 3, end: 4.2, text: '第二行1 第二行2' },
    ])
  })
})

describe('cookieHeaderFromNetscapeFile', () => {
  it('collects bilibili cookies and never exposes other domains', () => {
    const dir = mkdtempSync(join(tmpdir(), 'kb-cookies-'))
    const file = join(dir, 'cookies.txt')
    writeFileSync(file, [
      '# Netscape HTTP Cookie File',
      '.bilibili.com\tTRUE\t/\tFALSE\t1799999999\tSESSDATA\tsess-value',
      '.bilibili.com\tTRUE\t/\tFALSE\t1799999999\tbili_jct\tjct-value',
      '.example.com\tTRUE\t/\tFALSE\t1799999999\tOTHER\tnot-bilibili',
    ].join('\n'))
    const header = cookieHeaderFromNetscapeFile(file, 'bilibili.com')
    expect(header).toContain('SESSDATA=sess-value')
    expect(header).toContain('bili_jct=jct-value')
    expect(header).not.toContain('not-bilibili')
  })
})

/** Build a fetcher answering a scripted sequence of API calls. */
function scriptedFetcher(routes: Map<string, () => { status: number; body: string }>) {
  return async (url: string): Promise<Response> => {
    const route = routes.get(url) ?? [...routes.entries()].find(([pattern]) => url.startsWith(pattern))?.[1]
    if (route === undefined) throw new Error(`unexpected fetch: ${url}`)
    const response = route()
    return new Response(response.body, { status: response.status })
  }
}

describe('fetchSubtitles stage-by-stage failures and success', () => {
  const viewUrl = 'https://api.bilibili.com/x/web-interface/view?bvid=BV1Gu411P7ge'
  const playerUrl = 'https://api.bilibili.com/x/player/wbi/v2?aid=123&cid=456'

  function viewBody(): string {
    return JSON.stringify({ code: 0, data: { bvid: 'BV1Gu411P7ge', aid: 123, cid: 456, title: '量子计算机', duration: 200 } })
  }

  it('names the metadata stage when the view API fails', async () => {
    const outcome = await fetchSubtitles('https://www.bilibili.com/video/BV1Gu411P7ge', CONFIG, scriptedFetcher(
      new Map([[viewUrl, () => ({ status: 503, body: 'down' })]]),
    ))
    expect(outcome).toMatchObject({ ok: false, stage: 'metadata' })
  })

  it('rejects over-length sources at the duration stage', async () => {
    const outcome = await fetchSubtitles('https://www.bilibili.com/video/BV1Gu411P7ge', CONFIG, scriptedFetcher(
      new Map([[viewUrl, () => ({ status: 200, body: JSON.stringify({ code: 0, data: { bvid: 'BV1Gu411P7ge', aid: 123, cid: 456, title: '长视频', duration: 4000 } }) })]]),
    ))
    expect(outcome).toMatchObject({ ok: false, stage: 'duration-limit' })
  })

  it('reports no-track when the login state yields no subtitle list', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kb-sub3-'))
    const cookiesPath = join(dir, 'cookies.txt')
    writeFileSync(cookiesPath, '.bilibili.com\tTRUE\t/\tFALSE\t1799999999\tSESSDATA\tx\n')
    const outcome = await fetchSubtitles('https://www.bilibili.com/video/BV1Gu411P7ge', { ...CONFIG, cookiesPath }, scriptedFetcher(
      new Map([
        [viewUrl, () => ({ status: 200, body: viewBody() })],
        [playerUrl, () => ({ status: 200, body: JSON.stringify({
          code: 0,
          data: { need_login_subtitle: true, subtitle: { subtitles: [] } },
        }) })],
      ]),
    ))
    expect(outcome).toMatchObject({ ok: false, stage: 'no-track' })
  })

  it('prefers ai-zh, downloads the track, and measures coverage', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kb-sub-'))
    const cookiesPath = join(dir, 'cookies.txt')
    writeFileSync(cookiesPath, '.bilibili.com\tTRUE\t/\tFALSE\t1799999999\tSESSDATA\tx\n')

    const enTrack = { lan: 'ai-en', ai_status: 1, subtitle_url: '//aisubtitle.hdslb.com/en.json' }
    const zhTrack = { lan: 'ai-zh', ai_status: 1, subtitle_url: '//aisubtitle.hdslb.com/zh.json' }
    const routes = new Map([
      [viewUrl, () => ({ status: 200, body: viewBody() })],
      [playerUrl, () => ({ status: 200, body: JSON.stringify({ code: 0, data: { subtitle: { subtitles: [enTrack, zhTrack] } } }) })],
      ['https://aisubtitle.hdslb.com/zh.json', () => ({ status: 200, body: JSON.stringify({ body: [{ from: 0, to: 195, content: '整片台词' }] }) })],
    ])
    const outcome = await fetchSubtitles(
      'https://www.bilibili.com/video/BV1Gu411P7ge',
      { ...CONFIG, cookiesPath },
      scriptedFetcher(routes),
    )
    expect(outcome.ok).toBe(true)
    if (outcome.ok) {
      expect(outcome.track.language).toBe('ai-zh')
      expect(outcome.coverageState).toBe('full')
      expect(outcome.title).toBe('量子计算机')
    }
  })

  it('marks the 7%-style sample as partial coverage', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'kb-sub2-'))
    const cookiesPath = join(dir, 'cookies.txt')
    writeFileSync(cookiesPath, '.bilibili.com\tTRUE\t/\tFALSE\t1799999999\tSESSDATA\tx\n')
    const routes = new Map([
      [viewUrl, () => ({ status: 200, body: JSON.stringify({ code: 0, data: { bvid: 'BV1Gu411P7ge', aid: 123, cid: 456, title: 't', duration: 1983 } }) })],
      [playerUrl, () => ({ status: 200, body: JSON.stringify({ code: 0, data: { subtitle: { subtitles: [{ lan: 'ai-zh', subtitle_url: '//aisubtitle.hdslb.com/zh.json' }] } } }) })],
      ['https://aisubtitle.hdslb.com/zh.json', () => ({ status: 200, body: JSON.stringify({ body: [{ from: 0, to: 147, content: '只有开头的两分钟' }] }) })],
    ])
    const outcome = await fetchSubtitles('https://www.bilibili.com/video/BV1Gu411P7ge', { ...CONFIG, cookiesPath }, scriptedFetcher(routes))
    expect(outcome.ok && outcome.coverageState === 'partial' && outcome.coverage < 0.1).toBe(true)
  })
})

describe('fetchDanmaku', () => {
  it('counts danmaku and decodes entities, returning an assist sample', async () => {
    const xml = '<i><d p="1">第一条</d><d p="2">A&amp;B</d><d p="3"></d></i>'
    const result = await fetchDanmaku('456', async () => new Response(xml, { status: 200 }))
    expect(result.ok).toBe(true)
    expect(result.count).toBe(2)
    expect(result.sample).toEqual(['第一条', 'A&B'])
  })

  it('reports failure without throwing', async () => {
    const result = await fetchDanmaku('456', async () => new Response('', { status: 412 }))
    expect(result.ok).toBe(false)
    expect(result.note).toContain('412')
  })
})
