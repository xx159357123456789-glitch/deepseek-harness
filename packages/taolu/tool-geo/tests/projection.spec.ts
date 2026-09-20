/**
 * The `taoluGeo` projection unit: the fold correlates a durable `tool/call`
 * with its `tool/result` by `callId`, keeps a call without a result visible
 * as pending, folds a settled source failure to `unavailable` while keeping
 * its outcome, and removes a tracked call from the pending set the moment its
 * result lands.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { taoluGeoProjectionDefinition, taoluGeoStatusOf, readInputAccessions } from '../src/projection.ts'
import { geoMetaFromValue } from '../src/result.ts'
import { TAOLU_GEO_TOOL_NAME } from '../src/constants.ts'
import type { TaoluGeoProjectionState, TaoluGeoResult } from '../src/types.ts'

const DEFINITION = taoluGeoProjectionDefinition
/** Tool name the fold watches; the same identity the tool registers. */
const TOOL_NAME = TAOLU_GEO_TOOL_NAME

/** A settled mapped envelope as the tool would persist it. */
function envelope(overrides: Partial<Extract<TaoluGeoResult, { outcome: 'mapped' }>> = {}): TaoluGeoResult {
  return {
    outcome: 'mapped',
    metaVersion: 1,
    tool: TOOL_NAME,
    gseId: 'GSE31210',
    gplId: '',
    sourceUrl: 'https://ftp.ncbi.nlm.nih.gov/geo/series/GSE31nnn/GSE31210/matrix/GSE31210_series_matrix.txt.gz',
    retrievedAt: '2026-01-01T00:00:00.000Z',
    conclusion: 'GSE31210 共 246 个样本',
    limitations: ['限制'],
    totalSamples: 246,
    groupingKey: 'tissue',
    groups: { 'primary lung tumor': { count: 226, role: 'disease' }, 'normal lung': { count: 20, role: 'control' } },
    samples: { GSM773540: { group: 'primary lung tumor', role: 'disease', title: 'KH024', sourceName: 'frozen tissue' } },
    ...overrides,
  }
}

/** A settled not-found envelope as the tool would persist it. */
function notFoundEnvelope(): TaoluGeoResult {
  return {
    outcome: 'notFound',
    metaVersion: 1,
    tool: TOOL_NAME,
    gseId: 'GSE999',
    gplId: '',
    sourceUrl: 'https://ftp.ncbi.nlm.nih.gov/geo/series/GSE99nnn/GSE999/matrix/GSE999_series_matrix.txt.gz',
    retrievedAt: '2026-01-01T00:00:00.000Z',
    conclusion: 'GEO 在该地址下没有 series matrix 文件',
    limitations: ['限制'],
    detail: 'the source answered HTTP 404',
  }
}

/**
 * The lossless JSON view of one envelope, as a durable event carries it.
 * @param value - the settled envelope.
 * @returns the metadata payload, verified as lossless JSON.
 */
function meta(value: TaoluGeoResult): JsonValue {
  const payload = Object.fromEntries(Object.entries(geoMetaFromValue(value)).filter(([, field]) => field !== undefined))
  if (!isJsonValue(payload)) throw new Error('the GEO metadata payload is not lossless JSON')
  return payload as JsonValue
}

/** One `tool/call` event for the GEO tool. */
function callEvent(seq: number, callId: string, args = '{"gseId":"GSE31210"}') {
  return { type: 'tool/call', seq, time: 1000 + seq, data: { turn: 1, step: 1, callId: ToolCallId(callId), name: TOOL_NAME, arguments: args } }
}

/** One successful `tool/result` event correlated to a call. */
function resultEvent(seq: number, callId: string, value: TaoluGeoResult) {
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
      error: { name: 'TaoluGeoError', code },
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
function fold(events: readonly ScriptedEvent[]): TaoluGeoProjectionState {
  // init takes no arguments: the unit's state is independent of Session metadata.
  let state = DEFINITION.init()
  for (const event of events) state = DEFINITION.apply(state, asEvent(event))
  return state
}

describe('taoluGeo projection unit', () => {
  it('serves the latest settled call through the composed registry', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    ctx.sessionProjections.register(DEFINITION)
    const session = ctx.sessions.create(SessionId('geo'))
    const call = session.append('tool/call', { turn: 1, step: 1, callId: ToolCallId('c1'), name: TOOL_NAME, arguments: '{"gseId":"GSE31210"}' })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: meta(envelope()),
    }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
    const value = ctx.sessionProjections.snapshot(session).values.taoluGeo
    expect(value?.tool).toBe(TOOL_NAME)
    expect(value?.latest?.callId).toBe('c1')
    expect(value?.latest?.status).toBe('completed')
    expect(value?.latest?.outcome).toBe('mapped')
    expect(value?.latest?.input).toEqual({ gseId: 'GSE31210', gplId: '' })
    expect(value?.latest?.result?.outcome).toBe('mapped')
    if (value?.latest?.result?.outcome === 'mapped') {
      expect(value.latest.result.totalSamples).toBe(246)
      expect(value.latest.result.groups['normal lung']).toEqual({ count: 20, role: 'control' })
    }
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
    expect(ctx.sessionProjections.snapshot(session).values.taoluGeo).toBeDefined()
    dispose()
    expect(ctx.sessionProjections.snapshot(session).values.taoluGeo).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('folds a settled not-found as unavailable while keeping the outcome', () => {
    const state = fold([callEvent(0, 'c1', '{"gseId":"GSE999"}'), resultEvent(1, 'c1', notFoundEnvelope())])
    expect(state.latest?.status).toBe('unavailable')
    expect(state.latest?.outcome).toBe('notFound')
    if (state.latest?.result?.outcome === 'notFound') {
      expect('totalSamples' in state.latest.result).toBe(false)
      expect(state.latest.result.detail).toContain('HTTP 404')
    }
    expect(state.pendingCallIds).toEqual([])
    expect(state.settled).toBe(1)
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
      resultEvent(2, 'A', envelope({ gseId: 'GSE1' })),
    ])
    expect(state.pendingCallIds).toEqual(['B'])
    expect(state.settled).toBe(1)
    expect(state.latest?.callId).toBe('B')
    expect(state.latest?.status).toBe('running')

    const afterB = fold([
      callEvent(0, 'A'),
      callEvent(1, 'B'),
      resultEvent(2, 'A', envelope({ gseId: 'GSE1' })),
      resultEvent(3, 'B', notFoundEnvelope()),
    ])
    expect(afterB.pendingCallIds).toEqual([])
    expect(afterB.settled).toBe(2)
    expect(afterB.latest?.callId).toBe('B')
    expect(afterB.latest?.status).toBe('unavailable')
  })

  it('renders a failure message from its text blocks alone', () => {
    const failed = failureEvent(1, 'c1', 'INVALID_INPUT', 'ignored')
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
            content: [{ type: 'text', text: 'bad accession' }, { type: 'image', mediaType: 'image/png', data: 'AA' }],
          }],
        },
      },
    } as unknown as ScriptedEvent
    const state = fold([callEvent(0, 'c1'), mixed])
    expect(state.latest?.error?.message).toBe('bad accession')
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

    const failed = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'INVALID_INPUT', 'bad accession')])
    expect(failed.latest?.status).toBe('failed')
    expect(failed.latest?.error?.message).toBe('bad accession')

    const unknown = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'SOMETHING_ELSE')])
    expect(unknown.latest?.status).toBe('failed')
    expect(unknown.latest?.error?.code).toBe('SOMETHING_ELSE')

    const unnamed = fold([callEvent(0, 'c1'), { type: 'tool/result', seq: 1, time: 1, data: { turn: 1, step: 1, message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'x' }], isError: true }) } } as unknown as ScriptedEvent])
    expect(unnamed.latest?.status).toBe('failed')
    expect(unnamed.latest?.error?.code).toBe('TOOL_FAILED')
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
      resultEvent(1, 'c1', envelope()),
      unrelatedResultEvent(9, 'stale'),
    ])
    expect(state.latest?.callId).toBe('c1')
    expect(state.latest?.status).toBe('completed')
    expect(state.settled).toBe(1)
  })

  it('presents a pending call as running while the Session runs and interrupted after it does not', () => {
    const state = fold([callEvent(0, 'c1')])
    expect(taoluGeoStatusOf(state.latest, true)).toBe('running')
    expect(taoluGeoStatusOf(state.latest, false)).toBe('interrupted')
    const settled = fold([callEvent(0, 'c1'), resultEvent(1, 'c1', envelope())])
    expect(taoluGeoStatusOf(settled.latest, false)).toBe('completed')
    expect(taoluGeoStatusOf(null, true)).toBeNull()
  })

  it('reads the accession fields from a durable argument string, tolerating a truncated one', () => {
    expect(readInputAccessions('{"gseId":"GSE31210","gplId":"GPL570"}')).toEqual({ gseId: 'GSE31210', gplId: 'GPL570' })
    expect(readInputAccessions('{"gseId":"GSE31210"}')).toEqual({ gseId: 'GSE31210', gplId: '' })
    expect(readInputAccessions('{"gseId":42}')).toEqual({ gseId: '', gplId: '' })
    expect(readInputAccessions('{"gseId"')).toEqual({ gseId: '', gplId: '' })
    expect(readInputAccessions('null')).toEqual({ gseId: '', gplId: '' })
  })
})
