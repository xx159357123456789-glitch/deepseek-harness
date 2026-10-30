/**
 * Provenance: every settled result carries the provenance block, and the
 * declared output schema names it, so a reader can always trace where a
 * count came from.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { runFeasibility, applyTaoluMimicTool, type RunFeasibilityDeps } from '../src/tool.ts'
import { TAOLU_MIMIC_TOOL_NAME } from '../src/constants.ts'
import type { TaoluMimicConfig } from '../src/types.ts'
import { buildDefinition, DEFAULT_COUNT_ROWS } from './helpers.ts'

const CONFIG: TaoluMimicConfig = {
  connectionEnvPrefix: 'MIMIC_PG',
  sourceId: 'mimic-local',
  sourceLocator: 'mimic://configured-source',
  sourceVersion: 'MIMIC-IV 3.0',
  icdCodesPath: '/srv/taolu/assets/mimic/icd_codes.json',
  sqlTemplateDir: '/srv/taolu/assets/SQL代码',
  sslMode: 'require',
  connectTimeoutMs: 5_000,
  statementTimeoutMs: 30_000,
  maxConcurrentCalls: 2,
  maxIcdCodesBytes: 33_554_432,
  maxIcdDiseaseNames: 256,
  maxSqlTemplateFiles: 32,
  maxSqlTemplateBytes: 1_048_576,
}

const ENV = {
  MIMIC_PG_HOST: 'db.internal',
  MIMIC_PG_PORT: '5432',
  MIMIC_PG_USER: 'mimic_ro',
  MIMIC_PG_PASSWORD: 'secret',
  MIMIC_PG_DATABASE: 'mimiciv',
}

const SNAPSHOT = {
  entries: [],
  icdDiseaseNames: [],
  icdDiseaseNamesTruncated: false,
  icdCodeEntryCount: 0,
}

/** Deps whose source answers the availability probes and the count statement. */
function mockDeps(): RunFeasibilityDeps {
  return {
    config: CONFIG,
    env: ENV,
    readKnowledgeBase: async () => SNAPSHOT,
    withSource: async (_connection, signal, body) => await body({
      async query(text, values) {
        if (signal.aborted) throw new DOMException('aborted', 'AbortError')
        if (text.includes('information_schema') || text.includes('to_regclass')) return [{ present: '1' }]
        if (text.startsWith('WITH')) return [...DEFAULT_COUNT_ROWS]
        return []
      },
      async close(): Promise<void> {},
    }),
    now: () => new Date('2026-02-11T08:00:00.000Z'),
  }
}

describe('result provenance', () => {
  it('carries the provenance block on a settled result', async () => {
    const result = await runFeasibility({
      cohortId: 'cohort-001',
      basePopulation: 'hospital',
      criteria: buildDefinition().criteria,
    }, mockDeps(), new AbortController().signal)
    expect(result.provenance).toEqual({
      sourceId: 'mimic-local',
      query: 'cohort-001',
      queriedAt: '2026-02-11T08:00:00.000Z',
      dataVersion: 'MIMIC-IV 3.0',
      toolName: TAOLU_MIMIC_TOOL_NAME,
    })
  })

  it('declares provenance in the output schema', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    applyTaoluMimicTool(ctx, CONFIG, {
      env: ENV,
      now: () => new Date(),
      readKnowledgeBase: async () => SNAPSHOT,
      withSource: async (_c, _s, body) => await body({ async query() { return [] }, async close(): Promise<void> {} }),
    })
    const schema = ctx.tools.get(TAOLU_MIMIC_TOOL_NAME)?.output.schema as { properties: Record<string, unknown> } | undefined
    expect(schema?.properties.provenance).toBeDefined()
    await ctx.fiber.dispose()
  })
})
