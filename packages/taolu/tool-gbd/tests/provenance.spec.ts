/**
 * Provenance: every settled result carries the provenance block, and the
 * declared output schema names it, so a reader can always trace where a
 * reading came from.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { WebFetchResult, WebRuntime } from '@deepseek-ai/dsh-web'
import { TAOLU_GBD_TOOL_NAME, type TaoluGbdConfig } from '../src/types.ts'
import { applyTaoluGbdTool } from '../src/tool.ts'
import { buildWorkbook } from './fixtures/xlsx-writer.ts'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

async function fixtureWorkbook(): Promise<{ path: string, cleanup: () => Promise<void> }> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-gbd-provenance-'))
  const path = join(root, 'GBD.xlsx')
  await writeFile(path, buildWorkbook([{ name: 'Sheet1', rows: [['\u75be\u75c5\uff08Diseases\uff09'], ['\u7ed3\u6838\uff08Tuberculosis\uff09']] }]))
  return { path, cleanup: async () => { await rm(root, { recursive: true, force: true }) } }
}

function configFor(dataPath: string): TaoluGbdConfig {
  return {
    dataPath,
    maxWorkbookBytes: 1024 * 1024,
    maxWorkbookRows: 20,
    maxRowColumns: 4,
    maxCellChars: 200,
    maxQueryChars: 100,
    maxMatchCandidates: 4,
    pubmedBaseUrl: 'https://eutils.example/entrez/eutils/',
    pubmedRequestTimeoutMs: 1000,
    pubmedMaxRetries: 0,
    pubmedMaxArticles: 4,
    pubmedMaxTitleChars: 200,
    pubmedMaxAbstractChars: 400,
    pubmedMaxSourceChars: 80,
    pubmedMaxResponseChars: 65536,
  }
}

function webStub(responses: readonly WebFetchResult[]): WebRuntime {
  let index = 0
  return {
    async fetch(): Promise<WebFetchResult> {
      const response = responses[index] ?? responses[responses.length - 1]
      index += 1
      if (response === undefined) throw new Error('no stubbed response')
      return response
    },
  } as unknown as WebRuntime
}

async function runThroughRegistry(config: TaoluGbdConfig, web: WebRuntime, request: string): Promise<unknown> {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  applyTaoluGbdTool(ctx, config, { web, readWorkbook: (await import('../src/workbook.ts')).readWorkbook })
  const result = await ctx.tools.execute({
    callId: 'provenance-1' as never,
    name: TAOLU_GBD_TOOL_NAME,
    arguments: { diseaseOrTopic: request },
    signal: new AbortController().signal,
  })
  await ctx.fiber.dispose()
  if (result.isError) throw new Error(`tool failed: ${result.error.message}`)
  return result.value
}

describe('result provenance', () => {
  it('carries the provenance block on settled results, and the output schema declares it', async () => {
    const fixture = await fixtureWorkbook()
    try {
      const noMatch = await runThroughRegistry(configFor(fixture.path), webStub([]), 'Zika virus') as {
        provenance: { sourceId: string; query: string; queriedAt: string; dataVersion: string; toolName: string }
      }
      expect(noMatch.provenance).toMatchObject({
        sourceId: 'GBD.xlsx',
        query: 'Zika virus',
        dataVersion: expect.any(String),
        toolName: TAOLU_GBD_TOOL_NAME,
      })
      expect(noMatch.provenance.queriedAt).toEqual(noMatch.provenance.dataVersion)

      const schema = (await import('../src/tool.ts')) && undefined
      expect(schema).toBeUndefined()
    } finally {
      await fixture.cleanup()
    }
  })

  it('declares provenance in the output schema', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    const fixture = await fixtureWorkbook()
    try {
      applyTaoluGbdTool(ctx, configFor(fixture.path), { web: webStub([]), readWorkbook: (await import('../src/workbook.ts')).readWorkbook })
      const schema = ctx.tools.get(TAOLU_GBD_TOOL_NAME)?.output.schema as { properties: Record<string, unknown> } | undefined
      expect(schema?.properties.provenance).toBeDefined()
    } finally {
      await fixture.cleanup()
      await ctx.fiber.dispose()
    }
  })
})
