/**
 * The aggregate-only MIMIC baseline contract and its narrowing.
 *
 * Ported from the taolu owner module `mimic-baseline.ts`. A variable summary
 * always carries its counts, and an aggregate the source answers with SQL NULL
 * is an omitted optional statistic — the counts stay mandatory so missingness
 * is shown plainly instead of disappearing. Unknown fields are rejected, so
 * source rows can never reach a workspace artifact or a browser DTO by
 * accident.
 *
 * The presales precheck tool does not call this contract yet: it is the shape
 * the follow-up analysis stage reports baseline tables in, ported now so the
 * feasibility funnel and the analysis stage share one aggregate-only owner.
 * @module @deepseek-ai/dsh-tool-mimic/baseline
 */

import { TaoluMimicError } from './errors.ts'
import type { MimicCohortSourceSnapshot } from './funnel.ts'

/** The study outcomes the analysis stage distinguishes. */
export type MimicOutcome =
  | 'hospital_mortality'
  | 'icu_mortality'
  | 'mortality_7d'
  | 'mortality_28d'
  | 'mortality_365d'

/** The analysis-stage settings this contract narrows against. */
export interface MimicBaselineQuerySettings {
  outcome: MimicOutcome
  covariates: readonly string[]
}

/** A public aggregate-only result. It deliberately contains no patient or stay identifiers. */
export interface MimicBaselineVariableSummary {
  variableId: string
  totalCount: number
  nonmissingCount: number
  eventTotalCount: number
  eventNonmissingCount: number
  mean?: number
  standardDeviation?: number
  q1?: number
  median?: number
  q3?: number
}

/** One observed baseline result for one confirmed cohort. */
export interface MimicBaselineResult {
  source: MimicCohortSourceSnapshot
  observedAt: string
  definitionHash: string
  outcome: MimicOutcome
  variables: readonly MimicBaselineVariableSummary[]
}

/**
 * Narrows an integration result to the stable aggregate-only MIMIC baseline
 * contract, against the confirmed settings.
 * @param definitionHash - the cohort definition hash the result claims.
 * @param settings - the analysis settings whose outcome and covariates fix the variable set.
 * @param value - the candidate result, however malformed.
 * @returns the confirmed baseline result.
 * @throws {TaoluMimicError} `INVALID_RESULT` on any contract violation.
 */
export function parseMimicBaselineResult(
  definitionHash: string,
  settings: MimicBaselineQuerySettings,
  value: unknown,
): MimicBaselineResult {
  const result = exactObject(value, ['source', 'observedAt', 'definitionHash', 'outcome', 'variables'])
  const source = exactObject(result.source, ['id', 'locator', 'version'])
  if (
    !safeText(source.id)
    || !safeText(source.locator)
    || !safeText(source.version)
    || !timestamp(result.observedAt)
    || result.definitionHash !== definitionHash
    || result.outcome !== settings.outcome
    || !Array.isArray(result.variables)
    || result.variables.length === 0
    || result.variables.length > 32
  ) throw invalidResult()

  const expectedIds = ['exposure', ...settings.covariates].sort()
  const variables = result.variables.map(candidate => parseVariable(candidate))
    .sort((left, right) => left.variableId.localeCompare(right.variableId))
  if (variables.length !== expectedIds.length
    || variables.some((entry, index) => entry.variableId !== expectedIds[index])
  ) {
    throw invalidResult()
  }
  const total = variables[0]?.totalCount
  const events = variables[0]?.eventTotalCount
  if (total === undefined || events === undefined
    || variables.some(entry => entry.totalCount !== total || entry.eventTotalCount !== events)
  ) {
    throw invalidResult()
  }
  return {
    source: { id: source.id, locator: source.locator, version: source.version },
    observedAt: result.observedAt,
    definitionHash: result.definitionHash,
    outcome: settings.outcome,
    variables,
  }
}

function parseVariable(value: unknown): MimicBaselineVariableSummary {
  const candidate = objectWithOptionalKeys(value, [
    'variableId',
    'totalCount',
    'nonmissingCount',
    'eventTotalCount',
    'eventNonmissingCount',
  ], [
    'mean',
    'standardDeviation',
    'q1',
    'median',
    'q3',
  ])
  if (
    !safeText(candidate.variableId)
    || !count(candidate.totalCount)
    || !count(candidate.nonmissingCount)
    || !count(candidate.eventTotalCount)
    || !count(candidate.eventNonmissingCount)
    || candidate.nonmissingCount > candidate.totalCount
    || candidate.eventTotalCount > candidate.totalCount
    || candidate.eventNonmissingCount > candidate.eventTotalCount
  ) throw invalidResult()
  const mean = optionalFiniteNumber(candidate.mean)
  const standardDeviation = optionalFiniteNumber(candidate.standardDeviation)
  const q1 = optionalFiniteNumber(candidate.q1)
  const median = optionalFiniteNumber(candidate.median)
  const q3 = optionalFiniteNumber(candidate.q3)
  if (
    standardDeviation !== undefined && standardDeviation < 0
    || q1 !== undefined && median !== undefined && q1 > median
    || median !== undefined && q3 !== undefined && median > q3
  ) throw invalidResult()
  return {
    variableId: candidate.variableId,
    totalCount: candidate.totalCount,
    nonmissingCount: candidate.nonmissingCount,
    eventTotalCount: candidate.eventTotalCount,
    eventNonmissingCount: candidate.eventNonmissingCount,
    ...(mean === undefined ? {} : { mean }),
    ...(standardDeviation === undefined ? {} : { standardDeviation }),
    ...(q1 === undefined ? {} : { q1 }),
    ...(median === undefined ? {} : { median }),
    ...(q3 === undefined ? {} : { q3 }),
  }
}

/**
 * Aggregate functions return SQL NULL when a selected variable has no usable
 * values. The integration converts those NULLs to omitted optional statistics;
 * the counts remain mandatory so the UI can show the missingness plainly.
 */
function objectWithOptionalKeys(
  value: unknown,
  requiredKeys: readonly string[],
  optionalKeys: readonly string[],
): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw invalidResult()
  const candidate = value as Record<string, unknown>
  const allowedKeys = [...requiredKeys, ...optionalKeys]
  const actualKeys = Object.keys(candidate)
  if (
    requiredKeys.some(key => !Object.hasOwn(candidate, key))
    || actualKeys.some(key => !allowedKeys.includes(key))
  ) throw invalidResult()
  return candidate
}

function exactObject(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw invalidResult()
  const candidate = value as Record<string, unknown>
  const actualKeys = Object.keys(candidate)
  if (actualKeys.length !== keys.length || actualKeys.some(key => !keys.includes(key))) throw invalidResult()
  return candidate
}

function safeText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 2_000
}

function timestamp(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/u.test(value) && Number.isFinite(Date.parse(value))
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function optionalFiniteNumber(value: unknown): number | undefined {
  if (value === undefined) return undefined
  if (!finiteNumber(value)) throw invalidResult()
  return value
}

/** @returns the `INVALID_RESULT` error every baseline rejection throws. */
function invalidResult(): TaoluMimicError {
  return new TaoluMimicError('INVALID_RESULT', 'MIMIC baseline provider returned an invalid aggregate result')
}
