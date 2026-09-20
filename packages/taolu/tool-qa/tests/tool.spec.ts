/**
 * The four tools' run shape: the request check, the settled reading, the
 * stable failure that replaces it, cancellation, and the text and card a reader
 * sees.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ToolResult } from '@deepseek-ai/dsh-tools'
import { CONFIG_CEILINGS, WIRE_BOUNDS } from '../src/wire.ts'
import { assertConfigBounds, withinConfigCeiling } from '../src/config.ts'
import {
  presentTaoluQaCall,
  presentTaoluQaResult,
  renderAnswerRecord,
  renderKnowledgeRecord,
  renderPhenotypeRecord,
  renderTriageRecord,
  runAnswer,
  runKnowledge,
  runPhenotypeSource,
  runTriage,
} from '../src/tool.ts'
import { qaMetaFromResult, qaMetaFromValue, qaResultMeta, qaStatusFromFailure } from '../src/result.ts'
import { TAOLU_QA_META_VERSION } from '../src/constants.ts'
import {
  SERVICE_ROOT,
  answerItem,
  answerPackage,
  knowledgeEntry,
  loadScript,
  phenotypeResult,
  triageResult,
  writeCheckout,
  type FixtureScript,
} from './fixtures/service.ts'
import { answerRecordSchema } from '../src/wire.ts'
import type { TaoluQaConfig } from '../src/types.ts'

let fixture: FixtureScript
/** Temp checkouts a case wrote, removed after it. */
const roots: string[] = []

beforeEach(async () => {
  fixture = await loadScript()
  fixture.reset()
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/**
 * One temp checkout, tracked for teardown.
 * @param overrides - module file name to replacement source.
 * @returns the checkout's absolute directory.
 */
async function checkout(overrides: Record<string, string> = {}): Promise<string> {
  const root = await writeCheckout(overrides)
  roots.push(root)
  return root
}

/** A validated configuration at the shipped bounds. */
function configFor(overrides: Partial<TaoluQaConfig> = {}): TaoluQaConfig {
  return {
    qaServiceRoot: SERVICE_ROOT,
    maxTextChars: CONFIG_CEILINGS.maxTextChars,
    maxAnswerItems: CONFIG_CEILINGS.maxAnswerItems,
    maxKnowledgeEntries: CONFIG_CEILINGS.maxKnowledgeEntries,
    maxPmids: CONFIG_CEILINGS.maxPmids,
    maxFieldChars: CONFIG_CEILINGS.maxFieldChars,
    maxAnswerFileBytes: CONFIG_CEILINGS.maxAnswerFileBytes,
    ...overrides,
  }
}

/** A signal that never aborts. */
const live = (): AbortSignal => new AbortController().signal

describe('request checks', () => {
  it('rejects an empty and a whitespace-only request without reaching the service', async () => {
    const config = configFor()
    for (const text of ['', '   \n ']) {
      expect(await runAnswer({ text }, config, live())).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    }
    expect(await runTriage('', config, live())).toMatchObject({ code: 'INVALID_INPUT' })
    expect(await runPhenotypeSource('  ', config, live())).toMatchObject({ code: 'INVALID_INPUT' })
    expect(fixture.calls).toEqual([])
  })

  it('rejects a request longer than the configured bound', async () => {
    const outcome = await runAnswer({ text: 'x'.repeat(11) }, configFor({ maxTextChars: 10 }), live())
    expect(outcome).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    expect(outcome.kind === 'failure' ? outcome.message : '').toMatch(/at most 10 characters/u)
  })
})

describe('answer requests carrying scheme files', () => {
  /**
   * One saved scheme file under a tracked temp root.
   * @param name - the file name the merged request will header.
   * @param content - the bytes to write.
   * @returns the file's path.
   */
  async function schemeFile(name: string, content: string): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), 'dsh-qa-tool-file-'))
    roots.push(root)
    const path = join(root, name)
    await writeFile(path, content, 'utf8')
    return path
  }

  it('answers the material the files carry, not the paths', async () => {
    fixture.script.answer = answerPackage([answerItem()])
    const path = await schemeFile('方案.docx', '样本量多少？\n')

    const outcome = await runAnswer({ files: [path] }, configFor(), live())

    expect(outcome.kind).toBe('settled')
    // The service is handed the material, so the extraction reads the file's own
    // text — the model never has to restate a docx it cannot parse.
    expect(fixture.calls[0]).toContain('样本量多少？')
    expect(fixture.calls[0]).toContain('方案材料 1，文件 方案.docx：')
    expect(fixture.calls[0]).not.toContain(path)
  })

  it('rejects a request with neither pasted text nor a file', async () => {
    const outcome = await runAnswer({}, configFor(), live())

    expect(outcome).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    expect(outcome.kind === 'failure' ? outcome.message : '').toMatch(/needs pasted text or at least one scheme file/u)
    expect(fixture.calls).toEqual([])
  })

  it('rejects more files than one call may carry, before opening any of them', async () => {
    const files = Array.from({ length: WIRE_BOUNDS.answerFiles + 1 }, (_, index) => `/saved/方案-${String(index)}.txt`)

    const outcome = await runAnswer({ files }, configFor(), live())

    expect(outcome).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    expect(outcome.kind === 'failure' ? outcome.message : '')
      .toMatch(new RegExp(`at most ${String(WIRE_BOUNDS.answerFiles)} scheme files`, 'u'))
    expect(fixture.calls).toEqual([])
  })

  it('holds the merged material to the same character bound a pasted request has', async () => {
    const path = await schemeFile('方案.txt', 'x'.repeat(40))

    const outcome = await runAnswer({ files: [path] }, configFor({ maxTextChars: 10 }), live())

    expect(outcome).toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    expect(outcome.kind === 'failure' ? outcome.message : '').toMatch(/at most 10 characters/u)
    expect(fixture.calls).toEqual([])
  })

  it('reports a file refusal with its own stable code', async () => {
    const path = await schemeFile('方案.pdf', 'not a scheme')

    const outcome = await runAnswer({ files: [path] }, configFor(), live())

    expect(outcome).toMatchObject({ kind: 'failure', code: 'FILE_TYPE_UNSUPPORTED' })
    expect(fixture.calls).toEqual([])
  })

  it('maps every request-file code to a failed run, never to a cancellation', () => {
    for (const code of ['FILE_TYPE_UNSUPPORTED', 'FILE_UNREADABLE', 'FILE_TOO_LARGE'] as const) {
      expect(qaStatusFromFailure({ name: 'TaoluQaError', code })).toEqual({ status: 'failed', code })
    }
  })
})

describe('settled runs', () => {
  it('answers through the configured service and carries its counts', async () => {
    fixture.script.answer = answerPackage([answerItem()])
    const outcome = await runAnswer({ text: '暴露变量的界定' }, configFor(), live())
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.record.stats).toMatchObject({ total: 1, answered: 1, routed: 0 })
    expect(outcome.record.engine).toBe('local')
    expect(fixture.calls).toEqual(['暴露变量的界定'])
  })

  it('classifies, resolves PMIDs, and audits the knowledge base', async () => {
    fixture.script.triage = triageResult()
    fixture.script.phenotype = phenotypeResult()
    fixture.script.knowledge = [knowledgeEntry()]
    vi.stubEnv('FEISHU_APP_ID', 'app-id')
    vi.stubEnv('FEISHU_APP_SECRET', 'app-secret')

    expect(await runTriage('什么是 WGCNA', configFor(), live())).toMatchObject({ kind: 'settled' })
    const phenotype = await runPhenotypeSource('铁死亡的基因来源有哪些', configFor(), live())
    if (phenotype.kind !== 'settled') throw new Error('expected a settled run')
    expect(phenotype.record.pmids).toEqual(['12345678'])
    const knowledge = await runKnowledge(configFor(), live())
    if (knowledge.kind !== 'settled') throw new Error('expected a settled run')
    expect(knowledge.record.entries).toHaveLength(1)
  })

  it('reports a missing checkout as a stable failure before any call', async () => {
    const outcome = await runKnowledge(configFor({ qaServiceRoot: `${SERVICE_ROOT}-absent` }), live())
    expect(outcome).toMatchObject({ kind: 'failure', code: 'SERVICE_UNLOADABLE' })
  })
})

describe('cancellation', () => {
  it('aborts before the service is reached', async () => {
    const aborted = new AbortController()
    aborted.abort()
    await expect(runAnswer({ text: 'x' }, configFor(), aborted.signal)).rejects.toThrow(/cancelled/u)
    expect(fixture.calls).toEqual([])
  })

  it('aborts while the service call is in flight and publishes no reading', async () => {
    let release = (): void => {}
    fixture.script.gate = new Promise<void>((resolve) => { release = resolve })
    fixture.script.answer = answerPackage([answerItem()])
    const controller = new AbortController()
    const pending = runAnswer({ text: '暴露变量的界定' }, configFor(), controller.signal)
    while (fixture.calls.length === 0) await new Promise(resolve => setTimeout(resolve, 1))
    controller.abort()
    release()
    await expect(pending).rejects.toThrow(/cancelled/u)
  })

  it('aborts during the module load, before the service is called', async () => {
    const root = await checkout({
      'answer.ts': 'await new Promise(resolve => setTimeout(resolve, 200))\n'
        + 'export async function answerPackage(): Promise<unknown> { return undefined }\n',
    })
    const controller = new AbortController()
    const pending = runKnowledge(configFor({ qaServiceRoot: root }), controller.signal)
    controller.abort()
    await expect(pending).rejects.toThrow(/cancelled/u)
  })
})

describe('failures raised by the service itself', () => {
  it('reports a raw error the knowledge reading raised', async () => {
    const root = await checkout({
      'server.ts': 'export function revisionOf(): string { throw new Error("知识库文件不存在") }\n',
    })
    const outcome = await runKnowledge(configFor({ qaServiceRoot: root }), live())
    expect(outcome).toMatchObject({ kind: 'failure', code: 'SERVICE_FAILED' })
    expect(outcome.kind === 'failure' ? outcome.message : '').toContain('知识库文件不存在')
  })

  it('reports a raised value that is not an error', async () => {
    const root = await checkout({
      'store.ts': 'export const DEFAULT_KB_FILE = "kb.json"\n'
        + 'export function listPublicEntries(): unknown { throw "kb unreadable" }\n',
    })
    const outcome = await runKnowledge(configFor({ qaServiceRoot: root }), live())
    expect(outcome).toMatchObject({ kind: 'failure', code: 'SERVICE_FAILED' })
    expect(outcome.kind === 'failure' ? outcome.message : '').toContain('kb unreadable')
  })
})

describe('model-facing text', () => {
  it('renders an answered item with its source entries and its boundary lines', async () => {
    fixture.script.answer = answerPackage([answerItem({
      answer: '以是否接受 RRT 为二分类暴露。',
      sourceEntryIds: ['kb-hist-ckd-01'],
      boundaries: ['不得照搬到其他方案'],
      advisories: ['引用前须确认'],
    })])
    const outcome = await runAnswer({ text: '暴露变量的界定' }, configFor(), live())
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    const text = renderAnswerRecord(outcome.record)
    expect(text).toContain('q-1 (A, answered): 暴露变量的界定')
    expect(text).toContain('source entries: kb-hist-ckd-01')
    expect(text).toContain('- 不得照搬到其他方案')
    expect(text).toContain('- 引用前须确认')
    expect(text).toContain('Limitations:')
  })

  it('renders a routed item with its target and its reason', async () => {
    fixture.script.answer = answerPackage([answerItem({
      outcome: 'routed',
      routeTo: '人工复核',
      routeReason: '命中条目 kb-hist-ckd-04 的硬拦截边界（HARD），不得自动答复',
    })])
    const outcome = await runAnswer({ text: '这个数据集的可靠性结论如何确定？' }, configFor(), live())
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    const text = renderAnswerRecord(outcome.record)
    expect(text).toContain('routed to: 人工复核')
    expect(text).toContain('reason: 命中条目 kb-hist-ckd-04')
  })

  it('renders a routed item the service left without a target or a reason', async () => {
    fixture.script.answer = answerPackage([answerItem({ outcome: 'routed' })])
    const outcome = await runAnswer({ text: 'x' }, configFor(), live())
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(renderAnswerRecord(outcome.record)).toContain('routed to: (unstated)')
    expect(renderAnswerRecord(outcome.record)).toContain('reason: (unstated)')
  })

  it('renders a triage item with and without a scheme-check finding', async () => {
    fixture.script.triage = triageResult({
      items: [{
        id: 'q-1',
        rawQuestion: '我们假定目的基因一定是高表达',
        background: '本地规则兜底分类',
        type: 'G',
        nextAction: '方案体检',
        checklist: ['补充阴性结果下的备选分析路径'],
        confidence: 0.9,
        g: {
          riskLevel: 'high',
          presupposedClaims: ['目的基因一定是高表达'],
          fragileSteps: ['单细胞通讯分析'],
          fallbackAdvice: ['改为表达相关性分析'],
          clientMessage: '如果分析结果不理想，也是客观存在的。',
        },
      }],
    })
    const first = await runTriage('x', configFor(), live())
    if (first.kind !== 'settled') throw new Error('expected a settled run')
    const text = renderTriageRecord(first.record)
    expect(text).toContain('q-1: G — 方案体检 (confidence 0.9)')
    expect(text).toContain('- 补充阴性结果下的备选分析路径')
    expect(text).toContain('- assumed: 目的基因一定是高表达')
    expect(text).toContain('- depends on it: 单细胞通讯分析')
    expect(text).toContain('- suggested message: 如果分析结果不理想')

    fixture.reset()
    fixture.script.triage = triageResult()
    const second = await runTriage('x', configFor(), live())
    if (second.kind !== 'settled') throw new Error('expected a settled run')
    expect(renderTriageRecord(second.record)).not.toContain('scheme check')
  })

  it('renders a phenotype answer as PMIDs and nothing else', async () => {
    fixture.script.phenotype = phenotypeResult({ pmids: ['1', '2'] })
    vi.stubEnv('FEISHU_APP_ID', 'app-id')
    vi.stubEnv('FEISHU_APP_SECRET', 'app-secret')
    const answered = await runPhenotypeSource('铁死亡', configFor(), live())
    if (answered.kind !== 'settled') throw new Error('expected a settled run')
    expect(renderPhenotypeRecord(answered.record)).toContain('PMIDs: 1, 2')

    fixture.reset()
    vi.stubEnv('FEISHU_APP_ID', 'app-id')
    vi.stubEnv('FEISHU_APP_SECRET', 'app-secret')
    fixture.script.phenotype = phenotypeResult({ outcome: 'routed', phenotype: undefined, pmids: undefined, routeReason: '表型未检索到', detail: { total: 0, resolved: 0, ambiguous: 0, notFound: 0 } })
    const routed = await runPhenotypeSource('量子隧穿效应', configFor(), live())
    if (routed.kind !== 'settled') throw new Error('expected a settled run')
    expect(renderPhenotypeRecord(routed.record)).not.toContain('PMIDs:')
  })

  it('renders the approved entries a knowledge audit returns', async () => {
    fixture.script.knowledge = [knowledgeEntry({ boundaries: [] })]
    const outcome = await runKnowledge(configFor(), live())
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    const text = renderKnowledgeRecord(outcome.record)
    expect(text).toContain('kb-hist-ckd-01 (生信, 变量界定): RRT 暴露变量如何确定？')
    expect(text).toContain('以是否接受肾脏替代治疗作为二分类暴露。')
    expect(text).not.toContain('boundary:')
  })

  it('renders a record that states no limitation without an empty block', () => {
    // A durable record written by another build may carry no limitation line;
    // the schema permits it, so the renderer must not print an empty header.
    const record = answerRecordSchema.parse({
      tool: 'qa_answer',
      metaVersion: 1,
      engine: 'local',
      conclusion: 'nothing to state',
      limitations: [],
      stats: { total: 0, answered: 0, routed: 0, byType: {} },
      items: [],
      itemsTruncated: false,
      fieldsTruncated: false,
    })
    expect(renderAnswerRecord(record)).toBe('nothing to state\n')
  })
})

describe('cards', () => {
  it('titles a pending card by its request and falls back to the tool name', () => {
    expect(presentTaoluQaCall({ text: '暴露变量的界定' }, 'qa_answer')).toEqual({
      card: 'generic',
      title: '暴露变量的界定',
      kind: 'search',
      rawInput: '暴露变量的界定',
    })
    expect(presentTaoluQaCall({}, 'qa_knowledge').title).toBe('qa_knowledge')
    expect(presentTaoluQaCall({ text: '   ' }, 'qa_knowledge').title).toBe('qa_knowledge')
  })

  it('titles a completed card by the reading it reached, and none for a failure', async () => {
    fixture.script.answer = answerPackage([answerItem()])
    const outcome = await runAnswer({ text: 'x' }, configFor(), live())
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    const meta = qaMetaFromValue(outcome.record)
    expect(presentTaoluQaResult({ isError: false, meta } as unknown as ToolResult))
      .toMatchObject({ card: 'generic', title: outcome.record.conclusion })
    expect(presentTaoluQaResult({ isError: true } as unknown as ToolResult)).toBeUndefined()
    expect(presentTaoluQaResult({ isError: false, meta: { tool: 'other' } } as unknown as ToolResult)).toBeUndefined()
  })
})

describe('result envelope', () => {
  it('maps a failure code to its settled status, and an unknown one to failed', () => {
    expect(qaStatusFromFailure({ name: 'TaoluQaError', code: 'ABORTED' })).toEqual({ status: 'cancelled', code: 'ABORTED' })
    expect(qaStatusFromFailure({ name: 'TaoluQaError', code: 'ABORTED_BEFORE_DISPATCH' }).status).toBe('cancelled')
    expect(qaStatusFromFailure({ name: 'TaoluQaError', code: 'CANCELLED' }).status).toBe('cancelled')
    expect(qaStatusFromFailure({ name: 'TaoluQaError', code: 'MODEL_PATH_UNSUPPORTED' }))
      .toEqual({ status: 'failed', code: 'MODEL_PATH_UNSUPPORTED' })
    expect(qaStatusFromFailure({ name: 'X', code: 'SOMETHING_ELSE' })).toEqual({ status: 'failed', code: 'SOMETHING_ELSE' })
    expect(qaStatusFromFailure(undefined)).toEqual({ status: 'failed', code: 'TOOL_FAILED' })
  })

  it('refuses a durable payload outside the record schema', async () => {
    fixture.script.answer = answerPackage([answerItem()])
    const outcome = await runAnswer({ text: 'x' }, configFor(), live())
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    const meta = qaMetaFromValue(outcome.record)
    expect(meta.metaVersion).toBe(TAOLU_QA_META_VERSION)
    expect(qaResultMeta(meta)?.tool).toBe('qa_answer')
    expect(qaResultMeta({ tool: 'qa_answer' })).toBeUndefined()
    expect(qaMetaFromResult({ isError: false, meta } as unknown as ToolResult)?.tool).toBe('qa_answer')
    expect(() => qaMetaFromValue({ ...outcome.record, extra: 1 } as never)).toThrow(/extra/u)
  })
})

describe('configuration bounds', () => {
  it('accepts a configuration at every ceiling and rejects one above any', () => {
    const atCeiling = configFor()
    expect(() => assertConfigBounds(atCeiling)).not.toThrow()
    expect(withinConfigCeiling('maxFieldChars', CONFIG_CEILINGS.maxFieldChars)).toBe(true)
    expect(withinConfigCeiling('maxFieldChars', CONFIG_CEILINGS.maxFieldChars + 1)).toBe(false)
    expect(withinConfigCeiling('qaServiceRoot', 1)).toBe(true)

    expect(() => assertConfigBounds({ ...atCeiling, maxFieldChars: CONFIG_CEILINGS.maxFieldChars + 1 }))
      .toThrow(/maxFieldChars must not exceed/u)
    expect(() => assertConfigBounds({ ...atCeiling, maxTextChars: CONFIG_CEILINGS.maxTextChars + 1 }))
      .toThrow(/maxTextChars must not exceed/u)
    expect(() => assertConfigBounds({ ...atCeiling, maxAnswerItems: 0 })).toThrow(/must be a positive integer/u)
    expect(() => assertConfigBounds({ ...atCeiling, qaServiceRoot: '   ' })).toThrow(/qaServiceRoot must not be blank/u)
  })

  it('keeps every protocol bound at or above its configured ceiling', () => {
    expect(CONFIG_CEILINGS.maxAnswerItems).toBe(WIRE_BOUNDS.items)
    expect(CONFIG_CEILINGS.maxKnowledgeEntries).toBe(WIRE_BOUNDS.entries)
    expect(CONFIG_CEILINGS.maxPmids).toBe(WIRE_BOUNDS.pmids)
    expect(CONFIG_CEILINGS.maxFieldChars).toBe(WIRE_BOUNDS.text)
  })
})
