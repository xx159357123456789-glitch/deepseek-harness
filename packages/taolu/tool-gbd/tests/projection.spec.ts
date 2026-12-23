/**
 * The `taoluGbd` projection unit: the fold correlates a durable `tool/call`
 * with its `tool/result` by `callId`, keeps a call without a result visible as
 * pending, and removes a tracked call from that set the moment its result
 * lands. The unit is registered here directly, so the spec covers the fold and
 * the wire value without composing the package's service injections.
 */

import { provenance } from './fixtures/provenance.ts'
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { taoluGbdProjectionDefinition, taoluGbdStatusOf, readInputDiseaseOrTopic } from '../src/projection.ts'
import { gbdMetaFromValue } from '../src/result.ts'
import type { TaoluGbdProjectionState, TaoluGbdResult } from '../src/types.ts'

const DEFINITION = taoluGbdProjectionDefinition
/** Tool name the fold watches; the same identity the tool registers. */
const TOOL_NAME = 'taolu_gbd_feasibility'

/** A settled result envelope as the tool would persist it. */
function envelope(overrides: Partial<TaoluGbdResult> = {}): TaoluGbdResult {
  return {
    status: 'no_match',
    metaVersion: 1,
    tool: TOOL_NAME,
    provenance,
    conclusion: 'no match',
    limitations: ['configured workbook only'],
    readingScope: 'none',
    ...overrides,
  }
}

/**
 * The lossless JSON view of one envelope, as a durable event carries it.
 *
 * The enveloping step drops every field the run left absent, so the value that
 * reaches the durable event is the one a session log holds, and the reader's
 * own lossless-JSON check confirms it.
 * @param value - the settled envelope.
 * @returns the metadata payload, verified as lossless JSON.
 */
function meta(value: TaoluGbdResult): JsonValue {
  const payload = Object.fromEntries(Object.entries(gbdMetaFromValue(value)).filter(([, field]) => field !== undefined))
  if (!isJsonValue(payload)) throw new Error('the GBD metadata payload is not lossless JSON')
  return payload as JsonValue
}

/** One `tool/call` event for the GBD tool. */
function callEvent(seq: number, callId: string, args = '{"diseaseOrTopic":"Tuberculosis"}') {
  return { type: 'tool/call', seq, time: 1000 + seq, data: { turn: 1, step: 1, callId: ToolCallId(callId), name: TOOL_NAME, arguments: args } }
}

/** One successful `tool/result` event correlated to a call. */
function resultEvent(seq: number, callId: string, value: TaoluGbdResult) {
  return {
    type: 'tool/result',
    seq,
    time: 2000 + seq,
    data: {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId(callId), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: meta(value),
    },
  }
}

/** One failed `tool/result` event carrying a durable error identity. */
function failureEvent(seq: number, callId: string, code: string, text = `Failure: ${code}`) {
  return {
    type: 'tool/result',
    seq,
    time: 3000 + seq,
    data: {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId(callId), content: [{ type: 'text', text }], isError: true }),
      error: { name: 'TaoluGbdError', code },
    },
  }
}

/** One `tool/result` for a call this unit never tracked. */
function unrelatedResultEvent(seq: number, callId: string) {
  return {
    type: 'tool/result',
    seq,
    time: 4000 + seq,
    data: {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId(callId), content: [{ type: 'text', text: 'other' }], isError: false }),
    },
  }
}

/** Every scripted event shape this spec folds. */
type ScriptedEvent =
  | ReturnType<typeof callEvent>
  | ReturnType<typeof resultEvent>
  | ReturnType<typeof failureEvent>
  | ReturnType<typeof unrelatedResultEvent>

/** One event shaped well enough for the unit's fold. */
function asEvent(event: ScriptedEvent): SessionEvent {
  return event as unknown as SessionEvent
}

/** Fold a scripted event list through the unit as the registry would. */
function fold(events: readonly ScriptedEvent[]): TaoluGbdProjectionState {
  // init takes no arguments: the unit's state is independent of Session metadata.
  let state = DEFINITION.init()
  for (const event of events) state = DEFINITION.apply(state, asEvent(event))
  return state
}

describe('taoluGbd projection unit', () => {
  // The projection unit alone: mounting the package plugin would wait on its
  // service injections, and this spec covers the fold and the wire value.
  it('serves the latest settled call through the composed registry', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    ctx.sessionProjections.register(DEFINITION)
    const session = ctx.sessions.create(SessionId('gbd'))
    // The call's own event carries the seq the result must cite; a folded
    // `session.seq` read would be the NEXT seq, which provenance rejects.
    const call = session.append('tool/call', { turn: 1, step: 1, callId: ToolCallId('c1'), name: TOOL_NAME, arguments: '{"diseaseOrTopic":"Tuberculosis"}' })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: meta(envelope()),
    }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
    const value = ctx.sessionProjections.snapshot(session).values.taoluGbd
    expect(value?.tool).toBe(TOOL_NAME)
    expect(value?.latest?.callId).toBe('c1')
    expect(value?.latest?.status).toBe('no_match')
    expect(value?.pending).toBe(0)
    expect(value?.settled).toBe(1)
    await ctx.fiber.dispose()
  })

  it('unregisters the key when its registration is disposed', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    const dispose = ctx.sessionProjections.register(DEFINITION)
    const session = ctx.sessions.create(SessionId('removed'))
    expect(ctx.sessionProjections.snapshot(session).values.taoluGbd).toBeDefined()
    dispose()
    expect(ctx.sessionProjections.snapshot(session).values.taoluGbd).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('correlates a result with its call and keeps an unrelated tool out', () => {
    const state = fold([
      callEvent(1, 'c1'),
      unrelatedResultEvent(2, 'other'),
    ])
    expect(state.latest?.callId).toBe('c1')
    expect(state.latest?.status).toBe('running')
    expect(state.pendingCallIds).toEqual(['c1'])
    expect(state.settled).toBe(0)
  })

  it('settles a superseded call when a later call is the latest one', () => {
    const state = fold([
      callEvent(0, 'A'),
      callEvent(1, 'B'),
      resultEvent(2, 'A', envelope({ conclusion: 'A settled' })),
    ])
    // A leaves the pending set and counts as settled; the latest record is B.
    expect(state.pendingCallIds).toEqual(['B'])
    expect(state.settled).toBe(1)
    expect(state.latest?.callId).toBe('B')
    expect(state.latest?.status).toBe('running')

    const afterB = fold([
      callEvent(0, 'A'),
      callEvent(1, 'B'),
      resultEvent(2, 'A', envelope()),
      resultEvent(3, 'B', envelope({ status: 'conditional', conclusion: 'B settled' })),
    ])
    expect(afterB.pendingCallIds).toEqual([])
    expect(afterB.settled).toBe(2)
    expect(afterB.latest?.callId).toBe('B')
    expect(afterB.latest?.conclusion).toBe('B settled')
    expect(afterB.latest?.status).toBe('conditional')
  })

  it('maps a cancelled and a failed durable error to their statuses', () => {
    const cancelled = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'ABORTED', 'Error: tool call aborted')])
    expect(cancelled.latest?.status).toBe('cancelled')
    expect(cancelled.latest?.error?.code).toBe('ABORTED')
    expect(cancelled.pendingCallIds).toEqual([])
    expect(cancelled.settled).toBe(1)

    const registryCancelled = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'ABORTED_BEFORE_DISPATCH')])
    expect(registryCancelled.latest?.status).toBe('cancelled')

    const ownCancelled = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'CANCELLED')])
    expect(ownCancelled.latest?.status).toBe('cancelled')

    const failed = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'PUBMED_UNAVAILABLE', 'PubMed down')])
    expect(failed.latest?.status).toBe('failed')
    expect(failed.latest?.error?.message).toBe('PubMed down')

    const unknown = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'SOMETHING_ELSE')])
    expect(unknown.latest?.status).toBe('failed')
    expect(unknown.latest?.error?.code).toBe('SOMETHING_ELSE')
  })

  it('reports a successful result without readable metadata as unreadable, never completed', () => {
    const state = fold([
      callEvent(0, 'c1'),
      unrelatedResultEvent(1, 'c1'),
    ])
    expect(state.latest?.status).toBe('failed')
    expect(state.latest?.error?.code).toBe('RESULT_UNREADABLE')
  })

  it('leaves the previous terminal record untouched for an untracked result', () => {
    const state = fold([
      callEvent(0, 'c1'),
      resultEvent(1, 'c1', envelope({ status: 'completed', conclusion: 'done' })),
      unrelatedResultEvent(9, 'stale'),
    ])
    expect(state.latest?.callId).toBe('c1')
    expect(state.latest?.status).toBe('completed')
    expect(state.settled).toBe(1)
  })

  it('presents a pending call as running while the Session runs and interrupted after it does not', () => {
    const state = fold([callEvent(0, 'c1')])
    expect(taoluGbdStatusOf(state.latest, true)).toBe('running')
    expect(taoluGbdStatusOf(state.latest, false)).toBe('interrupted')
    const settled = fold([callEvent(0, 'c1'), resultEvent(1, 'c1', envelope({ status: 'completed' }))])
    expect(taoluGbdStatusOf(settled.latest, false)).toBe('completed')
    expect(taoluGbdStatusOf(null, true)).toBeNull()
  })

  it('reads the request field from a durable argument string, tolerating a truncated one', () => {
    expect(readInputDiseaseOrTopic('{"diseaseOrTopic":"HIV/AIDS"}')).toBe('HIV/AIDS')
    expect(readInputDiseaseOrTopic('{"diseaseOrTopic":42}')).toBe('')
    expect(readInputDiseaseOrTopic('{"diseaseOrTopic"')).toBe('')
    expect(readInputDiseaseOrTopic('null')).toBe('')
  })
})
