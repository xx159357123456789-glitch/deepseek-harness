/**
 * Shared fixture assets: a manifest entry describing one fixture document, and
 * a writer that lays out templatesDir/manifestPath/outputDir in a temporary
 * directory. Specs that call {@link writeAssets} must register
 * `afterEach(cleanupAssetRoots)` so the temporary trees are removed even when
 * a test fails midway.
 */

import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TaoluSchemeConfig } from '../../src/types.ts'
import type { TemplateManifestEntry } from '../../src/wire.ts'
import { buildDocx, type DocxSpec } from './docx-writer.ts'

const roots: string[] = []

/** Remove every temporary tree created through {@link writeAssets}. */
export async function cleanupAssetRoots(): Promise<void> {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
}

/** One manifest entry describing a fixture document. */
export function manifestEntryFor(bytes: Buffer, overrides: Partial<TemplateManifestEntry> = {}): TemplateManifestEntry {
  return {
    id: 'TEST/示例方案',
    level1: 'TEST',
    level2: null,
    relativePath: 'TEST/示例方案.docx',
    fileName: '示例方案.docx',
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length,
    curlyVars: ['研究对象'],
    userMarkers: ['[数据集]'],
    aiMarkers: ['[英文名]'],
    ...overrides,
  }
}

/** Write a fixture document, its manifest, and an output directory; return the config naming them. */
export async function writeAssets(
  spec: DocxSpec,
  overrides: Partial<TemplateManifestEntry> = {},
  options: { omitFile?: boolean; corruptBytes?: Buffer } = {},
): Promise<{ config: TaoluSchemeConfig; entry: TemplateManifestEntry; bytes: Buffer; root: string }> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-scheme-assets-'))
  roots.push(root)
  // A corruptBytes fixture writes bytes that are not a docx while the manifest
  // vouches for them — the integrity proof passes and the docx parse fails.
  const bytes = options.corruptBytes ?? await buildDocx(spec)
  const entry = manifestEntryFor(bytes, overrides)
  const templatesDir = join(root, 'templates')
  const templateDir = join(templatesDir, ...entry.relativePath.split('/').slice(0, -1))
  await mkdir(templateDir, { recursive: true })
  if (options.omitFile !== true) await writeFile(join(templatesDir, ...entry.relativePath.split('/')), bytes)
  const manifestPath = join(root, 'manifest.json')
  await writeFile(manifestPath, JSON.stringify([entry]))
  const outputDir = join(root, 'out')
  await mkdir(outputDir)
  const config: TaoluSchemeConfig = { templatesDir, manifestPath, outputDir, maxValueChars: 2000 }
  return { config, entry, bytes, root }
}
