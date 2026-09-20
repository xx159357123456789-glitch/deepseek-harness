/**
 * The bibliometrics page's view mapping, asserted against durable record
 * fixtures: what each of the three segments presents, how a segment's structure
 * reaches the builder, what the four coverage levels are named, and the two
 * bounds this panel copies from the Host.
 */
import { describe, expect, it } from 'vitest'
import { CONFIG_CEILINGS, WIRE_BOUNDS } from '@deepseek-ai/dsh-tool-literature/src/wire.ts'
import {
  LIT_EVIDENCE_KEYS, LIT_MAX_TERMS, LIT_OUTCOME_KEYS, LIT_QUERY_LIMIT, LIT_STATUS_KEYS, evidenceKeyOf,
  litViewOf, presentedStatusOf,
} from '../src/client/lit-view.ts'
import { en, zh } from '../src/client/locales.ts'
import { LIT_TOPIC, litDraft, litPlan, litPlanSlot, litPlanValue, litProjection, litRun } from './lit-fixtures.client.ts'

describe('presentedStatusOf', () => {
  it('reads a pending call as running while the Session runs, and as interrupted once it does not', () => {
    const pending = litRun({ status: 'running' })

    expect(presentedStatusOf(pending, true)).toBe('running')
    expect(presentedStatusOf(pending, false)).toBe('interrupted')
    expect(presentedStatusOf(null, true)).toBeUndefined()
  })

  it('presents every settled status as itself, for a run and for a drafting step', () => {
    for (const status of ['completed', 'no_results', 'conditional', 'failed', 'cancelled'] as const) {
      expect(presentedStatusOf(litRun({ status }), true)).toBe(status)
      expect(presentedStatusOf(litDraft({ status }), true)).toBe(status)
    }
  })
})

describe('litViewOf', () => {
  it('presents no segment before any call', () => {
    expect(litViewOf(undefined, true)).toEqual({ draft: null, plan: null, run: null })
    expect(litViewOf(litProjection(), true)).toEqual({ draft: null, plan: null, run: null })
  })

  it('presents the latest run with the status the Session decides', () => {
    const pending = litProjection({ run: litRun({ status: 'running' }) })

    expect(litViewOf(pending, true).run).toMatchObject({ status: 'running' })
    expect(litViewOf(pending, false).run).toMatchObject({ status: 'interrupted' })
  })

  it('presents each segment under the same liveness, so one read decides all three', () => {
    const projection = litProjection({
      draft: litDraft({ status: 'running' }),
      plan: litPlan({ status: 'running' }),
      run: litRun({ status: 'running' }),
    })
    const view = litViewOf(projection, false)

    expect(view.draft?.status).toBe('interrupted')
    expect(view.plan?.status).toBe('interrupted')
    expect(view.run?.status).toBe('interrupted')
  })

  it('carries the record itself, so the panel renders the Host fields rather than a copy', () => {
    const run = litRun({ topic: LIT_TOPIC, volume: { totalResults: 42, source: 'pubmed', retrievedAt: '2026-09-12' } })
    const view = litViewOf(litProjection({ run }), true)

    expect(view.run?.run).toBe(run)
    expect(view.run?.run.volume?.totalResults).toBe(42)
  })
})

describe('the structure the builder fills from', () => {
  it('takes the normalized draft when the call settled with one', () => {
    const view = litViewOf(litProjection({ draft: litDraft() }), true)

    expect(view.draft?.topic).toBe(LIT_TOPIC)
    expect(view.draft?.terms).toEqual(['乳腺癌', '肝癌', '中医'])
    expect(view.draft?.relations).toEqual(['OR', 'AND'])
    expect(view.draft?.record.callId).toBe('call-draft-1')
  })

  it('reads the relayed structure back when the call carries no normalized draft', () => {
    // A refused call settles with the arguments it was given and no draft, which
    // is what the user then corrects on the panel.
    const record = litDraft({
      status: 'failed',
      draft: undefined,
      error: { code: 'RELATIONS_LENGTH_MISMATCH', message: 'relations must carry 2 operators' },
    })
    const view = litViewOf(litProjection({ draft: record }), true)

    expect(view.draft?.status).toBe('failed')
    expect(view.draft?.terms).toEqual(['乳腺癌', '肝癌', '中医'])
    expect(view.draft?.relations).toEqual(['OR', 'AND'])
  })

  it('holds the operator count to one fewer than the slots, whatever the record carried', () => {
    const short = litDraft({ draft: undefined, input: { topic: LIT_TOPIC, terms: ['a', 'b', 'c'], relations: [] } })
    const long = litDraft({ draft: undefined, input: { topic: LIT_TOPIC, terms: ['a', 'b'], relations: ['OR', 'AND', 'NOT'] } })

    expect(litViewOf(litProjection({ draft: short }), true).draft?.relations).toEqual(['AND', 'AND'])
    expect(litViewOf(litProjection({ draft: long }), true).draft?.relations).toEqual(['OR'])
    // A single slot is joined by nothing at all.
    const alone = litDraft({ draft: undefined, input: { topic: LIT_TOPIC, terms: ['a'], relations: ['OR'] } })
    expect(litViewOf(litProjection({ draft: alone }), true).draft?.relations).toEqual([])
  })
})

describe('the expansion detail', () => {
  it('presents every slot of a settled plan with the proposal the caller relayed', () => {
    const view = litViewOf(litProjection({ plan: litPlan() }), true)

    expect(view.plan?.query).toBe(litPlan().plan?.query)
    expect(view.plan?.unmatchedOmit).toEqual([])
    expect(view.plan?.unresolved).toEqual([])
    expect(view.plan?.slots).toEqual([
      {
        term: '乳腺癌',
        translated: 'Breast cancer',
        synonyms: ['breast carcinoma'],
        meshTerms: ['Breast Neoplasms'],
        expansions: ['Breast cancer', 'breast carcinoma'],
        resolution: 'resolved',
      },
      {
        term: '中医',
        translated: 'Traditional Chinese Medicine',
        synonyms: ['TCM'],
        meshTerms: [],
        expansions: ['Traditional Chinese Medicine', 'TCM'],
        resolution: 'resolved',
      },
    ])
  })

  it('names every unresolved slot and carries the null expression the Host assembled', () => {
    const record = litPlan({
      plan: litPlanValue({
        slots: [
          litPlanSlot(),
          litPlanSlot({ term: '中医', translated: null, expansions: [], resolution: 'unresolved' }),
        ],
        query: null,
      }),
    })
    const view = litViewOf(litProjection({ plan: record }), true)

    expect(view.plan?.query).toBeNull()
    expect(view.plan?.unresolved).toEqual(['中医'])
    expect(view.plan?.slots[1]?.resolution).toBe('unresolved')
  })

  it('carries the entries the Host reported as matched by no expansion term', () => {
    const record = litPlan({ plan: litPlanValue({ unmatchedOmit: ['tcm', 'TCM'] }) })

    expect(litViewOf(litProjection({ plan: record }), true).plan?.unmatchedOmit).toEqual(['tcm', 'TCM'])
  })

  it('states a segment with no plan yet from what the caller relayed, and resolves nothing', () => {
    // A running expansion, and one the Host refused, both carry the relayed
    // terms and no plan: the panel shows the proposal and no resolution.
    const record = litPlan({ status: 'running', plan: undefined })
    const view = litViewOf(litProjection({ plan: record }), true)

    expect(view.plan?.query).toBeNull()
    expect(view.plan?.unresolved).toEqual([])
    expect(view.plan?.slots).toEqual([
      {
        term: '乳腺癌',
        translated: 'Breast cancer',
        synonyms: ['breast carcinoma'],
        meshTerms: ['Breast Neoplasms'],
        expansions: [],
        resolution: 'pending',
      },
      {
        term: '中医',
        translated: 'Traditional Chinese Medicine',
        synonyms: ['TCM'],
        meshTerms: [],
        expansions: [],
        resolution: 'pending',
      },
    ])
  })

  it('states a slot with no proposal at all as carrying none, never a neighbour\'s', () => {
    const bare = litPlan({
      status: 'running',
      plan: undefined,
      input: { topic: LIT_TOPIC, terms: [{ text: '乳腺癌' }], relations: [], omit: [] },
    })
    const withPlan = litPlan({
      input: { topic: LIT_TOPIC, terms: [{ text: '乳腺癌' }], relations: ['AND'], omit: [] },
    })

    expect(litViewOf(litProjection({ plan: bare }), true).plan?.slots).toEqual([
      { term: '乳腺癌', translated: null, synonyms: [], meshTerms: [], expansions: [], resolution: 'pending' },
    ])
    // The plan resolved two slots; the relayed arguments named one, so the
    // second states no proposal rather than reading the first one's.
    expect(litViewOf(litProjection({ plan: withPlan }), true).plan?.slots[1]).toEqual({
      term: '中医',
      translated: 'Traditional Chinese Medicine',
      synonyms: [],
      meshTerms: [],
      expansions: ['Traditional Chinese Medicine', 'TCM'],
      resolution: 'resolved',
    })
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

describe('the bounds this panel copies', () => {
  it('copies the ceiling the Host package declares', () => {
    // The Host's `maxQueryChars` is a required deployment field whose ceiling is
    // this value. The panel cannot read a deployment's own bound, so it states
    // the ceiling as the copy it is; pinning it here fails the build the day the
    // two diverge rather than silently shipping a panel bound the Host rejects.
    expect(LIT_QUERY_LIMIT).toBe(CONFIG_CEILINGS.maxQueryChars)
  })

  it('copies the protocol bound on the number of term slots', () => {
    // The builder refuses a ninth slot rather than composing a call the Host
    // would refuse with TERMS_OUT_OF_BOUNDS.
    expect(LIT_MAX_TERMS).toBe(WIRE_BOUNDS.terms)
  })
})
