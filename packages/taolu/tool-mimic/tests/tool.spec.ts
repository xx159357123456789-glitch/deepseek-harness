/**
 * Tool orchestration behavior: the run order (knowledge base, availability
 * gate, funnel statement), the degraded and failed outcomes, and the
 * distinction between a failure and an observed count of zero.
 */

import { describe, expect, it } from 'vitest'
import { runFeasibility, type RunFeasibilityDeps } from '../src/tool.ts'
import { renderFeasibilityResult } from '../src/result.ts'
import { TaoluMimicError } from '../src/errors.ts'
import { cohortDefinitionHash } from '../src/contracts.ts'
import type { KnowledgeBaseSnapshot } from '../src/knowledge-base.ts'
import { buildDefinition, DEFAULT_COUNT_ROWS, DEFAULT_IDENTITIES } from './helpers.ts'
import type { TaoluMimicConfig } from '../src/types.ts'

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

const SNAPSHOT: KnowledgeBaseSnapshot = {
  entries: [
    { kind: 'icd_codes', name: 'icd_codes.json', sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', bytes: 155_460 },
    { kind: 'sql_template', name: 'first_icu.sql', sha256: 'a'.repeat(64), bytes: 1_024 },
  ],
  icdDiseaseNames: ['肺癌 (Lung Cancer)'],
  icdDiseaseNamesTruncated: false,
  icdCodeEntryCount: 12,
}

/**
 * Builds deps whose source answers probes and the count statement from
 * `handler`, recording every executed statement in `statements`.
 */
function mockDeps(options?: {
  availability?: (values: readonly unknown[]) => string | boolean
  countRows?: () => readonly Record<string, unknown>[]
  env?: Record<string, string | undefined>
}): { deps: RunFeasibilityDeps; statements: Array<{ text: string; values: readonly unknown[] }> } {
  const statements: Array<{ text: string; values: readonly unknown[] }> = []
  const deps: RunFeasibilityDeps = {
    config: CONFIG,
    env: options?.env ?? ENV,
    readKnowledgeBase: async () => SNAPSHOT,
    withSource: async (_connection, signal, body) => await body({
      async query(text, values) {
        if (signal.aborted) throw new DOMException('aborted', 'AbortError')
        statements.push({ text, values })
        if (text.includes('information_schema') || text.includes('to_regclass')) {
          const present = options?.availability?.(values) ?? '1'
          return [{ present }]
        }
        if (text.startsWith('WITH')) return [...(options?.countRows?.() ?? DEFAULT_COUNT_ROWS)]
        if (text.includes('set_config')) return []
        if (text.startsWith('BEGIN')) return []
        throw new TaoluMimicError('SOURCE_UNAVAILABLE', `unexpected statement: ${text.slice(0, 40)}`)
      },
      async close(): Promise<void> {},
    }),
    now: () => new Date('2026-02-11T08:00:00.000Z'),
  }
  return { deps, statements }
}

describe('runFeasibility', () => {
  it('reports an observed monotonic funnel with the verdict and provenance', async () => {
    const { deps, statements } = mockDeps()
    const result = await runFeasibility({
      cohortId: 'cohort-001',
      basePopulation: 'hospital',
      criteria: buildDefinition().criteria,
    }, deps, new AbortController().signal)
    expect(result.status).toBe('observed')
    expect(result.funnel.map(step => step.executed)).toEqual([true, true, true, true])
    expect(result.funnel.map(step => 'count' in step ? step.count : undefined)).toEqual([2_400_000, 180_000, 150_000, 120_000])
    expect(result.finalCount).toBe(120_000)
    expect(result.verdict).toBe('met')
    expect(result.definitionHash).toBe(cohortDefinitionHash(buildDefinition()))
    expect(result.source).toMatchObject({ id: 'mimic-local', version: 'MIMIC-IV 3.0' })
    expect(result.knowledgeBase.entries[0]).toMatchObject({ name: 'icd_codes.json' })
    expect(result.fieldAvailability.every(field => field.available)).toBe(true)
    expect(result.limitations[0]).toContain('合格样本量')
    // The count statement ran once, after the availability probes.
    expect(statements.filter(statement => statement.text.startsWith('WITH'))).toHaveLength(1)
    expect(statements.filter(statement => statement.text.includes('information_schema')).length).toBeGreaterThan(0)
    expect(statements.at(-1)?.text.startsWith('WITH')).toBe(true)
  })

  it('degrades explicitly, without any count, when a required field is missing', async () => {
    const { deps, statements } = mockDeps({
      availability: values => (values as string[]).includes('anchor_age') ? '0' : '1',
    })
    const result = await runFeasibility({
      cohortId: 'cohort-001',
      basePopulation: 'hospital',
      criteria: buildDefinition().criteria,
    }, deps, new AbortController().signal)
    expect(result.status).toBe('incomplete_source')
    expect(result.verdict).toBe('unable_to_determine')
    expect('finalCount' in result).toBe(false)
    expect(result.funnel.every(step => !step.executed)).toBe(true)
    expect(result.funnel.map(step => step.criterionId)).toEqual(DEFAULT_IDENTITIES.map(identity => identity.criterionId))
    expect(result.fieldAvailability.find(field => field.column === 'anchor_age')).toMatchObject({ available: false })
    expect(result.conclusion).toContain('anchor_age')
    expect(result.conclusion).toContain('未执行漏斗计数')
    // The funnel statement never ran: the degradation happened before it.
    expect(statements.some(statement => statement.text.startsWith('WITH'))).toBe(false)
  })

  it('reports an observed zero as not_met — distinct from a failure', async () => {
    const { deps } = mockDeps({ countRows: () => DEFAULT_IDENTITIES.map((_, index) => ({
      step_index: index,
      cohort_count: '0',
    })) })
    const result = await runFeasibility({
      cohortId: 'cohort-001',
      basePopulation: 'hospital',
      criteria: buildDefinition().criteria,
    }, deps, new AbortController().signal)
    expect(result.status).toBe('observed')
    expect(result.finalCount).toBe(0)
    expect(result.verdict).toBe('not_met')
  })

  it('throws the stable source error when the funnel statement fails', async () => {
    const { deps } = mockDeps({
      countRows: () => {
        throw new TaoluMimicError('TIMEOUT', 'the MIMIC statement timed out before completion')
      },
    })
    try {
      await runFeasibility({
        cohortId: 'cohort-001',
        basePopulation: 'hospital',
        criteria: buildDefinition().criteria,
      }, deps, new AbortController().signal)
      expect.unreachable('a failed count statement is a failure, not a funnel')
    } catch (error) {
      expect(error).toBeInstanceOf(TaoluMimicError)
      expect((error as TaoluMimicError).code).toBe('TIMEOUT')
    }
  })

  it('rejects a malformed definition and a missing connection variable', async () => {
    const { deps } = mockDeps()
    try {
      await runFeasibility({
        cohortId: 'cohort-001',
        basePopulation: 'ward' as 'icu',
        criteria: [],
      }, deps, new AbortController().signal)
      expect.unreachable('an unknown base population must fail parsing')
    } catch (error) {
      expect((error as TaoluMimicError).code).toBe('INVALID_INPUT')
    }
    await expect(runFeasibility({
      cohortId: 'cohort-001',
      basePopulation: 'hospital',
      criteria: [],
    }, { ...deps, env: { MIMIC_PG_HOST: 'db' } }, new AbortController().signal)).rejects.toMatchObject({ code: 'CONFIGURATION' })
  })

  it('fails through the knowledge base error and honors cancellation', async () => {
    const { deps } = mockDeps()
    await expect(runFeasibility({
      cohortId: 'cohort-001',
      basePopulation: 'hospital',
      criteria: [],
    }, { ...deps, readKnowledgeBase: async () => { throw new TaoluMimicError('KNOWLEDGE_BASE_UNAVAILABLE', 'missing') } }, new AbortController().signal))
      .rejects.toMatchObject({ code: 'KNOWLEDGE_BASE_UNAVAILABLE' })

    const controller = new AbortController()
    controller.abort()
    await expect(runFeasibility({
      cohortId: 'cohort-001',
      basePopulation: 'hospital',
      criteria: [],
    }, deps, controller.signal)).rejects.toBeInstanceOf(DOMException)
  })
})

describe('renderFeasibilityResult', () => {
  it('renders executed counts for an observed run', async () => {
    const { deps } = mockDeps()
    const result = await runFeasibility({
      cohortId: 'cohort-001',
      basePopulation: 'hospital',
      criteria: buildDefinition().criteria,
    }, deps, new AbortController().signal)
    const text = renderFeasibilityResult(result)
    expect(text).toContain('漏斗步骤')
    expect(text).toContain('2400000 例')
    expect(text).toContain('字段可用性')
    expect(text).toContain('sha256')
    expect(text).toContain('限制与边界')
    expect(text).toContain('不等于合格样本量')
  })

  it('renders unexecuted steps without counts for a degraded run', async () => {
    const { deps } = mockDeps({
      availability: values => (values as string[]).includes('anchor_age') ? '0' : '1',
    })
    const result = await runFeasibility({
      cohortId: 'cohort-001',
      basePopulation: 'hospital',
      criteria: buildDefinition().criteria,
    }, deps, new AbortController().signal)
    const text = renderFeasibilityResult(result)
    expect(text).toContain('未执行（无计数）')
    expect(text).toContain('缺失')
  })
})
