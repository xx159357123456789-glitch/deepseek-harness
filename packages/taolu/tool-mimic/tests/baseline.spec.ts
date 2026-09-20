/**
 * Baseline-contract behavior: the aggregate-only variable summary narrowing,
 * its missingness-explicit invariants, and its rejection of patient-shaped or
 * inconsistent payloads.
 */

import { describe, expect, it } from 'vitest'
import { parseMimicBaselineResult } from '../src/baseline.ts'
import { TaoluMimicError } from '../src/errors.ts'

const HASH = 'a'.repeat(64)
const SOURCE = { id: 'mimic-local', locator: 'mimic://configured', version: 'MIMIC-IV 3.0' }
const SETTINGS = { outcome: 'hospital_mortality' as const, covariates: ['age', 'sofa'] }

/** @returns a valid baseline result over exposure + two covariates. */
function baselineValue(): Record<string, unknown> {
  return {
    source: SOURCE,
    observedAt: '2026-02-11T09:00:00.000Z',
    definitionHash: HASH,
    outcome: 'hospital_mortality',
    variables: [
      {
        variableId: 'exposure',
        totalCount: 1_200,
        nonmissingCount: 1_180,
        eventTotalCount: 1_200,
        eventNonmissingCount: 1_180,
        mean: 56.4,
        standardDeviation: 12.1,
        q1: 48.0,
        median: 56.0,
        q3: 65.0,
      },
      {
        variableId: 'age',
        totalCount: 1_200,
        nonmissingCount: 1_200,
        eventTotalCount: 1_200,
        eventNonmissingCount: 1_200,
        mean: 61.2,
      },
      {
        variableId: 'sofa',
        totalCount: 1_200,
        nonmissingCount: 1_100,
        eventTotalCount: 1_200,
        eventNonmissingCount: 1_100,
      },
    ],
  }
}

describe('parseMimicBaselineResult', () => {
  it('accepts a complete result and orders variables by id', () => {
    const result = parseMimicBaselineResult(HASH, SETTINGS, baselineValue())
    expect(result.variables.map(variable => variable.variableId)).toEqual(['age', 'exposure', 'sofa'])
    expect(result.variables[0]?.mean).toBe(61.2)
  })

  it('keeps counts mandatory and drops the statistics SQL NULL answered', () => {
    const result = parseMimicBaselineResult(HASH, SETTINGS, baselineValue())
    const sofa = result.variables.find(variable => variable.variableId === 'sofa')
    if (sofa === undefined) throw new Error('expected the sofa variable in the parsed result')
    expect(sofa).toMatchObject({ totalCount: 1_200, nonmissingCount: 1_100 })
    expect('mean' in sofa).toBe(false)
    expect('median' in sofa).toBe(false)
  })

  it('rejects a hash, outcome, or variable set the settings did not declare', () => {
    expect(() => parseMimicBaselineResult('b'.repeat(64), SETTINGS, baselineValue())).toThrow(TaoluMimicError)
    expect(() => parseMimicBaselineResult(HASH, { ...SETTINGS, outcome: 'icu_mortality' }, baselineValue())).toThrow(TaoluMimicError)
    const extraVariable = baselineValue()
    ;(extraVariable.variables as unknown[]).push({
      variableId: 'unknown',
      totalCount: 1_200,
      nonmissingCount: 1_200,
      eventTotalCount: 1_200,
      eventNonmissingCount: 1_200,
    })
    expect(() => parseMimicBaselineResult(HASH, SETTINGS, extraVariable)).toThrow(TaoluMimicError)
  })

  it('rejects inconsistent missingness and quantile ordering', () => {
    const inverted = baselineValue()
    ;(inverted.variables as Record<string, unknown>[])[0] = {
      ...(inverted.variables as Record<string, unknown>[])[0],
      nonmissingCount: 1_300,
    }
    expect(() => parseMimicBaselineResult(HASH, SETTINGS, inverted)).toThrow(TaoluMimicError)

    const quantiles = baselineValue()
    ;(quantiles.variables as Record<string, unknown>[])[0] = {
      ...(quantiles.variables as Record<string, unknown>[])[0],
      q1: 70,
      median: 56,
    }
    expect(() => parseMimicBaselineResult(HASH, SETTINGS, quantiles)).toThrow(TaoluMimicError)
  })

  it('rejects a variable carrying a patient identifier payload', () => {
    const smuggled = baselineValue()
    ;(smuggled.variables as Record<string, unknown>[])[0]!.subjectIds = [42]
    expect(() => parseMimicBaselineResult(HASH, SETTINGS, smuggled)).toThrow(TaoluMimicError)
  })
})
