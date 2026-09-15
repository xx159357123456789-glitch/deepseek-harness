/**
 * Schema drift through the real tool registry: the declared `output.schema`
 * is compiled and enforced by `ToolRuntime` on every successful value, so a
 * body that stops producing a field the schema requires fails here rather
 * than in a consumer. The failure states run through the same pipeline.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME } from '../src/constants.ts'
import { applyNetworkPharmacologyTool } from '../src/tool.ts'
import { FIXTURE_HERB, testConfig, writeDataRoot } from './fixtures/data-root.ts'

const cleanups: Array<() => Promise<void>> = []

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map(cleanup => cleanup()))
})

/**
 * Mount the tool on a real registry over one fixture data root.
 * @param options - the fixture data root options.
 * @param overrides - configuration overrides for this run.
 * @returns the context and the registered schema.
 */
async function mounted(
  options?: Parameters<typeof writeDataRoot>[0],
  overrides?: Parameters<typeof testConfig>[1],
): Promise<{ ctx: Context; schema: unknown }> {
  const fixture = await writeDataRoot(options)
  cleanups.push(fixture.cleanup)
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  applyNetworkPharmacologyTool(ctx, testConfig(fixture.root, overrides))
  return { ctx, schema: ctx.tools.get(TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME)?.output.schema }
}

/** One registry call's raw outcome. */
async function run(ctx: Context, query: unknown): Promise<{ isError: boolean; value?: unknown }> {
  const result = await ctx.tools.execute({
    callId: 'drift-1' as never,
    name: TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME,
    arguments: { query },
    signal: new AbortController().signal,
  })
  if (result.isError) return { isError: true }
  return { isError: false, value: result.value }
}

describe('output schema drift through the tool registry', () => {
  it('accepts a settled value and requires every envelope field', async () => {
    const { ctx, schema } = await mounted({ batmanTargets: true })
    const outcome = await run(ctx, FIXTURE_HERB)
    expect(outcome.isError).toBe(false)
    const value = outcome.value as Record<string, unknown>
    expect(value['tool']).toBe(TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME)
    expect(value['metaVersion']).toBe(1)
    expect(value['nameLevel']).toBeDefined()
    expect(value['targetLevel']).toBeDefined()
    expect((value['limitations'] as string[]).length).toBeGreaterThan(0)
    expect((value['sourceFiles'] as unknown[]).length).toBe(5)
    expect(typeof value['retrievedAt']).toBe('string')
    expect(schema).toMatchObject({ type: 'object', additionalProperties: false })
  })

  it('requires every envelope field of the compiled output schema', async () => {
    const { schema } = await mounted()
    const required = (schema as { required?: string[] }).required
    expect(required).toEqual(expect.arrayContaining([
      'query',
      'metaVersion',
      'tool',
      'nameLevel',
      'targetLevel',
      'limitations',
      'sourceFiles',
      'retrievedAt',
    ]))
    const properties = (schema as { properties?: Record<string, { required?: string[] }> }).properties ?? {}
    // The two evidence levels are closed objects: a body that adds a field
    // the envelope does not declare fails at the registry.
    expect((schema as { additionalProperties?: boolean }).additionalProperties).toBe(false)
    expect(properties['nameLevel']?.required).toEqual(expect.arrayContaining(['sources']))
    expect(properties['targetLevel']?.required).toEqual(expect.arrayContaining(['sources', 'ctd']))
  })

  it('carries a request failure out as the registry error identity', async () => {
    const { ctx } = await mounted()
    const outcome = await run(ctx, '白'.repeat(201))
    expect(outcome.isError).toBe(true)
  })

  it('carries a source failure out as the registry error identity', async () => {
    // The cache is absent; the activation check is apply()'s, so this
    // composition mounts the tool directly and lets the call hit the missing
    // file after the four workbooks scanned clean.
    const { ctx } = await mounted({ omit: ['cache'] })
    const outcome = await run(ctx, FIXTURE_HERB)
    expect(outcome.isError).toBe(true)
  })
})
