/**
 * The registered `taolu_product_match` tool through the real tool registry: a
 * valid profile settles with the library's verbatim output and its persisted
 * envelope, invalid input settles with the stable failure, and the
 * presentation reads only the persisted envelope.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import { TAOLU_PRODUCT_MATCH_META_VERSION, TAOLU_PRODUCT_MATCH_TOOL_NAME } from '../src/constants.ts'
import { TaoluProductMatchError } from '../src/errors.ts'
import { applyTaoluProductMatchTool, renderResult, runProductMatch } from '../src/tool.ts'
import { productMatchMetaFromValue, productMatchResultMeta } from '../src/result.ts'
import type { TaoluProductMatchResult } from '../src/types.ts'

/** The model arguments of one valid call (oracle fixture `graduation-master-delivery-yes`). */
function validArgs(): Record<string, unknown> {
  return {
    profile: {
      role: '硕士在读',
      disease: '三阴性乳腺癌',
      goal: '毕业',
      data_situation: '有测序数据',
      budget: '10W内',
      timeline: '1年内',
      has_degree_delivery: '是',
    },
  }
}

/** The model arguments of one call the tree hands to the manual review (oracle fixture `goal-lost-manual`). */
function manualReviewArgs(): Record<string, unknown> {
  return {
    profile: {
      role: '其他',
      disease: '甲状腺结节',
      goal: '迷茫',
      data_situation: '无数据',
      budget: '待定',
      timeline: '未定',
    },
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
  applyTaoluProductMatchTool(ctx)
  const result = await ctx.tools.execute({
    callId: 'product-match-1' as never,
    name: TAOLU_PRODUCT_MATCH_TOOL_NAME,
    arguments: args,
    signal: new AbortController().signal,
  })
  await ctx.fiber.dispose()
  return result
}

describe('the taolu_product_match tool through the registry', () => {
  it('settles a valid profile with the library output and its persisted envelope', async () => {
    const result = await runThroughRegistry(validArgs())
    expect(result.isError).toBe(false)
    const value = result.value as unknown as TaoluProductMatchResult
    expect(value).toMatchObject({
      tool: TAOLU_PRODUCT_MATCH_TOOL_NAME,
      metaVersion: TAOLU_PRODUCT_MATCH_META_VERSION,
      status: 'matched',
    })
    expect(value.matches[0]?.product_id).toBe('shuobo')
    expect(value.fund_path[0]?.id).toBe('xiaoyuan')

    // The envelope the registry persists is exactly what a reader validates.
    expect(productMatchResultMeta(result.meta)).toBeDefined()
    expect(productMatchMetaFromValue(value)).toEqual(productMatchResultMeta(result.meta))
    // The durable payload is lossless JSON with no `undefined` member.
    expect(JSON.stringify(result.meta)).not.toContain('undefined')

    const text = result.content.map(block => block.type === 'text' ? block.text : '').join('')
    expect(text).toContain('硕博陪跑')
    expect(text).toContain('会员本人在读且有毕业论文交付，优先匹配覆盖学位论文与小论文的硕博陪跑')
    expect(text).toContain('院校级课题/校基金')
    expect(text).toContain('本院校在读/在职，具体以院校通知为准')
    expect(text).toContain('限制：')
  })

  it('relays the manual-review fallback verbatim instead of inventing a recommendation', async () => {
    const result = await runThroughRegistry(manualReviewArgs())
    expect(result.isError).toBe(false)
    const value = result.value as unknown as TaoluProductMatchResult
    expect(value.status).toBe('manual_review')
    expect(value.matches).toHaveLength(1)
    expect(value.matches[0]?.product_id).toBe('manual_review')
    const text = result.content.map(block => block.type === 'text' ? block.text : '').join('')
    expect(text).toContain('人工科研评估')
    expect(text).toContain('当前核心目标不够明确，需要人工补问后再进行产品推荐')
  })

  it('settles a structurally invalid call as the registry INVALID_ARGS', async () => {
    const args = validArgs()
    delete (args.profile as Record<string, unknown>).role
    const result = await runThroughRegistry(args)
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'ToolArgsError', code: 'INVALID_ARGS' })
  })

  it('settles an over-bound field as the stable INVALID_INPUT', async () => {
    const args = validArgs()
    ;(args.profile as Record<string, unknown>).disease = '癌'.repeat(300)
    const result = await runThroughRegistry(args)
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'TaoluProductMatchError', code: 'INVALID_INPUT' })
  })

  it('settles an unknown argument key as the stable INVALID_INPUT', async () => {
    const result = await runThroughRegistry({ ...validArgs(), nickname: '小明' })
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'TaoluProductMatchError', code: 'INVALID_INPUT' })
  })

  it('presents the pending call by disease and the completed call by primary match', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    applyTaoluProductMatchTool(ctx)
    const tool = ctx.tools.get(TAOLU_PRODUCT_MATCH_TOOL_NAME)
    // The registered presenter reads the call only once its required arguments
    // are complete, and titles the pending card with the profile's disease.
    expect(tool?.presentCall?.({})).toBeUndefined()
    expect(tool?.presentCall?.(validArgs())).toEqual({ card: 'generic', title: '三阴性乳腺癌' })
    const blankDisease = validArgs()
    ;(blankDisease.profile as Record<string, unknown>).disease = '  '
    expect(tool?.presentCall?.(blankDisease)).toEqual({ card: 'generic', title: '产品匹配' })

    const settled = await runThroughRegistry(validArgs())
    expect(tool?.presentResult?.(validArgs(), settled)).toMatchObject({ card: 'generic', title: '硕博陪跑' })
    const manual = await runThroughRegistry(manualReviewArgs())
    expect(tool?.presentResult?.(manualReviewArgs(), manual)).toMatchObject({ card: 'generic', title: '人工科研评估' })
    // A failed or foreign payload renders no card rather than guessing one.
    const failed: ToolExecutionResult = { isError: true, error: { message: 'x' }, content: [] }
    expect(tool?.presentResult?.(validArgs(), failed)).toBeUndefined()
    const foreign: ToolExecutionResult = { isError: false, value: {}, meta: { tool: 'other' }, content: [] }
    expect(tool?.presentResult?.(validArgs(), foreign)).toBeUndefined()
    // A pure deterministic match shares no source, so it may join a parallel group.
    expect(tool?.isConcurrencySafe?.(validArgs())).toBe(true)
    await ctx.fiber.dispose()
  })

  it('unregisters the tool when its disposer runs', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    const dispose = applyTaoluProductMatchTool(ctx)
    expect(ctx.tools.get(TAOLU_PRODUCT_MATCH_TOOL_NAME)).toBeDefined()
    dispose()
    expect(ctx.tools.get(TAOLU_PRODUCT_MATCH_TOOL_NAME)).toBeUndefined()
    await ctx.fiber.dispose()
  })
})

describe('the run body and the model-facing result text', () => {
  it('throws the stable error for an out-of-schema profile', () => {
    const args = validArgs()
    ;(args.profile as Record<string, unknown>).budget = 42
    try {
      runProductMatch(args)
      expect.unreachable()
    } catch (error: unknown) {
      expect(error).toBeInstanceOf(TaoluProductMatchError)
      expect((error as TaoluProductMatchError).code).toBe('INVALID_INPUT')
      expect((error as TaoluProductMatchError).name).toBe('TaoluProductMatchError')
    }
  })

  it('renders every settled fact verbatim and skips fields the match does not carry', () => {
    const matchedText = renderResult(runProductMatch(validArgs()))
    expect(matchedText).toContain('产品匹配状态：matched')
    expect(matchedText).toContain('[主推荐] 硕博陪跑（shuobo）')
    expect(matchedText).toContain('报价：待业务确认')
    expect(matchedText).toContain('约束：不自动确定动物模型、实验方案或发文结果；复杂实验进入人工科研评估')
    expect(matchedText).toContain('能力标签：陪跑型、服务型')
    expect(matchedText).toContain('[备选] 雪球个性化陪跑（xueqiu）')
    expect(matchedText).toContain('基金申报路径')
    expect(matchedText).toContain('限制：')

    const manualText = renderResult(runProductMatch(manualReviewArgs()))
    expect(manualText).toContain('产品匹配状态：manual_review')
    expect(manualText).toContain('[主推荐] 人工科研评估（manual_review）')
    expect(manualText).toContain('理由：当前核心目标不够明确，需要人工补问后再进行产品推荐')
    // The manual review carries no constraint and no capability tags; no empty lines are printed.
    expect(manualText).not.toContain('约束：')
    expect(manualText).not.toContain('能力标签：')
  })
})
