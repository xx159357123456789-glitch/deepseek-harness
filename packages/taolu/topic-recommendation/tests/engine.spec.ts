/**
 * Engine behavior tests over synthetic snapshots: one test per ported branch
 * of the upstream `RecommendationEngine` — mode guards, route admission,
 * flags/budget filtering, ranking order, direction/target matching, and all
 * three render paths (unstructured, formal, MVP) with their business copy.
 */

import { describe, expect, test } from 'vitest'
import type { CatalogSnapshotData } from '../src/loader.ts'
import { SnapshotCatalogDatabase } from '../src/catalog.ts'
import { RecommendationEngine, type RecommendInput } from '../src/engine.ts'
import type { CatalogRoute, DepartmentDiseaseRow, DiseaseEvidenceRow } from '../src/types.ts'

/** A fully populated recommendable route; tests override single fields. */
function makeRoute(overrides: Partial<CatalogRoute> = {}): CatalogRoute {
  return {
    source_record_id: 'recDefault0001',
    category1: '转录组',
    category2: '转录组',
    method_highlight: '转录组+通路分析',
    route_family: 'geo_bulk',
    data_quality_requirements: [],
    sale_status: 'active',
    is_promoted: false,
    price: '3.8W',
    member_price: '',
    delivery_cycle: '2个月',
    activity: '',
    legacy_template_tag: '',
    synced_at: '2026-09-04T01:44:08+00:00',
    display_name: '',
    route_tags: [],
    recommended_talking_point: '',
    reference_pmid: '',
    benchmark_title: '',
    benchmark_storyline: '',
    replaceable_elements: '',
    input_fit_conditions: '',
    innovation_notes: '',
    proposal_header: '面向客户的转录组方案',
    basic_tier_info: '基础服务说明',
    professional_talking_point: '技术路线内容',
    lay_talking_point: '通俗卖点内容',
    customer_communication: '第一句话。第二句话。第三句话。',
    feasibility_boundary: '边界说明',
    benchmark_status: '',
    positioning_label: '',
    topic_value: '选题价值说明文本',
    upsell_guidance: '升单引导内容',
    internal_risk: '',
    journal: '',
    impact_factor: '',
    score_band: '',
    data_type: '生信',
    service_assurance: '',
    solution_score: 8.5,
    priority_recommend: '',
    catalog_order: 1,
    ...overrides,
  }
}

/** An evidence row helper. */
function evidence(disease: string, route_family: string, level = 'approved'): DiseaseEvidenceRow {
  return {
    disease,
    route_family,
    evidence_level: level,
    note: '',
    source: 'disease_audit',
    updated_at: '2026-09-04T01:44:08+00:00',
  }
}

/** A department-disease row helper. */
function departmentRow(department: string, disease: string, priority: number): DepartmentDiseaseRow {
  return {
    department,
    disease,
    priority,
    source: 'geo_verified_full',
    updated_at: '2026-09-04T01:44:08+00:00',
  }
}

/** Build a snapshot with the given tables and a configurable catalog source. */
function makeSnapshot(options: {
  routes: readonly CatalogRoute[]
  evidence?: readonly DiseaseEvidenceRow[]
  departments?: readonly DepartmentDiseaseRow[]
  catalogSource?: string
}): CatalogSnapshotData {
  return {
    format: 'dsh-taolu/catalog-snapshot@1',
    exportedAt: '2026-09-15T07:41:29.404Z',
    source: {
      kind: 'sqlite',
      file: 'C:/tmp/topic-recommender.sqlite3',
      catalogSource: options.catalogSource ?? 'feishu',
      catalogUpdatedAt: '2026-09-04T01:44:08+00:00',
      note: 'synthetic test snapshot',
    },
    counts: {
      catalog_routes: options.routes.length,
      department_diseases: options.departments?.length ?? 0,
      disease_evidence: options.evidence?.length ?? 0,
    },
    excludedTables: {},
    routes: options.routes,
    diseaseEvidence: options.evidence ?? [],
    departmentDiseases: options.departments ?? [],
  }
}

/** Wrap a raw snapshot in the catalog and engine, the way callers must. */
function makeEngine(snapshot: CatalogSnapshotData): RecommendationEngine {
  return new RecommendationEngine(new SnapshotCatalogDatabase(snapshot))
}

/** Standard single-disease fixture: 肺癌 in 肿瘤科 with geo_bulk approved. */
function singleDiseaseEngine(route: CatalogRoute, evidenceLevel = 'approved'): RecommendationEngine {
  return makeEngine(makeSnapshot({
    routes: [route],
    evidence: [evidence('肺癌', 'geo_bulk', evidenceLevel)],
    departments: [departmentRow('肿瘤科', '肺癌', 5)],
  }))
}

/** Run a recommend call with mostly-default input. */
function recommend(engine: RecommendationEngine, overrides: Partial<RecommendInput> = {}) {
  return engine.recommend({
    department: '肿瘤科',
    disease: '肺癌',
    intent: 'unspecified',
    target_if: null,
    data_quality_flags: [],
    customer_message: '',
    ...overrides,
  })
}

describe('mode guards', () => {
  test('formal output without a budget asks for the budget first', () => {
    const engine = singleDiseaseEngine(makeRoute())
    const result = recommend(engine, { formal_only: true })
    expect(result.mode).toBe('needs_budget_confirmation')
    expect(result.guidance).toBe('请补充客户预算（万元），才能按预算档位输出 Top3 推荐。')
    expect(result.cards).toEqual([])
    expect(result.notice).toBe('结果基于当前已同步的在售目录；不构成发文、录用或数据一定适配的承诺。')
  })

  test('structured output with a budget of 10 or more routes to a human consultant', () => {
    const engine = singleDiseaseEngine(makeRoute())
    for (const budget_w of [10, 25.5]) {
      const result = recommend(engine, { formal_only: true, budget_w })
      expect(result.mode).toBe('needs_manual_consultation')
      expect(result.guidance).toBe('预算达到 10 万元及以上，当前规则应转人工专家定制，不输出标准化套餐。')
    }
  })

  test('blank department and disease ask WorkBuddy to split the field first', () => {
    const engine = singleDiseaseEngine(makeRoute())
    const result = recommend(engine, { department: '', disease: '' })
    expect(result.mode).toBe('needs_disease_confirmation')
    expect(result.guidance).toBe('尚未识别具体疾病或有效的科室候选。请先在 WorkBuddy 中将宽泛研究领域拆解为具体疾病后再查询。')
  })

  test('an unknown department asks for a standard disease or a candidate pool', () => {
    const engine = singleDiseaseEngine(makeRoute())
    const result = recommend(engine, { department: '不存在科', disease: '' })
    expect(result.mode).toBe('needs_disease_confirmation')
    expect(result.guidance).toBe('尚未找到该科室的疾病候选映射。请补充标准疾病名称，或先在后台建立该科室的疾病候选池。')
  })

  test('candidates without approved evidence are never promoted to recommendations', () => {
    const engine = singleDiseaseEngine(makeRoute(), 'candidate')
    const result = recommend(engine)
    expect(result.mode).toBe('needs_disease_library')
    expect(result.guidance).toBe('当前疾病候选尚无“可入库”的套路证据，系统不会把候选或暂挂证据当作可推荐依据。')
  })

  test('approved evidence without a same-family active route reports a catalog gap', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [makeRoute({ route_family: 'geo_bulk' })],
      evidence: [evidence('肺癌', 'mimic')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine)
    expect(result.mode).toBe('needs_disease_library')
    expect(result.guidance).toBe('已有已验证疾病证据，但当前在售目录没有同类型套路；请同步飞书目录或补充套路分类。')
  })
})

describe('route admission', () => {
  test('routes pending literature are excluded from the pool', () => {
    const engine = singleDiseaseEngine(makeRoute({ benchmark_status: '待补文献' }))
    expect(recommend(engine).mode).toBe('needs_disease_library')
  })

  test('routes without a score, price, or delivery cycle are not recommendable', () => {
    for (const overrides of [{ solution_score: null }, { price: '  ' }, { delivery_cycle: '' }]) {
      const engine = singleDiseaseEngine(makeRoute(overrides))
      expect(recommend(engine).mode).toBe('needs_disease_library')
    }
  })

  test('formal output additionally requires the seven formal card fields', () => {
    const engine = singleDiseaseEngine(makeRoute({ upsell_guidance: '' }))
    const result = recommend(engine, { formal_only: true, budget_w: 5 })
    expect(result.mode).toBe('needs_catalog_completion')
    expect(result.guidance).toBe('已识别到可行疾病方向，但同类型在售服务尚未完成正式知识卡；请补齐对标文献、技术路线和话术后再推荐。')
  })
})

describe('data-quality flags (unstructured)', () => {
  test('unconfirmed requirements block output and are labeled in sorted order', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [
        makeRoute({ source_record_id: 'recA', catalog_order: 1, data_quality_requirements: ['human_data', 'prognosis_data'] }),
        makeRoute({ source_record_id: 'recB', catalog_order: 2, data_quality_requirements: ['manual:靶点清单'] }),
      ],
      evidence: [evidence('肺癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine)
    expect(result.mode).toBe('needs_data_confirmation')
    expect(result.guidance).toBe('当前匹配的在售套路还需要确认：人源数据、需人工确认：靶点清单、预后数据。补充后可重新推荐。')
  })

  test('confirmed requirements let cards through with labeled conditions', () => {
    const engine = singleDiseaseEngine(makeRoute({ data_quality_requirements: ['drug_study'] }))
    const result = recommend(engine, { data_quality_flags: ['drug_study'] })
    expect(result.mode).toBe('routine_recommendation')
    const card = result.cards[0]
    expect(card?.data_quality_requirements).toEqual(['药物研究'])
    expect(card?.recommendation_reason).toContain('数据条件：需满足：药物研究。')
    expect(card?.customer_talking_point).toContain('\n\n数据条件：需满足：药物研究。')
    expect(result.guidance).toBe('已按客户需求和飞书方案评分返回 Top3 套路。')
  })
})

describe('budget tiers and ranking', () => {
  test('the highest tier within budget is selected and rendered', () => {
    const engine = singleDiseaseEngine(makeRoute({ price: '2.8，3.8，4.8，5.8W' }))
    const result = recommend(engine, { formal_only: true, budget_w: 4.5, has_own_data: false })
    expect(result.mode).toBe('routine_recommendation')
    const card = result.cards[0]
    expect(card?.price).toBe('3.8万')
    expect(card?.recommendation_reason).toContain('在当前预算下可匹配档位为3.8万。')
  })

  test('a budget below every tier asks for budget confirmation with :g formatting', () => {
    const engine = singleDiseaseEngine(makeRoute({ price: '2.8，3.8，4.8，5.8W' }))
    const result = recommend(engine, { formal_only: true, budget_w: 0.5 })
    expect(result.mode).toBe('needs_budget_confirmation')
    expect(result.guidance).toBe('当前已审核套餐没有可覆盖 0.5 万元预算的档位，请调整预算或转人工确认。')
  })

  test('the smallest budget gap ranks first even against a higher score', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [
        makeRoute({ source_record_id: 'recFar', catalog_order: 1, price: '3.8W', solution_score: 8 }),
        makeRoute({ source_record_id: 'recNear', catalog_order: 2, price: '2.8W', solution_score: 9 }),
      ],
      evidence: [evidence('肺癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine, { formal_only: true, budget_w: 5 })
    expect(result.cards.map(card => card.price)).toEqual(['3.8万', '2.8万'])
  })

  test('without a budget the solution score sorts descending', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [
        makeRoute({ source_record_id: 'recLow', catalog_order: 1, solution_score: 6, price: '2.8W' }),
        makeRoute({ source_record_id: 'recHigh', catalog_order: 2, solution_score: 9.5, price: '4.8W' }),
      ],
      evidence: [evidence('肺癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine)
    expect(result.cards.map(card => card.price)).toEqual(['4.8W', '2.8W'])
  })

  test('score ties use 优先推荐 → 转录组 → 普通 → 极速/会员日, and only Top3 survive', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [
        makeRoute({
          source_record_id: 'recExpress',
          catalog_order: 1,
          route_family: 'mimic',
          category1: 'MIMIC',
          method_highlight: 'MIMIC+共病分析',
          activity: '极速交付-10DAY',
        }),
        makeRoute({
          source_record_id: 'recPlain',
          catalog_order: 2,
          route_family: 'mimic',
          category1: 'MIMIC',
          method_highlight: 'MIMIC+共病分析',
        }),
        makeRoute({
          source_record_id: 'recFamily',
          catalog_order: 3,
          route_family: 'single_cell',
          category1: '单细胞',
          method_highlight: '单细胞+细胞通讯',
        }),
        makeRoute({
          source_record_id: 'recRecommended',
          catalog_order: 4,
          route_family: 'mimic',
          category1: 'MIMIC',
          method_highlight: 'MIMIC+共病分析',
          priority_recommend: '推荐',
        }),
      ],
      evidence: [evidence('肺癌', 'mimic'), evidence('肺癌', 'single_cell')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine)
    expect(result.cards).length(3)
    expect(result.cards.map(card => card.route_family)).toEqual(['mimic', 'single_cell', 'mimic'])
    expect(result.cards.map(card => card.activity)).toEqual(['', '', ''])
    expect(result.cards.map(card => card.rank)).toEqual([1, 2, 3])
  })

  test('full ties fall back to catalog order', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [
        makeRoute({ source_record_id: 'recB', catalog_order: 2, method_highlight: '方法B' }),
        makeRoute({ source_record_id: 'recA', catalog_order: 1, method_highlight: '方法A' }),
      ],
      evidence: [evidence('肺癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine)
    expect(result.cards.map(card => card.method_highlight)).toEqual(['方法A', '方法B'])
  })

  test('disease priority breaks ties between diseases (upstream sorts it ascending)', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [makeRoute({})],
      evidence: [evidence('肺癌', 'geo_bulk'), evidence('乳腺癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5), departmentRow('肿瘤科', '乳腺癌', 9)],
    }))
    const result = recommend(engine, { disease: '' })
    expect(result.cards.map(card => card.disease)).toEqual(['肺癌', '乳腺癌'])
  })
})

describe('direction and target-score filters (formal)', () => {
  /** One route per direction keyword family, with self-identifying catalog text. */
  const familyRoutes: Record<string, CatalogRoute> = {
    spatial: makeRoute({ route_family: 'spatial', category1: '空间转录组', method_highlight: '空间转录组分析' }),
    mendelian_randomization: makeRoute({ route_family: 'mendelian_randomization', category1: '孟德尔随机化', method_highlight: '孟德尔随机化分析' }),
    gbd: makeRoute({ route_family: 'gbd', category1: 'GBD', method_highlight: 'GBD数据分析' }),
    charls: makeRoute({ route_family: 'charls', category1: 'CHARLS', method_highlight: 'CHARLS队列分析' }),
    seer: makeRoute({ route_family: 'seer', category1: 'SEER', method_highlight: 'SEER数据库分析' }),
    nhanes: makeRoute({ route_family: 'nhanes', category1: 'NHANES', method_highlight: 'NHANES调查分析' }),
    network_pharmacology: makeRoute({ route_family: 'network_pharmacology', category1: '网络药理学', method_highlight: '网络药理学对接' }),
    network_toxicology: makeRoute({ route_family: 'network_toxicology', category1: '网络毒理学', method_highlight: '网络毒理学分析' }),
    mimic: makeRoute({ route_family: 'mimic', category1: 'MIMIC', method_highlight: 'MIMIC重症分析' }),
    geo_bulk: makeRoute({ route_family: 'geo_bulk', category1: '转录组', method_highlight: '转录组分析' }),
    single_cell: makeRoute({ route_family: 'single_cell', category1: '单细胞', method_highlight: '单细胞分析' }),
  }

  test.each([
    ['空间转录', 'spatial'],
    ['空转', 'spatial'],
    ['孟德尔', 'mendelian_randomization'],
    ['mr', 'mendelian_randomization'],
    ['gbd', 'gbd'],
    ['全球疾病负担', 'gbd'],
    ['charls', 'charls'],
    ['中国健康与养老', 'charls'],
    ['seer', 'seer'],
    ['nhanes', 'nhanes'],
    ['网络药理', 'network_pharmacology'],
    ['网络毒理', 'network_toxicology'],
    ['mimic', 'mimic'],
    ['转录组', 'geo_bulk'],
    ['bulk', 'geo_bulk'],
    ['geo', 'geo_bulk'],
  ])('direction hint %s keeps only the %s family', (hint, family) => {
    const decoyFamily = family === 'geo_bulk' ? 'single_cell' : 'geo_bulk'
    const engine = makeEngine(makeSnapshot({
      routes: [familyRoutes[family] as CatalogRoute, familyRoutes[decoyFamily] as CatalogRoute],
      evidence: [evidence('肺癌', family), evidence('肺癌', decoyFamily)],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine, { formal_only: true, budget_w: 8, direction_hint: hint })
    expect(result.mode).toBe('routine_recommendation')
    expect(result.cards.map(card => card.route_family)).toEqual([family])
  })

  test('an explicit direction with no matching family completes the formal request honestly', () => {
    const engine = singleDiseaseEngine(makeRoute())
    const formal = recommend(engine, { formal_only: true, budget_w: 5, direction_hint: '孟德尔' })
    expect(formal.mode).toBe('needs_catalog_completion')
    const unstructured = recommend(engine, { direction_hint: '孟德尔' })
    expect(unstructured.mode).toBe('routine_recommendation')
  })

  test('an explicit single-cell direction keeps only single-cell routes', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [
        makeRoute({ source_record_id: 'recBulk', catalog_order: 1 }),
        makeRoute({
          source_record_id: 'recSc',
          catalog_order: 2,
          route_family: 'single_cell',
          category1: '单细胞',
          method_highlight: '单细胞+细胞通讯',
        }),
      ],
      evidence: [evidence('肺癌', 'geo_bulk'), evidence('肺癌', 'single_cell')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine, { formal_only: true, budget_w: 8, direction_hint: '单细胞' })
    expect(result.mode).toBe('routine_recommendation')
    expect(result.cards.map(card => card.route_family)).toEqual(['single_cell'])
  })

  test('a pharmacovigilance phrasing requests the FAERS adverse-event family', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [
        makeRoute({ source_record_id: 'recBulk', catalog_order: 1 }),
        makeRoute({
          source_record_id: 'recFaers',
          catalog_order: 2,
          route_family: 'faers_adverse_event',
          category1: 'FAERS',
          method_highlight: '不良事件信号挖掘',
        }),
      ],
      evidence: [evidence('肺癌', 'geo_bulk'), evidence('肺癌', 'faers_adverse_event')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine, {
      formal_only: true,
      budget_w: 8,
      customer_message: '想做药物警戒方向',
    })
    expect(result.cards.map(card => card.route_family)).toEqual(['faers_adverse_event'])
  })

  test('target score bands must overlap the requested range', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [
        makeRoute({ source_record_id: 'rec36', catalog_order: 1, score_band: '3-6分' }),
        makeRoute({ source_record_id: 'rec23', catalog_order: 2, score_band: '2-3分' }),
        makeRoute({ source_record_id: 'recPending', catalog_order: 3, basic_tier_info: '分值待确认' }),
        makeRoute({ source_record_id: 'recHigh', catalog_order: 4, score_band: '5分起' }),
      ],
      evidence: [evidence('肺癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine, { formal_only: true, budget_w: 8, target_if: 3, customer_message: '目标3分左右' })
    expect(result.cards).length(2)
    expect(result.cards.map(card => card.price)).toEqual(['3.8万', '3.8万'])
  })
})

describe('multi-disease requests', () => {
  test('names split on separators; the upstream sorts disease priority ascending, so an off-list disease ranks first', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [makeRoute({})],
      evidence: [evidence('肺癌', 'geo_bulk'), evidence('结直肠癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine, { disease: '肺癌 和 结直肠癌' })
    expect(result.mode).toBe('routine_recommendation')
    expect(result.cards).length(2)
    expect(result.cards[0]?.disease).toBe('结直肠癌')
    expect(result.cards[1]?.disease).toBe('肺癌')
  })
})

describe('unstructured card rendering', () => {
  test('the plain talking point opens with the rank phrase and carries PMID and conditions', () => {
    const engine = singleDiseaseEngine(makeRoute({
      reference_pmid: '36930728',
      data_quality_requirements: ['prognosis_data'],
    }))
    const result = recommend(engine, { target_if: 5, data_quality_flags: ['prognosis_data'] })
    const card = result.cards[0]
    expect(card?.rank).toBe(1)
    expect(card?.route_name).toBe('转录组')
    expect(card?.customer_talking_point).toBe(
      '最适合的是“肺癌 + 转录组+通路分析”（3.8W / 2个月）'
      + '\n\n可核验参考文献（PMID）：36930728'
      + '\n\n数据条件：需满足：预后数据。'
      + '\n目标分值：5 分（仅作沟通目标，不构成发表或录用承诺）。',
    )
    expect(card?.recommendation_reason).toContain('当前知识库已确认“肺癌”可匹配“GEO-bulk 转录组”研究路径；“转录组+通路分析”当前在售。')
    expect(card?.recommendation_reason).toContain(' 客户目标为 5 分，作为沟通目标记录，不构成发文或录用承诺。')
  })

  test('promoted routes carry the refresh note, and category2 未分类 falls back to category1', () => {
    const engine = singleDiseaseEngine(makeRoute({ is_promoted: true, category2: '未分类' }))
    const result = recommend(engine)
    const card = result.cards[0]
    expect(card?.recommendation_reason).toContain(' 该套路在目录中被标记为更新套路。')
    expect(card?.route_name).toBe('转录组')
  })
})

describe('formal rendering', () => {
  test('the operator solution renders all sections and the customer solution omits internal risk', () => {
    const engine = singleDiseaseEngine(makeRoute({
      benchmark_title: 'Some Benchmark Paper',
      benchmark_storyline: '研究脉络内容',
      replaceable_elements: '可替换要素内容',
      innovation_notes: '创新点说明',
      journal: 'Frontiers in Immunology',
      impact_factor: '4.1',
      service_assurance: '是',
      score_band: '3-6分',
      positioning_label: '升级款',
    }))
    const result = recommend(engine, {
      formal_only: true,
      budget_w: 4.5,
      has_own_data: false,
      direction_hint: '免疫治疗',
      customer_message: '目标3分左右',
    })
    const card = result.cards[0]
    expect(card?.rank).toBe(1)
    expect(card?.operator_solution).toContain('### 方案一（首推款）：面向客户的转录组方案｜升级款')
    expect(card?.operator_solution).toContain('本次按预算可匹配档位：3.8万。')
    expect(card?.operator_solution).toContain('分数档：3-6分｜交付：2个月｜技术类型：生信｜对标期刊：Frontiers in Immunology（IF 4.1）｜陪跑带教：是')
    expect(card?.operator_solution).toContain('客户来自肿瘤科方向，明确希望从“免疫治疗”切入，目标为3分左右，预算为4.5万。')
    expect(card?.operator_solution).toContain('您暂时没有自有数据，因此可以先从公开数据库开展。')
    expect(card?.operator_solution).toContain('**对标文献**：Some Benchmark Paper')
    expect(card?.operator_solution).toContain('**对标研究脉络**：研究脉络内容')
    expect(card?.operator_solution).toContain('**核心要素可替换**：可替换要素内容')
    expect(card?.operator_solution).toContain('**技术亮点/创新点**：创新点说明')
    expect(card?.operator_solution).toContain('**客户沟通话术**\n“第一句话。第二句话。”')
    expect(card?.operator_solution).toContain('**内部风险提示**\n**承诺边界**')
    expect(card?.customer_solution).not.toContain('**内部风险提示**')
    expect(card?.recommendation_reason).toBe(
      '“肺癌”适合从GEO-bulk 转录组方向切入，当前方案可围绕该疾病的研究问题展开。'
      + ' 本次需求来自肿瘤科方向。'
      + ' 客户明确关注“免疫治疗”。'
      + ' 客户暂无自有数据，可先使用公开数据库完成基础分析。'
      + ' 在当前预算下可匹配档位为3.8万。',
    )
  })

  test('rank 2 and 3 render as 备选款 with 方案二/方案三', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [
        makeRoute({ source_record_id: 'rec1', catalog_order: 1, solution_score: 9 }),
        makeRoute({ source_record_id: 'rec2', catalog_order: 2, solution_score: 8 }),
        makeRoute({ source_record_id: 'rec3', catalog_order: 3, solution_score: 7 }),
      ],
      evidence: [evidence('肺癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine, { formal_only: true, budget_w: 5 })
    expect(result.cards[0]?.operator_solution).toContain('### 方案一（首推款）：')
    expect(result.cards[1]?.operator_solution).toContain('### 方案二（备选款）：')
    expect(result.cards[2]?.operator_solution).toContain('### 方案三（备选款）：')
  })

  test('template variables resolve from the request context', () => {
    const engine = singleDiseaseEngine(makeRoute({
      proposal_header: '为{{疾病}}（对象{{研究对象}}）定制：科室{{科室}}、方向{{研究方向}}、目标{{目标分值}}、预算{{预算}}、数据{{有无自有数据}}、报价{{当前报价}}、价格{{价格}}',
    }))
    const result = recommend(engine, {
      formal_only: true,
      budget_w: 4.5,
      has_own_data: false,
      direction_hint: '免疫治疗',
      customer_message: '目标3分左右',
    })
    expect(result.cards[0]?.operator_solution).toContain(
      '为肺癌（对象肺癌）定制：科室肿瘤科、方向免疫治疗、目标3分左右、预算4.5万、数据无自有数据、报价3.8万、价格3.8万',
    )
  })

  test('an undefined template variable throws with the placeholder', () => {
    const engine = singleDiseaseEngine(makeRoute({ proposal_header: '存在{{未知变量}}占位' }))
    expect(() => recommend(engine, { formal_only: true, budget_w: 5 })).toThrowError(
      '正式知识卡存在未定义变量：{{未知变量}}',
    )
  })

  test('internal-risk checks translate requirements into pre-sales actions', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [makeRoute({
        route_family: 'ai',
        category1: '网络药理学',
        category2: '网络药理学',
        method_highlight: '分子对接模拟',
        data_quality_requirements: ['human_data', 'manual:靶点清单'],
      })],
      evidence: [evidence('肺癌', 'network_pharmacology')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine, { formal_only: true, budget_w: 5 })
    expect(result.cards[0]?.operator_solution).toContain(
      '**数据核对**\n需联系售前确认：是否有人源数据；靶点清单；客户是否有指定药物、方剂或干预对象，以及相关成分和靶点资料是否足够。',
    )
  })

  test('every structured requirement maps to its pre-sales check, unknown ones fall through', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [makeRoute({
        data_quality_requirements: [
          'human_data',
          'high_throughput',
          'large_geo_cohort',
          'prognosis_data',
          'multiple_diseases',
          'pan_cancer',
          'drug_study',
          'manual:靶点清单',
          'manual:',
          'unknown_requirement',
        ],
      })],
      evidence: [evidence('肺癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine, { formal_only: true, budget_w: 5 })
    expect(result.cards[0]?.operator_solution).toContain(
      '**数据核对**\n需联系售前确认：'
      + '是否有人源数据；'
      + '是否有高通量数据；'
      + '是否有满足样本量要求的大样本 GEO 数据；'
      + '公开数据是否包含生存、随访或预后信息；'
      + '是否同时具备两个疾病或表型的数据；'
      + '是否有符合泛癌范围的数据；'
      + '客户是否有想研究的药物；如未确定，由售前推荐候选药物；'
      + '靶点清单。',
    )
    expect(result.cards[0]?.operator_solution).not.toContain('unknown_requirement')
  })

  test('a budget-failing route still ranks last via the infinite gap in unstructured mode', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [
        makeRoute({ source_record_id: 'recCheap', catalog_order: 1, price: '0.5W' }),
        makeRoute({ source_record_id: 'recPricy', catalog_order: 2, price: '3.8W' }),
      ],
      evidence: [evidence('肺癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine, { budget_w: 1 })
    expect(result.mode).toBe('routine_recommendation')
    // The pricy route keeps its catalog price text: unstructured mode has no
    // budget filter, only the infinite ranking gap demotes it to last place.
    expect(result.cards.map(card => card.price)).toEqual(['0.5万', ''])
  })

  test('basic info already naming its facts suppresses the derived duplicates', () => {
    const engine = singleDiseaseEngine(makeRoute({
      basic_tier_info: '档位：3-6分；交付2个月；技术类型生信；期刊Frontiers；陪跑是',
      score_band: '3-6分',
      journal: 'Frontiers in Immunology',
      service_assurance: '是',
    }))
    const result = recommend(engine, { formal_only: true, budget_w: 5 })
    const basicSection = (result.cards[0]?.operator_solution ?? '').split('**基础档位信息**')[1]?.split('\n\n')[0] ?? ''
    expect(basicSection).toContain('档位：3-6分；交付2个月；技术类型生信；期刊Frontiers；陪跑是')
    expect(basicSection).not.toContain('分数档：')
    expect(basicSection).not.toContain('交付：')
    expect(basicSection).not.toContain('技术类型：')
    expect(basicSection).not.toContain('对标期刊：')
    expect(basicSection).not.toContain('陪跑带教：')
  })

  test('a benchmark title with a PMID renders the parenthetical', () => {
    const engine = singleDiseaseEngine(makeRoute({ benchmark_title: 'Titled Paper', reference_pmid: '36930728' }))
    const result = recommend(engine, { formal_only: true, budget_w: 5 })
    expect(result.cards[0]?.operator_solution).toContain('**对标文献**：Titled Paper（PMID：36930728）')
  })

  test('a customer target appends the promise-boundary reminder', () => {
    const engine = singleDiseaseEngine(makeRoute())
    const result = recommend(engine, { formal_only: true, budget_w: 5, target_if: 3 })
    expect(result.cards[0]?.operator_solution).toContain(' 目标分数仅作为沟通目标，不构成发表或录用承诺。')
  })

  test('department-only requests introduce the disease as a research object', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [makeRoute({})],
      evidence: [evidence('肺癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine, { formal_only: true, budget_w: 5, disease: '' })
    expect(result.cards[0]?.operator_solution).toContain(
      '如果您尚未限定具体疾病，结合肿瘤科方向，建议先从“肺癌”切入；该疾病与GEO-bulk 转录组方向的公开数据和研究基础较匹配。',
    )
  })

  test('internal-library wording is sanitized in customer-facing renders', () => {
    const engine = singleDiseaseEngine(makeRoute({
      lay_talking_point: '本知识卡与飞书疾病库保持一致，卡片内容即本卡的核心卖点',
    }))
    const result = recommend(engine, { formal_only: true, budget_w: 5 })
    const customer = result.cards[0]?.customer_solution ?? ''
    expect(customer).toContain('本方案资料与官方目录疾病资料保持一致，方案内容即本方案的核心卖点')
    expect(customer).not.toContain('知识卡')
    expect(customer).not.toContain('飞书')
  })
})

/** All five legacy-complete MVP method routes, so every requested-method filter has candidates. */
function mvpRoute(
  source_record_id: string,
  catalog_order: number,
  method_highlight: string,
  overrides: Partial<CatalogRoute> = {},
): CatalogRoute {
  return makeRoute({
    source_record_id,
    catalog_order,
    method_highlight,
    benchmark_status: 'MVP测试',
    route_family: 'faers_adverse_event',
    category1: 'FAERS',
    reference_pmid: '36930728',
    benchmark_title: 'MVP 对标文献',
    benchmark_storyline: 'MVP 研究脉络',
    replaceable_elements: 'MVP 可替换要素',
    input_fit_conditions: 'MVP 输入条件',
    innovation_notes: 'MVP 创新点',
    feasibility_boundary: 'MVP 边界',
    positioning_label: 'MVP 款',
    journal: 'Journal X',
    impact_factor: '3.2',
    score_band: '3-6分',
    data_type: '生信',
    professional_talking_point: '技术路线含{{目标SOC}}与{{研究药物}}',
    topic_value: '围绕{{研究药物}}的{{疾病}}价值',
    lay_talking_point: '通俗卖点提及知识卡',
    upsell_guidance: '升单引导{{价格}}',
    customer_communication: '沟通话术',
    proposal_header: '方案头',
    basic_tier_info: '基础信息',
    service_assurance: '是',
    ...overrides,
  })
}

/** An MVP snapshot carrying both single-drug and both multi-drug methods. */
function mvpEngine(): RecommendationEngine {
  return makeEngine(makeSnapshot({
    routes: [
      mvpRoute('recMvp1', 1, '单药物的不成比例多种模型评估'),
      mvpRoute('recMvp2', 2, '单药物的全面SOC分类'),
      mvpRoute('recMvp3', 3, '多药物的单SOC分类'),
      mvpRoute('recMvp4', 4, '多药物的安全性和时间序列比较'),
      mvpRoute('recMvp5', 5, '多药物的安全性和时间序列比较'),
    ],
    evidence: [evidence('肺癌', 'faers_adverse_event')],
    departments: [departmentRow('肿瘤科', '肺癌', 5)],
  }))
}

/** A two-route MVP snapshot with per-route overrides. */
function mvpPairEngine(first: Partial<CatalogRoute>, second: Partial<CatalogRoute> = {}): RecommendationEngine {
  return makeEngine(makeSnapshot({
    routes: [
      mvpRoute('recMvp1', 1, '单药物的不成比例多种模型评估', first),
      mvpRoute('recMvp2', 2, '单药物的全面SOC分类', second),
    ],
    evidence: [evidence('肺癌', 'faers_adverse_event')],
    departments: [departmentRow('肿瘤科', '肺癌', 5)],
  }))
}

describe('MVP rendering', () => {
  test('MVP-only output renders operator and customer solutions from the whitelist', () => {
    const result = recommend(mvpEngine(), {
      mvp_only: true,
      budget_w: 5,
      study_drugs: ['阿霉素'],
      target_soc: '血液毒性',
    })
    expect(result.mode).toBe('routine_recommendation')
    expect(result.cards).length(2)
    const operator = result.cards[0]?.operator_solution ?? ''
    expect(operator).toContain('### 套路一：单药物的不成比例多种模型评估（MVP 款｜所属方向：FAERS）')
    expect(operator).toContain('**档位信息**：3-6分 | 售价3.8万 | 2个月交付 | 数据类型：生信 | 含陪跑带教 | 对标期刊：*Journal X*（IF 3.2）')
    expect(operator).toContain('技术路线含血液毒性与阿霉素')
    expect(operator).toContain('**对标文献依据**：MVP 对标文献（PMID：36930728）')
    expect(operator).toContain('**内部风险提示**')
    expect(operator).toContain('通俗卖点提及知识卡')
    const customer = result.cards[0]?.customer_solution ?? ''
    expect(customer).toContain('### 方案一：单药物的不成比例多种模型评估')
    expect(customer).toContain('可以先围绕“阿霉素相关肺癌”推进。')
    expect(customer).toContain('**可做边界**\nMVP 边界')
    expect(customer).toContain('通俗卖点提及方案资料')
    expect(customer).not.toContain('内部风险提示')
  })

  test('an MVP whitelist with fewer than two candidates reports completion', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [mvpRoute('recMvpOnly', 1, '单药物的不成比例多种模型评估')],
      evidence: [evidence('肺癌', 'faers_adverse_event')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine, { mvp_only: true, budget_w: 5 })
    expect(result.mode).toBe('needs_catalog_completion')
    expect(result.guidance).toBe('当前 MVP 白名单不足两套已审核方案，请补齐知识卡或转人工确认。')
  })

  test('complete multi-drug conditions select the timeline method; incomplete ones fall back', () => {
    const complete = recommend(mvpEngine(), {
      mvp_only: true,
      budget_w: 5,
      mvp_route_type: 'multi_drug_timeline',
      study_drugs: ['A药', 'B药'],
      comparison_drugs: ['C药'],
      target_event: '肝毒性',
    })
    expect(complete.mode).toBe('routine_recommendation')
    expect(complete.cards.map(card => card.method_highlight))
      .toEqual(['多药物的安全性和时间序列比较', '多药物的安全性和时间序列比较'])

    const fallback = recommend(mvpEngine(), {
      mvp_only: true,
      budget_w: 5,
      mvp_route_type: 'multi_drug_timeline',
      study_drugs: ['A药'],
      comparison_drugs: [],
    })
    expect(fallback.cards.map(card => card.method_highlight).sort())
      .toEqual(['单药物的不成比例多种模型评估', '单药物的全面SOC分类'])
  })

  test('an unfilled MVP template variable blocks customer output', () => {
    const engine = mvpPairEngine({ professional_talking_point: '仍含{{未定义变量}}' })
    expect(() => recommend(engine, { mvp_only: true, budget_w: 5, study_drugs: ['阿霉素'] })).toThrowError(
      'MVP 对标话术仍含未填变量，不能对客输出。',
    )
  })

  test('MVP target score renders the band text and the promise reminder', () => {
    // The MVP admission gate requires a non-empty score_band upstream, so the
    // render always uses it; the target only appends the promise reminder.
    const engine = mvpPairEngine({})
    const result = recommend(engine, { mvp_only: true, budget_w: 5, target_if: 5 })
    expect(result.cards[0]?.operator_solution).toContain('**档位信息**：3-6分')
    expect(result.cards[0]?.operator_solution).toContain(' 目标分数仅作为沟通目标，不构成发表或录用承诺。')
  })
})

describe('sources and live routes', () => {
  test('catalog_source falls back to the snapshot provenance and shapes the notice', () => {
    const engine = singleDiseaseEngine(makeRoute())
    expect(recommend(engine).catalog_source).toBe('feishu')
    const live = recommend(engine, { catalog_source: 'feishu_live' })
    expect(live.notice).toBe('结果基于本次在线读取的在售目录；不构成发文、录用或数据一定适配的承诺。')
    const empty = makeEngine(makeSnapshot({
      routes: [makeRoute()],
      evidence: [evidence('肺癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
      catalogSource: 'empty',
    }))
    expect(recommend(empty).notice).toBe('当前目录尚未建立，不能输出正式推荐。')
  })

  test('live_routes replace the catalog list as-is, including non-active entries', () => {
    const routes = [
      makeRoute({ source_record_id: 'recActive', catalog_order: 1 }),
      makeRoute({ source_record_id: 'recInactive', catalog_order: 2, sale_status: 'inactive', solution_score: 9.9 }),
    ]
    const engine = makeEngine(makeSnapshot({
      routes,
      evidence: [evidence('肺癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const database = new SnapshotCatalogDatabase(makeSnapshot({ routes }))
    const result = recommend(engine, { live_routes: database.listRoutes() })
    expect(result.mode).toBe('routine_recommendation')
    expect(result.cards).length(2)
  })
})

describe('ranking tie chains and catalog-order fallback', () => {
  test('a zero catalog_order ranks before a positive one', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [
        makeRoute({ source_record_id: 'recHigh', catalog_order: 5, price: '4.8W' }),
        makeRoute({ source_record_id: 'recZero', catalog_order: 0, price: '2.8W' }),
      ],
      evidence: [evidence('肺癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine)
    expect(result.cards.map(card => card.price)).toEqual(['2.8W', '4.8W'])
  })

  test('with every numeric key tied, method text breaks the tie in both directions', () => {
    const build = (first: string, second: string) => makeEngine(makeSnapshot({
      routes: [
        makeRoute({ source_record_id: 'recX', catalog_order: 1, method_highlight: first }),
        makeRoute({ source_record_id: 'recY', catalog_order: 1, method_highlight: second }),
      ],
      evidence: [evidence('肺癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    expect(recommend(build('方法A', '方法B')).cards.map(card => card.method_highlight))
      .toEqual(['方法A', '方法B'])
    expect(recommend(build('方法B', '方法A')).cards.map(card => card.method_highlight))
      .toEqual(['方法A', '方法B'])
  })

  test('fully identical ranking keys compare equal and keep both cards', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [
        makeRoute({ source_record_id: 'recTwin1', catalog_order: 2, method_highlight: '相同方法' }),
        makeRoute({ source_record_id: 'recTwin2', catalog_order: 2, method_highlight: '相同方法' }),
      ],
      evidence: [evidence('肺癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine)
    expect(result.mode).toBe('routine_recommendation')
    expect(result.cards).length(2)
  })
})

describe('unknown route family labels', () => {
  test('an unlisted family falls back to the raw id in every label site', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [makeRoute({ route_family: 'mystery_family', category1: '神秘路线', method_highlight: '神秘方法' })],
      evidence: [evidence('肺癌', 'mystery_family')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine, { formal_only: true, budget_w: 5 })
    expect(result.mode).toBe('routine_recommendation')
    expect(result.cards[0]?.recommendation_reason).toContain('适合从mystery_family方向切入')
    expect(result.cards[0]?.operator_solution).toContain('沿用mystery_family的成熟分析框架')
    expect(result.cards[0]?.operator_solution).toContain('围绕“肺癌”开展研究时，mystery_family方向有公开数据和成熟研究基础')
    const unstructured = recommend(engine)
    expect(unstructured.cards[0]?.recommendation_reason).toContain('可匹配“mystery_family”研究路径')
  })
})

describe('blank catalog text fallbacks (formal render)', () => {
  test('whitespace header, basic info, and communication render catalog-derived fallbacks', () => {
    const engine = singleDiseaseEngine(makeRoute({
      proposal_header: '  ',
      basic_tier_info: '  ',
      customer_communication: '  ',
      reference_pmid: '36930728',
      journal: 'Journal of Benchmarks',
      impact_factor: '',
      data_type: '',
    }))
    const result = recommend(engine, { formal_only: true, budget_w: 5 })
    const card = result.cards[0]
    expect(card?.operator_solution).toContain('### 方案一（首推款）：转录组+通路分析')
    expect(card?.operator_solution).toContain('交付：2个月｜对标期刊：Journal of Benchmarks')
    expect(card?.operator_solution).not.toContain('技术类型：')
    expect(card?.operator_solution).toContain(' 对标文献 PMID：36930728。')
    expect(card?.operator_solution).toContain('**对标文献 PMID**：36930728')
    expect(card?.operator_solution).toContain('**客户沟通话术**\n“”')
  })

  test('a benchmark title without a PMID omits the parenthetical', () => {
    const engine = singleDiseaseEngine(makeRoute({ benchmark_title: 'Only Title', reference_pmid: '' }))
    const result = recommend(engine, { formal_only: true, budget_w: 5 })
    const operator = result.cards[0]?.operator_solution ?? ''
    expect(operator).toContain('**对标文献**：Only Title')
    expect(operator).not.toContain('（PMID：')
  })
})

describe('formal requests with blank request-side fields', () => {
  test('a department-less formal request names 当前科室 throughout', () => {
    const engine = singleDiseaseEngine(makeRoute({
      proposal_header: '科室{{科室}}方向{{研究方向}}数据{{有无自有数据}}',
    }))
    const result = recommend(engine, {
      formal_only: true,
      budget_w: 5,
      has_own_data: false,
      department: '',
      customer_message: '目标3分左右',
    })
    const card = result.cards[0]
    expect(card?.recommendation_reason).toBe(
      '“肺癌”适合从GEO-bulk 转录组方向切入，当前方案可围绕该疾病的研究问题展开。'
      + ' 客户暂无自有数据，可先使用公开数据库完成基础分析。'
      + ' 在当前预算下可匹配档位为3.8万。',
    )
    expect(card?.operator_solution).toContain('科室当前科室方向当前研究方向数据无自有数据')
    expect(card?.operator_solution).toContain('结合您提出的“肺癌”，本方案沿用GEO-bulk 转录组的成熟分析框架，具体步骤如下。')
    expect(card?.operator_solution).toContain('围绕“肺癌”开展研究时，GEO-bulk 转录组方向有公开数据和成熟研究基础')
    expect(card?.operator_solution).toContain('目标为3分左右，预算为5万。')
  })

  test('has_own_data true renders the owned-data lines', () => {
    const engine = singleDiseaseEngine(makeRoute())
    const result = recommend(engine, { formal_only: true, budget_w: 5, has_own_data: true })
    expect(result.cards[0]?.operator_solution).toContain(' 客户已有自有数据，是否纳入及如何整合需在立项时按实际资料确认。')
    expect(result.cards[0]?.operator_solution).toContain('有自有数据')
  })
})

describe(':g formatting for caller-supplied extremes', () => {
  function reasonFor(target_if: number): string {
    const engine = singleDiseaseEngine(makeRoute())
    return recommend(engine, { target_if })['cards'][0]?.recommendation_reason ?? ''
  }

  test('zero, non-finite, exponential, and negative values follow the Python :g spec', () => {
    expect(reasonFor(0)).toContain('客户目标为 0 分')
    expect(reasonFor(Number.NaN)).toContain('客户目标为 nan 分')
    expect(reasonFor(Number.POSITIVE_INFINITY)).toContain('客户目标为 inf 分')
    expect(reasonFor(Number.NEGATIVE_INFINITY)).toContain('客户目标为 -inf 分')
    expect(reasonFor(10_000_000)).toContain('客户目标为 1e+07 分')
    expect(reasonFor(0.00001)).toContain('客户目标为 1e-05 分')
    expect(reasonFor(-5)).toContain('客户目标为 -5 分')
    expect(reasonFor(123_456)).toContain('客户目标为 123456 分')
    expect(reasonFor(-1_234_567)).toContain('客户目标为 -1.23457e+06 分')
  })

  test('an unknown evidence level ranks as hold and never approves', () => {
    const engine = singleDiseaseEngine(makeRoute(), '复核中')
    expect(recommend(engine).mode).toBe('needs_disease_library')
  })
})

describe('unknown data-quality labels', () => {
  test('flags outside the vocabulary pass through unchanged', () => {
    const engine = singleDiseaseEngine(makeRoute({ data_quality_requirements: ['unknown_flag'] }))
    const result = recommend(engine, { data_quality_flags: ['unknown_flag'] })
    expect(result.cards[0]?.data_quality_requirements).toEqual(['unknown_flag'])
    expect(result.cards[0]?.recommendation_reason).toContain('数据条件：需满足：unknown_flag。')
  })
})

describe('AI-direction matching', () => {
  test('an AI phrasing keeps only AI-tagged routes', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [
        makeRoute({
          source_record_id: 'recPlainGeo',
          catalog_order: 1,
          route_family: 'geo_bulk',
          method_highlight: '转录组+通路分析',
        }),
        makeRoute({
          source_record_id: 'recAi',
          catalog_order: 2,
          route_family: 'ai',
          category1: '转录组',
          category2: 'ai',
          method_highlight: '虚拟筛选+分子对接',
        }),
      ],
      evidence: [evidence('肺癌', 'geo_bulk')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine, {
      formal_only: true,
      budget_w: 8,
      customer_message: '希望用人工智能方法分析',
    })
    expect(result.mode).toBe('routine_recommendation')
    expect(result.cards.map(card => card.method_highlight)).toEqual(['虚拟筛选+分子对接'])
  })
})

describe('MVP requested-method selection and blank-field fallbacks', () => {
  test('complete multi-drug SOC conditions select the SOC method', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [
        mvpRoute('recSoc1', 1, '多药物的单SOC分类'),
        mvpRoute('recSoc2', 2, '多药物的单SOC分类'),
      ],
      evidence: [evidence('肺癌', 'faers_adverse_event')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine, {
      mvp_only: true,
      budget_w: 5,
      mvp_route_type: 'multi_drug_soc',
      study_drugs: ['A药'],
      comparison_drugs: ['B药'],
      target_soc: '血液毒性',
    })
    expect(result.mode).toBe('routine_recommendation')
    expect(result.cards.map(card => card.method_highlight)).toEqual(['多药物的单SOC分类', '多药物的单SOC分类'])
  })

  test('each incomplete SOC guard operand falls back to the basic pair', () => {
    const build = () => makeEngine(makeSnapshot({
      routes: [
        mvpRoute('recSoc1', 1, '多药物的单SOC分类'),
        mvpRoute('recSoc2', 2, '多药物的单SOC分类'),
        mvpRoute('recMvp1', 3, '单药物的不成比例多种模型评估'),
        mvpRoute('recMvp2', 4, '单药物的全面SOC分类'),
      ],
      evidence: [evidence('肺癌', 'faers_adverse_event')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const withoutDrugs = recommend(build(), {
      mvp_only: true,
      budget_w: 5,
      mvp_route_type: 'multi_drug_soc',
      comparison_drugs: ['B药'],
      target_soc: '血液毒性',
    })
    expect(withoutDrugs.cards.map(card => card.method_highlight).sort())
      .toEqual(['单药物的不成比例多种模型评估', '单药物的全面SOC分类'])
    const withoutComparison = recommend(build(), {
      mvp_only: true,
      budget_w: 5,
      mvp_route_type: 'multi_drug_soc',
      study_drugs: ['A药'],
      target_soc: '血液毒性',
    })
    expect(withoutComparison.cards.map(card => card.method_highlight).sort())
      .toEqual(['单药物的不成比例多种模型评估', '单药物的全面SOC分类'])
    const withoutSoc = recommend(build(), {
      mvp_only: true,
      budget_w: 5,
      mvp_route_type: 'multi_drug_soc',
      study_drugs: ['A药'],
      comparison_drugs: ['B药'],
    })
    expect(withoutSoc.cards.map(card => card.method_highlight).sort())
      .toEqual(['单药物的不成比例多种模型评估', '单药物的全面SOC分类'])
  })

  test('blank MVP drug/event fields render the catalog fallback phrases', () => {
    const engine = makeEngine(makeSnapshot({
      routes: [
        mvpRoute('recMvp1', 1, '单药物的不成比例多种模型评估', {
          service_assurance: '',
          topic_value: '组{{研究药物组}}谱{{目标不良事件或安全性谱}}照{{主动对照药物组}}事件{{目标不良事件}}',
        }),
        mvpRoute('recMvp2', 2, '单药物的全面SOC分类'),
      ],
      evidence: [evidence('肺癌', 'faers_adverse_event')],
      departments: [departmentRow('肿瘤科', '肺癌', 5)],
    }))
    const result = recommend(engine, { mvp_only: true, budget_w: 5, disease: '' })
    expect(result.mode).toBe('routine_recommendation')
    const operator = result.cards[0]?.operator_solution ?? ''
    expect(operator).toContain('**档位信息**：3-6分 | 售价3.8万 | 2个月交付 | 数据类型：生信 | 对标期刊：*Journal X*（IF 3.2）')
    expect(operator).not.toContain('含陪跑带教')
    const customer = result.cards[0]?.customer_solution ?? ''
    expect(customer).toContain('可以先围绕“药物相关肺癌”推进，待具体药物明确后再细化研究对象。')
    expect(customer).toContain('组目标药物组谱完整安全性谱照可比对照药物组事件肺癌')
    expect(customer).not.toContain('含陪跑带教')
  })
})
