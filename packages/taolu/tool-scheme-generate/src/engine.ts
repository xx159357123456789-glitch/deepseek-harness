/**
 * The pure document engine: value escaping, the run-aware slot fill, generic
 * marker scanning, and the JSZip read/repack round trip.
 *
 * The replacement algorithm is the run-aware one ported from
 * `scripts/template-standardize.ts` (which validated it on the GSFM golden
 * sample): Word freely splits one phrase across `<w:t>` runs — 110 of the
 * shipped corpus's markers are split this way — so matching runs on the
 * concatenated paragraph text and rewriting the covered spans keeps every
 * character outside a match byte-identical. The script is not a package and
 * cannot be imported across the boundary, so the algorithm lives here.
 * @module @deepseek-ai/dsh-tool-scheme-generate/engine
 */

import JSZip from 'jszip'

const WT_RUN = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g
const WT_OPEN = /<w:t(?:\s[^>]*)?>/g
const PARAGRAPH_BLOCK = /<w:p[\s\S]*?<\/w:p>/g
const CURLY_TOKEN = /\{\{[^{}]*\}\}/g
const BRACKET_TOKEN = /\[[^[\]\n]{1,80}\]/g

/**
 * Escape one value for injection into `<w:t>` text. Only the three characters
 * that can break XML text are escaped (`&` first, then `<`, `>`); quotes are
 * legal in text and stay verbatim.
 * @param value - the raw value.
 * @returns the XML-safe text.
 */
export function escapeXmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * Convert one caller value into the replacement payload for a covered run.
 * Each line is escaped; lines are joined by `</w:t><w:br/><w:t
 * xml:space="preserve">` so a multi-line value becomes sibling break elements
 * inside the same run — valid OOXML that inherits the run's formatting.
 * @param value - the raw value (CRLF/CR are normalized to LF first).
 * @returns the replacement payload.
 */
export function valueToRunXml(value: string): string {
  const lines = value.replace(/\r\n?/g, '\n').split('\n')
  return lines.map(escapeXmlText).join('</w:t><w:br/><w:t xml:space="preserve">')
}

/**
 * Concatenated `<w:t>` text of one XML fragment (usually a paragraph block).
 * @param fragment - raw XML fragment.
 * @returns the visible text of every run in the fragment, joined.
 */
function runTextConcat(fragment: string): string {
  let text = ''
  // The capture group always participates in a WT_RUN match, so no runtime
  // fallback exists; the cast states that regex invariant.
  for (const match of fragment.matchAll(WT_RUN)) text += match[1] as string
  return text
}

/**
 * Visible text of every non-empty paragraph, in document order.
 * @param xml - full `word/document.xml` content.
 * @returns one entry per paragraph whose text is not blank.
 */
export function paragraphTexts(xml: string): string[] {
  return xml.split('</w:p>')
    .map(part => runTextConcat(part))
    .filter(text => text.trim() !== '')
}

/**
 * Count of non-overlapping occurrences of a literal string.
 * @param haystack - text to scan.
 * @param needle - non-empty literal to count.
 * @returns number of occurrences.
 */
export function countOccurrences(haystack: string, needle: string): number {
  if (needle.length === 0) throw new Error('countOccurrences: needle must be non-empty')
  return haystack.split(needle).length - 1
}

/**
 * Balance of `<w:t>` open tags (self-closing `<w:t/>` excluded: its `/` fails
 * the open-tag pattern's whitespace branch) against `</w:t>` close tags. The
 * structure gate requires equality.
 * @param xml - raw XML content.
 * @returns the open and close tag counts.
 */
export function runTextBalance(xml: string): { opens: number; closes: number } {
  return { opens: (xml.match(WT_OPEN) ?? []).length, closes: countOccurrences(xml, '</w:t>') }
}

/**
 * Run-aware replace-all inside one `<w:p>` block. Matches are located on the
 * concatenated paragraph text and the covered spans are rewritten (the
 * replacement rides the first covered run's formatting), so every character
 * outside a match stays byte-identical. Self-referential replacements are safe
 * because nothing re-scans after the rebuild.
 * @param block - raw XML of one `<w:p>…</w:p>` block.
 * @param target - literal text to replace.
 * @param replacement - replacement payload (already XML-safe).
 * @returns the block with every occurrence of `target` replaced.
 */
export function replaceInParagraph(block: string, target: string, replacement: string): string {
  const spans = [...block.matchAll(WT_RUN)]
  if (spans.length === 0) return block
  // Invariants the casts below state (they carry no runtime fallback): `spans`
  // is non-empty here; the regex capture group always participates; `map`
  // holds one entry per `concat` character, so every index derived from an
  // `indexOf` hit resolves; `matchAll` matches always carry their index.
  const inners = spans.map(span => span[1] as string)
  let concat = ''
  const map: Array<{ spanIdx: number; offsetInSpan: number }> = []
  inners.forEach((inner, spanIdx) => {
    for (let i = 0; i < inner.length; i += 1) map.push({ spanIdx, offsetInSpan: i })
    concat += inner
  })
  const hits: number[] = []
  for (let at = concat.indexOf(target); at >= 0; at = concat.indexOf(target, at + target.length)) hits.push(at)
  if (hits.length === 0) return block
  // Edit ops in ORIGINAL per-span coordinates, applied right-to-left so
  // earlier offsets stay valid.
  const ops = new Map<number, Array<{ start: number; end: number; text: string }>>()
  const addOp = (spanIdx: number, start: number, end: number, text: string): void => {
    const list = ops.get(spanIdx) ?? []
    list.push({ start, end, text })
    ops.set(spanIdx, list)
  }
  for (const at of hits) {
    const end = at + target.length
    const first = map[at] as { spanIdx: number; offsetInSpan: number }
    const last = map[end - 1] as { spanIdx: number; offsetInSpan: number }
    if (first.spanIdx === last.spanIdx) {
      addOp(first.spanIdx, first.offsetInSpan, last.offsetInSpan + 1, replacement)
    } else {
      addOp(first.spanIdx, first.offsetInSpan, (inners[first.spanIdx] as string).length, replacement)
      for (let k = first.spanIdx + 1; k < last.spanIdx; k += 1) addOp(k, 0, (inners[k] as string).length, '')
      addOp(last.spanIdx, 0, last.offsetInSpan + 1, '')
    }
  }
  for (const [spanIdx, list] of ops) {
    list.sort((a, b) => b.start - a.start)
    let inner = inners[spanIdx] as string
    for (const op of list) inner = inner.slice(0, op.start) + op.text + inner.slice(op.end)
    inners[spanIdx] = inner
  }
  const firstSpan = spans[0] as RegExpMatchArray & { index: number }
  let out = block.slice(0, firstSpan.index)
  let cursor = firstSpan.index
  spans.forEach((span, i) => {
    const at = (span as { index: number }).index
    // The open-tag length derives from the ORIGINAL inner length: w:t text is
    // XML-escaped, so '<' inside it is impossible and this recovers exactly
    // `<w:t …>`.
    const openLen = span[0].length - (span[1] as string).length - '</w:t>'.length
    out += block.slice(cursor, at) + span[0].slice(0, openLen) + (inners[i] as string) + '</w:t>'
    cursor = at + span[0].length
  })
  return out + block.slice(cursor)
}

/**
 * Apply one marker replacement across the whole document, paragraph block by
 * block.
 * @param xml - full document XML.
 * @param find - the literal marker text.
 * @param replacement - the replacement payload (already XML-safe).
 * @returns the rewritten XML and the number of replaced occurrences.
 */
export function applyMarker(xml: string, find: string, replacement: string): { xml: string; hits: number } {
  let hits = 0
  const next = xml.replace(PARAGRAPH_BLOCK, (block) => {
    const inBlock = countOccurrences(runTextConcat(block), find)
    if (inBlock === 0) return block
    hits += inBlock
    return replaceInParagraph(block, find, replacement)
  })
  return { xml: next, hits }
}

/** One distinct marker token in a text and its total count. */
export interface MarkerToken {
  token: string
  count: number
}

/**
 * Distinct generic marker tokens in a flat text — `{{…}}` curly tokens and
 * `[…]` bracket tokens — with their counts, sorted by count (desc) then by
 * codepoint for a stable, host-independent order.
 * @param text - the flat text to scan.
 * @returns the distinct tokens with counts.
 */
export function collectMarkerTokens(text: string): MarkerToken[] {
  const counts = new Map<string, number>()
  const bump = (token: string): void => {
    counts.set(token, (counts.get(token) ?? 0) + 1)
  }
  for (const match of text.matchAll(CURLY_TOKEN)) bump(match[0])
  for (const match of text.matchAll(BRACKET_TOKEN)) bump(match[0])
  return [...counts.entries()]
    .map(([token, count]) => ({ token, count }))
    .sort((a, b) => b.count - a.count || (a.token < b.token ? -1 : 1))
}

/**
 * Read `word/document.xml` out of a docx byte stream.
 * @param docxBytes - raw .docx content.
 * @returns the document XML.
 */
export async function readDocumentXml(docxBytes: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(docxBytes)
  const entry = zip.file('word/document.xml')
  if (entry === null) throw new Error('输入不是有效的 docx：缺少 word/document.xml')
  return entry.async('string')
}

/**
 * Read `word/comments.xml` out of a docx byte stream, when the document
 * carries comments at all.
 * @param docxBytes - raw .docx content.
 * @returns the comments XML, or `null` for a comment-free document.
 */
export async function readCommentsXml(docxBytes: Buffer): Promise<string | null> {
  const zip = await JSZip.loadAsync(docxBytes)
  const entry = zip.file('word/comments.xml')
  if (entry === null) return null
  return entry.async('string')
}

/**
 * Rebuild the docx zip with a replaced document.xml. Only the one entry
 * changes; every other zip member is carried over as-is.
 * @param docxBytes - original .docx content.
 * @param documentXml - the new document XML.
 * @returns the rebuilt .docx bytes.
 */
export async function repackDocx(docxBytes: Buffer, documentXml: string): Promise<Buffer> {
  const zip = await JSZip.loadAsync(docxBytes)
  zip.file('word/document.xml', documentXml)
  const options: JSZip.JSZipGeneratorOptions<'nodebuffer'> = { type: 'nodebuffer', compression: 'DEFLATE' }
  return zip.generateAsync(options)
}
