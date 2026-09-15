/**
 * The bounded, parameterized, aggregate-only SQL the feasibility precheck runs.
 *
 * Ported from the taolu query builder the owner modules are served by
 * (`taolu-integrations/src/mimic-cohort-count.ts`). Every table name, alias,
 * and operator is chosen by this code; every cohort value becomes a numbered
 * query parameter. The statement is one CTE chain whose per-step counts are
 * computed server-side, so either every funnel step executes or the statement
 * fails — a partially applied filter cannot exist.
 *
 * The taolu membership builder (`SELECT subject_id, ...`) is deliberately not
 * ported: this capability returns counts only, and a membership query has no
 * owner here.
 * @module @deepseek-ai/dsh-tool-mimic/query
 */

import { cohortDefinitionHash, type CohortCode, type CohortCriterion, type CohortDefinitionInput } from './contracts.ts'
import { TaoluMimicError } from './errors.ts'
import { parseCohortDefinitionInput } from './contracts.ts'

const MIMIC_ICD_TABLES = {
  diagnosis: 'mimiciv_hosp.diagnoses_icd',
  comorbidity: 'mimiciv_hosp.diagnoses_icd',
  procedure: 'mimiciv_hosp.procedures_icd',
} as const

/** One funnel step's display identity, fixed by the definition — never by data. */
export interface MimicCohortFunnelStep {
  criterionId: string
  label: string
}

/** A read-only, fully parameterized statement this package runs. */
export interface ParameterizedMimicReadQuery {
  text: string
  values: readonly unknown[]
  definitionHash: string
}

/** The cohort count plan: the statement plus the funnel steps it answers. */
export interface ParameterizedMimicCohortQuery extends ParameterizedMimicReadQuery {
  funnelSteps: readonly MimicCohortFunnelStep[]
}

/** One ICD code as the database filter compares it. */
export interface ResolvedMimicIcdCode {
  system: 'icd9' | 'icd10'
  databaseVersion: 9 | 10
  code: string
  sourceVersion: string
}

/**
 * Maps a contract-level ICD code to fixed MIMIC column semantics. The code is
 * normalized only after it has passed a narrow clinical-code grammar; it is
 * later supplied as a query parameter, never interpolated as SQL.
 * @param code - the code from a confirmed criterion.
 * @returns the resolved code with its database version.
 * @throws {TaoluMimicError} `INVALID_INPUT` when the code is not a clinical code.
 */
export function resolveMimicIcdCode(code: CohortCode): ResolvedMimicIcdCode {
  if (!/^[A-Za-z0-9.]+$/u.test(code.code)) {
    throw invalidDefinition()
  }
  const normalizedCode = code.code.replaceAll('.', '').toUpperCase()
  if (normalizedCode.length === 0 || normalizedCode.length > 16) {
    throw invalidDefinition()
  }
  return {
    system: code.system,
    databaseVersion: code.system === 'icd9' ? 9 : 10,
    code: normalizedCode,
    sourceVersion: code.version,
  }
}

/**
 * Creates one bounded aggregate CTE query. All table names, aliases, and
 * operators are selected by this code; every cohort value is parameterized.
 * The per-step `COUNT(DISTINCT subject_id)` rows come back ordered by
 * `step_index`, so the funnel's monotonicity is checkable downstream.
 * @param value - the confirmed cohort definition.
 * @returns the parameterized plan with its funnel steps and definition hash.
 * @throws {TaoluMimicError} `INVALID_INPUT` when a criterion cannot become a safe filter.
 */
export function buildMimicCohortCountQuery(value: CohortDefinitionInput): ParameterizedMimicCohortQuery {
  const plan = buildCohortQueryPlan(value)
  const countRows = plan.funnelSteps.map((_, index) => (
    `SELECT ${String(index)}::integer AS step_index, COUNT(DISTINCT subject_id)::bigint AS cohort_count\nFROM step_${String(index)}`
  ))
  return {
    text: `WITH\n${plan.ctes.join(',\n')}\n${countRows.join('\nUNION ALL\n')}\nORDER BY step_index`,
    values: plan.values,
    definitionHash: plan.definitionHash,
    funnelSteps: plan.funnelSteps,
  }
}

function buildCohortQueryPlan(value: CohortDefinitionInput): {
  ctes: readonly string[]
  values: readonly unknown[]
  definitionHash: string
  funnelSteps: readonly MimicCohortFunnelStep[]
} {
  const definition = parseCohortDefinitionInput(value)
  const parameters = new SqlParameterBuilder()
  const funnelSteps: MimicCohortFunnelStep[] = [
    {
      criterionId: 'base_population',
      label: definition.basePopulation === 'icu' ? 'ICU population' : 'Hospital population',
    },
    ...definition.criteria.map(criterion => ({
      criterionId: criterion.id,
      label: 'label' in criterion ? criterion.label : criterion.kind,
    })),
  ]
  const ctes = [
    `base_population AS (\n${basePopulationSql(definition.basePopulation)}\n)`,
    'step_0 AS (SELECT * FROM base_population)',
  ]
  let previousStep = 'step_0'
  for (let index = 0; index < definition.criteria.length; index += 1) {
    const criterion = definition.criteria[index]
    // v8 ignore next -- parseCohortDefinitionInput guarantees every index; the guard satisfies the indexed-access contract.
    if (criterion === undefined) throw invalidDefinition()
    const nextStep = `step_${String(index + 1)}`
    const predicate = criterionPredicate(criterion, parameters, definition.basePopulation)
    ctes.push(`${nextStep} AS (\n  SELECT *\n  FROM ${previousStep} AS bp\n  WHERE ${predicate}\n)`)
    previousStep = nextStep
  }
  return {
    ctes,
    values: parameters.values(),
    definitionHash: cohortDefinitionHash(definition),
    funnelSteps,
  }
}

function basePopulationSql(basePopulation: CohortDefinitionInput['basePopulation']): string {
  if (basePopulation === 'icu') {
    return [
      '  SELECT i.subject_id, i.hadm_id, i.stay_id,',
      '    i.intime AS index_time, i.outtime AS end_time',
      '  FROM mimiciv_icu.icustays AS i',
    ].join('\n')
  }
  return [
    '  SELECT a.subject_id, a.hadm_id, NULL::bigint AS stay_id,',
    '    a.admittime AS index_time, a.dischtime AS end_time',
    '  FROM mimiciv_hosp.admissions AS a',
  ].join('\n')
}

function criterionPredicate(
  criterion: CohortCriterion,
  parameters: SqlParameterBuilder,
  basePopulation: CohortDefinitionInput['basePopulation'],
): string {
  switch (criterion.kind) {
    case 'diagnosis':
    case 'comorbidity':
    case 'procedure':
      return codedCriterionPredicate(criterion, parameters)
    case 'age': {
      const min = parameters.add(criterion.min)
      const max = parameters.add(criterion.max)
      return [
        'EXISTS (',
        '  SELECT 1 FROM mimiciv_hosp.patients AS p',
        '  WHERE p.subject_id = bp.subject_id',
        `    AND p.anchor_age BETWEEN ${min} AND ${max}`,
        ')',
      ].join('\n')
    }
    case 'first_admission':
      return criterion.value
        ? firstAdmissionPredicate(basePopulation)
        : `NOT (${firstAdmissionPredicate(basePopulation)})`
    case 'min_admission_hours': {
      const hours = parameters.add(criterion.hours)
      return `bp.end_time IS NOT NULL AND EXTRACT(EPOCH FROM (bp.end_time - bp.index_time)) / 3600.0 >= ${hours}`
    }
  }
}

function codedCriterionPredicate(
  criterion: Extract<CohortCriterion, { codes: readonly CohortCode[] }>,
  parameters: SqlParameterBuilder,
): string {
  const table = MIMIC_ICD_TABLES[criterion.kind]
  const groups = new Map<9 | 10, string[]>()
  for (const code of criterion.codes) {
    const resolved = resolveMimicIcdCode(code)
    const codes = groups.get(resolved.databaseVersion) ?? []
    codes.push(resolved.code)
    groups.set(resolved.databaseVersion, codes)
  }
  // v8 ignore next -- resolveMimicIcdCode throws on any invalid code, so a parsed coded criterion always yields one version group.
  if (groups.size === 0) throw invalidDefinition()
  const codePredicates = [...groups.entries()]
    .sort(([left], [right]) => left - right)
    .map(([databaseVersion, codes]) => {
      const parameter = parameters.add([...new Set(codes)].sort())
      return `(source_code.icd_version = ${String(databaseVersion)} AND source_code.icd_code = ANY(${parameter}::text[]))`
    })
  const matches = codePredicates.length === 1
    ? codePredicates[0]
    : `(${codePredicates.join(' OR ')})`
  const membership = [
    'EXISTS (',
    `  SELECT 1 FROM ${table} AS source_code`,
    '  WHERE source_code.subject_id = bp.subject_id',
    '    AND source_code.hadm_id = bp.hadm_id',
    `    AND ${matches}`,
    ')',
  ].join('\n')
  return criterion.mode === 'include' ? membership : `NOT (${membership})`
}

function firstAdmissionPredicate(basePopulation: CohortDefinitionInput['basePopulation']): string {
  if (basePopulation === 'icu') {
    return [
      'NOT EXISTS (',
      '  SELECT 1 FROM mimiciv_icu.icustays AS prior_stay',
      '  WHERE prior_stay.subject_id = bp.subject_id',
      '    AND (prior_stay.intime < bp.index_time',
      '      OR (prior_stay.intime = bp.index_time AND prior_stay.stay_id < bp.stay_id))',
      ')',
    ].join('\n')
  }
  return [
    'NOT EXISTS (',
    '  SELECT 1 FROM mimiciv_hosp.admissions AS prior_admission',
    '  WHERE prior_admission.subject_id = bp.subject_id',
    '    AND (prior_admission.admittime < bp.index_time',
    '      OR (prior_admission.admittime = bp.index_time AND prior_admission.hadm_id < bp.hadm_id))',
    ')',
  ].join('\n')
}

/** Collects statement values in order and names each by its `$n` placeholder. */
class SqlParameterBuilder {
  private readonly entries: unknown[] = []

  /** @returns the `$n` placeholder naming `value`'s position. */
  add(value: unknown): string {
    this.entries.push(value)
    return `$${String(this.entries.length)}`
  }

  /** @returns every collected value, in placeholder order. */
  values(): readonly unknown[] {
    return Object.freeze([...this.entries])
  }
}

/** @returns the `INVALID_INPUT` error the query builder rejects a definition with. */
function invalidDefinition(): TaoluMimicError {
  return new TaoluMimicError('INVALID_INPUT', 'cohort definition cannot be converted into a safe query')
}
