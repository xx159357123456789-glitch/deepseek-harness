/**
 * Cohort-definition contract behavior: strict parsing, the stable definition
 * hash, and the bounds the query builder relies on.
 */

import { describe, expect, it } from 'vitest'
import {
  cohortDefinitionHash,
  parseCohortDefinitionInput,
  type CohortDefinitionInput,
} from '../src/contracts.ts'
import { TaoluMimicError } from '../src/errors.ts'
import { buildDefinition, codedCriterion } from './helpers.ts'

describe('parseCohortDefinitionInput', () => {
  it('round-trips a definition and trims its identifiers', () => {
    const parsed = parseCohortDefinitionInput({ ...buildDefinition(), id: '  cohort-001  ' })
    expect(parsed.id).toBe('cohort-001')
    expect(parsed.basePopulation).toBe('hospital')
    expect(parsed.criteria).toHaveLength(3)
  })

  it('rejects unknown and missing fields', () => {
    expect(() => parseCohortDefinitionInput({ ...buildDefinition(), sourceText: 'unexpected' })).toThrow(TaoluMimicError)
    const { basePopulation: _basePopulation, ...incomplete } = buildDefinition()
    expect(() => parseCohortDefinitionInput(incomplete)).toThrow(TaoluMimicError)
  })

  it('rejects an unknown criterion kind and a kind-inconsistent key set', () => {
    expect(() => parseCohortDefinitionInput(buildDefinition({
      criteria: [{ kind: 'triage', id: 'x' } as unknown as CohortDefinitionInput['criteria'][number]],
    }))).toThrow(TaoluMimicError)
    expect(() => parseCohortDefinitionInput(buildDefinition({
      criteria: [{ ...codedCriterion(), min: 3 } as unknown as CohortDefinitionInput['criteria'][number]],
    }))).toThrow(TaoluMimicError)
  })

  it('rejects an inverted age band and out-of-range criteria counts', () => {
    expect(() => parseCohortDefinitionInput(buildDefinition({
      criteria: [{ kind: 'age', id: 'a', min: 80, max: 18 }],
    }))).toThrow(TaoluMimicError)
    expect(() => parseCohortDefinitionInput(buildDefinition({
      criteria: Array.from({ length: 33 }, (_, index) => ({
        kind: 'first_admission' as const,
        id: `c${String(index)}`,
        value: true,
      })),
    }))).toThrow(TaoluMimicError)
  })

  it('rejects codes without a system, label, or version', () => {
    // The incomplete code crosses as the raw input the parser must reject.
    expect(() => parseCohortDefinitionInput({
      ...buildDefinition(),
      criteria: [{
        kind: 'diagnosis',
        id: 'd',
        mode: 'include',
        label: 'D',
        codes: [{ system: 'icd10', code: 'A41', label: 'Sepsis' }],
      }],
    })).toThrow(TaoluMimicError)
  })
})

describe('cohortDefinitionHash', () => {
  it('is stable under code reordering inside one criterion', () => {
    const reordered = buildDefinition({
      criteria: [{
        kind: 'diagnosis',
        id: 'sepsis',
        mode: 'include',
        label: 'Sepsis',
        codes: [...codedCriterion().codes].reverse(),
      }],
    })
    expect(cohortDefinitionHash(reordered)).toBe(cohortDefinitionHash(buildDefinition({
      criteria: [codedCriterion()],
    })))
  })

  it('changes when criterion order, membership, or base population changes', () => {
    const base = cohortDefinitionHash(buildDefinition())
    const flipped = buildDefinition({ criteria: [...buildDefinition().criteria].reverse() })
    expect(cohortDefinitionHash(flipped)).not.toBe(base)
    const icu = buildDefinition({ basePopulation: 'icu' })
    expect(cohortDefinitionHash(icu)).not.toBe(base)
    const fewer = buildDefinition({ criteria: buildDefinition().criteria.slice(0, 2) })
    expect(cohortDefinitionHash(fewer)).not.toBe(base)
  })

  it('ignores the cohort id, which is traceability rather than membership', () => {
    expect(cohortDefinitionHash(buildDefinition({ id: 'other' }))).toBe(cohortDefinitionHash(buildDefinition()))
  })

  it('is a 64-character hex digest', () => {
    expect(cohortDefinitionHash(buildDefinition())).toMatch(/^[0-9a-f]{64}$/u)
  })
})
