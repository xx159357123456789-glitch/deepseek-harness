/**
 * Schema drift through the real tool registry: the declared `output.schema` is
 * compiled and enforced by `ToolRuntime` on every successful value, so a body
 * that stops producing a field the schema requires fails here rather than in a
 * consumer. One case per outcome runs through that pipeline, together with the
 * persisted envelope and the presentation the registry produces from it.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import type { WebRuntime } from '@deepseek-ai/dsh-web'
import { NOT_PERFORMED_LIMITATION, TAOLU_LIT_META_VERSION, TAOLU_LIT_TOOL_NAME } from '../src/constants.ts'
import type { TaoluLitConfig, TaoluLitResult } from '../src/types.ts'
import { applyTaoluLitTool } from '../src/tool.ts'
import { litMetaFromValue, litResultMeta } from '../src/result.ts'
import { resultMetaSchema } from '../src/wire.ts'
import { esearchResponse, esummaryResponse, litConfig, stubWeb, textResponse } from './fixtures/stub.ts'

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
 * Mount the tool on a real registry and run one call.
 * @param web - the fetch runtime the run reaches PubMed through.
 * @param request - the request string the model supplies.
 * @param config - the deployment configuration for this run.
 * @returns the settled tool result the registry produced.
 */
async function runThroughRegistry(web: WebRuntime, request: string, config: TaoluLitConfig = litConfig()): Promise<ToolExecutionResult> {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  applyTaoluLitTool(ctx, config, { web })
  const result = await ctx.tools.execute({
    callId: 'drift-1' as never,
    name: TAOLU_LIT_TOOL_NAME,
    arguments: { diseaseOrTopic: request },
    signal: new AbortController().signal,
  })
  await ctx.fiber.dispose()
  return result
}

describe('output schema drift through the tool registry', () => {
  it('accepts the completed, no_results, and conditional values the body produces', async () => {
    const completed = await runThroughRegistry(fixtureWeb(), 'breast cancer')
    expect(completed.isError).toBe(false)
    expect(completed.value).toMatchObject({ outcome: 'completed', metaVersion: TAOLU_LIT_META_VERSION, tool: TAOLU_LIT_TOOL_NAME })

    const noResults = await runThroughRegistry(stubWeb(request => esearchResponse(request.url, 0)).web, 'zika virus')
    expect(noResults.value).toMatchObject({ outcome: 'no_results', volume: { totalResults: 0 } })

    const untranslated = await runThroughRegistry(stubWeb(request => esearchResponse(request.url, 1)).web, '医用大麻')
    expect(untranslated.value).toMatchObject({ outcome: 'conditional', query: '' })
  })

  it('persists a metadata envelope the reader validates and presents a card from it', async () => {
    const result = await runThroughRegistry(fixtureWeb(), 'breast cancer')
    const meta = litResultMeta(result.meta)
    expect(meta).toBeDefined()
    expect(meta).toMatchObject({ tool: TAOLU_LIT_TOOL_NAME, metaVersion: TAOLU_LIT_META_VERSION, status: 'completed', topic: 'breast cancer' })

    const value = result.value as unknown as TaoluLitResult
    expect(resultMetaSchema.safeParse(litMetaFromValue(value)).success).toBe(true)
    // Every optional field is either present or omitted; the durable payload is
    // lossless JSON with no `undefined` member.
    expect(JSON.stringify(result.meta)).not.toContain('undefined')
  })

  it('renders the model-facing text from the settled value', async () => {
    const result = await runThroughRegistry(fixtureWeb(), 'breast cancer')
    const text = result.content.map(block => block.type === 'text' ? block.text : '').join('')
    expect(text).toContain('检索式：(breast cancer)')
    expect(text).toContain('PubMed 速率模式：未认证')
    expect(text).toContain('限制：')
  })

  it('carries the pre-check wording the run actually reached', async () => {
    const untranslated = await runThroughRegistry(stubWeb(request => esearchResponse(request.url, 1)).web, '医用大麻')
    const value = untranslated.value as unknown as TaoluLitResult
    expect(value.outcome).toBe('conditional')
    expect(value.limitations).toContain(NOT_PERFORMED_LIMITATION)
  })

  it('keeps a configured API key out of every registry-produced value', async () => {
    const result = await runThroughRegistry(fixtureWeb(), 'breast cancer', litConfig({ pubmedApiKey: 'secret-key' }))
    expect(result.isError).toBe(false)
    // The run reached the source authenticated; nothing it returns or persists
    // carries the key, and nothing at this level had to redact it.
    expect(JSON.stringify(result.value)).not.toContain('secret-key')
    expect(JSON.stringify(result.meta)).not.toContain('secret-key')
    expect(result.content.map(block => block.type === 'text' ? block.text : '').join('')).not.toContain('secret-key')
    expect(litResultMeta(result.meta)?.source.locator).not.toContain('secret-key')
  })

  it('declares a closed schema carrying every frozen field', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    applyTaoluLitTool(ctx, litConfig(), { web: fixtureWeb() })
    const tool = ctx.tools.get(TAOLU_LIT_TOOL_NAME)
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
    const properties = schema?.properties as Record<string, { additionalProperties?: boolean, properties?: Record<string, { enum?: string[] }> }>
    expect(properties.volume?.additionalProperties).toBe(false)
    expect(properties.duplicateCheck?.properties?.evidenceLevel?.enum)
      .toEqual(['no_coverage_found', 'possible_coverage', 'clear_coverage', 'indeterminate'])
    // A read-only tool is concurrency safe, and its completed card comes from
    // the persisted envelope rather than from the prose.
    expect(tool?.isConcurrencySafe?.({ diseaseOrTopic: 'breast cancer' })).toBe(true)
    const executed = await ctx.tools.execute({
      callId: 'drift-card' as never,
      name: TAOLU_LIT_TOOL_NAME,
      arguments: { diseaseOrTopic: 'breast cancer' },
      signal: new AbortController().signal,
    })
    expect(tool?.presentResult?.({ diseaseOrTopic: 'breast cancer' }, executed)).toMatchObject({ card: 'generic' })
    await ctx.fiber.dispose()
  })

  it('reports a failed call as an error result carrying its stable code', async () => {
    const result = await runThroughRegistry(stubWeb(request => textResponse(request.url, 'down', 503)).web, 'breast cancer')
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'TaoluLitError', code: 'PUBMED_SERVER_ERROR' })
    expect(result.meta).toBeUndefined()
  })

  it('reports a cancelled call as an abort, distinct from a failure', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    const stub = stubWeb(() => new Promise(() => {}))
    applyTaoluLitTool(ctx, litConfig(), { web: stub.web })
    const controller = new AbortController()
    const pending = ctx.tools.execute({
      callId: 'drift-abort' as never,
      name: TAOLU_LIT_TOOL_NAME,
      arguments: { diseaseOrTopic: 'breast cancer' },
      signal: controller.signal,
    })
    controller.abort()
    const result = await pending
    expect(result.isError).toBe(true)
    expect(result.error?.info?.code).toBe('ABORTED_BEFORE_DISPATCH')
    await ctx.fiber.dispose()
  })
})
