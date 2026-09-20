/**
 * The `taoluMr` projection unit: a pure fold of the durable `tool/call` and
 * `tool/result` events of one tool name into the value a client reads for the
 * MR candidate-outcome search.
 *
 * The run identity is the durable `ToolCallId`: a retry is a new call and
 * never rewrites a settled record, and a call whose result has not landed
 * stays visible as pending instead of disappearing. This unit adds no Session
 * event and changes no session format; it folds events the loop already
 * writes.
 *
 * The envelope's own status decides the run's: `no_match` and
 * `need_english_query` are answers a reader presents as themselves, never as
 * failures, because each states a bounded fact about the configured catalogs.
 * @module @deepseek-ai/dsh-tool-mr/projection
 */

import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import { TAOLU_MR_META_VERSION, TAOLU_MR_TOOL_NAME } from './constants.ts'
import type { TaoluMrPresentedStatus, TaoluMrProjectionState, TaoluMrRun } from './types.ts'
import { projectionSchema, projectionStateSchema, resultSchema, WIRE_BOUNDS } from './wire.ts'

/** The empty fold state, and the state before any MR call. */
const EMPTY_STATE: TaoluMrProjectionState = { latest: null, pendingCallIds: [], settled: 0 }

/**
 * The abort codes the tool registry substitutes for a cancelled call. Only
 * these settle as `cancelled`; every other failure code is a `failed` run.
 */
const CANCELLATION_CODES: readonly string[] = ['CANCELLED', 'ABORTED', 'ABORTED_BEFORE_DISPATCH']

/**
 * The `taoluMr` unit registered on `ctx.sessionProjections`. Exported for the
 * projection spec, which drives it directly with durable event fixtures.
 */
export const taoluMrProjectionDefinition = {
  key: 'taoluMr',
  stateVersion: 1,
  stateSchema: projectionStateSchema,
  init: () => EMPTY_STATE,
  apply: (state, event) => fold(state, event),
  wire: {
    viewSchema: projectionSchema,
    view: state => ({
      tool: TAOLU_MR_TOOL_NAME,
      metaVersion: TAOLU_MR_META_VERSION,
      latest: state.latest,
      pending: state.pendingCallIds.length,
      settled: state.settled,
    }),
  },
} satisfies ProjectionDefinition<'taoluMr', TaoluMrProjectionState>

/**
 * Fold one committed Session event. Every event that is not this tool's call
 * or result returns the same state reference, so the registry's change feed
 * does no work for unrelated traffic.
 * @param state - the state covering all prior events.
 * @param event - the next committed event.
 * @returns the next state, or `state` unchanged.
 */
function fold(state: TaoluMrProjectionState, event: SessionEvent): TaoluMrProjectionState {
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
function applyCall(state: TaoluMrProjectionState, event: SessionEvent<'tool/call'>): TaoluMrProjectionState {
  if (event.data.name !== TAOLU_MR_TOOL_NAME) return state
  const callId = event.data.callId
  const run: TaoluMrRun = {
    callId,
    input: readInputQuery(event.data.arguments),
    status: 'running',
    startedAt: event.time,
  }
  const pending = state.pendingCallIds.includes(callId)
    ? state.pendingCallIds
    : [...state.pendingCallIds, callId].slice(-WIRE_BOUNDS.pendingCallIds)
  return { latest: run, pendingCallIds: pending, settled: state.settled }
}

/**
 * Fold one `tool/result` that settles a call this unit tracked.
 *
 * Any tracked call settles here: `A → B` calls whose results arrive in that
 * order must not leave `A` pending forever, so the callId leaves the pending
 * set and the settled count advances for every tracked result. Only the
 * latest call's result rewrites `latest` — an earlier call's result is a
 * settled fact about a superseded run, not the current record.
 */
function applyResult(state: TaoluMrProjectionState, event: SessionEvent<'tool/result'>): TaoluMrProjectionState {
  const callId = event.data.message.content[0].toolCallId
  const tracked = state.latest?.callId === callId || state.pendingCallIds.includes(callId)
  if (!tracked) return state
  const pendingCallIds = state.pendingCallIds.filter(id => id !== callId)
  const latest = state.latest
  // A tracked call this fold is not showing as `latest` settles as history: its
  // pending entry leaves and the count advances, while the shown record stays
  // because a later call owns it.
  if (latest?.callId !== callId) return { latest, pendingCallIds, settled: state.settled + 1 }
  return { latest: settle(latest, event), pendingCallIds, settled: state.settled + 1 }
}

/** Settle one run from its durable result event. */
function settle(run: TaoluMrRun, event: SessionEvent<'tool/result'>): TaoluMrRun {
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
  const result = parsed.success ? parsed.data : undefined
  if (result === undefined) {
    // A successful result this package did not project (another build, or a
    // foreign tool reusing the name): the record's identity is unknown, so the
    // projection reports an unreadable result rather than claiming a reading.
    return {
      callId: run.callId,
      input: run.input,
      startedAt: run.startedAt,
      status: 'failed',
      completedAt,
      error: { code: 'RESULT_UNREADABLE', message: 'the tool result carries no readable MR projection metadata' },
    }
  }
  return {
    callId: run.callId,
    input: run.input,
    status: mrStatusOf(result.status),
    startedAt: run.startedAt,
    completedAt,
    result,
  }
}

/**
 * The durable status one envelope status folds to.
 *
 * A catalog summary and a search that matched are both completed readings;
 * `no_match` and `need_english_query` keep their own names because each states
 * a different bounded fact a reader must not read as the other.
 * @param status - the settled envelope's own status.
 * @returns the durable status of the run.
 */
function mrStatusOf(status: 'catalog_summary' | 'matches' | 'no_match' | 'need_english_query'): 'completed' | 'no_match' | 'need_english_query' {
  switch (status) {
    case 'catalog_summary':
    case 'matches':
      return 'completed'
    case 'no_match':
      return 'no_match'
    case 'need_english_query':
      return 'need_english_query'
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
 * The query of one durable `tool/call` argument string.
 *
 * Arguments are stored exactly as the model produced them, so an argument
 * payload that is not the tool's input reads as an empty query rather than
 * throwing during a fold. An absent query is the catalog-summary call, which
 * is a legitimate request and not a missing field.
 * @param argumentsJson - the raw argument JSON string.
 * @returns the query as supplied, blank when the payload does not carry one.
 */
export function readInputQuery(argumentsJson: string): { query: string } {
  try {
    const parsed: unknown = JSON.parse(argumentsJson)
    if (typeof parsed !== 'object' || parsed === null) return { query: '' }
    const record = parsed as { query?: unknown }
    return { query: typeof record.query === 'string' ? record.query : '' }
  } catch {
    // A truncated argument payload still names a durable call this unit tracks;
    // its identity and time matter more than its unparsable text.
    return { query: '' }
  }
}

/**
 * The status a reader presents for one projected run.
 * @param run - the projected run, or `null` before any call.
 * @param sessionRunning - whether the Session is still running.
 * @returns the presented status, or `null` before any call.
 */
export function taoluMrStatusOf(run: TaoluMrRun | null, sessionRunning: boolean): TaoluMrPresentedStatus | null {
  if (run === null) return null
  if (run.status !== 'running') return run.status
  return sessionRunning ? 'running' : 'interrupted'
}
