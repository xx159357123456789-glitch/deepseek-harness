/**
 * Generate the scheme-design template manifest from the `.docx` templates that
 * live in this repository, so the browser surface never restates a fact the
 * templates already carry.
 *
 * A template's markers are written in Word, which freely splits one marker
 * across several `<w:t>` runs (a run carries one formatting span), so the
 * extractor concatenates a paragraph's runs BEFORE it matches: matching each
 * run on its own loses every marker Word chose to split. `{{variable}}` regions
 * are masked first, because a bracketed fragment inside a variable name is part
 * of the name, not a marker.
 *
 * One run writes both projections of the same read: `assets/scheme/manifest.json`
 * for human review and recomputation, and the client package's generated data
 * module for the browser half. Zero dependencies: `node:fs` reads the ZIP, and
 * `node:zlib` inflates the one entry that holds the document text.
 */

import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { inflateRawSync } from 'node:zlib'

/** Repository-relative directory holding the migrated `.docx` templates. */
const TEMPLATE_DIR = 'assets/scheme/templates'
/** Repository-relative path of the human-readable manifest. */
const MANIFEST_FILE = 'assets/scheme/manifest.json'
/** Repository-relative path of the client data module. */
const CLIENT_MODULE_FILE = 'packages/client/ui-taolu-research/src/client/scheme-manifest.generated.ts'
/** The ZIP entry that holds a Word document's body text. */
const DOCUMENT_ENTRY = 'word/document.xml'

/** One `<w:p>` element's body, up to its own close tag or the next paragraph. */
const PARAGRAPH = /<w:p(?:\s[^>]*)?>([\s\S]*?)(?=<\/w:p>|<w:p(?:\s[^>]*)?>|$)/g
/** One `<w:t>` run's text, self-closing runs included. */
const TEXT_RUN = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:t(?:\s[^>]*)?\/>/g
/** One `{{variable}}` region. */
const CURLY = /\{\{([^{}]*)\}\}/g
/** One bracketed marker, in original spelling including its brackets. */
const BRACKET = /\[([^[\]]*)\]/g
/**
 * The bracket markers a user fills in: a training/validation cohort size, a
 * plain dataset slot, or a dual-disease cohort unit — the dataset-slot family.
 * 数据集槽位重做（工单 item 37 · 2026-11-26）：内联子字段键（[X·物种] 等）与
 * 裸计数键（[1个]/[2个]/[3个]）、X个数 键全部退出登记——计数位已改为数据集组
 * 主标记（[数据集]/[单细胞数据集]/[验证集 1个] 等）。每个数据集组在正文只留
 * 组主标记一个，由表单整行拼装文本回填。
 */
const USER_MARKER =
  /^(?:训练集|验证集)\s*\d+\s*个$|^(?:单细胞|转录组)?数据集$|^疾病\d+(?:训练集|验证集)\d+$/u

/** The three marker groups one template carries. */
export interface SchemeTemplateMarkers {
  /** `{{variable}}` names, braces removed, first-occurrence order, deduplicated. */
  readonly curlyVars: readonly string[]
  /** User-filled bracket markers, brackets kept verbatim, first-occurrence order. */
  readonly userMarkers: readonly string[]
  /** AI-generated bracket markers, brackets kept verbatim, first-occurrence order. */
  readonly aiMarkers: readonly string[]
}

/** One template's manifest entry. */
export interface SchemeTemplateEntry extends SchemeTemplateMarkers {
  /** `relativePath` without its extension, `/`-separated. */
  readonly id: string
  /** Top-level template directory (`14DAY`, `转录组`, …). */
  readonly level1: string
  /** Second-level directory, `null` where the group is one level deep. */
  readonly level2: string | null
  /** Path relative to `assets/scheme/templates`, `/`-separated. */
  readonly relativePath: string
  /** Original file name, extension included. */
  readonly fileName: string
  /** Lowercase hex SHA-256 of the file's bytes. */
  readonly sha256: string
  /** File size in bytes. */
  readonly bytes: number
}

/**
 * Read the ZIP entry named by `entryName` out of an archive held in memory.
 * @param archive - the whole archive's bytes.
 * @param entryName - `/`-separated entry name.
 * @returns the entry's uncompressed bytes.
 * @throws when the archive has no end-of-central-directory record, no such entry, or an unsupported compression method.
 */
function readZipEntry(archive: Buffer, entryName: string): Buffer {
  const eocd = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (eocd < 0) throw new Error('archive has no end-of-central-directory record')
  const entryCount = archive.readUInt16LE(eocd + 10)
  let cursor = archive.readUInt32LE(eocd + 16)
  for (let index = 0; index < entryCount; index += 1) {
    if (archive.readUInt32LE(cursor) !== 0x02014b50) throw new Error(`central directory header ${String(index)} is malformed`)
    const method = archive.readUInt16LE(cursor + 10)
    const compressedSize = archive.readUInt32LE(cursor + 20)
    const nameLength = archive.readUInt16LE(cursor + 28)
    const extraLength = archive.readUInt16LE(cursor + 30)
    const commentLength = archive.readUInt16LE(cursor + 32)
    const localOffset = archive.readUInt32LE(cursor + 42)
    const name = archive.toString('utf8', cursor + 46, cursor + 46 + nameLength)
    if (name === entryName) {
      const localNameLength = archive.readUInt16LE(localOffset + 26)
      const localExtraLength = archive.readUInt16LE(localOffset + 28)
      const start = localOffset + 30 + localNameLength + localExtraLength
      const payload = archive.subarray(start, start + compressedSize)
      if (method === 0) return Buffer.from(payload)
      if (method === 8) return inflateRawSync(payload)
      throw new Error(`entry '${entryName}' uses unsupported compression method ${String(method)}`)
    }
    cursor += 46 + nameLength + extraLength + commentLength
  }
  throw new Error(`archive has no '${entryName}' entry`)
}

/** XML entities Word writes into run text, plus numeric references. */
const XML_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  apos: "'",
  gt: '>',
  lt: '<',
  quot: '"',
}

/**
 * Decode the XML character references a `<w:t>` run may carry.
 * @param text - raw run text.
 * @returns the run's text with references decoded.
 */
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body.startsWith('#x')) return String.fromCodePoint(Number.parseInt(body.slice(2), 16))
    if (body.startsWith('#')) return String.fromCodePoint(Number.parseInt(body.slice(1), 10))
    return XML_ENTITIES[body] ?? whole
  })
}

/**
 * Split a Word document body into its paragraphs' concatenated run text.
 * Concatenation happens here, before any marker matching, because Word splits a
 * marker across runs wherever the author changed formatting inside it.
 * @param xml - the `word/document.xml` contents.
 * @returns one string per paragraph, in document order, empty paragraphs included.
 */
export function paragraphTexts(xml: string): string[] {
  const paragraphs: string[] = []
  for (const paragraph of xml.matchAll(PARAGRAPH)) {
    const body = paragraph[1] ?? ''
    let text = ''
    for (const run of body.matchAll(TEXT_RUN)) text += decodeEntities(run[1] ?? '')
    paragraphs.push(text)
  }
  return paragraphs
}

/**
 * Extract a template's three marker groups from its paragraphs.
 * @param paragraphs - paragraph texts, in document order.
 * @returns `{{variable}}` names and the two bracket-marker groups, each deduplicated in first-occurrence order.
 */
export function extractMarkers(paragraphs: readonly string[]): SchemeTemplateMarkers {
  const curlyVars: string[] = []
  const userMarkers: string[] = []
  const aiMarkers: string[] = []
  const seenCurly = new Set<string>()
  const seenUser = new Set<string>()
  const seenAi = new Set<string>()
  for (const paragraph of paragraphs) {
    // A bracketed fragment inside a variable name belongs to the name, so blank
    // the `{{…}}` regions before looking for bracket markers.
    const masked = paragraph.replace(CURLY, (whole, name: string) => {
      const trimmed = name.trim()
      if (trimmed !== '' && !seenCurly.has(trimmed)) {
        seenCurly.add(trimmed)
        curlyVars.push(trimmed)
      }
      return ' '.repeat(whole.length)
    })
    for (const marker of masked.matchAll(BRACKET)) {
      const text = marker[0]
      const seen = USER_MARKER.test((marker[1] ?? '').trim()) ? seenUser : seenAi
      if (seen.has(text)) continue
      seen.add(text)
      if (seen === seenUser) userMarkers.push(text)
      else aiMarkers.push(text)
    }
  }
  return { curlyVars, userMarkers, aiMarkers }
}

/** Every template path under one directory, `/`-separated and relative to it. */
function templatePaths(directory: string, prefix: string, into: string[]): void {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) templatePaths(join(directory, entry.name), path, into)
    else if (entry.name.toLowerCase().endsWith('.docx')) into.push(path)
  }
}

/** Repository-relative segments of a `/`-separated path. */
function segmentsOf(path: string): string[] {
  return path.split('/')
}

/** Absolute path of one repository-relative path. */
function absolute(root: string, path: string): string {
  return join(root, ...segmentsOf(path))
}

/**
 * Read every template under `assets/scheme/templates` and compute its entry.
 * Each call re-reads every template from disk; nothing is cached between calls,
 * so two calls are a real freshness check rather than a reused in-memory object.
 * @param scanRoot - repository root to scan.
 * @returns one entry per `.docx` template, sorted by `relativePath`.
 */
export function collectSchemeManifest(scanRoot: string): SchemeTemplateEntry[] {
  const paths: string[] = []
  templatePaths(absolute(scanRoot, TEMPLATE_DIR), '', paths)
  return paths.sort(comparePaths).map(path => entryOf(scanRoot, path))
}

/** Code-unit ascending order, so the manifest order is host-independent. */
function comparePaths(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

/** Compute one template's manifest entry. */
function entryOf(scanRoot: string, relativePath: string): SchemeTemplateEntry {
  const content = readFileSync(absolute(scanRoot, join(TEMPLATE_DIR, relativePath)))
  const segments = segmentsOf(relativePath)
  const level1 = segments[0]
  const fileName = segments[segments.length - 1]
  if (level1 === undefined || fileName === undefined || segments.length < 2) {
    throw new Error(`template path '${relativePath}' is not under a template group`)
  }
  return {
    id: relativePath.replace(/\.docx$/i, ''),
    level1,
    level2: segments.length > 2 ? segments[1] ?? null : null,
    relativePath,
    fileName,
    sha256: createHash('sha256').update(content).digest('hex'),
    bytes: content.length,
    ...extractMarkers(paragraphTexts(readZipEntry(content, DOCUMENT_ENTRY).toString('utf8'))),
  }
}

/**
 * Render the human-readable manifest.
 * @param entries - collected template entries.
 * @returns the `manifest.json` text, ending in one newline.
 */
export function renderManifestJson(entries: readonly SchemeTemplateEntry[]): string {
  return `${JSON.stringify(entries, null, 2)}\n`
}

/** Render one value as a single-quoted TypeScript string literal. */
function quote(value: string): string {
  return `'${value
    .replaceAll('\\', '\\\\')
    .replaceAll("'", "\\'")
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029')}'`
}

/** Render a string array as one single-quoted TypeScript array literal. */
function list(values: readonly string[]): string {
  return `[${values.map(quote).join(',')}]`
}

/**
 * Render the client data module the browser half imports.
 * @param entries - collected template entries.
 * @returns the generated TypeScript source, ending in one newline.
 */
export function renderClientManifestModule(entries: readonly SchemeTemplateEntry[]): string {
  const lines = [
    '/**',
    ' * Generated scheme-design template manifest — do not edit by hand; run',
    ' * `pnpm exec tsx scripts/gen-scheme-manifest.ts` to regenerate.',
    ' *',
    ' * Every scheme-design `.docx` template that ships in this repository, with the',
    ' * three marker groups read out of the template itself: `{{variable}}` names a',
    ' * user fills in, the bracket markers a user fills in, and the bracket markers',
    ' * an AI pass would generate. Data only — the module carries no client imports,',
    ' * so the page costs one import and no request.',
    ' *',
    ' * @module @deepseek-ai/dsh-client-ui-taolu-research/client/scheme-manifest.generated',
    ' */',
    '',
    '/**',
    ' * Every scheme-design template, sorted by `relativePath`.',
    ' */',
    'export const SCHEME_MANIFEST = [',
  ]
  for (const entry of entries) {
    lines.push(
      '  {',
      `    id: ${quote(entry.id)},`,
      `    level1: ${quote(entry.level1)},`,
      `    level2: ${entry.level2 === null ? 'null' : quote(entry.level2)},`,
      `    relativePath: ${quote(entry.relativePath)},`,
      `    fileName: ${quote(entry.fileName)},`,
      `    sha256: ${quote(entry.sha256)},`,
      `    bytes: ${String(entry.bytes)},`,
      `    curlyVars: ${list(entry.curlyVars)},`,
      `    userMarkers: ${list(entry.userMarkers)},`,
      `    aiMarkers: ${list(entry.aiMarkers)},`,
      '  },',
    )
  }
  lines.push(']', '')
  return lines.join('\n')
}

/**
 * CLI entry: rewrite both projections of the manifest.
 * @returns nothing; the two artifacts are written to disk.
 */
export function main(): void {
  const entries = collectSchemeManifest(resolve(import.meta.dirname, '..'))
  for (const [path, content] of [
    [MANIFEST_FILE, renderManifestJson(entries)],
    [CLIENT_MODULE_FILE, renderClientManifestModule(entries)],
  ] as const) {
    const destination = join(resolve(import.meta.dirname, '..'), ...segmentsOf(path))
    mkdirSync(dirname(destination), { recursive: true })
    writeFileSync(destination, content)
    console.log(`gen-scheme-manifest: wrote ${path} (${String(entries.length)} templates).`)
  }
}

if (process.argv[1] !== undefined && import.meta.filename === resolve(process.argv[1])) main()
