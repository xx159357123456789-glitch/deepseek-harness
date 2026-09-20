/**
 * The `taoluMr` projection unit: the fold correlates a durable `tool/call`
 * with its `tool/result` by `callId`, keeps a call without a result visible as
 * pending, maps each envelope status to its own run status — a catalog summary
 * and a search that matched are both `completed` — and reads the query from
 * the durable arguments, where an absent query is the summary call.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { TAOLU_MR_META_VERSION, TAOLU_MR_TOOL_NAME } from '../src/constants.ts'
import { readInputQuery, taoluMrProjectionDefinition, taoluMrStatusOf } from '../src/projection.ts'
import type { TaoluMrProjectionState } from '../src/types.ts'
import type { TaoluMrResult, TaoluMrSourceStamp } from '../src/wire.ts'

const DEFINITION = taoluMrProjectionDefinition
/** Tool name the fold watches; the same identity the tool registers. */
const TOOL_NAME = TAOLU_MR_TOOL_NAME

/** One read catalog's stamp, as a settled result reports it. */
function stamp(overrides: Partial<TaoluMrSourceStamp> = {}): TaoluMrSourceStamp {
  return {
    source: 'ukb',
    file: 'UKB.xlsx',
    sha256: 'a'.repeat(64),
    modifiedAt: '2026-01-01T00:00:00Z',
    byteSize: 1024,
    sheet: 'Sheet1',
    totalDataRows: 2,
    rowsRead: 2,
    rowsTruncated: false,
    rowsWithoutAccession: 0,
    license: { columnPresent: false, agreed: null, notAgreed: null, undeclared: null },
    ...overrides,
  }
}

/** One settled catalog-search result. */
function result(overrides: Partial<TaoluMrResult> = {}): TaoluMrResult {
  return {
    status: 'matches',
    metaVersion: TAOLU_MR_META_VERSION,
    tool: TOOL_NAME,
    queriedAt: '2026-01-01T00:00:00Z',
    query: 'Parkinson',
    conclusion: 'Found 1 candidate outcome GWAS entry matching "Parkinson" across the three catalogs.',
    limitations: ['A catalog hit states only that the catalog lists candidate outcome GWAS entries matching the query.'],
    sources: [stamp()],
    matches: [{
      source: 'ukb',
      file: 'UKB.xlsx',
      sheet: 'Sheet1',
      rowNumber: 2,
      accession: 'G6_PARKINSON',
      phenotype: "Parkinson's disease",
      title: null,
      population: null,
      sampleSize: null,
      licenseStatus: 'unknown',
      matchedField: 'phenotype',
    }],
    matchedTotal: 1,
    matchesTruncated: false,
    ...overrides,
  }
}

/**
 * One result as a durable event carries it.
 * @param value - the settled result.
 * @returns the metadata payload, verified as lossless JSON.
 */
function meta(value: TaoluMrResult): JsonValue {
  const parsed: unknown = JSON.parse(JSON.stringify(value))
  if (!isJsonValue(parsed)) throw new Error('the MR metadata payload is not lossless JSON')
  return parsed as JsonValue
}

/** One `tool/call` event for the MR tool. */
function callEvent(seq: number, callId: string, args = '{"query":"Parkinson"}') {
  return { type: 'tool/call', seq, time: 1000 + seq, data: { turn: 1, step: 1, callId: ToolCallId(callId), name: TOOL_NAME, arguments: args } }
}

/** One successful `tool/result` event correlated to a call. */
function resultEvent(seq: number, callId: string, value: TaoluMrResult) {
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
      error: { name: 'TaoluMrError', code },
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
function fold(events: readonly ScriptedEvent[]): TaoluMrProjectionState {
  // init takes no arguments: the unit's state is independent of Session metadata.
  let state = DEFINITION.init()
  for (const event of events) state = DEFINITION.apply(state, event as unknown as SessionEvent)
  return state
}

describe('taoluMr projection unit', () => {
  it('serves the latest settled call through the composed registry', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    ctx.sessionProjections.register(DEFINITION)
    const session = ctx.sessions.create(SessionId('mr'))
    const call = session.append('tool/call', { turn: 1, step: 1, callId: ToolCallId('c1'), name: TOOL_NAME, arguments: '{"query":"Parkinson"}' })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: meta(result()),
    }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
    const value = ctx.sessionProjections.snapshot(session).values.taoluMr
    expect(value?.tool).toBe(TOOL_NAME)
    expect(value?.latest?.callId).toBe('c1')
    expect(value?.latest?.status).toBe('completed')
    expect(value?.latest?.input).toEqual({ query: 'Parkinson' })
    expect(value?.latest?.result?.matchedTotal).toBe(1)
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
    expect(ctx.sessionProjections.snapshot(session).values.taoluMr).toBeDefined()
    dispose()
    expect(ctx.sessionProjections.snapshot(session).values.taoluMr).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('maps each envelope status to its own run status', () => {
    const summary = fold([callEvent(0, 'c1', '{}'), resultEvent(1, 'c1', result({ status: 'catalog_summary', query: null, matches: [], matchedTotal: 0 }))])
    expect(summary.latest?.status).toBe('completed')
    expect(summary.latest?.input).toEqual({ query: '' })

    const none = fold([callEvent(0, 'c1'), resultEvent(1, 'c1', result({ status: 'no_match', matches: [], matchedTotal: 0 }))])
    expect(none.latest?.status).toBe('no_match')
    expect(none.latest?.error).toBeUndefined()

    const cjk = fold([callEvent(0, 'c1'), resultEvent(1, 'c1', result({ status: 'need_english_query', query: '帕金森', matches: [], matchedTotal: 0 }))])
    expect(cjk.latest?.status).toBe('need_english_query')
    expect(cjk.latest?.error).toBeUndefined()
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
      resultEvent(2, 'A', result({ query: 'first' })),
    ])
    expect(state.pendingCallIds).toEqual(['B'])
    expect(state.settled).toBe(1)
    expect(state.latest?.callId).toBe('B')
    expect(state.latest?.status).toBe('running')

    const afterB = fold([
      callEvent(0, 'A'),
      callEvent(1, 'B'),
      resultEvent(2, 'A', result({ query: 'first' })),
      resultEvent(3, 'B', result({ status: 'no_match', matches: [], matchedTotal: 0 })),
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

    const failed = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'INVALID_CATALOG', 'drifted')])
    expect(failed.latest?.status).toBe('failed')
    expect(failed.latest?.error?.message).toBe('drifted')

    const unknown = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'SOMETHING_ELSE')])
    expect(unknown.latest?.status).toBe('failed')
    expect(unknown.latest?.error?.code).toBe('SOMETHING_ELSE')

    const unnamed = fold([callEvent(0, 'c1'), { type: 'tool/result', seq: 1, time: 1, data: { turn: 1, step: 1, message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'x' }], isError: true }) } } as unknown as ScriptedEvent])
    expect(unnamed.latest?.error?.code).toBe('TOOL_FAILED')
  })

  it('presents a pending call as running while the Session runs and interrupted after it does not', () => {
    const state = fold([callEvent(0, 'c1')])
    expect(taoluMrStatusOf(state.latest, true)).toBe('running')
    expect(taoluMrStatusOf(state.latest, false)).toBe('interrupted')
    expect(taoluMrStatusOf(fold([callEvent(0, 'c1'), resultEvent(1, 'c1', result())]).latest, false)).toBe('completed')
    expect(taoluMrStatusOf(null, true)).toBeNull()
  })

  it('reads the query from a durable argument string, where an absent query is the summary call', () => {
    expect(readInputQuery('{"query":"Parkinson"}')).toEqual({ query: 'Parkinson' })
    expect(readInputQuery('{}')).toEqual({ query: '' })
    expect(readInputQuery('{"query":42}')).toEqual({ query: '' })
    expect(readInputQuery('{"query"')).toEqual({ query: '' })
    expect(readInputQuery('null')).toEqual({ query: '' })
  })
})
