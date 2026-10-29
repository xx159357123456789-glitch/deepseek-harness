/**
 * The `taolu_scheme_generate` tool surface: configuration bounds, the model
 * JSON boundary (slot closure, value discipline), the outcome-to-error
 * mapping, the model-facing render text, and presentation. Specs run the
 * registered tool through the real tool registry against fixture assets.
 */

import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import { assertConfigBounds } from '../src/config.ts'
import { PENDING_PLACEHOLDER, TAOLU_SCHEME_META_VERSION, TAOLU_SCHEME_TOOL_NAME } from '../src/constants.ts'
import { readDocumentXml } from '../src/engine.ts'
import { TaoluSchemeError } from '../src/errors.ts'
import {
  applyTaoluSchemeGenerateTool,
  presentTaoluSchemeCall,
  presentTaoluSchemeResult,
  renderResult,
  runSchemeGeneration,
  schemeResultMeta,
  valueOrThrow,
  type SchemeGenerateArgs,
} from '../src/tool.ts'
import type { TaoluSchemeConfig } from '../src/types.ts'
import { CONFIG_CEILINGS, resultSchema, type TaoluSchemeResult } from '../src/wire.ts'
import { cleanupAssetRoots, writeAssets } from './fixtures/assets.ts'

afterEach(cleanupAssetRoots)

/** Fixture assets with the three default slots present in the body. */
async function assets() {
  return writeAssets({
    paragraphs: [
      ['乳腺癌研究方案'],
      ['研究对象是{{研究', '对象}}。'],
      ['数据集：[数据集]，英文名 [英文名]。'],
    ],
  })
}

/** Valid model arguments filling every declared slot. */
function fullArgs(): Record<string, unknown> {
  return {
    templateId: 'TEST/示例方案',
    values: { '研究对象': '乳腺癌', '[数据集]': 'GSE12345' },
    aiMaterials: { '[英文名]': 'breast cancer' },
  }
}

/** The same arguments as the typed direct-call input. */
function directArgs(overrides: Partial<SchemeGenerateArgs> = {}): SchemeGenerateArgs {
  return { templateId: 'TEST/示例方案', values: { '研究对象': '乳腺癌', '[数据集]': 'GSE12345' }, aiMaterials: { '[英文名]': 'breast cancer' }, ...overrides }
}

/** Mount the tool on a real registry and run one call. */
async function runThroughRegistry(config: TaoluSchemeConfig, args: Record<string, unknown>): Promise<ToolExecutionResult> {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  applyTaoluSchemeGenerateTool(ctx, config)
  const result = await ctx.tools.execute({
    callId: 'scheme-1' as never,
    name: TAOLU_SCHEME_TOOL_NAME,
    arguments: args,
    signal: new AbortController().signal,
  })
  await ctx.fiber.dispose()
  return result
}

/** The schema literal the tool declares, mirrored from its definition. */
const OUTPUT_PROPERTIES = [
  'conclusion', 'filledSlots', 'generatedAt', 'hasPending', 'limitations', 'metaVersion', 'outputBytes',
  'outputPath', 'pendingSlots', 'report', 'status', 'templateFile', 'templateId', 'templateSha256', 'tool',
].sort()

describe('config bounds', () => {
  it('accepts a configuration at its ceiling and rejects every unusable field', async () => {
    const { config } = await assets()
    assertConfigBounds({ ...config, maxValueChars: CONFIG_CEILINGS.maxValueChars })
    expect(() => {
      assertConfigBounds({ ...config, templatesDir: '  ' })
    }).toThrow(/templatesDir/)
    expect(() => {
      assertConfigBounds({ ...config, manifestPath: '' })
    }).toThrow(/manifestPath/)
    expect(() => {
      assertConfigBounds({ ...config, outputDir: ' ' })
    }).toThrow(/outputDir/)
    expect(() => {
      assertConfigBounds({ ...config, maxValueChars: 0 })
    }).toThrow(/maxValueChars must be a positive integer/)
    expect(() => {
      assertConfigBounds({ ...config, maxValueChars: 1.5 })
    }).toThrow(/maxValueChars/)
    expect(() => {
      assertConfigBounds({ ...config, maxValueChars: CONFIG_CEILINGS.maxValueChars + 1 })
    })
      .toThrow(/maxValueChars must not exceed/)
  })
})

describe('the taolu_scheme_generate tool through the registry', () => {
  it('settles a full fill with the draft written and the envelope persisted', async () => {
    const { config, entry } = await assets()
    const result = await runThroughRegistry(config, fullArgs())
    expect(result.isError).toBe(false)
    const value = result.value as unknown as TaoluSchemeResult
    expect(value).toMatchObject({
      tool: TAOLU_SCHEME_TOOL_NAME,
      metaVersion: TAOLU_SCHEME_META_VERSION,
      status: 'generated',
      templateId: 'TEST/示例方案',
      templateFile: '示例方案.docx',
      templateSha256: entry.sha256,
      hasPending: false,
      pendingSlots: [],
      filledSlots: 3,
    })
    expect(Object.keys(value).sort()).toEqual(OUTPUT_PROPERTIES)
    expect(value.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    expect(value.outputPath).toContain(config.outputDir)
    expect(value.report.gates.map(gate => gate.id)).toEqual(['structure', 'zero_residue', 'slot_closure', 'count_alignment'])
    expect(value.report.gates.every(gate => gate.ok)).toBe(true)
    // The durable payload validates and is lossless JSON.
    expect(schemeResultMeta(result.meta)).toEqual(value)
    expect(resultSchema.safeParse(JSON.parse(JSON.stringify(value))).success).toBe(true)
    expect(JSON.stringify(result.meta)).not.toContain('undefined')

    const text = result.content.map(block => block.type === 'text' ? block.text : '').join('')
    expect(text).toContain(value.outputPath)
    expect(text).toContain('自检')
    expect(text).toContain('不会自动外发')
  })

  it('marks a draft with missing slots as generated_with_pending and names the slots', async () => {
    const { config } = await assets()
    const result = await runThroughRegistry(config, { templateId: 'TEST/示例方案', values: { '研究对象': '乳腺癌' } })
    expect(result.isError).toBe(false)
    const value = result.value as unknown as TaoluSchemeResult
    expect(value.status).toBe('generated_with_pending')
    expect(value.hasPending).toBe(true)
    expect(value.pendingSlots).toEqual(['[数据集]', '[英文名]'])
    const text = result.content.map(block => block.type === 'text' ? block.text : '').join('')
    expect(text).toContain('含待定项')
    expect(text).toContain(PENDING_PLACEHOLDER)
  })

  it('settles a missing templateId as the registry INVALID_ARGS', async () => {
    const { config } = await assets()
    const result = await runThroughRegistry(config, { values: {} })
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
  })

  it('settles out-of-closure slot keys as the stable INVALID_INPUT', async () => {
    const { config } = await assets()
    const extraValue = await runThroughRegistry(config, {
      templateId: 'TEST/示例方案',
      values: { '研究对象': '乳腺癌', '[数据集]': 'GSE12345', '清单外槽': 'x' },
    })
    expect(extraValue.isError).toBe(true)
    expect(extraValue.error?.info).toEqual({ name: 'TaoluSchemeError', code: 'INVALID_INPUT' })
    expect(extraValue.error?.message).toContain('清单外槽')

    const extraAi = await runThroughRegistry(config, { templateId: 'TEST/示例方案', aiMaterials: { '[没这个标记]': 'x' } })
    expect(extraAi.error?.info).toEqual({ name: 'TaoluSchemeError', code: 'INVALID_INPUT' })
  })

  it('rejects over-long, non-string, and marker-bearing values as INVALID_INPUT', async () => {
    const { config } = await assets()
    const overLong = await runThroughRegistry(config, { templateId: 'TEST/示例方案', values: { '研究对象': '癌'.repeat(2001) } })
    expect(overLong.error?.info).toEqual({ name: 'TaoluSchemeError', code: 'INVALID_INPUT' })

    const nonString = await runThroughRegistry(config, { templateId: 'TEST/示例方案', values: { '研究对象': 42 } })
    expect(nonString.error?.info).toEqual({ name: 'TaoluSchemeError', code: 'INVALID_INPUT' })

    const curly = await runThroughRegistry(config, { templateId: 'TEST/示例方案', values: { '研究对象': '见{{研究对象}}' } })
    expect(curly.error?.info).toEqual({ name: 'TaoluSchemeError', code: 'INVALID_INPUT' })

    const marker = await runThroughRegistry(config, { templateId: 'TEST/示例方案', values: { '研究对象': '对比[数据集]原文' } })
    expect(marker.error?.info).toEqual({ name: 'TaoluSchemeError', code: 'INVALID_INPUT' })
  })

  it('rejects malformed slot maps and marker-bearing AI materials as INVALID_INPUT', async () => {
    const { config } = await assets()
    const emptyKey = await runSchemeGeneration(directArgs({ values: { '': 'x' } }), { config }, new AbortController().signal)
    expect(emptyKey).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })

    const longKey = await runSchemeGeneration(directArgs({ values: { ['长'.repeat(200)]: 'x' } }), { config }, new AbortController().signal)
    expect(longKey).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })

    const closeOnly = await runSchemeGeneration(directArgs({ values: { '研究对象': '对比}}文本', '[数据集]': 'GSE12345' } }), { config }, new AbortController().signal)
    expect(closeOnly).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })

    const aiMarker = await runSchemeGeneration(directArgs({ aiMaterials: { '[英文名]': '引用[数据集]原文' } }), { config }, new AbortController().signal)
    expect(aiMarker).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
  })

  it('names the empty side of the vocabulary when a template declares no slots of that kind', async () => {
    const { config } = await writeAssets(
      { paragraphs: [['英文名 [英文名]。']] },
      { curlyVars: [], userMarkers: [], aiMarkers: ['[英文名]'] },
    )
    const outcome = await runSchemeGeneration(
      { templateId: 'TEST/示例方案', values: { '任意': 'x' } },
      { config },
      new AbortController().signal,
    )
    expect(outcome).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    if (outcome.kind !== 'failure') throw new Error('expected failure')
    expect(outcome.message).toContain('无')

    const aiSide = await writeAssets(
      { paragraphs: [['研究对象是{{研究对象}}。']] },
      { curlyVars: ['研究对象'], userMarkers: [], aiMarkers: [] },
    )
    const aiOutcome = await runSchemeGeneration(
      { templateId: 'TEST/示例方案', aiMaterials: { '[英文名]': 'x' } },
      { config: aiSide.config },
      new AbortController().signal,
    )
    expect(aiOutcome).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    if (aiOutcome.kind !== 'failure') throw new Error('expected failure')
    expect(aiOutcome.message).toContain('无')
  })

  it('settles an unknown template id as TEMPLATE_UNKNOWN', async () => {
    const { config } = await assets()
    const result = await runThroughRegistry(config, { templateId: 'TEST/不存在', values: {} })
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'TaoluSchemeError', code: 'TEMPLATE_UNKNOWN' })
  })

  it('presents the pending call by template id and the completed call by conclusion', async () => {
    const { config } = await assets()
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    applyTaoluSchemeGenerateTool(ctx, config)
    const tool = ctx.tools.get(TAOLU_SCHEME_TOOL_NAME)
    expect(tool?.presentCall?.({})).toBeUndefined()
    expect(tool?.presentCall?.(fullArgs())).toEqual({ card: 'generic', title: 'TEST/示例方案', rawInput: 'TEST/示例方案' })

    const settled = await runThroughRegistry(config, fullArgs())
    const value = settled.value as unknown as TaoluSchemeResult
    expect(tool?.presentResult?.(fullArgs(), settled)).toEqual({ card: 'generic', title: value.conclusion })
    const failed: ToolExecutionResult = { isError: true, error: { message: 'x' }, content: [] }
    expect(tool?.presentResult?.(fullArgs(), failed)).toBeUndefined()
    const foreign: ToolExecutionResult = { isError: false, value: {}, meta: { tool: 'other' }, content: [] }
    expect(tool?.presentResult?.(fullArgs(), foreign)).toBeUndefined()
    expect(tool?.isConcurrencySafe?.(fullArgs())).toBe(true)
    await ctx.fiber.dispose()
  })

  it('unregisters the tool when its disposer runs', async () => {
    const { config } = await assets()
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    const dispose = applyTaoluSchemeGenerateTool(ctx, config)
    expect(ctx.tools.get(TAOLU_SCHEME_TOOL_NAME)).toBeDefined()
    dispose()
    expect(ctx.tools.get(TAOLU_SCHEME_TOOL_NAME)).toBeUndefined()
    await ctx.fiber.dispose()
  })
})

describe('the run body', () => {
  it('keeps XML special characters and newlines intact as escaped text and breaks', async () => {
    const { config } = await assets()
    const outcome = await runSchemeGeneration(
      directArgs({ values: { '研究对象': 'R&D <乳腺癌> 细胞\n第二行', '[数据集]': 'GSE12345' }, aiMaterials: { '[英文名]': 'breast & cancer' } }),
      { config },
      new AbortController().signal,
    )
    const value = valueOrThrow(outcome)
    const xml = await readDocumentXml(await readFile(value.outputPath))
    expect(xml).toContain('R&amp;D &lt;乳腺癌&gt; 细胞</w:t><w:br/><w:t xml:space="preserve">第二行')
    expect(xml).toContain('breast &amp; cancer')
    expect(value.report.gates.every(gate => gate.ok)).toBe(true)
  })

  it('aborts with the registry cancellation identity when the caller aborted', async () => {
    const { config } = await assets()
    const controller = new AbortController()
    controller.abort()
    await expect(runSchemeGeneration(directArgs(), { config }, controller.signal))
      .rejects.toMatchObject({ name: 'AbortError' })
  })

  it('rethrows an unexpected error, and prefers the abort identity when aborted mid-flight', async () => {
    // The manifest vouches for bytes that are not a docx: the integrity proof
    // passes and the JSZip parse fails inside the generation await.
    const corrupt = Buffer.from('this is not a zip file at all, just text')
    const { config } = await writeAssets({ paragraphs: [['x']] }, {}, { corruptBytes: corrupt })
    await expect(runSchemeGeneration(directArgs(), { config }, new AbortController().signal)).rejects.toThrow()
    const controller = new AbortController()
    const promise = runSchemeGeneration(directArgs(), { config }, controller.signal)
    controller.abort()
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('maps a self-check red gate to a failure outcome and writes no draft', async () => {
    const { config, root } = await writeAssets({ paragraphs: [['{{研究对象}}'], ['残留[未入清单]']] })
    const outcome = await runSchemeGeneration(
      directArgs({ aiMaterials: { '[英文名]': 'x' } }),
      { config },
      new AbortController().signal,
    )
    expect(outcome.kind).toBe('failure')
    if (outcome.kind !== 'failure') throw new Error('expected failure')
    expect(outcome.code).toBe('SELF_CHECK_FAILED')
    expect(outcome.message).toContain('[未入清单]')
    expect(await readdir(join(root, 'out'))).toEqual([])
  })

  it('maps an unwritable output path to OUTPUT_UNWRITABLE', async () => {
    const { config, root } = await assets()
    // A regular file where the directory belongs makes the write fail.
    const blocked = join(root, 'blocked')
    await writeFile(blocked, 'not a directory')
    const outcome = await runSchemeGeneration(directArgs(), { config: { ...config, outputDir: blocked } }, new AbortController().signal)
    expect(outcome.kind).toBe('failure')
    if (outcome.kind !== 'failure') throw new Error('expected failure')
    expect(outcome.code).toBe('OUTPUT_UNWRITABLE')
  })

  it('rejects a blank templateId and an over-long templateId as INVALID_INPUT', async () => {
    const { config } = await assets()
    const blank = await runSchemeGeneration({ templateId: '   ' }, { config }, new AbortController().signal)
    expect(blank.kind).toBe('failure')
    if (blank.kind !== 'failure') throw new Error('expected failure')
    expect(blank.code).toBe('INVALID_INPUT')
    const long = await runSchemeGeneration({ templateId: 'x'.repeat(300) }, { config }, new AbortController().signal)
    expect(long.kind).toBe('failure')
    if (long.kind !== 'failure') throw new Error('expected failure')
    expect(long.code).toBe('INVALID_INPUT')
  })

  it('rejects a non-map slot map without crashing, settling INVALID_INPUT', async () => {
    const { config } = await assets()
    // A string's own enumerable keys become out-of-vocabulary slot names.
    const outcome = await runSchemeGeneration(
      { templateId: 'TEST/示例方案', values: 'not-a-map' as unknown as Record<string, unknown> },
      { config },
      new AbortController().signal,
    )
    expect(outcome.kind).toBe('failure')
    if (outcome.kind !== 'failure') throw new Error('expected failure')
    expect(outcome.code).toBe('INVALID_INPUT')
  })

  it('maps the failure outcome to the thrown stable error', () => {
    expect(() => {
      valueOrThrow({ kind: 'failure', code: 'INVALID_INPUT', message: 'bad' })
    }).toThrow(TaoluSchemeError)
    try {
      valueOrThrow({ kind: 'failure', code: 'TEMPLATE_INTEGRITY', message: 'drifted' })
      expect.unreachable()
    } catch (error: unknown) {
      expect((error as TaoluSchemeError).code).toBe('TEMPLATE_INTEGRITY')
      expect((error as TaoluSchemeError).name).toBe('TaoluSchemeError')
    }
  })

  it('renders the model-facing text with path, pending slots, gates, and the boundary statement', async () => {
    const { config } = await assets()
    const pending = valueOrThrow(await runSchemeGeneration(
      { templateId: 'TEST/示例方案', values: { '研究对象': '乳腺癌' } },
      { config },
      new AbortController().signal,
    ))
    const text = renderResult(pending)
    expect(text).toContain('含待定项')
    expect(text).toContain(pending.outputPath)
    expect(text).toContain('[数据集]')
    expect(text).toContain('[英文名]')
    expect(text).toContain('价格')
    expect(text).toContain('不会自动外发')
    expect(text).toContain('批注')

    const full = valueOrThrow(await runSchemeGeneration(directArgs(), { config }, new AbortController().signal))
    const fullText = renderResult(full)
    expect(fullText).toContain('结构')
    expect(fullText).not.toContain('含待定项')

    // A red gate never ships in a real result, but the renderer reports one honestly.
    const redReport = { ...full.report, gates: full.report.gates.map((gate, index) => index === 0 ? { ...gate, ok: false } : gate) }
    expect(renderResult({ ...full, report: redReport })).toContain('❌')
  })
})

describe('the presentation helpers', () => {
  it('narrow durable metadata and present only readable envelopes', async () => {
    const { config } = await assets()
    const value = valueOrThrow(await runSchemeGeneration(directArgs(), { config }, new AbortController().signal))
    expect(schemeResultMeta(value)).toEqual(value)
    expect(schemeResultMeta({ tool: 'other' })).toBeUndefined()
    expect(presentTaoluSchemeCall({ templateId: 'TEST/示例方案' }).title).toBe('TEST/示例方案')
    expect(presentTaoluSchemeCall({}).title).toBe('')
    const view = presentTaoluSchemeResult({}, { content: [], isError: false, meta: value })
    expect(view?.title).toBe(value.conclusion)
    expect(presentTaoluSchemeResult({}, { content: [], isError: true })).toBeUndefined()
  })
})
