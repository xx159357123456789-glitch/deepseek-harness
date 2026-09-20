/**
 * The `taoluGeoDatasets` projection unit: a pure fold of the durable
 * `tool/call` and `tool/result` events of one tool name into the value a client
 * reads for the Geo dataset search.
 *
 * The run identity is the durable `ToolCallId`: a retry is a new call and never
 * rewrites a settled record, and a call whose result has not landed stays
 * visible as pending instead of disappearing. This unit adds no Session event
 * and changes no session format; it folds events the loop already writes.
 *
 * The envelope's own status decides the run's: `no_match` is an answer a reader
 * presents as itself, never a failure, because it states a bounded fact about
 * the deployed index.
 * @module @deepseek-ai/dsh-tool-geo-datasets/projection
 */

import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import { TAOLU_GEO_DATASET_META_VERSION, TAOLU_GEO_DATASET_TOOL_NAME } from './constants.ts'
import type {
  TaoluGeoDatasetFilters,
  TaoluGeoDatasetPresentedStatus,
  TaoluGeoDatasetProjectionState,
  TaoluGeoDatasetRun,
} from './types.ts'
import { projectionSchema, projectionStateSchema, resultSchema, WIRE_BOUNDS } from './wire.ts'

/** The empty fold state, and the state before any search call. */
const EMPTY_STATE: TaoluGeoDatasetProjectionState = { latest: null, pendingCallIds: [], settled: 0 }

/**
 * The abort codes the tool registry substitutes for a cancelled call. Only
 * these settle as `cancelled`; every other failure code is a `failed` run.
 */
const CANCELLATION_CODES: readonly string[] = ['CANCELLED', 'ABORTED', 'ABORTED_BEFORE_DISPATCH']

/** The projection key this unit registers under. */
export const TAOLU_GEO_DATASET_PROJECTION_KEY = 'taoluGeoDatasets'

/**
 * The `taoluGeoDatasets` unit registered on `ctx.sessionProjections`. Exported
 * for the projection spec, which drives it directly with durable event
 * fixtures.
 */
export const taoluGeoDatasetProjectionDefinition = {
  key: TAOLU_GEO_DATASET_PROJECTION_KEY,
  stateVersion: 1,
  stateSchema: projectionStateSchema,
  init: () => EMPTY_STATE,
  apply: (state, event) => fold(state, event),
  wire: {
    viewSchema: projectionSchema,
    view: state => ({
      tool: TAOLU_GEO_DATASET_TOOL_NAME,
      metaVersion: TAOLU_GEO_DATASET_META_VERSION,
      latest: state.latest,
      pending: state.pendingCallIds.length,
      settled: state.settled,
    }),
  },
} satisfies ProjectionDefinition<typeof TAOLU_GEO_DATASET_PROJECTION_KEY, TaoluGeoDatasetProjectionState>

/**
 * Fold one committed Session event. Every event that is not this tool's call or
 * result returns the same state reference, so the registry's change feed does
 * no work for unrelated traffic.
 * @param state - the state covering all prior events.
 * @param event - the next committed event.
 * @returns the next state, or `state` unchanged.
 */
function fold(state: TaoluGeoDatasetProjectionState, event: SessionEvent): TaoluGeoDatasetProjectionState {
  switch (event.type) {
    case 'tool/call':
      return applyCall(state, event)
    case 'tool/result':
      return applyResult(state, event)
    default:
      return state
  }
}

/** Fold one `tool/call` whose name is this tool's. */
function applyCall(
  state: TaoluGeoDatasetProjectionState,
  event: SessionEvent<'tool/call'>,
): TaoluGeoDatasetProjectionState {
  if (event.data.name !== TAOLU_GEO_DATASET_TOOL_NAME) return state
  const callId = event.data.callId
  const run: TaoluGeoDatasetRun = {
    callId,
    input: readRunInput(event.data.arguments),
    status: 'running',
    startedAt: event.time,
  }
  const pendingCallIds = state.pendingCallIds.includes(callId)
    ? state.pendingCallIds
    : [...state.pendingCallIds, callId].slice(-WIRE_BOUNDS.pendingCallIds)
  return { latest: run, pendingCallIds, settled: state.settled }
}

/**
 * Fold one `tool/result` that settles a call this unit tracked.
 *
 * Any tracked call settles here: `A → B` calls whose results arrive in that
 * order must not leave `A` pending forever, so the callId leaves the pending
 * set and the settled count advances for every tracked result. Only the latest
 * call's result rewrites `latest` — an earlier call's result is a settled fact
 * about a superseded run, not the current record.
 */
function applyResult(
  state: TaoluGeoDatasetProjectionState,
  event: SessionEvent<'tool/result'>,
): TaoluGeoDatasetProjectionState {
  const callId = event.data.message.content[0].toolCallId
  const tracked = state.latest?.callId === callId || state.pendingCallIds.includes(callId)
  if (!tracked) return state
  const pendingCallIds = state.pendingCallIds.filter(id => id !== callId)
  const latest = state.latest
  if (latest?.callId !== callId) return { latest, pendingCallIds, settled: state.settled + 1 }
  return { latest: settle(latest, event), pendingCallIds, settled: state.settled + 1 }
}

/** Settle one run from its durable result event. */
function settle(run: TaoluGeoDatasetRun, event: SessionEvent<'tool/result'>): TaoluGeoDatasetRun {
  const completedAt = event.time
  const error = event.data.error
  if (event.data.message.content[0].isError === true) {
    const code: string = error?.code ?? 'TOOL_FAILED'
    return {
      callId: run.callId,
      input: run.input,
      startedAt: run.startedAt,
      status: CANCELLATION_CODES.includes(code) ? 'cancelled' : 'failed',
      completedAt,
      // A cancelled run settles without the tool's `meta`; its record names the
      // code the registry reported and the model-facing failure text.
      error: { name: error?.name, code, message: readFailureText(event) },
    }
  }
  const parsed = resultSchema.safeParse(event.data.meta)
  if (!parsed.success) {
    // A successful result this package did not project (another build, or a
    // foreign tool reusing the name): the record's identity is unknown, so the
    // projection reports an unreadable result rather than claiming a reading.
    return {
      callId: run.callId,
      input: run.input,
      startedAt: run.startedAt,
      status: 'failed',
      completedAt,
      error: { code: 'RESULT_UNREADABLE', message: 'the tool result carries no readable Geo dataset projection metadata' },
    }
  }
  return {
    callId: run.callId,
    input: run.input,
    status: parsed.data.status === 'matches' ? 'completed' : 'no_match',
    startedAt: run.startedAt,
    completedAt,
    result: parsed.data,
  }
}

/** Model-facing failure text of one result event, flattened from its content blocks. */
function readFailureText(event: SessionEvent<'tool/result'>): string {
  return event.data.message.content[0].content
    .map(block => block.type === 'text' ? block.text : '')
    .join(' ')
    .trim()
}

/**
 * The request of one durable `tool/call` argument string.
 *
 * Arguments are stored exactly as the model produced them, so an argument
 * payload that is not this tool's input reads as an empty request rather than
 * throwing during a fold.
 * @param argumentsJson - the raw argument JSON string.
 * @returns the terms as supplied and the filters that were present.
 */
export function readRunInput(argumentsJson: string): { diseaseTerms: string[]; filters: TaoluGeoDatasetFilters } {
  let parsed: unknown
  try {
    parsed = JSON.parse(argumentsJson)
  } catch {
    // A truncated argument payload still names a durable call this unit tracks;
    // its identity and time matter more than its unparsable text.
    return { diseaseTerms: [], filters: {} }
  }
  if (typeof parsed !== 'object' || parsed === null) return { diseaseTerms: [], filters: {} }
  const record = parsed as Record<string, unknown>
  const supplied = record.diseaseTerms
  const diseaseTerms = Array.isArray(supplied) ? supplied.filter(term => typeof term === 'string') : []
  const filters: TaoluGeoDatasetFilters = {}
  for (const field of ['species', 'tissueKeyword', 'seqType', 'seqTech', 'tumorType'] as const) {
    const value = record[field]
    if (typeof value === 'string') filters[field] = value
  }
  for (const field of ['hasClinical', 'hasPrognosis'] as const) {
    const value = record[field]
    if (typeof value === 'boolean') filters[field] = value
  }
  return { diseaseTerms, filters }
}

/**
 * The status a reader presents for one projected run.
 * @param run - the projected run, or `null` before any call.
 * @param sessionRunning - whether the Session is still running.
 * @returns the presented status, or `null` before any call.
 */
export function taoluGeoDatasetStatusOf(
  run: TaoluGeoDatasetRun | null,
  sessionRunning: boolean,
): TaoluGeoDatasetPresentedStatus | null {
  if (run === null) return null
  if (run.status !== 'running') return run.status
  return sessionRunning ? 'running' : 'interrupted'
}
