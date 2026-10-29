/**
 * The three tool bodies: what each one measures, what each one refuses, and
 * what each one must never do. The drafting and expansion tools are driven
 * through the real registry, so their declared parameter schema and their
 * refusals are observed the way the model observes them; the execution tool is
 * driven both through the registry and directly, because its measurement rules
 * are decided by the product rules rather than by the schema.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { WebRuntime } from '@deepseek-ai/dsh-web'
import {
  CJK_TEXT,
  NOT_PERFORMED_LIMITATION,
  NO_RESULT_LIMITATION,
  STANDING_LIMITATION,
  TAOLU_LIT_DECOMPOSE_TOOL_NAME,
  TAOLU_LIT_EXECUTE_TOOL_NAME,
  TAOLU_LIT_EXPAND_TOOL_NAME,
  TAOLU_LIT_META_VERSION,
  TRANSLATION_UNAVAILABLE,
} from '../src/constants.ts'
import {
  applyTaoluLitTool,
  presentTaoluLitCall,
  presentTaoluLitDraftCall,
  presentTaoluLitPlanCall,
  presentTaoluLitResult,
  rateModeOf,
  renderDraftResult,
  renderPlanResult,
  renderResult,
  runFeasibility,
} from '../src/tool.ts'
import type { TaoluLitExecution, TaoluLitRunOutcome } from '../src/tool.ts'
import { litMetaFromValue } from '../src/result.ts'
import type { TaoluLitDraftResult, TaoluLitPlanResult, TaoluLitResult } from '../src/types.ts'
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
function pubmedFixture(volume: number, duplicate: { count: number; pmids?: readonly string[] }): StubHandler {
  return (request) => {
    const term = request.url.searchParams.get('term') ?? ''
    if (request.url.pathname.endsWith('esummary.fcgi')) return esummaryResponse(request.url, SUMMARY)
    if (isDuplicate(term)) return esearchResponse(request.url, duplicate.count, duplicate.pmids ?? ['1', '2'])
    if (term.includes('Acupuncture')) return esearchResponse(request.url, 700)
    if (term.includes('trends')) return esearchResponse(request.url, 1500)
    return esearchResponse(request.url, volume)
  }
}

/** The confirmed expression every measured case below hands to the run. */
const CONFIRMED = '(breast cancer)'

/** Run one confirmed request against a stub runtime and require a settled record. */
async function settle(
  handler: StubHandler,
  request: Partial<TaoluLitExecution> & { query: string },
  overrides: Partial<Parameters<typeof litConfig>[0]> = {},
): Promise<{ result: TaoluLitResult; requests: ReturnType<typeof stubWeb>['requests'] }> {
  const stub = stubWeb(handler)
  const full: TaoluLitExecution = { topic: 'breast cancer', ...request }
  const outcome: TaoluLitRunOutcome = await runFeasibility(
    full,
    { web: stub.web, config: litConfig(overrides) },
    new AbortController().signal,
  )
  if (outcome.kind !== 'settled') throw new Error(`expected a settled run, got ${outcome.code}`)
  return { result: outcome.result, requests: stub.requests }
}

/** A `ctx.web` runtime that fails the test if anything is fetched through it. */
function inertWeb(): WebRuntime {
  return stubWeb(() => {
    throw new Error('this step must not issue a request')
  }).web
}

/**
 * Mount all three tools on a real registry.
 * @param web - the fetch runtime the execution tool reaches PubMed through.
 * @returns the context, the executor, and the registered tool specs.
 */
async function mountTools(web: WebRuntime = inertWeb()) {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  applyTaoluLitTool(ctx, litConfig(), { web })
  return ctx
}

/**
 * Execute one call through the mounted registry.
 * @param ctx - the mounted context.
 * @param name - the tool to call.
 * @param args - the model arguments.
 * @param callId - the call identity.
 * @returns the registry's result.
 */
async function execute(ctx: Context, name: string, args: unknown, callId = 'call-1'): Promise<ToolExecutionResult> {
  return await ctx.tools.execute({
    callId: callId as never,
    name,
    arguments: args,
    signal: new AbortController().signal,
  })
}

describe('a topic with a measured bibliometric coverage', () => {
  it('reports the volume, the coverage judgement, the candidates, and the neighbouring topics', async () => {
    const stub = stubWeb(pubmedFixture(5000, { count: 4000 }))
    const outcome = await runFeasibility(
      { topic: '  breast cancer  ', query: CONFIRMED, primaryTerm: 'Breast cancer' },
      { web: stub.web, config: litConfig({ pubmedApiKey: 'secret-key' }) },
      new AbortController().signal,
    )
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    const value = outcome.result

    expect(value.outcome).toBe('completed')
    expect(value.metaVersion).toBe(1)
    expect(value.tool).toBe(TAOLU_LIT_EXECUTE_TOOL_NAME)
    expect(value.topic).toBe('breast cancer')
    // The confirmed expression is measured exactly as it was handed over.
    expect(value.query).toBe(CONFIRMED)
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
    const { result } = await settle(pubmedFixture(5000, { count: 2000 }), { query: CONFIRMED, primaryTerm: 'Breast cancer' })
    expect(result.duplicateCheck.evidenceLevel).toBe('possible_coverage')
    expect(result.outcome).toBe('completed')
  })

  it('reports no coverage found when the bibliometric share is small', async () => {
    const { result } = await settle(pubmedFixture(5000, { count: 1000 }), { query: CONFIRMED, primaryTerm: 'Breast cancer' })
    expect(result.duplicateCheck.evidenceLevel).toBe('no_coverage_found')
    expect(result.outcome).toBe('completed')
  })

  it('reports a bibliometric expression with no hits without reading any article', async () => {
    const stub = stubWeb((request) => {
      const term = request.url.searchParams.get('term') ?? ''
      return isDuplicate(term) ? esearchResponse(request.url, 0) : esearchResponse(request.url, 5000)
    })
    const outcome = await runFeasibility({ topic: 'breast cancer', query: CONFIRMED }, { web: stub.web, config: litConfig() }, new AbortController().signal)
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
    const outcome = await runFeasibility({ topic: 'zika virus', query: '(zika virus)' }, { web: stub.web, config: litConfig() }, new AbortController().signal)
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
    const outcome = await runFeasibility({ topic: 'niche topic', query: '(niche topic)' }, { web: stub.web, config: litConfig() }, new AbortController().signal)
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

  it('refuses an empty or oversized topic, and an empty or oversized query, without issuing anything', async () => {
    const cases: readonly (readonly [TaoluLitExecution, string])[] = [
      [{ topic: '   ', query: CONFIRMED }, 'the topic must be a non-empty string'],
      [{ topic: 'x'.repeat(301), query: CONFIRMED }, 'the topic must be at most 300 characters'],
      [{ topic: 'breast cancer', query: '   ' }, 'the confirmed query must be a non-empty string'],
      [{ topic: 'breast cancer', query: 'x'.repeat(4097) }, 'the confirmed query must be at most 4096 characters'],
    ]
    const stub = stubWeb(request => esearchResponse(request.url, 1))
    for (const [request, message] of cases) {
      expect(await runFeasibility(request, { web: stub.web, config: litConfig() }, new AbortController().signal))
        .toEqual({ kind: 'failure', code: 'INVALID_INPUT', message })
    }
    expect(stub.requests).toHaveLength(0)
  })

  it('measures a hand-edited expression verbatim, including its own grouping', async () => {
    // The left-associative builder cannot express a right-nested group, so the
    // hand-written expression is the authoritative one and reaches PubMed unchanged.
    const handEdited = '(("breast cancer"[Title/Abstract]) AND ("TCM"[Title/Abstract] OR "acupuncture"[Title/Abstract]))'
    const stub = stubWeb(pubmedFixture(320, { count: 0 }))
    const outcome = await runFeasibility(
      { topic: 'breast cancer and TCM', query: handEdited, primaryTerm: 'breast cancer' },
      { web: stub.web, config: litConfig() },
      new AbortController().signal,
    )
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.query).toBe(handEdited)
    expect(stub.requests[0]?.url.searchParams.get('term')).toBe(handEdited)
  })

  it('fails with the reader\'s stable code when the volume search cannot settle', async () => {
    const stub = stubWeb(request => textResponse(request.url, 'down', 503))
    expect(await runFeasibility({ topic: 'breast cancer', query: CONFIRMED }, { web: stub.web, config: litConfig() }, new AbortController().signal))
      .toEqual({ kind: 'failure', code: 'PUBMED_SERVER_ERROR', message: 'PubMed answered HTTP 503' })
  })

  it('throws the abort error the registry recognizes as cancellation', async () => {
    const stub = stubWeb(request => esearchResponse(request.url, 1))
    const controller = new AbortController()
    controller.abort()
    await expect(runFeasibility({ topic: 'breast cancer', query: CONFIRMED }, { web: stub.web, config: litConfig() }, controller.signal))
      .rejects.toThrow('literature feasibility call was cancelled')
    expect(stub.requests).toHaveLength(0)
  })
})

describe('Chinese topics', () => {
  it('resolves a curated topic to the seed term the candidate searches scope', async () => {
    const stub = stubWeb(pubmedFixture(5000, { count: 4000 }))
    const outcome = await runFeasibility(
      { topic: '乳腺癌', query: '(Breast cancer OR breast carcinoma)' },
      { web: stub.web, config: litConfig() },
      new AbortController().signal,
    )
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.topic).toBe('乳腺癌')
    // The candidate expression is scoped to the resolved English term, not the
    // Chinese request.
    const candidates = stub.requests.filter(request => isCandidate(request.url.searchParams.get('term') ?? ''))
    expect(candidates).toHaveLength(2)
    expect(candidates[0]?.url.searchParams.get('term')).toContain('"Breast cancer"[Title/Abstract]')
  })

  it('reports an unresolved seed scope instead of guessing, and still measures the confirmed query', async () => {
    const stub = stubWeb(pubmedFixture(5000, { count: 4000 }))
    const outcome = await runFeasibility(
      { topic: '医用大麻', query: '(cannabis)', primaryTerm: undefined },
      { web: stub.web, config: litConfig() },
      new AbortController().signal,
    )
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.outcome).toBe('completed')
    expect(outcome.result.similarTopics).toEqual([])
    expect(outcome.result.limitations.some(limitation => limitation.includes(TRANSLATION_UNAVAILABLE))).toBe(true)
    expect(outcome.result.limitations.some(limitation => limitation.includes('未执行相似选题检索'))).toBe(true)
    // The volume and the pre-check ran; only the seed-scoped step did not.
    expect(stub.requests.filter(request => isCandidate(request.url.searchParams.get('term') ?? ''))).toHaveLength(0)
    expect(stub.requests.some(request => isDuplicate(request.url.searchParams.get('term') ?? ''))).toBe(true)
  })

  it('never sends Han text to PubMed, whatever the run measures', async () => {
    const stub = stubWeb(pubmedFixture(5000, { count: 4000 }))
    await runFeasibility(
      { topic: '乳腺癌', query: '(Breast cancer)' },
      { web: stub.web, config: litConfig() },
      new AbortController().signal,
    )
    for (const request of stub.requests) {
      expect(CJK_TEXT.test(request.url.searchParams.get('term') ?? '')).toBe(false)
    }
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
    const outcome = await runFeasibility({ topic: 'breast cancer', query: CONFIRMED }, { web: stub.web, config: litConfig() }, new AbortController().signal)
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
    const outcome = await runFeasibility({ topic: 'breast cancer', query: CONFIRMED }, { web: stub.web, config: litConfig() }, new AbortController().signal)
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
    const outcome = await runFeasibility({ topic: 'breast cancer', query: CONFIRMED }, { web: stub.web, config: litConfig() }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result).toMatchObject({ outcome: 'completed', topArticles: [], similarTopics: [] })
    expect(outcome.result.limitations.some(limitation => limitation.includes('未返回标识'))).toBe(true)
    expect(stub.requests).toHaveLength(2)
  })

  it('reports both an unresolved seed scope and a failed pre-check when the run reached both', async () => {
    const stub = stubWeb((request) => {
      const term = request.url.searchParams.get('term') ?? ''
      return isDuplicate(term) ? textResponse(request.url, 'down', 503) : esearchResponse(request.url, 5000)
    })
    const outcome = await runFeasibility(
      { topic: '医用大麻', query: '(cannabis)' },
      { web: stub.web, config: litConfig() },
      new AbortController().signal,
    )
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.outcome).toBe('conditional')
    expect(outcome.result.limitations).toContain(NO_RESULT_LIMITATION)
    expect(outcome.result.limitations.some(limitation => limitation.includes('未执行相似选题检索'))).toBe(true)
  })

  it('omits a candidate topic whose count search does not settle and says how many', async () => {
    const stub = stubWeb((request) => {
      const term = request.url.searchParams.get('term') ?? ''
      if (isCandidate(term)) return textResponse(request.url, 'down', 503)
      return pubmedFixture(5000, { count: 4000 })(request, 1)
    })
    const outcome = await runFeasibility(
      { topic: 'breast cancer', query: CONFIRMED, primaryTerm: 'Breast cancer' },
      { web: stub.web, config: litConfig() },
      new AbortController().signal,
    )
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.outcome).toBe('completed')
    expect(outcome.result.similarTopics).toEqual([])
    expect(outcome.result.limitations.some(limitation => limitation === '有 2 个候选主题的计数检索未完成，未列入 similarTopics。')).toBe(true)
  })
})

describe('presentation and rendering', () => {
  it('renders the expression, the source, the counts, the candidates, the limits, and the rate mode', async () => {
    const { result } = await settle(pubmedFixture(5000, { count: 4000 }), { query: CONFIRMED, primaryTerm: 'Breast cancer' })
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

  it('states that a candidate the source did not describe carries no journal or year', async () => {
    const stub = stubWeb((request) => {
      const term = request.url.searchParams.get('term') ?? ''
      if (request.url.pathname.endsWith('esummary.fcgi')) return esummaryResponse(request.url, { 1: { title: 'Breast cancer bibliometrics' } })
      if (isDuplicate(term)) return esearchResponse(request.url, 400, ['1'])
      if (isCandidate(term)) return esearchResponse(request.url, 600)
      return esearchResponse(request.url, 500)
    })
    const outcome = await runFeasibility(
      { topic: 'breast cancer', query: CONFIRMED, primaryTerm: 'Breast cancer' },
      { web: stub.web, config: litConfig() },
      new AbortController().signal,
    )
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.topArticles).toEqual([
      { pmid: '1', title: 'Breast cancer bibliometrics', journal: null, year: null },
    ])
    const text = renderResult(outcome.result, 'unauthenticated')
    expect(text).toContain('（未报告期刊，未报告年份）')
  })

  it('titles a pending call by its topic, and reads the settled conclusion for its card', async () => {
    expect(presentTaoluLitCall({ topic: 'breast cancer', query: CONFIRMED }))
      .toEqual({ card: 'generic', title: 'breast cancer', kind: 'search', rawInput: CONFIRMED })
    const { result } = await settle(pubmedFixture(5000, { count: 4000 }), { query: CONFIRMED, primaryTerm: 'Breast cancer' })
    // A readable envelope titles the card with the conclusion this run reached.
    expect(presentTaoluLitResult({ topic: 'breast cancer', query: CONFIRMED }, { content: [], isError: false, meta: litMetaFromValue(result) as unknown as JsonValue }))
      .toEqual({ card: 'generic', title: result.conclusion, kind: 'search' })
    expect(presentTaoluLitResult({ topic: 'breast cancer', query: CONFIRMED }, { content: [], isError: false, meta: { tool: TAOLU_LIT_EXECUTE_TOOL_NAME, metaVersion: 1 } }))
      .toBeUndefined()
    expect(presentTaoluLitResult({ topic: 'breast cancer', query: CONFIRMED }, { content: [], isError: true })).toBeUndefined()
  })

  it('reads the rate mode from the configured credential', () => {
    expect(rateModeOf(litConfig())).toBe('unauthenticated')
    expect(rateModeOf(litConfig({ pubmedApiKey: 'secret-key' }))).toBe('authenticated')
    expect(rateModeOf(litConfig({ pubmedApiKey: ' ' }))).toBe('authenticated')
  })
})

describe('the drafting tool', () => {
  it('records the normalized structure and issues no request', async () => {
    const ctx = await mountTools()
    const result = await execute(ctx, TAOLU_LIT_DECOMPOSE_TOOL_NAME, {
      topic: ' 乳腺癌 肝癌和中医 ',
      terms: [' 乳腺癌 ', '肝癌', '中医'],
      relations: ['OR', 'AND'],
    })
    expect(result.isError).toBe(false)
    expect(result.value).toEqual({
      tool: TAOLU_LIT_DECOMPOSE_TOOL_NAME,
      metaVersion: TAOLU_LIT_META_VERSION,
      topic: '乳腺癌 肝癌和中医',
      terms: ['乳腺癌', '肝癌', '中医'],
      relations: ['OR', 'AND'],
    })
    // The recorded envelope is what the projection folds back.
    expect(result.meta).toEqual({
      tool: TAOLU_LIT_DECOMPOSE_TOOL_NAME,
      metaVersion: TAOLU_LIT_META_VERSION,
      draft: { topic: '乳腺癌 肝癌和中医', terms: ['乳腺癌', '肝癌', '中医'], relations: ['OR', 'AND'] },
    })
    expect(renderDraftResult(result.value as unknown as TaoluLitDraftResult)).toContain('本步不执行任何检索')
    await ctx.fiber.dispose()
  })

  it('refuses a structure whose relations do not pair the slots, with its stable code', async () => {
    const ctx = await mountTools()
    const result = await execute(ctx, TAOLU_LIT_DECOMPOSE_TOOL_NAME, { topic: 't', terms: ['a', 'b'], relations: [] })
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({
      name: 'HarnessError',
      code: 'RELATIONS_LENGTH_MISMATCH',
    })
    await ctx.fiber.dispose()
  })

  it('lets the registry refuse an operator outside the vocabulary before the body runs', async () => {
    const ctx = await mountTools()
    const result = await execute(ctx, TAOLU_LIT_DECOMPOSE_TOOL_NAME, { topic: 't', terms: ['a', 'b'], relations: ['XOR'] })
    expect(result.isError).toBe(true)
    expect(result.error?.info?.code).toBe('INVALID_ARGS')
    await ctx.fiber.dispose()
  })

  it('carries the model-side drafting convention in its description', async () => {
    const ctx = await mountTools()
    const description = ctx.tools.get(TAOLU_LIT_DECOMPOSE_TOOL_NAME)?.description ?? ''
    expect(description).toContain('Draft the term slots')
    expect(description).toContain('drafts only')
    expect(description).toContain('runs no PubMed search')
    expect(description).toContain('the user, not this tool and not you, owns the boolean structure')
    await ctx.fiber.dispose()
  })

  it('titles a pending drafting card by its topic, and renders a single-slot draft without a grouping note', async () => {
    const args = { topic: 'breast cancer', terms: ['breast cancer'], relations: [] }
    expect(presentTaoluLitDraftCall(args))
      .toEqual({ card: 'generic', title: 'breast cancer', kind: 'search', rawInput: 'breast cancer' })
    const ctx = await mountTools()
    const spec = ctx.tools.get(TAOLU_LIT_DECOMPOSE_TOOL_NAME)
    expect(spec?.presentCall?.(args)).toEqual({ card: 'generic', title: 'breast cancer', kind: 'search', rawInput: 'breast cancer' })

    const executed = await execute(ctx, TAOLU_LIT_DECOMPOSE_TOOL_NAME, args)
    const value = executed.value as unknown as TaoluLitDraftResult
    expect(spec?.output.presentationMeta?.(args, executed.value as JsonValue)).toEqual({
      tool: TAOLU_LIT_DECOMPOSE_TOOL_NAME,
      metaVersion: TAOLU_LIT_META_VERSION,
      draft: { topic: 'breast cancer', terms: ['breast cancer'], relations: [] },
    })
    const text = renderDraftResult(value)
    expect(text).toContain('- 词槽 1：breast cancer')
    // One slot carries no operator, so there is no grouping rule to state.
    expect(text).not.toContain('括号化规则')
    await ctx.fiber.dispose()
  })

  it('unregisters all three tools when its registration is disposed', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    const dispose = applyTaoluLitTool(ctx, litConfig(), { web: inertWeb() })
    expect(ctx.tools.get(TAOLU_LIT_DECOMPOSE_TOOL_NAME)).toBeDefined()
    expect(ctx.tools.get(TAOLU_LIT_EXPAND_TOOL_NAME)).toBeDefined()
    expect(ctx.tools.get(TAOLU_LIT_EXECUTE_TOOL_NAME)).toBeDefined()
    dispose()
    expect(ctx.tools.get(TAOLU_LIT_DECOMPOSE_TOOL_NAME)).toBeUndefined()
    expect(ctx.tools.get(TAOLU_LIT_EXPAND_TOOL_NAME)).toBeUndefined()
    expect(ctx.tools.get(TAOLU_LIT_EXECUTE_TOOL_NAME)).toBeUndefined()
    await ctx.fiber.dispose()
  })
})

describe('the expansion tool', () => {
  it('expands proposed terms locally, assembles the confirmed relations, and issues zero requests', async () => {
    const stub = stubWeb(() => { throw new Error('expansion must not fetch') })
    const ctx = await mountTools(stub.web)
    const result = await execute(ctx, TAOLU_LIT_EXPAND_TOOL_NAME, {
      topic: '肌骨超声和罕见肌病',
      terms: [
        { text: '肌骨超声', translated: 'Musculoskeletal ultrasound', synonyms: ['Musculoskeletal sonography'] },
        { text: '罕见肌病', translated: 'Rare myopathy' },
      ],
      relations: ['AND'],
      omit: [],
    })
    expect(result.isError).toBe(false)
    const value = result.value as unknown as TaoluLitPlanResult
    expect(value.query).toBe(
      '(("Musculoskeletal ultrasound"[Title/Abstract] OR "Musculoskeletal sonography"[Title/Abstract])'
      + ' AND ("Rare myopathy"[Title/Abstract]))',
    )
    expect(result.meta).toMatchObject({ tool: TAOLU_LIT_EXPAND_TOOL_NAME, metaVersion: TAOLU_LIT_META_VERSION })
    expect(renderPlanResult(value)).toContain('本步未核验 MeSH 候选词，也不执行任何检索')
    expect(stub.requests).toHaveLength(0)
    await ctx.fiber.dispose()
  })

  it('reports an unmatched omit entry and refuses a slot it emptied, each with its own code', async () => {
    const ctx = await mountTools()
    const unmatched = await execute(ctx, TAOLU_LIT_EXPAND_TOOL_NAME, {
      topic: '中医',
      terms: [{ text: '中医' }],
      relations: [],
      omit: ['nope'],
    })
    expect(unmatched.isError).toBe(false)
    expect((unmatched.value as unknown as TaoluLitPlanResult).unmatchedOmit).toEqual(['nope'])

    const emptied = await execute(ctx, TAOLU_LIT_EXPAND_TOOL_NAME, {
      topic: '中医',
      terms: [{ text: '中医' }],
      relations: [],
      omit: ['TCM', 'Traditional Chinese Medicine', 'Chinese medicine', 'Medicine, Chinese Traditional'],
    })
    expect(emptied.isError).toBe(true)
    expect(emptied.error?.info?.code).toBe('EMPTY_TERM_GROUP')
    expect(emptied.content.map(block => block.type === 'text' ? block.text : '').join('')).toContain('term slot 1「中医」')
    await ctx.fiber.dispose()
  })

  it('blocks the entire query when a Chinese slot has no English candidate, with zero requests', async () => {
    const stub = stubWeb(() => { throw new Error('expansion must not fetch') })
    const ctx = await mountTools(stub.web)
    const result = await execute(ctx, TAOLU_LIT_EXPAND_TOOL_NAME, {
      topic: '医用大麻和肌骨超声',
      terms: [{ text: '医用大麻' }, { text: '肌骨超声', translated: 'Musculoskeletal ultrasound' }],
      relations: ['AND'],
    })
    expect(result.isError).toBe(false)
    const value = result.value as unknown as TaoluLitPlanResult
    expect(value.slots[0]).toEqual({ term: '医用大麻', translated: null, expansions: [], resolution: 'unresolved' })
    expect(value.slots[1]?.resolution).toBe('resolved')
    expect(value.query).toBeNull()
    expect(renderPlanResult(value)).toContain('未解析')
    expect(stub.requests).toHaveLength(0)
    await ctx.fiber.dispose()
  })

  it('carries the relay and left-association conventions in its description', async () => {
    const ctx = await mountTools()
    const description = ctx.tools.get(TAOLU_LIT_EXPAND_TOOL_NAME)?.description ?? ''
    expect(description).toContain('Relay the structure the user confirmed on the panel exactly')
    expect(description).toContain('never call this tool before the user has confirmed the structure')
    expect(description).toContain('This tool runs no PubMed search')
    expect(description).toContain('every candidate must retain all its core concepts')
    expect(description).toContain('unverified model proposals, not validated MeSH headings')
    expect(description).toContain('do not write a boolean query yourself')
    expect(description).toContain('curated entry supplies terms only when the slot has no searchable English proposal')
    expect(description).toContain('left-associative')
    expect(description).toContain('A OR (B AND C)')
    await ctx.fiber.dispose()
  })

  it('titles a pending expansion card by its topic and records the plan envelope', async () => {
    const args = { topic: '乳腺癌', terms: [{ text: '乳腺癌' }], relations: [] }
    expect(presentTaoluLitPlanCall(args))
      .toEqual({ card: 'generic', title: '乳腺癌', kind: 'search', rawInput: '乳腺癌' })
    const ctx = await mountTools()
    const spec = ctx.tools.get(TAOLU_LIT_EXPAND_TOOL_NAME)
    expect(spec?.presentCall?.(args)).toEqual({ card: 'generic', title: '乳腺癌', kind: 'search', rawInput: '乳腺癌' })

    const executed = await execute(ctx, TAOLU_LIT_EXPAND_TOOL_NAME, args)
    const value = executed.value as unknown as TaoluLitPlanResult
    expect(spec?.output.presentationMeta?.(args, executed.value as JsonValue)).toEqual({
      tool: TAOLU_LIT_EXPAND_TOOL_NAME,
      metaVersion: TAOLU_LIT_META_VERSION,
      plan: {
        topic: '乳腺癌',
        relations: [],
        slots: value.slots,
        query: value.query,
        unmatchedOmit: [],
      },
    })
    await ctx.fiber.dispose()
  })
})

describe('the execution tool', () => {
  it('measures the confirmed expression verbatim through the registry', async () => {
    const stub = stubWeb(pubmedFixture(5000, { count: 4000 }))
    const ctx = await mountTools(stub.web)
    const result = await execute(ctx, TAOLU_LIT_EXECUTE_TOOL_NAME, {
      topic: 'breast cancer',
      query: CONFIRMED,
      primaryTerm: 'Breast cancer',
    })
    expect(result.isError).toBe(false)
    expect(result.value).toMatchObject({ outcome: 'completed', tool: TAOLU_LIT_EXECUTE_TOOL_NAME, query: CONFIRMED })
    expect(stub.requests[0]?.url.searchParams.get('term')).toBe(CONFIRMED)
    await ctx.fiber.dispose()
  })

  it('carries the confirmation gate and the hand-edit escape in its description', async () => {
    const ctx = await mountTools()
    const description = ctx.tools.get(TAOLU_LIT_EXECUTE_TOOL_NAME)?.description ?? ''
    expect(description).toContain('Call it only after the user has confirmed the structure on the panel')
    expect(description).toContain('Pass the confirmed expression verbatim in query')
    expect(description).toContain('never re-plans or rewrites it')
    expect(description).toContain('A OR (B AND C)')
    expect(description).toContain('they write it in the Query box')
    await ctx.fiber.dispose()
  })

  it('refuses an empty confirmed expression through the registry', async () => {
    const ctx = await mountTools()
    const result = await execute(ctx, TAOLU_LIT_EXECUTE_TOOL_NAME, { topic: 'breast cancer', query: '   ' })
    expect(result.isError).toBe(true)
    expect(result.error?.info).toEqual({ name: 'TaoluLitError', code: 'INVALID_INPUT' })
    await ctx.fiber.dispose()
  })
})
