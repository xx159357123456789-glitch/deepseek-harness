/**
 * The `taoluQa` projection unit: the fold correlates a durable `tool/call` with
 * its `tool/result` by `callId` across all four of this package's tool names,
 * keeps a call without a result visible as pending, and removes a tracked call
 * from that set the moment its result lands. The unit is registered here
 * directly, so the spec covers the fold and the wire value without composing
 * the package's service injections.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { readInputText, taoluQaProjectionDefinition, taoluQaStatusOf } from '../src/projection.ts'
import { qaMetaFromValue } from '../src/result.ts'
import { recordSchema, WIRE_BOUNDS, type TaoluQaRecord } from '../src/wire.ts'
import type { TaoluQaProjectionState } from '../src/types.ts'

const DEFINITION = taoluQaProjectionDefinition
/** Tool name the fold watches, and the identity the tool registers. */
const TOOL_NAME = 'qa_answer'
/** The second tool name the same fold watches. */
const TRIAGE_TOOL_NAME = 'qa_triage'

/** One settled answer record as the tool would persist it. */
function envelope(overrides: Record<string, unknown> = {}): TaoluQaRecord {
  return recordSchema.parse({
    tool: TOOL_NAME,
    metaVersion: 1,
    engine: 'local',
    conclusion: 'read 0 question(s)',
    limitations: ['local rule path'],
    stats: { total: 0, answered: 0, routed: 0, byType: {} },
    items: [],
    itemsTruncated: false,
    fieldsTruncated: false,
    ...overrides,
  })
}

/**
 * The lossless JSON view of one envelope, as a durable event carries it.
 * @param value - the settled envelope.
 * @returns the metadata payload, verified as lossless JSON.
 */
function meta(value: TaoluQaRecord): JsonValue {
  const payload = qaMetaFromValue(value)
  if (!isJsonValue(payload)) throw new Error('the qa metadata payload is not lossless JSON')
  return payload as JsonValue
}

/** One `tool/call` event. */
function callEvent(seq: number, callId: string, name = TOOL_NAME, args = '{"text":"暴露变量的界定"}') {
  return { type: 'tool/call', seq, time: 1000 + seq, data: { turn: 1, step: 1, callId: ToolCallId(callId), name, arguments: args } }
}

/** One successful `tool/result` event correlated to a call. */
function resultEvent(seq: number, callId: string, value: TaoluQaRecord) {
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
function failureEvent(seq: number, callId: string, code: string, text = `Failure: ${code}`, named = true) {
  return {
    type: 'tool/result',
    seq,
    time: 3000 + seq,
    data: {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId(callId), content: [{ type: 'text', text }], isError: true }),
      error: named ? { name: 'TaoluQaError', code } : { code },
    },
  }
}

/** One failed `tool/result` whose message carries a block that is not text. */
function failureWithBinaryBlockEvent(seq: number, callId: string, code: string) {
  return {
    type: 'tool/result',
    seq,
    time: 5000 + seq,
    data: {
      turn: 1,
      step: 1,
      // The projection flattens whatever the registry recorded, so a block it
      // cannot read contributes nothing rather than throwing mid-fold.
      message: { content: [{ toolCallId: callId, isError: true, content: [{ type: 'image', mimeType: 'image/png', data: 'AA==' }] }] },
      error: { name: 'TaoluQaError', code },
    },
  }
}

/** One committed event of a type this unit does not fold. */
function otherEvent(seq: number) {
  return { type: 'turn/start', seq, time: 6000 + seq, data: { turn: 1 } }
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
  | ReturnType<typeof failureWithBinaryBlockEvent>
  | ReturnType<typeof unrelatedResultEvent>
  | ReturnType<typeof otherEvent>

/**
 * One event shaped well enough for the unit's fold.
 * @param event - the scripted event.
 * @returns the durable event the registry would hand the fold.
 */
function asEvent(event: ScriptedEvent): SessionEvent {
  return event as unknown as SessionEvent
}

/**
 * Fold a scripted event list through the unit as the registry would.
 * @param events - the durable events to fold, in commit order.
 * @returns the resulting fold state.
 */
function fold(events: readonly ScriptedEvent[]): TaoluQaProjectionState {
  // init takes no arguments: the unit's state is independent of Session metadata.
  let state = DEFINITION.init()
  for (const event of events) state = DEFINITION.apply(state, asEvent(event))
  return state
}

describe('taoluQa projection unit', () => {
  // The projection unit alone: mounting the package plugin would wait on its
  // service injections, and this spec covers the fold and the wire value.
  it('serves the latest settled call through the composed registry', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    ctx.sessionProjections.register(DEFINITION)
    const session = ctx.sessions.create(SessionId('qa'))
    // The call's own event carries the seq the result must cite; a folded
    // `session.seq` read would be the NEXT seq, which provenance rejects.
    const call = session.append('tool/call', { turn: 1, step: 1, callId: ToolCallId('c1'), name: TOOL_NAME, arguments: '{"text":"暴露变量的界定"}' })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: meta(envelope()),
    }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
    const value = ctx.sessionProjections.snapshot(session).values.taoluQa
    expect(value?.metaVersion).toBe(1)
    expect(value?.latest?.callId).toBe('c1')
    expect(value?.latest?.status).toBe('completed')
    expect(value?.latest?.record?.tool).toBe(TOOL_NAME)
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
    expect(ctx.sessionProjections.snapshot(session).values.taoluQa).toBeDefined()
    dispose()
    expect(ctx.sessionProjections.snapshot(session).values.taoluQa).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('correlates a result with its call and keeps an unrelated tool out', () => {
    const state = fold([
      callEvent(1, 'c1'),
      unrelatedResultEvent(2, 'other'),
    ])
    expect(state.latest?.callId).toBe('c1')
    expect(state.latest?.status).toBe('running')
    expect(state.latest?.input.text).toBe('暴露变量的界定')
    expect(state.pendingCallIds).toEqual(['c1'])
    expect(state.settled).toBe(0)
  })

  it('ignores a durable call of a tool this package does not register', () => {
    const state = fold([callEvent(0, 'c1', 'taolu_gbd_feasibility')])
    expect(state.latest).toBeNull()
    expect(state.pendingCallIds).toEqual([])
  })

  it('folds every one of its own tool names into one key', () => {
    const state = fold([
      callEvent(0, 'a', TOOL_NAME),
      callEvent(1, 'b', TRIAGE_TOOL_NAME),
      resultEvent(2, 'b', recordSchema.parse({
        tool: TRIAGE_TOOL_NAME,
        metaVersion: 1,
        engine: 'local',
        conclusion: 'classified 1 item(s)',
        limitations: [],
        items: [],
        itemsTruncated: false,
        fieldsTruncated: false,
      })),
    ])
    expect(state.latest?.tool).toBe(TRIAGE_TOOL_NAME)
    expect(state.latest?.status).toBe('completed')
    expect(state.pendingCallIds).toEqual(['a'])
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
      resultEvent(3, 'B', envelope({ conclusion: 'B settled' })),
    ])
    expect(afterB.pendingCallIds).toEqual([])
    expect(afterB.settled).toBe(2)
    expect(afterB.latest?.callId).toBe('B')
    expect(afterB.latest?.record?.conclusion).toBe('B settled')
    expect(afterB.latest?.status).toBe('completed')
  })

  it('maps a cancelled and a failed durable error to their statuses', () => {
    const cancelled = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'ABORTED', 'Error: tool call aborted')])
    expect(cancelled.latest?.status).toBe('cancelled')
    expect(cancelled.latest?.error?.code).toBe('ABORTED')
    expect(cancelled.latest?.error?.name).toBe('TaoluQaError')
    expect(cancelled.pendingCallIds).toEqual([])
    expect(cancelled.settled).toBe(1)

    const registryCancelled = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'ABORTED_BEFORE_DISPATCH')])
    expect(registryCancelled.latest?.status).toBe('cancelled')

    const ownCancelled = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'CANCELLED')])
    expect(ownCancelled.latest?.status).toBe('cancelled')
    expect(ownCancelled.latest?.record).toBeUndefined()

    const failed = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'MODEL_PATH_UNSUPPORTED', 'model path')])
    expect(failed.latest?.status).toBe('failed')
    expect(failed.latest?.error?.message).toBe('model path')

    const unknown = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'SOMETHING_ELSE')])
    expect(unknown.latest?.status).toBe('failed')
    expect(unknown.latest?.error?.code).toBe('SOMETHING_ELSE')
  })

  it('reports a failure the registry recorded without an error class name', () => {
    const state = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'CANCELLED', 'cancelled', false)])
    expect(state.latest?.status).toBe('cancelled')
    expect(state.latest?.error?.name).toBeUndefined()
    expect(state.latest?.error?.code).toBe('CANCELLED')
  })

  it('flattens a failure message whose content carries no text block', () => {
    const state = fold([callEvent(0, 'c1'), failureWithBinaryBlockEvent(1, 'c1', 'SERVICE_FAILED')])
    expect(state.latest?.status).toBe('failed')
    expect(state.latest?.error?.message).toBe('')
  })

  it('returns the same state for an event this unit does not fold', () => {
    const started = fold([callEvent(0, 'c1')])
    const folded = fold([callEvent(0, 'c1'), otherEvent(1)])
    expect(folded).toEqual(started)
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
      resultEvent(1, 'c1', envelope({ conclusion: 'done' })),
      unrelatedResultEvent(9, 'stale'),
    ])
    expect(state.latest?.callId).toBe('c1')
    expect(state.latest?.status).toBe('completed')
    expect(state.settled).toBe(1)
  })

  it('caps the pending set at its protocol bound', () => {
    const events = Array.from({ length: WIRE_BOUNDS.pendingCallIds + 3 }, (_, index) => callEvent(index, `c${String(index)}`))
    const state = fold(events)
    expect(state.pendingCallIds).toHaveLength(WIRE_BOUNDS.pendingCallIds)
    expect(state.pendingCallIds.at(-1)).toBe(`c${String(WIRE_BOUNDS.pendingCallIds + 2)}`)

    // A repeated callId keeps its original position rather than growing the set.
    const repeated = fold([callEvent(0, 'c1'), callEvent(1, 'c1')])
    expect(repeated.pendingCallIds).toEqual(['c1'])
  })

  it('presents a pending call as running while the Session runs and interrupted after it does not', () => {
    const state = fold([callEvent(0, 'c1')])
    expect(taoluQaStatusOf(state.latest, true)).toBe('running')
    expect(taoluQaStatusOf(state.latest, false)).toBe('interrupted')
    const settled = fold([callEvent(0, 'c1'), resultEvent(1, 'c1', envelope())])
    expect(taoluQaStatusOf(settled.latest, false)).toBe('completed')
    expect(taoluQaStatusOf(null, true)).toBeNull()
  })

  it('reads the request field from a durable argument string, tolerating a truncated one', () => {
    expect(readInputText('{"text":"暴露变量的界定"}')).toBe('暴露变量的界定')
    expect(readInputText('{"text":42}')).toBe('')
    expect(readInputText('{"text"')).toBe('')
    expect(readInputText('null')).toBe('')
    expect(readInputText('{}')).toBe('')
  })
})
