/**
 * The `taoluLit` projection unit: the fold correlates a durable `tool/call` with
 * its `tool/result` by `callId`, keeps a call without a result visible as
 * pending, and removes a tracked call from that set the moment its result lands.
 * Each of the three steps owns one segment of the value, and a session written
 * by the historical single-tool build still folds into the run segment. The unit
 * is registered here directly, so the spec covers the fold and the wire value
 * without composing the package's service injections.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import {
  readDraftArgs,
  readInputDiseaseOrTopic,
  readPlanArgs,
  readRunArgs,
  taoluLitProjectionDefinition,
  taoluLitStatusOf,
} from '../src/projection.ts'
import { litMetaFromValue } from '../src/result.ts'
import {
  TAOLU_LIT_DECOMPOSE_TOOL_NAME,
  TAOLU_LIT_EXECUTE_TOOL_NAME,
  TAOLU_LIT_EXPAND_TOOL_NAME,
  TAOLU_LIT_TOOL_NAME,
} from '../src/constants.ts'
import { projectionSchema, projectionStateSchema } from '../src/wire.ts'
import type { TaoluLitPlan, TaoluLitProjectionState, TaoluLitResult } from '../src/types.ts'

const DEFINITION = taoluLitProjectionDefinition
/** Tool name the fold watches for a measured run. */
const TOOL_NAME = TAOLU_LIT_EXECUTE_TOOL_NAME
/** The historical tool name a session written by an earlier build carries. */
const LEGACY_NAME = TAOLU_LIT_TOOL_NAME

/** A settled result envelope as the execution tool would persist it. */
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

/** One expansion plan as the expansion tool would record it. */
const PLAN: TaoluLitPlan = {
  topic: 'breast cancer and TCM',
  relations: ['AND'],
  slots: [
    { term: 'breast cancer', translated: 'breast cancer', expansions: ['breast cancer'], resolution: 'resolved' },
    { term: '中医', translated: 'Traditional Chinese Medicine', expansions: ['Traditional Chinese Medicine', 'TCM'], resolution: 'resolved' },
  ],
  query: '(("breast cancer"[Title/Abstract]) AND ("Traditional Chinese Medicine"[Title/Abstract] OR "TCM"[Title/Abstract]))',
  unmatchedOmit: ['nope'],
}

/**
 * The lossless JSON view of one payload, as a durable event carries it.
 *
 * The enveloping step drops every field the run left absent, so the value that
 * reaches the durable event is the one a session log holds, and the reader's
 * own lossless-JSON check confirms it.
 * @param payload - the settled envelope.
 * @returns the metadata payload, verified as lossless JSON.
 */
function metaOf(payload: Record<string, unknown>): JsonValue {
  const lossless = Object.fromEntries(Object.entries(payload).filter(([, field]) => field !== undefined))
  if (!isJsonValue(lossless)) throw new Error('the literature metadata payload is not lossless JSON')
  return lossless as JsonValue
}

/** The persisted envelope of one measured run. */
function runMeta(value: TaoluLitResult): JsonValue {
  return metaOf(litMetaFromValue(value))
}

/**
 * The persisted envelope of one run written by the historical single-tool build:
 * the same payload under the tool name that build registered.
 * @param value - the settled envelope.
 * @returns the metadata payload a pre-split session carries.
 */
function legacyRunMeta(value: TaoluLitResult): JsonValue {
  const payload = litMetaFromValue(value) as unknown as Record<string, unknown>
  return metaOf({ ...payload, tool: LEGACY_NAME })
}

/** The persisted envelope of one drafting call. */
function draftMeta(topic: string, terms: string[], relations: string[]): JsonValue {
  return metaOf({ tool: TAOLU_LIT_DECOMPOSE_TOOL_NAME, metaVersion: 1, draft: { topic, terms, relations } })
}

/** The persisted envelope of one expansion call. */
function planMeta(plan: TaoluLitPlan): JsonValue {
  return metaOf({ tool: TAOLU_LIT_EXPAND_TOOL_NAME, metaVersion: 1, plan })
}

/** One `tool/call` event for one of this capability's tool names. */
function callEvent(seq: number, callId: string, name = TOOL_NAME, args = '{"topic":"breast cancer","query":"(breast cancer)","primaryTerm":"breast cancer"}') {
  return { type: 'tool/call', seq, time: 1000 + seq, data: { turn: 1, step: 1, callId: ToolCallId(callId), name, arguments: args } }
}

/** One successful `tool/result` event correlated to a call. */
function resultEvent(seq: number, callId: string, meta: JsonValue) {
  return {
    type: 'tool/result',
    seq,
    time: 2000 + seq,
    data: {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId(callId), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta,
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
  it('serves the three segments through the composed registry', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    ctx.sessionProjections.register(DEFINITION)
    const session = ctx.sessions.create(SessionId('literature'))
    // Each call's own event carries the seq its result must cite; a folded
    // `session.seq` read would be the NEXT seq, which provenance rejects.
    const draft = session.append('tool/call', {
      turn: 1,
      step: 1,
      callId: ToolCallId('d1'),
      name: TAOLU_LIT_DECOMPOSE_TOOL_NAME,
      arguments: '{"topic":"breast cancer and TCM","terms":["breast cancer","中医"],"relations":["AND"]}',
    })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId('d1'), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: draftMeta('breast cancer and TCM', ['breast cancer', '中医'], ['AND']),
    }, { surfaceOp: 'append', sourceEventSeqs: [draft.seq] })
    const plan = session.append('tool/call', {
      turn: 1,
      step: 1,
      callId: ToolCallId('p1'),
      name: TAOLU_LIT_EXPAND_TOOL_NAME,
      arguments: JSON.stringify({ topic: 'breast cancer and TCM', terms: [{ text: 'breast cancer' }, { text: '中医' }], relations: ['AND'] }),
    })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId('p1'), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: planMeta(PLAN),
    }, { surfaceOp: 'append', sourceEventSeqs: [plan.seq] })
    const run = session.append('tool/call', {
      turn: 1,
      step: 1,
      callId: ToolCallId('r1'),
      name: TOOL_NAME,
      arguments: '{"topic":"breast cancer","query":"(breast cancer)","primaryTerm":"breast cancer"}',
    })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId('r1'), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: runMeta(envelope()),
    }, { surfaceOp: 'append', sourceEventSeqs: [run.seq] })

    const value = ctx.sessionProjections.snapshot(session).values.taoluLit
    expect(value?.metaVersion).toBe(1)
    expect(value?.draft?.tool).toBe(TAOLU_LIT_DECOMPOSE_TOOL_NAME)
    expect(value?.draft?.draft).toEqual({ topic: 'breast cancer and TCM', terms: ['breast cancer', '中医'], relations: ['AND'] })
    expect(value?.draft?.input).toEqual({ topic: 'breast cancer and TCM', terms: ['breast cancer', '中医'], relations: ['AND'] })
    expect(value?.plan?.plan?.query).toBe(PLAN.query)
    expect(value?.plan?.input.omit).toEqual([])
    expect(value?.run?.callId).toBe('r1')
    expect(value?.run?.status).toBe('completed')
    expect(value?.run?.volume?.totalResults).toBe(5000)
    expect(value?.run?.input).toEqual({ topic: 'breast cancer', query: '(breast cancer)', primaryTerm: 'breast cancer' })
    expect(value?.pending).toBe(0)
    expect(value?.settled).toBe(3)
    // The served value is exactly what the wire schema admits.
    expect(projectionSchema.safeParse(value).success).toBe(true)
    expect(projectionStateSchema.safeParse(DEFINITION.init()).success).toBe(true)
    await ctx.fiber.dispose()
  })

  it('declares the fold state version the segment change requires', () => {
    // A persisted row at version 1 is discarded and the unit refolds the log,
    // which is the cold replay that reads a session written before the split.
    expect(DEFINITION.stateVersion).toBe(2)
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
    expect(state.run?.callId).toBe('c1')
    expect(state.run?.status).toBe('running')
    expect(state.pendingCallIds).toEqual(['c1'])
    expect(state.settled).toBe(0)
  })

  it('ignores another tool\'s call, an unrelated event, and a repeated call id', () => {
    const other = { type: 'tool/call', seq: 0, time: 1, data: { turn: 1, step: 1, callId: ToolCallId('x'), name: 'other_tool', arguments: '{}' } }
    expect(fold([other as unknown as ScriptedEvent]).run).toBeNull()
    // An event this unit does not fold returns the same state reference, so the
    // registry's change feed does no work for unrelated traffic.
    const start = fold([callEvent(0, 'c1')])
    const unrelated = { type: 'user/message', seq: 2, time: 2, data: { content: [{ type: 'text', text: 'hi' }] } } as unknown as ScriptedEvent
    expect(DEFINITION.apply(start, asEvent(unrelated))).toBe(start)
    const repeated = fold([callEvent(0, 'c1'), callEvent(1, 'c1')])
    expect(repeated.pendingCallIds).toEqual(['c1'])
    expect(repeated.run?.callId).toBe('c1')
  })

  it('settles a superseded call when a later call is the segment\'s current one', () => {
    const state = fold([
      callEvent(0, 'A'),
      callEvent(1, 'B'),
      resultEvent(2, 'A', runMeta(envelope({ conclusion: 'A settled' }))),
    ])
    // A leaves the pending set and counts as settled; the run segment is B.
    expect(state.pendingCallIds).toEqual(['B'])
    expect(state.settled).toBe(1)
    expect(state.run?.callId).toBe('B')
    expect(state.run?.status).toBe('running')

    const afterB = fold([
      callEvent(0, 'A'),
      callEvent(1, 'B'),
      resultEvent(2, 'A', runMeta(envelope())),
      resultEvent(3, 'B', runMeta(envelope({ outcome: 'conditional', conclusion: 'B settled' }))),
    ])
    expect(afterB.pendingCallIds).toEqual([])
    expect(afterB.settled).toBe(2)
    expect(afterB.run?.callId).toBe('B')
    expect(afterB.run?.conclusion).toBe('B settled')
    expect(afterB.run?.status).toBe('conditional')
  })

  it('keeps each segment independent when their calls interleave', () => {
    const state = fold([
      callEvent(0, 'd1', TAOLU_LIT_DECOMPOSE_TOOL_NAME, '{"topic":"t","terms":["a"],"relations":[]}'),
      callEvent(1, 'r1'),
      callEvent(2, 'p1', TAOLU_LIT_EXPAND_TOOL_NAME, '{"topic":"t","terms":[{"text":"a"}],"relations":[]}'),
      resultEvent(3, 'd1', draftMeta('t', ['a'], [])),
      failureEvent(4, 'p1', 'RELATIONS_LENGTH_MISMATCH', 'term slot 1 is blank'),
      resultEvent(5, 'r1', runMeta(envelope())),
    ])
    expect(state.draft?.status).toBe('completed')
    expect(state.draft?.draft).toEqual({ topic: 't', terms: ['a'], relations: [] })
    expect(state.plan?.status).toBe('failed')
    expect(state.plan?.error?.code).toBe('RELATIONS_LENGTH_MISMATCH')
    expect(state.plan?.error?.message).toBe('term slot 1 is blank')
    expect(state.plan?.plan).toBeUndefined()
    expect(state.run?.status).toBe('completed')
    expect(state.settled).toBe(3)
    expect(projectionStateSchema.safeParse(state).success).toBe(true)
  })

  it('maps a cancelled and a failed durable error to their statuses', () => {
    const cancelled = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'ABORTED', 'Error: tool call aborted')])
    expect(cancelled.run?.status).toBe('cancelled')
    expect(cancelled.run?.error?.code).toBe('ABORTED')
    expect(cancelled.pendingCallIds).toEqual([])
    expect(cancelled.settled).toBe(1)

    const registryCancelled = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'ABORTED_BEFORE_DISPATCH')])
    expect(registryCancelled.run?.status).toBe('cancelled')

    const ownCancelled = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'CANCELLED')])
    expect(ownCancelled.run?.status).toBe('cancelled')

    const failed = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'PUBMED_UNAVAILABLE', 'PubMed down')])
    expect(failed.run?.status).toBe('failed')
    expect(failed.run?.error?.message).toBe('PubMed down')

    const unknown = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'SOMETHING_ELSE')])
    expect(unknown.run?.status).toBe('failed')
    expect(unknown.run?.error?.code).toBe('SOMETHING_ELSE')

    const unnamed = fold([callEvent(0, 'c1'), { type: 'tool/result', seq: 1, time: 1, data: { turn: 1, step: 1, message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'x' }], isError: true }) } } as unknown as ScriptedEvent])
    expect(unnamed.run?.status).toBe('failed')
    expect(unnamed.run?.error?.code).toBe('TOOL_FAILED')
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
    expect(state.run?.error?.message).toBe('PubMed down')
  })

  it('reports a successful result without readable metadata as unreadable, never completed', () => {
    const state = fold([
      callEvent(0, 'c1'),
      unrelatedResultEvent(1, 'c1'),
    ])
    expect(state.run?.status).toBe('failed')
    expect(state.run?.error?.code).toBe('RESULT_UNREADABLE')
  })

  it('reports a drafting result whose payload belongs to another step as unreadable', () => {
    const state = fold([
      callEvent(0, 'd1', TAOLU_LIT_DECOMPOSE_TOOL_NAME, '{"topic":"t","terms":["a"],"relations":[]}'),
      resultEvent(1, 'd1', runMeta(envelope())),
    ])
    expect(state.draft?.status).toBe('failed')
    expect(state.draft?.error?.code).toBe('RESULT_UNREADABLE')
    expect(state.draft?.draft).toBeUndefined()
  })

  it('reports an expansion result whose payload belongs to another step as unreadable', () => {
    const state = fold([
      callEvent(0, 'p1', TAOLU_LIT_EXPAND_TOOL_NAME, '{"topic":"t","terms":[{"text":"a"}],"relations":[]}'),
      resultEvent(1, 'p1', draftMeta('t', ['a'], [])),
    ])
    expect(state.plan?.status).toBe('failed')
    expect(state.plan?.error?.code).toBe('RESULT_UNREADABLE')
    expect(state.plan?.error?.message).toContain('literature plan metadata')
    expect(state.plan?.plan).toBeUndefined()
  })

  it('settles a refused drafting call from the code the registry reported', () => {
    const state = fold([
      callEvent(0, 'd1', TAOLU_LIT_DECOMPOSE_TOOL_NAME, '{"topic":"t","terms":["a","b"],"relations":[]}'),
      failureEvent(1, 'd1', 'RELATIONS_LENGTH_MISMATCH', 'relations must carry 1 operators for 2 term slots, got 0'),
    ])
    expect(state.draft?.status).toBe('failed')
    expect(state.draft?.error?.code).toBe('RELATIONS_LENGTH_MISMATCH')
    expect(state.draft?.error?.name).toBe('TaoluLitError')
    expect(state.draft?.error?.message).toContain('relations must carry 1 operators')
  })

  it('leaves the previous terminal record untouched for an untracked result', () => {
    const state = fold([
      callEvent(0, 'c1'),
      resultEvent(1, 'c1', runMeta(envelope({ outcome: 'no_results', conclusion: 'done' }))),
      unrelatedResultEvent(9, 'stale'),
    ])
    expect(state.run?.callId).toBe('c1')
    expect(state.run?.status).toBe('no_results')
    expect(state.settled).toBe(1)
  })

  it('presents a pending call as running while the Session runs and interrupted after it does not', () => {
    const state = fold([callEvent(0, 'c1')])
    expect(taoluLitStatusOf(state.run, true)).toBe('running')
    expect(taoluLitStatusOf(state.run, false)).toBe('interrupted')
    const settled = fold([callEvent(0, 'c1'), resultEvent(1, 'c1', runMeta(envelope({ outcome: 'completed' })))])
    expect(taoluLitStatusOf(settled.run, false)).toBe('completed')
    expect(taoluLitStatusOf(null, true)).toBeNull()
  })
})

describe('historical sessions', () => {
  it('folds the old tool name into the run segment with every field it was written with', () => {
    const state = fold([
      callEvent(0, 'legacy-1', LEGACY_NAME, '{"diseaseOrTopic":"breast cancer"}'),
      resultEvent(1, 'legacy-1', legacyRunMeta(envelope())),
    ])
    expect(state.run?.tool).toBe(LEGACY_NAME)
    // The historical call stated the topic under its own field name; the record
    // keeps that topic and has no confirmed expression of its own.
    expect(state.run?.input).toEqual({ topic: 'breast cancer', query: '', primaryTerm: '' })
    expect(state.run?.outcome).toBe('completed')
    expect(state.run?.topic).toBe('breast cancer')
    expect(state.run?.query).toBe('(breast cancer)')
    expect(state.run?.volume?.totalResults).toBe(5000)
    expect(state.run?.duplicateCheck?.evidenceLevel).toBe('clear_coverage')
    expect(state.run?.conclusion).toBe('completed')
    expect(state.draft).toBeNull()
    expect(state.plan).toBeNull()
    expect(projectionStateSchema.safeParse(state).success).toBe(true)
  })

  it('leaves the drafting segments empty for a session that only ever ran the old tool', () => {
    const state = fold([callEvent(0, 'legacy-2', LEGACY_NAME, '{"diseaseOrTopic":"zika virus"}')])
    expect(state.run?.status).toBe('running')
    expect(state.run?.input.topic).toBe('zika virus')
    expect(state.settled).toBe(0)
  })
})

describe('argument read-back', () => {
  it('reads the request field from a historical argument string, tolerating a truncated one', () => {
    expect(readInputDiseaseOrTopic('{"diseaseOrTopic":"HIV/AIDS"}')).toBe('HIV/AIDS')
    expect(readInputDiseaseOrTopic('{"diseaseOrTopic":42}')).toBe('')
    expect(readInputDiseaseOrTopic('{"diseaseOrTopic"')).toBe('')
    expect(readInputDiseaseOrTopic('null')).toBe('')
    expect(readInputDiseaseOrTopic('[]')).toBe('')
  })

  it('reads a drafting call back, dropping operators outside the vocabulary', () => {
    expect(readDraftArgs('{"topic":"t","terms":["a","b"],"relations":["AND","XOR"]}'))
      .toEqual({ topic: 't', terms: ['a', 'b'], relations: ['AND'] })
    expect(readDraftArgs('not json')).toEqual({ topic: '', terms: [], relations: [] })
    expect(readDraftArgs('{"topic":"t","terms":"a","relations":{}}')).toEqual({ topic: 't', terms: [], relations: [] })
  })

  it('reads an expansion call back with its proposals and its omit list', () => {
    expect(readPlanArgs('{"topic":"t","terms":[{"text":"a","translated":"A","synonyms":["b"],"meshTerms":["C"]},{"text":"c"}],"relations":["AND"],"omit":["b"]}'))
      .toEqual({
        topic: 't',
        // A proposal field that carries nothing is omitted rather than recorded
        // as an empty claim.
        terms: [{ text: 'a', translated: 'A', synonyms: ['b'], meshTerms: ['C'] }, { text: 'c' }],
        relations: ['AND'],
        omit: ['b'],
      })
    expect(readPlanArgs('{}')).toEqual({ topic: '', terms: [], relations: [], omit: [] })
    expect(readPlanArgs('{"terms":[null,"a"]}').terms).toEqual([{ text: '' }, { text: '' }])
  })

  it('reads an execution call back, and the historical one under its own field name', () => {
    expect(readRunArgs(TOOL_NAME, '{"topic":"t","query":"q","primaryTerm":"p"}'))
      .toEqual({ topic: 't', query: 'q', primaryTerm: 'p' })
    expect(readRunArgs(TOOL_NAME, '{"diseaseOrTopic":"t"}'))
      .toEqual({ topic: '', query: '', primaryTerm: '' })
    expect(readRunArgs(LEGACY_NAME, '{"diseaseOrTopic":"t"}'))
      .toEqual({ topic: 't', query: '', primaryTerm: '' })
  })

  it('reads an over-long argument at its protocol bound rather than recording an unservable one', () => {
    expect(readDraftArgs(JSON.stringify({ topic: 'x'.repeat(400), terms: ['y'.repeat(200)], relations: [] })))
      .toEqual({ topic: 'x'.repeat(300), terms: ['y'.repeat(128)], relations: [] })
    expect(readRunArgs(TOOL_NAME, JSON.stringify({ query: 'q'.repeat(5000) })).query).toHaveLength(4096)
    // More slots than the structure admits are cut to the protocol's bound.
    expect(readDraftArgs(JSON.stringify({ terms: Array.from({ length: 12 }, (_, index) => `t${String(index)}`) })).terms).toHaveLength(8)
  })
})
