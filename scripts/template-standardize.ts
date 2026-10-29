/**
 * Template standardization engine: applies an AI-produced find/replace mapping
 * to a raw scheme .docx, rewrites only the matched runs, and self-verifies the
 * result through six gates before the output may be delivered. Gates that stay
 * green are the machine proof that nothing outside the mapped slots changed;
 * any red gate names the offending mapping and blocks the output file.
 *
 * The replacement algorithm is the run-aware one validated on the GSFM golden
 * sample: Word freely splits one phrase across <w:t> runs, so matching runs on
 * the concatenated paragraph text and rewriting the covered spans keeps every
 * character outside a match byte-identical.
 *
 * CLI:
 *   tsx scripts/template-standardize.ts extract --docx <path>
 *   tsx scripts/template-standardize.ts apply --docx <path> --mapping <mapping.json> --out <path> [--dict <path>] [--report <path>]
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import JSZip from 'jszip'

/** One find/replace rule produced by the AI slot-recognition step. */
export interface TemplateMapping {
  /** Literal text to locate inside the document's concatenated run text. */
  find: string
  /** Literal replacement text; may embed `{{...}}` placeholders. */
  replace: string
  /** Asserted number of occurrences of {@link find} in the original document. */
  expected: number
}

/** The six self-verification gates, in report order. */
export type GateId = 'G1' | 'G2' | 'G3' | 'G4' | 'G5' | 'G6'

/** A single gate violation, naming the gate and the mapping that caused it. */
export interface GateError {
  gate: GateId
  message: string
}

/** Variable dictionary consumed by the G3 closure gate (template-vars.json). */
export interface TemplateDictionary {
  version: number
  description: string
  sources: string[]
  curly: Record<string, { description: string; example: string; appliesTo: string[]; source: string }>
  bracketMarkers: Array<{ name: string; pattern: string; meaning: string; example: string }>
  hints: Array<{ pattern: string; slot: string; note: string }>
  dataQualityTags: { source: string; values: string[]; usage: string }
  pendingPolicy: string
}

/** Per-mapping application outcome, as reported by the audit. */
export interface MappingOutcome {
  find: string
  replace: string
  expected: number
  actual: number
}

/** One distinct placeholder token in the output and its total count. */
export interface PlaceholderCount {
  token: string
  count: number
}

/** Full result of one standardization run; `ok` gates the file delivery. */
export interface StandardizeResult {
  ok: boolean
  errors: GateError[]
  documentXml: string
  mappingOutcomes: MappingOutcome[]
  placeholderCounts: PlaceholderCount[]
  nonEmptyParagraphs: { original: number; output: number }
  equivalence: { originalStripped: string; outputStripped: string }
  dictionaryVersion: number
}

const WT_RUN = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g
const PARAGRAPH_BLOCK = /<w:p[\s\S]*?<\/w:p>/g
const CURLY_TOKEN = /\{\{([^{}]*)\}\}/g
const BRACKET_TOKEN = /\[[^[\]\n]{1,80}\]/g

// Replay sentinels wrap the mapping index of a consumed span. Built from code
// points (private use area) so the source stays plain ASCII.
const SENTINEL_OPEN = String.fromCodePoint(0xe000)
const SENTINEL_CLOSE = String.fromCodePoint(0xe001)
const SENTINEL_TOKEN = new RegExp(`${SENTINEL_OPEN}(\\d+)${SENTINEL_CLOSE}`, 'g')

/**
 * Concatenated `<w:t>` text of one XML fragment (usually a paragraph block).
 * @param fragment - Raw XML fragment.
 * @returns The visible text of every run in the fragment, joined.
 */
function runTextConcat(fragment: string): string {
  let text = ''
  for (const match of fragment.matchAll(WT_RUN)) text += match[1] ?? ''
  return text
}

/**
 * Visible text of every non-empty paragraph, in document order.
 * @param xml - Full `word/document.xml` content.
 * @returns One entry per paragraph whose text is not blank.
 */
export function paragraphTexts(xml: string): string[] {
  return xml.split('</w:p>')
    .map(part => runTextConcat(part))
    .filter(text => text.trim() !== '')
}

/**
 * Count of non-overlapping occurrences of a literal string.
 * @param haystack - Text to scan.
 * @param needle - Non-empty literal to count.
 * @returns Number of occurrences.
 */
export function countOccurrences(haystack: string, needle: string): number {
  if (needle.length === 0) throw new Error('countOccurrences: needle must be non-empty')
  return haystack.split(needle).length - 1
}

/**
 * Every XML tag in document order, ignoring text between tags. Comparing the
 * sequences of original and output proves the rewrite touched no markup.
 * @param xml - Raw XML content.
 * @returns Tag tokens (with attributes) in order.
 */
export function tagSequence(xml: string): string[] {
  return xml.match(/<(?:[^>"']|"[^"]*"|'[^']*')+>/g) ?? []
}

/**
 * Run-aware replace-all inside one `<w:p>` block. Matches are located on the
 * concatenated paragraph text and the covered spans are rewritten (the
 * replacement rides the first covered run's formatting), so every character
 * outside a match stays byte-identical. Self-referential rules — a replacement
 * containing its own target — are safe because nothing re-scans after the
 * rebuild.
 * @param block - Raw XML of one `<w:p>…</w:p>` block.
 * @param target - Literal text to replace.
 * @param replacement - Literal replacement text.
 * @returns The block with every occurrence of `target` replaced.
 */
export function replaceInParagraph(block: string, target: string, replacement: string): string {
  const spans = [...block.matchAll(WT_RUN)]
  if (spans.length === 0) return block
  let concat = ''
  const map: Array<{ spanIdx: number; offsetInSpan: number }> = []
  spans.forEach((span, spanIdx) => {
    const inner = span[1] ?? ''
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
    const first = map[at]
    const last = map[end - 1]
    if (first === undefined || last === undefined) {
      throw new Error(`replaceInParagraph: hit at ${at} falls outside the run map`)
    }
    if (first.spanIdx === last.spanIdx) {
      addOp(first.spanIdx, first.offsetInSpan, last.offsetInSpan + 1, replacement)
    } else {
      addOp(first.spanIdx, first.offsetInSpan, (spans[first.spanIdx]?.[1] ?? '').length, replacement)
      for (let k = first.spanIdx + 1; k < last.spanIdx; k += 1) addOp(k, 0, (spans[k]?.[1] ?? '').length, '')
      addOp(last.spanIdx, 0, last.offsetInSpan + 1, '')
    }
  }
  const inners = spans.map(span => span[1] ?? '')
  for (const [spanIdx, list] of ops) {
    list.sort((a, b) => b.start - a.start)
    let inner = inners[spanIdx] ?? ''
    for (const op of list) inner = inner.slice(0, op.start) + op.text + inner.slice(op.end)
    inners[spanIdx] = inner
  }
  const firstSpan = spans[0]
  if (firstSpan === undefined || firstSpan.index === undefined) return block
  let out = block.slice(0, firstSpan.index)
  let cursor = firstSpan.index
  spans.forEach((span, i) => {
    if (span.index === undefined) return
    // The open-tag length derives from the ORIGINAL inner length: w:t text is
    // XML-escaped, so '<' inside it is impossible and this recovers exactly
    // `<w:t …>`.
    const openLen = span[0].length - (span[1] ?? '').length - '</w:t>'.length
    out += block.slice(cursor, span.index) + span[0].slice(0, openLen) + (inners[i] ?? '') + '</w:t>'
    cursor = span.index + span[0].length
  })
  return out + block.slice(cursor)
}

/**
 * Apply one mapping across the whole document, paragraph block by block.
 * @param xml - Full document XML.
 * @param mapping - The single rule to apply.
 * @returns The rewritten XML and the number of replaced occurrences.
 */
export function applyMapping(xml: string, mapping: TemplateMapping): { xml: string; hits: number } {
  let hits = 0
  const next = xml.replace(PARAGRAPH_BLOCK, block => {
    const inBlock = countOccurrences(runTextConcat(block), mapping.find)
    if (inBlock === 0) return block
    hits += inBlock
    return replaceInParagraph(block, mapping.find, mapping.replace)
  })
  return { xml: next, hits }
}

/**
 * Bracket-marker regexes for membership tests (no `g` flag: `test` must stay
 * stateless).
 * @param dictionary - Parsed dictionary.
 * @returns One RegExp per bracket marker.
 */
export function compileBracketPatterns(dictionary: TemplateDictionary): RegExp[] {
  return dictionary.bracketMarkers.map(marker => new RegExp(marker.pattern, 'u'))
}

/**
 * Parse and validate the variable dictionary. The dictionary is data consumed
 * at a file boundary, so its shape is checked here rather than trusted.
 * @param raw - Parsed JSON value.
 * @returns The validated dictionary.
 */
export function parseTemplateDictionary(raw: unknown): TemplateDictionary {
  // A function declaration with an explicit never return: calls narrow control
  // flow, so every guard below leaves the validated type in place.
  function fail(detail: string): never {
    throw new Error(`template-vars.json 无效：${detail}`)
  }
  if (typeof raw !== 'object' || raw === null) fail('顶层必须是 JSON 对象')
  const record = raw as Record<string, unknown>
  if (typeof record.version !== 'number') fail('version 必须是数字')
  if (typeof record.description !== 'string') fail('description 必须是字符串')
  if (!Array.isArray(record.sources)) fail('sources 必须是数组')
  if (typeof record.curly !== 'object' || record.curly === null || Array.isArray(record.curly)) fail('curly 必须是对象')
  const curly = record.curly as Record<string, unknown>
  if (Object.keys(curly).length === 0) fail('curly 变量表不能为空')
  for (const [name, entry] of Object.entries(curly)) {
    if (typeof entry !== 'object' || entry === null) fail(`curly.${name} 必须是对象`)
    const fields = entry as Record<string, unknown>
    for (const field of ['description', 'example', 'source'] as const) {
      if (typeof fields[field] !== 'string') fail(`curly.${name}.${field} 必须是字符串`)
    }
    if (!Array.isArray(fields.appliesTo)) fail(`curly.${name}.appliesTo 必须是数组`)
  }
  const bracketMarkers = record.bracketMarkers
  if (!Array.isArray(bracketMarkers) || bracketMarkers.length === 0) fail('bracketMarkers 必须是非空数组')
  for (const [index, marker] of bracketMarkers.entries()) {
    if (typeof marker !== 'object' || marker === null) fail(`bracketMarkers[${index}] 必须是对象`)
    const fields = marker as Record<string, unknown>
    for (const field of ['name', 'pattern', 'meaning', 'example'] as const) {
      if (typeof fields[field] !== 'string') fail(`bracketMarkers[${index}].${field} 必须是字符串`)
    }
    try {
      new RegExp(fields.pattern as string, 'u')
    } catch {
      fail(`bracketMarkers[${index}].pattern 无法编译：${String(fields.pattern)}`)
    }
  }
  const hints = record.hints
  if (!Array.isArray(hints)) fail('hints 必须是数组')
  for (const [index, hint] of hints.entries()) {
    if (typeof hint !== 'object' || hint === null) fail(`hints[${index}] 必须是对象`)
    const fields = hint as Record<string, unknown>
    for (const field of ['pattern', 'slot', 'note'] as const) {
      if (typeof fields[field] !== 'string') fail(`hints[${index}].${field} 必须是字符串`)
    }
    try {
      new RegExp(fields.pattern as string, 'mu')
    } catch {
      fail(`hints[${index}].pattern 无法编译：${String(fields.pattern)}`)
    }
  }
  if (typeof record.dataQualityTags !== 'object' || record.dataQualityTags === null) fail('dataQualityTags 必须是对象')
  const tags = record.dataQualityTags as Record<string, unknown>
  if (typeof tags.source !== 'string') fail('dataQualityTags.source 必须是字符串')
  if (!Array.isArray(tags.values) || tags.values.length === 0 || tags.values.some(value => typeof value !== 'string')) {
    fail('dataQualityTags.values 必须是非空字符串数组')
  }
  if (typeof tags.usage !== 'string') fail('dataQualityTags.usage 必须是字符串')
  if (typeof record.pendingPolicy !== 'string') fail('pendingPolicy 必须是字符串')
  return raw as TemplateDictionary
}

/**
 * Read and validate the dictionary from disk.
 * @param path - Path to template-vars.json.
 * @returns The validated dictionary.
 */
export function loadDictionary(path: string): TemplateDictionary {
  let raw: unknown
  try {
    raw = JSON.parse(stripUtf8Bom(readFileSync(path, 'utf8')))
  } catch (error) {
    throw new Error(`词典读取失败（${path}）：${error instanceof Error ? error.message : String(error)}`)
  }
  return parseTemplateDictionary(raw)
}

/**
 * Remove a leading UTF-8 BOM if present (Windows editors write one; JSON.parse
 * rejects it).
 * @param text - Raw file text.
 * @returns Text without the BOM.
 */
function stripUtf8Bom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

/**
 * Default dictionary location, resolved next to this module.
 * @returns Absolute path of template-vars.json.
 */
export function defaultDictionaryPath(): string {
  return fileURLToPath(new URL('./template-vars.json', import.meta.url))
}

/**
 * Distinct placeholder tokens in the output text with their counts.
 * @param text - Output flat text.
 * @param dictionary - Parsed dictionary.
 * @returns Tokens sorted by count (desc) then name.
 */
export function collectPlaceholderCounts(text: string, dictionary: TemplateDictionary): PlaceholderCount[] {
  const counts = new Map<string, number>()
  const bump = (token: string): void => {
    counts.set(token, (counts.get(token) ?? 0) + 1)
  }
  for (const match of text.matchAll(CURLY_TOKEN)) bump(match[0])
  for (const marker of dictionary.bracketMarkers) {
    for (const match of text.matchAll(new RegExp(marker.pattern, 'gu'))) bump(match[0])
  }
  return [...counts.entries()]
    .map(([token, count]) => ({ token, count }))
    .sort((a, b) => b.count - a.count || a.token.localeCompare(b.token))
}

/**
 * Turn sentinel tokens back into their replacements.
 * @param shadow - Text containing sentinel tokens.
 * @param mapping - Ordered mapping list the sentinels refer to.
 * @returns The text the mapping application must produce.
 */
function reconstructFromShadow(shadow: string, mapping: readonly TemplateMapping[]): string {
  return shadow.replace(SENTINEL_TOKEN, (_, index: string) => {
    const rule = mapping[Number(index)]
    if (rule === undefined) throw new Error(`reconstructFromShadow: sentinel index ${index} out of range`)
    return rule.replace
  })
}

/**
 * Sentinel descriptor at a shadow position: shadow length and the length of
 * the replacement text it stands for in the plain view.
 */
interface SentinelAt {
  len: number
  viewLen: number
}

/**
 * Read the sentinel token starting at `pos`, if any.
 * @param shadow - Text that may contain sentinel tokens.
 * @param pos - Candidate start position.
 * @param mapping - Ordered mapping list the sentinels refer to.
 * @returns Lengths, or null when no sentinel starts here.
 */
function sentinelAt(shadow: string, pos: number, mapping: readonly TemplateMapping[]): SentinelAt | null {
  if (shadow[pos] !== SENTINEL_OPEN) return null
  const end = shadow.indexOf(SENTINEL_CLOSE, pos + 1)
  if (end === -1) return null
  const rule = mapping[Number(shadow.slice(pos + 1, end))]
  if (rule === undefined) return null
  return { len: end + 1 - pos, viewLen: rule.replace.length }
}

/**
 * Boundary maps from the plain view of a shadow text onto shadow coordinates.
 * `floor[q]` is the shadow index for plain boundary `q` (snapping to a
 * sentinel's start inside a replaced region); `ceil[q]` snaps to its end.
 */
interface BoundaryMaps {
  floor: number[]
  ceil: number[]
}

/**
 * Walk a shadow text and its plain view (sentinels substituted by their
 * replacements) in lockstep, recording the boundary maps.
 * @param shadow - Text with sentinel tokens.
 * @param plain - The same text with sentinels replaced.
 * @param mapping - Ordered mapping list the sentinels refer to.
 * @returns Floor and ceil boundary maps of length `plain.length + 1`.
 */
function boundaryMaps(shadow: string, plain: string, mapping: readonly TemplateMapping[]): BoundaryMaps {
  const floor: number[] = new Array<number>(plain.length + 1)
  const ceil: number[] = new Array<number>(plain.length + 1)
  let i = 0
  let p = 0
  for (;;) {
    floor[p] = i
    ceil[p] = i
    if (p >= plain.length) break
    const sentinel = sentinelAt(shadow, i, mapping)
    if (sentinel !== null) {
      const regionEnd = Math.min(p + sentinel.viewLen, plain.length)
      for (let q = p; q <= regionEnd; q += 1) {
        floor[q] = i
        ceil[q] = i + sentinel.len
      }
      i += sentinel.len
      p += sentinel.viewLen
    } else {
      i += 1
      p += 1
    }
  }
  return { floor, ceil }
}

/**
 * Sequential flat-text replay of the mapping list, chain-aware: every find is
 * matched on the evolving text (earlier replacements included), and each
 * matched span maps back to a consumed span of the pristine text. Removing all
 * consumed spans yields the pristine text stripped of its slots; substituting
 * the sentinels back yields the exact expected output text.
 * @param flat - Original flat text (paragraphs joined by '\n').
 * @param mapping - Ordered mapping list.
 * @returns The stripped pristine text, the replayed output text, and per-mapping hit counts.
 */
function chainReplay(flat: string, mapping: readonly TemplateMapping[]): { stripped: string; replayed: string; hitCounts: number[] } {
  let shadow = flat
  const hitCounts: number[] = []
  mapping.forEach((rule, index) => {
    const plain = reconstructFromShadow(shadow, mapping)
    const maps = boundaryMaps(shadow, plain, mapping)
    const hits: number[] = []
    for (let at = plain.indexOf(rule.find); at >= 0; at = plain.indexOf(rule.find, at + rule.find.length)) hits.push(at)
    hitCounts.push(hits.length)
    // Right-to-left so earlier hit coordinates stay valid.
    for (let h = hits.length - 1; h >= 0; h -= 1) {
      const start = hits[h]
      if (start === undefined) continue
      const from = maps.floor[start]
      const to = maps.ceil[start + rule.find.length]
      shadow = `${shadow.slice(0, from)}${SENTINEL_OPEN}${index}${SENTINEL_CLOSE}${shadow.slice(to)}`
    }
  })
  return {
    stripped: shadow.replace(new RegExp(`${SENTINEL_OPEN}\\d+${SENTINEL_CLOSE}`, 'g'), ''),
    replayed: reconstructFromShadow(shadow, mapping),
    hitCounts,
  }
}

/** Gate verdicts plus the evidence the audit report renders. */
export interface GateVerification {
  errors: GateError[]
  equivalence: { originalStripped: string; outputStripped: string }
  placeholderCounts: PlaceholderCount[]
}

/**
 * Run the six gates over a produced document. G1 structure (paragraph count +
 * tag sequence), G2 zero residue (a self-referential replacement may survive
 * at exactly hits × occurrences-of-find-inside-replace), G3 dictionary closure
 * (unknown `{{…}}`/`[…]` tokens are rejected toward the pending-entry
 * process), G4 grammar (pairs closed, curly names non-empty, no nesting), G5
 * equivalence (the output must equal a byte-exact chain-aware flat-text replay
 * of the mappings, and removing every consumed slot span from both sides must
 * leave identical text), G6 hit counts.
 * @param input - Original XML, produced XML, mapping list, per-mapping hit counts, and dictionary.
 * @returns Gate errors (empty when all green) plus audit evidence.
 */
export function verifyGates(input: {
  originalXml: string
  outputXml: string
  mapping: readonly TemplateMapping[]
  outcomes: readonly MappingOutcome[]
  dictionary: TemplateDictionary
}): GateVerification {
  const errors: GateError[] = []
  const originalParas = paragraphTexts(input.originalXml)
  const outputParas = paragraphTexts(input.outputXml)
  const originalFlat = originalParas.join('\n')
  const outputFlat = outputParas.join('\n')

  // G1 structure: paragraph count and tag sequence must survive untouched.
  if (originalParas.length !== outputParas.length) {
    errors.push({ gate: 'G1', message: `非空段落数不一致：原文 ${originalParas.length}，产出 ${outputParas.length}` })
  }
  const originalTags = tagSequence(input.originalXml)
  const outputTags = tagSequence(input.outputXml)
  let tagDivergedAt = -1
  for (let i = 0; i < originalTags.length && i < outputTags.length; i += 1) {
    if (originalTags[i] !== outputTags[i]) {
      tagDivergedAt = i
      break
    }
  }
  if (originalTags.length !== outputTags.length || tagDivergedAt >= 0) {
    errors.push({
      gate: 'G1',
      message: `w:t 之外的 XML 发生了变化（第 ${tagDivergedAt + 1} 个标签处：原文 ${JSON.stringify(originalTags[tagDivergedAt])} vs 产出 ${JSON.stringify(outputTags[tagDivergedAt])}）`,
    })
  }

  // G2 zero residue: each find may survive only inside its own replacement.
  input.outcomes.forEach((outcome, index) => {
    const rule = input.mapping[index]
    if (rule === undefined) return
    const carried = countOccurrences(rule.replace, outcome.find)
    const residual = countOccurrences(outputFlat, outcome.find)
    if (residual !== outcome.actual * carried) {
      errors.push({
        gate: 'G2',
        message: `第 ${index + 1} 条映射（find=${JSON.stringify(outcome.find)}）：产出残留 ${residual} 处，允许 ${outcome.actual * carried} 处（命中 ${outcome.actual} × 替换文本自带 ${carried}）`,
      })
    }
  })

  // G3 dictionary closure: every placeholder must be a dictionary member.
  const curlyNames = new Set(Object.keys(input.dictionary.curly))
  for (const match of outputFlat.matchAll(CURLY_TOKEN)) {
    const name = match[1] ?? ''
    if (!curlyNames.has(name)) {
      errors.push({ gate: 'G3', message: `占位符 ${match[0]} 不在词典（curly 变量表无此名）——走待入典机制，不得自造变量` })
    }
  }
  const bracketPatterns = compileBracketPatterns(input.dictionary)
  for (const match of outputFlat.matchAll(BRACKET_TOKEN)) {
    if (!bracketPatterns.some(pattern => pattern.test(match[0]))) {
      errors.push({ gate: 'G3', message: `方括号标记 ${match[0]} 不匹配词典任何模式——走待入典机制，不得自造标记` })
    }
  }

  // G4 grammar: curly pairs closed, non-empty, non-nested; brackets balanced.
  let cursor = 0
  for (;;) {
    const open = outputFlat.indexOf('{{', cursor)
    if (open === -1) break
    const close = outputFlat.indexOf('}}', open + 2)
    const nextOpen = outputFlat.indexOf('{{', open + 2)
    if (close === -1) {
      errors.push({ gate: 'G4', message: `第 ${outputFlat.slice(open, open + 24)}… 处 {{ 未闭合` })
      break
    }
    if (nextOpen !== -1 && nextOpen < close) {
      errors.push({ gate: 'G4', message: `第 ${outputFlat.slice(nextOpen, nextOpen + 24)}… 处 {{ 嵌套` })
      cursor = nextOpen + 2
      continue
    }
    if (outputFlat.slice(open + 2, close).trim() === '') {
      errors.push({ gate: 'G4', message: `第 ${open} 字符处 {{}} 名称为空` })
    }
    cursor = close + 2
  }
  if (countOccurrences(outputFlat, '{{') !== countOccurrences(outputFlat, '}}')) {
    errors.push({ gate: 'G4', message: '产出文本中 {{ 与 }} 数量不相等' })
  }
  if (countOccurrences(outputFlat, '[') !== countOccurrences(outputFlat, ']')) {
    errors.push({ gate: 'G4', message: '产出文本中 [ 与 ] 数量不相等' })
  }

  // G5 equivalence: the produced text must equal a byte-exact chain-aware
  // replay of the mappings, and stripping every consumed slot span from both
  // sides must leave identical text — the machine proof that nothing outside
  // the slots changed. The replay matches finds on the evolving text, so a
  // chained rule (its find produced by an earlier replacement) is verified too.
  const replay = chainReplay(originalFlat, input.mapping)
  replay.hitCounts.forEach((replayHit, index) => {
    const outcome = input.outcomes[index]
    if (outcome === undefined) return
    if (replayHit !== outcome.actual) {
      errors.push({
        gate: 'G5',
        message: `第 ${index + 1} 条映射（find=${JSON.stringify(outcome.find)}）：文本层命中 ${replayHit} ≠ XML 层命中 ${outcome.actual}——find 是否跨段落？`,
      })
    }
  })
  if (replay.replayed !== outputFlat) {
    let divergedAt = -1
    const limit = Math.min(replay.replayed.length, outputFlat.length)
    for (let i = 0; i < limit; i += 1) {
      if (replay.replayed[i] !== outputFlat[i]) {
        divergedAt = i
        break
      }
    }
    errors.push({
      gate: 'G5',
      message: `产出文本 ≠ 映射回放（首个差异在第 ${divergedAt} 字符处：回放 ${JSON.stringify(replay.replayed.slice(Math.max(0, divergedAt - 4), divergedAt + 20))} vs 产出 ${JSON.stringify(outputFlat.slice(Math.max(0, divergedAt - 4), divergedAt + 20))}）——除槽位外零改动被违反`,
    })
  }
  // Output side: undo the replacements in reverse application order.
  let outputStripped = outputFlat
  for (let index = input.mapping.length - 1; index >= 0; index -= 1) {
    const rule = input.mapping[index]
    if (rule === undefined) continue
    outputStripped = outputStripped.split(rule.replace).join('')
  }
  if (replay.stripped !== outputStripped) {
    errors.push({ gate: 'G5', message: `剥离槽位后文本不等价：原文剥离 ${replay.stripped.length} 字符 vs 产出剥离 ${outputStripped.length} 字符` })
  }

  // G6 count: every mapping's actual hits must equal its declared expected.
  input.outcomes.forEach((outcome, index) => {
    if (outcome.actual !== outcome.expected) {
      errors.push({
        gate: 'G6',
        message: `第 ${index + 1} 条映射（find=${JSON.stringify(outcome.find)}）：实际命中 ${outcome.actual} ≠ expected ${outcome.expected}`,
      })
    }
  })

  return {
    errors,
    equivalence: { originalStripped: replay.stripped, outputStripped },
    placeholderCounts: collectPlaceholderCounts(outputFlat, input.dictionary),
  }
}

/** Inputs for one standardization run. */
export interface StandardizeInput {
  docxBytes: Buffer
  mapping: readonly TemplateMapping[]
  dictionary: TemplateDictionary
}

/**
 * Load a raw docx, apply every mapping in order, and verify the six gates.
 * Nothing is written to disk here; delivery is the caller's decision based on
 * {@link StandardizeResult.ok}.
 * @param input - Document bytes, ordered mapping list, and dictionary.
 * @returns The full result, including the produced XML for the red case.
 */
export async function standardizeDocxBytes(input: StandardizeInput): Promise<StandardizeResult> {
  if (input.mapping.length === 0) throw new Error('映射不能为空数组')
  const originalXml = await readDocumentXml(input.docxBytes)
  let xml = originalXml
  const outcomes: MappingOutcome[] = []
  for (const rule of input.mapping) {
    const applied = applyMapping(xml, rule)
    xml = applied.xml
    outcomes.push({ find: rule.find, replace: rule.replace, expected: rule.expected, actual: applied.hits })
  }
  const verification = verifyGates({
    originalXml,
    outputXml: xml,
    mapping: input.mapping,
    outcomes,
    dictionary: input.dictionary,
  })
  return {
    ok: verification.errors.length === 0,
    errors: verification.errors,
    documentXml: xml,
    mappingOutcomes: outcomes,
    placeholderCounts: verification.placeholderCounts,
    nonEmptyParagraphs: {
      original: paragraphTexts(originalXml).length,
      output: paragraphTexts(xml).length,
    },
    equivalence: verification.equivalence,
    dictionaryVersion: input.dictionary.version,
  }
}

/**
 * Read `word/document.xml` out of a docx byte stream.
 * @param docxBytes - Raw .docx content.
 * @returns The document XML.
 */
export async function readDocumentXml(docxBytes: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(docxBytes)
  const entry = zip.file('word/document.xml')
  if (entry === null) throw new Error('输入不是有效的 docx：缺少 word/document.xml')
  return entry.async('string')
}

/**
 * Rebuild the docx zip with a replaced document.xml. Only the one entry
 * changes; every other zip member is carried over as-is.
 * @param docxBytes - Original .docx content.
 * @param documentXml - The new document XML.
 * @returns The rebuilt .docx bytes.
 */
export async function repackDocx(docxBytes: Buffer, documentXml: string): Promise<Buffer> {
  const zip = await JSZip.loadAsync(docxBytes)
  zip.file('word/document.xml', documentXml)
  const options: JSZip.JSZipGeneratorOptions<'nodebuffer'> = { type: 'nodebuffer', compression: 'DEFLATE' }
  return zip.generateAsync(options)
}

/**
 * Parse and validate the mapping JSON (`[{ find, replace, expected }]`).
 * @param text - Raw JSON text.
 * @returns The validated ordered mapping list.
 */
export function parseMappingJson(text: string): TemplateMapping[] {
  let raw: unknown
  try {
    raw = JSON.parse(stripUtf8Bom(text))
  } catch (error) {
    throw new Error(`映射文件不是合法 JSON：${error instanceof Error ? error.message : String(error)}`)
  }
  if (!Array.isArray(raw)) throw new Error('映射文件必须是 [{ find, replace, expected }] 数组')
  if (raw.length === 0) throw new Error('映射文件不能是空数组')
  return raw.map((entry, index) => {
    if (typeof entry !== 'object' || entry === null) throw new Error(`映射第 ${index + 1} 条必须是对象`)
    const fields = entry as Record<string, unknown>
    if (typeof fields.find !== 'string' || fields.find.length === 0) throw new Error(`映射第 ${index + 1} 条的 find 必须是非空字符串`)
    if (typeof fields.replace !== 'string') throw new Error(`映射第 ${index + 1} 条的 replace 必须是字符串`)
    if (typeof fields.expected !== 'number' || !Number.isInteger(fields.expected) || fields.expected < 0) {
      throw new Error(`映射第 ${index + 1} 条的 expected 必须是非负整数`)
    }
    return { find: fields.find, replace: fields.replace, expected: fields.expected }
  })
}

/** Path metadata rendered into the audit report header. */
export interface AuditMeta {
  docxPath: string
  mappingPath: string
  dictionaryPath: string
  outPath?: string
}

/**
 * Render the audit report (mapping table, hit counts, placeholder summary,
 * gate verdicts, equivalence evidence). Written next to the output on green;
 * printed to stderr on red.
 * @param result - The standardization result.
 * @param meta - Input/output paths for the header.
 * @returns The markdown report.
 */
export function renderAuditReport(result: StandardizeResult, meta: AuditMeta): string {
  const lines: string[] = []
  lines.push('# 模板标准化审计报告')
  lines.push('')
  lines.push(`- 结论：${result.ok ? '✅ 六道门全绿，可交付' : '❌ 有门红，禁止交付（未写产出文件）'}`)
  lines.push(`- 原始 docx：${meta.docxPath}`)
  lines.push(`- 映射文件：${meta.mappingPath}`)
  lines.push(`- 词典：${meta.dictionaryPath}（v${result.dictionaryVersion}）`)
  lines.push(`- 产出：${meta.outPath ?? '（门红，未写产出）'}`)
  lines.push(`- 非空段：${result.nonEmptyParagraphs.original} → ${result.nonEmptyParagraphs.output}`)
  lines.push('')
  lines.push('## 六道门')
  lines.push('')
  lines.push('| 门 | 结果 |')
  lines.push('|---|---|')
  const gateLabels: Record<GateId, string> = {
    G1: 'G1 结构（非空段数 + 标签序列）',
    G2: 'G2 零残留',
    G3: 'G3 词典封闭',
    G4: 'G4 语法',
    G5: 'G5 等价性',
    G6: 'G6 计数',
  }
  for (const gate of Object.keys(gateLabels) as GateId[]) {
    const failed = result.errors.filter(error => error.gate === gate)
    lines.push(`| ${gateLabels[gate]} | ${failed.length === 0 ? '✅' : `❌ ×${failed.length}`} |`)
  }
  if (result.errors.length > 0) {
    lines.push('')
    lines.push('### 门红明细')
    lines.push('')
    for (const error of result.errors) lines.push(`- **${error.gate}** ${error.message}`)
  }
  lines.push('')
  lines.push('## 映射明细')
  lines.push('')
  lines.push('| # | find | replace | expected | actual | 结果 |')
  lines.push('|---|---|---|---|---|---|')
  result.mappingOutcomes.forEach((outcome, index) => {
    const verdict = outcome.actual === outcome.expected ? '✅' : `❌（${outcome.actual} ≠ ${outcome.expected}）`
    lines.push(`| ${index + 1} | ${JSON.stringify(outcome.find)} | ${JSON.stringify(outcome.replace)} | ${outcome.expected} | ${outcome.actual} | ${verdict} |`)
  })
  lines.push('')
  lines.push('## 占位符计数汇总')
  lines.push('')
  if (result.placeholderCounts.length === 0) {
    lines.push('（产出中无占位符）')
  } else {
    lines.push('| 占位符 | 数量 |')
    lines.push('|---|---|')
    for (const entry of result.placeholderCounts) lines.push(`| ${entry.token} | ${entry.count} |`)
  }
  lines.push('')
  lines.push('## 结构与等价性')
  lines.push('')
  const sameEquivalence = result.equivalence.originalStripped === result.equivalence.outputStripped
  lines.push(`- 剥离槽位后逐字节相等：${sameEquivalence ? '✅' : '❌'}（原文剥离 ${result.equivalence.originalStripped.length} 字符，产出剥离 ${result.equivalence.outputStripped.length} 字符）`)
  lines.push('')
  return lines.join('\n')
}

const USAGE = `用法：
  tsx scripts/template-standardize.ts extract --docx <path>
      提取段落纯文本（编号 + Tab 分隔），供 AI 识别槽位。
  tsx scripts/template-standardize.ts apply --docx <path> --mapping <mapping.json> --out <path> [--dict <path>] [--report <path>]
      应用映射并跑六道门；门绿写产出 docx + 审计报告（默认 <out>.audit.md），门红点名退出、不写任何文件。
`

/**
 * Parse `--flag value` pairs; the first token is the subcommand.
 * @param argv - CLI arguments after the script name.
 * @returns The subcommand and the flag map.
 */
function parseInvocation(argv: readonly string[]): { command: string; flags: Map<string, string> } {
  const command = argv[0]
  if (command === undefined) throw new Error('缺少子命令（extract | apply）')
  const flags = new Map<string, string>()
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === undefined || !arg.startsWith('--')) continue
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--')) throw new Error(`flag ${arg} 缺少值`)
    flags.set(arg.slice(2), value)
    i += 1
  }
  return { command, flags }
}

/**
 * CLI entry. `extract` prints numbered paragraph text; `apply` runs the gates
 * and either writes the output docx plus audit report (exit 0) or names the
 * red gates on stderr and writes nothing (exit 2).
 * @param argv - CLI arguments after the script name.
 * @returns The process exit code.
 */
async function runCli(argv: readonly string[]): Promise<number> {
  const { command, flags } = parseInvocation(argv)
  const docxPath = flags.get('docx')
  if (docxPath === undefined) throw new Error('缺少 --docx <path>')
  const docxBytes = readFileSync(docxPath)

  if (command === 'extract') {
    const xml = await readDocumentXml(docxBytes)
    for (const [index, text] of paragraphTexts(xml).entries()) {
      process.stdout.write(`${index + 1}\t${text}\n`)
    }
    return 0
  }

  if (command === 'apply') {
    const mappingPath = flags.get('mapping')
    if (mappingPath === undefined) throw new Error('apply 缺少 --mapping <mapping.json>')
    const outPath = flags.get('out')
    if (outPath === undefined) throw new Error('apply 缺少 --out <path>')
    const dictionaryPath = flags.get('dict') ?? defaultDictionaryPath()
    const mapping = parseMappingJson(readFileSync(mappingPath, 'utf8'))
    const dictionary = loadDictionary(dictionaryPath)
    const result = await standardizeDocxBytes({ docxBytes, mapping, dictionary })
    const meta: AuditMeta = { docxPath, mappingPath, dictionaryPath }
    if (!result.ok) {
      process.stderr.write(renderAuditReport(result, meta))
      process.stderr.write('\n退出码 2：六道门有红，未写产出文件。\n')
      return 2
    }
    const bytes = await repackDocx(docxBytes, result.documentXml)
    writeFileSync(outPath, bytes)
    meta.outPath = outPath
    const reportPath = flags.get('report') ?? `${outPath.replace(/\.docx$/i, '')}.audit.md`
    writeFileSync(reportPath, renderAuditReport(result, meta))
    process.stdout.write(`六道门全绿：已写 ${outPath}（${bytes.length} 字节）+ 审计报告 ${reportPath}\n`)
    return 0
  }

  process.stderr.write(USAGE)
  return 1
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runCli(process.argv.slice(2))
    .then(exitCode => {
      process.exitCode = exitCode
    })
    .catch((error: unknown) => {
      process.stderr.write(`template-standardize: ${error instanceof Error ? error.message : String(error)}\n`)
      process.exitCode = 1
    })
}
