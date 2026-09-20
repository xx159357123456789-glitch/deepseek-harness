/**
 * The `taoluMimic` projection unit: a pure fold of the durable `tool/call` and
 * `tool/result` events of one tool name into the value a client reads for the
 * MIMIC cohort-feasibility record.
 *
 * The run identity is the durable `ToolCallId`: a retry is a new call and
 * never rewrites a settled record, and a call whose result has not landed
 * stays visible as pending instead of disappearing. This unit adds no Session
 * event and changes no session format; it folds events the loop already
 * writes.
 *
 * A settled success whose `meta` is absent or unreadable folds to `legacy`
 * rather than to `failed`, because the record is a fact about a payload this
 * build cannot read — a result stored before the tool persisted one, or a
 * nested call, which never does — and not a run that failed.
 * @module @deepseek-ai/dsh-tool-mimic/projection
 */

import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import { MAX_CRITERIA_COUNT, TAOLU_MIMIC_META_VERSION, TAOLU_MIMIC_TOOL_NAME } from './constants.ts'
import type { TaoluMimicPresentedStatus, TaoluMimicProjectionState, TaoluMimicRun } from './types.ts'
import { mimicResultMeta } from './result.ts'
import { projectionSchema, projectionStateSchema, WIRE_BOUNDS } from './wire.ts'

/** The empty fold state, and the state before any MIMIC call. */
const EMPTY_STATE: TaoluMimicProjectionState = { latest: null, pendingCallIds: [], settled: 0 }

/**
 * The durable status of every failure this capability's own vocabulary can
 * produce, and of the two abort codes the tool registry substitutes for a
 * cancelled call.
 *
 * The mapping is total over {@link TaoluMimicErrorCode}, so adding a failure
 * code without deciding whether it means cancellation fails to compile. Only
 * cancellation maps to `cancelled`; every other failure is a `failed` run.
 */
const FAILURE_STATUS = {
  CANCELLED: 'cancelled',
  ABORTED: 'cancelled',
  ABORTED_BEFORE_DISPATCH: 'cancelled',
} as const

/**
 * The `taoluMimic` unit registered on `ctx.sessionProjections`. Exported for
 * the projection spec, which drives it directly with durable event fixtures.
 */
export const taoluMimicProjectionDefinition = {
  key: 'taoluMimic',
  stateVersion: 1,
  stateSchema: projectionStateSchema,
  init: () => EMPTY_STATE,
  apply: (state, event) => fold(state, event),
  wire: {
    viewSchema: projectionSchema,
    view: state => ({
      tool: TAOLU_MIMIC_TOOL_NAME,
      metaVersion: TAOLU_MIMIC_META_VERSION,
      latest: state.latest,
      pending: state.pendingCallIds.length,
      settled: state.settled,
    }),
  },
} satisfies ProjectionDefinition<'taoluMimic', TaoluMimicProjectionState>

/**
 * Fold one committed Session event. Every event that is not this tool's call
 * or result returns the same state reference, so the registry's change feed
 * does no work for unrelated traffic.
 * @param state - the state covering all prior events.
 * @param event - the next committed event.
 * @returns the next state, or `state` unchanged.
 */
function fold(state: TaoluMimicProjectionState, event: SessionEvent): TaoluMimicProjectionState {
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
function applyCall(state: TaoluMimicProjectionState, event: SessionEvent<'tool/call'>): TaoluMimicProjectionState {
  if (event.data.name !== TAOLU_MIMIC_TOOL_NAME) return state
  const callId = event.data.callId
  const run: TaoluMimicRun = {
    callId,
    input: readInputDefinition(event.data.arguments),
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
function applyResult(state: TaoluMimicProjectionState, event: SessionEvent<'tool/result'>): TaoluMimicProjectionState {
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
function settle(run: TaoluMimicRun, event: SessionEvent<'tool/result'>): TaoluMimicRun {
  const completedAt = event.time
  const error = event.data.error
  if (event.data.message.content[0].isError === true) {
    const failure = statusFromFailure(error)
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
  const meta = mimicResultMeta(event.data.meta)
  if (meta === undefined) {
    // A successful result this build cannot read: a record written before the
    // tool persisted an envelope, or a nested call, which never persists one.
    // The record keeps its identity and states the gap; it carries no error,
    // because the run itself did not fail.
    return {
      callId: run.callId,
      input: run.input,
      startedAt: run.startedAt,
      status: 'legacy',
      completedAt,
    }
  }
  return {
    callId: run.callId,
    input: run.input,
    status: meta.status === 'observed' ? 'completed' : 'unavailable',
    startedAt: run.startedAt,
    completedAt,
    result: meta,
  }
}

/**
 * The status a settled failure carries, read from its durable error identity.
 *
 * The registry replaces an aborted call's result wholesale, so a cancelled run
 * has no `meta` at all: its status is derivable only from the error code, and
 * this mapping is the one place that decision lives. An unknown code — one
 * written by a build this reader does not know — is a failure.
 * @param error - the durable `tool/result.error` identity, when the tool attached one.
 * @returns the settled status and the stable code to report.
 */
function statusFromFailure(error: { name: string; code: string } | undefined): {
  status: 'failed' | 'cancelled'
  code: string
} {
  const code: string = error?.code ?? 'TOOL_FAILED'
  const status = Object.hasOwn(FAILURE_STATUS, code) ? 'cancelled' as const : 'failed' as const
  return { status, code }
}

/** Model-facing failure text of one result event, flattened from its content blocks. */
function readFailureText(event: SessionEvent<'tool/result'>): string {
  return event.data.message.content[0].content
    .map(block => block.type === 'text' ? block.text : '')
    .join(' ')
    .trim()
}

/**
 * The cohort-definition identity of one durable `tool/call` argument string.
 * Arguments are stored exactly as the model produced them, so an argument
 * payload that is not the tool's input reads as an empty definition rather
 * than throwing during a fold.
 * @param argumentsJson - the raw argument JSON string.
 * @returns the definition's identity as supplied, blank when the payload does not carry one.
 */
export function readInputDefinition(argumentsJson: string): { cohortId: string; basePopulation: string; criteriaCount: number } {
  try {
    const parsed: unknown = JSON.parse(argumentsJson)
    if (typeof parsed !== 'object' || parsed === null) return { cohortId: '', basePopulation: '', criteriaCount: 0 }
    const record = parsed as { cohortId?: unknown; basePopulation?: unknown; criteria?: unknown }
    const criteria = Array.isArray(record.criteria) ? record.criteria.length : 0
    return {
      cohortId: typeof record.cohortId === 'string' ? record.cohortId : '',
      basePopulation: typeof record.basePopulation === 'string' ? record.basePopulation : '',
      criteriaCount: Math.min(criteria, MAX_CRITERIA_COUNT),
    }
  } catch {
    // A truncated argument payload still names a durable call this unit tracks;
    // its identity and time matter more than its unparsable text.
    return { cohortId: '', basePopulation: '', criteriaCount: 0 }
  }
}

/**
 * The status a reader presents for one projected run.
 * @param run - the projected run, or `null` before any call.
 * @param sessionRunning - whether the Session is still running.
 * @returns the presented status, or `null` before any call.
 */
export function taoluMimicStatusOf(run: TaoluMimicRun | null, sessionRunning: boolean): TaoluMimicPresentedStatus | null {
  if (run === null) return null
  if (run.status !== 'running') return run.status
  return sessionRunning ? 'running' : 'interrupted'
}
