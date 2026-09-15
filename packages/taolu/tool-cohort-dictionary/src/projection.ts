/**
 * The `taoluCohortDictionary` projection unit: a pure fold of the durable
 * `tool/call` and `tool/result` events of one tool name into the value a
 * client reads for the cohort dictionary search record.
 *
 * The run identity is the durable `ToolCallId`: a retry is a new call and never
 * rewrites a settled record, and a call whose result has not landed stays
 * visible as pending instead of disappearing. This unit adds no Session event
 * and changes no session format; it folds events the loop already writes.
 *
 * A reader distinguishes `running` from `interrupted`: a pending call is
 * `running` while the Session runs and `interrupted` once it does not. Only the
 * reader knows liveness, so this fold exposes the pending fact and
 * {@link taoluCohortStatusOf} names the two interpretations in one place.
 * @module @deepseek-ai/dsh-tool-cohort-dictionary/projection
 */

import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import { TAOLU_COHORT_META_VERSION, TAOLU_COHORT_TOOL_NAME } from './constants.ts'
import type { TaoluCohortPresentedStatus, TaoluCohortProjectionState, TaoluCohortRun } from './types.ts'
import { cohortResultMeta, cohortStatusFromFailure } from './result.ts'
import { projectionSchema, projectionStateSchema, WIRE_BOUNDS } from './wire.ts'

/** The empty fold state, and the state before any cohort dictionary call. */
const EMPTY_STATE: TaoluCohortProjectionState = { latest: null, pendingCallIds: [], settled: 0 }

/**
 * The `taoluCohortDictionary` unit registered on `ctx.sessionProjections`.
 * Exported for the projection spec, which drives it directly with durable
 * event fixtures.
 */
export const taoluCohortProjectionDefinition = {
  key: 'taoluCohortDictionary',
  stateVersion: 1,
  stateSchema: projectionStateSchema,
  init: () => EMPTY_STATE,
  apply: (state, event) => fold(state, event),
  wire: {
    viewSchema: projectionSchema,
    view: state => ({
      tool: TAOLU_COHORT_TOOL_NAME,
      metaVersion: TAOLU_COHORT_META_VERSION,
      latest: state.latest,
      pending: state.pendingCallIds.length,
      settled: state.settled,
    }),
  },
} satisfies ProjectionDefinition<'taoluCohortDictionary', TaoluCohortProjectionState>

/**
 * Fold one committed Session event. Every event that is not this tool's call
 * or result returns the same state reference, so the registry's change feed
 * does no work for unrelated traffic.
 * @param state - the state covering all prior events.
 * @param event - the next committed event.
 * @returns the next state, or `state` unchanged.
 */
function fold(state: TaoluCohortProjectionState, event: SessionEvent): TaoluCohortProjectionState {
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
function applyCall(state: TaoluCohortProjectionState, event: SessionEvent<'tool/call'>): TaoluCohortProjectionState {
  if (event.data.name !== TAOLU_COHORT_TOOL_NAME) return state
  const callId = event.data.callId
  const run: TaoluCohortRun = {
    callId,
    input: { keyword: readInputKeyword(event.data.arguments) },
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
 * set and the settled count advances for every tracked result. Only the latest
 * call's result rewrites `latest` — an earlier call's result is a settled fact
 * about a superseded run, not the current record.
 */
function applyResult(state: TaoluCohortProjectionState, event: SessionEvent<'tool/result'>): TaoluCohortProjectionState {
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
function settle(run: TaoluCohortRun, event: SessionEvent<'tool/result'>): TaoluCohortRun {
  const completedAt = event.time
  const error = event.data.error
  if (event.data.message.content[0].isError === true) {
    const failure = cohortStatusFromFailure(error)
    return {
      callId: run.callId,
      input: run.input,
      startedAt: run.startedAt,
      status: failure.status,
      completedAt,
      // A cancelled run settles without the tool's `meta`; its record names the
      // code the registry reported and the model-facing failure text.
      error: {
        name: error?.name,
        code: failure.code,
        message: readFailureText(event),
      },
    }
  }
  const meta = cohortResultMeta(event.data.meta)
  if (meta === undefined) {
    // A successful result this package did not project (another build, or a
    // foreign tool reusing the name): the record's identity is unknown, so the
    // projection reports an unreadable result rather than claiming evidence.
    return {
      callId: run.callId,
      input: run.input,
      startedAt: run.startedAt,
      status: 'failed',
      completedAt,
      error: { code: 'RESULT_UNREADABLE', message: 'the tool result carries no readable cohort dictionary projection metadata' },
    }
  }
  return {
    callId: run.callId,
    input: run.input,
    status: meta.status,
    startedAt: run.startedAt,
    completedAt,
    conclusion: meta.conclusion,
    limitations: meta.limitations,
    ...meta.hits === undefined ? {} : { hits: meta.hits },
    sources: meta.sources,
    totalMatches: meta.totalMatches,
    truncated: meta.truncated,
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
 * The keyword of one durable `tool/call` argument string. Arguments are
 * stored exactly as the model produced them, so an argument payload that is
 * not the tool's input reads as an empty keyword rather than throwing during
 * a fold.
 * @param argumentsJson - the raw argument JSON string.
 * @returns the keyword, or an empty string when the payload does not carry one.
 */
export function readInputKeyword(argumentsJson: string): string {
  try {
    const parsed: unknown = JSON.parse(argumentsJson)
    if (typeof parsed !== 'object' || parsed === null) return ''
    const value = (parsed as { keyword?: unknown }).keyword
    return typeof value === 'string' ? value : ''
  } catch {
    // A truncated argument payload still names a durable call this unit tracks;
    // its identity and time matter more than its unparsable text.
    return ''
  }
}

/**
 * The status a reader presents for one projected run.
 * @param run - the projected run, or `null` before any call.
 * @param sessionRunning - whether the Session is still running.
 * @returns the presented status, or `null` before any call.
 */
export function taoluCohortStatusOf(run: TaoluCohortRun | null, sessionRunning: boolean): TaoluCohortPresentedStatus | null {
  if (run === null) return null
  if (run.status !== 'running') return run.status
  return sessionRunning ? 'running' : 'interrupted'
}
