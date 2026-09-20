/**
 * Funnel behavior: aggregation, the executed-step semantics, and the observed
 * result narrowing.
 *
 * The centerpiece is the regression for the upstream incident: a step whose
 * filter fails must leave the run explicitly failed or explicitly degraded —
 * never a funnel that reports the step as "excluded 0, success". These specs
 * pin that the aggregation throws on any per-step violation instead of
 * clamping, and that a claimed-observed result cannot carry an unexecuted
 * step at all.
 */

import { describe, expect, it } from 'vitest'
import {
  aggregateFunnelRows,
  parseMimicCohortCountResult,
  unexecutedFunnelSteps,
  type MimicCohortSourceSnapshot,
} from '../src/funnel.ts'
import { TaoluMimicError } from '../src/errors.ts'
import { MIMIC_COHORT_COUNT_THRESHOLD } from '../src/constants.ts'
import { deriveCohortCountVerdict } from '../src/contracts.ts'
import { buildDefinition, DEFAULT_IDENTITIES } from './helpers.ts'

describe('aggregateFunnelRows', () => {
  it('builds executed steps with exact prior-difference exclusions', () => {
    const steps = aggregateFunnelRows(DEFAULT_IDENTITIES, [
      { step_index: 0, cohort_count: '2400000' },
      { step_index: 1, cohort_count: '180000' },
      { step_index: 2, cohort_count: '150000' },
      { step_index: 3, cohort_count: '120000' },
    ])
    expect(steps.map(step => step.count)).toEqual([2_400_000, 180_000, 150_000, 120_000])
    expect(steps.map(step => step.excluded)).toEqual([0, 2_220_000, 30_000, 30_000])
    for (const step of steps) expect(step.executed).toBe(true)
  })

  it('reports a flat funnel when a filter removes nobody', () => {
    const steps = aggregateFunnelRows(DEFAULT_IDENTITIES.slice(0, 2), [
      { step_index: 0, cohort_count: 100 },
      { step_index: 1, cohort_count: 100 },
    ])
    expect(steps[1]).toMatchObject({ count: 100, excluded: 0, executed: true })
  })

  it('throws instead of clamping when a step count rises above the prior step', () => {
    expect(() => aggregateFunnelRows(DEFAULT_IDENTITIES, [
      { step_index: 0, cohort_count: '100' },
      { step_index: 1, cohort_count: '120' },
    ])).toThrow(TaoluMimicError)
    try {
      aggregateFunnelRows(DEFAULT_IDENTITIES, [
        { step_index: 0, cohort_count: '100' },
        { step_index: 1, cohort_count: '120' },
      ])
      expect.unreachable('an increasing funnel must be a thrown INVALID_RESULT, never Math.max(0, ...)')
    } catch (error) {
      expect((error as TaoluMimicError).code).toBe('INVALID_RESULT')
    }
  })

  it('throws when the row count does not match the step count', () => {
    expect(() => aggregateFunnelRows(DEFAULT_IDENTITIES, DEFAULT_IDENTITIES.slice(0, 2).map((_, index) => ({
      step_index: index,
      cohort_count: '1',
    })))).toThrow(TaoluMimicError)
  })

  it('throws on a duplicate or out-of-range step index', () => {
    expect(() => aggregateFunnelRows(DEFAULT_IDENTITIES.slice(0, 2), [
      { step_index: 0, cohort_count: '10' },
      { step_index: 0, cohort_count: '5' },
    ])).toThrow(TaoluMimicError)
    expect(() => aggregateFunnelRows(DEFAULT_IDENTITIES.slice(0, 2), [
      { step_index: 7, cohort_count: '10' },
    ])).toThrow(TaoluMimicError)
  })

  it('throws on unreadable counts and unknown row fields', () => {
    expect(() => aggregateFunnelRows(DEFAULT_IDENTITIES.slice(0, 1), [
      { step_index: 0, cohort_count: 'many' },
    ])).toThrow(TaoluMimicError)
    expect(() => aggregateFunnelRows(DEFAULT_IDENTITIES.slice(0, 1), [
      { step_index: 0, cohort_count: -1 },
    ])).toThrow(TaoluMimicError)
    expect(() => aggregateFunnelRows(DEFAULT_IDENTITIES.slice(0, 1), [
      { step_index: 0, cohort_count: '10', subject_ids: [1, 2, 3] },
    ])).toThrow(TaoluMimicError)
  })
})

describe('unexecutedFunnelSteps', () => {
  it('keeps the step identity and carries no count fields at all', () => {
    const [step] = unexecutedFunnelSteps([{ criterionId: 'sepsis', label: 'Sepsis' }])
    if (step === undefined) throw new Error('expected the unexecuted step to be listed')
    expect(step).toMatchObject({ criterionId: 'sepsis', label: 'Sepsis', executed: false })
    expect('count' in step).toBe(false)
    expect('excluded' in step).toBe(false)
  })
})

describe('parseMimicCohortCountResult', () => {
  const source: MimicCohortSourceSnapshot = { id: 'mimic-local', locator: 'mimic://configured', version: 'MIMIC-IV 3.0' }

  /** @returns a valid observed result for the default definition. */
  function observedResult(): Record<string, unknown> {
    return {
      source,
      observedAt: '2026-02-11T08:00:00.000Z',
      funnel: [
        { criterionId: 'base_population', label: 'Hospital population', executed: true, count: 100_000, excluded: 0 },
        { criterionId: 'sepsis', label: 'Sepsis', executed: true, count: 9_000, excluded: 91_000 },
        { criterionId: 'adult', label: 'age', executed: true, count: 8_000, excluded: 1_000 },
        { criterionId: 'stay-24h', label: 'min_admission_hours', executed: true, count: 6_000, excluded: 2_000 },
      ],
      finalCount: 6_000,
      definitionHash: 'a'.repeat(64),
    }
  }

  it('accepts a complete executed funnel', () => {
    const result = parseMimicCohortCountResult(buildDefinition(), observedResult())
    expect(result.finalCount).toBe(6_000)
    expect(result.funnel).toHaveLength(4)
  })

  it('rejects a claimed-observed result whose funnel holds an unexecuted step', () => {
    const value = observedResult()
    ;(value.funnel as Record<string, unknown>[])[2] = {
      criterionId: 'adult',
      label: 'age',
      executed: false,
    }
    try {
      parseMimicCohortCountResult(buildDefinition(), value)
      expect.unreachable('a skipped step can never sit inside an observed funnel')
    } catch (error) {
      expect((error as TaoluMimicError).code).toBe('INVALID_RESULT')
    }
  })

  it('rejects a result whose finalCount differs from the last funnel count', () => {
    const value = { ...observedResult(), finalCount: 5_999 }
    expect(() => parseMimicCohortCountResult(buildDefinition(), value)).toThrow(TaoluMimicError)
  })

  it('rejects a funnel that carries a patient-level payload', () => {
    const value = observedResult()
    ;(value.funnel as Record<string, unknown>[])[1]!.subject_ids = [10_001, 10_002]
    expect(() => parseMimicCohortCountResult(buildDefinition(), value)).toThrow(TaoluMimicError)
  })

  it('rejects a step identity the definition does not declare', () => {
    const value = observedResult()
    ;(value.funnel as Record<string, unknown>[])[1]!.criterionId = 'unrelated'
    expect(() => parseMimicCohortCountResult(buildDefinition(), value)).toThrow(TaoluMimicError)
  })

  it('rejects a funnel whose length differs from the definition', () => {
    const value = observedResult()
    const shortened = (value.funnel as unknown[]).slice(0, 2)
    ;(value as { funnel: unknown[] }).funnel = shortened
    expect(() => parseMimicCohortCountResult(buildDefinition(), value)).toThrow(TaoluMimicError)
  })
})

describe('deriveCohortCountVerdict', () => {
  it('meets the threshold only strictly above 1,000', () => {
    expect(deriveCohortCountVerdict(MIMIC_COHORT_COUNT_THRESHOLD + 1).verdict).toBe('met')
    expect(deriveCohortCountVerdict(MIMIC_COHORT_COUNT_THRESHOLD).verdict).toBe('not_met')
    expect(deriveCohortCountVerdict(0).verdict).toBe('not_met')
  })

  it('never turns an unavailable count into a negative verdict', () => {
    for (const absent of [null, undefined, Number.NaN, 1.5, -1]) {
      const result = deriveCohortCountVerdict(absent)
      expect(result.verdict).toBe('unable_to_determine')
      expect('finalCount' in result).toBe(false)
    }
  })

  it('carries the threshold exactly as users see it', () => {
    expect(deriveCohortCountVerdict(2_000).threshold).toEqual({ operator: 'gt', value: 1_000 })
  })
})
