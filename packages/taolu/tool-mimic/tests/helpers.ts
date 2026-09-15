/** Shared cohort-definition fixtures for the tool-mimic specs. */

import type { CodedCohortCriterion, CohortCriterion, CohortDefinitionInput } from '../src/contracts.ts'

/** @returns one coded include criterion for sepsis-like ICD codes. */
export function codedCriterion(): CodedCohortCriterion {
  return {
    kind: 'diagnosis',
    id: 'sepsis',
    mode: 'include',
    label: 'Sepsis',
    codes: [
      { system: 'icd9', code: '995.91', label: 'Sepsis', version: 'ICD-9-CM' },
      { system: 'icd10', code: 'A41.9', label: 'Sepsis, unspecified organism', version: 'ICD-10-CM' },
    ],
  }
}

/**
 * Builds a confirmed-shaped definition.
 * @param overrides - partial fields replacing the defaults.
 * @returns the definition input.
 */
export function buildDefinition(overrides?: {
  id?: string
  basePopulation?: 'icu' | 'hospital'
  criteria?: CohortCriterion[]
}): CohortDefinitionInput {
  return {
    id: overrides?.id ?? 'cohort-001',
    basePopulation: overrides?.basePopulation ?? 'hospital',
    criteria: overrides?.criteria ?? [
      codedCriterion(),
      { kind: 'age', id: 'adult', min: 18, max: 89 },
      { kind: 'min_admission_hours', id: 'stay-24h', hours: 24 },
    ],
  }
}

/** The funnel identity list {@link buildDefinition}'s default criteria produce. */
export const DEFAULT_IDENTITIES = [
  { criterionId: 'base_population', label: 'Hospital population' },
  { criterionId: 'sepsis', label: 'Sepsis' },
  { criterionId: 'adult', label: 'age' },
  { criterionId: 'stay-24h', label: 'min_admission_hours' },
]

/** The count rows a healthy funnel run returns, one per step. */
export const DEFAULT_COUNT_ROWS = [
  { step_index: 0, cohort_count: '2400000' },
  { step_index: 1, cohort_count: '180000' },
  { step_index: 2, cohort_count: '150000' },
  { step_index: 3, cohort_count: '120000' },
]
