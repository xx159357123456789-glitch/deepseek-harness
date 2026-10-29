/**
 * The `taoluNhanesDictionary` projection unit: the fold correlates a durable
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
import { readInputKeyword, taoluNhanesProjectionDefinition, taoluNhanesStatusOf } from '../src/projection.ts'
import { nhanesMetaFromValue } from '../src/result.ts'
import type { TaoluNhanesProjectionState, TaoluNhanesResult } from '../src/types.ts'

const DEFINITION = taoluNhanesProjectionDefinition
/** Tool name the fold watches; the same identity the tool registers. */
const TOOL_NAME = 'taolu_nhanes_dictionary_lookup'

/** One measured dictionary structure, as the upstream reader reports it. */
function dictionary() {
  return {
    fields: ['所属 Category', '数据模块', '变量名称', '变量简介-英文', '变量详情-中文', '变量详情-英文', '变量针对的调查人群'],
    recordCount: 10,
    distinctVariableNames: 9,
    moduleCount: 8,
    source: { fileName: 'dictionary.json', sha256: 'a'.repeat(64), bytes: 2048, readMs: 1 },
  }
}

/** A settled result envelope as the tool would persist it. */
function envelope(overrides: Partial<TaoluNhanesResult> = {}): TaoluNhanesResult {
  return {
    status: 'no_match',
    metaVersion: 1,
    tool: TOOL_NAME,
    conclusion: '无命中',
    limitations: ['standing limitation'],
    matchCount: 0,
    matchesTruncated: false,
    dictionaryFields: dictionary().fields,
    dictionary: dictionary(),
    ...overrides,
  }
}

/**
 * The lossless JSON view of one envelope, as a durable event carries it.
 * @param value - the settled envelope.
 * @returns the metadata payload, verified as lossless JSON.
 */
function meta(value: TaoluNhanesResult): JsonValue {
  const payload = Object.fromEntries(Object.entries(nhanesMetaFromValue(value)).filter(([, field]) => field !== undefined))
  if (!isJsonValue(payload)) throw new Error('the NHANES dictionary metadata payload is not lossless JSON')
  return payload as JsonValue
}

/** One `tool/call` event for the NHANES dictionary tool. */
function callEvent(seq: number, callId: string, args = '{"keyword":"bmxbmi"}') {
  return { type: 'tool/call', seq, time: 1000 + seq, data: { turn: 1, step: 1, callId: ToolCallId(callId), name: TOOL_NAME, arguments: args } }
}

/** One successful `tool/result` event correlated to a call. */
function resultEvent(seq: number, callId: string, value: TaoluNhanesResult) {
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
      error: { name: 'TaoluNhanesToolError', code },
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
function fold(events: readonly ScriptedEvent[]): TaoluNhanesProjectionState {
  let state = DEFINITION.init()
  for (const event of events) state = DEFINITION.apply(state, asEvent(event))
  return state
}

describe('taoluNhanesDictionary projection unit', () => {
  it('serves the latest settled call through the composed registry', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    ctx.sessionProjections.register(DEFINITION)
    const session = ctx.sessions.create(SessionId('nhanes'))
    const call = session.append('tool/call', { turn: 1, step: 1, callId: ToolCallId('c1'), name: TOOL_NAME, arguments: '{"keyword":"bmxbmi"}' })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: meta(envelope({
        status: 'completed',
        conclusion: '共命中 1 个变量',
        matchCount: 1,
        matches: [{
          variableName: 'bmxbmi', category: 'Examination', module: 'BMX_J', summaryEn: 'Body Mass Index (kg/m**2)',
          descriptionZh: '体质指数（千克/平方米）', descriptionEn: 'Body Mass Index (kg/m**2)', population: 'Both males and females 2 YEARS - 150 YEARS', truncatedFields: [],
        }],
      })),
    }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
    const value = ctx.sessionProjections.snapshot(session).values.taoluNhanesDictionary
    expect(value?.tool).toBe(TOOL_NAME)
    expect(value?.latest?.callId).toBe('c1')
    expect(value?.latest?.status).toBe('completed')
    expect(value?.latest?.input.keyword).toBe('bmxbmi')
    expect(value?.latest?.matchCount).toBe(1)
    expect(value?.latest?.matches?.[0]?.variableName).toBe('bmxbmi')
    expect(value?.latest?.limitations).toEqual(['standing limitation'])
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
    expect(ctx.sessionProjections.snapshot(session).values.taoluNhanesDictionary).toBeDefined()
    dispose()
    expect(ctx.sessionProjections.snapshot(session).values.taoluNhanesDictionary).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('keeps an unresulted call pending and presents it as interrupted once the session stops', () => {
    const state = fold([callEvent(1, 'c1')])
    expect(state.latest).toMatchObject({ callId: 'c1', status: 'running' })
    expect(state.pendingCallIds).toEqual(['c1'])
    expect(taoluNhanesStatusOf(state.latest, true)).toBe('running')
    expect(taoluNhanesStatusOf(state.latest, false)).toBe('interrupted')
    expect(taoluNhanesStatusOf(null, true)).toBeNull()
  })

  it('settles a failed run from the durable error identity', () => {
    const state = fold([callEvent(1, 'c1'), failureEvent(2, 'c1', 'INVALID_INPUT')])
    expect(state.latest).toMatchObject({
      callId: 'c1',
      status: 'failed',
      error: { name: 'TaoluNhanesToolError', code: 'INVALID_INPUT' },
    })
    expect(state.latest?.conclusion).toBeUndefined()
    expect(state.settled).toBe(1)
  })

  it('maps a cancelled run to the cancelled settlement', () => {
    const state = fold([callEvent(1, 'c1'), failureEvent(2, 'c1', 'CANCELLED')])
    expect(state.latest).toMatchObject({ status: 'cancelled' })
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
