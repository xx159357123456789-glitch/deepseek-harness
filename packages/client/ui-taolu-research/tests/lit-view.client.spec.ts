/**
 * The bibliometrics page's view mapping, asserted against durable record
 * fixtures: which status a projection read presents, what the four coverage
 * levels are named, and the bound this panel copies from the Host.
 */
import { describe, expect, it } from 'vitest'
import { CONFIG_CEILINGS } from '@deepseek-ai/dsh-tool-literature/src/wire.ts'
import {
  LIT_EVIDENCE_KEYS, LIT_OUTCOME_KEYS, LIT_QUERY_LIMIT, LIT_STATUS_KEYS, evidenceKeyOf,
  litViewOf, presentedStatusOf,
} from '../src/client/lit-view.ts'
import { en, zh } from '../src/client/locales.ts'
import { litRun, litProjection } from './lit-fixtures.client.ts'

describe('presentedStatusOf', () => {
  it('reads a pending call as running while the Session runs, and as interrupted once it does not', () => {
    const pending = litRun({ status: 'running' })

    expect(presentedStatusOf(pending, true)).toBe('running')
    expect(presentedStatusOf(pending, false)).toBe('interrupted')
    expect(presentedStatusOf(null, true)).toBeUndefined()
  })

  it('presents every settled status as itself', () => {
    for (const status of ['completed', 'no_results', 'conditional', 'failed', 'cancelled'] as const) {
      expect(presentedStatusOf(litRun({ status }), true)).toBe(status)
    }
  })
})

describe('litViewOf', () => {
  it('is empty before any call', () => {
    expect(litViewOf(undefined, true)).toEqual({ kind: 'empty' })
    expect(litViewOf(litProjection(null), true)).toEqual({ kind: 'empty' })
  })

  it('presents the latest run with the status the Session decides', () => {
    const pending = litRun({ status: 'running' })
    expect(litViewOf(litProjection(pending), true)).toMatchObject({ kind: 'run', status: 'running' })
    expect(litViewOf(litProjection(pending), false)).toMatchObject({ kind: 'run', status: 'interrupted' })
  })

  it('presents the same latest run whatever the pending count says', () => {
    // The projection's pending count covers every unsettled call with no order
    // record, so it establishes nothing about calls other than the one shown.
    const settled = litRun()
    expect(litViewOf(litProjection(settled, 0), true)).toEqual(litViewOf(litProjection(settled, 1), true))
    expect(litViewOf(litProjection(settled, 0), true)).toMatchObject({ kind: 'run', status: 'completed' })
  })

  it('carries the record itself, so the panel renders the Host fields rather than a copy', () => {
    const run = litRun({ topic: 'acupuncture', volume: { totalResults: 42, source: 'pubmed', retrievedAt: '2026-09-12' } })
    const view = litViewOf(litProjection(run), true)

    expect(view.kind).toBe('run')
    if (view.kind !== 'run') return
    expect(view.run).toBe(run)
    expect(view.run.volume?.totalResults).toBe(42)
  })
})

describe('the words the page states', () => {
  it('names every status in both dictionaries', () => {
    expect(zh[LIT_STATUS_KEYS.completed]).toBe('已完成')
    expect(zh[LIT_STATUS_KEYS.no_results]).toBe('本次检索无结果')
    expect(zh[LIT_STATUS_KEYS.conditional]).toBe('有条件完成')
    expect(zh[LIT_STATUS_KEYS.failed]).toBe('失败')
    expect(en[LIT_STATUS_KEYS.no_results]).toBe('No result for this query')
  })

  it('gives each of the four coverage levels its own Chinese word', () => {
    expect(zh[LIT_EVIDENCE_KEYS.no_coverage_found]).toBe('未发现文献计量覆盖')
    expect(zh[LIT_EVIDENCE_KEYS.possible_coverage]).toBe('可能存在文献计量覆盖')
    expect(zh[LIT_EVIDENCE_KEYS.clear_coverage]).toBe('文献计量覆盖明确')
    expect(zh[LIT_EVIDENCE_KEYS.indeterminate]).toBe('无法判定')
    expect(en[LIT_EVIDENCE_KEYS.clear_coverage]).toBe('Clear bibliometric coverage')

    // Four distinct words: no level is folded into a neighbouring one.
    const words = Object.values(LIT_EVIDENCE_KEYS).map(key => zh[key])
    expect(new Set(words).size).toBe(4)
  })

  it('states that the judgement is not a repetition confirmation', () => {
    expect(zh['lit.coverage.notDuplicate']).toContain('不是重复确认')
    expect(en['lit.coverage.notDuplicate']).toContain('does not confirm a repetition')
  })

  it('labels every outcome the record can state', () => {
    expect(zh[LIT_OUTCOME_KEYS.completed]).toBe('已取得测量结果。')
    expect(zh[LIT_OUTCOME_KEYS.no_results]).toBe('该来源对该检索式没有返回记录。')
    expect(zh[LIT_OUTCOME_KEYS.conditional]).toBe('部分测量成立，覆盖判定未落定。')
  })

  it('falls back to the raw level for one this build has no word for', () => {
    expect(evidenceKeyOf('clear_coverage')).toBe(LIT_EVIDENCE_KEYS.clear_coverage)
    expect(evidenceKeyOf('something_else')).toBeUndefined()
  })
})

describe('the bound this panel copies', () => {
  it('copies the ceiling the Host package declares', () => {
    // The Host's `maxQueryChars` is a required deployment field whose ceiling is
    // this value. The panel cannot read a deployment's own bound, so it states
    // the ceiling as the copy it is; pinning it here fails the build the day the
    // two diverge rather than silently shipping a panel bound the Host rejects.
    expect(LIT_QUERY_LIMIT).toBe(CONFIG_CEILINGS.maxQueryChars)
  })
})
