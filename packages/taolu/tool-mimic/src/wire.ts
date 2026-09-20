/**
 * The wire validation of one persisted MIMIC feasibility record, and the
 * protocol and safety bounds every value crossing a durable or wire boundary
 * is held to.
 *
 * `tool/result.meta` and the projection's client value carry values that cross
 * a durable/wire boundary, where static typing proves nothing: the payload may
 * have been written by another build, and the projection serves it to a
 * browser. This module is the single home of those schemas and of the ceilings
 * they enforce.
 * @module @deepseek-ai/dsh-tool-mimic/wire
 */

import { z } from 'zod'
import {
  MAX_CRITERIA_COUNT, MIMIC_COHORT_COUNT_THRESHOLD, SOURCE_FIELD_MAX_CHARS,
  TAOLU_MIMIC_META_VERSION, TAOLU_MIMIC_TOOL_NAME,
} from './constants.ts'

/**
 * Protocol and safety upper bounds for every value this capability reads or
 * writes across a durable or wire boundary. These are not deployment tunables:
 * a durable payload is re-validated on every replay and a projection value is
 * served to a browser, so their size is bounded by the protocol.
 */
export const WIRE_BOUNDS = {
  /** Characters in a cohort definition id, or in a tool callId. */
  cohortId: 128,
  /** Characters in a funnel step's criterion id. */
  criterionId: 128,
  /** Characters in a funnel step's label. */
  criterionLabel: 500,
  /** Characters in one source snapshot field. */
  sourceField: SOURCE_FIELD_MAX_CHARS,
  /** Characters in one conclusion or limitation line. */
  resultLine: 2000,
  /** Funnel steps one run may report: the base population plus the criteria bound. */
  funnelSteps: MAX_CRITERIA_COUNT + 1,
  /** Distinct limitations one run may report. */
  limitations: 8,
  /** Characters in an ISO-8601 timestamp. */
  timestamp: 64,
  /** Characters in an error code. */
  errorCode: 64,
  /** Characters in a failure message. */
  errorMessage: 2048,
  /** Distinct callIds one fold state may remember as awaiting a result. */
  pendingCallIds: 32,
} as const

/** The source identity every run records. */
export const sourceSnapshotSchema = z.object({
  id: z.string().max(WIRE_BOUNDS.sourceField),
  locator: z.string().max(WIRE_BOUNDS.sourceField),
  version: z.string().max(WIRE_BOUNDS.sourceField),
}).strict()

/** One funnel step: an executed step carries its counts, an unexecuted one carries none. */
export const funnelStepSchema = z.discriminatedUnion('executed', [
  z.object({
    criterionId: z.string().max(WIRE_BOUNDS.criterionId),
    label: z.string().max(WIRE_BOUNDS.criterionLabel),
    executed: z.literal(true),
    count: z.number().int().nonnegative(),
    excluded: z.number().int().nonnegative(),
  }).strict(),
  z.object({
    criterionId: z.string().max(WIRE_BOUNDS.criterionId),
    label: z.string().max(WIRE_BOUNDS.criterionLabel),
    executed: z.literal(false),
  }).strict(),
])

/** One settled run's status; `observed` counted, `incomplete_source` degraded. */
export const mimicStatusSchema = z.enum(['observed', 'incomplete_source'])

/** The feasibility verdict one run states. */
export const verdictSchema = z.enum(['met', 'not_met', 'unable_to_determine'])

/** The fixed presales threshold, as every result presents it. */
export const thresholdSchema = z.object({
  operator: z.literal('gt'),
  value: z.literal(MIMIC_COHORT_COUNT_THRESHOLD),
}).strict()

/**
 * The durable presentation envelope one settled call persists on
 * `tool/result.meta`.
 *
 * It carries the aggregate facts a client presents — the funnel, the verdict,
 * the threshold, the source identity, the timestamp, and the limitations — and
 * deliberately omits the knowledge-base snapshot, the field-availability
 * report, and the definition hash, which stay on the tool value the model
 * reads. No field can carry a patient-level row.
 */
export const mimicMetaSchema = z.object({
  status: mimicStatusSchema,
  metaVersion: z.literal(TAOLU_MIMIC_META_VERSION),
  tool: z.literal(TAOLU_MIMIC_TOOL_NAME),
  cohortId: z.string().min(1).max(WIRE_BOUNDS.cohortId),
  basePopulation: z.enum(['icu', 'hospital']),
  conclusion: z.string().min(1).max(WIRE_BOUNDS.resultLine),
  source: sourceSnapshotSchema,
  observedAt: z.string().min(1).max(WIRE_BOUNDS.timestamp),
  funnel: z.array(funnelStepSchema).min(1).max(WIRE_BOUNDS.funnelSteps),
  finalCount: z.number().int().nonnegative().optional(),
  verdict: verdictSchema,
  threshold: thresholdSchema,
  limitations: z.array(z.string().min(1).max(WIRE_BOUNDS.resultLine)).min(1).max(WIRE_BOUNDS.limitations),
}).strict()

/**
 * The durable status of a run; `running` until a result lands.
 *
 * `legacy` is a successful call whose result carries no readable envelope: the
 * tool persisted its payload only from the release that declared its
 * `presentationMeta`, and a nested call never persists one at all. It is a
 * fact about the record, not a failure of the run.
 */
export const durableStatusSchema = z.enum(['completed', 'unavailable', 'legacy', 'failed', 'cancelled', 'running'])

/** The presented statuses; `interrupted` is a reading of `running`. */
export const presentedStatusSchema = z.enum(['completed', 'unavailable', 'legacy', 'failed', 'cancelled', 'running', 'interrupted'])

/**
 * One MIMIC run as the durable record carries it.
 *
 * `result` is optional because one closed object covers all states: a running
 * or thrown-failure run carries none.
 */
export const runSchema = z.object({
  callId: z.string().max(WIRE_BOUNDS.cohortId),
  input: z.object({
    cohortId: z.string().max(WIRE_BOUNDS.cohortId),
    basePopulation: z.string().max(WIRE_BOUNDS.cohortId),
    criteriaCount: z.number().int().nonnegative().max(MAX_CRITERIA_COUNT),
  }).strict(),
  status: durableStatusSchema,
  startedAt: z.number(),
  completedAt: z.number().optional(),
  result: mimicMetaSchema.optional(),
  error: z.object({
    name: z.string().max(WIRE_BOUNDS.errorCode).optional(),
    code: z.string().max(WIRE_BOUNDS.errorCode),
    message: z.string().max(WIRE_BOUNDS.errorMessage),
  }).strict().optional(),
}).strict()

/** One MIMIC run as a client reads it, with its presented status. */
export const presentedRunSchema = runSchema.extend({ status: presentedStatusSchema })

/** The client value of the `taoluMimic` projection key. */
export const projectionSchema = z.object({
  tool: z.literal(TAOLU_MIMIC_TOOL_NAME),
  metaVersion: z.literal(TAOLU_MIMIC_META_VERSION),
  latest: presentedRunSchema.nullable(),
  pending: z.number().int().nonnegative().max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()

/** The fold state of the `taoluMimic` unit, validated before it seeds a fold. */
export const projectionStateSchema = z.object({
  latest: runSchema.nullable(),
  pendingCallIds: z.array(z.string().max(WIRE_BOUNDS.cohortId)).max(WIRE_BOUNDS.pendingCallIds),
  settled: z.number().int().nonnegative(),
}).strict()
