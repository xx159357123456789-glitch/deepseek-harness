/**
 * The template-asset boundary: manifest parsing and semantic validation,
 * activation-time asset inspection, and the per-call template read with its
 * SHA-256 integrity proof.
 *
 * The manifest is data consumed at a file boundary, so its shape is validated
 * here (zod) together with the semantic invariants the fill relies on: unique
 * ids, path-traversal-free locations, collision-free slot keys, and markers
 * that never overlap — the last one is what makes sequential marker
 * replacement order-independent within one template.
 * @module @deepseek-ai/dsh-tool-scheme-generate/templates
 */

import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { TaoluSchemeError } from './errors.ts'
import type { TaoluSchemeConfig } from './types.ts'
import { manifestSchema, type TemplateManifestEntry } from './wire.ts'

/**
 * One slot a template declares: the input key, the literal marker it replaces
 * in the document, and the input map feeding it.
 */
export interface DeclaredSlot {
  /** The key as it appears in `values` (curly name or bracket marker) or `aiMaterials` (bracket marker). */
  slot: string
  /** The literal document text the fill replaces (`{{name}}` for a curly variable). */
  marker: string
  /** Which input map feeds this slot. */
  source: 'values' | 'aiMaterials'
}

/**
 * The slots one manifest entry declares, in fill order: curly variables, then
 * user markers (both fed from `values`), then AI markers (fed from
 * `aiMaterials`).
 * @param entry - the manifest entry.
 * @returns the declared slot list.
 */
export function declaredSlots(entry: TemplateManifestEntry): DeclaredSlot[] {
  return [
    ...entry.curlyVars.map(name => ({ slot: name, marker: `{{${name}}}`, source: 'values' as const })),
    ...entry.userMarkers.map(marker => ({ slot: marker, marker, source: 'values' as const })),
    ...entry.aiMarkers.map(marker => ({ slot: marker, marker, source: 'aiMaterials' as const })),
  ]
}

/**
 * Parse and validate the manifest. Shape comes from the zod schema; the
 * semantic invariants (unique ids, safe paths, collision-free slots,
 * non-overlapping markers, at least one slot per template) are checked here
 * because the fill's correctness relies on them.
 * @param raw - the parsed JSON value.
 * @returns the validated manifest entries.
 * @throws {TaoluSchemeError} `MANIFEST_INVALID` with the violated rule named.
 */
export function parseManifest(raw: unknown): TemplateManifestEntry[] {
  const parsed = manifestSchema.safeParse(raw)
  if (!parsed.success) {
    // A failed safeParse always carries at least one issue.
    const issue = parsed.error.issues[0] as { message: string }
    throw new TaoluSchemeError('MANIFEST_INVALID', `模板清单无效：${issue.message}`)
  }
  const entries = parsed.data
  const ids = new Set<string>()
  for (const entry of entries) {
    if (ids.has(entry.id)) throw new TaoluSchemeError('MANIFEST_INVALID', `模板清单无效：id 重复 ${JSON.stringify(entry.id)}`)
    ids.add(entry.id)
    validateEntryPaths(entry)
    validateEntrySlots(entry)
  }
  return entries
}

/** Path-safety invariants: the relative path must stay inside templatesDir, the file name must be a basename. */
function validateEntryPaths(entry: TemplateManifestEntry): void {
  const segments = entry.relativePath.split('/')
  if (entry.relativePath.startsWith('/') || entry.relativePath.includes('\\') || segments.includes('..')) {
    throw new TaoluSchemeError('MANIFEST_INVALID', `模板清单无效：relativePath 越界 ${JSON.stringify(entry.relativePath)}`)
  }
  if (entry.fileName.includes('/') || entry.fileName.includes('\\')) {
    throw new TaoluSchemeError('MANIFEST_INVALID', `模板清单无效：fileName 不是文件名 ${JSON.stringify(entry.fileName)}`)
  }
}

/** Slot invariants: collision-free keys, distinct and non-overlapping markers, at least one slot. */
function validateEntrySlots(entry: TemplateManifestEntry): void {
  const slots = declaredSlots(entry)
  if (slots.length === 0) {
    throw new TaoluSchemeError('MANIFEST_INVALID', `模板清单无效：${entry.id} 未声明任何槽位`)
  }
  // The generic marker scan and the count gate rely on the marker forms:
  // curly names carry no braces; bracket markers are exactly one `[…]` token.
  for (const name of entry.curlyVars) {
    if (/[{}]/u.test(name)) {
      throw new TaoluSchemeError('MANIFEST_INVALID', `模板清单无效：${entry.id} 的花括号变量名含花括号 ${JSON.stringify(name)}`)
    }
  }
  for (const marker of [...entry.userMarkers, ...entry.aiMarkers]) {
    if (!/^\[[^[\]\n]{1,80}\]$/u.test(marker)) {
      throw new TaoluSchemeError('MANIFEST_INVALID', `模板清单无效：${entry.id} 的标记不是规范的方括号形态 ${JSON.stringify(marker)}`)
    }
  }
  const valuesKeys = new Set<string>()
  for (const slot of slots.filter(item => item.source === 'values')) {
    if (valuesKeys.has(slot.slot)) {
      throw new TaoluSchemeError('MANIFEST_INVALID', `模板清单无效：${entry.id} 的 values 槽名重复 ${JSON.stringify(slot.slot)}`)
    }
    valuesKeys.add(slot.slot)
  }
  const markers = slots.map(slot => slot.marker)
  const seen = new Set<string>()
  for (const marker of markers) {
    if (seen.has(marker)) {
      throw new TaoluSchemeError('MANIFEST_INVALID', `模板清单无效：${entry.id} 的标记重复 ${JSON.stringify(marker)}`)
    }
    seen.add(marker)
  }
  for (const [index, marker] of markers.entries()) {
    const container = markers.find((other, otherIndex) => otherIndex !== index && other.includes(marker))
    if (container !== undefined) {
      throw new TaoluSchemeError('MANIFEST_INVALID', `模板清单无效：${entry.id} 的标记 ${JSON.stringify(marker)} 被 ${JSON.stringify(container)} 包含，顺序替换将不可判定`)
    }
  }
}

/**
 * Read and validate the manifest from disk.
 * @param manifestPath - path of the manifest JSON.
 * @returns the validated manifest entries.
 * @throws {TaoluSchemeError} `MANIFEST_INVALID` when the file cannot be read or parsed.
 */
export function loadManifest(manifestPath: string): TemplateManifestEntry[] {
  let raw: unknown
  try {
    raw = JSON.parse(stripUtf8Bom(readFileSync(manifestPath, 'utf8')))
  } catch (error) {
    // readFileSync and JSON.parse throw Error instances only.
    const cause = error instanceof Error
      ? error.message
      : /* v8 ignore next -- defensive non-Error formatting; fs/JSON throw Errors */ String(error)
    throw new TaoluSchemeError('MANIFEST_INVALID', `模板清单读取失败（${manifestPath}）：${cause}`)
  }
  return parseManifest(raw)
}

/**
 * Activation-time asset inspection: the manifest must load, the three
 * configured paths must exist with their roles, and every template file must
 * exist at its declared byte size. A deployment that cannot fill honestly
 * fails at load, never at the first call.
 * @param config - the validated configuration.
 * @throws {TaoluSchemeError} naming the missing or drifted asset.
 */
export function inspectSchemeAssets(config: TaoluSchemeConfig): void {
  const manifest = loadManifest(config.manifestPath)
  if (!existsSync(config.templatesDir) || !statSync(config.templatesDir).isDirectory()) {
    throw new TaoluSchemeError('TEMPLATE_MISSING', `templatesDir 不存在或不是目录：${config.templatesDir}`)
  }
  if (!existsSync(config.outputDir) || !statSync(config.outputDir).isDirectory()) {
    throw new TaoluSchemeError('OUTPUT_UNWRITABLE', `outputDir 不存在或不是目录：${config.outputDir}`)
  }
  for (const entry of manifest) {
    const path = templatePath(config, entry)
    if (!existsSync(path) || !statSync(path).isFile()) {
      throw new TaoluSchemeError('TEMPLATE_MISSING', `模板文件缺失：${entry.relativePath}（${path}）`)
    }
    if (statSync(path).size !== entry.bytes) {
      throw new TaoluSchemeError(
        'TEMPLATE_INTEGRITY',
        `模板文件字节数与清单不符：${entry.relativePath} 实际 ${String(statSync(path).size)}，清单 ${String(entry.bytes)}`,
      )
    }
  }
}

/**
 * The absolute path of one template file.
 * @param config - the validated configuration.
 * @param entry - the manifest entry.
 * @returns the resolved path inside `templatesDir`.
 */
export function templatePath(config: TaoluSchemeConfig, entry: TemplateManifestEntry): string {
  return join(config.templatesDir, ...entry.relativePath.split('/'))
}

/**
 * Read one template's bytes with its SHA-256 integrity proof: the fill may
 * only consume bytes whose digest equals the manifest's.
 * @param config - the validated configuration.
 * @param entry - the manifest entry.
 * @returns the verified template bytes.
 * @throws {TaoluSchemeError} `TEMPLATE_MISSING` or `TEMPLATE_INTEGRITY`.
 */
export function readTemplateBytes(config: TaoluSchemeConfig, entry: TemplateManifestEntry): Buffer {
  const path = templatePath(config, entry)
  if (!existsSync(path) || !statSync(path).isFile()) {
    throw new TaoluSchemeError('TEMPLATE_MISSING', `模板文件缺失：${entry.relativePath}（${path}）`)
  }
  const bytes = readFileSync(path)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  if (sha256 !== entry.sha256) {
    throw new TaoluSchemeError('TEMPLATE_INTEGRITY', `模板文件 SHA-256 与清单不符：${entry.relativePath}（实际 ${sha256}，清单 ${entry.sha256}）`)
  }
  return bytes
}

/**
 * Find one manifest entry by its id.
 * @param manifest - the validated manifest.
 * @param templateId - the requested id.
 * @returns the entry.
 * @throws {TaoluSchemeError} `TEMPLATE_UNKNOWN` naming the requested id.
 */
export function findTemplateEntry(manifest: readonly TemplateManifestEntry[], templateId: string): TemplateManifestEntry {
  const entry = manifest.find(item => item.id === templateId)
  if (entry === undefined) {
    throw new TaoluSchemeError('TEMPLATE_UNKNOWN', `模板 id 不在清单内：${JSON.stringify(templateId)}`)
  }
  return entry
}

/**
 * Remove a leading UTF-8 BOM if present (Windows editors write one; JSON.parse
 * rejects it).
 * @param text - raw file text.
 * @returns text without the BOM.
 */
function stripUtf8Bom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}
