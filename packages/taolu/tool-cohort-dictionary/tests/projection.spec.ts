/**
 * The `taoluCohortDictionary` projection unit: the fold correlates a durable
 * `tool/call` with its `tool/result` by `callId`, keeps a call without a result
 * visible as pending, and removes a tracked call from that set the moment its
 * result lands. The unit is registered here directly, so the spec covers the
 * fold and the wire value without composing the package's service injections.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { taoluCohortProjectionDefinition, taoluCohortStatusOf, readInputKeyword } from '../src/projection.ts'
import { cohortMetaFromValue } from '../src/result.ts'
import { CHARLS_LICENSE_LIMITATION } from '../src/tool.ts'
import type { TaoluCohortProjectionState, TaoluCohortResult } from '../src/types.ts'

const DEFINITION = taoluCohortProjectionDefinition
/** Tool name the fold watches; the same identity the tool registers. */
const TOOL_NAME = 'taolu_cohort_variable_search'

/** A settled result envelope as the tool would persist it. */
function envelope(overrides: Partial<TaoluCohortResult> = {}): TaoluCohortResult {
  return {
    status: 'no_match',
    metaVersion: 1,
    tool: TOOL_NAME,
    conclusion: '无命中',
    limitations: [CHARLS_LICENSE_LIMITATION],
    sources: [{
      queue: 'CHARLS',
      file: 'CHARLS.csv',
      sha256: 'a'.repeat(64),
      byteSize: 10,
      encoding: 'gbk',
      modifiedAt: '2026-09-14T00:00:00.000Z',
      records: 1,
      recordsTruncated: false,
    }, {
      queue: 'CLHLS',
      file: 'CLHLS.xlsx',
      sha256: 'b'.repeat(64),
      byteSize: 20,
      encoding: 'utf-8',
      modifiedAt: '2026-09-14T00:00:00.000Z',
      records: 2,
      recordsTruncated: false,
    }],
    totalMatches: 0,
    truncated: false,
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
function meta(value: TaoluCohortResult): JsonValue {
  const payload = Object.fromEntries(Object.entries(cohortMetaFromValue(value)).filter(([, field]) => field !== undefined))
  if (!isJsonValue(payload)) throw new Error('the cohort dictionary metadata payload is not lossless JSON')
  return payload as JsonValue
}

/** One `tool/call` event for the cohort dictionary tool. */
function callEvent(seq: number, callId: string, args = '{"keyword":"性别"}') {
  return { type: 'tool/call', seq, time: 1000 + seq, data: { turn: 1, step: 1, callId: ToolCallId(callId), name: TOOL_NAME, arguments: args } }
}

/** One successful `tool/result` event correlated to a call. */
function resultEvent(seq: number, callId: string, value: TaoluCohortResult) {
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
      error: { name: 'TaoluCohortError', code },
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
function fold(events: readonly ScriptedEvent[]): TaoluCohortProjectionState {
  // init takes no arguments: the unit's state is independent of Session metadata.
  let state = DEFINITION.init()
  for (const event of events) state = DEFINITION.apply(state, asEvent(event))
  return state
}

describe('taoluCohortDictionary projection unit', () => {
  // The projection unit alone: mounting the package plugin would wait on its
  // service injections, and this spec covers the fold and the wire value.
  it('serves the latest settled call through the composed registry', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    ctx.sessionProjections.register(DEFINITION)
    const session = ctx.sessions.create(SessionId('cohort'))
    // The call's own event carries the seq the result must cite; a folded
    // `session.seq` read would be the NEXT seq, which provenance rejects.
    const call = session.append('tool/call', { turn: 1, step: 1, callId: ToolCallId('c1'), name: TOOL_NAME, arguments: '{"keyword":"性别"}' })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: meta(envelope({
        status: 'completed',
        conclusion: '共命中 1 个变量',
        totalMatches: 1,
        hits: [{ queue: 'CHARLS', variable: 'gender', meaning: '性别', file: 'CHARLS.csv', sha256: 'a'.repeat(64), rowNumber: 2 }],
      })),
    }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
    const value = ctx.sessionProjections.snapshot(session).values.taoluCohortDictionary
    expect(value?.tool).toBe(TOOL_NAME)
    expect(value?.latest?.callId).toBe('c1')
    expect(value?.latest?.status).toBe('completed')
    expect(value?.latest?.input.keyword).toBe('性别')
    expect(value?.latest?.totalMatches).toBe(1)
    expect(value?.latest?.limitations).toEqual([CHARLS_LICENSE_LIMITATION])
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
    expect(ctx.sessionProjections.snapshot(session).values.taoluCohortDictionary).toBeDefined()
    dispose()
    expect(ctx.sessionProjections.snapshot(session).values.taoluCohortDictionary).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('keeps an unresulted call pending and presents it as interrupted once the session stops', () => {
    const state = fold([callEvent(1, 'c1')])
    expect(state.latest).toMatchObject({ callId: 'c1', status: 'running' })
    expect(state.pendingCallIds).toEqual(['c1'])
    expect(taoluCohortStatusOf(state.latest, true)).toBe('running')
    expect(taoluCohortStatusOf(state.latest, false)).toBe('interrupted')
    expect(taoluCohortStatusOf(null, true)).toBeNull()
  })

  it('settles a failed run from the durable error identity', () => {
    const state = fold([callEvent(1, 'c1'), failureEvent(2, 'c1', 'INVALID_INPUT')])
    expect(state.latest).toMatchObject({
      callId: 'c1',
      status: 'failed',
      error: { name: 'TaoluCohortError', code: 'INVALID_INPUT' },
    })
    expect(state.latest?.conclusion).toBeUndefined()
    expect(state.settled).toBe(1)
  })

  it('reports an unreadable successful result instead of claiming evidence', () => {
    const foreign = {
      type: 'tool/result',
      seq: 2,
      time: 2000,
      data: {
        turn: 1,
        step: 1,
        message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'ok' }], isError: false }),
        meta: { tool: 'someone_else' },
      },
    }
    const state = fold([callEvent(1, 'c1'), foreign as ScriptedEvent])
    expect(state.latest).toMatchObject({
      status: 'failed',
      error: { code: 'RESULT_UNREADABLE' },
    })
  })

  it('settles a superseded call without rewriting the shown record', () => {
    const state = fold([
      callEvent(1, 'a'),
      callEvent(2, 'b'),
      resultEvent(3, 'a', envelope()),
      resultEvent(4, 'b', envelope({ conclusion: '最新' })),
    ])
    expect(state.latest).toMatchObject({ callId: 'b', conclusion: '最新' })
    expect(state.pendingCallIds).toEqual([])
    expect(state.settled).toBe(2)
  })

  it('ignores every unrelated tool and event', () => {
    const before = DEFINITION.init()
    const otherCall = { type: 'tool/call', seq: 1, time: 1000, data: { turn: 1, step: 1, callId: ToolCallId('x'), name: 'other_tool', arguments: '{}' } }
    expect(DEFINITION.apply(before, asEvent(otherCall as ScriptedEvent))).toBe(before)
    expect(DEFINITION.apply(before, asEvent(unrelatedResultEvent(2, 'x')))).toBe(before)
  })

  it('reads the keyword from durable call arguments defensively', () => {
    expect(readInputKeyword('{"keyword":"健康"}')).toBe('健康')
    expect(readInputKeyword('{"keyword":42}')).toBe('')
    expect(readInputKeyword('not json')).toBe('')
    expect(readInputKeyword('{"diseaseOrTopic":"x"}')).toBe('')
  })
})
