/**
 * The `taoluLit` projection unit: the fold correlates a durable `tool/call`
 * with its `tool/result` by `callId`, keeps a call without a result visible as
 * pending, and removes a tracked call from that set the moment its result
 * lands. The unit is registered here directly, so the spec covers the fold and
 * the wire value without composing the package's service injections.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { taoluLitProjectionDefinition, taoluLitStatusOf, readInputDiseaseOrTopic } from '../src/projection.ts'
import { litMetaFromValue } from '../src/result.ts'
import { TAOLU_LIT_TOOL_NAME } from '../src/constants.ts'
import type { TaoluLitProjectionState, TaoluLitResult } from '../src/types.ts'

const DEFINITION = taoluLitProjectionDefinition
/** Tool name the fold watches; the same identity the tool registers. */
const TOOL_NAME = TAOLU_LIT_TOOL_NAME

/** A settled result envelope as the tool would persist it. */
function envelope(overrides: Partial<TaoluLitResult> = {}): TaoluLitResult {
  return {
    outcome: 'completed',
    metaVersion: 1,
    tool: TOOL_NAME,
    topic: 'breast cancer',
    query: '(breast cancer)',
    volume: { totalResults: 5000, source: 'pubmed', retrievedAt: '2026-01-01T00:00:00.000Z' },
    duplicateCheck: { query: '((breast cancer)) AND ("bibliometrics")', totalResults: 4000, evidenceLevel: 'clear_coverage' },
    topArticles: [],
    similarTopics: [],
    conclusion: 'completed',
    limitations: ['文献量或数量接近不构成重复的充分证据'],
    source: { id: 'pubmed', locator: 'pubmed:esearch term=(breast cancer)', version: 1 },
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
function meta(value: TaoluLitResult): JsonValue {
  const payload = Object.fromEntries(Object.entries(litMetaFromValue(value)).filter(([, field]) => field !== undefined))
  if (!isJsonValue(payload)) throw new Error('the literature metadata payload is not lossless JSON')
  return payload as JsonValue
}

/** One `tool/call` event for the literature tool. */
function callEvent(seq: number, callId: string, args = '{"diseaseOrTopic":"breast cancer"}') {
  return { type: 'tool/call', seq, time: 1000 + seq, data: { turn: 1, step: 1, callId: ToolCallId(callId), name: TOOL_NAME, arguments: args } }
}

/** One successful `tool/result` event correlated to a call. */
function resultEvent(seq: number, callId: string, value: TaoluLitResult) {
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
      error: { name: 'TaoluLitError', code },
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
function fold(events: readonly ScriptedEvent[]): TaoluLitProjectionState {
  // init takes no arguments: the unit's state is independent of Session metadata.
  let state = DEFINITION.init()
  for (const event of events) state = DEFINITION.apply(state, asEvent(event))
  return state
}

describe('taoluLit projection unit', () => {
  it('serves the latest settled call through the composed registry', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    ctx.sessionProjections.register(DEFINITION)
    const session = ctx.sessions.create(SessionId('literature'))
    // The call's own event carries the seq the result must cite; a folded
    // `session.seq` read would be the NEXT seq, which provenance rejects.
    const call = session.append('tool/call', { turn: 1, step: 1, callId: ToolCallId('c1'), name: TOOL_NAME, arguments: '{"diseaseOrTopic":"breast cancer"}' })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: meta(envelope()),
    }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
    const value = ctx.sessionProjections.snapshot(session).values.taoluLit
    expect(value?.tool).toBe(TOOL_NAME)
    expect(value?.latest?.callId).toBe('c1')
    expect(value?.latest?.status).toBe('completed')
    expect(value?.latest?.conclusion).toBe('completed')
    expect(value?.latest?.volume?.totalResults).toBe(5000)
    expect(value?.latest?.duplicateCheck?.evidenceLevel).toBe('clear_coverage')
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
    expect(ctx.sessionProjections.snapshot(session).values.taoluLit).toBeDefined()
    dispose()
    expect(ctx.sessionProjections.snapshot(session).values.taoluLit).toBeUndefined()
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

  it('ignores another tool\'s call, an unrelated event, and a repeated call id', () => {
    const other = { type: 'tool/call', seq: 0, time: 1, data: { turn: 1, step: 1, callId: ToolCallId('x'), name: 'other_tool', arguments: '{}' } }
    expect(fold([other as unknown as ScriptedEvent]).latest).toBeNull()
    // An event this unit does not fold returns the same state reference, so the
    // registry's change feed does no work for unrelated traffic.
    const start = fold([callEvent(0, 'c1')])
    const unrelated = { type: 'user/message', seq: 2, time: 2, data: { content: [{ type: 'text', text: 'hi' }] } } as unknown as ScriptedEvent
    expect(DEFINITION.apply(start, asEvent(unrelated))).toBe(start)
    const repeated = fold([callEvent(0, 'c1'), callEvent(1, 'c1')])
    expect(repeated.pendingCallIds).toEqual(['c1'])
    expect(repeated.latest?.callId).toBe('c1')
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
      resultEvent(3, 'B', envelope({ outcome: 'conditional', conclusion: 'B settled' })),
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

    const unnamed = fold([callEvent(0, 'c1'), { type: 'tool/result', seq: 1, time: 1, data: { turn: 1, step: 1, message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'x' }], isError: true }) } } as unknown as ScriptedEvent])
    expect(unnamed.latest?.status).toBe('failed')
    expect(unnamed.latest?.error?.code).toBe('TOOL_FAILED')
  })

  it('renders a failure message from its text blocks alone', () => {
    const failed = failureEvent(1, 'c1', 'PUBMED_UNAVAILABLE', 'ignored')
    // A tool result may carry blocks that are not text; the record states only
    // what the model could read.
    const mixed = {
      ...failed,
      data: {
        ...failed.data,
        message: {
          ...failed.data.message,
          content: [{
            ...failed.data.message.content[0],
            content: [{ type: 'text', text: 'PubMed down' }, { type: 'image', mediaType: 'image/png', data: 'AA' }],
          }],
        },
      },
    } as unknown as ScriptedEvent
    const state = fold([callEvent(0, 'c1'), mixed])
    expect(state.latest?.error?.message).toBe('PubMed down')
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
      resultEvent(1, 'c1', envelope({ outcome: 'no_results', conclusion: 'done' })),
      unrelatedResultEvent(9, 'stale'),
    ])
    expect(state.latest?.callId).toBe('c1')
    expect(state.latest?.status).toBe('no_results')
    expect(state.settled).toBe(1)
  })

  it('presents a pending call as running while the Session runs and interrupted after it does not', () => {
    const state = fold([callEvent(0, 'c1')])
    expect(taoluLitStatusOf(state.latest, true)).toBe('running')
    expect(taoluLitStatusOf(state.latest, false)).toBe('interrupted')
    const settled = fold([callEvent(0, 'c1'), resultEvent(1, 'c1', envelope({ outcome: 'completed' }))])
    expect(taoluLitStatusOf(settled.latest, false)).toBe('completed')
    expect(taoluLitStatusOf(null, true)).toBeNull()
  })

  it('reads the request field from a durable argument string, tolerating a truncated one', () => {
    expect(readInputDiseaseOrTopic('{"diseaseOrTopic":"HIV/AIDS"}')).toBe('HIV/AIDS')
    expect(readInputDiseaseOrTopic('{"diseaseOrTopic":42}')).toBe('')
    expect(readInputDiseaseOrTopic('{"diseaseOrTopic"')).toBe('')
    expect(readInputDiseaseOrTopic('null')).toBe('')
  })
})
