/**
 * The `taoluTcga` projection unit: a pure fold of the durable `tool/call` and
 * `tool/result` events of one tool name into the value a client reads for the
 * TCGA availability record.
 *
 * The run identity is the durable `ToolCallId`: a retry is a new call and
 * never rewrites a settled record, and a call whose result has not landed
 * stays visible as pending instead of disappearing. This unit adds no Session
 * event and changes no session format; it folds events the loop already
 * writes. A thrown failure keeps its stable code on the run, so a
 * `SOURCE_MISSING` a client renders never has to be re-derived from prose.
 * @module @deepseek-ai/dsh-tool-tcga/projection
 */

import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import { TAOLU_TCGA_META_VERSION, TAOLU_TCGA_TOOL_NAME } from './constants.ts'
import type { TaoluTcgaPresentedStatus, TaoluTcgaProjectionState, TaoluTcgaRun } from './types.ts'
import { tcgaResultMeta, tcgaStatusFromFailure, tcgaStatusFromOutcome } from './result.ts'
import { projectionSchema, projectionStateSchema, WIRE_BOUNDS } from './wire.ts'

/** The empty fold state, and the state before any TCGA call. */
const EMPTY_STATE: TaoluTcgaProjectionState = { latest: null, pendingCallIds: [], settled: 0 }

/**
 * The `taoluTcga` unit registered on `ctx.sessionProjections`. Exported for the
 * projection spec, which drives it directly with durable event fixtures.
 */
export const taoluTcgaProjectionDefinition = {
  key: 'taoluTcga',
  stateVersion: 1,
  stateSchema: projectionStateSchema,
  init: () => EMPTY_STATE,
  apply: (state, event) => fold(state, event),
  wire: {
    viewSchema: projectionSchema,
    view: state => ({
      tool: TAOLU_TCGA_TOOL_NAME,
      metaVersion: TAOLU_TCGA_META_VERSION,
      latest: state.latest,
      pending: state.pendingCallIds.length,
      settled: state.settled,
    }),
  },
} satisfies ProjectionDefinition<'taoluTcga', TaoluTcgaProjectionState>

/**
 * Fold one committed Session event. Every event that is not this tool's call
 * or result returns the same state reference, so the registry's change feed
 * does no work for unrelated traffic.
 * @param state - the state covering all prior events.
 * @param event - the next committed event.
 * @returns the next state, or `state` unchanged.
 */
function fold(state: TaoluTcgaProjectionState, event: SessionEvent): TaoluTcgaProjectionState {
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
function applyCall(state: TaoluTcgaProjectionState, event: SessionEvent<'tool/call'>): TaoluTcgaProjectionState {
  if (event.data.name !== TAOLU_TCGA_TOOL_NAME) return state
  const callId = event.data.callId
  const run: TaoluTcgaRun = {
    callId,
    input: readInputTopic(event.data.arguments),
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
function applyResult(state: TaoluTcgaProjectionState, event: SessionEvent<'tool/result'>): TaoluTcgaProjectionState {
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
function settle(run: TaoluTcgaRun, event: SessionEvent<'tool/result'>): TaoluTcgaRun {
  const completedAt = event.time
  const error = event.data.error
  if (event.data.message.content[0].isError === true) {
    const failure = tcgaStatusFromFailure(error)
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
  const meta = tcgaResultMeta(event.data.meta)
  if (meta === undefined) {
    // A successful result this package did not project (another build, or a
    // foreign tool reusing the name): the record's identity is unknown, so the
    // projection reports an unreadable result rather than claiming a measurement.
    return {
      callId: run.callId,
      input: run.input,
      startedAt: run.startedAt,
      status: 'failed',
      completedAt,
      error: { code: 'RESULT_UNREADABLE', message: 'the tool result carries no readable TCGA projection metadata' },
    }
  }
  return {
    callId: run.callId,
    input: run.input,
    status: tcgaStatusFromOutcome(meta.status),
    startedAt: run.startedAt,
    completedAt,
    outcome: meta.status,
    result: meta,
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
 * The topic of one durable `tool/call` argument string. Arguments are stored
 * exactly as the model produced them, so an argument payload that is not the
 * tool's input reads as an empty request rather than throwing during a fold.
 * @param argumentsJson - the raw argument JSON string.
 * @returns the topic as supplied, blank when the payload does not carry one.
 */
export function readInputTopic(argumentsJson: string): { topic: string } {
  try {
    const parsed: unknown = JSON.parse(argumentsJson)
    if (typeof parsed !== 'object' || parsed === null) return { topic: '' }
    const record = parsed as { topic?: unknown }
    return {
      topic: typeof record.topic === 'string' ? record.topic : '',
    }
  } catch {
    // A truncated argument payload still names a durable call this unit tracks;
    // its identity and time matter more than its unparsable text.
    return { topic: '' }
  }
}

/**
 * The status a reader presents for one projected run.
 * @param run - the projected run, or `null` before any call.
 * @param sessionRunning - whether the Session is still running.
 * @returns the presented status, or `null` before any call.
 */
export function taoluTcgaStatusOf(run: TaoluTcgaRun | null, sessionRunning: boolean): TaoluTcgaPresentedStatus | null {
  if (run === null) return null
  if (run.status !== 'running') return run.status
  return sessionRunning ? 'running' : 'interrupted'
}
