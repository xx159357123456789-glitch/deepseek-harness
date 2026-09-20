/**
 * The `taoluTcga` projection unit, driven directly with durable event
 * fixtures: the fold correlates a durable `tool/call` with its `tool/result`
 * by `callId`, keeps a call without a result visible as pending, folds a
 * thrown failure to its stable code, and removes a tracked call from the
 * pending set the moment its result lands.
 */

import { describe, expect, it } from 'vitest'
import { createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { AUTHORIZATION_STATEMENT, PRIVACY_CLASSIFICATION_STATEMENT, TAOLU_TCGA_TOOL_NAME } from '../src/constants.ts'
import { readInputTopic, taoluTcgaProjectionDefinition, taoluTcgaStatusOf } from '../src/projection.ts'
import { tcgaMetaFromValue } from '../src/result.ts'
import type { TaoluTcgaProjectionState, TaoluTcgaResult } from '../src/types.ts'
import { projectionSchema } from '../src/wire.ts'

const DEFINITION = taoluTcgaProjectionDefinition
/** Tool name the fold watches; the same identity the tool registers. */
const TOOL_NAME = TAOLU_TCGA_TOOL_NAME

/** A settled matched envelope as the tool would persist it. */
function matchedEnvelope(): TaoluTcgaResult {
  return {
    metaVersion: 1,
    tool: TOOL_NAME,
    topic: '乳腺癌',
    queryTerms: ['乳腺癌', 'Breast cancer', 'breast neoplasms'],
    status: 'matched',
    matchCount: 2,
    records: [{
      id: 'tcga-TCGA-BRCA_clinical.xlsx',
      title: 'TCGA-BRCA_clinical.xlsx',
      data: { '临床数据文件': 'TCGA-BRCA_clinical.xlsx', '工作表': 'Sheet 1', '临床记录行数': '4', '主题匹配代码': 'BRCA' },
    }],
    sources: [{ source: 'taolu.local.tcga', locator: 'd/TCGA-BRCA_clinical.xlsx', versionAt: '2026-01-01T00:00:00Z', observedMatchCount: 4 }],
    conclusion: '本地 TCGA 临床数据清单已按当前主题词命中 2 个临床数据文件',
    authorization: AUTHORIZATION_STATEMENT,
    privacyClassification: PRIVACY_CLASSIFICATION_STATEMENT,
  }
}

/** A settled no-match envelope as the tool would persist it. */
function noMatchEnvelope(): TaoluTcgaResult {
  return { ...matchedEnvelope(), status: 'no_match', matchCount: 0, records: [], sources: [], conclusion: '未命中' }
}

/**
 * The lossless JSON view of one envelope, as a durable event carries it.
 * @param value - the settled envelope.
 * @returns the metadata payload, verified as lossless JSON.
 */
function meta(value: TaoluTcgaResult): JsonValue {
  const payload = Object.fromEntries(Object.entries(tcgaMetaFromValue(value)).filter(([, field]) => field !== undefined))
  if (!isJsonValue(payload)) throw new Error('the TCGA metadata payload is not lossless JSON')
  return payload as JsonValue
}

/** One `tool/call` event for the TCGA tool. */
function callEvent(seq: number, callId: string, args = '{"topic":"乳腺癌"}') {
  return { type: 'tool/call', seq, time: 1000 + seq, data: { turn: 1, step: 1, callId: ToolCallId(callId), name: TOOL_NAME, arguments: args } }
}

/** One successful `tool/result` event correlated to a call. */
function resultEvent(seq: number, callId: string, value: TaoluTcgaResult) {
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
      error: { name: 'TaoluTcgaError', code },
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
function asEvent(event: ScriptedEvent) {
  return event as unknown as Parameters<typeof DEFINITION.apply>[1]
}

/** Fold a scripted event list through the unit as the registry would. */
function folded(events: readonly ScriptedEvent[]): TaoluTcgaProjectionState {
  // init is declared zero-argument: the unit's state is independent of Session metadata.
  let state = DEFINITION.init()
  for (const event of events) state = DEFINITION.apply(state, asEvent(event))
  return state
}

describe('the taoluTcga fold', () => {
  it('starts empty and ignores unrelated traffic by reference', () => {
    const empty = DEFINITION.init()
    expect(empty).toEqual({ latest: null, pendingCallIds: [], settled: 0 })
    expect(DEFINITION.apply(empty, asEvent(unrelatedResultEvent(1, 'unknown')))).toBe(empty)
    const unrelated = { type: 'user/message', seq: 2, time: 2, data: { content: [{ type: 'text', text: 'hi' }] } } as unknown as ScriptedEvent
    expect(DEFINITION.apply(empty, asEvent(unrelated))).toBe(empty)
  })

  it('keeps another tool\'s call out of the fold', () => {
    const other = { type: 'tool/call', seq: 0, time: 1, data: { turn: 1, step: 1, callId: ToolCallId('x'), name: 'other_tool', arguments: '{}' } }
    expect(folded([other as unknown as ScriptedEvent]).latest).toBeNull()
  })

  it('keeps a call pending until its result lands, then settles it matched', () => {
    const called = folded([callEvent(1, 'call-1')])
    expect(called.latest).toMatchObject({ callId: 'call-1', status: 'running', input: { topic: '乳腺癌' } })
    expect(called.pendingCallIds).toEqual(['call-1'])
    // A repeated call id does not duplicate the pending entry.
    const repeated = folded([callEvent(1, 'call-1'), callEvent(2, 'call-1')])
    expect(repeated.pendingCallIds).toEqual(['call-1'])
    const settled = folded([callEvent(1, 'call-1'), resultEvent(2, 'call-1', matchedEnvelope())])
    expect(settled.latest).toMatchObject({ callId: 'call-1', status: 'matched', outcome: 'matched', completedAt: 2002 })
    expect(settled.latest?.result?.records[0]?.data['主题匹配代码']).toBe('BRCA')
    expect(settled.pendingCallIds).toEqual([])
    expect(settled.settled).toBe(1)
    // The client view validates with its presented status.
    const view = DEFINITION.wire.view(settled)
    expect(projectionSchema.parse(view)).toMatchObject({ tool: TOOL_NAME, pending: 0, settled: 1 })
  })

  it('settles a no_match run with its status and no records', () => {
    const settled = folded([callEvent(1, 'call-1'), resultEvent(2, 'call-1', noMatchEnvelope())])
    expect(settled.latest).toMatchObject({ status: 'no_match', outcome: 'no_match' })
    expect(settled.latest?.result?.records).toEqual([])
  })

  it('renders a failure message from its text blocks alone', () => {
    const failed = failureEvent(1, 'call-1', 'INVALID_INPUT', 'ignored')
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
            content: [{ type: 'text', text: '主题词为空' }, { type: 'image', mediaType: 'image/png', data: 'AA' }],
          }],
        },
      },
    } as unknown as ScriptedEvent
    const state = folded([callEvent(0, 'call-1'), mixed])
    expect(state.latest?.error?.message).toBe('主题词为空')
  })

  it('folds a thrown source failure to its stable code, and an abort to cancelled', () => {
    const missing = folded([callEvent(1, 'call-1'), failureEvent(2, 'call-1', 'SOURCE_MISSING')])
    expect(missing.latest).toMatchObject({
      status: 'failed',
      error: { name: 'TaoluTcgaError', code: 'SOURCE_MISSING' },
    })
    expect(missing.latest?.result).toBeUndefined()
    const cancelled = folded([callEvent(1, 'call-2'), failureEvent(2, 'call-2', 'ABORTED')])
    expect(cancelled.latest).toMatchObject({ status: 'cancelled', error: { code: 'ABORTED' } })
    const invalid = folded([callEvent(1, 'call-3'), failureEvent(2, 'call-3', 'INVALID_INPUT')])
    expect(invalid.latest).toMatchObject({ status: 'failed', error: { code: 'INVALID_INPUT' } })
    expect(invalid.settled).toBe(1)
  })

  it('reports a successful result without readable metadata as failed', () => {
    const event = {
      type: 'tool/result',
      seq: 2,
      time: 2002,
      data: {
        turn: 1,
        step: 1,
        message: createToolResultMessage({ callId: ToolCallId('call-1'), content: [{ type: 'text', text: 'foreign' }], isError: false }),
        meta: { tool: TOOL_NAME, foreign: true },
      },
    } as unknown as ScriptedEvent
    const settled = folded([callEvent(1, 'call-1'), event])
    expect(settled.latest).toMatchObject({ status: 'failed', error: { code: 'RESULT_UNREADABLE' } })
  })

  it('settles a superseded call as history without rewriting the shown record', () => {
    // A → B: both calls land, A's result arrives after B's call.
    const state = folded([
      callEvent(1, 'call-a'),
      callEvent(2, 'call-b'),
      resultEvent(3, 'call-a', matchedEnvelope()),
    ])
    expect(state.latest?.callId).toBe('call-b')
    expect(state.latest?.status).toBe('running')
    expect(state.pendingCallIds).toEqual(['call-b'])
    expect(state.settled).toBe(1)
    const both = folded([
      callEvent(1, 'call-a'),
      callEvent(2, 'call-b'),
      resultEvent(3, 'call-a', matchedEnvelope()),
      resultEvent(4, 'call-b', noMatchEnvelope()),
    ])
    expect(both.latest).toMatchObject({ callId: 'call-b', status: 'no_match' })
    expect(both.settled).toBe(2)
    expect(both.pendingCallIds).toEqual([])
  })

  it('ignores a result whose call it never tracked', () => {
    const state = folded([callEvent(1, 'call-a'), unrelatedResultEvent(2, 'call-z')])
    expect(state.latest?.callId).toBe('call-a')
    expect(state.settled).toBe(0)
    expect(state.pendingCallIds).toEqual(['call-a'])
  })
})

describe('the argument reader', () => {
  it('reads the topic from a well-formed argument payload', () => {
    expect(readInputTopic('{"topic":"乳腺癌"}')).toEqual({ topic: '乳腺癌' })
    expect(readInputTopic('{"topic":42}')).toEqual({ topic: '' })
    expect(readInputTopic('"just a string"')).toEqual({ topic: '' })
    expect(readInputTopic('{"topic":')).toEqual({ topic: '' })
    expect(readInputTopic('')).toEqual({ topic: '' })
  })
})

describe('the presented status', () => {
  it('reads a pending call as running or interrupted, and never rewrites a settled status', () => {
    const running: TaoluTcgaProjectionState['latest'] = {
      callId: 'call-1', input: { topic: '乳腺癌' }, status: 'running', startedAt: 1,
    }
    expect(taoluTcgaStatusOf(running, true)).toBe('running')
    expect(taoluTcgaStatusOf(running, false)).toBe('interrupted')
    expect(taoluTcgaStatusOf(null, true)).toBeNull()
    const settledRun: TaoluTcgaProjectionState['latest'] = {
      callId: 'call-1', input: { topic: '乳腺癌' }, status: 'matched', startedAt: 1, completedAt: 2,
    }
    expect(taoluTcgaStatusOf(settledRun, false)).toBe('matched')
    const failedRun: TaoluTcgaProjectionState['latest'] = {
      callId: 'call-1', input: { topic: '乳腺癌' }, status: 'cancelled', startedAt: 1, completedAt: 2,
      error: { code: 'ABORTED', message: 'cancelled' },
    }
    expect(taoluTcgaStatusOf(failedRun, true)).toBe('cancelled')
  })
})
