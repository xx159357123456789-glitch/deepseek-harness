/**
 * The `taoluFaers` projection unit: a pure fold of the durable `tool/call` and
 * `tool/result` events of one tool name into the value a client reads for the
 * FAERS signal-precheck record.
 *
 * The run identity is the durable `ToolCallId`: a retry is a new call and
 * never rewrites a settled record, and a call whose result has not landed
 * stays visible as pending instead of disappearing. This unit adds no Session
 * event and changes no session format; it folds events the loop already
 * writes. A settled record keeps its own `outcome`, so `no_match` — the
 * database was reached and matched nothing — stays distinct from a failure.
 * @module @deepseek-ai/dsh-tool-faers/projection
 */

import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import { FAERS_META_VERSION, FAERS_TOOL_NAME } from './constants.ts'
import type { TaoluFaersPresentedStatus, TaoluFaersProjectionState, TaoluFaersRun } from './types.ts'
import { faersFiltersSchema, faersResultMeta, projectionSchema, projectionStateSchema, WIRE_BOUNDS } from './wire.ts'

/** The empty fold state, and the state before any FAERS call. */
const EMPTY_STATE: TaoluFaersProjectionState = { latest: null, pendingCallIds: [], settled: 0 }

/**
 * The abort codes the tool registry substitutes for a cancelled call. Only
 * these settle as `cancelled`; every other failure code is a `failed` run.
 */
const CANCELLATION_CODES: readonly string[] = ['CANCELLED', 'ABORTED', 'ABORTED_BEFORE_DISPATCH']

/**
 * The `taoluFaers` unit registered on `ctx.sessionProjections`. Exported for
 * the projection spec, which drives it directly with durable event fixtures.
 */
export const taoluFaersProjectionDefinition = {
  key: 'taoluFaers',
  stateVersion: 1,
  stateSchema: projectionStateSchema,
  init: () => EMPTY_STATE,
  apply: (state, event) => fold(state, event),
  wire: {
    viewSchema: projectionSchema,
    view: state => ({
      tool: FAERS_TOOL_NAME,
      metaVersion: FAERS_META_VERSION,
      latest: state.latest,
      pending: state.pendingCallIds.length,
      settled: state.settled,
    }),
  },
} satisfies ProjectionDefinition<'taoluFaers', TaoluFaersProjectionState>

/**
 * Fold one committed Session event. Every event that is not this tool's call
 * or result returns the same state reference, so the registry's change feed
 * does no work for unrelated traffic.
 * @param state - the state covering all prior events.
 * @param event - the next committed event.
 * @returns the next state, or `state` unchanged.
 */
function fold(state: TaoluFaersProjectionState, event: SessionEvent): TaoluFaersProjectionState {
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
function applyCall(state: TaoluFaersProjectionState, event: SessionEvent<'tool/call'>): TaoluFaersProjectionState {
  if (event.data.name !== FAERS_TOOL_NAME) return state
  const callId = event.data.callId
  const run: TaoluFaersRun = {
    callId,
    input: readInputArguments(event.data.arguments),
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
function applyResult(state: TaoluFaersProjectionState, event: SessionEvent<'tool/result'>): TaoluFaersProjectionState {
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
function settle(run: TaoluFaersRun, event: SessionEvent<'tool/result'>): TaoluFaersRun {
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
  const record = faersResultMeta(event.data.meta)
  if (record === undefined) {
    // A successful result this package did not project (another build, or a
    // foreign tool reusing the name): the record's identity is unknown, so the
    // projection reports an unreadable result rather than claiming a reading.
    return {
      callId: run.callId,
      input: run.input,
      startedAt: run.startedAt,
      status: 'failed',
      completedAt,
      error: { code: 'RESULT_UNREADABLE', message: 'the tool result carries no readable FAERS projection metadata' },
    }
  }
  return {
    callId: run.callId,
    input: run.input,
    status: record.outcome === 'no_match' ? 'no_match' : 'completed',
    startedAt: run.startedAt,
    completedAt,
    result: record,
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
 * The request fields of one durable `tool/call` argument string. Arguments are
 * stored exactly as the model produced them, so an argument payload that is
 * not the tool's input reads as an empty request rather than throwing during a
 * fold.
 * @param argumentsJson - the raw argument JSON string.
 * @returns the mode, keyword, and any drug-mode filters as supplied, blank when the payload carries none.
 */
export function readInputArguments(argumentsJson: string): { mode: string; query: string; filters?: TaoluFaersRun['input']['filters'] } {
  try {
    const parsed: unknown = JSON.parse(argumentsJson)
    if (typeof parsed !== 'object' || parsed === null) return { mode: '', query: '' }
    const record = parsed as { mode?: unknown; query?: unknown; filters?: unknown }
    let filters: TaoluFaersRun['input']['filters']
    if (record.filters !== undefined && record.filters !== null) {
      // A foreign or malformed filters value reads as no filters, never as a fold failure.
      const parsedFilters = faersFiltersSchema.safeParse(record.filters)
      if (parsedFilters.success) filters = parsedFilters.data
    }
    return {
      mode: typeof record.mode === 'string' ? record.mode : '',
      query: typeof record.query === 'string' ? record.query : '',
      ...(filters === undefined ? {} : { filters }),
    }
  } catch {
    // A truncated argument payload still names a durable call this unit tracks;
    // its identity and time matter more than its unparsable text.
    return { mode: '', query: '' }
  }
}

/**
 * The status a reader presents for one projected run.
 * @param run - the projected run, or `null` before any call.
 * @param sessionRunning - whether the Session is still running.
 * @returns the presented status, or `null` before any call.
 */
export function taoluFaersStatusOf(run: TaoluFaersRun | null, sessionRunning: boolean): TaoluFaersPresentedStatus | null {
  if (run === null) return null
  if (run.status !== 'running') return run.status
  return sessionRunning ? 'running' : 'interrupted'
}
