/**
 * The `taoluMimic` projection unit: the fold correlates a durable `tool/call`
 * with its `tool/result` by `callId`, keeps a call without a result visible as
 * pending, maps each settled envelope status to its own run status, and keeps
 * a successful result this build cannot read as `legacy` rather than as a
 * failure — including a nested call, which never persists an envelope.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { readInputDefinition, taoluMimicProjectionDefinition, taoluMimicStatusOf } from '../src/projection.ts'
import { mimicMetaFromValue } from '../src/result.ts'
import { TAOLU_MIMIC_TOOL_NAME } from '../src/constants.ts'
import type { TaoluMimicFeasibilityResult, TaoluMimicMeta, TaoluMimicProjectionState } from '../src/types.ts'
import { projectionSchema } from '../src/wire.ts'

const DEFINITION = taoluMimicProjectionDefinition
/** Tool name the fold watches; the same identity the tool registers. */
const TOOL_NAME = TAOLU_MIMIC_TOOL_NAME

/** One settled feasibility value as the tool produces it. */
function feasibility(overrides: Partial<TaoluMimicFeasibilityResult> = {}): TaoluMimicFeasibilityResult {
  return {
    provenance: {
      sourceId: 'mimic-fixture', query: 'sepsis-icu', queriedAt: '2026-01-01T00:00:00.000Z',
      dataVersion: 'MIMIC-IV 3.0', toolName: TOOL_NAME,
    },
    status: 'observed',
    metaVersion: 1,
    tool: TOOL_NAME,
    conclusion: '在声明的 MIMIC 来源上完成逐步骤漏斗计数：最终 1234 例，超过 1000，判定为可行。',
    limitations: ['漏斗计数是只读聚合查询的瞬时结果，不等于研究可用的合格样本量。'],
    cohortId: 'sepsis-icu',
    basePopulation: 'icu',
    definitionHash: 'sha256:abc',
    source: { id: 'mimic-fixture', locator: 'mimic://fixture', version: 'MIMIC-IV 3.0' },
    knowledgeBase: {
      entries: [{ kind: 'icd_codes', name: 'icd_codes.json', sha256: 'deadbeef', bytes: 12 }],
      icdDiseaseNames: ['脓毒症 (Sepsis)'],
      icdDiseaseNamesTruncated: false,
      icdCodeEntryCount: 1,
    },
    fieldAvailability: [{ schema: 'mimiciv_icu', table: 'icustays', column: null, available: true }],
    funnel: [
      { criterionId: 'base_population', label: 'ICU population', executed: true, count: 5000, excluded: 0 },
      { criterionId: 'sepsis', label: '脓毒症', executed: true, count: 1234, excluded: 3766 },
    ],
    finalCount: 1234,
    verdict: 'met',
    threshold: { operator: 'gt', value: 1000 },
    observedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

/** One settled degraded value: the source lacks a required field. */
function degraded(): TaoluMimicFeasibilityResult {
  const base = feasibility({
    status: 'incomplete_source',
    conclusion: '配置的 MIMIC 来源缺少本人群定义所依赖的字段，本次未执行漏斗计数。',
    funnel: [
      { criterionId: 'base_population', label: 'ICU population', executed: false },
      { criterionId: 'sepsis', label: '脓毒症', executed: false },
    ],
    verdict: 'unable_to_determine',
  })
  const { finalCount: _omitted, ...degradedResult } = base
  return degradedResult
}

/**
 * The lossless JSON view of one envelope, as a durable event carries it.
 * @param value - the settled feasibility value.
 * @returns the metadata payload, verified as lossless JSON.
 */
function meta(value: TaoluMimicFeasibilityResult): JsonValue {
  const payload = Object.fromEntries(Object.entries(mimicMetaFromValue(value)).filter(([, field]) => field !== undefined))
  if (!isJsonValue(payload)) throw new Error('the MIMIC metadata payload is not lossless JSON')
  return payload
}

/** One `tool/call` event for the MIMIC tool. */
function callEvent(seq: number, callId: string, args = '{"cohortId":"sepsis-icu","basePopulation":"icu","criteria":[]}') {
  return { type: 'tool/call', seq, time: 1000 + seq, data: { turn: 1, step: 1, callId: ToolCallId(callId), name: TOOL_NAME, arguments: args } }
}

/** One successful `tool/result` event correlated to a call. */
function resultEvent(seq: number, callId: string, value: TaoluMimicFeasibilityResult) {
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

/** One successful `tool/result` carrying no projection payload, as a nested call's does. */
function bareResultEvent(seq: number, callId: string, text = 'ok') {
  return {
    type: 'tool/result',
    seq,
    time: 2500 + seq,
    data: {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId(callId), content: [{ type: 'text', text }], isError: false }),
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
      error: { name: 'TaoluMimicError', code },
    },
  }
}

/** Every scripted event shape this spec folds. */
type ScriptedEvent =
  | ReturnType<typeof callEvent>
  | ReturnType<typeof resultEvent>
  | ReturnType<typeof bareResultEvent>
  | ReturnType<typeof failureEvent>

/** One event shaped well enough for the unit's fold. */
function asEvent(event: ScriptedEvent): SessionEvent {
  return event as unknown as SessionEvent
}

/** Fold a scripted event list through the unit as the registry would. */
function fold(events: readonly ScriptedEvent[]): TaoluMimicProjectionState {
  // init takes no arguments: the unit's state is independent of Session metadata.
  let state = DEFINITION.init()
  for (const event of events) state = DEFINITION.apply(state, asEvent(event))
  return state
}

describe('taoluMimic projection unit', () => {
  it('serves the latest settled call through the composed registry', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    ctx.sessionProjections.register(DEFINITION)
    const session = ctx.sessions.create(SessionId('mimic'))
    const call = session.append('tool/call', { turn: 1, step: 1, callId: ToolCallId('c1'), name: TOOL_NAME, arguments: '{"cohortId":"sepsis-icu","basePopulation":"icu","criteria":[]}' })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: meta(feasibility()),
    }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
    const value = ctx.sessionProjections.snapshot(session).values.taoluMimic
    expect(value?.tool).toBe(TOOL_NAME)
    expect(value?.latest?.callId).toBe('c1')
    expect(value?.latest?.status).toBe('completed')
    expect(value?.latest?.input).toEqual({ cohortId: 'sepsis-icu', basePopulation: 'icu', criteriaCount: 0 })
    expect(value?.latest?.result?.verdict).toBe('met')
    expect(value?.latest?.result?.finalCount).toBe(1234)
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
    expect(ctx.sessionProjections.snapshot(session).values.taoluMimic).toBeDefined()
    dispose()
    expect(ctx.sessionProjections.snapshot(session).values.taoluMimic).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('keeps a degraded source as its own status and the funnel as unexecuted steps', () => {
    const state = fold([callEvent(0, 'c1'), resultEvent(1, 'c1', degraded())])
    expect(state.latest?.status).toBe('unavailable')
    expect(state.latest?.result?.verdict).toBe('unable_to_determine')
    expect(state.latest?.result?.funnel.every(step => !step.executed)).toBe(true)
    expect('finalCount' in (state.latest?.result ?? {})).toBe(false)
    expect(state.pendingCallIds).toEqual([])
    expect(state.settled).toBe(1)
  })

  it('records a successful result with no envelope as legacy, never as completed or failed', () => {
    // The two reachable cases: a result stored before this release persisted an
    // envelope, and a nested call, which the registry never projects.
    const state = fold([callEvent(0, 'c1'), bareResultEvent(1, 'c1')])
    expect(state.latest?.status).toBe('legacy')
    expect(state.latest?.result).toBeUndefined()
    expect(state.latest?.error).toBeUndefined()
    expect(state.pendingCallIds).toEqual([])
    expect(state.settled).toBe(1)
    // The presented value stays inside the wire contract: the page renders it,
    // and the client's read path must not throw on a legacy record.
    const wire: TaoluMimicMeta | undefined = state.latest?.result
    expect(wire).toBeUndefined()
    const parsed = projectionSchema.safeParse(DEFINITION.wire?.view(state))
    expect(parsed.success).toBe(true)
    expect(taoluMimicStatusOf(state.latest, false)).toBe('legacy')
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
      resultEvent(2, 'A', feasibility({ cohortId: 'first' })),
    ])
    expect(state.pendingCallIds).toEqual(['B'])
    expect(state.settled).toBe(1)
    expect(state.latest?.callId).toBe('B')
    expect(state.latest?.status).toBe('running')

    const afterB = fold([
      callEvent(0, 'A'),
      callEvent(1, 'B'),
      resultEvent(2, 'A', feasibility({ cohortId: 'first' })),
      resultEvent(3, 'B', degraded()),
    ])
    expect(afterB.pendingCallIds).toEqual([])
    expect(afterB.settled).toBe(2)
    expect(afterB.latest?.callId).toBe('B')
    expect(afterB.latest?.status).toBe('unavailable')
  })

  it('leaves the previous terminal record untouched for an untracked result', () => {
    const state = fold([
      callEvent(0, 'c1'),
      resultEvent(1, 'c1', feasibility()),
      bareResultEvent(9, 'stale'),
    ])
    expect(state.latest?.callId).toBe('c1')
    expect(state.latest?.status).toBe('completed')
    expect(state.settled).toBe(1)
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
            content: [{ type: 'text', text: 'bad cohort definition' }, { type: 'image', mediaType: 'image/png', data: 'AA' }],
          }],
        },
      },
    } as unknown as ScriptedEvent
    const state = fold([callEvent(0, 'c1'), mixed])
    expect(state.latest?.error?.message).toBe('bad cohort definition')
  })

  it('maps a cancelled and a failed durable error to their statuses', () => {
    const cancelled = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'ABORTED', 'Error: tool call aborted')])
    expect(cancelled.latest?.status).toBe('cancelled')
    expect(cancelled.pendingCallIds).toEqual([])
    expect(cancelled.settled).toBe(1)

    expect(fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'ABORTED_BEFORE_DISPATCH')]).latest?.status).toBe('cancelled')
    expect(fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'CANCELLED')]).latest?.status).toBe('cancelled')

    const failed = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'SOURCE_UNAVAILABLE', 'no source')])
    expect(failed.latest?.status).toBe('failed')
    expect(failed.latest?.error?.message).toBe('no source')

    const unknown = fold([callEvent(0, 'c1'), failureEvent(1, 'c1', 'SOMETHING_ELSE')])
    expect(unknown.latest?.status).toBe('failed')
    expect(unknown.latest?.error?.code).toBe('SOMETHING_ELSE')

    const unnamed = fold([callEvent(0, 'c1'), { type: 'tool/result', seq: 1, time: 1, data: { turn: 1, step: 1, message: createToolResultMessage({ callId: ToolCallId('c1'), content: [{ type: 'text', text: 'x' }], isError: true }) } }])
    expect(unnamed.latest?.status).toBe('failed')
    expect(unnamed.latest?.error?.code).toBe('TOOL_FAILED')
  })

  it('presents a pending call as running while the Session runs and interrupted after it does not', () => {
    const state = fold([callEvent(0, 'c1')])
    expect(taoluMimicStatusOf(state.latest, true)).toBe('running')
    expect(taoluMimicStatusOf(state.latest, false)).toBe('interrupted')
    const settled = fold([callEvent(0, 'c1'), resultEvent(1, 'c1', feasibility())])
    expect(taoluMimicStatusOf(settled.latest, false)).toBe('completed')
    expect(taoluMimicStatusOf(null, true)).toBeNull()
  })

  it('reads the definition identity from a durable argument string, tolerating a truncated one', () => {
    expect(readInputDefinition('{"cohortId":"sepsis","basePopulation":"icu","criteria":[{"kind":"age"}]}'))
      .toEqual({ cohortId: 'sepsis', basePopulation: 'icu', criteriaCount: 1 })
    expect(readInputDefinition('{"cohortId":"sepsis"}')).toEqual({ cohortId: 'sepsis', basePopulation: '', criteriaCount: 0 })
    expect(readInputDefinition('{"cohortId":42}')).toEqual({ cohortId: '', basePopulation: '', criteriaCount: 0 })
    expect(readInputDefinition('{"cohortId"')).toEqual({ cohortId: '', basePopulation: '', criteriaCount: 0 })
    expect(readInputDefinition('null')).toEqual({ cohortId: '', basePopulation: '', criteriaCount: 0 })
  })
})
