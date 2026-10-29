/**
 * The pure document engine: XML escaping and newline conversion of injected
 * values, the run-aware paragraph replace ported from the template
 * standardization script, generic marker-token scanning, and the JSZip
 * read/repack round trip.
 */

import { describe, expect, it } from 'vitest'
import {
  applyMarker,
  collectMarkerTokens,
  countOccurrences,
  escapeXmlText,
  paragraphTexts,
  readCommentsXml,
  readDocumentXml,
  repackDocx,
  replaceInParagraph,
  runTextBalance,
  valueToRunXml,
} from '../src/engine.ts'
import { buildDocx } from './fixtures/docx-writer.ts'

describe('escapeXmlText and valueToRunXml', () => {
  it('escapes ampersand first, then angle brackets', () => {
    expect(escapeXmlText('R&D <3> "x"')).toBe('R&amp;D &lt;3&gt; "x"')
    // An already-escaped input is data, not markup: the ampersand is escaped again.
    expect(escapeXmlText('&lt;')).toBe('&amp;lt;')
  })

  it('converts newlines to a run-internal break sequence and escapes each line', () => {
    expect(valueToRunXml('单行')).toBe('单行')
    expect(valueToRunXml('第一行\n第二行')).toBe('第一行</w:t><w:br/><w:t xml:space="preserve">第二行')
    expect(valueToRunXml('a\r\nb\rc')).toBe('a</w:t><w:br/><w:t xml:space="preserve">b</w:t><w:br/><w:t xml:space="preserve">c')
    expect(valueToRunXml('x<y\nz&w')).toBe('x&lt;y</w:t><w:br/><w:t xml:space="preserve">z&amp;w')
  })
})

describe('countOccurrences and paragraphTexts', () => {
  it('counts non-overlapping occurrences and rejects an empty needle', () => {
    expect(countOccurrences('ababab', 'ab')).toBe(3)
    expect(countOccurrences('aaa', 'aa')).toBe(1)
    expect(countOccurrences('nothing here', 'zzz')).toBe(0)
    expect(() => {
      countOccurrences('x', '')
    }).toThrow(/non-empty/)
  })

  it('concatenates run text per non-empty paragraph and drops blank ones', () => {
    const xml = '<w:p><w:r><w:t>乳</w:t></w:r><w:r><w:t>腺癌</w:t></w:r></w:p>'
      + '<w:p><w:r><w:t>   </w:t></w:r></w:p>'
      + '<w:p><w:r><w:t>第二段</w:t></w:r></w:p>'
    expect(paragraphTexts(xml)).toEqual(['乳腺癌', '第二段'])
  })
})

describe('replaceInParagraph', () => {
  it('rewrites a marker split across runs, riding the first covered run', () => {
    const block = '<w:p><w:r><w:t xml:space="preserve">{{研究</w:t></w:r><w:r><w:t>对象}}</w:t></w:r></w:p>'
    expect(replaceInParagraph(block, '{{研究对象}}', '乳腺癌'))
      .toBe('<w:p><w:r><w:t xml:space="preserve">乳腺癌</w:t></w:r><w:r><w:t></w:t></w:r></w:p>')
  })

  it('replaces every occurrence and keeps text outside matches byte-identical', () => {
    const block = '<w:p><w:r><w:t>研究{{疾病}}与{{疾病}}，共两例</w:t></w:r></w:p>'
    expect(replaceInParagraph(block, '{{疾病}}', '乳腺癌')).toBe('<w:p><w:r><w:t>研究乳腺癌与乳腺癌，共两例</w:t></w:r></w:p>')
  })

  it('clears fully covered middle runs and the covered tail of the last run', () => {
    const block = '<w:p><w:r><w:t>{{疾</w:t></w:r><w:r><w:t>病</w:t></w:r><w:r><w:t>名}}后缀</w:t></w:r></w:p>'
    expect(replaceInParagraph(block, '{{疾病名}}', '乳腺癌'))
      .toBe('<w:p><w:r><w:t>乳腺癌</w:t></w:r><w:r><w:t></w:t></w:r><w:r><w:t>后缀</w:t></w:r></w:p>')
  })

  it('returns the block unchanged when the target is absent or there are no runs', () => {
    const block = '<w:p><w:r><w:t>正文</w:t></w:r></w:p>'
    expect(replaceInParagraph(block, '{{疾病}}', 'x')).toBe(block)
    expect(replaceInParagraph('<w:p></w:p>', '{{疾病}}', 'x')).toBe('<w:p></w:p>')
  })

  it('is safe for a replacement containing its own target (no re-scan)', () => {
    const block = '<w:p><w:r><w:t>{{疾病}}</w:t></w:r></w:p>'
    expect(replaceInParagraph(block, '{{疾病}}', '见{{疾病}}原文'))
      .toBe('<w:p><w:r><w:t>见{{疾病}}原文</w:t></w:r></w:p>')
  })
})

describe('applyMarker', () => {
  it('replaces one marker across paragraphs and reports the hit count', () => {
    const xml = '<w:p><w:r><w:t>{{疾病}}队列</w:t></w:r></w:p>'
      + '<w:p><w:r><w:t>无关段落</w:t></w:r></w:p>'
      + '<w:p><w:r><w:t>再谈{{疾</w:t></w:r><w:r><w:t>病}}</w:t></w:r></w:p>'
    const { xml: out, hits } = applyMarker(xml, '{{疾病}}', '乳腺癌')
    expect(hits).toBe(2)
    expect(out).toContain('乳腺癌队列')
    expect(out).toContain('再谈乳腺癌')
    expect(out).toContain('无关段落')
    expect(out).not.toContain('{{疾病}}')
  })

  it('reports zero hits and returns the xml untouched when the marker is absent', () => {
    const xml = '<w:p><w:r><w:t>正文</w:t></w:r></w:p>'
    const { xml: out, hits } = applyMarker(xml, '{{疾病}}', '乳腺癌')
    expect(hits).toBe(0)
    expect(out).toBe(xml)
  })
})

describe('collectMarkerTokens', () => {
  it('collects distinct curly and bracket tokens with counts, count-desc then codepoint order', () => {
    const text = '{{疾病}}与[数据集]，再{{疾病}}；[英文名]、[数据集]。'
    expect(collectMarkerTokens(text)).toEqual([
      { token: '[数据集]', count: 2 },
      { token: '{{疾病}}', count: 2 },
      { token: '[英文名]', count: 1 },
    ])
  })

  it('ignores unbracketed text and over-long bracket spans', () => {
    expect(collectMarkerTokens('没有标记')).toEqual([])
    expect(collectMarkerTokens(`[${'长'.repeat(81)}]`)).toEqual([])
  })
})

describe('runTextBalance', () => {
  it('counts non-self-closing open tags against close tags', () => {
    expect(runTextBalance('<w:t>a</w:t><w:t xml:space="preserve">b</w:t>')).toEqual({ opens: 2, closes: 2 })
    expect(runTextBalance('<w:t/>')).toEqual({ opens: 0, closes: 0 })
    expect(runTextBalance('<w:t>a</w:t><w:t>broken')).toEqual({ opens: 2, closes: 1 })
  })
})

describe('docx zip round trip', () => {
  it('reads document.xml and comments.xml out of a fixture document', async () => {
    const bytes = await buildDocx({ paragraphs: [['第一段']], comments: ['批注[数据集]'] })
    expect(await readDocumentXml(bytes)).toContain('<w:t xml:space="preserve">第一段</w:t>')
    const comments = await readCommentsXml(bytes)
    expect(comments).toContain('批注[数据集]')
  })

  it('returns null comments and throws on a document missing document.xml', async () => {
    const bytes = await buildDocx({ paragraphs: [['只有正文']] })
    expect(await readCommentsXml(bytes)).toBeNull()
    const JSZip = (await import('jszip')).default
    const zip = new JSZip()
    zip.file('word/other.xml', '<x/>')
    const notDocx = await zip.generateAsync({ type: 'nodebuffer' })
    await expect(readDocumentXml(notDocx)).rejects.toThrow(/word\/document\.xml/)
  })

  it('repacks with the new document.xml while every other entry survives byte-identical', async () => {
    const original = await buildDocx({ paragraphs: [['原文{{疾病}}']], comments: ['批注'] })
    const originalXml = await readDocumentXml(original)
    const nextXml = originalXml.replace('{{疾病}}', '乳腺癌')
    const repacked = await repackDocx(original, nextXml)
    expect(await readDocumentXml(repacked)).toBe(nextXml)
    expect(await readCommentsXml(repacked)).toBe(await readCommentsXml(original))
  })
})
