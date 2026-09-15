/**
 * The aggregate-only funnel contract and its narrowing.
 *
 * Ported from the taolu owner module `mimic-cohort-count.ts`, with one
 * deliberate strengthening: every funnel step is a discriminated union on
 * `executed`, and an observed result can only hold executed steps. A step
 * whose filter did not run has the type shape `{ executed: false }` with no
 * count fields at all — the upstream incident pattern, "a failed step is
 * skipped and the funnel still reports success", is not expressible: there is
 * no value with a skipped step, a count, and a success status.
 *
 * Every violation — unknown fields, a length mismatch, an increasing count, an
 * `excluded` that is not the exact prior difference — is a thrown
 * `INVALID_RESULT`, never a clamp or a fallback.
 * @module @deepseek-ai/dsh-tool-mimic/funnel
 */

import { parseCohortDefinitionInput, type CohortDefinitionInput } from './contracts.ts'
import { TaoluMimicError } from './errors.ts'
import type { MimicCohortFunnelStep } from './query.ts'

/** The configured data source identity a result records. */
export interface MimicCohortSourceSnapshot {
  id: string
  locator: string
  version: string
}

/** A funnel step that ran and holds its aggregate counts. */
export interface ExecutedFunnelStep {
  criterionId: string
  label: string
  executed: true
  /** Distinct subjects remaining after this step's filter. */
  count: number
  /** Exactly the prior step's count minus this step's count. */
  excluded: number
}

/**
 * A funnel step that did not run. It carries no count, no exclusion, and no
 * placeholder zeros: an unexecuted step cannot be counted, so the type has
 * nothing to count with.
 */
export interface UnexecutedFunnelStep {
  criterionId: string
  label: string
  executed: false
}

/** Any funnel step, as a degraded result may display it. */
export type MimicFunnelStep = ExecutedFunnelStep | UnexecutedFunnelStep

/** One observed, aggregate-only funnel result. */
export interface MimicCohortCountResult {
  source: MimicCohortSourceSnapshot
  observedAt: string
  /** Every step executed; the counts are monotonically non-increasing. */
  funnel: ExecutedFunnelStep[]
  finalCount: number
  definitionHash: string
}

/** One aggregate row the count statement returns. */
export interface MimicCohortCountQueryRow {
  step_index: number | string
  cohort_count: number | string
}

/**
 * Builds the degraded display of a funnel whose statement did not run: every
 * step keeps its identity and reports `executed: false`, so a reader sees
 * which filters exist without ever seeing a count for a filter that did not
 * execute.
 * @param identities - the step identities the definition fixes.
 * @returns one unexecuted step per identity.
 */
export function unexecutedFunnelSteps(identities: readonly MimicCohortFunnelStep[]): UnexecutedFunnelStep[] {
  return identities.map(identity => ({
    criterionId: identity.criterionId,
    label: identity.label,
    executed: false,
  }))
}

/**
 * Turns the count statement's rows into executed funnel steps.
 *
 * The row count must equal the step count, every `step_index` must appear
 * exactly once and in range, and each count must be a safe non-negative
 * integer that never exceeds the prior step's count. Any violation — including
 * an increasing count — throws; this function never clamps, reorders, or
 * fills in a missing step.
 * @param identities - the step identities the definition fixes.
 * @param rows - the statement's rows, however malformed.
 * @returns one executed step per identity, in funnel order.
 * @throws {TaoluMimicError} `INVALID_RESULT` on any shape or monotonicity violation.
 */
export function aggregateFunnelRows(
  identities: readonly MimicCohortFunnelStep[],
  rows: readonly unknown[],
): ExecutedFunnelStep[] {
  if (!Array.isArray(rows) || rows.length !== identities.length) throw invalidResult()
  const counts = new Map<number, number>()
  for (const row of rows) {
    if (!isExactAggregateRow(row)) throw invalidResult()
    const index = aggregateInteger(row.step_index)
    const count = aggregateInteger(row.cohort_count)
    if (index === undefined || count === undefined || index < 0 || index >= identities.length || counts.has(index)) {
      throw invalidResult()
    }
    counts.set(index, count)
  }
  return identities.map((identity, index): ExecutedFunnelStep => {
    const count = counts.get(index)
    const priorCount = index === 0 ? undefined : counts.get(index - 1)
    if (count === undefined) throw invalidResult()
    if (priorCount !== undefined && count > priorCount) throw invalidResult()
    return {
      criterionId: identity.criterionId,
      label: identity.label,
      executed: true,
      count,
      excluded: priorCount === undefined ? 0 : priorCount - count,
    }
  })
}

/**
 * Narrows an integration result to the aggregate-only business contract.
 *
 * Unknown fields are rejected so accidental patient-level payloads cannot flow
 * into evidence or a browser DTO. A funnel holding an unexecuted step, a step
 * whose count increases, or a `finalCount` that differs from the last step is
 * rejected — a result that claims success with a skipped step is not a value
 * this function can return.
 * @param definition - the definition the result claims to answer.
 * @param value - the candidate result, however malformed.
 * @returns the confirmed result.
 * @throws {TaoluMimicError} `INVALID_RESULT` on any contract violation.
 */
export function parseMimicCohortCountResult(
  definition: CohortDefinitionInput,
  value: unknown,
): MimicCohortCountResult {
  const confirmedDefinition = parseCohortDefinitionInput(definition)
  const result = exactObject(value, ['source', 'observedAt', 'funnel', 'finalCount', 'definitionHash'])
  const source = exactObject(result.source, ['id', 'locator', 'version'])
  const rawFunnel = result.funnel

  if (
    !isNonEmptyText(source.id)
    || !isNonEmptyText(source.locator)
    || !isNonEmptyText(source.version)
    || !isTimestamp(result.observedAt)
    || typeof result.finalCount !== 'number'
    || !Number.isSafeInteger(result.finalCount)
    || result.finalCount < 0
    || typeof result.definitionHash !== 'string'
    || result.definitionHash.length === 0
    || !Array.isArray(rawFunnel)
  ) {
    throw invalidResult()
  }

  const expectedSteps: MimicCohortFunnelStep[] = [
    {
      criterionId: 'base_population',
      label: confirmedDefinition.basePopulation === 'icu' ? 'ICU population' : 'Hospital population',
    },
    ...confirmedDefinition.criteria.map(criterion => ({
      criterionId: criterion.id,
      label: 'label' in criterion ? criterion.label : criterion.kind,
    })),
  ]
  if (rawFunnel.length !== expectedSteps.length) throw invalidResult()
  const funnelRows: unknown[] = rawFunnel

  const funnel = funnelRows.map((rawStep, index): ExecutedFunnelStep => {
    const expected = expectedSteps[index]
    const previous = index === 0 ? undefined : funnelRows[index - 1]
    if (
      !isExecutedStepObject(rawStep)
      || expected === undefined
      || rawStep.criterionId !== expected.criterionId
      || rawStep.label !== expected.label
      || !isAggregateCount(rawStep.count)
      || !isAggregateCount(rawStep.excluded)
      || (previous === undefined
        ? rawStep.excluded !== 0
        : rawStep.count > previousCount(previous) || rawStep.excluded !== previousCount(previous) - rawStep.count)
    ) {
      throw invalidResult()
    }
    return {
      criterionId: rawStep.criterionId,
      label: rawStep.label,
      executed: true,
      count: rawStep.count,
      excluded: rawStep.excluded,
    }
  })
  if (funnel.at(-1)?.count !== result.finalCount) throw invalidResult()

  return {
    source: { id: source.id, locator: source.locator, version: source.version },
    observedAt: result.observedAt,
    funnel,
    finalCount: result.finalCount,
    definitionHash: result.definitionHash,
  }
}

/** The prior step's count; an unexecuted prior step cannot precede an executed one. */
function previousCount(previous: unknown): number {
  // v8 ignore next -- the narrowing loop rejects an unexecuted step before it can precede an executed one.
  if (!isExecutedStepObject(previous)) throw invalidResult()
  return previous.count as number
}

/** Exactly the keys one executed step holds; an unexecuted step has three. */
const EXECUTED_STEP_KEYS = ['criterionId', 'label', 'executed', 'count', 'excluded'] as const

/** Whether one raw funnel step claims execution and holds exactly its count keys. */
function isExecutedStepObject(value: unknown): value is Record<string, unknown> & { executed: true } {
  const record = isExactObject(value, EXECUTED_STEP_KEYS)
  return record !== undefined && record.executed === true
}

function isExactObject(value: unknown, keys: readonly string[]): Record<string, unknown> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const actualKeys = Object.keys(record)
  if (actualKeys.length !== keys.length || actualKeys.some(key => !keys.includes(key))) return undefined
  return record
}

function exactObject(value: unknown, keys: readonly string[]): Record<string, unknown> {
  const record = isExactObject(value, keys)
  if (record === undefined) throw invalidResult()
  return record
}

function isExactAggregateRow(value: unknown): value is MimicCohortCountQueryRow {
  const record = isExactObject(value, ['step_index', 'cohort_count'])
  return record !== undefined
}

function isNonEmptyText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 2_000
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T/u.test(value)
    && Number.isFinite(Date.parse(value))
}

function isAggregateCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** Decodes one text-format aggregate cell: digits only, safe-integer bounded. */
function aggregateInteger(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? value : undefined
  }
  if (typeof value !== 'string' || !/^\d+$/u.test(value)) return undefined
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : undefined
}

/** @returns the `INVALID_RESULT` error every narrowing rejection throws. */
function invalidResult(): TaoluMimicError {
  return new TaoluMimicError('INVALID_RESULT', 'MIMIC cohort count returned an invalid aggregate result')
}
