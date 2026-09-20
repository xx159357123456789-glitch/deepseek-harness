/**
 * The cohort-dictionary page's view mapping, asserted against durable record
 * fixtures: which status a projection read presents, what the `no_match`
 * settlement means, and the bound this panel copies from the Host.
 */
import { describe, expect, it } from 'vitest'
import { WIRE_BOUNDS } from '@deepseek-ai/dsh-tool-cohort-dictionary/src/wire.ts'
import {
  COHORT_KEYWORD_LIMIT, COHORT_STATUS_KEYS, cohortStatusDetailKey, cohortViewOf, presentedCohortStatusOf,
} from '../src/client/cohort-view.ts'
import { en, zh } from '../src/client/locales.ts'
import { cohortProjection, cohortRun } from './cohort-fixtures.client.ts'

describe('presentedCohortStatusOf', () => {
  it('reads a pending call as running while the Session runs, and as interrupted once it does not', () => {
    const pending = cohortRun({ status: 'running', conclusion: undefined, limitations: undefined })

    expect(presentedCohortStatusOf(pending, true)).toBe('running')
    expect(presentedCohortStatusOf(pending, false)).toBe('interrupted')
    expect(presentedCohortStatusOf(null, true)).toBeUndefined()
  })

  it('presents every settled status as itself', () => {
    for (const status of ['completed', 'no_match', 'failed', 'cancelled'] as const) {
      expect(presentedCohortStatusOf(cohortRun({ status }), true)).toBe(status)
    }
  })
})

describe('cohortViewOf', () => {
  it('is empty before any call', () => {
    expect(cohortViewOf(undefined, true)).toEqual({ kind: 'empty' })
    expect(cohortViewOf(cohortProjection(null), true)).toEqual({ kind: 'empty' })
  })

  it('presents the latest run with the status the Session decides', () => {
    const pending = cohortRun({ status: 'running', conclusion: undefined, limitations: undefined })
    expect(cohortViewOf(cohortProjection(pending), true)).toMatchObject({ kind: 'run', status: 'running' })
    expect(cohortViewOf(cohortProjection(pending), false)).toMatchObject({ kind: 'run', status: 'interrupted' })
  })

  it('presents the same latest run whatever the pending count says', () => {
    // The projection's pending count covers every unsettled call with no order
    // record, so it establishes nothing about calls other than the one shown.
    const settled = cohortRun()
    expect(cohortViewOf(cohortProjection(settled, 0), true)).toEqual(cohortViewOf(cohortProjection(settled, 1), true))
    expect(cohortViewOf(cohortProjection(settled, 0), true)).toMatchObject({ kind: 'run', status: 'completed' })
  })

  it('carries the record itself, so the panel renders the Host fields rather than a copy', () => {
    const run = cohortRun({ totalMatches: 9 })
    const view = cohortViewOf(cohortProjection(run), true)

    expect(view.kind).toBe('run')
    if (view.kind !== 'run') return
    expect(view.run).toBe(run)
    expect(view.run.totalMatches).toBe(9)
  })
})

describe('the words the page states', () => {
  it('names every status in both dictionaries', () => {
    expect(zh[COHORT_STATUS_KEYS.completed]).toBe('已完成')
    expect(zh[COHORT_STATUS_KEYS.no_match]).toBe('字典无匹配')
    expect(zh[COHORT_STATUS_KEYS.cancelled]).toBe('已取消')
    expect(en[COHORT_STATUS_KEYS.no_match]).toBe('No match in these dictionaries')

    // Six distinct words: no status is folded into a neighbouring one.
    const words = Object.values(COHORT_STATUS_KEYS).map(key => zh[key])
    expect(new Set(words).size).toBe(6)
  })

  it('states that a no-match is a bounded fact about the two dictionaries', () => {
    expect(zh['cohort.status.noMatch.detail']).toContain('有界事实')
    expect(zh['cohort.status.noMatch.detail']).toContain('不表示现实中不存在该变量')
    expect(en['cohort.status.noMatch.detail']).toContain('not a claim that no such variable exists')
  })

  it('states the one-line meaning only where the label alone does not carry it', () => {
    expect(cohortStatusDetailKey('running')).toBe('status.detail.running')
    expect(cohortStatusDetailKey('interrupted')).toBe('status.detail.interrupted')
    expect(cohortStatusDetailKey('cancelled')).toBe('status.detail.cancelled')
    expect(cohortStatusDetailKey('no_match')).toBe('cohort.status.noMatch.detail')
    expect(cohortStatusDetailKey('completed')).toBeUndefined()
    expect(cohortStatusDetailKey('failed')).toBeUndefined()
  })
})

describe('the bound this panel copies', () => {
  it('copies the request ceiling the Host package declares', () => {
    // The Host's `maxQueryChars` is a required deployment field whose ceiling is
    // the wire's request-field bound. The panel cannot read a deployment's own
    // bound, so it states the ceiling as the copy it is; pinning it here fails
    // the build the day the two diverge rather than silently shipping a panel
    // bound the Host rejects.
    expect(COHORT_KEYWORD_LIMIT).toBe(WIRE_BOUNDS.requestField)
  })
})
