/**
 * Schema drift through the real tool registry: the declared `output.schema`
 * is compiled and enforced by `ToolRuntime` on every successful value, so the
 * two closed arms of the union reject a drifted body here rather than in a
 * consumer. One value per outcome runs through that pipeline, together with
 * the persisted envelope, the presentation, and the privacy property (V5).
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import { TAOLU_GEO_META_VERSION, TAOLU_GEO_TOOL_NAME } from '../src/constants.ts'
import { MappingCache } from '../src/cache.ts'
import { buildMatrixUrl } from '../src/matrix.ts'
import type { TaoluGeoConfig, TaoluGeoResult } from '../src/types.ts'
import { applyTaoluGeoTool } from '../src/tool.ts'
import { geoMetaFromValue, geoResultMeta } from '../src/result.ts'
import { resultSchema } from '../src/wire.ts'
import { goldenMatrixLines } from './fixtures/golden.ts'
import { geoConfig, gzipResponse, smallMatrixText, stubFetch, textResponse } from './fixtures/stub.ts'

/**
 * Mount the tool on a real registry and run one call.
 * @param handler - the transport answers this spec's requests.
 * @param config - the deployment configuration for this run.
 * @returns the settled tool result the registry produced.
 */
async function runThroughRegistry(
  handler: Parameters<typeof stubFetch>[0],
  config: TaoluGeoConfig = geoConfig(),
): Promise<ToolExecutionResult> {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  applyTaoluGeoTool(ctx, config, { fetch: stubFetch(handler).fetch, cache: new MappingCache(60_000) })
  const result = await ctx.tools.execute({
    callId: 'drift-1' as never,
    name: TAOLU_GEO_TOOL_NAME,
    arguments: { gseId: 'GSE31210' },
    signal: new AbortController().signal,
  })
  await ctx.fiber.dispose()
  return result
}

describe('output schema drift through the tool registry', () => {
  it('accepts the mapped and all three source-failure values the body produces', async () => {
    const mapped = await runThroughRegistry(() => gzipResponse(goldenMatrixLines().join('\n')))
    expect(mapped.isError).toBe(false)
    expect(mapped.value).toMatchObject({ outcome: 'mapped', metaVersion: TAOLU_GEO_META_VERSION, tool: TAOLU_GEO_TOOL_NAME, totalSamples: 246 })

    const notFound = await runThroughRegistry(() => textResponse('x', 404))
    expect(notFound.value).toMatchObject({ outcome: 'notFound', sourceUrl: buildMatrixUrl('GSE31210', '') })

    const networkError = await runThroughRegistry(() => { throw new Error('down') })
    expect(networkError.value).toMatchObject({ outcome: 'networkError' })

    const parseError = await runThroughRegistry(() => textResponse('<html>junk</html>'))
    expect(parseError.value).toMatchObject({ outcome: 'parseError' })
  })

  it('persists an envelope the reader validates, with no undefined member', async () => {
    const result = await runThroughRegistry(() => gzipResponse(goldenMatrixLines().join('\n')))
    const value = result.value as unknown as TaoluGeoResult
    expect(resultMetaSchemaParse(value)).toBe(true)
    // Every optional field is either present or omitted; the durable payload
    // is lossless JSON with no `undefined` member.
    expect(JSON.stringify(result.meta)).not.toContain('undefined')
  })

  it('keeps raw characteristics out of every registry-produced value (V5)', async () => {
    const result = await runThroughRegistry(() => gzipResponse(goldenMatrixLines().join('\n')))
    expect(result.isError).toBe(false)
    const value = result.value as unknown as TaoluGeoResult
    if (value.outcome !== 'mapped') throw new Error('expected a mapped value')
    // A value only the raw per-sample characteristics carry.
    const valueText = JSON.stringify(result.value)
    const metaText = JSON.stringify(result.meta)
    const contentText = result.content.map(block => block.type === 'text' ? block.text : '').join('')
    expect(valueText).not.toContain('Never-smoker')
    expect(metaText).not.toContain('Never-smoker')
    expect(contentText).not.toContain('Never-smoker')
    // Every sample record carries exactly the four derived fields: no
    // characteristics map survives anywhere in the envelope.
    for (const record of Object.values(value.samples)) {
      expect(Object.keys(record).sort()).toEqual(['group', 'role', 'sourceName', 'title'])
    }
    expect(Object.keys(value)).not.toContain('characteristics')
  })

  it('renders the model-facing text from the settled value', async () => {
    const result = await runThroughRegistry(() => gzipResponse(goldenMatrixLines().join('\n')))
    const text = result.content.map(block => block.type === 'text' ? block.text : '').join('')
    expect(text).toContain('总样本数：246')
    expect(text).toContain('来源：https://ftp.ncbi.nlm.nih.gov/')
    expect(text).toContain('限制：')
  })

  it('declares a closed one-of schema whose arms reject each other', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    applyTaoluGeoTool(ctx, geoConfig(), { fetch: stubFetch(() => gzipResponse(smallMatrixText())).fetch })
    const tool = ctx.tools.get(TAOLU_GEO_TOOL_NAME)
    const schema = tool?.output.schema as {
      oneOf?: {
        required?: string[]
        additionalProperties?: boolean
        properties?: Record<string, { enum?: string[] }>
      }[]
    }
    expect(schema).toBeDefined()
    expect(schema.oneOf).toHaveLength(2)

    const mappedArm = schema.oneOf?.[0]
    const unavailableArm = schema.oneOf?.[1]
    expect(mappedArm?.additionalProperties).toBe(false)
    expect(unavailableArm?.additionalProperties).toBe(false)
    // The mapped arm requires the samples; the unavailable arm requires the
    // detail and can never require a sample field.
    expect(mappedArm?.required).toContain('totalSamples')
    expect(mappedArm?.required).toContain('samples')
    expect(mappedArm?.required).toContain('groups')
    expect(unavailableArm?.required).toContain('detail')
    expect(unavailableArm?.required).not.toContain('totalSamples')
    expect(mappedArm?.properties?.outcome?.enum).toEqual(['mapped'])
    expect(unavailableArm?.properties?.outcome?.enum).toEqual(['notFound', 'networkError', 'parseError', 'limitExceeded'])

    // A read-only network GET is concurrency safe.
    expect(tool?.isConcurrencySafe?.({ gseId: 'GSE31210' })).toBe(true)
    const executed = await ctx.tools.execute({
      callId: 'drift-card' as never,
      name: TAOLU_GEO_TOOL_NAME,
      arguments: { gseId: 'GSE31210' },
      signal: new AbortController().signal,
    })
    expect(tool?.presentResult?.({ gseId: 'GSE31210' }, executed)).toMatchObject({ card: 'generic' })
    await ctx.fiber.dispose()
  })

  it('reports a malformed accession as an error result carrying its stable code', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    applyTaoluGeoTool(ctx, geoConfig(), { fetch: stubFetch(() => textResponse('x')).fetch })
    const result = await ctx.tools.execute({
      callId: 'drift-bad-input' as never,
      name: TAOLU_GEO_TOOL_NAME,
      arguments: { gseId: '../etc/passwd' },
      signal: new AbortController().signal,
    })
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'TaoluGeoError', code: 'INVALID_INPUT' })
    expect(result.meta).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('reports a cancelled call as an abort, distinct from a failure', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    const stub = stubFetch(() => new Promise<Response>(() => {}))
    applyTaoluGeoTool(ctx, geoConfig({ requestTimeoutMs: 60_000 }), { fetch: stub.fetch })
    const controller = new AbortController()
    const pending = ctx.tools.execute({
      callId: 'drift-abort' as never,
      name: TAOLU_GEO_TOOL_NAME,
      arguments: { gseId: 'GSE31210' },
      signal: controller.signal,
    })
    controller.abort()
    const result = await pending
    expect(result.isError).toBe(true)
    expect(result.error?.info?.code).toBe('ABORTED_BEFORE_DISPATCH')
    await ctx.fiber.dispose()
  })
})

/**
 * Parse one canonical value through the persisted-envelope schema.
 * @param value - the canonical result value.
 * @returns whether the envelope schema accepts it.
 */
function resultMetaSchemaParse(value: TaoluGeoResult): boolean {
  return resultSchema.safeParse(geoMetaFromValue(value)).success
}
