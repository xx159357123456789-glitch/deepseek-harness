/**
 * The scheme-answer page's view mapping, asserted against durable record
 * fixtures: which reading a projection read presents, what a status means once
 * the Session's liveness is known, and which facts the mapper refuses to invent.
 */
import { describe, expect, it } from 'vitest'
import {
  byTypeCounts, qaReadingOf, qaViewOf, OUTCOME_LABEL_KEYS, QA_TYPES,
} from '../src/client/qa-view.ts'
import { en, zh } from '../src/client/locales.ts'
import { answerRecord, knowledgeRecord, phenotypeRecord, projection, run, triageRecord } from './qa-fixtures.client.ts'

describe('qaViewOf', () => {
  it('is empty before any call, and says so rather than showing a blank panel', () => {
    expect(qaViewOf(undefined, true)).toEqual({ kind: 'empty', status: 'idle' })
    expect(qaViewOf(projection(null), true)).toEqual({ kind: 'empty', status: 'idle' })
  })

  it('reads a pending call as running while the Session runs, and as interrupted once it does not', () => {
    const pending = run({ status: 'running', record: undefined, completedAt: undefined })
    expect(qaViewOf(projection(pending), true)).toMatchObject({ kind: 'running', status: 'running' })
    expect(qaViewOf(projection(pending), false)).toMatchObject({ kind: 'running', status: 'interrupted' })
  })

  it('presents a failed call with its stable code and the message the registry reported', () => {
    const failed = run({
      status: 'failed',
      record: undefined,
      completedAt: 2,
      error: { code: 'INVALID_INPUT', message: 'the request text must be a non-empty string' },
    })

    expect(qaViewOf(projection(failed), true)).toEqual({
      kind: 'failed',
      status: 'failed',
      code: 'INVALID_INPUT',
      message: 'the request text must be a non-empty string',
    })
  })

  it('keeps a cancellation distinct from a failure', () => {
    const cancelled = run({ status: 'cancelled', record: undefined, error: { code: 'ABORTED', message: 'aborted' } })

    expect(qaViewOf(projection(cancelled), true)).toMatchObject({ kind: 'failed', status: 'cancelled', code: 'ABORTED' })
  })

  it('presents an answer reading with its counts, items, and limits', () => {
    const view = qaViewOf(projection(run()), true)

    expect(view.kind).toBe('settled')
    if (view.kind !== 'settled') return
    expect(view.status).toBe('completed')
    expect(view.tool).toBe('qa_answer')
    expect(view.conclusion).toBe('共 1 个问题，其中 1 个已答复。')
    expect(view.limitations).toEqual(['答复为内部核稿草稿，不是对客户的最终答复。'])
    expect(view.reading.kind).toBe('answer')
    if (view.reading.kind !== 'answer') return
    expect(view.reading.stats.total).toBe(1)
    expect(view.reading.items).toHaveLength(1)
    expect(view.reading.itemsTruncated).toBe(false)
  })

  it('presents each of the four tools by its own reading kind', () => {
    const cases = [
      ['qa_answer', answerRecord(), 'answer'],
      ['qa_triage', triageRecord(), 'triage'],
      ['qa_phenotype_source', phenotypeRecord(), 'phenotype'],
      ['qa_knowledge', knowledgeRecord(), 'audit'],
    ] as const

    for (const [tool, record, kind] of cases) {
      const view = qaViewOf(projection(run({ tool, record })), true)
      expect(view.kind).toBe('settled')
      if (view.kind !== 'settled') continue
      expect(view.reading.kind).toBe(kind)
    }
  })

  it('carries the knowledge revision only where the record carries one', () => {
    const audit = qaViewOf(projection(run({ tool: 'qa_knowledge', record: knowledgeRecord() })), true)
    expect(audit.kind === 'settled' && audit.reading.kind === 'audit' && audit.reading.revision).toBe('7')

    const answer = qaViewOf(projection(run()), true)
    expect(answer.kind === 'settled' && answer.reading.kind).toBe('answer')
  })

  it('reads a record a build cannot present as its own stable code', () => {
    // A payload another build wrote may carry a tool this one has no reading
    // for; the projection serves it as JSON, so the panel must state that fact
    // rather than render a reading it cannot account for.
    const foreign = run({ record: { tool: 'something_else' } as never, status: 'completed' })

    expect(qaViewOf(projection(foreign), true)).toMatchObject({
      kind: 'failed',
      status: 'failed',
      code: 'RESULT_UNREADABLE',
    })
  })

  it('presents one latest run the same way whatever the pending count says', () => {
    // The projection's pending count covers every unsettled call with no order
    // record, so it establishes nothing about calls other than the one shown.
    // The same latest run must therefore map to the same state at every count.
    const inFlight = run({ status: 'running', record: undefined, completedAt: undefined })
    const runningAtZero = qaViewOf(projection(inFlight, 0), true)
    expect(runningAtZero).toEqual(qaViewOf(projection(inFlight, 1), true))
    expect(runningAtZero).toEqual(qaViewOf(projection(inFlight, 3), true))
    expect(runningAtZero).toEqual({ kind: 'running', status: 'running' })

    const settled = run()
    expect(qaViewOf(projection(settled, 0), true)).toEqual(qaViewOf(projection(settled, 1), true))
    expect(qaViewOf(projection(settled, 0), true)).toMatchObject({ kind: 'settled', status: 'completed' })

    // The same holds for a failure: its code and message are the latest call's.
    const failed = run({ status: 'failed', record: undefined, error: { code: 'SERVICE_FAILED', message: 'absent' } })
    expect(qaViewOf(projection(failed, 0), true)).toEqual(qaViewOf(projection(failed, 2), true))
  })

  it('reads the retained record off the projection, and nothing when there is none', () => {
    expect(qaReadingOf(projection(run()))?.tool).toBe('qa_answer')
    expect(qaReadingOf(projection(run({ record: undefined })))).toBeUndefined()
    expect(qaReadingOf(undefined)).toBeUndefined()
  })
})

describe('byTypeCounts', () => {
  it('states every type in order, zero for a type the histogram omits', () => {
    expect(byTypeCounts({ A: 2, G: 1 })).toEqual([
      { type: 'A', count: 2 },
      { type: 'B', count: 0 },
      { type: 'C', count: 0 },
      { type: 'D', count: 0 },
      { type: 'E', count: 0 },
      { type: 'F', count: 0 },
      { type: 'G', count: 1 },
    ])
    expect(byTypeCounts({})).toHaveLength(QA_TYPES.length)
  })

  it('labels both item settlements in both dictionaries', () => {
    expect(zh[OUTCOME_LABEL_KEYS.answered]).toBe('已答')
    expect(zh[OUTCOME_LABEL_KEYS.routed]).toBe('转办')
    expect(en[OUTCOME_LABEL_KEYS.answered]).toBe('Answered')
    expect(en[OUTCOME_LABEL_KEYS.routed]).toBe('Routed')
  })
})
