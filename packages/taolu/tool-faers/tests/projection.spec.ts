/**
 * The `taoluFaers` projection unit: the fold correlates a durable `tool/call`
 * with its `tool/result` by `callId`, keeps a call without a result visible as
 * pending, presents `no_match` as its own settlement rather than as a failure,
 * and reads the request fields from the durable arguments.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { FAERS_META_VERSION, FAERS_TOOL_NAME } from '../src/constants.ts'
import { readInputArguments, taoluFaersProjectionDefinition, taoluFaersStatusOf } from '../src/projection.ts'
import type { FaersSignalPrecheckRecord, TaoluFaersProjectionState } from '../src/types.ts'

const DEFINITION = taoluFaersProjectionDefinition
/** Tool name the fold watches; the same identity the tool registers. */
const TOOL_NAME = FAERS_TOOL_NAME

/** One settled record as the tool persists it. */
function record(overrides: Partial<FaersSignalPrecheckRecord> = {}): FaersSignalPrecheckRecord {
  return {
    tool: TOOL_NAME,
    metaVersion: FAERS_META_VERSION,
    engine: 'faers-postgres',
    mode: 'drug',
    query: 'aspirin',
    outcome: 'completed',
    matchedReportCount: 42,
    sections: [{ kind: 'reaction_pt', buckets: [{ label: 'Nausea', reportCount: 12 }] }],
    source: { id: 'faers-postgres', locator: 'postgres://faers', version: '17.4' },
    retrievedAt: '2026-01-01T00:00:00Z',
    conclusion: 'aspirin 命中 42 份报告；报告计数不是发生率，也不是因果证据。',
    limitations: ['报告计数是自发呈报的计数，不等于发生率，也不构成因果证据。'],
  provenance: {
    sourceId: 'FAERS',
    query: 'aspirin',
    queriedAt: '2026-01-01T00:00:00Z',
    dataVersion: '16.2',
    toolName: FAERS_TOOL_NAME,
  },
    ...overrides,
  }
}

/**
 * One record as a durable event carries it.
 * @param value - the settled record.
 * @returns the metadata payload, verified as lossless JSON.
 */
function meta(value: FaersSignalPrecheckRecord): JsonValue {
  const parsed: unknown = JSON.parse(JSON.stringify(value))
  if (!isJsonValue(parsed)) throw new Error('the FAERS metadata payload is not lossless JSON')
  return parsed as JsonValue
}

/** One `tool/call` event for the FAERS tool. */
function callEvent(seq: number, callId: string, args = '{"mode":"drug","query":"aspirin"}') {
  return { type: 'tool/call', seq, time: 1000 + seq, data: { turn: 1, step: 1, callId: ToolCallId(callId), name: TOOL_NAME, arguments: args } }
}

/** One successful `tool/result` event correlated to a call. */
function resultEvent(seq: number, callId: string, value: FaersSignalPrecheckRecord) {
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

/** One successful `tool/result` carrying no readable payload. */
function bareResultEvent(seq: number, callId: string) {
  return {
    type: 'tool/result',
    seq,
    time: 2500 + seq,
    data: {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId(callId), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: { tool: 'someone_else' },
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
      error: { name: 'FaersError', code },
    },
  }
}

/** Every scripted event shape this spec folds. */
type ScriptedEvent =
  | ReturnType<typeof callEvent>
  | ReturnType<typeof resultEvent>
  | ReturnType<typeof bareResultEvent>
  | ReturnType<typeof failureEvent>

/** Fold a scripted event list through the unit as the registry would. */
function fold(events: readonly ScriptedEvent[]): TaoluFaersProjectionState {
  // init takes no arguments: the unit's state is independent of Session metadata.
  let state = DEFINITION.init()
  for (const event of events) state = DEFINITION.apply(state, event as unknown as SessionEvent)
  return state
}

describe('taoluFaers projection unit', () => {
  it('serves the latest settled call through the composed registry', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    ctx.sessionProjections.register(DEFINITION)
    const session = ctx.sessions.create(SessionId('faers'))
    const call = session.append('tool/call', { turn: 1, step: 1, callId: ToolCallId('c1'), name: TOOL_NAME, arguments: '{"mode":"drug","query":"aspirin"}' })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: meta(record()),
    }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
    const value = ctx.sessionProjections.snapshot(session).values.taoluFaers
    expect(value?.tool).toBe(TOOL_NAME)
    expect(value?.latest?.callId).toBe('c1')
    expect(value?.latest?.status).toBe('completed')
    expect(value?.latest?.input).toEqual({ mode: 'drug', query: 'aspirin' })
    expect(value?.latest?.result?.matchedReportCount).toBe(42)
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
    expect(ctx.sessionProjections.snapshot(session).values.taoluFaers).toBeDefined()
    dispose()
    expect(ctx.sessionProjections.snapshot(session).values.taoluFaers).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('presents a no-match settlement as its own status, keeping the record', () => {
    const state = fold([callEvent(0, 'c1'), resultEvent(1, 'c1', record({ outcome: 'no_match', matchedReportCount: null }))])
    expect(state.latest?.status).toBe('no_match')
    expect(state.latest?.result?.outcome).toBe('no_match')
    expect(state.latest?.error).toBeUndefined()
    expect(state.settled).toBe(1)
  })

  it('reports a successful result with no readable metadata as unreadable, never completed', () => {
    const state = fold([callEvent(0, 'c1'), bareResultEvent(1, 'c1')])
    expect(state.latest?.status).toBe('failed')
    expect(state.latest?.error?.code).toBe('RESULT_UNREADABLE')
  })

  it('ignores another tool\'s call, an unrelated event, and a repeated call id', () => {
    const other = { type: 'tool/call', seq: 0, time: 1, data: { turn: 1, step: 1, callId: ToolCallId('x'), name: 'other_tool', arguments: '{}' } }
    expect(fold([other as unknown as ScriptedEvent]).latest).toBeNull()
    const start = fold([callEvent(0, 'c1')])
    const unrelated = { type: 'user/message', seq: 2, time: 2, data: { content: [{ type: 'text', text: 'hi' }] } } as unknown as ScriptedEvent
    expect(DEFINITION.apply(start, unrelated as unknown as SessionEvent)).toBe(start)
    const repeated = fold([callEvent(0, 'c1'), callEvent(1, 'c1')])
    expect(repeated.pendingCallIds).toEqual(['c1'])
  })

  it('settles a superseded call when a later call is the latest one', () => {
    const state = fold([
      callEvent(0, 'A'),
      callEvent(1, 'B'),
      resultEvent(2, 'A', record({ query: 'first' })),
    ])
    expect(state.pendingCallIds).toEqual(['B'])
    expect(state.settled).toBe(1)
    expect(state.latest?.callId).toBe('B')
    expect(state.latest?.status).toBe('running')

    const afterB = fold([
      callEvent(0, 'A'),
      callEvent(1, 'B'),
      resultEvent(2, 'A', record({ query: 'first' })),
      resultEvent(3, 'B', record({ outcome: 'no_match', matchedReportCount: null })),
    ])
    expect(afterB.pendingCallIds).toEqual([])
    expect(afterB.settled).toBe(2)
    expect(afterB.latest?.status).toBe('no_match')
  })

  it('renders a failure message from its text blocks alone', () => {
    const failed = failureEvent(1, 'c1', 'INVALID_INPUT', 'ignored')
    const mixed = {
      ...failed,
      data: {
        ...failed.data,
        message: {
          ...failed.data.message,
          content: [{
            ...failed.data.message.content[0],
            content: [{ type: 'text', text: 'bad keyword' }, { type: 'image', mediaType: 'image/png', data: 'AA' }],
          }],
        },
      },
    } as unknown as ScriptedEvent
    expect(fold([callEvent(0, 'c1'), mixed]).latest?.error?.message).toBe('bad keyword')
  })

  it('maps a cancelled and a failed durable error to their statuses', () => {
    expect(fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'ABORTED')]).latest?.status).toBe('cancelled')
    expect(fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'ABORTED_BEFORE_DISPATCH')]).latest?.status).toBe('cancelled')
    expect(fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'CANCELLED')]).latest?.status).toBe('cancelled')

    const failed = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'SOURCE_UNAVAILABLE', 'unreachable')])
    expect(failed.latest?.status).toBe('failed')
    expect(failed.latest?.error?.message).toBe('unreachable')

    const unknown = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'SOMETHING_ELSE')])
    expect(unknown.latest?.status).toBe('failed')
    expect(unknown.latest?.error?.code).toBe('SOMETHING_ELSE')

    const unnamed = fold([callEvent(0, 'c1'), { type: 'tool/result', seq: 1, time: 1, data: { turn: 1, step: 1, message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'x' }], isError: true }) } } as unknown as ScriptedEvent])
    expect(unnamed.latest?.error?.code).toBe('TOOL_FAILED')
  })

  it('presents a pending call as running while the Session runs and interrupted after it does not', () => {
    const state = fold([callEvent(0, 'c1')])
    expect(taoluFaersStatusOf(state.latest, true)).toBe('running')
    expect(taoluFaersStatusOf(state.latest, false)).toBe('interrupted')
    expect(taoluFaersStatusOf(fold([callEvent(0, 'c1'), resultEvent(1, 'c1', record())]).latest, false)).toBe('completed')
    expect(taoluFaersStatusOf(null, true)).toBeNull()
  })

  it('reads the request fields from a durable argument string, tolerating a truncated one', () => {
    expect(readInputArguments('{"mode":"reaction","query":"nausea"}')).toEqual({ mode: 'reaction', query: 'nausea' })
    expect(readInputArguments('{"query":"nausea"}')).toEqual({ mode: '', query: 'nausea' })
    expect(readInputArguments('{"mode":42}')).toEqual({ mode: '', query: '' })
    expect(readInputArguments('{"mode"')).toEqual({ mode: '', query: '' })
    expect(readInputArguments('null')).toEqual({ mode: '', query: '' })
  })
})
