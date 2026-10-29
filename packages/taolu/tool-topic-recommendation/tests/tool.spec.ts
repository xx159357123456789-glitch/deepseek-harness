/**
 * Tool-surface behavior: activation-time configuration checks, the bounded
 * request schema with upstream normalization, verbatim pass-through of the
 * engine's business copy, the output envelope drift guard, and presentation.
 *
 * The recommendation scenarios read the repository's real catalog snapshot
 * (assets/topic/catalog-snapshot.json), whose bytes are pinned by the sibling
 * manifest's SHA-256, so the engine's answers are deterministic.
 */

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { ToolResult } from '@deepseek-ai/dsh-tools'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import {
  readCatalogSnapshot,
  RecommendationEngine,
  SnapshotCatalogDatabase,
  type RecommendationResult,
} from '@deepseek-ai/dsh-topic-recommendation'
import { assertConfigBounds, loadVerifiedSnapshot } from '../src/config.ts'
import { TAOLU_TOPIC_META_VERSION, TAOLU_TOPIC_TOOL_NAME } from '../src/constants.ts'
import { TaoluTopicError, type TaoluTopicErrorCode } from '../src/errors.ts'
import {
  presentTaoluTopicCall,
  presentTaoluTopicResult,
  renderResult,
  runRecommendation,
  topicToolDefinition,
} from '../src/tool.ts'
import { resultSchema, WIRE_BOUNDS, type TaoluTopicResult } from '../src/wire.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** The repository's real, manifest-pinned catalog snapshot. */
const SNAPSHOT_PATH = fileURLToPath(new URL('../../../../assets/topic/catalog-snapshot.json', import.meta.url))

/** One engine over the real snapshot, built once per suite. */
let engine: RecommendationEngine | undefined

function realEngine(): RecommendationEngine {
  engine ??= new RecommendationEngine(new SnapshotCatalogDatabase(readCatalogSnapshot(SNAPSHOT_PATH)))
  return engine
}

/** The ticket scenario: 肺癌, budget 4.5 万元, direction hint 单细胞. */
const LUNG_REQUEST = {
  department: '呼吸科',
  disease: '肺癌',
  intent: 'unspecified',
  direction_hint: '单细胞',
  target_if: null,
  budget_w: 4.5,
  has_own_data: null,
  data_quality_flags: [],
  customer_message: '预算大概四万五，希望做单细胞',
  mvp_only: false,
  mvp_route_type: '',
  study_drugs: [],
  comparison_drugs: [],
  target_event: '',
  target_soc: '',
} as const

/** The envelope fields the result declares, mirrored from the wire schema. */
const RESULT_PROPERTIES = [
  'cards', 'catalog_source', 'guidance', 'metaVersion', 'mode', 'notice', 'tool',
].sort()

/** Assert one sync call throws the package's stable error with the given code. */
function expectCode(fn: () => unknown, code: TaoluTopicErrorCode): void {
  try {
    fn()
    expect.unreachable()
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(TaoluTopicError)
    expect((error as TaoluTopicError).code).toBe(code)
  }
}

/** Minimal execution context; the tool body reads only the abort signal. */
function execFor(signal: AbortSignal): Parameters<ReturnType<typeof topicToolDefinition>['execute']>[1] {
  return { signal } as unknown as Parameters<ReturnType<typeof topicToolDefinition>['execute']>[1]
}

describe('catalog snapshot configuration', () => {
  it('verifies the real snapshot against its manifest before parsing', () => {
    const snapshot = readCatalogSnapshot(SNAPSHOT_PATH)
    // The manifest pins these counts and this origin; a swapped export fails here.
    expect(snapshot.counts).toEqual({ catalog_routes: 142, department_diseases: 1167, disease_evidence: 7888 })
    expect(snapshot.source.catalogSource).toBe('feishu')
  })

  it('rejects a snapshot whose bytes no longer match the manifest hash', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-tool-topic-tampered-'))
    roots.push(root)
    const path = join(root, 'copy.json')
    const contents = await readFile(SNAPSHOT_PATH, 'utf8')
    await writeFile(path, `${contents} `)
    await writeFile(join(root, 'copy.manifest.json'), await readFile(
      fileURLToPath(new URL('../../../../assets/topic/catalog-snapshot.manifest.json', import.meta.url)),
      'utf8',
    ))
    expect(() => readCatalogSnapshot(path)).toThrow(/hash mismatch/)
  })

  it('fails loud at activation when the snapshot path is blank or unreadable', () => {
    expectCode(() => { assertConfigBounds({ catalogSnapshotPath: '   ' }) }, 'INVALID_CATALOG_SNAPSHOT')
    expectCode(
      () => loadVerifiedSnapshot({ catalogSnapshotPath: join(tmpdir(), 'dsh-tool-topic-no-such-snapshot.json') }),
      'INVALID_CATALOG_SNAPSHOT',
    )
    expect(() => { assertConfigBounds({ catalogSnapshotPath: SNAPSHOT_PATH }) }).not.toThrow()
  })
})

describe('recommendation over the real snapshot', () => {
  it('answers the 肺癌 / 4.5 万 / 单细胞 request with Top3 cards or an honest guidance state', () => {
    const result = runRecommendation(LUNG_REQUEST, realEngine(), new AbortController().signal)
    expect(Object.keys(result).sort()).toEqual(RESULT_PROPERTIES)
    expect(result.tool).toBe(TAOLU_TOPIC_TOOL_NAME)
    expect(result.metaVersion).toBe(TAOLU_TOPIC_META_VERSION)
    expect(result.catalog_source).toBe('feishu')
    expect(result.notice).toBe('结果基于当前已同步的在售目录；不构成发文、录用或数据一定适配的承诺。')
    expect([
      'routine_recommendation',
      'needs_data_confirmation',
      'needs_budget_confirmation',
      'needs_manual_consultation',
      'needs_catalog_completion',
      'needs_disease_library',
      'needs_disease_confirmation',
    ]).toContain(result.mode)
    expect(result.cards.length).toBeLessThanOrEqual(3)
    if (result.mode === 'routine_recommendation') {
      expect(result.cards.length).toBeGreaterThan(0)
      result.cards.forEach((card, index) => {
        expect(card.rank).toBe(index + 1)
        expect(card.disease).toBe('肺癌')
        expect(card.route_name).not.toBe('')
        expect(card.price).not.toBe('')
        expect(card.delivery_cycle).not.toBe('')
        expect(card.recommendation_reason).not.toBe('')
      })
    } else {
      expect(result.cards).toEqual([])
      expect(result.guidance).not.toBe('')
    }
    // The pinned bytes make the answer deterministic; the observed mode is
    // pinned so a swapped snapshot fails loudly instead of drifting silently.
    expect(result.mode).toBe('routine_recommendation')
    // The tool passes the engine's business copy through verbatim: the same
    // request straight into the engine must produce the same five fields.
    const direct: RecommendationResult = realEngine().recommend({ ...LUNG_REQUEST, formal_only: true })
    const { metaVersion: _metaVersion, tool: _tool, ...mirrored } = result
    expect(mirrored).toEqual({
      mode: direct.mode,
      catalog_source: direct.catalog_source,
      notice: direct.notice,
      guidance: direct.guidance,
      cards: direct.cards,
    })
    // A repeated call over the same verified snapshot returns the same answer.
    expect(runRecommendation(LUNG_REQUEST, realEngine(), new AbortController().signal)).toEqual(result)
  })

  it('passes guidance-state copy through verbatim, with no default filling', () => {
    const engine = realEngine()
    const noBudget = runRecommendation({ ...LUNG_REQUEST, budget_w: null }, engine, new AbortController().signal)
    expect(noBudget.mode).toBe('needs_budget_confirmation')
    expect(noBudget.guidance).toBe('请补充客户预算（万元），才能按预算档位输出 Top3 推荐。')
    expect(noBudget.cards).toEqual([])
    const humanOnly = runRecommendation({ ...LUNG_REQUEST, budget_w: 10 }, engine, new AbortController().signal)
    expect(humanOnly.mode).toBe('needs_manual_consultation')
    expect(humanOnly.guidance).toBe('预算达到 10 万元及以上，当前规则应转人工专家定制，不输出标准化套餐。')
    const noDisease = runRecommendation(
      { ...LUNG_REQUEST, department: '', disease: '', budget_w: 1 },
      engine,
      new AbortController().signal,
    )
    expect(noDisease.mode).toBe('needs_disease_confirmation')
    expect(noDisease.guidance).toBe('尚未识别具体疾病或有效的科室候选。请先在 WorkBuddy 中将宽泛研究领域拆解为具体疾病后再查询。')
  })

  it('normalizes requests the way the upstream pydantic model does', () => {
    const messy = runRecommendation(
      {
        ...LUNG_REQUEST,
        disease: ' 肺癌 ',
        department: '呼吸科 ',
        data_quality_flags: ['human_data', 'drug_study', 'human_data'],
        study_drugs: ['阿司匹林', '阿司匹林'],
      },
      realEngine(),
      new AbortController().signal,
    )
    const clean = runRecommendation(
      { ...LUNG_REQUEST, data_quality_flags: ['drug_study', 'human_data'], study_drugs: ['阿司匹林'] },
      realEngine(),
      new AbortController().signal,
    )
    expect(messy).toEqual(clean)
  })
})

describe('request schema bounds', () => {
  it('rejects over-bound and off-vocabulary input with the stable INVALID_INPUT code', () => {
    const engine = realEngine()
    const signal = new AbortController().signal
    const overLongDisease = '肺'.repeat(WIRE_BOUNDS.disease + 1)
    expectCode(() => runRecommendation({ ...LUNG_REQUEST, disease: overLongDisease }, engine, signal), 'INVALID_INPUT')
    expectCode(() => runRecommendation({ ...LUNG_REQUEST, intent: 'bogus' }, engine, signal), 'INVALID_INPUT')
    expectCode(() => runRecommendation({ ...LUNG_REQUEST, budget_w: -1 }, engine, signal), 'INVALID_INPUT')
    expectCode(
      () => runRecommendation({ ...LUNG_REQUEST, target_if: WIRE_BOUNDS.targetIf + 1 }, engine, signal),
      'INVALID_INPUT',
    )
    const tooManyFlags = Array.from({ length: WIRE_BOUNDS.qualityFlags + 1 }, (_, index) => `flag_${index}`)
    expectCode(() => runRecommendation({ ...LUNG_REQUEST, data_quality_flags: tooManyFlags }, engine, signal), 'INVALID_INPUT')
    expectCode(() => runRecommendation({ ...LUNG_REQUEST, bogus: 1 }, engine, signal), 'INVALID_INPUT')
  })

  it('rejects caller cancellation with the registry abort identity', () => {
    const controller = new AbortController()
    controller.abort()
    try {
      runRecommendation(LUNG_REQUEST, realEngine(), controller.signal)
      expect.unreachable()
    } catch (error: unknown) {
      expect((error as DOMException).name).toBe('AbortError')
    }
  })
})

describe('tool definition', () => {
  it('rejects mistyped arguments with the registry argument error before parsing', async () => {
    const definition = topicToolDefinition(realEngine())
    await expect(definition.execute({ ...LUNG_REQUEST, disease: 123 }, execFor(new AbortController().signal)))
      .rejects.toThrow(ToolArgsError)
    await expect(definition.execute({ ...LUNG_REQUEST, budget_w: '4.5' }, execFor(new AbortController().signal)))
      .rejects.toThrow(ToolArgsError)
  })

  it('executes a minimal call through the declared schema and returns the envelope', async () => {
    const definition = topicToolDefinition(realEngine())
    const value = resultSchema.parse(await definition.execute({ disease: '肺癌' }, execFor(new AbortController().signal)))
    expect(Object.keys(value).sort()).toEqual(RESULT_PROPERTIES)
    // No budget was given, so the formal output contract answers with the
    // budget-confirmation guidance instead of cards.
    expect(value.mode).toBe('needs_budget_confirmation')
    expect(value.cards).toEqual([])
  })

  it('declares the model-facing surface: name, description, parameters, and concurrency', () => {
    const definition = topicToolDefinition(realEngine())
    expect(definition.name).toBe(TAOLU_TOPIC_TOOL_NAME)
    expect(definition.description).toContain('manifest-verified catalog snapshot')
    expect(definition.isConcurrencySafe?.({ disease: '肺癌' })).toBe(true)
    const properties = (definition.parameters as { properties: Record<string, unknown> }).properties
    expect(Object.keys(properties).sort()).toEqual([
      'budget_w',
      'comparison_drugs',
      'customer_message',
      'data_quality_flags',
      'department',
      'direction_hint',
      'disease',
      'has_own_data',
      'intent',
      'mvp_only',
      'mvp_route_type',
      'study_drugs',
      'target_event',
      'target_if',
      'target_soc',
    ])
  })

  it('renders the result through the declared output projection', async () => {
    const definition = topicToolDefinition(realEngine())
    const value = (await definition.execute(LUNG_REQUEST, execFor(new AbortController().signal))) as TaoluTopicResult
    const content = definition.output.render(LUNG_REQUEST, value)
    expect(content).toHaveLength(1)
    expect(content[0]?.type).toBe('text')
    expect(definition.output.presentationMeta?.(LUNG_REQUEST, value)).toBe(value)
  })
})

describe('model-facing rendering and presentation', () => {
  const guidanceValue: TaoluTopicResult = {
    metaVersion: TAOLU_TOPIC_META_VERSION,
    tool: TAOLU_TOPIC_TOOL_NAME,
    mode: 'needs_budget_confirmation',
    catalog_source: 'feishu',
    notice: '结果基于当前已同步的在售目录；不构成发文、录用或数据一定适配的承诺。',
    guidance: '请补充客户预算（万元），才能按预算档位输出 Top3 推荐。',
    cards: [],
  }

  const routineValue: TaoluTopicResult = {
    metaVersion: TAOLU_TOPIC_META_VERSION,
    tool: TAOLU_TOPIC_TOOL_NAME,
    mode: 'routine_recommendation',
    catalog_source: 'feishu',
    notice: '结果基于当前已同步的在售目录；不构成发文、录用或数据一定适配的承诺。',
    guidance: '',
    cards: [
      {
        rank: 1,
        disease: '肺癌',
        route_name: '单细胞转录组',
        method_highlight: '单细胞测序',
        route_family: 'single_cell',
        price: '4.5W',
        delivery_cycle: '2个月',
        activity: '开学季',
        data_quality_requirements: ['人源数据'],
        reference_pmid: '31234567',
        recommendation_reason: '推荐理由逐字段原文',
        customer_talking_point: '客户话术原文',
        customer_solution: '客户方案原文',
        operator_solution: '运营方案原文',
      },
      {
        rank: 2,
        disease: '肺癌',
        route_name: 'GEO-bulk 转录组',
        method_highlight: 'bulk 测序',
        route_family: 'geo_bulk',
        price: '3.8W',
        delivery_cycle: '1个月',
        activity: '',
        data_quality_requirements: [],
        reference_pmid: '',
        recommendation_reason: '另一条推荐理由原文',
        customer_talking_point: '另一条客户话术原文',
        customer_solution: '',
        operator_solution: '',
      },
    ],
  }

  it('prints the guidance text verbatim and never fills a default', () => {
    const text = renderResult(guidanceValue)
    expect(text).toContain(guidanceValue.guidance)
    expect(text).toContain(guidanceValue.notice)
    expect(text).not.toContain('推荐理由')
  })

  it('prints every card field verbatim, with optional lines only when present', () => {
    const text = renderResult(routineValue)
    expect(text).toContain('1. 单细胞转录组（4.5W / 2个月）')
    expect(text).toContain('推荐理由：推荐理由逐字段原文')
    expect(text).toContain('客户话术：客户话术原文')
    expect(text).toContain('基准文献 PMID：31234567')
    expect(text).toContain('活动：开学季')
    expect(text).toContain('数据质量要求：人源数据')
    expect(text).toContain('2. GEO-bulk 转录组（3.8W / 1个月）')
    // The second card carries no PMID, activity, or requirements: no line appears.
    expect(text.match(/基准文献 PMID/gu)).toHaveLength(1)
    expect(text.match(/活动：/gu)).toHaveLength(1)
    expect(text.match(/数据质量要求/gu)).toHaveLength(1)
    expect(text).toContain(routineValue.notice)
  })

  it('presents the pending call by disease and the completed call by mode', () => {
    expect(presentTaoluTopicCall({ disease: '肺癌' }).title).toBe('肺癌')
    expect(presentTaoluTopicCall({ disease: '  ' }).title).toBe('Topic recommendation')
    const completed: ToolResult = {
      content: [{ type: 'text', text: renderResult(guidanceValue) }],
      isError: false,
      meta: guidanceValue,
    }
    const view = presentTaoluTopicResult({ disease: '肺癌' }, completed)
    expect(view?.title).toBe('肺癌 — needs_budget_confirmation')
    const completedRoutine: ToolResult = { content: [], isError: false, meta: routineValue }
    expect(presentTaoluTopicResult({ disease: '' }, completedRoutine)?.title)
      .toBe('Topic recommendation — routine_recommendation')
    // A foreign, stale-version, malformed, or failed payload renders no card.
    const failed: ToolResult = { content: [], isError: true }
    expect(presentTaoluTopicResult({ disease: '肺癌' }, failed)).toBeUndefined()
    const bare: ToolResult = { content: [], isError: false }
    expect(presentTaoluTopicResult({ disease: '肺癌' }, bare)).toBeUndefined()
    const foreign: ToolResult = { content: [], isError: false, meta: { tool: 'other' } }
    expect(presentTaoluTopicResult({ disease: '肺癌' }, foreign)).toBeUndefined()
    const stale: ToolResult = { content: [], isError: false, meta: { ...guidanceValue, metaVersion: 2 } }
    expect(presentTaoluTopicResult({ disease: '肺癌' }, stale)).toBeUndefined()
  })
})
