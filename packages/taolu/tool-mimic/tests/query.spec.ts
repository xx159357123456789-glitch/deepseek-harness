/**
 * Query-builder behavior: parameterization, fixed table semantics, and the
 * per-criterion predicates the funnel statement is assembled from.
 */

import { describe, expect, it } from 'vitest'
import { buildMimicCohortCountQuery, resolveMimicIcdCode } from '../src/query.ts'
import { TaoluMimicError } from '../src/errors.ts'
import { cohortDefinitionHash } from '../src/contracts.ts'
import { buildDefinition } from './helpers.ts'

describe('resolveMimicIcdCode', () => {
  it('normalizes ICD-9 dotted codes and fixes the database version', () => {
    expect(resolveMimicIcdCode({ system: 'icd9', code: '995.91', label: 'Sepsis', version: 'ICD-9-CM' })).toEqual({
      system: 'icd9',
      databaseVersion: 9,
      code: '99591',
      sourceVersion: 'ICD-9-CM',
    })
  })

  it('keeps ICD-10 alphanumeric codes uppercase', () => {
    expect(resolveMimicIcdCode({ system: 'icd10', code: 'a41.9', label: 'Sepsis', version: 'ICD-10-CM' })).toMatchObject({
      databaseVersion: 10,
      code: 'A419',
    })
  })

  it('refuses anything that is not a clinical code grammar', () => {
    for (const hostile of ["'; DROP TABLE patients;--", '', 'A B', '①', 'X'.repeat(20)]) {
      expect(() => resolveMimicIcdCode({ system: 'icd10', code: hostile, label: 'x', version: 'v' })).toThrow(TaoluMimicError)
    }
  })
})

describe('buildMimicCohortCountQuery', () => {
  it('builds one count row per funnel step and carries the definition hash', () => {
    const definition = buildDefinition()
    const query = buildMimicCohortCountQuery(definition)
    expect(query.funnelSteps.map(step => step.criterionId)).toEqual([
      'base_population',
      'sepsis',
      'adult',
      'stay-24h',
    ])
    expect(query.text.match(/COUNT\(DISTINCT subject_id\)::bigint AS cohort_count/gu)).toHaveLength(4)
    expect(query.definitionHash).toBe(cohortDefinitionHash(definition))
  })

  it('passes every cohort value as a parameter and keeps values out of the text', () => {
    const query = buildMimicCohortCountQuery(buildDefinition())
    expect(query.text).not.toContain('99591')
    expect(query.text).not.toContain('A419')
    expect(query.values).toEqual([
      ['99591'],
      ['A419'],
      18,
      89,
      24,
    ])
    expect(query.text).toContain('ANY($1::text[])')
    expect(query.text).toContain('ANY($2::text[])')
    expect(query.text).toContain('BETWEEN $3 AND $4')
    expect(query.text).toContain('>= $5')
  })

  it('reads the hospital admission relation for a hospital base population', () => {
    const query = buildMimicCohortCountQuery(buildDefinition({ basePopulation: 'hospital' }))
    expect(query.text).toContain('FROM mimiciv_hosp.admissions AS a')
    expect(query.text).not.toContain('icustays AS i')
  })

  it('reads the ICU stay relation and stay-id tiebreak for an ICU base population', () => {
    const query = buildMimicCohortCountQuery(buildDefinition({
      basePopulation: 'icu',
      criteria: [{ kind: 'first_admission', id: 'first', value: true }],
    }))
    expect(query.text).toContain('FROM mimiciv_icu.icustays AS i')
    expect(query.text).toContain('prior_stay.stay_id < bp.stay_id')
  })

  it('negates excluded coded criteria and not-first admission', () => {
    const excluded = buildDefinition({
      criteria: [{
        kind: 'comorbidity',
        id: 'no-cirrhosis',
        mode: 'exclude',
        label: 'Cirrhosis',
        codes: [{ system: 'icd10', code: 'K74', label: 'Cirrhosis', version: 'ICD-10-CM' }],
      }],
    })
    const query = buildMimicCohortCountQuery(excluded)
    expect(query.text).toContain('WHERE NOT (EXISTS (')
    expect(query.text).toContain('mimiciv_hosp.diagnoses_icd AS source_code')

    const notFirst = buildMimicCohortCountQuery(buildDefinition({
      basePopulation: 'hospital',
      criteria: [{ kind: 'first_admission', id: 'returning', value: false }],
    }))
    expect(notFirst.text).toContain('WHERE NOT (NOT EXISTS (')
    expect(notFirst.text).toContain('mimiciv_hosp.admissions AS prior_admission')
  })

  it('routes procedure codes to the procedures table and splits versions into OR groups', () => {
    const query = buildMimicCohortCountQuery(buildDefinition({
      criteria: [{
        kind: 'procedure',
        id: 'proc',
        mode: 'include',
        label: 'Procedure',
        codes: [
          { system: 'icd9', code: '48.24', label: 'Resection', version: 'ICD-9-CM' },
          { system: 'icd10', code: '0DTJ4ZZ', label: 'Resection', version: 'ICD-10-CM' },
        ],
      }],
    }))
    expect(query.text).toContain('mimiciv_hosp.procedures_icd AS source_code')
    expect(query.text).toContain('(source_code.icd_version = 9 AND source_code.icd_code = ANY($1::text[]))')
    expect(query.text).toContain('OR (source_code.icd_version = 10 AND source_code.icd_code = ANY($2::text[]))')
  })
})
