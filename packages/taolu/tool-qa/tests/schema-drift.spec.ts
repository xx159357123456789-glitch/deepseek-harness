/**
 * Schema drift through the real tool registry: the declared `output.schema` is
 * compiled and enforced by `ToolRuntime` on every successful value, so a body
 * that stops producing a field the schema requires fails here rather than in a
 * consumer. One case per tool runs through that pipeline.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { applyTaoluQaTools } from '../src/tool.ts'
import { CONFIG_CEILINGS } from '../src/wire.ts'
import {
  QA_ANSWER_TOOL_NAME,
  QA_KNOWLEDGE_TOOL_NAME,
  QA_PHENOTYPE_SOURCE_TOOL_NAME,
  QA_TRIAGE_TOOL_NAME,
} from '../src/constants.ts'
import {
  answerItem,
  answerPackage,
  knowledgeEntry,
  loadScript,
  phenotypeResult,
  SERVICE_ROOT,
  triageResult,
  type FixtureScript,
} from './fixtures/service.ts'
import type { TaoluQaConfig } from '../src/types.ts'

let fixture: FixtureScript

beforeEach(async () => {
  fixture = await loadScript()
  fixture.reset()
  vi.stubEnv('FEISHU_APP_ID', 'app-id')
  vi.stubEnv('FEISHU_APP_SECRET', 'app-secret')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

/** A validated configuration at the shipped bounds. */
function configFor(): TaoluQaConfig {
  return {
    qaServiceRoot: SERVICE_ROOT,
    maxTextChars: CONFIG_CEILINGS.maxTextChars,
    maxAnswerItems: CONFIG_CEILINGS.maxAnswerItems,
    maxKnowledgeEntries: CONFIG_CEILINGS.maxKnowledgeEntries,
    maxPmids: CONFIG_CEILINGS.maxPmids,
    maxFieldChars: CONFIG_CEILINGS.maxFieldChars,
    maxAnswerFileBytes: CONFIG_CEILINGS.maxAnswerFileBytes,
  }
}

/**
 * Mount the tools on a real registry and run one call.
 * @param name - the tool to call.
 * @param args - the model arguments for that tool.
 * @returns the validated canonical value the registry accepted.
 */
async function callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  const ctx = new Context()
  try {
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    applyTaoluQaTools(ctx, configFor())
    const result = await ctx.tools.execute({
      callId: 'drift-1' as never,
      name,
      arguments: args,
      signal: new AbortController().signal,
    })
    if (result.isError) throw new Error(`tool failed: ${result.error.message}`)
    return result.value
  } finally {
    await ctx.fiber.dispose()
  }
}

describe('output schema drift through the tool registry', () => {
  it('accepts a value from each of the four tool bodies', async () => {
    fixture.script.answer = answerPackage([answerItem()])
    expect(await callTool(QA_ANSWER_TOOL_NAME, { text: '暴露变量的界定' }))
      .toMatchObject({ tool: QA_ANSWER_TOOL_NAME, engine: 'local', stats: { total: 1 } })

    fixture.script.triage = triageResult()
    expect(await callTool(QA_TRIAGE_TOOL_NAME, { text: '什么是 WGCNA' }))
      .toMatchObject({ tool: QA_TRIAGE_TOOL_NAME, engine: 'local' })

    fixture.script.phenotype = phenotypeResult()
    expect(await callTool(QA_PHENOTYPE_SOURCE_TOOL_NAME, { text: '铁死亡的基因来源有哪些' }))
      .toMatchObject({ tool: QA_PHENOTYPE_SOURCE_TOOL_NAME, pmids: ['12345678'] })

    fixture.script.knowledge = [knowledgeEntry()]
    expect(await callTool(QA_KNOWLEDGE_TOOL_NAME, {}))
      .toMatchObject({ tool: QA_KNOWLEDGE_TOOL_NAME, engine: 'local' })
  })

  it('declares a closed, fully required output envelope for every tool', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SystemPrompt)
      await ctx.plugin(ToolRuntime)
      applyTaoluQaTools(ctx, configFor())
      const common = ['tool', 'metaVersion', 'engine', 'conclusion', 'limitations']
      for (const name of [QA_ANSWER_TOOL_NAME, QA_TRIAGE_TOOL_NAME, QA_PHENOTYPE_SOURCE_TOOL_NAME, QA_KNOWLEDGE_TOOL_NAME]) {
        const schema = ctx.tools.get(name)?.output.schema
        expect(schema).toBeDefined()
        // The declared schema is the registry's contract: a value carrying an
        // undeclared field is rejected before it can reach a reader.
        expect(schema?.additionalProperties).toBe(false)
        expect(schema?.required).toEqual(expect.arrayContaining(common))
      }
      expect(ctx.tools.get(QA_ANSWER_TOOL_NAME)?.output.schema?.required)
        .toEqual(expect.arrayContaining([...common, 'stats', 'items', 'itemsTruncated', 'fieldsTruncated']))
      expect(ctx.tools.get(QA_KNOWLEDGE_TOOL_NAME)?.output.schema?.required)
        .toEqual(expect.arrayContaining([...common, 'revision', 'entries', 'entriesTruncated', 'fieldsTruncated']))
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('publishes each tool under its own name and parameter schema', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SystemPrompt)
      await ctx.plugin(ToolRuntime)
      applyTaoluQaTools(ctx, configFor())
      const names = ctx.tools.schemas().map(schema => schema.name)
      expect(names).toEqual(expect.arrayContaining([
        QA_ANSWER_TOOL_NAME,
        QA_TRIAGE_TOOL_NAME,
        QA_PHENOTYPE_SOURCE_TOOL_NAME,
        QA_KNOWLEDGE_TOOL_NAME,
      ]))
      expect(ctx.tools.get(QA_TRIAGE_TOOL_NAME)?.parameters).toMatchObject({ type: 'object', required: ['text'] })
      expect(ctx.tools.get(QA_KNOWLEDGE_TOOL_NAME)?.parameters).toMatchObject({ type: 'object' })
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('presents every tool and classifies its concurrency safety', async () => {
    fixture.script.answer = answerPackage([answerItem()])
    fixture.script.triage = triageResult()
    fixture.script.phenotype = phenotypeResult()
    fixture.script.knowledge = [knowledgeEntry()]
    const ctx = new Context()
    try {
      await ctx.plugin(SystemPrompt)
      await ctx.plugin(ToolRuntime)
      applyTaoluQaTools(ctx, configFor())
      for (const name of [QA_ANSWER_TOOL_NAME, QA_TRIAGE_TOOL_NAME, QA_PHENOTYPE_SOURCE_TOOL_NAME]) {
        const definition = ctx.tools.get(name)
        expect(definition?.presentCall?.({ text: '暴露变量的界定' }))
          .toMatchObject({ card: 'generic', title: '暴露变量的界定', kind: 'search' })
        // Replay-only presentation validates softly: arguments a schema no
        // longer accepts fall back to the generic card instead of throwing.
        expect(definition?.presentCall?.({ text: 42 })).toBeUndefined()
        // Only the phenotype lookup shares a paced external limit.
        expect(definition?.isConcurrencySafe?.({ text: 'x' })).toBe(name !== QA_PHENOTYPE_SOURCE_TOOL_NAME)
        const result = await ctx.tools.execute({
          callId: `card-${name}` as never,
          name,
          arguments: { text: '铁死亡' },
          signal: new AbortController().signal,
        })
        expect(definition?.presentResult?.({ text: '铁死亡' }, result)).toMatchObject({ card: 'generic' })
      }

      const knowledge = ctx.tools.get(QA_KNOWLEDGE_TOOL_NAME)
      expect(knowledge?.presentCall?.({})).toMatchObject({ card: 'generic', title: QA_KNOWLEDGE_TOOL_NAME })
      expect(knowledge?.isConcurrencySafe?.({})).toBe(true)
      const audit = await ctx.tools.execute({
        callId: 'card-audit' as never,
        name: QA_KNOWLEDGE_TOOL_NAME,
        arguments: {},
        signal: new AbortController().signal,
      })
      expect(knowledge?.presentResult?.({}, audit))
        .toMatchObject({ card: 'generic', title: expect.stringContaining('holds 1 entry') })
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('reports a run the adapter refused as the registry error with its stable code', async () => {
    // A return outside the service contract is the one failure a fixture can
    // produce without network access; the registry must carry its own code.
    fixture.script.answer = { engine: 'local', items: [], stats: { total: 0 } }
    const ctx = new Context()
    try {
      await ctx.plugin(SystemPrompt)
      await ctx.plugin(ToolRuntime)
      applyTaoluQaTools(ctx, configFor())
      const result = await ctx.tools.execute({
        callId: 'failed-1' as never,
        name: QA_ANSWER_TOOL_NAME,
        arguments: { text: '暴露变量的界定' },
        signal: new AbortController().signal,
      })
      if (!result.isError) throw new Error('expected the adapter to refuse this return')
      expect(result.error.info).toMatchObject({ name: 'TaoluQaError', code: 'SERVICE_RESULT_INVALID' })
      expect(result.error.message).toContain('outside its published contract')
    } finally {
      await ctx.fiber.dispose()
    }
  })

  it('removes every registration when its disposer runs', async () => {
    const ctx = new Context()
    try {
      await ctx.plugin(SystemPrompt)
      await ctx.plugin(ToolRuntime)
      const dispose = applyTaoluQaTools(ctx, configFor())
      expect(ctx.tools.get(QA_ANSWER_TOOL_NAME)).toBeDefined()
      dispose()
      for (const name of [QA_ANSWER_TOOL_NAME, QA_TRIAGE_TOOL_NAME, QA_PHENOTYPE_SOURCE_TOOL_NAME, QA_KNOWLEDGE_TOOL_NAME]) {
        expect(ctx.tools.get(name)).toBeUndefined()
      }
    } finally {
      await ctx.fiber.dispose()
    }
  })
})
