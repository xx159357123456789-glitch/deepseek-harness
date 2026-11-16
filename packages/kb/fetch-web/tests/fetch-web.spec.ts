import { describe, expect, it } from 'vitest'
import { fetchWebPage, DEFAULT_WEB_FETCH_CONFIG } from '../src/fetch-web.ts'

const PAGE = `<!doctype html>
<html lang="zh-CN">
<head><title>文章标题 | 例站</title></head>
<body>
  <nav>导航 导航 导航</nav>
  <article><h1>文章标题</h1><p>${'正文第一段，讲的是提示注入防御的必要性。'.repeat(4)}</p><p>第二段内容。</p></article>
  <footer>版权所有</footer>
</body>
</html>`

function htmlFetcher(body: string, status = 200, contentType = 'text/html; charset=utf-8') {
  return async (): Promise<Response> => new Response(body, { status, headers: { 'content-type': contentType } })
}

describe('fetchWebPage', () => {
  it('extracts main text and title from a real-shaped page', async () => {
    const result = await fetchWebPage('https://example.com/post/1', DEFAULT_WEB_FETCH_CONFIG, htmlFetcher(PAGE))
    expect(result.ok).toBe(true)
    expect(result.title).toContain('文章标题')
    expect(result.language).toBe('zh-CN')
    expect(result.text).toContain('提示注入防御的必要性')
    expect(result.text).not.toContain('导航 导航')
  })

  it('fails at the http stage on non-2xx', async () => {
    const result = await fetchWebPage('https://example.com/x', DEFAULT_WEB_FETCH_CONFIG, htmlFetcher('', 404))
    expect(result).toMatchObject({ ok: false, stage: 'http', note: 'HTTP 404' })
  })

  it('fails at the content-type stage for non-HTML responses', async () => {
    const result = await fetchWebPage('https://example.com/file.pdf', DEFAULT_WEB_FETCH_CONFIG, htmlFetcher('%PDF', 200, 'application/pdf'))
    expect(result).toMatchObject({ ok: false, stage: 'content-type' })
  })

  it('fails at the oversized stage over the byte cap', async () => {
    const result = await fetchWebPage('https://example.com/big', { ...DEFAULT_WEB_FETCH_CONFIG, maxBytes: 100 }, htmlFetcher(PAGE))
    expect(result).toMatchObject({ ok: false, stage: 'oversized' })
  })

  it('fails at the extract stage when readability finds no article', async () => {
    const empty = '<html><body><script>var x=1</script><div></div></body></html>'
    const result = await fetchWebPage('https://example.com/empty', DEFAULT_WEB_FETCH_CONFIG, htmlFetcher(empty))
    expect(result.ok).toBe(false)
    expect(['extract-empty', 'extract', 'parse']).toContain(result.stage)
  })

  it('fails at the http stage when the fetcher throws', async () => {
    const result = await fetchWebPage('https://example.com/down', DEFAULT_WEB_FETCH_CONFIG, async () => {
      throw new Error('ECONNREFUSED')
    })
    expect(result).toMatchObject({ ok: false, stage: 'http' })
    expect(result.note).toContain('ECONNREFUSED')
  })
})
