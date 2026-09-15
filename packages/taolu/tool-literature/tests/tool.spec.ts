/**
 * The tool body: every outcome it can reach, the requests each outcome issues,
 * and what it must never state. The archived product rules decide the coverage
 * judgement, so a rule change shows up as a named outcome rather than as a
 * silently different number.
 */

import { describe, expect, it } from 'vitest'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import {
  CJK_TEXT,
  NOT_PERFORMED_LIMITATION,
  NO_RESULT_LIMITATION,
  STANDING_LIMITATION,
  TAOLU_LIT_TOOL_NAME,
  TRANSLATION_UNAVAILABLE,
} from '../src/constants.ts'
import { presentTaoluLitCall, presentTaoluLitResult, rateModeOf, renderResult, runFeasibility } from '../src/tool.ts'
import type { TaoluLitRunOutcome } from '../src/tool.ts'
import { litMetaFromValue } from '../src/result.ts'
import type { TaoluLitResult } from '../src/types.ts'
import { esearchResponse, esummaryResponse, litConfig, stubWeb, textResponse } from './fixtures/stub.ts'
import type { StubHandler } from './fixtures/stub.ts'

/** The duplicate search term carries the bibliometric evidence list. */
const isDuplicate = (term: string): boolean => term.includes('"bibliometrics"')
/** Candidate searches are the only ones scoped to title/abstract. */
const isCandidate = (term: string): boolean => term.includes('[Title/Abstract]')

/** The two candidate articles every measured fixture reports. */
const SUMMARY = {
  1: { title: 'Breast cancer and Acupuncture: a bibliometric analysis', source: 'J Biblio', pubdate: '2020 Mar 15' },
  2: { title: 'Breast cancer trends: a bibliometric analysis', source: 'Afr J Cancer', pubdate: '2023' },
}

/**
 * A PubMed fixture for one measured topic: a volume count, a bibliometric
 * count with identifiers, two candidate articles, and one count per seed.
 * @param volume - the topic's record count.
 * @param duplicate - the bibliometric expression's count and identifier list.
 * @returns the stub handler.
 */
function pubmedFixture(volume: number, duplicate: { count: number, pmids?: readonly string[] }): StubHandler {
  return (request) => {
    const term = request.url.searchParams.get('term') ?? ''
    if (request.url.pathname.endsWith('esummary.fcgi')) return esummaryResponse(request.url, SUMMARY)
    if (isDuplicate(term)) return esearchResponse(request.url, duplicate.count, duplicate.pmids ?? ['1', '2'])
    if (term.includes('Acupuncture')) return esearchResponse(request.url, 700)
    if (term.includes('trends')) return esearchResponse(request.url, 1500)
    return esearchResponse(request.url, volume)
  }
}

/** Run one request against a stub runtime and require a settled record. */
async function settle(
  handler: StubHandler,
  request: string,
  overrides: Partial<Parameters<typeof litConfig>[0]> = {},
): Promise<{ result: TaoluLitResult, requests: ReturnType<typeof stubWeb>['requests'] }> {
  const stub = stubWeb(handler)
  const outcome: TaoluLitRunOutcome = await runFeasibility(request, { web: stub.web, config: litConfig(overrides) }, new AbortController().signal)
  if (outcome.kind !== 'settled') throw new Error(`expected a settled run, got ${outcome.code}`)
  return { result: outcome.result, requests: stub.requests }
}

describe('a topic with a measured bibliometric coverage', () => {
  it('reports the volume, the coverage judgement, the candidates, and the neighbouring topics', async () => {
    const stub = stubWeb(pubmedFixture(5000, { count: 4000 }))
    const outcome = await runFeasibility(
      '  breast cancer  ',
      { web: stub.web, config: litConfig({ pubmedApiKey: 'secret-key' }) },
      new AbortController().signal,
    )
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    const value = outcome.result

    expect(value.outcome).toBe('completed')
    expect(value.metaVersion).toBe(1)
    expect(value.tool).toBe(TAOLU_LIT_TOOL_NAME)
    expect(value.topic).toBe('breast cancer')
    expect(value.query).toBe('(breast cancer)')
    expect(value.volume).toMatchObject({ totalResults: 5000, source: 'pubmed' })
    expect(value.volume.retrievedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/u)
    expect(value.duplicateCheck).toEqual({
      query: '((breast cancer)) AND ("bibliometrics" OR "bibliometric" OR "bibliometry" OR "scientometrics" OR "scientometric" OR "citation analysis" OR "citation study" OR "knowledge mapping" OR "science mapping")',
      totalResults: 4000,
      evidenceLevel: 'clear_coverage',
    })
    expect(value.topArticles).toEqual([
      { pmid: '1', title: 'Breast cancer and Acupuncture: a bibliometric analysis', journal: 'J Biblio', year: '2020' },
      { pmid: '2', title: 'Breast cancer trends: a bibliometric analysis', journal: 'Afr J Cancer', year: '2023' },
    ])
    expect(value.similarTopics).toEqual([
      { topic: 'Breast cancer Acupuncture', totalResults: 700, ratio: 700 / 5000 },
      { topic: 'Breast cancer trends', totalResults: 1500, ratio: 1500 / 5000 },
    ])
    // The conclusion is traceable to volume and duplicateCheck, and never
    // declares the topic duplicated.
    expect(value.conclusion).toContain('5000')
    expect(value.conclusion).toContain('4000')
    expect(value.conclusion).toContain('不构成选题重复的充分证据')
    expect(value.conclusion).not.toContain('已确认重复')
    expect(value.limitations).toContain(STANDING_LIMITATION)
    expect(value.source.id).toBe('pubmed')
    expect(value.source.version).toBe(1)
    expect(value.source.locator).toContain('term=(breast cancer)')
    expect(value.source.locator).toContain('publication-date-range=2020-2023')

    // One count-only volume request, one bounded bibliometric request, one
    // summary request, and one count per candidate seed.
    expect(stub.requests).toHaveLength(5)
    expect(stub.requests[0]?.url.searchParams.get('retmax')).toBe('0')
    expect(stub.requests[1]?.url.searchParams.get('retmax')).toBe('10')
    expect(stub.requests[1]?.url.searchParams.get('term')).toContain('"bibliometrics"')
    // The key is sent to the source and never recorded.
    expect(stub.requests.every(request => request.url.searchParams.get('api_key') === 'secret-key')).toBe(true)
    expect(JSON.stringify(value)).not.toContain('secret-key')
    expect(renderResult(value, 'authenticated')).not.toContain('secret-key')
  })

  it('reports possible coverage when only the coverage risk is raised', async () => {
    const { result } = await settle(pubmedFixture(5000, { count: 2000 }), 'breast cancer')
    expect(result.duplicateCheck.evidenceLevel).toBe('possible_coverage')
    expect(result.outcome).toBe('completed')
  })

  it('reports no coverage found when the bibliometric share is small', async () => {
    const { result } = await settle(pubmedFixture(5000, { count: 1000 }), 'breast cancer')
    expect(result.duplicateCheck.evidenceLevel).toBe('no_coverage_found')
    expect(result.outcome).toBe('completed')
  })

  it('reports a bibliometric expression with no hits without reading any article', async () => {
    const stub = stubWeb((request) => {
      const term = request.url.searchParams.get('term') ?? ''
      return isDuplicate(term) ? esearchResponse(request.url, 0) : esearchResponse(request.url, 5000)
    })
    const outcome = await runFeasibility('breast cancer', { web: stub.web, config: litConfig() }, new AbortController().signal)
    expect(outcome).toMatchObject({
      kind: 'settled',
      result: { outcome: 'completed', duplicateCheck: { totalResults: 0, evidenceLevel: 'no_coverage_found' }, topArticles: [], similarTopics: [] },
    })
    expect(stub.requests).toHaveLength(2)
  })
})

describe('outcomes that measured nothing', () => {
  it('reports no results as a statement about the source alone', async () => {
    const stub = stubWeb(request => esearchResponse(request.url, 0))
    const outcome = await runFeasibility('zika virus', { web: stub.web, config: litConfig() }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result).toMatchObject({
      outcome: 'no_results',
      query: '(zika virus)',
      volume: { totalResults: 0 },
      duplicateCheck: { totalResults: 0, evidenceLevel: 'no_coverage_found' },
      topArticles: [],
      similarTopics: [],
    })
    expect(outcome.result.conclusion).toContain('不代表现实中不存在相关研究')
    // The bibliometric expression is a conjunction of the empty one, so no
    // second request can find anything.
    expect(stub.requests).toHaveLength(1)
  })

  it('leaves the pre-check unresolved below its threshold and issues no bibliometric request', async () => {
    const stub = stubWeb(request => esearchResponse(request.url, 250))
    const outcome = await runFeasibility('niche topic', { web: stub.web, config: litConfig() }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result).toMatchObject({
      outcome: 'completed',
      volume: { totalResults: 250 },
      duplicateCheck: { totalResults: 0, evidenceLevel: 'indeterminate' },
      topArticles: [],
      similarTopics: [],
    })
    expect(outcome.result.conclusion).toContain('未超过重复性初判阈值 300')
    expect(outcome.result.limitations).toContain(NOT_PERFORMED_LIMITATION)
    expect(outcome.result.limitations).not.toContain(NO_RESULT_LIMITATION)
    expect(stub.requests).toHaveLength(1)
  })

  it('refuses an empty or oversized request without issuing anything', async () => {
    const empty = stubWeb(request => esearchResponse(request.url, 1))
    expect(await runFeasibility('   ', { web: empty.web, config: litConfig() }, new AbortController().signal))
      .toEqual({ kind: 'failure', code: 'INVALID_INPUT', message: 'the disease or topic must be a non-empty string' })

    const oversized = stubWeb(request => esearchResponse(request.url, 1))
    expect(await runFeasibility('x'.repeat(301), { web: oversized.web, config: litConfig() }, new AbortController().signal))
      .toEqual({ kind: 'failure', code: 'INVALID_INPUT', message: 'the disease or topic must be at most 300 characters' })
    expect([...empty.requests, ...oversized.requests]).toHaveLength(0)
  })

  it('fails with the reader\'s stable code when the volume search cannot settle', async () => {
    const stub = stubWeb(request => textResponse(request.url, 'down', 503))
    expect(await runFeasibility('breast cancer', { web: stub.web, config: litConfig() }, new AbortController().signal))
      .toEqual({ kind: 'failure', code: 'PUBMED_SERVER_ERROR', message: 'PubMed answered HTTP 503' })
  })

  it('throws the abort error the registry recognizes as cancellation', async () => {
    const stub = stubWeb(request => esearchResponse(request.url, 1))
    const controller = new AbortController()
    controller.abort()
    await expect(runFeasibility('breast cancer', { web: stub.web, config: litConfig() }, controller.signal))
      .rejects.toThrow('literature feasibility call was cancelled')
    expect(stub.requests).toHaveLength(0)
  })
})

describe('Chinese requests', () => {
  it('searches a curated translation and never sends Han text to PubMed', async () => {
    const stub = stubWeb(pubmedFixture(5000, { count: 4000 }))
    const outcome = await runFeasibility('乳腺癌', { web: stub.web, config: litConfig() }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.topic).toBe('乳腺癌')
    expect(outcome.result.query).toBe('(Breast cancer OR breast carcinoma OR breast neoplasm OR Breast Neoplasms)')
    for (const request of stub.requests) {
      expect(CJK_TEXT.test(request.url.searchParams.get('term') ?? '')).toBe(false)
    }
    // The candidate expression is scoped to the resolved English term, not the
    // Chinese request.
    const candidates = stub.requests.filter(request => isCandidate(request.url.searchParams.get('term') ?? ''))
    expect(candidates).toHaveLength(2)
    expect(candidates[0]?.url.searchParams.get('term')).toContain('"Breast cancer"[Title/Abstract]')
  })

  it('reports an uncurated Chinese request as conditional without contacting PubMed', async () => {
    const stub = stubWeb(request => esearchResponse(request.url, 1))
    const outcome = await runFeasibility('医用大麻', { web: stub.web, config: litConfig() }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result).toMatchObject({
      outcome: 'conditional',
      topic: '医用大麻',
      query: '',
      volume: { totalResults: 0 },
      duplicateCheck: { query: '', totalResults: 0, evidenceLevel: 'indeterminate' },
      topArticles: [],
      similarTopics: [],
    })
    expect(outcome.result.limitations[0]).toContain(TRANSLATION_UNAVAILABLE)
    expect(outcome.result.limitations).toContain(NOT_PERFORMED_LIMITATION)
    expect(outcome.result.limitations).not.toContain(NO_RESULT_LIMITATION)
    expect(outcome.result.limitations).toContain(STANDING_LIMITATION)
    expect(outcome.result.conclusion).toContain('未向 PubMed 发送任何检索')
    expect(outcome.result.source.locator).toContain(`reason=${TRANSLATION_UNAVAILABLE}`)
    expect(stub.requests).toHaveLength(0)
  })
})

describe('an unresolved pre-check', () => {
  it('keeps the not-performed and no-result wordings distinct', () => {
    expect(NOT_PERFORMED_LIMITATION).not.toBe(NO_RESULT_LIMITATION)
    expect(NOT_PERFORMED_LIMITATION).toContain('未执行')
    expect(NO_RESULT_LIMITATION).toContain('已发出但未取得结果')
  })

  it('reports the measured volume as conditional when the bibliometric search fails', async () => {
    const stub = stubWeb((request) => {
      const term = request.url.searchParams.get('term') ?? ''
      return isDuplicate(term) ? textResponse(request.url, 'down', 503) : esearchResponse(request.url, 5000)
    })
    const outcome = await runFeasibility('breast cancer', { web: stub.web, config: litConfig() }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result).toMatchObject({
      outcome: 'conditional',
      volume: { totalResults: 5000 },
      duplicateCheck: { totalResults: 0, evidenceLevel: 'indeterminate' },
      topArticles: [],
      similarTopics: [],
    })
    expect(outcome.result.limitations).toContain(NO_RESULT_LIMITATION)
    expect(outcome.result.limitations).not.toContain(NOT_PERFORMED_LIMITATION)
    expect(outcome.result.limitations.some(limitation => limitation.includes('PUBMED_SERVER_ERROR'))).toBe(true)
    expect(outcome.result.conclusion).toContain('未确定')
    // The volume request, then the bibliometric request and its one retry.
    expect(stub.requests).toHaveLength(3)
  })

  it('reports the measured volume as conditional when the candidate articles cannot be read', async () => {
    const stub = stubWeb((request) => {
      const term = request.url.searchParams.get('term') ?? ''
      if (request.url.pathname.endsWith('esummary.fcgi')) return textResponse(request.url, 'down', 503)
      return isDuplicate(term) ? esearchResponse(request.url, 4000, ['1']) : esearchResponse(request.url, 5000)
    })
    const outcome = await runFeasibility('breast cancer', { web: stub.web, config: litConfig() }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result).toMatchObject({
      outcome: 'conditional',
      duplicateCheck: { totalResults: 4000, evidenceLevel: 'indeterminate' },
      topArticles: [],
      similarTopics: [],
    })
    expect(outcome.result.limitations.some(limitation => limitation.includes('PUBMED_SERVER_ERROR'))).toBe(true)
    expect(stub.requests).toHaveLength(4)
  })

  it('states that a bibliometric expression with no identifier read no article', async () => {
    const stub = stubWeb((request) => {
      const term = request.url.searchParams.get('term') ?? ''
      return isDuplicate(term) ? esearchResponse(request.url, 4000, []) : esearchResponse(request.url, 5000)
    })
    const outcome = await runFeasibility('breast cancer', { web: stub.web, config: litConfig() }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result).toMatchObject({ outcome: 'completed', topArticles: [], similarTopics: [] })
    expect(outcome.result.limitations.some(limitation => limitation.includes('未返回标识'))).toBe(true)
    expect(stub.requests).toHaveLength(2)
  })

  it('omits a candidate topic whose count search does not settle and says how many', async () => {
    const stub = stubWeb((request) => {
      const term = request.url.searchParams.get('term') ?? ''
      if (isCandidate(term)) return textResponse(request.url, 'down', 503)
      return pubmedFixture(5000, { count: 4000 })(request, 1)
    })
    const outcome = await runFeasibility('breast cancer', { web: stub.web, config: litConfig() }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.outcome).toBe('completed')
    expect(outcome.result.similarTopics).toEqual([])
    expect(outcome.result.limitations.some(limitation => limitation === '有 2 个候选主题的计数检索未完成，未列入 similarTopics。')).toBe(true)
  })
})

describe('presentation and rendering', () => {
  it('renders the expression, the source, the counts, the candidates, the limits, and the rate mode', async () => {
    const { result } = await settle(pubmedFixture(5000, { count: 4000 }), 'breast cancer')
    const text = renderResult(result, 'unauthenticated')
    expect(text).toContain('检索式：(breast cancer)')
    expect(text).toContain('来源：pubmed')
    expect(text).toContain('文献量：5000 篇')
    expect(text).toContain('候选文献：')
    expect(text).toContain('- 1: Breast cancer and Acupuncture: a bibliometric analysis（J Biblio，2020）')
    expect(text).toContain('相似选题：')
    expect(text).toContain('- Breast cancer Acupuncture: 700 篇（比值 0.140）')
    expect(text).toContain('限制：')
    expect(text).toContain('PubMed 速率模式：未认证（未配置 NCBI_API_KEY）')
    expect(renderResult(result, 'authenticated')).toContain('PubMed 速率模式：已认证')
  })

  it('renders a request that issued no search and carries no candidate', async () => {
    const outcome = await runFeasibility(
      '医用大麻',
      { web: stubWeb(request => esearchResponse(request.url, 1)).web, config: litConfig() },
      new AbortController().signal,
    )
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    const text = renderResult(outcome.result, 'unauthenticated')
    expect(text).toContain('检索式：（未发出检索）')
    expect(text).not.toContain('候选文献：')
    expect(text).not.toContain('相似选题：')
  })

  it('states that a candidate the source did not describe carries no journal or year', async () => {
    const stub = stubWeb((request) => {
      const term = request.url.searchParams.get('term') ?? ''
      if (request.url.pathname.endsWith('esummary.fcgi')) return esummaryResponse(request.url, { 1: { title: 'Breast cancer bibliometrics' } })
      if (isDuplicate(term)) return esearchResponse(request.url, 400, ['1'])
      if (isCandidate(term)) return esearchResponse(request.url, 600)
      return esearchResponse(request.url, 500)
    })
    const outcome = await runFeasibility('breast cancer', { web: stub.web, config: litConfig() }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.topArticles).toEqual([
      { pmid: '1', title: 'Breast cancer bibliometrics', journal: null, year: null },
    ])
    const text = renderResult(outcome.result, 'unauthenticated')
    expect(text).toContain('（未报告期刊，未报告年份）')
  })

  it('titles a pending call by its request, and reads the settled conclusion for its card', async () => {
    expect(presentTaoluLitCall({ diseaseOrTopic: 'breast cancer' }))
      .toEqual({ card: 'generic', title: 'breast cancer', kind: 'search', rawInput: 'breast cancer' })
    const { result } = await settle(pubmedFixture(5000, { count: 4000 }), 'breast cancer')
    // A readable envelope titles the card with the conclusion this run reached.
    expect(presentTaoluLitResult({ diseaseOrTopic: 'breast cancer' }, { content: [], isError: false, meta: litMetaFromValue(result) as unknown as JsonValue }))
      .toEqual({ card: 'generic', title: result.conclusion, kind: 'search' })
    expect(presentTaoluLitResult({ diseaseOrTopic: 'breast cancer' }, { content: [], isError: false, meta: { tool: TAOLU_LIT_TOOL_NAME, metaVersion: 1 } }))
      .toBeUndefined()
    expect(presentTaoluLitResult({ diseaseOrTopic: 'breast cancer' }, { content: [], isError: true })).toBeUndefined()
  })

  it('reads the rate mode from the configured credential', () => {
    expect(rateModeOf(litConfig())).toBe('unauthenticated')
    expect(rateModeOf(litConfig({ pubmedApiKey: 'secret-key' }))).toBe('authenticated')
    expect(rateModeOf(litConfig({ pubmedApiKey: ' ' }))).toBe('authenticated')
  })
})
