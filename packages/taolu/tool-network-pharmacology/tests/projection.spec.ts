/**
 * The `taoluNetworkPharmacology` projection unit: the fold correlates a
 * durable `tool/call` with its `tool/result` by `callId`, keeps a call without
 * a result visible as pending, settles a complete reading as `completed`, and
 * reports a successful result this build cannot read as unreadable rather than
 * as a reading — while the presentation validator keeps refusing the payloads
 * it always refused.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { TAOLU_NETWORK_PHARMACOLOGY_META_VERSION, TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME } from '../src/constants.ts'
import {
  readInputQuery, taoluNetworkPharmacologyProjectionDefinition, taoluNetworkPharmacologyStatusOf,
} from '../src/projection.ts'
import type { NetworkPharmacologyMeta, TaoluNetworkPharmacologyProjectionState } from '../src/types.ts'

const DEFINITION = taoluNetworkPharmacologyProjectionDefinition
/** Tool name the fold watches; the same identity the tool registers. */
const TOOL_NAME = TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME

/** One settled envelope as the tool persists it. */
function envelope(overrides: Partial<NetworkPharmacologyMeta> = {}): NetworkPharmacologyMeta {
  return {
    tool: TOOL_NAME,
    metaVersion: TAOLU_NETWORK_PHARMACOLOGY_META_VERSION,
    query: '黄芪',
    nameLevel: {
      sources: [
        { source: 'TCMSP', matched: true, hasIngredientColumn: true, hasTargetColumn: false },
        { source: 'HERB', matched: false, hasIngredientColumn: false, hasTargetColumn: false },
      ],
    },
    targetLevel: {
      sources: [{ source: 'BATMAN-TCM', targetCount: 3, sampleTargets: ['AKT1', 'TP53'] }],
      ctd: { matched: true, targetCount: 12, sampleTargets: ['AKT1'] },
    },
    limitations: ['药名命中只说明该名称出现在对应来源的行中，不构成靶点证据。'],
    retrievedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

/**
 * One envelope as a durable event carries it.
 * @param value - the settled envelope.
 * @returns the metadata payload, verified as lossless JSON.
 */
function meta(value: NetworkPharmacologyMeta): JsonValue {
  const parsed: unknown = JSON.parse(JSON.stringify(value))
  if (!isJsonValue(parsed)) throw new Error('the network-pharmacology payload is not lossless JSON')
  return parsed as JsonValue
}

/** One `tool/call` event for the pre-check tool. */
function callEvent(seq: number, callId: string, args = '{"query":"黄芪"}') {
  return { type: 'tool/call', seq, time: 1000 + seq, data: { turn: 1, step: 1, callId: ToolCallId(callId), name: TOOL_NAME, arguments: args } }
}

/** One successful `tool/result` event correlated to a call. */
function resultEvent(seq: number, callId: string, value: NetworkPharmacologyMeta) {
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
      meta: { foreign: true },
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
      error: { name: 'NetworkPharmacologyError', code },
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
function fold(events: readonly ScriptedEvent[]): TaoluNetworkPharmacologyProjectionState {
  // init takes no arguments: the unit's state is independent of Session metadata.
  let state = DEFINITION.init()
  for (const event of events) state = DEFINITION.apply(state, event as unknown as SessionEvent)
  return state
}

describe('taoluNetworkPharmacology projection unit', () => {
  it('serves the latest settled call through the composed registry', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    ctx.sessionProjections.register(DEFINITION)
    const session = ctx.sessions.create(SessionId('netpharm'))
    const call = session.append('tool/call', { turn: 1, step: 1, callId: ToolCallId('c1'), name: TOOL_NAME, arguments: '{"query":"黄芪"}' })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: meta(envelope()),
    }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
    const value = ctx.sessionProjections.snapshot(session).values.taoluNetworkPharmacology
    expect(value?.tool).toBe(TOOL_NAME)
    expect(value?.latest?.callId).toBe('c1')
    expect(value?.latest?.status).toBe('completed')
    expect(value?.latest?.input).toEqual({ query: '黄芪' })
    expect(value?.latest?.result?.targetLevel.ctd.targetCount).toBe(12)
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
    expect(ctx.sessionProjections.snapshot(session).values.taoluNetworkPharmacology).toBeDefined()
    dispose()
    expect(ctx.sessionProjections.snapshot(session).values.taoluNetworkPharmacology).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('keeps the two evidence levels apart in the folded record', () => {
    const state = fold([callEvent(0, 'c1'), resultEvent(1, 'c1', envelope())])
    expect(state.latest?.status).toBe('completed')
    // A name-level hit is never promoted to target evidence by the fold.
    expect(state.latest?.result?.nameLevel.sources[0]?.hasTargetColumn).toBe(false)
    expect(state.latest?.result?.targetLevel.sources.map(hit => hit.source)).toEqual(['BATMAN-TCM'])
  })

  it('reports a successful result with no readable metadata as unreadable, never completed', () => {
    const state = fold([callEvent(0, 'c1'), bareResultEvent(1, 'c1')])
    expect(state.latest?.status).toBe('failed')
    expect(state.latest?.error?.code).toBe('RESULT_UNREADABLE')
    expect(state.latest?.result).toBeUndefined()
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
      resultEvent(2, 'A', envelope({ query: 'first' })),
    ])
    expect(state.pendingCallIds).toEqual(['B'])
    expect(state.settled).toBe(1)
    expect(state.latest?.callId).toBe('B')
    expect(state.latest?.status).toBe('running')

    const afterB = fold([
      callEvent(0, 'A'),
      callEvent(1, 'B'),
      resultEvent(2, 'A', envelope({ query: 'first' })),
      resultEvent(3, 'B', envelope({ query: 'second' })),
    ])
    expect(afterB.pendingCallIds).toEqual([])
    expect(afterB.settled).toBe(2)
    expect(afterB.latest?.status).toBe('completed')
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
            content: [{ type: 'text', text: 'bad query' }, { type: 'image', mediaType: 'image/png', data: 'AA' }],
          }],
        },
      },
    } as unknown as ScriptedEvent
    expect(fold([callEvent(0, 'c1'), mixed]).latest?.error?.message).toBe('bad query')
  })

  it('maps a cancelled and a failed durable error to their statuses', () => {
    expect(fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'ABORTED')]).latest?.status).toBe('cancelled')
    expect(fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'ABORTED_BEFORE_DISPATCH')]).latest?.status).toBe('cancelled')
    expect(fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'CANCELLED')]).latest?.status).toBe('cancelled')

    const failed = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'SOURCE_MISSING', 'gone')])
    expect(failed.latest?.status).toBe('failed')
    expect(failed.latest?.error?.message).toBe('gone')

    const unknown = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'SOMETHING_ELSE')])
    expect(unknown.latest?.status).toBe('failed')
    expect(unknown.latest?.error?.code).toBe('SOMETHING_ELSE')

    const unnamed = fold([callEvent(0, 'c1'), { type: 'tool/result', seq: 1, time: 1, data: { turn: 1, step: 1, message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'x' }], isError: true }) } } as unknown as ScriptedEvent])
    expect(unnamed.latest?.error?.code).toBe('TOOL_FAILED')
  })

  it('presents a pending call as running while the Session runs and interrupted after it does not', () => {
    const state = fold([callEvent(0, 'c1')])
    expect(taoluNetworkPharmacologyStatusOf(state.latest, true)).toBe('running')
    expect(taoluNetworkPharmacologyStatusOf(state.latest, false)).toBe('interrupted')
    expect(taoluNetworkPharmacologyStatusOf(fold([callEvent(0, 'c1'), resultEvent(1, 'c1', envelope())]).latest, false)).toBe('completed')
    expect(taoluNetworkPharmacologyStatusOf(null, true)).toBeNull()
  })

  it('reads the query from a durable argument string, tolerating a truncated one', () => {
    expect(readInputQuery('{"query":"黄芪"}')).toEqual({ query: '黄芪' })
    expect(readInputQuery('{}')).toEqual({ query: '' })
    expect(readInputQuery('{"query":42}')).toEqual({ query: '' })
    expect(readInputQuery('{"query"')).toEqual({ query: '' })
    expect(readInputQuery('null')).toEqual({ query: '' })
  })
})
