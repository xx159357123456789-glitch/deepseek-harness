/**
 * Schema drift through the real tool registry: each tool's declared
 * `output.schema` is compiled and enforced by `ToolRuntime` on every successful
 * value, so a body that stops producing a field the schema requires fails here
 * rather than in a consumer. One case per tool runs through that pipeline,
 * together with the persisted envelope and the presentation the registry
 * produces from it, and the structural refusals run through the same executor
 * rather than through the bodies directly.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import type { WebRuntime } from '@deepseek-ai/dsh-web'
import {
  NOT_PERFORMED_LIMITATION,
  TAOLU_LIT_DECOMPOSE_TOOL_NAME,
  TAOLU_LIT_EXECUTE_TOOL_NAME,
  TAOLU_LIT_EXPAND_TOOL_NAME,
  TAOLU_LIT_META_VERSION,
  TAOLU_LIT_TOOL_NAME,
} from '../src/constants.ts'
import type { TaoluLitConfig, TaoluLitPlanResult, TaoluLitResult } from '../src/types.ts'
import { applyTaoluLitTool } from '../src/tool.ts'
import { litDraftMeta, litMetaFromValue, litResultMeta } from '../src/result.ts'
import { draftMetaSchema, planMetaSchema, resultMetaSchema } from '../src/wire.ts'
import { esearchResponse, esummaryResponse, litConfig, stubWeb, textResponse } from './fixtures/stub.ts'

/** The confirmed expression every measured case below hands to the run. */
const CONFIRMED = '(breast cancer)'

/** A pubmed fixture answering the volume, the bibliometric search, and one candidate. */
function fixtureWeb(): WebRuntime {
  return stubWeb((request) => {
    const term = request.url.searchParams.get('term') ?? ''
    if (request.url.pathname.endsWith('esummary.fcgi')) {
      return esummaryResponse(request.url, { 1: { title: 'Breast cancer bibliometrics', source: 'J', pubdate: '2021' } })
    }
    if (term.includes('"bibliometrics"')) return esearchResponse(request.url, 400, ['1'])
    if (term.includes('[Title/Abstract]')) return esearchResponse(request.url, 600)
    return esearchResponse(request.url, 500)
  }).web
}

/**
 * Mount the three tools on a real registry.
 * @param web - the fetch runtime a run reaches PubMed through.
 * @param config - the deployment configuration for this mount.
 * @returns the mounted context.
 */
async function mount(web: WebRuntime, config: TaoluLitConfig = litConfig()): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  applyTaoluLitTool(ctx, config, { web })
  return ctx
}

/**
 * Execute one call through the mounted registry.
 * @param ctx - the mounted context.
 * @param name - the tool to call.
 * @param args - the model arguments.
 * @param callId - the call identity.
 * @returns the registry's result.
 */
async function call(ctx: Context, name: string, args: unknown, callId = 'drift-1'): Promise<ToolExecutionResult> {
  return await ctx.tools.execute({
    callId: callId as never,
    name,
    arguments: args,
    signal: new AbortController().signal,
  })
}

/** The confirmed execution arguments every measured case uses. */
const EXECUTE_ARGS = { topic: 'breast cancer', query: CONFIRMED, primaryTerm: 'breast cancer' }

describe('output schema drift through the tool registry', () => {
  it('accepts the completed, no_results, and conditional values the execution body produces', async () => {
    const ctx = await mount(fixtureWeb())
    const completed = await call(ctx, TAOLU_LIT_EXECUTE_TOOL_NAME, EXECUTE_ARGS)
    expect(completed.isError).toBe(false)
    expect(completed.value).toMatchObject({ outcome: 'completed', metaVersion: TAOLU_LIT_META_VERSION, tool: TAOLU_LIT_EXECUTE_TOOL_NAME })

    const noResults = await call(await mount(stubWeb(request => esearchResponse(request.url, 0)).web), TAOLU_LIT_EXECUTE_TOOL_NAME, { topic: 'zika virus', query: '(zika virus)' }, 'drift-2')
    expect(noResults.value).toMatchObject({ outcome: 'no_results', volume: { totalResults: 0 } })

    // An unresolved repetition pre-check is the third outcome the schema admits.
    const unresolved = stubWeb((request) => {
      const term = request.url.searchParams.get('term') ?? ''
      return term.includes('"bibliometrics"') ? textResponse(request.url, 'down', 503) : esearchResponse(request.url, 500)
    })
    const conditional = await call(await mount(unresolved.web), TAOLU_LIT_EXECUTE_TOOL_NAME, EXECUTE_ARGS, 'drift-3')
    expect(conditional.value).toMatchObject({ outcome: 'conditional', duplicateCheck: { evidenceLevel: 'indeterminate' } })
    await ctx.fiber.dispose()
  }, 30_000)

  it('accepts the draft and expansion values their bodies produce', async () => {
    const ctx = await mount(fixtureWeb())
    const draft = await call(ctx, TAOLU_LIT_DECOMPOSE_TOOL_NAME, {
      topic: '乳腺癌 肝癌和中医',
      terms: ['乳腺癌', '肝癌', '中医'],
      relations: ['OR', 'AND'],
    })
    expect(draft.isError).toBe(false)
    expect(draft.value).toEqual({
      tool: TAOLU_LIT_DECOMPOSE_TOOL_NAME,
      metaVersion: TAOLU_LIT_META_VERSION,
      topic: '乳腺癌 肝癌和中医',
      terms: ['乳腺癌', '肝癌', '中医'],
      relations: ['OR', 'AND'],
    })
    expect(draftMetaSchema.safeParse(draft.meta).success).toBe(true)

    const plan = await call(ctx, TAOLU_LIT_EXPAND_TOOL_NAME, {
      topic: '乳腺癌 肝癌和中医',
      terms: [{ text: '乳腺癌' }, { text: '肝癌', translated: 'Liver cancer' }, { text: '中医' }],
      relations: ['OR', 'AND'],
    }, 'drift-2')
    expect(plan.isError).toBe(false)
    const value = plan.value as unknown as TaoluLitPlanResult
    expect(value.query).toContain('"Breast cancer"[Title/Abstract]')
    expect(value.query).toContain('"Liver cancer"[Title/Abstract]')
    expect(value.query).toContain('"TCM"[Title/Abstract]')
    expect(planMetaSchema.safeParse(plan.meta).success).toBe(true)
    await ctx.fiber.dispose()
  }, 30_000)

  it('enforces the relations invariant and the structural bounds through the executor', async () => {
    const ctx = await mount(fixtureWeb())
    const refusals: readonly (readonly [unknown, string])[] = [
      [{ topic: 't', terms: ['a', 'b'], relations: [] }, 'RELATIONS_LENGTH_MISMATCH'],
      [{ topic: 't', terms: [], relations: [] }, 'TERMS_OUT_OF_BOUNDS'],
      [{ topic: 't', terms: ['a', '   '], relations: ['AND'] }, 'EMPTY_TERM_SLOT'],
      [{ topic: 't', terms: ['a', 'A'], relations: ['AND'] }, 'DUPLICATE_TERM_SLOT'],
      [{ topic: 't', terms: ['x'.repeat(129)], relations: [] }, 'TERM_TOO_LONG'],
      [{ topic: '   ', terms: ['a'], relations: [] }, 'INVALID_TOPIC'],
    ]
    for (const [args, code] of refusals) {
      const failed = await call(ctx, TAOLU_LIT_DECOMPOSE_TOOL_NAME, args)
      expect(failed.isError, code).toBe(true)
      expect(failed.error?.info?.code, code).toBe(code)
      expect(failed.meta, code).toBeUndefined()
    }
    await ctx.fiber.dispose()
  }, 30_000)

  it('persists a metadata envelope the reader validates and presents a card from it', async () => {
    const ctx = await mount(fixtureWeb())
    const result = await call(ctx, TAOLU_LIT_EXECUTE_TOOL_NAME, EXECUTE_ARGS)
    const meta = litResultMeta(result.meta)
    expect(meta).toBeDefined()
    expect(meta).toMatchObject({ tool: TAOLU_LIT_EXECUTE_TOOL_NAME, metaVersion: TAOLU_LIT_META_VERSION, status: 'completed', topic: 'breast cancer' })

    const value = result.value as unknown as TaoluLitResult
    expect(resultMetaSchema.safeParse(litMetaFromValue(value)).success).toBe(true)
    // Every optional field is either present or omitted; the durable payload is
    // lossless JSON with no `undefined` member.
    expect(JSON.stringify(result.meta)).not.toContain('undefined')
    await ctx.fiber.dispose()
  }, 30_000)

  it('renders the model-facing text from the settled value', async () => {
    const ctx = await mount(fixtureWeb())
    const result = await call(ctx, TAOLU_LIT_EXECUTE_TOOL_NAME, EXECUTE_ARGS)
    const text = result.content.map(block => block.type === 'text' ? block.text : '').join('')
    expect(text).toContain('检索式：(breast cancer)')
    expect(text).toContain('PubMed 速率模式：未认证')
    expect(text).toContain('限制：')
    await ctx.fiber.dispose()
  }, 30_000)

  it('carries the pre-check wording the run actually reached', async () => {
    const ctx = await mount(stubWeb(request => esearchResponse(request.url, 1)).web)
    const belowThreshold = await call(ctx, TAOLU_LIT_EXECUTE_TOOL_NAME, { topic: '医用大麻', query: '(cannabis)', primaryTerm: 'cannabis' })
    const value = belowThreshold.value as unknown as TaoluLitResult
    expect(value.outcome).toBe('completed')
    expect(value.limitations).toContain(NOT_PERFORMED_LIMITATION)
    await ctx.fiber.dispose()
  }, 30_000)

  it('keeps a configured API key out of every registry-produced value', async () => {
    const ctx = await mount(fixtureWeb(), litConfig({ pubmedApiKey: 'secret-key' }))
    const result = await call(ctx, TAOLU_LIT_EXECUTE_TOOL_NAME, EXECUTE_ARGS)
    expect(result.isError).toBe(false)
    // The run reached the source authenticated; nothing it returns or persists
    // carries the key, and nothing at this level had to redact it.
    expect(JSON.stringify(result.value)).not.toContain('secret-key')
    expect(JSON.stringify(result.meta)).not.toContain('secret-key')
    expect(result.content.map(block => block.type === 'text' ? block.text : '').join('')).not.toContain('secret-key')
    expect(litResultMeta(result.meta)?.source.locator).not.toContain('secret-key')
    await ctx.fiber.dispose()
  }, 30_000)

  it('declares a closed execution schema carrying every frozen field', async () => {
    const ctx = await mount(fixtureWeb())
    const tool = ctx.tools.get(TAOLU_LIT_EXECUTE_TOOL_NAME)
    const schema = tool?.output.schema
    expect(schema).toBeDefined()
    expect(schema?.additionalProperties).toBe(false)
    expect(schema?.required).toEqual([
      'outcome',
      'metaVersion',
      'tool',
      'topic',
      'query',
      'volume',
      'duplicateCheck',
      'topArticles',
      'similarTopics',
      'conclusion',
      'limitations',
      'source',
    ])
    const properties = schema?.properties as Record<
      string,
      { additionalProperties?: boolean; properties?: Record<string, { enum?: string[] }> }
    >
    expect(properties.volume?.additionalProperties).toBe(false)
    expect(properties.duplicateCheck?.properties?.evidenceLevel?.enum)
      .toEqual(['no_coverage_found', 'possible_coverage', 'clear_coverage', 'indeterminate'])
    // A read-only tool is concurrency safe, and its completed card comes from
    // the persisted envelope rather than from the prose.
    expect(tool?.isConcurrencySafe?.(EXECUTE_ARGS)).toBe(true)
    const executed = await call(ctx, TAOLU_LIT_EXECUTE_TOOL_NAME, EXECUTE_ARGS, 'drift-card')
    expect(tool?.presentResult?.(EXECUTE_ARGS, executed)).toMatchObject({ card: 'generic' })
    await ctx.fiber.dispose()
  }, 30_000)

  it('declares a closed drafting schema and a closed expansion schema', async () => {
    const ctx = await mount(fixtureWeb())
    const draft = ctx.tools.get(TAOLU_LIT_DECOMPOSE_TOOL_NAME)
    expect(draft?.output.schema?.additionalProperties).toBe(false)
    expect(draft?.output.schema?.required).toEqual(['tool', 'metaVersion', 'topic', 'terms', 'relations'])
    const draftProperties = draft?.output.schema?.properties as Record<string, { enum?: string[]; items?: { enum?: string[] } }>
    expect(draftProperties.relations?.items?.enum).toEqual(['AND', 'OR', 'NOT'])
    expect(draft?.isConcurrencySafe?.({ topic: 't', terms: ['a'], relations: [] })).toBe(true)

    const plan = ctx.tools.get(TAOLU_LIT_EXPAND_TOOL_NAME)
    expect(plan?.output.schema?.additionalProperties).toBe(false)
    expect(plan?.output.schema?.required).toEqual(['tool', 'metaVersion', 'topic', 'relations', 'slots', 'query', 'unmatchedOmit'])
    expect(plan?.isConcurrencySafe?.({ topic: 't', terms: [{ text: 'a' }], relations: [] })).toBe(true)

    // The historical single-tool name is no longer registered, while its
    // constant stays exported for the projection's replay of old sessions.
    expect(ctx.tools.get(TAOLU_LIT_TOOL_NAME)).toBeUndefined()
    expect(TAOLU_LIT_TOOL_NAME).toBe('taolu_literature_feasibility')
    const draftMeta = litDraftMeta({ tool: TAOLU_LIT_DECOMPOSE_TOOL_NAME, metaVersion: TAOLU_LIT_META_VERSION, draft: { topic: 't', terms: ['a'], relations: [] } })
    expect(draftMeta?.draft.terms).toEqual(['a'])
    expect(litDraftMeta(undefined)).toBeUndefined()
    await ctx.fiber.dispose()
  }, 30_000)

  it('reports a failed call as an error result carrying its stable code', async () => {
    const ctx = await mount(stubWeb(request => textResponse(request.url, 'down', 503)).web)
    const result = await call(ctx, TAOLU_LIT_EXECUTE_TOOL_NAME, EXECUTE_ARGS)
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'TaoluLitError', code: 'PUBMED_SERVER_ERROR' })
    expect(result.meta).toBeUndefined()
    await ctx.fiber.dispose()
  }, 30_000)

  it('reports a cancelled call as an abort, distinct from a failure', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    const stub = stubWeb(() => new Promise(() => {}))
    applyTaoluLitTool(ctx, litConfig(), { web: stub.web })
    const controller = new AbortController()
    const pending = ctx.tools.execute({
      callId: 'drift-abort' as never,
      name: TAOLU_LIT_EXECUTE_TOOL_NAME,
      arguments: EXECUTE_ARGS,
      signal: controller.signal,
    })
    controller.abort()
    const result = await pending
    expect(result.isError).toBe(true)
    expect(result.error?.info?.code).toBe('ABORTED_BEFORE_DISPATCH')
    await ctx.fiber.dispose()
  })
})
