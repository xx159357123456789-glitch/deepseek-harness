/**
 * The `taoluScheme` projection unit: the fold correlates a durable
 * `tool/call` with its `tool/result` by `callId`, keeps a call without a
 * result visible as pending, maps each envelope status to its own run
 * status — a draft with pending slots stays `generated_with_pending` — and
 * reads the template id from the durable arguments.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { TAOLU_SCHEME_META_VERSION, TAOLU_SCHEME_TOOL_NAME } from '../src/constants.ts'
import { readInputTemplateId, taoluSchemeProjectionDefinition, taoluSchemeStatusOf } from '../src/projection.ts'
import type { TaoluSchemeProjectionState } from '../src/types.ts'
import type { TaoluSchemeResult } from '../src/wire.ts'

const DEFINITION = taoluSchemeProjectionDefinition
/** Tool name the fold watches; the same identity the tool registers. */
const TOOL_NAME = TAOLU_SCHEME_TOOL_NAME

/** One settled scheme-generation result. */
function result(overrides: Partial<TaoluSchemeResult> = {}): TaoluSchemeResult {
  return {
    status: 'generated',
    metaVersion: TAOLU_SCHEME_META_VERSION,
    tool: TOOL_NAME,
    generatedAt: '2026-10-14T00:00:00Z',
    templateId: 'TEST/示例方案',
    templateFile: '示例方案.docx',
    templateSha256: 'a'.repeat(64),
    outputPath: '/tmp/out/示例方案.draft-20261014-000000-abcdef12.docx',
    outputBytes: 2048,
    filledSlots: 3,
    pendingSlots: [],
    hasPending: false,
    report: {
      gates: [
        { id: 'structure', ok: true, detail: 'docx 可回读' },
        { id: 'zero_residue', ok: true, detail: '正文零残留' },
        { id: 'slot_closure', ok: true, detail: '槽名封闭' },
        { id: 'count_alignment', ok: true, detail: '计数对齐' },
      ],
      slots: [{ slot: '研究对象', source: 'values', pending: false, replacements: 1 }],
      pendingSlots: [],
      commentsResidue: [],
      paragraphsOriginal: 3,
      paragraphsOutput: 3,
    },
    conclusion: '方案草稿已生成并通过自检。',
    limitations: ['草稿仅供内部评审。'],
    ...overrides,
  }
}

/** One result as a durable event carries it. */
function meta(value: TaoluSchemeResult): JsonValue {
  const parsed: unknown = JSON.parse(JSON.stringify(value))
  if (!isJsonValue(parsed)) throw new Error('the scheme metadata payload is not lossless JSON')
  // isJsonValue is a boolean check rather than a type guard; the throw above is
  // the narrowing, so the cast only restates what was just verified.
  return parsed as JsonValue
}

/** One `tool/call` event for the scheme tool. */
function callEvent(seq: number, callId: string, args = '{"templateId":"TEST/示例方案"}') {
  return { type: 'tool/call', seq, time: 1000 + seq, data: { turn: 1, step: 1, callId: ToolCallId(callId), name: TOOL_NAME, arguments: args } }
}

/** One successful `tool/result` event correlated to a call. */
function resultEvent(seq: number, callId: string, value: TaoluSchemeResult) {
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
      error: { name: 'TaoluSchemeError', code },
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
function fold(events: readonly ScriptedEvent[]): TaoluSchemeProjectionState {
  // init takes no arguments: the unit's state is independent of Session metadata.
  let state = DEFINITION.init()
  for (const event of events) state = DEFINITION.apply(state, event as unknown as SessionEvent)
  return state
}

describe('taoluScheme projection unit', () => {
  it('serves the latest settled call through the composed registry', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    ctx.sessionProjections.register(DEFINITION)
    const session = ctx.sessions.create(SessionId('scheme'))
    const call = session.append('tool/call', { turn: 1, step: 1, callId: ToolCallId('c1'), name: TOOL_NAME, arguments: '{"templateId":"TEST/示例方案"}' })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: meta(result({ status: 'generated_with_pending', hasPending: true, pendingSlots: ['[数据集]'] })),
    }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
    const value = ctx.sessionProjections.snapshot(session).values.taoluScheme
    expect(value?.tool).toBe(TOOL_NAME)
    expect(value?.latest?.callId).toBe('c1')
    expect(value?.latest?.status).toBe('generated_with_pending')
    expect(value?.latest?.input).toEqual({ templateId: 'TEST/示例方案' })
    expect(value?.latest?.result?.outputPath).toContain('.docx')
    expect(value?.latest?.result?.pendingSlots).toEqual(['[数据集]'])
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
    expect(ctx.sessionProjections.snapshot(session).values.taoluScheme).toBeDefined()
    dispose()
    expect(ctx.sessionProjections.snapshot(session).values.taoluScheme).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('maps each envelope status to its own run status', () => {
    const plain = fold([callEvent(0, 'c1'), resultEvent(1, 'c1', result())])
    expect(plain.latest?.status).toBe('generated')
    const pending = fold([callEvent(0, 'c1'), resultEvent(1, 'c1', result({ status: 'generated_with_pending', hasPending: true, pendingSlots: ['[英文名]'] }))])
    expect(pending.latest?.status).toBe('generated_with_pending')
    expect(pending.latest?.error).toBeUndefined()
  })

  it('reports a successful result with no readable metadata as unreadable, never generated', () => {
    const state = fold([callEvent(0, 'c1'), bareResultEvent(1, 'c1')])
    expect(state.latest?.status).toBe('failed')
    expect(state.latest?.error?.code).toBe('RESULT_UNREADABLE')
  })

  it('ignores another tool\'s call, an untracked result, an unrelated event, and a repeated call id', () => {
    const other = { type: 'tool/call', seq: 0, time: 1, data: { turn: 1, step: 1, callId: ToolCallId('x'), name: 'other_tool', arguments: '{}' } }
    expect(fold([other as unknown as ScriptedEvent]).latest).toBeNull()
    // A result for a call this unit never saw settles nothing.
    expect(fold([resultEvent(0, 'c99', result())]).latest).toBeNull()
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
      resultEvent(2, 'A', result({ templateId: 'TEST/先发的' })),
    ])
    expect(state.pendingCallIds).toEqual(['B'])
    expect(state.settled).toBe(1)
    expect(state.latest?.callId).toBe('B')
    expect(state.latest?.status).toBe('running')

    const afterB = fold([
      callEvent(0, 'A'),
      callEvent(1, 'B'),
      resultEvent(2, 'A', result({ templateId: 'TEST/先发的' })),
      resultEvent(3, 'B', result()),
    ])
    expect(afterB.pendingCallIds).toEqual([])
    expect(afterB.settled).toBe(2)
    expect(afterB.latest?.status).toBe('generated')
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
            content: [{ type: 'text', text: '槽名越界' }, { type: 'image', mediaType: 'image/png', data: 'AA' }],
          }],
        },
      },
    } as unknown as ScriptedEvent
    expect(fold([callEvent(0, 'c1'), mixed]).latest?.error?.message).toBe('槽名越界')
  })

  it('maps a cancelled and a failed durable error to their statuses', () => {
    expect(fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'ABORTED')]).latest?.status).toBe('cancelled')
    expect(fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'ABORTED_BEFORE_DISPATCH')]).latest?.status).toBe('cancelled')
    expect(fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'CANCELLED')]).latest?.status).toBe('cancelled')

    const failed = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'SELF_CHECK_FAILED', '门红')])
    expect(failed.latest?.status).toBe('failed')
    expect(failed.latest?.error?.message).toBe('门红')

    const unknown = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'SOMETHING_ELSE')])
    expect(unknown.latest?.status).toBe('failed')
    expect(unknown.latest?.error?.code).toBe('SOMETHING_ELSE')

    const unnamed = fold([callEvent(0, 'c1'), { type: 'tool/result', seq: 1, time: 1, data: { turn: 1, step: 1, message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'x' }], isError: true }) } } as unknown as ScriptedEvent])
    expect(unnamed.latest?.error?.code).toBe('TOOL_FAILED')
  })

  it('presents a pending call as running while the Session runs and interrupted after it does not', () => {
    const state = fold([callEvent(0, 'c1')])
    expect(taoluSchemeStatusOf(state.latest, true)).toBe('running')
    expect(taoluSchemeStatusOf(state.latest, false)).toBe('interrupted')
    expect(taoluSchemeStatusOf(fold([callEvent(0, 'c1'), resultEvent(1, 'c1', result())]).latest, false)).toBe('generated')
    expect(taoluSchemeStatusOf(null, true)).toBeNull()
  })

  it('reads the template id from a durable argument string', () => {
    expect(readInputTemplateId('{"templateId":"TEST/示例方案"}')).toEqual({ templateId: 'TEST/示例方案' })
    expect(readInputTemplateId('{}')).toEqual({ templateId: '' })
    expect(readInputTemplateId('{"templateId":42}')).toEqual({ templateId: '' })
    expect(readInputTemplateId('{"templateId"')).toEqual({ templateId: '' })
    expect(readInputTemplateId('null')).toEqual({ templateId: '' })
  })
})
