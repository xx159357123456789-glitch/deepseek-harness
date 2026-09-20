/**
 * The registered `taolu_research_report` tool through the real tool registry:
 * a valid report settles with its canonical value and its persisted envelope,
 * a refused report settles with the stable failure, and the presentation stays
 * the minimal generic card the client replaces with its envelope-rendered
 * report card.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import { TAOLU_RESEARCH_REPORT_META_VERSION, TAOLU_RESEARCH_REPORT_TOOL_NAME } from '../src/constants.ts'
import { applyTaoluResearchReportTool, renderResult } from '../src/tool.ts'
import { researchReportMetaFromValue, researchReportResultMeta } from '../src/result.ts'
import type { TaoluResearchReportResult } from '../src/types.ts'

/** The model arguments of one valid report submission. */
function validArgs(): Record<string, unknown> {
  return {
    topic: '铁死亡在结直肠癌中的作用',
    libraries: [
      {
        library: 'gbd',
        status: '完成',
        evidenceCount: 12,
        summary: 'GBD 提供结直肠癌疾病负担估计，覆盖发病、死亡与 DALY。',
      },
      {
        library: 'geo',
        status: '部分完成',
        evidenceCount: 4,
        summary: 'GEO 命中结直肠癌转录组数据集，铁死亡分型数据待逐套核实。',
      },
      {
        library: 'bibliometrics',
        status: '未执行',
        evidenceCount: 0,
        summary: '本次调研未执行文献计量检索。',
        reason: '文献计量库尚未接入，待接入后补充。',
      },
    ],
    conclusion: '结直肠癌方向的多库数据基础成立，GBD 与 GEO 证据充分，建议先做疾病负担再补转录组验证。',
    limitations: ['文献计量维度缺失，查重结论待补。'],
  }
}

/**
 * Mount the tool on a real registry and run one call.
 * @param args - the model arguments for the call.
 * @returns the settled tool result the registry produced.
 */
async function runThroughRegistry(args: Record<string, unknown>): Promise<ToolExecutionResult> {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  applyTaoluResearchReportTool(ctx)
  const result = await ctx.tools.execute({
    callId: 'report-1' as never,
    name: TAOLU_RESEARCH_REPORT_TOOL_NAME,
    arguments: args,
    signal: new AbortController().signal,
  })
  await ctx.fiber.dispose()
  return result
}

describe('the taolu_research_report tool through the registry', () => {
  it('settles a valid report with its canonical value and persisted envelope', async () => {
    const result = await runThroughRegistry(validArgs())
    expect(result.isError).toBe(false)
    const value = result.value as unknown as TaoluResearchReportResult
    expect(value).toMatchObject({ tool: TAOLU_RESEARCH_REPORT_TOOL_NAME, metaVersion: TAOLU_RESEARCH_REPORT_META_VERSION, topic: '铁死亡在结直肠癌中的作用' })
    expect(value.libraries).toHaveLength(3)

    // The envelope the registry persists is exactly what a reader validates.
    expect(researchReportResultMeta(result.meta)).toBeDefined()
    expect(researchReportMetaFromValue(value)).toEqual(researchReportResultMeta(result.meta))
    // The durable payload is lossless JSON with no `undefined` member.
    expect(JSON.stringify(result.meta)).not.toContain('undefined')

    const text = result.content.map(block => block.type === 'text' ? block.text : '').join('')
    expect(text).toContain('铁死亡在结直肠癌中的作用')
    expect(text).toContain('未执行')
  })

  it('refuses a report outside the schema as a stable failure', async () => {
    const duplicate = validArgs()
    duplicate.libraries = [
      { library: 'gbd', status: '完成', evidenceCount: 1, summary: '第一条 gbd 记录。' },
      { library: 'gbd', status: '完成', evidenceCount: 2, summary: '第二条 gbd 记录。' },
    ]
    const result = await runThroughRegistry(duplicate)
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'TaoluResearchReportError', code: 'INVALID_INPUT' })
    expect(result.meta).toBeUndefined()
  })

  it('presents the minimal generic card and reads the result only through the envelope', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    applyTaoluResearchReportTool(ctx)
    const tool = ctx.tools.get(TAOLU_RESEARCH_REPORT_TOOL_NAME)
    // The registered presenter reads the call only once its required arguments
    // are complete, and titles the pending card with the report topic.
    expect(tool?.presentCall?.({ topic: '铁死亡' })).toBeUndefined()
    expect(tool?.presentCall?.(validArgs())).toEqual({ card: 'generic', title: '铁死亡在结直肠癌中的作用' })

    const result = await runThroughRegistry(validArgs())
    // The completed card stays generic: the client renders its report card
    // from the persisted envelope, so the host presenter adds no duplicate.
    expect(tool?.presentResult?.(validArgs(), result)).toMatchObject({ card: 'generic', title: '铁死亡在结直肠癌中的作用' })
    // A failed result has no envelope, and the presenter says so by absence.
    const failed: ToolExecutionResult = { isError: true, error: { message: '没有可读的报告文件' }, content: [] }
    expect(tool?.presentResult?.(validArgs(), failed)).toBeUndefined()
    // A pure validation tool shares no source, so it may join a parallel group.
    expect(tool?.isConcurrencySafe?.(validArgs())).toBe(true)
    await ctx.fiber.dispose()
  })

  it('unregisters the tool when its disposer runs', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    const dispose = applyTaoluResearchReportTool(ctx)
    expect(ctx.tools.get(TAOLU_RESEARCH_REPORT_TOOL_NAME)).toBeDefined()
    dispose()
    expect(ctx.tools.get(TAOLU_RESEARCH_REPORT_TOOL_NAME)).toBeUndefined()
    await ctx.fiber.dispose()
  })
})

describe('the model-facing report text', () => {
  it('renders each library with its status, count, summary, and stated reason', () => {
    const text = renderResult({
      tool: TAOLU_RESEARCH_REPORT_TOOL_NAME,
      metaVersion: TAOLU_RESEARCH_REPORT_META_VERSION,
      ...(validArgs() as unknown as Omit<TaoluResearchReportResult, 'tool' | 'metaVersion'>),
    })
    expect(text).toContain('调研报告：铁死亡在结直肠癌中的作用')
    expect(text).toContain('- gbd：完成，证据 12 条——GBD 提供结直肠癌疾病负担估计，覆盖发病、死亡与 DALY。')
    expect(text).toContain('- bibliometrics：未执行，证据 0 条——本次调研未执行文献计量检索。')
    expect(text).toContain('原因：文献计量库尚未接入，待接入后补充。')
    expect(text).toContain('限制：')
    expect(text).toContain('- 文献计量维度缺失，查重结论待补。')
  })

  it('omits the reason line and the limitations block a report does not carry', () => {
    const text = renderResult({
      tool: TAOLU_RESEARCH_REPORT_TOOL_NAME,
      metaVersion: TAOLU_RESEARCH_REPORT_META_VERSION,
      topic: '选题',
      libraries: [{ library: 'nhanes', status: '完成', evidenceCount: 2, summary: 'NHANES 覆盖该主题的流行病学队列。' }],
      conclusion: '结论。',
      limitations: [],
    })
    expect(text).not.toContain('原因：')
    expect(text).not.toContain('限制：')
  })
})
