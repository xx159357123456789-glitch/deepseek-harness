/**
 * The generation orchestration: run-aware filling of every declared slot, the
 * pending-placeholder policy, and the four self-check gates — structure
 * (the repacked docx re-reads), zero residue in the body text, slot closure
 * against the manifest entry, and per-slot count alignment.
 */

import { describe, expect, it } from 'vitest'
import { PENDING_PLACEHOLDER } from '../src/constants.ts'
import { paragraphTexts, readDocumentXml, repackDocx } from '../src/engine.ts'
import { TaoluSchemeError } from '../src/errors.ts'
import { evaluateSelfCheck, generateDraft } from '../src/generate.ts'
import { declaredSlots } from '../src/templates.ts'
import type { TemplateManifestEntry } from '../src/wire.ts'
import { buildDocx } from './fixtures/docx-writer.ts'
import { manifestEntryFor } from './fixtures/assets.ts'

/** The fixture document every generate spec starts from: three slots, one split across runs. */
async function fixtureEntry(overrides: Partial<TemplateManifestEntry> = {}): Promise<{ entry: TemplateManifestEntry; bytes: Buffer }> {
  const bytes = await buildDocx({
    paragraphs: [
      ['乳腺癌研究方案'],
      ['研究对象是{{研究', '对象}}。'],
      ['数据集：[数据集]，英文名 [英文名]。'],
    ],
  })
  return { entry: manifestEntryFor(bytes, overrides), bytes }
}

describe('generateDraft', () => {
  it('fills every slot run-aware and passes all four gates', async () => {
    const { entry, bytes } = await fixtureEntry()
    const output = await generateDraft({
      entry,
      templateBytes: bytes,
      values: { '研究对象': '乳腺癌', '[数据集]': 'GSE12345' },
      aiMaterials: { '[英文名]': 'breast cancer' },
    })
    expect(output.report.gates.map(gate => [gate.id, gate.ok])).toEqual([
      ['structure', true],
      ['zero_residue', true],
      ['slot_closure', true],
      ['count_alignment', true],
    ])
    expect(output.report.pendingSlots).toEqual([])
    expect(output.report.slots).toEqual([
      { slot: '研究对象', source: 'values', pending: false, replacements: 1 },
      { slot: '[数据集]', source: 'values', pending: false, replacements: 1 },
      { slot: '[英文名]', source: 'aiMaterials', pending: false, replacements: 1 },
    ])
    const reread = await readDocumentXml(output.docxBytes)
    expect(reread).toBe(output.documentXml)
    // A split marker's replacement rides the first covered run, so assert on
    // the concatenated paragraph text, not on a contiguous XML substring.
    const text = paragraphTexts(reread).join('\n')
    expect(text).toContain('研究对象是乳腺癌。')
    expect(text).toContain('数据集：GSE12345，英文名 breast cancer。')
    expect(reread).not.toContain('{{')
  })

  it('fills missing slots with the pending placeholder and lists them in the report', async () => {
    const { entry, bytes } = await fixtureEntry()
    const output = await generateDraft({ entry, templateBytes: bytes, values: { '研究对象': '乳腺癌' }, aiMaterials: {} })
    expect(output.report.pendingSlots).toEqual(['[数据集]', '[英文名]'])
    expect(output.report.slots.filter(slot => slot.pending).map(slot => slot.slot)).toEqual(['[数据集]', '[英文名]'])
    const reread = await readDocumentXml(output.docxBytes)
    expect(reread).toContain(`数据集：${PENDING_PLACEHOLDER}`)
    expect(reread).not.toContain('[数据集]，')
    expect(output.report.gates.every(gate => gate.ok)).toBe(true)
  })

  it('treats an explicit placeholder or a blank value as pending, never as fabricatable input', async () => {
    const { entry, bytes } = await fixtureEntry()
    const output = await generateDraft({
      entry,
      templateBytes: bytes,
      values: { '研究对象': '  ', '[数据集]': PENDING_PLACEHOLDER },
      aiMaterials: { '[英文名]': 'breast cancer' },
    })
    expect(output.report.pendingSlots).toEqual(['研究对象', '[数据集]'])
    const reread = await readDocumentXml(output.docxBytes)
    expect(paragraphTexts(reread).join('\n')).toContain(`研究对象是${PENDING_PLACEHOLDER}。`)
  })

  it('fails SELF_CHECK_FAILED and writes nothing when the document carries an undeclared marker', async () => {
    const bytes = await buildDocx({ paragraphs: [['{{研究对象}}'], ['多了[未入清单]标记']] })
    const entry = manifestEntryFor(bytes)
    try {
      await generateDraft({
        entry,
        templateBytes: bytes,
        values: { '研究对象': '乳腺癌', '[数据集]': 'GSE12345' },
        aiMaterials: { '[英文名]': 'breast cancer' },
      })
      expect.unreachable()
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(TaoluSchemeError)
      expect((error as TaoluSchemeError).code).toBe('SELF_CHECK_FAILED')
      expect((error as TaoluSchemeError).message).toContain('count_alignment')
      expect((error as TaoluSchemeError).message).toContain('[未入清单]')
    }
  })

  it('fails SELF_CHECK_FAILED when a declared slot never occurs in the document', async () => {
    const bytes = await buildDocx({ paragraphs: [['{{研究对象}}'], ['[数据集]']] })
    const entry = manifestEntryFor(bytes) // declares [英文名] which the document lacks
    try {
      await generateDraft({
        entry,
        templateBytes: bytes,
        values: { '研究对象': '乳腺癌', '[数据集]': 'GSE12345' },
        aiMaterials: { '[英文名]': 'breast cancer' },
      })
      expect.unreachable()
    } catch (error: unknown) {
      expect((error as TaoluSchemeError).code).toBe('SELF_CHECK_FAILED')
      expect((error as TaoluSchemeError).message).toContain('[英文名]')
    }
  })

  it('reports comment-marker residue without failing the body-scoped gates', async () => {
    const bytes = await buildDocx({
      paragraphs: [['{{研究对象}}'], ['[数据集]'], ['[英文名]']],
      comments: ['参见[数据集]批注与{{研究对象}}'],
    })
    const entry = manifestEntryFor(bytes)
    const output = await generateDraft({
      entry,
      templateBytes: bytes,
      values: { '研究对象': '乳腺癌', '[数据集]': 'GSE12345' },
      aiMaterials: { '[英文名]': 'breast cancer' },
    })
    expect(output.report.gates.every(gate => gate.ok)).toBe(true)
    expect(output.report.commentsResidue).toEqual(['[数据集]', '{{研究对象}}'])
  })
})

describe('evaluateSelfCheck', () => {
  /** Drive the gates directly with a produced document and its declared slots. */
  async function check(input: {
    originalXml: string
    outputXml: string
    originalBytes: Buffer
    entry: TemplateManifestEntry
    applications: { slot: string; marker: string; source: 'values' | 'aiMaterials'; pending: boolean; replacements: number }[]
    providedValues?: Record<string, string>
    providedAiMaterials?: Record<string, string>
  }) {
    return evaluateSelfCheck({
      originalXml: input.originalXml,
      outputXml: input.outputXml,
      repackedBytes: await repackDocx(input.originalBytes, input.outputXml),
      originalBytes: input.originalBytes,
      declared: declaredSlots(input.entry),
      applications: input.applications,
      providedValues: input.providedValues ?? {},
      providedAiMaterials: input.providedAiMaterials ?? {},
    })
  }

  it('marks structure red when the produced xml broke the w:t balance or paragraph count', async () => {
    const { entry, bytes } = await fixtureEntry()
    const originalXml = await readDocumentXml(bytes)
    const applications = [
      { slot: '研究对象', marker: '{{研究对象}}', source: 'values' as const, pending: false, replacements: 1 },
      { slot: '[数据集]', marker: '[数据集]', source: 'values' as const, pending: false, replacements: 1 },
      { slot: '[英文名]', marker: '[英文名]', source: 'aiMaterials' as const, pending: false, replacements: 1 },
    ]
    const unbalanced = originalXml.replace('</w:t></w:r></w:p>', '</w:t></w:r><w:r><w:t>孤儿')
    const report = await check({ originalXml, outputXml: unbalanced, originalBytes: bytes, entry, applications })
    expect(report.gates.find(gate => gate.id === 'structure')?.ok).toBe(false)

    // A repack whose stored document diverges from the produced xml, and bytes
    // that are not a docx at all, both fail the structure gate.
    const diverged = await evaluateSelfCheck({
      originalXml,
      outputXml: originalXml,
      repackedBytes: await repackDocx(bytes, originalXml.replace('乳腺癌研究方案', '别的标题')),
      originalBytes: bytes,
      declared: declaredSlots(entry),
      applications,
      providedValues: {},
      providedAiMaterials: {},
    })
    expect(diverged.gates.find(gate => gate.id === 'structure')?.detail).toContain('不一致')

    const garbage = await evaluateSelfCheck({
      originalXml,
      outputXml: originalXml,
      repackedBytes: Buffer.from('not a zip at all'),
      originalBytes: bytes,
      declared: declaredSlots(entry),
      applications,
      providedValues: {},
      providedAiMaterials: {},
    })
    expect(garbage.gates.find(gate => gate.id === 'structure')?.detail).toContain('无法回读')
  })

  it('marks zero_residue red when a declared marker or a curly pair survives', async () => {
    const { entry, bytes } = await fixtureEntry()
    const originalXml = await readDocumentXml(bytes)
    const applications = [
      { slot: '研究对象', marker: '{{研究对象}}', source: 'values' as const, pending: false, replacements: 1 },
      { slot: '[数据集]', marker: '[数据集]', source: 'values' as const, pending: false, replacements: 1 },
      { slot: '[英文名]', marker: '[英文名]', source: 'aiMaterials' as const, pending: false, replacements: 1 },
    ]
    const report = await check({ originalXml, outputXml: originalXml, originalBytes: bytes, entry, applications })
    const gate = report.gates.find(item => item.id === 'zero_residue')
    expect(gate?.ok).toBe(false)
    expect(gate?.detail).toContain('{{研究对象}}')
  })

  it('marks slot_closure red when an application or a provided key escapes the manifest', async () => {
    const { entry, bytes } = await fixtureEntry()
    const originalXml = await readDocumentXml(bytes)
    const outputXml = originalXml
      .replace('{{研究', '乳腺癌').replace('对象}}', '')
      .replace('[数据集]', 'GSE12345')
      .replace('[英文名]', 'breast cancer')
    const applications = [
      { slot: '研究对象', marker: '{{研究对象}}', source: 'values' as const, pending: false, replacements: 1 },
      { slot: '[数据集]', marker: '[数据集]', source: 'values' as const, pending: false, replacements: 1 },
      { slot: '[英文名]', marker: '[英文名]', source: 'aiMaterials' as const, pending: false, replacements: 1 },
      { slot: '走私槽', marker: '[走私]', source: 'values' as const, pending: false, replacements: 0 },
    ]
    const report = await check({ originalXml, outputXml, originalBytes: bytes, entry, applications })
    expect(report.gates.find(gate => gate.id === 'slot_closure')?.ok).toBe(false)

    // Same size but swapped membership also fails the set equality.
    const swapped = applications.slice(0, 2).concat({ slot: '走私槽', marker: '[走私]', source: 'values' as const, pending: false, replacements: 0 })
    const sameSize = await check({ originalXml, outputXml, originalBytes: bytes, entry, applications: swapped })
    expect(sameSize.gates.find(gate => gate.id === 'slot_closure')?.ok).toBe(false)

    const cleanApplications = applications.slice(0, 3)
    const extraKey = await check({
      originalXml,
      outputXml,
      originalBytes: bytes,
      entry,
      applications: cleanApplications,
      providedValues: { '研究对象': '乳腺癌', '[数据集]': 'GSE12345', '清单外': 'x' },
      providedAiMaterials: { '[英文名]': 'breast cancer', '[物料外]': 'y' },
    })
    const gate = extraKey.gates.find(item => item.id === 'slot_closure')
    expect(gate?.ok).toBe(false)
    expect(gate?.detail).toContain('清单外')
    expect(gate?.detail).toContain('[物料外]')
  })

  it('marks count_alignment red when applied hits diverge from the original occurrences', async () => {
    const { entry, bytes } = await fixtureEntry()
    const originalXml = await readDocumentXml(bytes)
    const outputXml = originalXml
      .replace('{{研究', '乳腺癌').replace('对象}}', '')
      .replace('[数据集]', 'GSE12345')
      .replace('[英文名]', 'breast cancer')
    const applications = [
      { slot: '研究对象', marker: '{{研究对象}}', source: 'values' as const, pending: false, replacements: 2 },
      { slot: '[数据集]', marker: '[数据集]', source: 'values' as const, pending: false, replacements: 1 },
      { slot: '[英文名]', marker: '[英文名]', source: 'aiMaterials' as const, pending: false, replacements: 1 },
    ]
    const report = await check({ originalXml, outputXml, originalBytes: bytes, entry, applications })
    const gate = report.gates.find(item => item.id === 'count_alignment')
    expect(gate?.ok).toBe(false)
    expect(gate?.detail).toContain('{{研究对象}}')

    // A declared slot missing from the applications reads as zero replacements.
    const missing = await check({ originalXml, outputXml, originalBytes: bytes, entry, applications: applications.slice(1) })
    expect(missing.gates.find(item => item.id === 'count_alignment')?.ok).toBe(false)
  })

  it('marks count_alignment red when the original carries an unbalanced curly sequence', async () => {
    const bytes = await buildDocx({ paragraphs: [['{{研究对象}}'], ['[数据集]'], ['[英文名]'], ['孤立{{花括号']] })
    const entry = manifestEntryFor(bytes)
    const originalXml = await readDocumentXml(bytes)
    const outputXml = originalXml
      .replace('{{研究对象}}', '乳腺癌')
      .replace('[数据集]', 'GSE12345')
      .replace('[英文名]', 'breast cancer')
    const applications = [
      { slot: '研究对象', marker: '{{研究对象}}', source: 'values' as const, pending: false, replacements: 1 },
      { slot: '[数据集]', marker: '[数据集]', source: 'values' as const, pending: false, replacements: 1 },
      { slot: '[英文名]', marker: '[英文名]', source: 'aiMaterials' as const, pending: false, replacements: 1 },
    ]
    const report = await check({ originalXml, outputXml, originalBytes: bytes, entry, applications })
    const gate = report.gates.find(item => item.id === 'count_alignment')
    expect(gate?.ok).toBe(false)
    expect(gate?.detail).toContain('不配对')
  })
})
