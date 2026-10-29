/**
 * Acceptance run over the real scheme template corpus in place. The assets
 * root comes from `TAOLU_SCHEME_ASSETS_DIR`, defaulting to the repository's
 * `assets/scheme`; when the manifest is absent the spec skips, so a machine
 * without the assets is not a failure while a machine with them proves the
 * run-aware fill over every shipped template.
 *
 * The pinned case is the breast-cancer fill of the 14天文献计量学1档 template;
 * the sweep fills every one of the 46 templates with the pending placeholder,
 * which proves the run-aware algorithm across the corpus's split markers and
 * the zero-residue gate against each real document.
 */

import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { PENDING_PLACEHOLDER } from '../src/constants.ts'
import { paragraphTexts, readDocumentXml } from '../src/engine.ts'
import { declaredSlots, loadManifest, templatePath } from '../src/templates.ts'
import { runSchemeGeneration, valueOrThrow } from '../src/tool.ts'
import type { TaoluSchemeConfig } from '../src/types.ts'
import { readFile } from 'node:fs/promises'

const ASSETS_DIR = process.env.TAOLU_SCHEME_ASSETS_DIR
  ?? fileURLToPath(new URL('../../../../assets/scheme', import.meta.url))
const MANIFEST_PATH = join(ASSETS_DIR, 'manifest.json')
const AVAILABLE = existsSync(MANIFEST_PATH)

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** A config naming the real corpus and a per-test temporary output directory. */
async function realConfig(): Promise<TaoluSchemeConfig> {
  const outputDir = await mkdtemp(join(tmpdir(), 'dsh-scheme-real-out-'))
  roots.push(outputDir)
  return { templatesDir: join(ASSETS_DIR, 'templates'), manifestPath: MANIFEST_PATH, outputDir, maxValueChars: 8192 }
}

/** The body text of one produced draft, re-read from the written file. */
async function draftText(outputPath: string): Promise<string> {
  return paragraphTexts(await readDocumentXml(await readFile(outputPath))).join('\n')
}

describe.skipIf(!AVAILABLE)('real scheme templates', () => {
  it('fills the breast-cancer bibliometrics template and re-reads a clean, complete draft', async () => {
    const config = await realConfig()
    const outcome = await runSchemeGeneration(
      {
        templateId: '14DAY/14天文献计量学1档2.8w',
        values: { '研究对象': '乳腺癌' },
        aiMaterials: { '[英文检索式]': '"breast neoplasms"[MeSH Terms] AND "bibliometrics"[Title/Abstract]' },
      },
      { config },
      new AbortController().signal,
    )
    const value = valueOrThrow(outcome)
    expect(value.status).toBe('generated')
    expect(value.hasPending).toBe(false)
    expect(value.templateSha256).toBe('22cfd798a28808f9ba3830553586fd1f3ec0dbbaea363553ad112cc9ffd3b58f')
    expect(value.report.gates.every(gate => gate.ok)).toBe(true)
    expect(value.report.commentsResidue).toEqual([])

    // The written draft re-opens as a docx, carries the filled values, and
    // retains no marker and no curly sequence in its body text.
    const text = await draftText(value.outputPath)
    expect(text).toContain('乳腺癌')
    expect(text).toContain('"breast neoplasms"[MeSH Terms]')
    expect(text).not.toContain('{{')
    expect(text).not.toContain('[英文检索式]')

    // Structure: the fill preserves the template's non-empty paragraph count.
    const entry = loadManifest(config.manifestPath).find(item => item.id === '14DAY/14天文献计量学1档2.8w')
    if (entry === undefined) throw new Error('manifest drift: the pinned template is gone')
    const originalXml = await readDocumentXml(await readFile(templatePath(config, entry)))
    expect(value.report.paragraphsOriginal).toBe(paragraphTexts(originalXml).length)
    expect(value.report.paragraphsOutput).toBe(value.report.paragraphsOriginal)
  })

  it('keeps XML-special and multi-line values intact inside the real template', async () => {
    const config = await realConfig()
    const value = valueOrThrow(await runSchemeGeneration(
      {
        templateId: '14DAY/14天文献计量学1档2.8w',
        values: { '研究对象': 'R&D <乳腺癌> 队列\n第二行' },
        aiMaterials: { '[英文检索式]': 'a & b' },
      },
      { config },
      new AbortController().signal,
    ))
    expect(value.status).toBe('generated')
    const xml = await readDocumentXml(await readFile(value.outputPath))
    expect(xml).toContain('R&amp;D &lt;乳腺癌&gt; 队列</w:t><w:br/><w:t xml:space="preserve">第二行')
    expect(value.report.gates.every(gate => gate.ok)).toBe(true)
  })

  it('fills every one of the 46 templates with the pending placeholder without a red gate', { timeout: 120_000 }, async () => {
    const config = await realConfig()
    const manifest = loadManifest(config.manifestPath)
    expect(manifest).toHaveLength(46)
    const residueByTemplate: Record<string, string[]> = {}
    for (const entry of manifest) {
      const slots = declaredSlots(entry)
      const values: Record<string, string> = {}
      const aiMaterials: Record<string, string> = {}
      for (const slot of slots) {
        if (slot.source === 'values') values[slot.slot] = PENDING_PLACEHOLDER
        else aiMaterials[slot.slot] = PENDING_PLACEHOLDER
      }
      const value = valueOrThrow(await runSchemeGeneration(
        { templateId: entry.id, values, aiMaterials },
        { config },
        new AbortController().signal,
      ))
      expect(value.status).toBe('generated_with_pending')
      expect(value.pendingSlots.length).toBe(slots.length)
      expect(value.report.gates.every(gate => gate.ok)).toBe(true)
      const text = await draftText(value.outputPath)
      expect(text).not.toContain('{{')
      for (const slot of slots) expect(text).not.toContain(slot.marker)
      if (value.report.commentsResidue.length > 0) residueByTemplate[entry.id] = value.report.commentsResidue
    }
    // F3 scope: only 转录组/肿瘤/肿瘤10+方案 carries comment markers, and they
    // are reported, never silently filled or silently dropped.
    expect(Object.keys(residueByTemplate)).toEqual(['转录组/肿瘤/肿瘤10+方案'])
  })
})
