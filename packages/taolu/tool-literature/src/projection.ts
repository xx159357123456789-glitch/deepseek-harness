/**
 * The `taoluLit` projection unit: a pure fold of the durable `tool/call` and
 * `tool/result` events of this capability's tool names into the value a client
 * reads for the three steps of one literature request.
 *
 * The value has one segment per step — the normalized draft, the expansion
 * plan, and the measured run — and each segment holds the most recent call of
 * its own tool. A session written before the three-step flow carries the
 * historical tool name instead; its calls fold into the run segment, so a cold
 * replay still reads a run record with every field it was written with.
 *
 * The call identity is the durable `ToolCallId`: a retry is a new call and
 * never rewrites a settled record, and a call whose result has not landed stays
 * visible as pending instead of disappearing. This unit adds no Session event
 * and changes no session format; it folds events the loop already writes, and
 * every argument it reads back comes from the event that carries it, so nothing
 * it serves needs a second state source.
 *
 * A reader distinguishes `running` from `interrupted`: a pending call is
 * `running` while the Session runs and `interrupted` once it does not. Only the
 * reader knows liveness, so this fold exposes the pending fact and
 * {@link taoluLitStatusOf} names the two interpretations in one place.
 * @module @deepseek-ai/dsh-tool-literature/projection
 */

import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import {
  TAOLU_LIT_DECOMPOSE_TOOL_NAME,
  TAOLU_LIT_EXPAND_TOOL_NAME,
  TAOLU_LIT_META_VERSION,
  TAOLU_LIT_TOOL_NAME,
  TAOLU_LIT_TOOL_NAMES,
  type TaoluLitToolName,
} from './constants.ts'
import type {
  TaoluLitDraftRecord,
  TaoluLitPlanRecord,
  TaoluLitPresentedStatus,
  TaoluLitProjectionState,
  TaoluLitRun,
  TaoluLitRunInput,
} from './types.ts'
import {
  litDraftMeta,
  litPlanMeta,
  litResultMeta,
  litStatusFromFailure,
} from './result.ts'
import {
  type TaoluLitDraftArgs,
  type TaoluLitPlanArgs,
  type TaoluLitPlanTerm,
  type TaoluLitRelation,
  projectionSchema,
  projectionStateSchema,
  WIRE_BOUNDS,
} from './wire.ts'

/** Every durable tool name this unit folds: the three steps, plus the historical one. */
type FoldedToolName = TaoluLitToolName | typeof TAOLU_LIT_TOOL_NAME

/** The empty fold state, and the state before any literature call. */
const EMPTY_STATE: TaoluLitProjectionState = { draft: null, plan: null, run: null, pendingCallIds: [], settled: 0 }

/** Whether one durable tool name belongs to this capability's fold. */
function isFoldedToolName(name: string): name is FoldedToolName {
  return name === TAOLU_LIT_TOOL_NAME || (TAOLU_LIT_TOOL_NAMES as readonly string[]).includes(name)
}

/**
 * The `taoluLit` unit registered on `ctx.sessionProjections`. Exported for the
 * projection spec, which drives it directly with durable event fixtures.
 *
 * `stateVersion` is 2 because the fold state gained the two drafting segments
 * and the run record gained the tool name that made it; a persisted row at
 * version 1 is discarded and the unit refolds the log, which is the cold replay
 * that reads historical sessions.
 */
export const taoluLitProjectionDefinition = {
  key: 'taoluLit',
  stateVersion: 2,
  stateSchema: projectionStateSchema,
  init: () => EMPTY_STATE,
  apply: (state, event) => fold(state, event),
  wire: {
    viewSchema: projectionSchema,
    view: state => ({
      metaVersion: TAOLU_LIT_META_VERSION,
      draft: state.draft,
      plan: state.plan,
      run: state.run,
      pending: state.pendingCallIds.length,
      settled: state.settled,
    }),
  },
} satisfies ProjectionDefinition<'taoluLit', TaoluLitProjectionState>

/**
 * Fold one committed Session event. Every event that is not one of this
 * capability's calls or results returns the same state reference, so the
 * registry's change feed does no work for unrelated traffic.
 * @param state - the state covering all prior events.
 * @param event - the next committed event.
 * @returns the next state, or `state` unchanged.
 */
function fold(state: TaoluLitProjectionState, event: SessionEvent): TaoluLitProjectionState {
  switch (event.type) {
    case 'tool/call':
      return applyCall(state, event)
    case 'tool/result':
      return applyResult(state, event)
    default:
      return state
  }
}

/** Fold one `tool/call` whose name is this capability's, into that step's segment. */
function applyCall(state: TaoluLitProjectionState, event: SessionEvent<'tool/call'>): TaoluLitProjectionState {
  const name = event.data.name
  if (!isFoldedToolName(name)) return state
  const callId = event.data.callId
  const pendingCallIds = state.pendingCallIds.includes(callId)
    ? state.pendingCallIds
    : [...state.pendingCallIds, callId].slice(-WIRE_BOUNDS.pendingCallIds)
  const started = { callId, status: 'running' as const, startedAt: event.time }
  switch (name) {
    case TAOLU_LIT_DECOMPOSE_TOOL_NAME:
      return { ...state, draft: { ...started, tool: name, input: readDraftArgs(event.data.arguments) }, pendingCallIds }
    case TAOLU_LIT_EXPAND_TOOL_NAME:
      return { ...state, plan: { ...started, tool: name, input: readPlanArgs(event.data.arguments) }, pendingCallIds }
    default:
      // The remaining names are the execution tool and the historical one, whose
      // call states the same input under a different field name.
      return { ...state, run: { ...started, tool: name, input: readRunArgs(name, event.data.arguments) }, pendingCallIds }
  }
}

/**
 * Fold one `tool/result` that settles a call this unit tracked.
 *
 * Any tracked call settles here: `A → B` calls whose results arrive in that
 * order must not leave `A` pending forever, so the callId leaves the pending
 * set and the settled count advances for every tracked result. Only the segment
 * that owns the callId is rewritten — an earlier call's result is a settled
 * fact about a superseded call, not the current segment.
 */
function applyResult(state: TaoluLitProjectionState, event: SessionEvent<'tool/result'>): TaoluLitProjectionState {
  const callId = event.data.message.content[0].toolCallId
  const tracked = state.pendingCallIds.includes(callId)
    || state.draft?.callId === callId
    || state.plan?.callId === callId
    || state.run?.callId === callId
  if (!tracked) return state
  return {
    draft: state.draft?.callId === callId ? settleDraft(state.draft, event) : state.draft,
    plan: state.plan?.callId === callId ? settlePlan(state.plan, event) : state.plan,
    run: state.run?.callId === callId ? settleRun(state.run, event) : state.run,
    pendingCallIds: state.pendingCallIds.filter(id => id !== callId),
    settled: state.settled + 1,
  }
}

/** Settle one drafting call from its durable result event. */
function settleDraft(record: TaoluLitDraftRecord, event: SessionEvent<'tool/result'>): TaoluLitDraftRecord {
  const completedAt = event.time
  const error = event.data.error
  if (event.data.message.content[0].isError === true) {
    const failure = litStatusFromFailure(error)
    return {
      callId: record.callId,
      tool: record.tool,
      input: record.input,
      startedAt: record.startedAt,
      status: failure.status,
      completedAt,
      // A refused argument settles without the tool's `meta`; its record names
      // the stable refusal code and the model-facing text that explains it.
      error: { name: error?.name, code: failure.code, message: readFailureText(event) },
    }
  }
  const meta = litDraftMeta(event.data.meta)
  if (meta === undefined) {
    return {
      callId: record.callId,
      tool: record.tool,
      input: record.input,
      startedAt: record.startedAt,
      status: 'failed',
      completedAt,
      error: { code: 'RESULT_UNREADABLE', message: 'the tool result carries no readable literature draft metadata' },
    }
  }
  return {
    callId: record.callId,
    tool: record.tool,
    input: record.input,
    startedAt: record.startedAt,
    status: 'completed',
    completedAt,
    draft: meta.draft,
  }
}

/** Settle one expansion call from its durable result event. */
function settlePlan(record: TaoluLitPlanRecord, event: SessionEvent<'tool/result'>): TaoluLitPlanRecord {
  const completedAt = event.time
  const error = event.data.error
  if (event.data.message.content[0].isError === true) {
    const failure = litStatusFromFailure(error)
    return {
      callId: record.callId,
      tool: record.tool,
      input: record.input,
      startedAt: record.startedAt,
      status: failure.status,
      completedAt,
      error: { name: error?.name, code: failure.code, message: readFailureText(event) },
    }
  }
  const meta = litPlanMeta(event.data.meta)
  if (meta === undefined) {
    return {
      callId: record.callId,
      tool: record.tool,
      input: record.input,
      startedAt: record.startedAt,
      status: 'failed',
      completedAt,
      error: { code: 'RESULT_UNREADABLE', message: 'the tool result carries no readable literature plan metadata' },
    }
  }
  return {
    callId: record.callId,
    tool: record.tool,
    input: record.input,
    startedAt: record.startedAt,
    status: 'completed',
    completedAt,
    plan: meta.plan,
  }
}

/** Settle one execution call from its durable result event. */
function settleRun(record: TaoluLitRun, event: SessionEvent<'tool/result'>): TaoluLitRun {
  const completedAt = event.time
  const error = event.data.error
  if (event.data.message.content[0].isError === true) {
    const failure = litStatusFromFailure(error)
    return {
      callId: record.callId,
      tool: record.tool,
      input: record.input,
      startedAt: record.startedAt,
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
  const meta = litResultMeta(event.data.meta)
  if (meta === undefined) {
    // A successful result this package did not project (another build, or a
    // foreign tool reusing the name): the record's identity is unknown, so the
    // projection reports an unreadable result rather than claiming a measurement.
    return {
      callId: record.callId,
      tool: record.tool,
      input: record.input,
      startedAt: record.startedAt,
      status: 'failed',
      completedAt,
      error: { code: 'RESULT_UNREADABLE', message: 'the tool result carries no readable literature projection metadata' },
    }
  }
  return {
    callId: record.callId,
    tool: record.tool,
    input: record.input,
    status: meta.status,
    startedAt: record.startedAt,
    completedAt,
    outcome: meta.outcome,
    topic: meta.topic,
    query: meta.query,
    volume: meta.volume,
    duplicateCheck: meta.duplicateCheck,
    topArticles: meta.topArticles,
    similarTopics: meta.similarTopics,
    source: meta.source,
    conclusion: meta.conclusion,
    limitations: meta.limitations,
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
 * The argument object of one durable `tool/call` argument string. Arguments are
 * stored exactly as the model produced them, so a payload that is not an object
 * reads as an empty one rather than throwing during a fold.
 * @param argumentsJson - the raw argument JSON string.
 * @returns the parsed argument object, or an empty one when the payload is unreadable.
 */
function readArguments(argumentsJson: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(argumentsJson)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {}
  } catch {
    // A truncated argument payload still names a durable call this unit tracks;
    // its identity and time matter more than its unparsable text.
    return {}
  }
}

/**
 * One bounded string field of an argument payload. A field that is not a string
 * reads as empty, and one longer than the protocol bound is read at that bound:
 * the fold records an argument it can serve rather than dropping the segment.
 * @param value - the raw field.
 * @param bound - the protocol bound on this field.
 * @returns the bounded text, or an empty string.
 */
function readString(value: unknown, bound: number): string {
  return typeof value === 'string' ? value.slice(0, bound) : ''
}

/**
 * A bounded array of bounded strings from an argument payload.
 * @param value - the raw field.
 * @param bound - the protocol bound on the array's length.
 * @param itemBound - the protocol bound on each entry.
 * @returns the retained strings, in input order.
 */
function readStringArray(value: unknown, bound: number, itemBound: number): string[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, bound)
    .filter((item): item is string => typeof item === 'string')
    .map(item => item.slice(0, itemBound))
}

/**
 * The operators one argument payload carried. A token that is not an operator
 * is dropped rather than recorded, because the record's relations are the
 * vocabulary the expression builder reads.
 * @param value - the raw `relations` field.
 * @returns the retained operators, in input order.
 */
function readRelations(value: unknown): TaoluLitRelation[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, WIRE_BOUNDS.terms)
    .filter((token): token is TaoluLitRelation => token === 'AND' || token === 'OR' || token === 'NOT')
}

/** One relayed term proposal read back from an argument payload. */
function readPlanTerm(value: unknown): TaoluLitPlanTerm {
  const raw = typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
  const proposal: TaoluLitPlanTerm = { text: readString(raw.text, WIRE_BOUNDS.term) }
  const translated = readString(raw.translated, WIRE_BOUNDS.term)
  if (translated !== '') proposal.translated = translated
  const synonyms = readStringArray(raw.synonyms, WIRE_BOUNDS.proposalTerms, WIRE_BOUNDS.term)
  if (synonyms.length > 0) proposal.synonyms = synonyms
  const meshTerms = readStringArray(raw.meshTerms, WIRE_BOUNDS.proposalTerms, WIRE_BOUNDS.term)
  if (meshTerms.length > 0) proposal.meshTerms = meshTerms
  return proposal
}

/**
 * The arguments one drafting call carried, read back from its durable
 * `tool/call` event.
 * @param argumentsJson - the raw argument JSON string.
 * @returns the call input, with every unreadable field empty.
 */
export function readDraftArgs(argumentsJson: string): TaoluLitDraftArgs {
  const raw = readArguments(argumentsJson)
  return {
    topic: readString(raw.topic, WIRE_BOUNDS.requestField),
    terms: readStringArray(raw.terms, WIRE_BOUNDS.terms, WIRE_BOUNDS.term),
    relations: readRelations(raw.relations),
  }
}

/**
 * The arguments one expansion call carried, read back from its durable
 * `tool/call` event.
 * @param argumentsJson - the raw argument JSON string.
 * @returns the call input, with every unreadable field empty.
 */
export function readPlanArgs(argumentsJson: string): TaoluLitPlanArgs {
  const raw = readArguments(argumentsJson)
  return {
    topic: readString(raw.topic, WIRE_BOUNDS.requestField),
    terms: Array.isArray(raw.terms) ? raw.terms.slice(0, WIRE_BOUNDS.terms).map(readPlanTerm) : [],
    relations: readRelations(raw.relations),
    omit: readStringArray(raw.omit, WIRE_BOUNDS.omitEntries, WIRE_BOUNDS.term),
  }
}

/**
 * The request field of one historical `tool/call` argument string. Arguments
 * are stored exactly as the model produced them, so an argument payload that is
 * not that tool's input reads as an empty request rather than throwing during a
 * fold.
 * @param argumentsJson - the raw argument JSON string.
 * @returns the request text, or an empty string when the payload does not carry one.
 */
export function readInputDiseaseOrTopic(argumentsJson: string): string {
  return readString(readArguments(argumentsJson).diseaseOrTopic, WIRE_BOUNDS.requestField)
}

/**
 * The arguments one execution call carried, read back from its durable
 * `tool/call` event.
 *
 * The historical tool name stated the topic under `diseaseOrTopic` and derived
 * its own expression, so its call reads back as that topic with no confirmed
 * expression and no seed term.
 * @param tool - the durable tool name the call carried.
 * @param argumentsJson - the raw argument JSON string.
 * @returns the call input, with every unreadable field empty.
 */
export function readRunArgs(tool: FoldedToolName, argumentsJson: string): TaoluLitRunInput {
  if (tool === TAOLU_LIT_TOOL_NAME) {
    return { topic: readInputDiseaseOrTopic(argumentsJson), query: '', primaryTerm: '' }
  }
  const raw = readArguments(argumentsJson)
  return {
    topic: readString(raw.topic, WIRE_BOUNDS.requestField),
    query: readString(raw.query, WIRE_BOUNDS.query),
    primaryTerm: readString(raw.primaryTerm, WIRE_BOUNDS.term),
  }
}

/**
 * The status a reader presents for one projected run.
 * @param run - the projected run, or `null` before any call.
 * @param sessionRunning - whether the Session is still running.
 * @returns the presented status, or `null` before any call.
 */
export function taoluLitStatusOf(run: TaoluLitRun | null, sessionRunning: boolean): TaoluLitPresentedStatus | null {
  if (run === null) return null
  if (run.status !== 'running') return run.status
  return sessionRunning ? 'running' : 'interrupted'
}
