/**
 * The tool run over synthetic clinical trees: the golden V1 equivalence face
 * — matched-file set, the four fixed data values, and the
 * records/sources/matchCount truncation relation, each expectation annotated
 * with its source line — and the V3 three-error vocabulary, whose failures
 * throw typed errors and never settle as a `no_match` envelope.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import {
  AUTHORIZATION_STATEMENT,
  FILENAME_TOPIC_MATCH_LABEL,
  MAX_RECORDS,
  PRIVACY_CLASSIFICATION_STATEMENT,
  RECORD_DATA_KEYS,
  TAOLU_TCGA_TOOL_NAME,
  TCGA_SOURCE_LABEL,
} from '../src/constants.ts'
import { assertConfigBounds } from '../src/config.ts'
import { TaoluTcgaError } from '../src/errors.ts'
import { readClinicalDirectory } from '../src/reader.ts'
import { renderTaoluTcgaResult, tcgaMetaFromValue, type TaoluTcgaDeclarations } from '../src/result.ts'
import { applyTaoluTcgaTool, presentTaoluTcgaCall, presentTaoluTcgaResult, runTaoluTcgaAvailability } from '../src/tool.ts'
import type { TaoluTcgaConfig, TaoluTcgaResult } from '../src/types.ts'
import { resultSchema } from '../src/wire.ts'
import { disposeTrees, writeClinicalTree, writeEmptyRoot, writeWorkbooklessTree, corruptWorkbook, type ClinicalTree } from './fixtures/tree.ts'

/** The declarations the composed tool always carries. */
const DECLARATIONS: TaoluTcgaDeclarations = {
  authorization: AUTHORIZATION_STATEMENT,
  privacyClassification: PRIVACY_CLASSIFICATION_STATEMENT,
}

/**
 * The privacy classification the user confirmed on 2026-10-14, pinned
 * verbatim so the shipped statement cannot drift from the ruling.
 */
const CONFIRMED_PRIVACY_CLASSIFICATION
  = '受限（患者级临床数据）——去标识化公开临床摘要（条码、出生/死亡天数、生命状态、用药名）；允许入库存储；工具与界面只出文件级元数据与聚合计数，患者级行不出界面、不进报告、不外发。'

/** Config for one tree; the reader resolves every path through it. */
function configFor(tree: ClinicalTree): TaoluTcgaConfig {
  return { dataDir: tree.dataDir }
}

/** The golden tree: one code-matched file, one Chinese-alias file, one miss. */
async function writeGoldenTree(): Promise<ClinicalTree> {
  return writeClinicalTree([
    { name: 'TCGA-BRCA_clinical.xlsx', rows: [['p1', 'breast', 'alive'], ['p2', 'breast', 'dead'], ['p3', 'breast', 'alive'], ['p4', 'breast', 'alive']] },
    { name: '队列-乳腺癌临床.xlsx', rows: [['p5', 'breast', 'dead'], ['p6', 'breast', 'alive']] },
    { name: 'TCGA-LUAD_clinical.xlsx', rows: [['p7', 'lung', 'alive']] },
  ])
}

/** Run one topic against one tree and require a settled result. */
async function settle(tree: ClinicalTree, topic: string, signal = new AbortController().signal): Promise<TaoluTcgaResult> {
  return runTaoluTcgaAvailability({ topic }, configFor(tree), DECLARATIONS, signal)
}

afterEach(async () => {
  await disposeTrees()
})

describe('the golden run (V1)', () => {
  it('matches the code file and the Chinese-alias file, and misses the rest', async () => {
    const tree = await writeGoldenTree()
    const result = await settle(tree, '乳腺癌')
    // 主题词 → 乳腺癌 + Breast cancer + breast neoplasms（:95-103 别名展开）
    expect(result.queryTerms).toEqual(['乳腺癌', 'Breast cancer', 'breast neoplasms'])
    // 命中集合：BRCA 文件名含码（:291-292）；中文别名文件名主题匹配（:293）
    expect(result.status).toBe('matched')
    expect(result.matchCount).toBe(2)
    expect(result.records.map(record => record.data['临床数据文件'])).toEqual([
      'TCGA-BRCA_clinical.xlsx',
      '队列-乳腺癌临床.xlsx',
    ])
    // 四键字面量与值（:306-314）：'工作表' 是硬编码 'Sheet 1'（:310）
    expect(result.records[0]).toEqual({
      id: 'tcga-TCGA-BRCA_clinical.xlsx',
      title: 'TCGA-BRCA_clinical.xlsx',
      data: {
        '临床数据文件': 'TCGA-BRCA_clinical.xlsx',
        '工作表': 'Sheet 1' as const,
        '临床记录行数': '4',
        '主题匹配代码': 'BRCA',
      },
    })
    expect(result.records[1]).toEqual({
      id: 'tcga-队列-乳腺癌临床.xlsx',
      title: '队列-乳腺癌临床.xlsx',
      data: {
        '临床数据文件': '队列-乳腺癌临床.xlsx',
        '工作表': 'Sheet 1' as const,
        '临床记录行数': '2',
        // 码按主题词解析一次（:288-289），对每条记录取 code ?? '文件名主题匹配'（:312）：
        // 即便该文件靠别名命中，标签仍是本次运行解析出的码。
        '主题匹配代码': 'BRCA',
      },
    })
    // sources 不截断、observedMatchCount = 该文件临床行数（:303，经 :301）
    expect(result.sources).toHaveLength(2)
    expect(result.sources.map(source => source.observedMatchCount)).toEqual([4, 2])
    expect(result.sources.every(source => source.source === TCGA_SOURCE_LABEL)).toBe(true)
    expect(result.sources[0]?.locator).toBe(`${tree.subdir}/TCGA-BRCA_clinical.xlsx`)
    expect(result.sources[0]?.versionAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u)
    // 三者关系：records ≤ sources，matchCount = sources 长度
    expect(result.records.length).toBeLessThanOrEqual(result.sources.length)
    expect(result.matchCount).toBe(result.sources.length)
    // 双声明随结果（§3），文本保留限定（§3 末条）
    expect(result.authorization).toBe(AUTHORIZATION_STATEMENT)
    expect(result.privacyClassification).toBe(CONFIRMED_PRIVACY_CLASSIFICATION)
    expect(result.conclusion).toContain('文件数不等于可行样本量')
  })

  it('truncates records at 12 while sources and matchCount stay complete', async () => {
    // 14 个命中文件 > MAX_RECORDS=12（:71）：records 截 12，sources/matchCount 全量
    const files = Array.from({ length: 14 }, (_, index) => ({
      name: `TCGA-BRCA_${String(index + 1).padStart(2, '0')}.xlsx`,
      rows: [[`p${String(index + 1)}`, 'breast', 'alive']],
    }))
    const tree = await writeClinicalTree(files)
    const result = await settle(tree, 'breast cancer')
    expect(result.matchCount).toBe(14)
    expect(result.sources).toHaveLength(14)
    expect(result.records).toHaveLength(MAX_RECORDS)
    expect(result.records.map(record => record.id)).toEqual(
      files.slice(0, MAX_RECORDS).map(file => `tcga-${file.name}`),
    )
    expect(result.records.length).toBeLessThan(result.sources.length)
    // 截断只作用于 records：第 14 个文件的行数仍在 sources 上
    expect(result.sources[13]?.observedMatchCount).toBe(1)
    expect(result.status).toBe('matched')
  })

  it('settles an unknown topic as no_match with empty records and sources', async () => {
    const tree = await writeGoldenTree()
    const result = await settle(tree, '肺癌')
    expect(result.status).toBe('no_match')
    expect(result.matchCount).toBe(0)
    expect(result.records).toEqual([])
    expect(result.sources).toEqual([])
    expect(result.conclusion).toContain('未按当前主题词命中')
  })

  it('matches by uppercase-insensitive code containment exactly as the source spells it', async () => {
    // :292 fileName.toLocaleUpperCase('en-US').includes(code) —— 小写文件名同样命中
    const tree = await writeClinicalTree([{ name: 'tcga-brca_clinical.xlsx', rows: [['p1']] }])
    const result = await settle(tree, '乳腺癌')
    expect(result.matchCount).toBe(1)
    expect(result.records[0]?.data['主题匹配代码']).toBe('BRCA')
  })

  it('keeps a filename-topic-only match labelled without a code', async () => {
    // 主题词不在别名表内 → 码未定义（:288-289），:312 落到 '文件名主题匹配'
    const tree = await writeClinicalTree([{ name: 'GSE-肺癌随访清单.xlsx', rows: [['p1']] }])
    const result = await settle(tree, '肺癌')
    expect(result.status).toBe('matched')
    expect(result.records[0]?.data['主题匹配代码']).toBe(FILENAME_TOPIC_MATCH_LABEL)
  })
})

describe('the three-error vocabulary (V3)', () => {
  it('throws INVALID_INPUT for an empty topic before any filesystem access', async () => {
    // 一个不存在的根：topic 校验先于目录发现（源 :435-436 的顺序），故仍是 INVALID_INPUT
    const tree = { dataDir: 'Z:/definitely-absent-tcga-root', subdir: '' }
    for (const topic of ['', '   ']) {
      try {
        await settle(tree, topic)
        expect.unreachable('expected INVALID_INPUT')
      } catch (error) {
        expect(error).toBeInstanceOf(TaoluTcgaError)
        expect((error as TaoluTcgaError).code).toBe('INVALID_INPUT')
      }
    }
  })

  it('throws SOURCE_MISSING for an absent root and for a root without a subdirectory', async () => {
    const absentRoot = join('Z:', 'definitely-absent-tcga-root')
    const absentSubdir = join('nonexistent', 'TCGA-clinical')
    for (const absent of [absentRoot, absentSubdir]) {
      try {
        await settle({ dataDir: absent, subdir: '' }, '乳腺癌')
        expect.unreachable('expected SOURCE_MISSING')
      } catch (error) {
        expect((error as TaoluTcgaError).code).toBe('SOURCE_MISSING')
      }
    }
    const empty = await writeEmptyRoot()
    await expect(settle(empty, '乳腺癌')).rejects.toMatchObject({ code: 'SOURCE_MISSING' })
  })

  it('throws SOURCE_INVALID for a subdirectory without a workbook and for an unreadable matched file', async () => {
    const workbookless = await writeWorkbooklessTree()
    await expect(settle(workbookless, '乳腺癌')).rejects.toMatchObject({ code: 'SOURCE_INVALID' })
    const tree = await writeClinicalTree([{ name: 'TCGA-BRCA_clinical.xlsx', rows: [['p1']] }])
    await corruptWorkbook(tree, 'TCGA-BRCA_clinical.xlsx')
    try {
      await settle(tree, '乳腺癌')
      expect.unreachable('expected SOURCE_INVALID')
    } catch (error) {
      expect((error as TaoluTcgaError).code).toBe('SOURCE_INVALID')
      expect((error as TaoluTcgaError).message).toContain('cannot be read')
    }
  })

  it('never settles a failure as a no_match envelope', async () => {
    const tree = await writeClinicalTree([{ name: 'TCGA-BRCA_clinical.xlsx', rows: [['p1']] }])
    await corruptWorkbook(tree, 'TCGA-BRCA_clinical.xlsx')
    await expect(runTaoluTcgaAvailability({ topic: '乳腺癌' }, configFor(tree), DECLARATIONS, new AbortController().signal))
      .rejects.toThrowError(TaoluTcgaError)
  })

  it('rethrows caller cancellation before any read, once per matched file afterwards', async () => {
    const controller = new AbortController()
    controller.abort()
    const tree = await writeGoldenTree()
    // 入口检查（源 :435）：取消优先于一切
    await expect(runTaoluTcgaAvailability({ topic: '乳腺癌' }, configFor(tree), DECLARATIONS, controller.signal))
      .rejects.toThrowError(/cancelled/)
    // 逐文件检查（源 :298）：正常信号走到每个文件前的同一检查语句
    const settled = await settle(tree, '乳腺癌')
    expect(settled.matchCount).toBe(2)
    expect(readClinicalDirectory(tree.dataDir).files).toHaveLength(3)
  })

  it('stops at the first matched file whose check observes a mid-run abort', async () => {
    // 两次读取之间无法用真实 fs 状态触发 abort：以计数 getter 模拟「第 3 次检查时已中止」，
    // 即入口检查与首文件检查放行、第二文件检查中止（源 :298 的逐文件语义）。
    let checks = 0
    const signal = { get aborted() { checks += 1; return checks > 3 } } as AbortSignal
    const files = [
      { name: 'TCGA-BRCA_01.xlsx', rows: [['p1']] as string[][] },
      { name: 'TCGA-BRCA_02.xlsx', rows: [['p2']] as string[][] },
      { name: 'TCGA-BRCA_03.xlsx', rows: [['p3']] as string[][] },
    ]
    const tree = await writeClinicalTree(files)
    await expect(runTaoluTcgaAvailability({ topic: '乳腺癌' }, configFor(tree), DECLARATIONS, signal))
      .rejects.toThrowError(/cancelled/)
  })
})

describe('presentation and rendering', () => {
  it('titles the pending card by the topic and reads the settled conclusion for the result card', async () => {
    expect(presentTaoluTcgaCall({ topic: '乳腺癌' }))
      .toEqual({ card: 'generic', title: '乳腺癌', kind: 'search', rawInput: '乳腺癌' })
    const tree = await writeGoldenTree()
    const result = await settle(tree, '乳腺癌')
    expect(presentTaoluTcgaResult({ topic: '乳腺癌' }, { content: [], isError: false, meta: tcgaMetaFromValue(result) as never }))
      .toEqual({ card: 'generic', title: result.conclusion, kind: 'search' })
    expect(presentTaoluTcgaResult({ topic: '乳腺癌' }, { content: [], isError: true })).toBeUndefined()
    expect(presentTaoluTcgaResult({ topic: '乳腺癌' }, { content: [], isError: false, meta: { tool: TAOLU_TCGA_TOOL_NAME } })).toBeUndefined()
  })

  it('renders the two statements and the qualifier into the model text', async () => {
    const tree = await writeGoldenTree()
    const result = await settle(tree, '乳腺癌')
    const text = renderTaoluTcgaResult(result)
    expect(text).toContain(AUTHORIZATION_STATEMENT)
    expect(text).toContain(CONFIRMED_PRIVACY_CLASSIFICATION)
    expect(text).toContain('文件数不等于可行样本量')
  })
})

describe('the activation config check', () => {
  it('rejects a blank dataDir at activation and accepts a declared one', () => {
    expect(() => assertConfigBounds({ dataDir: '   ' })).toThrowError(/dataDir must not be blank/)
    expect(() => assertConfigBounds({ dataDir: 'Z:/any-declared-root' })).not.toThrowError()
  })
})

describe('the registered tool surface through the registry', () => {
  it('renders through the registry, reads as concurrency-safe, and presents the settled card', async () => {
    const tree = await writeClinicalTree([{ name: 'TCGA-BRCA_clinical.xlsx', rows: [['p1', 'breast', 'alive']] }])
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    applyTaoluTcgaTool(ctx, configFor(tree))
    const tool = ctx.tools.get(TAOLU_TCGA_TOOL_NAME)
    expect(tool?.isConcurrencySafe?.({ topic: '乳腺癌' })).toBe(true)
    const executed = await ctx.tools.execute({
      callId: ToolCallId('registry-1'),
      name: TAOLU_TCGA_TOOL_NAME,
      arguments: { topic: '乳腺癌' },
      signal: new AbortController().signal,
    })
    expect(executed.isError).toBe(false)
    // The rendered text comes from the tool's own output.render callback.
    const text = executed.content.map(block => block.type === 'text' ? block.text : '').join('')
    expect(text).toContain('命中 1 个临床数据文件')
    expect(text).toContain(AUTHORIZATION_STATEMENT)
    expect(tool?.presentResult?.({ topic: '乳腺癌' }, executed)).toMatchObject({ card: 'generic', title: (executed.meta as unknown as TaoluTcgaResult).conclusion })
    await ctx.fiber.dispose()
  })
})

describe('the declared output schema', () => {
  it('validates a settled result and pins the four-key record data set', () => {
    const record = {
      id: 'tcga-TCGA-BRCA_clinical.xlsx',
      title: 'TCGA-BRCA_clinical.xlsx',
      data: {
        '临床数据文件': 'TCGA-BRCA_clinical.xlsx',
        '工作表': 'Sheet 1' as const,
        '临床记录行数': '4',
        '主题匹配代码': 'BRCA',
      },
    }
    expect(Object.keys(record.data)).toEqual([...RECORD_DATA_KEYS])
    const result: TaoluTcgaResult = {
      metaVersion: 1,
      tool: TAOLU_TCGA_TOOL_NAME,
      topic: '乳腺癌',
      queryTerms: ['乳腺癌'],
      status: 'matched',
      matchCount: 1,
      records: [record],
      sources: [{ source: TCGA_SOURCE_LABEL, locator: 'd/f.xlsx', versionAt: '2026-01-01T00:00:00Z', observedMatchCount: 4 }],
      conclusion: '结论',
      authorization: AUTHORIZATION_STATEMENT,
      privacyClassification: PRIVACY_CLASSIFICATION_STATEMENT,
    }
    expect(resultSchema.safeParse(result).success).toBe(true)
    expect(resultSchema.safeParse({ ...result, status: 'failed' }).success).toBe(false)
    const overbound = Array.from({ length: MAX_RECORDS + 1 }, () => record)
    expect(resultSchema.safeParse({ ...result, records: overbound }).success).toBe(false)
  })
})
