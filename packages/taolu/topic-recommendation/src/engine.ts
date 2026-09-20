/**
 * The Top3 topic recommendation engine, ported 1:1 from the upstream
 * `RecommendationEngine` in `topic_recommender/recommendation.py` (1295
 * lines): eligible disease-route pair construction, budget/score/campaign/
 * delisting filters, MVP-test and formal-card gates, guidance generation,
 * and Top3 card rendering with operator solutions.
 *
 * Fidelity rules of this port, in force for every method below:
 *
 * - Branch structure and order of checks mirror the Python source, and every
 *   business string (guidance lines, reasons, rendered sections) is copied
 *   verbatim — the Chinese copy is business data, not UI copy to restyle.
 * - Python names are kept (`_normalized_text`, `_score_range`, snake_case
 *   fields) so the port can be diffed against the upstream line by line.
 * - Python number formatting `{value:g}` is reproduced by {@link formatG}.
 * - Two upstream helpers have zero call sites in the upstream tree
 *   (`_formal_route_focus_score`, `_mvp_route_order`) and are not ported.
 * - A handful of upstream guards are folded rather than transcribed because
 *   the port's own admission and guard code makes them provably
 *   unreachable; each fold site carries its proof inline, the oracle
 *   fixtures pin behavior on every reachable input, and the README lists
 *   the folds.
 *
 * The engine reads no file, no network, and no process environment: the
 * catalog arrives through the {@link SnapshotCatalogDatabase} the caller
 * built from an injected snapshot.
 *
 * The runtime vocabularies of the port (the label maps and tag-term tables
 * the upstream declares in `models.py` and `recommendation.py`) live here,
 * beside their only consumer, because `./types.ts` holds types only; the
 * package root re-exports them unchanged.
 *
 * @module
 */

import type { SnapshotCatalogDatabase } from './catalog.ts'
import type {
  CatalogRoute,
  DepartmentDisease,
  RecommendationCard,
  RecommendationResult,
} from './types.ts'

/** Known data-quality flags with their human labels, mirroring upstream `QUALITY_FLAG_LABELS`. */
export const QUALITY_FLAG_LABELS: Readonly<Record<string, string>> = {
  multiple_diseases: '双疾病',
  prognosis_data: '预后数据',
  drug_study: '药物研究',
  large_geo_cohort: '大样本 GEO 队列',
  human_data: '人源数据',
  high_throughput: '高通量数据',
  pan_cancer: '泛癌',
}

/** Route family ids with their Chinese labels, mirroring upstream `ROUTE_FAMILY_LABELS`. */
export const ROUTE_FAMILY_LABELS: Readonly<Record<string, string>> = {
  geo_bulk: 'GEO-bulk 转录组',
  single_cell: '单细胞转录组',
  spatial: '空间转录组',
  gbd: 'GBD',
  charls: 'CHARLS',
  clhls: 'CLHLS',
  seer: 'SEER',
  mimic: 'MIMIC 临床数据库',
  faers_adverse_event: 'FAERS 不良事件',
  faers_indication: 'FAERS 疾病人群/适应症',
  nhanes: 'NHANES',
  mendelian_randomization: '孟德尔随机化',
  network_pharmacology: '网络药理学',
  network_toxicology: '网络毒理学',
  ai: 'AI 分析',
  unclassified: '待人工归类',
}

/**
 * Human label for one data-quality requirement. A `manual:`-prefixed flag is
 * rendered as a human-confirmation reminder; unknown flags pass through
 * unchanged, mirroring the upstream `quality_flag_label`.
 * @param flag - Raw requirement string, such as `drug_study` or `manual:xx`.
 * @returns The human-facing label of the requirement.
 */
export function quality_flag_label(flag: string): string {
  if (flag.startsWith('manual:')) {
    return `需人工确认：${flag.slice('manual:'.length)}`
  }
  return QUALITY_FLAG_LABELS[flag] ?? flag
}

/**
 * Keywords each route family matches on inside `category1`/`method_highlight`
 * (plus `category2` for AI composite routes), mirroring upstream
 * `_ROUTE_TAG_TERMS`. Keys are route family ids.
 */
export const _ROUTE_TAG_TERMS: Readonly<Record<string, readonly string[]>> = {
  geo_bulk: ['转录组', 'geo', 'bulk'],
  single_cell: ['单细胞', 'scrna', 'sc-rna'],
  spatial: ['空间转录', '空转', 'spatial'],
  network_pharmacology: ['网络药理', '网药', 'networkpharmac'],
  network_toxicology: ['网络毒理', '网毒', 'networktoxic'],
  faers_adverse_event: ['不良事件', '药物警戒'],
  faers_indication: ['适应症'],
  mendelian_randomization: ['孟德尔', 'mendelian', 'qtl', 'gwas'],
  gbd: ['gbd', '全球疾病负担'],
  nhanes: ['nhanes'],
  mimic: ['mimic'],
  charls: ['charls', '中国健康与养老'],
  seer: ['seer'],
}

/**
 * Keywords marking a route as AI-flavored, mirroring upstream `_AI_TAG_TERMS`.
 * AI acts only as an additional tag and never participates in disease-evidence
 * matching.
 */
export const _AI_TAG_TERMS: readonly string[] = [
  'ai',
  '人工智能',
  '机器学习',
  '深度学习',
  '虚拟实验',
  '虚拟筛选',
  '虚拟敲除',
  '虚拟扰动',
]

/** Method highlights the legacy FAERS MVP contract accepts, keyed by route type. */
const MVP_ROUTE_METHODS: Readonly<Record<string, string>> = {
  single_drug_signal: '单药物的不成比例多种模型评估',
  multi_drug_soc: '多药物的单SOC分类',
  multi_drug_timeline: '多药物的安全性和时间序列比较',
}

/** Benchmark status marking an MVP-test card. */
const MVP_TEST_STATUS = 'MVP测试'

/** Card statuses the legacy MVP path accepts. */
const FORMAL_CARD_STATUSES: readonly string[] = [MVP_TEST_STATUS, '正式发布']

/** Fallback method pair when comparison conditions are incomplete. */
const MVP_BASIC_METHODS: readonly string[] = [
  '单药物的不成比例多种模型评估',
  '单药物的全面SOC分类',
]

/** Keyword arguments of {@link RecommendationEngine.recommend}, mirroring the upstream signature. */
export interface RecommendInput {
  /** Department name in Chinese; blank means unknown. */
  readonly department: string
  /** Standard disease name(s), possibly `、`-separated. */
  readonly disease: string
  /** Request intent; accepted and immediately discarded, as upstream. */
  readonly intent: string
  /** Customer target impact factor, or `null`. */
  readonly target_if: number | null
  /** Direction the customer explicitly asked for. */
  readonly direction_hint?: string
  /** Customer budget in 万元. */
  readonly budget_w?: number | null
  /** Whether the customer owns data. */
  readonly has_own_data?: boolean | null
  /** Confirmed data-quality flags. */
  readonly data_quality_flags: readonly string[]
  /** Customer's original message. */
  readonly customer_message: string
  /** Restrict to the legacy FAERS MVP whitelist contract. */
  readonly mvp_only?: boolean
  /** Restrict to formal (customer-ready) cards. */
  readonly formal_only?: boolean
  /** Structured MVP route type requested. */
  readonly mvp_route_type?: string
  /** Study drugs for MVP scenarios. */
  readonly study_drugs?: readonly string[]
  /** Comparison drugs for MVP scenarios. */
  readonly comparison_drugs?: readonly string[]
  /** Target adverse event for MVP scenarios. */
  readonly target_event?: string
  /** Target SOC for MVP scenarios. */
  readonly target_soc?: string
  /** Route list overriding the catalog's active routes, as upstream `live_routes`. */
  readonly live_routes?: readonly CatalogRoute[] | null
  /** Catalog source label overriding the catalog's own, as upstream. */
  readonly catalog_source?: string | null
}

/** One disease-route candidate pair, mirroring the upstream `_EligiblePair`. */
interface EligiblePair {
  readonly disease: string
  readonly disease_priority: number
  readonly verified_route_count: number
  readonly route: CatalogRoute
}

/** Customer-provided facts used to merge official cards with the request, mirroring `_RenderContext`. */
interface FormalRenderContext {
  readonly department: string
  readonly requested_disease: string
  readonly direction_hint: string
  readonly target_if: number | null
  readonly budget_w: number | null
  readonly has_own_data: boolean | null
  readonly customer_message: string
}

/** MVP render inputs, mirroring the upstream plain dict with the same four keys. */
interface MvpRenderContext {
  readonly study_drugs: string
  readonly comparison_drugs: string
  readonly target_event: string
  readonly target_soc: string
}

/** Context union the dynamic risk render discriminates with an `isinstance` upstream. */
type CardRenderContext = FormalRenderContext | MvpRenderContext

/** Rank ordering key, mirroring the upstream `_ranking_key` tuple. */
type RankingKey = readonly [
  budget_gap: number,
  negative_score: number,
  tie_priority: number,
  catalog_order: number,
  disease_priority: number,
  disease: string,
  method_highlight: string,
]

/** Only the current local snapshot is used; no search, export, or knowledge-base exposure. */
export class RecommendationEngine {
  private readonly database: SnapshotCatalogDatabase

  /**
   * @param database - Catalog access layer over one verified snapshot.
   */
  constructor(database: SnapshotCatalogDatabase) {
    this.database = database
  }

  /**
   * Produce the recommendation result for one request, mirroring the
   * upstream `recommend` step for step.
   * @param input - The request fields and structured-output switches.
   * @returns Either a Top3 result or the honest guidance state that explains
   * what is missing; candidates are never promoted to recommendations
   * without library evidence.
   */
  recommend(input: RecommendInput): RecommendationResult {
    // `intent` is accepted and unused, mirroring the upstream `del intent`.
    void input.intent
    const department = input.department
    const disease = input.disease
    const target_if = input.target_if
    const direction_hint = input.direction_hint ?? ''
    const budget_w = input.budget_w ?? null
    const has_own_data = input.has_own_data ?? null
    const data_quality_flags = input.data_quality_flags
    const customer_message = input.customer_message
    const mvp_only = input.mvp_only ?? false
    const formal_only = input.formal_only ?? false
    const mvp_route_type = input.mvp_route_type ?? ''
    const study_drugs = input.study_drugs ?? []
    const comparison_drugs = input.comparison_drugs ?? []
    const target_event = input.target_event ?? ''
    const target_soc = input.target_soc ?? ''
    const live_routes = input.live_routes ?? null
    const catalog_source = input.catalog_source ?? null

    const catalog_summary = this.database.summary()
    const resolved_source = catalog_source !== null && catalog_source.length > 0
      ? catalog_source
      : catalog_summary.catalog_source
    const structured_output = mvp_only || formal_only
    if (structured_output && budget_w === null) {
      return this.emptyResult({
        mode: 'needs_budget_confirmation',
        catalog_source: resolved_source,
        guidance: '请补充客户预算（万元），才能按预算档位输出 Top3 推荐。',
      })
    }
    if (structured_output && budget_w !== null && budget_w >= 10) {
      return this.emptyResult({
        mode: 'needs_manual_consultation',
        catalog_source: resolved_source,
        guidance: '预算达到 10 万元及以上，当前规则应转人工专家定制，不输出标准化套餐。',
      })
    }
    const candidates = this.diseaseCandidates(department, disease)
    if (candidates.length === 0) {
      const guidance = department.trim() === '' && disease.trim() === ''
        ? '尚未识别具体疾病或有效的科室候选。请先在 WorkBuddy 中将宽泛研究领域拆解为具体疾病后再查询。'
        : '尚未找到该科室的疾病候选映射。请补充标准疾病名称，或先在后台建立该科室的疾病候选池。'
      return this.emptyResult({
        mode: 'needs_disease_confirmation',
        catalog_source: resolved_source,
        guidance,
      })
    }

    const evidence_by_disease = this.approvedEvidence(candidates)
    if (evidence_by_disease.size === 0) {
      return this.emptyResult({
        mode: 'needs_disease_library',
        catalog_source: resolved_source,
        guidance: '当前疾病候选尚无“可入库”的套路证据，系统不会把候选或暂挂证据当作可推荐依据。',
      })
    }

    const source_routes = live_routes !== null ? live_routes : this.database.listRoutes({ active_only: true })
    let routes = source_routes.filter(
      route => route.benchmark_status !== '待补文献' && isRecommendableRoute(route),
    )
    if (mvp_only) {
      const requested_methods = mvpRequestedMethods({
        mvp_route_type,
        study_drugs,
        comparison_drugs,
        target_event,
        target_soc,
      })
      routes = routes.filter(
        route => isMvpReadyRoute(route) && requested_methods.includes(route.method_highlight),
      )
    } else if (formal_only) {
      routes = routes.filter(route => isFormalReadyRoute(route))
    }
    let all_matching_pairs = matchingPairs(candidates, evidence_by_disease, routes)
    if (formal_only) {
      all_matching_pairs = all_matching_pairs.filter(
        pair => matchesExplicitDirection(pair.route, direction_hint, customer_message),
      )
      if (target_if !== null) {
        all_matching_pairs = all_matching_pairs.filter(
          pair => matchesTargetScore(pair.route, target_if, customer_message),
        )
      }
    }
    if (all_matching_pairs.length === 0) {
      return this.emptyResult({
        mode: formal_only ? 'needs_catalog_completion' : 'needs_disease_library',
        catalog_source: resolved_source,
        guidance: formal_only
          ? '已识别到可行疾病方向，但同类型在售服务尚未完成正式知识卡；请补齐对标文献、技术路线和话术后再推荐。'
          : '已有已验证疾病证据，但当前在售目录没有同类型套路；请同步飞书目录或补充套路分类。',
      })
    }

    // 疾病库的非空记录代表基础套路有数据。正式/结构化输出中的“数据质量要求”
    // 是给会员助理的售前核对提醒，不在客户尚未说明时硬性拦截；旧的非结构化
    // 调试接口仍按已确认条件过滤，避免改变其兼容契约。
    let eligible_pairs = all_matching_pairs
    if (!structured_output) {
      const requested_flags = new Set(data_quality_flags)
      eligible_pairs = all_matching_pairs.filter(
        pair => pair.route.data_quality_requirements.every(flag => requested_flags.has(flag)),
      )
      if (eligible_pairs.length === 0) {
        const missing = [...new Set(
          all_matching_pairs.flatMap(pair => pair.route.data_quality_requirements)
            .filter(flag => !requested_flags.has(flag)),
        )].sort()
        const requirements = missing.map(item => quality_flag_label(item)).join('、')
        return this.emptyResult({
          mode: 'needs_data_confirmation',
          catalog_source: resolved_source,
          guidance: `当前匹配的在售套路还需要确认：${requirements}。补充后可重新推荐。`,
        })
      }
    }

    if (structured_output) {
      // The early returns above guarantee a budget for structured output,
      // mirroring the upstream `assert budget_w is not None`.
      const budget = budget_w as number
      eligible_pairs = eligible_pairs.filter(pair => priceForBudget(pair.route.price, budget) !== '')
      if (eligible_pairs.length === 0) {
        return this.emptyResult({
          mode: 'needs_budget_confirmation',
          catalog_source: resolved_source,
          guidance: `当前已审核套餐没有可覆盖 ${formatG(budget)} 万元预算的档位，请调整预算或转人工确认。`,
        })
      }
    }

    // 适配性决定能否进入候选池；有预算时先选“预算内最接近”的档位，
    // 再按飞书“方案评分”排序。评分相同时再使用业务确认的三个稳定规则，
    // 最后保持飞书原表顺序。
    const ranked = eligible_pairs
      .map(pair => ({ pair, key: rankingKey(pair, budget_w) }))
      .sort((a, b) => compareRankingKeys(a.key, b.key))
      .slice(0, 3)
      .map(entry => entry.pair)
    // 旧的 FAERS 专项 MVP 联调仍保留“两套白名单”契约；新的通用 Skill 使用 Top3，
    // 不足三套时按实际数量返回。
    if (mvp_only && ranked.length < 2) {
      return this.emptyResult({
        mode: 'needs_catalog_completion',
        catalog_source: resolved_source,
        guidance: '当前 MVP 白名单不足两套已审核方案，请补齐知识卡或转人工确认。',
      })
    }
    const mvp_context: MvpRenderContext | null = mvp_only
      ? {
        study_drugs: study_drugs.join('、'),
        comparison_drugs: comparison_drugs.join('、'),
        target_event: target_event !== '' ? target_event : disease,
        target_soc,
      }
      : null
    const formal_context: FormalRenderContext | null = formal_only
      ? {
        department: department.trim(),
        requested_disease: disease.trim(),
        direction_hint: direction_hint.trim(),
        target_if,
        budget_w,
        has_own_data,
        customer_message: customer_message.trim(),
      }
      : null
    const cards = ranked.map((pair, index) =>
      this.card(pair, {
        rank: index + 1,
        target_if,
        budget_w,
        mvp_context,
        formal_context,
      }),
    )
    return {
      mode: 'routine_recommendation',
      catalog_source: resolved_source,
      notice: notice(resolved_source),
      guidance: structured_output
        ? '已按客户需求和疾病套路证据筛选，优先匹配预算内最接近的档位，再按方案评分返回 Top3；需要特殊数据条件的方案已在会员助理备查版标注售前核对项。'
        : '已按客户需求和飞书方案评分返回 Top3 套路。',
      cards,
    }
  }

  /** Render one Top3 card, mirroring the upstream `_card`. */
  private card(
    pair: EligiblePair,
    options: {
      rank: number
      target_if: number | null
      budget_w: number | null
      mvp_context: MvpRenderContext | null
      formal_context: FormalRenderContext | null
    },
  ): RecommendationCard {
    const { rank, target_if, budget_w, mvp_context, formal_context } = options
    const route = pair.route
    const requirements = route.data_quality_requirements.map(item => quality_flag_label(item))
    let reason = `当前知识库已确认“${pair.disease}”可匹配“${ROUTE_FAMILY_LABELS[route.route_family] ?? route.route_family}”研究路径；“${route.method_highlight}”当前在售。`
    if (route.is_promoted) {
      reason += ' 该套路在目录中被标记为更新套路。'
    }
    const condition_text = requirements.length === 0
      ? '无额外数据质量门槛'
      : `需满足：${requirements.join('、')}`
    reason += ` 数据条件：${condition_text}。`
    if (target_if !== null) {
      reason += ` 客户目标为 ${formatG(target_if)} 分，作为沟通目标记录，不构成发文或录用承诺。`
    }
    // Folded upstream guard: `ranked` is sliced to three, so rank is always
    // 1..3 here and the upstream `.get(rank, "可考虑")` fallback is dead.
    const opening = rank === 1 ? '最适合的是' : rank === 2 ? '第二选择是' : '第三选择是'
    const selected_price = budget_w !== null ? priceForBudget(route.price, budget_w) : route.price
    let customer_solution = ''
    let operator_solution = ''
    let talking_point: string
    if (formal_context !== null) {
      talking_point = this.renderCustomerCommunication(route, pair.disease, selected_price, formal_context)
      customer_solution = this.renderStandardSolution(route, {
        disease: pair.disease,
        rank,
        price: selected_price,
        context: formal_context,
        include_internal_risk: false,
      })
      operator_solution = this.renderStandardSolution(route, {
        disease: pair.disease,
        rank,
        price: selected_price,
        context: formal_context,
        include_internal_risk: true,
      })
      reason = this.standardRecommendationReason(pair, selected_price, formal_context)
    } else if (mvp_context !== null) {
      talking_point = renderMvpCustomerTalkingPoint(route, pair.disease, selected_price, mvp_context)
      customer_solution = renderMvpCustomerSolution(route, {
        disease: pair.disease,
        rank,
        target_if,
        price: selected_price,
        context: mvp_context,
      })
      operator_solution = renderMvpOperatorSolution(route, {
        disease: pair.disease,
        rank,
        target_if,
        price: selected_price,
        context: mvp_context,
      })
    } else {
      talking_point = `${opening}“${pair.disease} + ${route.method_highlight}”（${route.price} / ${route.delivery_cycle}）`
    }
    if (mvp_context === null && formal_context === null) {
      if (route.reference_pmid !== '') {
        talking_point += `\n\n可核验参考文献（PMID）：${route.reference_pmid}`
      }
      talking_point += `\n\n数据条件：${condition_text}。`
      if (target_if !== null) {
        talking_point += `\n目标分值：${formatG(target_if)} 分（仅作沟通目标，不构成发表或录用承诺）。`
      }
    }
    return {
      rank,
      disease: pair.disease,
      route_name: route.category2 !== '未分类' ? route.category2 : route.category1,
      method_highlight: route.method_highlight,
      route_family: route.route_family,
      price: selected_price,
      delivery_cycle: route.delivery_cycle,
      activity: route.activity,
      data_quality_requirements: requirements,
      reference_pmid: route.reference_pmid,
      recommendation_reason: reason,
      customer_talking_point: talking_point,
      customer_solution,
      operator_solution,
    }
  }

  /** Assemble department/disease candidates, mirroring `_disease_candidates`. */
  private diseaseCandidates(department: string, disease: string): DepartmentDisease[] {
    const requested_diseases = splitDiseaseNames(disease)
    if (requested_diseases.length > 0) {
      const department_name = department.trim()
      const department_candidates = this.database.listDepartmentDiseases(department_name)
      const candidates: DepartmentDisease[] = []
      for (const requested_disease of requested_diseases) {
        const matched = department_candidates.find(
          item => normalizedText(item.disease) === normalizedText(requested_disease),
        )
        candidates.push(matched ?? { department: department_name, disease: requested_disease, priority: 0 })
      }
      return candidates
    }
    // 没有具体疾病、也没有明确科室时不能把整张疾病表当作候选池。
    // WorkBuddy 业务 Skill 应先把宽泛领域拆成具体疾病后再查询。
    if (department.trim() === '') {
      return []
    }
    return this.database.listDepartmentDiseases(department.trim())
  }

  /** Best-evidence-per-family lookup keeping only `approved`, mirroring `_approved_evidence`. */
  private approvedEvidence(candidates: readonly DepartmentDisease[]): Map<string, Set<string>> {
    const names = candidates.map(candidate => candidate.disease)
    const evidence_levels = new Map<string, string>()
    for (const item of this.database.listDiseaseEvidence(names)) {
      const key = `${item.disease}\u0000${item.route_family}`
      const previous = evidence_levels.get(key) ?? 'hold'
      if (evidenceRank(item.evidence_level) > evidenceRank(previous)) {
        evidence_levels.set(key, item.evidence_level)
      }
    }
    const approved = new Map<string, Set<string>>()
    for (const [key, level] of evidence_levels) {
      if (level === 'approved') {
        const separator = key.indexOf('\u0000')
        const disease = key.slice(0, separator)
        const family = key.slice(separator + 1)
        const families = approved.get(disease) ?? new Set<string>()
        families.add(family)
        approved.set(disease, families)
      }
    }
    return approved
  }

  /** Standard-formal recommendation reason, mirroring `_standard_recommendation_reason`. */
  private standardRecommendationReason(
    pair: EligiblePair,
    selected_price: string,
    context: FormalRenderContext,
  ): string {
    const route_label = ROUTE_FAMILY_LABELS[pair.route.route_family] ?? pair.route.route_family
    const parts = [`“${pair.disease}”适合从${route_label}方向切入，当前方案可围绕该疾病的研究问题展开。`]
    if (context.department !== '') {
      parts.push(`本次需求来自${context.department}方向。`)
    }
    if (context.direction_hint !== '') {
      parts.push(`客户明确关注“${context.direction_hint}”。`)
    }
    if (context.has_own_data === false) {
      parts.push('客户暂无自有数据，可先使用公开数据库完成基础分析。')
    }
    // Folded upstream guard: the structured budget filter dropped every pair
    // whose price has no tier within budget, so the selected price is never
    // empty when this reason renders.
    parts.push(`在当前预算下可匹配档位为${selected_price}。`)
    return parts.join(' ')
  }

  /** Full formal solution render, mirroring `_render_standard_solution`. */
  private renderStandardSolution(
    route: CatalogRoute,
    options: {
      disease: string
      rank: number
      price: string
      context: FormalRenderContext
      include_internal_risk: boolean
    },
  ): string {
    const { disease, rank, price, context, include_internal_risk } = options
    const header = renderOfficialText(route.proposal_header, disease, price, context)
    const basic_info = renderOfficialText(route.basic_tier_info, disease, price, context)
    const topic_value = renderOfficialText(route.topic_value, disease, price, context)
    const professional = renderOfficialText(route.professional_talking_point, disease, price, context)
    const lay = renderOfficialText(route.lay_talking_point, disease, price, context)
    const communication = compactCustomerCommunication(
      this.renderCustomerCommunication(route, disease, price, context),
    )
    const upsell = renderOfficialText(route.upsell_guidance, disease, price, context)
    const title_rank = rank === 1 ? '首推款' : '备选款'
    // Folded upstream guard: the structured budget filter guarantees a
    // non-empty price for every rendered formal card.
    const price_prefix = `本次按预算可匹配档位：${price}。\n`
    const professional_prefix = professionalFitPrefix(route, disease, context)
    const sections = [
      `### 方案${rankLabel(rank)}（${title_rank}）：${standardHeader(route, header)}`,
      `**基础档位信息**\n${price_prefix}${standardBasicInfo(route, basic_info, context)}`,
      `**选题价值说明**\n${requestFitIntro(route, disease, context)}\n\n${topic_value}`,
      `**专业版·技术路线**\n${professional_prefix}\n\n${professional}${standardEvidenceBlock(route)}`,
      `**通俗版·核心卖点**\n${lay}`,
      `**客户沟通话术**\n“${communication}”`,
      `**升单引导**\n${upsell}`,
    ]
    if (include_internal_risk) {
      sections.push(`**内部风险提示**\n${renderDynamicInternalRisk(route, context, null)}`)
    }
    return sanitizePublicTerms(sections.join('\n\n'))
  }

  /** Render the catalog's customer communication template, mirroring `_render_customer_communication`. */
  private renderCustomerCommunication(
    route: CatalogRoute,
    disease: string,
    price: string,
    context: FormalRenderContext,
  ): string {
    return renderOfficialText(route.customer_communication, disease, price, context)
  }

  /** Empty guidance result with the source-tied notice, mirroring `_empty_result`. */
  private emptyResult(options: {
    mode: RecommendationResult['mode']
    catalog_source: string
    guidance: string
  }): RecommendationResult {
    return {
      mode: options.mode,
      catalog_source: options.catalog_source,
      notice: notice(options.catalog_source),
      guidance: options.guidance,
      cards: [],
    }
  }
}

/** A route without a score, price, or delivery cycle is not recommendable. */
function isRecommendableRoute(route: CatalogRoute): boolean {
  return route.solution_score !== null && route.price.trim() !== '' && route.delivery_cycle.trim() !== ''
}

/** Ranking tuple: budget gap, score (descending), tie rules, catalog order, disease, method. */
function rankingKey(pair: EligiblePair, budget_w: number | null): RankingKey {
  const route = pair.route
  // 预算差距越小越优先；评分已在准入阶段保证非空，负值实现降序。
  const budget_gap = budgetGap(route.price, budget_w)
  // Folded upstream guard: admission (isRecommendableRoute) already rejected
  // a null score, so the upstream `float("-inf")` fallback is dead.
  const score = route.solution_score as number
  return [
    budget_gap,
    -score,
    tiePriority(route),
    route.catalog_order || 0,
    pair.disease_priority,
    pair.disease,
    route.method_highlight,
  ]
}

/** Element-wise ranking tuple order; strings compare by code units, as Python compares code points. */
function compareRankingKeys(a: RankingKey, b: RankingKey): number {
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index]
    const right = b[index]
    if (typeof left === 'number' && typeof right === 'number') {
      if (left < right) return -1
      if (left > right) return 1
    } else {
      const left_text = String(left)
      const right_text = String(right)
      if (left_text < right_text) return -1
      if (left_text > right_text) return 1
    }
  }
  return 0
}

/** 方案评分相同时：优先推荐 → 转录组 → 普通 → 极速/会员日。 */
function tiePriority(route: CatalogRoute): number {
  const priority_text = normalizedText(route.priority_recommend)
  if (priority_text.includes('推荐')) {
    return 0
  }
  if (route.route_family === 'geo_bulk' || route.route_family === 'single_cell' || route.route_family === 'spatial') {
    return 1
  }
  const route_text = normalizedText(
    [route.activity, route.positioning_label, route.basic_tier_info, route.proposal_header, route.method_highlight].join(' '),
  )
  if (route_text.includes('极速') || route_text.includes('会员日')) {
    return 3
  }
  return 2
}

/** Comparison conditions incomplete: fall back to the two single-drug methods. */
function mvpRequestedMethods(options: {
  mvp_route_type: string
  study_drugs: readonly string[]
  comparison_drugs: readonly string[]
  target_event: string
  target_soc: string
}): string[] {
  const { mvp_route_type, study_drugs, comparison_drugs, target_event, target_soc } = options
  if (
    mvp_route_type === 'multi_drug_soc'
    && study_drugs.length > 0
    && comparison_drugs.length > 0
    && target_soc.trim() !== ''
  ) {
    return [MVP_ROUTE_METHODS[mvp_route_type] as string]
  }
  if (
    mvp_route_type === 'multi_drug_timeline'
    && study_drugs.length > 0
    && comparison_drugs.length > 0
    && target_event.trim() !== ''
  ) {
    return [MVP_ROUTE_METHODS[mvp_route_type] as string]
  }
  return [...MVP_BASIC_METHODS]
}

function isMvpReadyRoute(route: CatalogRoute): boolean {
  return route.benchmark_status === MVP_TEST_STATUS && isLegacyMvpReadyRoute(route)
}

/** 对客标准方案仅由需求文档规定的八个正式字段准入。 */
function isFormalReadyRoute(route: CatalogRoute): boolean {
  return [
    route.proposal_header,
    route.basic_tier_info,
    route.topic_value,
    route.professional_talking_point,
    route.lay_talking_point,
    route.customer_communication,
    route.upsell_guidance,
  ].every(field => field !== '')
}

/** 保留旧 FAERS 专项联调的兼容判定，不用于新的通用 Skill 输出。 */
function isLegacyMvpReadyRoute(route: CatalogRoute): boolean {
  return FORMAL_CARD_STATUSES.includes(route.benchmark_status) && [
    route.reference_pmid,
    route.benchmark_title,
    route.benchmark_storyline,
    route.replaceable_elements,
    route.input_fit_conditions,
    route.innovation_notes,
    route.professional_talking_point,
    route.lay_talking_point,
    route.feasibility_boundary,
    route.positioning_label,
    route.topic_value,
    route.upsell_guidance,
    route.journal,
    route.impact_factor,
    route.score_band,
    route.data_type,
  ].every(field => field !== '')
}

/** Disease-route pairs whose route families all carry approved evidence. */
function matchingPairs(
  candidates: readonly DepartmentDisease[],
  evidence_by_disease: Map<string, Set<string>>,
  routes: readonly CatalogRoute[],
): EligiblePair[] {
  const pairs: EligiblePair[] = []
  for (const candidate of candidates) {
    const verified_families = evidence_by_disease.get(candidate.disease) ?? new Set<string>()
    for (const route of routes) {
      const required_families = baseRouteFamilies(route)
      if (isSubset(required_families, verified_families)) {
        pairs.push({
          disease: candidate.disease,
          disease_priority: candidate.priority,
          verified_route_count: verified_families.size,
          route,
        })
      }
    }
  }
  return pairs
}

/** Parse base families out of the route text; AI is an additional tag only. */
function baseRouteFamilies(route: CatalogRoute): Set<string> {
  // 常规套路用 route_family 作为兜底语义；仅对 AI 复合套路读取二级分类，
  // 避免历史表格中“分类2=转录组”的通用占位词把 MIMIC/FAERS 等路线误判成转录组。
  const parts = [route.category1, route.method_highlight]
  if (route.route_family === 'ai') {
    parts.push(route.category2)
  }
  const content = normalizedText(parts.join(' '))
  const families = new Set<string>()
  for (const [family, terms] of Object.entries(_ROUTE_TAG_TERMS)) {
    if (terms.some(term => content.includes(normalizedText(term)))) {
      families.add(family)
    }
  }
  if (content.includes('faers')) {
    families.delete('faers_adverse_event')
    families.delete('faers_indication')
    if (
      route.route_family === 'faers_adverse_event'
      || content.includes('不良事件')
      || content.includes('药物警戒')
    ) {
      families.add('faers_adverse_event')
    } else {
      families.add('faers_indication')
    }
  }
  if (families.size === 0 && route.route_family !== 'ai') {
    families.add(route.route_family)
  }
  return families
}

function hasAiTag(route: CatalogRoute): boolean {
  const parts = [route.category1, route.method_highlight]
  if (route.route_family === 'ai') {
    parts.push(route.category2)
  }
  const content = normalizedText(parts.join(' '))
  return _AI_TAG_TERMS.some(term => content.includes(normalizedText(term)))
}

/** 客户明确指定技术方向时，不用其他方向凑足两套方案。 */
function matchesExplicitDirection(route: CatalogRoute, direction_hint: string, customer_message: string): boolean {
  const normalized = normalizedText(`${direction_hint} ${customer_message}`)
  const requested_families = new Set<string>()
  if (normalized.includes('单细胞')) {
    requested_families.add('single_cell')
  }
  if (normalized.includes('空间转录') || normalized.includes('空转')) {
    requested_families.add('spatial')
  }
  if (normalized.includes('孟德尔') || normalized.includes('mr')) {
    requested_families.add('mendelian_randomization')
  }
  if (normalized.includes('gbd') || normalized.includes('全球疾病负担')) {
    requested_families.add('gbd')
  }
  if (normalized.includes('charls') || normalized.includes('中国健康与养老')) {
    requested_families.add('charls')
  }
  if (normalized.includes('seer')) {
    requested_families.add('seer')
  }
  if (normalized.includes('nhanes')) {
    requested_families.add('nhanes')
  }
  if (normalized.includes('网络药理')) {
    requested_families.add('network_pharmacology')
  }
  if (normalized.includes('网络毒理')) {
    requested_families.add('network_toxicology')
  }
  if (normalized.includes('mimic')) {
    requested_families.add('mimic')
  }
  if (
    normalized.includes('faers')
    || ['药物不良', '不良事件', '药物安全', '药物警戒'].some(keyword => normalized.includes(keyword))
  ) {
    requested_families.add('faers_adverse_event')
  }
  if (normalized.includes('转录组') || normalized.includes('bulk') || normalized.includes('geo')) {
    requested_families.add('geo_bulk')
  }

  const wants_ai = _AI_TAG_TERMS.some(keyword => normalized.includes(keyword))
  const route_families = baseRouteFamilies(route)
  if (requested_families.size > 0 && !isSubset(requested_families, route_families)) {
    return false
  }
  if (wants_ai && !hasAiTag(route)) {
    return false
  }
  return requested_families.size > 0 || !wants_ai || hasAiTag(route)
}

/** 仅按飞书档位与客户明确分值区间匹配；分值待确认的卡不参与有分值要求的推荐。 */
function matchesTargetScore(route: CatalogRoute, target_if: number, customer_message: string): boolean {
  if (route.basic_tier_info.includes('待业务确认') || route.basic_tier_info.includes('分值待确认')) {
    return false
  }
  const requested_range = scoreRange(customer_message, target_if)
  const route_range = scoreRange(route.score_band !== '' ? route.score_band : route.basic_tier_info, null)
  if (requested_range === null || route_range === null) {
    return true
  }
  return requested_range[0] <= route_range[1] && route_range[0] <= requested_range[1]
}

/** 只展示知识库已维护的文献脉络和亮点，空字段不由模型补写。 */
function standardEvidenceBlock(route: CatalogRoute): string {
  const blocks: string[] = []
  if (route.benchmark_title.trim() !== '') {
    const pmid = route.reference_pmid.trim() !== '' ? `（PMID：${route.reference_pmid.trim()}）` : ''
    blocks.push(`\n\n**对标文献**：${route.benchmark_title.trim()}${pmid}`)
  } else if (route.reference_pmid.trim() !== '') {
    blocks.push(`\n\n**对标文献 PMID**：${route.reference_pmid.trim()}`)
  }
  if (route.benchmark_storyline.trim() !== '') {
    blocks.push(`\n\n**对标研究脉络**：${route.benchmark_storyline.trim()}`)
  }
  if (route.replaceable_elements.trim() !== '') {
    blocks.push(`\n\n**核心要素可替换**：${route.replaceable_elements.trim()}`)
  }
  if (route.innovation_notes.trim() !== '') {
    blocks.push(`\n\n**技术亮点/创新点**：${route.innovation_notes.trim()}`)
  }
  return blocks.join('')
}

/** 保证方案头部始终带技术方向和定位标签，不补写未维护的卖点。 */
function standardHeader(route: CatalogRoute, header: string): string {
  const parts = [header.trim() !== '' ? header.trim() : route.method_highlight]
  for (const value of [route.category1, route.positioning_label]) {
    const clean = value.trim()
    if (clean !== '' && !parts[0]?.includes(clean)) {
      parts.push(clean)
    }
  }
  return parts.join('｜')
}

/** 用目录字段补齐基础档位信息，避免依赖自由文本是否写全。 */
function standardBasicInfo(route: CatalogRoute, basic_info: string, context: FormalRenderContext): string {
  const facts: string[] = []
  const existing = basic_info.trim().toLowerCase()
  const add_if_missing = (text: string, ...markers: readonly string[]): void => {
    if (!markers.some(marker => existing.includes(marker.toLowerCase()))) {
      facts.push(text)
    }
  }
  let score_band = route.score_band.trim()
  if (score_band === '' && context.target_if !== null) {
    score_band = `${formatG(context.target_if)}分目标`
  }
  if (score_band !== '') {
    add_if_missing(`分数档：${score_band}`, '分数档', '分值', '分档', '档位')
  }
  // Folded upstream guard: admission guarantees a non-empty delivery_cycle,
  // so the upstream blank-skip branch is dead.
  add_if_missing(`交付：${route.delivery_cycle.trim()}`, '交付')
  if (route.data_type.trim() !== '') {
    add_if_missing(`技术类型：${route.data_type.trim()}`, '技术类型', '数据类型')
  }
  if (route.journal.trim() !== '') {
    const impact = route.impact_factor.trim() !== '' ? `（IF ${route.impact_factor.trim()}）` : ''
    add_if_missing(`对标期刊：${route.journal.trim()}${impact}`, '对标期刊', '期刊')
  }
  if (route.service_assurance.trim() !== '') {
    add_if_missing(`陪跑带教：${route.service_assurance.trim()}`, '陪跑', '带教')
  }
  const fact_text = facts.join('｜')
  if (basic_info.trim() !== '' && fact_text !== '') {
    return `${basic_info.trim()}\n${fact_text}`
  }
  // Folded upstream literal: a blank rendered basic_info always gains a
  // 交付 fact (admission guarantees a non-empty delivery_cycle), so
  // fact_text is never blank here and the upstream
  // "当前档位信息以本次在线目录为准。" fallback is dead.
  return basic_info.trim() !== '' ? basic_info.trim() : fact_text
}

/** 结合请求信息生成专业版开场，镜像 `_professional_fit_prefix`。 */
function professionalFitPrefix(route: CatalogRoute, disease: string, context: FormalRenderContext): string {
  const route_label = ROUTE_FAMILY_LABELS[route.route_family] ?? route.route_family
  // Folded upstream guard: this else branch requires an empty requested
  // disease, and candidates are non-empty then only through a department, so
  // context.department is never blank here and the "当前科室" fallback is dead.
  let sentence = context.requested_disease !== ''
    ? `结合您提出的“${disease}”，本方案沿用${route_label}的成熟分析框架，具体步骤如下。`
    : `结合您的${context.department}方向，先以“${disease}”作为研究对象，沿用${route_label}的成熟分析框架，具体步骤如下。`
  if (route.reference_pmid !== '' && !route.professional_talking_point.toLowerCase().includes('pmid')) {
    sentence += ` 对标文献 PMID：${route.reference_pmid}。`
  }
  if (context.direction_hint !== '') {
    sentence += ` 本次重点围绕“${context.direction_hint}”展开。`
  }
  return sentence
}

/** 选题价值说明的开场与请求细节，镜像 `_request_fit_intro`。 */
function requestFitIntro(route: CatalogRoute, disease: string, context: FormalRenderContext): string {
  const route_label = ROUTE_FAMILY_LABELS[route.route_family] ?? route.route_family
  let opening: string
  if (context.requested_disease !== '') {
    opening = `围绕“${disease}”开展研究时，${route_label}方向有公开数据和成熟研究基础，能够与您提出的研究目标衔接。`
  } else {
    // Same folded guard as professionalFitPrefix: an empty requested disease
    // implies a non-blank department (the candidates guard), so the
    // "当前科室" fallback is dead.
    opening = `如果您尚未限定具体疾病，结合${context.department}方向，建议先从“${disease}”切入；该疾病与${route_label}方向的公开数据和研究基础较匹配。`
  }
  const details: string[] = []
  if (context.department !== '') {
    details.push(`客户来自${context.department}方向`)
  }
  if (context.direction_hint !== '') {
    details.push(`明确希望从“${context.direction_hint}”切入`)
  }
  const score = scoreText(context.customer_message, context.target_if)
  if (score !== '') {
    details.push(`目标为${score}`)
  }
  // Folded upstream guard: formal_only implies a budget (the structured guard
  // returns early otherwise), so the budget detail is always present and the
  // upstream null check and empty-details guard are dead.
  details.push(`预算为${formatG(context.budget_w as number)}万`)
  opening += ` ${details.join('，')}。`
  if (context.has_own_data === false) {
    opening += ' 您暂时没有自有数据，因此可以先从公开数据库开展。'
  } else if (context.has_own_data === true) {
    opening += ' 客户已有自有数据，是否纳入及如何整合需在立项时按实际资料确认。'
  }
  return opening
}

/**
 * Fill `{name}`/`{{name}}` template variables, then reject any placeholder
 * the catalog does not define — mirroring `_render_official_text`.
 */
function renderOfficialText(template: string, disease: string, price: string, context: FormalRenderContext): string {
  const score = scoreText(context.customer_message, context.target_if)
  const values: readonly (readonly [string, string])[] = [
    ['疾病', disease],
    ['研究对象', disease],
    ['科室', context.department !== '' ? context.department : '当前科室'],
    ['研究方向', context.direction_hint !== '' ? context.direction_hint : '当前研究方向'],
    ['目标分值', score !== '' ? score : '当前目标分值'],
    // Folded upstream guards: formal_only implies a budget (the structured
    // guard returns early otherwise) and a non-empty price (the structured
    // budget filter), so the "当前预算"/"当前可匹配报价" fallbacks are dead.
    ['预算', `${formatG(context.budget_w as number)}万`],
    [
      '有无自有数据',
      context.has_own_data === true
        ? '有自有数据'
        : context.has_own_data === false
          ? '无自有数据'
          : '自有数据待确认',
    ],
    ['当前报价', price],
    ['价格', price],
  ]
  let rendered = template.trim()
  for (const [name, value] of values) {
    rendered = rendered.replaceAll(`{{${name}}}`, value).replaceAll(`{${name}}`, value)
  }
  const unresolved = /\{\{?[^{}]+\}?\}/u.exec(rendered)
  if (unresolved !== null) {
    throw new Error(`正式知识卡存在未定义变量：${unresolved[0]}`)
  }
  return sanitizePublicTerms(rendered)
}

/** 清掉面向客户/会员助理不应看到的内部资料库措辞。 */
function sanitizePublicTerms(text: string): string {
  const replacements: readonly (readonly [string, string])[] = [
    ['对标参考：卡片已维护', '对标参考：已收录'],
    ['本卡的核心', '本方案的核心'],
    ['知识卡', '方案资料'],
    ['方案卡', '方案'],
    ['卡片', '方案'],
    ['疾病库', '疾病资料'],
    ['飞书', '官方目录'],
  ]
  let clean = text
  for (const [source, target] of replacements) {
    clean = clean.replaceAll(source, target)
  }
  return clean
}

/** 客户话术最多保留两句话，避免把内部说明直接转发给客户。 */
function compactCustomerCommunication(text: string): string {
  const clean = text.trim().replace(/\s+/gu, ' ')
  if (clean === '') {
    return clean
  }
  const sentences = clean.split(/(?<=[。！？!?])/u).map(item => item.trim()).filter(item => item !== '')
  return sentences.slice(0, 2).join('')
}

/** 只把结构化的特殊条件转成售前动作，不从技术方向泛化推断。 */
function dynamicDataChecks(route: CatalogRoute): string[] {
  const checks: string[] = []
  for (const requirement of route.data_quality_requirements) {
    if (requirement === 'human_data') {
      checks.push('是否有人源数据')
    } else if (requirement === 'high_throughput') {
      checks.push('是否有高通量数据')
    } else if (requirement === 'large_geo_cohort') {
      checks.push('是否有满足样本量要求的大样本 GEO 数据')
    } else if (requirement === 'prognosis_data') {
      checks.push('公开数据是否包含生存、随访或预后信息')
    } else if (requirement === 'multiple_diseases') {
      checks.push('是否同时具备两个疾病或表型的数据')
    } else if (requirement === 'pan_cancer') {
      checks.push('是否有符合泛癌范围的数据')
    } else if (requirement === 'drug_study') {
      checks.push('客户是否有想研究的药物；如未确定，由售前推荐候选药物')
    } else if (requirement.startsWith('manual:')) {
      const raw = requirement.slice('manual:'.length).trim()
      if (raw !== '') {
        checks.push(raw)
      }
    }
  }

  // 网络药理学的必要研究对象属于业务前置条件；只有该方向明确出现时才提醒，
  // 不把“药物”泛化到其他没有此要求的套路。
  if (
    baseRouteFamilies(route).has('network_pharmacology')
    && !checks.some(item => item.includes('药物') || item.includes('方剂'))
  ) {
    checks.push('客户是否有指定药物、方剂或干预对象，以及相关成分和靶点资料是否足够')
  }
  return [...new Set(checks)]
}

/** MVP professional talking point render, mirroring `_render_mvp_talking_point`. */
function renderMvpTalkingPoint(
  route: CatalogRoute,
  disease: string,
  context: MvpRenderContext,
  price: string,
): string {
  return renderMvpTemplate(route.professional_talking_point, disease, context, price)
}

/** Fill MVP `{{...}}` variables; any leftover placeholder blocks customer output. */
function renderMvpTemplate(
  template: string,
  disease: string,
  context: MvpRenderContext,
  price: string,
): string {
  const joined_drug_groups = [context.study_drugs, context.comparison_drugs].filter(item => item !== '').join('、')
  const values: readonly (readonly [string, string])[] = [
    ['{{研究药物}}', context.study_drugs !== '' ? context.study_drugs : '目标药物'],
    ['{{研究药物组}}', joined_drug_groups !== '' ? joined_drug_groups : '目标药物组'],
    ['{{主动对照药物组}}', context.comparison_drugs !== '' ? context.comparison_drugs : '可比对照药物组'],
    ['{{目标不良事件}}', context.target_event !== '' ? context.target_event : disease],
    ['{{目标不良事件或安全性谱}}', context.target_event !== '' ? context.target_event : '完整安全性谱'],
    ['{{重点不良事件}}', context.target_event !== '' ? context.target_event : disease],
    ['{{目标SOC}}', context.target_soc],
    ['{{目标人群或疾病}}', disease],
    ['{{疾病}}', disease],
    ['{{价格}}', price],
  ]
  let rendered = template
  for (const [placeholder, value] of values) {
    rendered = rendered.replaceAll(placeholder, value)
  }
  if (rendered.includes('{{')) {
    throw new Error('MVP 对标话术仍含未填变量，不能对客输出。')
  }
  return rendered
}

/** MVP customer talking point, mirroring `_render_mvp_customer_talking_point`. */
function renderMvpCustomerTalkingPoint(
  route: CatalogRoute,
  disease: string,
  price: string,
  context: MvpRenderContext,
): string {
  const study_drugs = context.study_drugs
  const target_event = context.target_event !== '' ? context.target_event : disease
  const opening = study_drugs !== ''
    ? `可以先围绕“${study_drugs}相关${target_event}”推进。`
    : `可以先围绕“药物相关${target_event}”推进，待具体药物明确后再细化研究对象。`
  const topic_value = renderMvpTemplate(route.topic_value, disease, context, price)
  const lay_talking_point = renderMvpTemplate(route.lay_talking_point, disease, context, price)
  return [opening, topic_value, lay_talking_point].join(' ')
}

/** MVP operator solution, mirroring `_render_mvp_operator_solution`. */
function renderMvpOperatorSolution(
  route: CatalogRoute,
  options: {
    disease: string
    rank: number
    target_if: number | null
    price: string
    context: MvpRenderContext
  },
): string {
  const { disease, rank, target_if, price, context } = options
  const professional = renderMvpTalkingPoint(route, disease, context, price)
  const topic_value = renderMvpTemplate(route.topic_value, disease, context, price)
  const upsell = renderMvpTemplate(route.upsell_guidance, disease, context, price)
  const internal_risk = renderDynamicInternalRisk(route, context, target_if)
  // Folded upstream guards: the MVP admission list requires non-empty
  // score_band and data_type, so both fallbacks are dead in both renders.
  const score_band = route.score_band
  const data_type = route.data_type
  const journal = `对标期刊：*${route.journal}*（IF ${route.impact_factor}）`
  const assurance = route.service_assurance === '是' ? ' | 含陪跑带教' : ''
  return [
    `### 套路${rankLabel(rank)}：${route.method_highlight}（${route.positioning_label}｜所属方向：${route.category1}）`,
    `**档位信息**：${score_band} | 售价${price} | ${route.delivery_cycle}交付 | 数据类型：${data_type}${assurance} | ${journal}`,
    `**选题价值说明**\n${topic_value}`,
    `**专业版·技术路线**\n${professional}\n\n**对标文献依据**：${route.benchmark_title}（PMID：${route.reference_pmid}）\n${route.benchmark_storyline}\n\n**技术亮点**：${route.innovation_notes}`,
    `**通俗版·核心卖点**\n${route.lay_talking_point}`,
    `**客户沟通话术**\n“${renderMvpCustomerTalkingPoint(route, disease, price, context)}”`,
    `**升单引导**\n${upsell}`,
    `**内部风险提示**\n${internal_risk}`,
  ].join('\n\n')
}

/** MVP customer solution without internal risk text, mirroring `_render_mvp_customer_solution`. */
function renderMvpCustomerSolution(
  route: CatalogRoute,
  options: {
    disease: string
    rank: number
    target_if: number | null
    price: string
    context: MvpRenderContext
  },
): string {
  // `target_if` stays in the options type for call-site parity with the
  // operator render; the folded score_band guard was its only use here.
  const { disease, rank, price, context } = options
  const professional = renderMvpTalkingPoint(route, disease, context, price)
  const topic_value = renderMvpTemplate(route.topic_value, disease, context, price)
  const upsell = renderMvpTemplate(route.upsell_guidance, disease, context, price)
  // Same folded admission guards as the operator render: score_band and
  // data_type are both required non-empty by the MVP admission list.
  const score_band = route.score_band
  const data_type = route.data_type
  const journal = `对标期刊：*${route.journal}*（IF ${route.impact_factor}）`
  const assurance = route.service_assurance === '是' ? ' | 含陪跑带教' : ''
  return sanitizePublicTerms([
    `### 方案${rankLabel(rank)}：${route.method_highlight}（${route.positioning_label}｜所属方向：${route.category1}）`,
    `**档位信息**：${score_band} | 售价${price} | ${route.delivery_cycle}交付 | 数据类型：${data_type}${assurance} | ${journal}`,
    `**为什么适合这个需求**\n${topic_value}`,
    `**专业版·研究技术路线**\n${professional}\n\n**对标文献依据**：${route.benchmark_title}（PMID：${route.reference_pmid}）\n${route.benchmark_storyline}\n\n**核心亮点**：${route.innovation_notes}`,
    `**通俗版·核心卖点**\n${route.lay_talking_point}`,
    `**客户沟通话术**\n“${renderMvpCustomerTalkingPoint(route, disease, price, context)}”`,
    `**可升级方向**\n${upsell}`,
    `**可做边界**\n${route.feasibility_boundary}`,
  ].join('\n\n'))
}

/** Price tier selection: the highest listed price within budget, or empty. */
function priceForBudget(price: string, budget_w: number): string {
  // Folded upstream guard: every caller passes a non-null budget (card()
  // branches on `budget_w !== null` before calling; the structured filter
  // runs behind the structured budget guard), so the upstream `None`
  // passthrough is dead.
  const options = priceNumbers(price)
  const eligible = options.filter(value => value <= budget_w)
  if (eligible.length === 0) {
    return ''
  }
  return `${formatG(Math.max(...eligible))}万`
}

/** Budget-to-tier distance: `0` without a budget, infinity when nothing fits. */
function budgetGap(price: string, budget_w: number | null): number {
  if (budget_w === null) {
    return 0
  }
  const options = priceNumbers(price)
  const eligible = options.filter(value => value <= budget_w)
  if (eligible.length === 0) {
    return Number.POSITIVE_INFINITY
  }
  return Math.max(0, budget_w - Math.max(...eligible))
}

/** All numbers embedded in a price text, mirroring the upstream findall regex. */
function priceNumbers(price: string): number[] {
  return [...price.matchAll(/\d+(?:\.\d+)?/gu)].map(match => Number.parseFloat(match[0] as string))
}

/** Source-tied standing notice, mirroring `_notice`. */
function notice(catalog_source: string): string {
  if (catalog_source === 'empty') {
    return '当前目录尚未建立，不能输出正式推荐。'
  }
  if (catalog_source === 'feishu_live') {
    return '结果基于本次在线读取的在售目录；不构成发文、录用或数据一定适配的承诺。'
  }
  return '结果基于当前已同步的在售目录；不构成发文、录用或数据一定适配的承诺。'
}

/** Evidence level ordering: hold < candidate < approved, unknown as hold. */
function evidenceRank(level: string): number {
  if (level === 'hold') return 0
  if (level === 'candidate') return 1
  if (level === 'approved') return 2
  return 0
}

/** Strip separators/punctuation and lowercase, mirroring `_normalized_text` (Unicode \s included). */
function normalizedText(value: string): string {
  return value
    .replace(/[\t\n\v\f\r \u001c-\u001f\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000/／、，,；;：:（）()【】\[\]_-]+/gu, '')
    .toLowerCase()
}

/** Split a multi-disease request value, mirroring `_split_disease_names`. */
function splitDiseaseNames(value: string): string[] {
  const text = value.trim()
  if (text === '') {
    return []
  }
  const parts = text.split(/(?:、|,|，|\/|／|和|及|与|合并)/u)
  return [...new Set(parts.map(part => part.trim()).filter(part => part !== ''))]
}

/** Extract the customer's score expression, mirroring `_score_text`. */
function scoreText(customer_message: string, target_if: number | null): string {
  const match = /(?:目标|想发|发|冲|约)?\s*(\d+(?:\.\d+)?\s*(?:[-~～至到]\s*\d+(?:\.\d+)?)?\s*\+?分(?:档|左右)?)/u.exec(customer_message)
  if (match !== null && match[1] !== undefined) {
    return match[1].replace(/\s+/gu, '')
  }
  return target_if !== null ? `${formatG(target_if)}分` : ''
}

/** From “3-6分”“4分起” style band text, mirroring `_score_range`. */
function scoreRange(value: string, fallback: number | null): readonly [number, number] | null {
  const match = /(\d+(?:\.\d+)?)\s*(?:[-~～至到]\s*(\d+(?:\.\d+)?))?\s*(分起|\+?分|分档|分左右)/u.exec(value)
  if (match !== null) {
    const lower = Number.parseFloat(match[1] as string)
    const upper_text = match[2]
    if (upper_text !== undefined) {
      const upper = Number.parseFloat(upper_text)
      return [Math.min(lower, upper), Math.max(lower, upper)]
    }
    // Folded upstream guard: the third capture group `(分起|\+?分|分档|分左右)`
    // is non-optional in the pattern, so it always participates in a match.
    const marker = match[3] as string
    if (marker.includes('起') || marker.includes('+')) {
      return [lower, Number.POSITIVE_INFINITY]
    }
    return [lower, lower]
  }
  return fallback !== null ? [fallback, fallback] : null
}

/** Rank label: 一/二/三 for the Top3. */
function rankLabel(rank: number): string {
  // Folded upstream fallback: `ranked` is sliced to three, so the upstream
  // `str(rank)` arm for ranks beyond three is dead.
  if (rank === 1) return '一'
  if (rank === 2) return '二'
  return '三'
}

/**
 * Format a number the way Python's `format(value, 'g')` does with its
 * default precision of 6: six significant digits, trailing zeros stripped,
 * scientific notation with a signed two-digit exponent once the decimal
 * exponent leaves the `[-4, 6)` window.
 * @param value - Finite number to format.
 * @returns The `:g`-formatted decimal text.
 */
function formatG(value: number): string {
  if (Number.isNaN(value)) return 'nan'
  if (!Number.isFinite(value)) return value > 0 ? 'inf' : '-inf'
  const negative = value < 0
  const magnitude = Math.abs(value)
  if (magnitude === 0) return '0'
  const rounded = Number(magnitude.toPrecision(6))
  // Folded upstream guard: `Number.toExponential()` always emits an `e±dd`
  // suffix, so the regex always matches and the null fallback is dead.
  const exponent = Number(/e([+-]\d+)$/u.exec(rounded.toExponential())?.[1] as string)
  if (exponent >= 6 || exponent < -4) {
    // Folded upstream guards: `toExponential(5)` always yields a dotted
    // mantissa, and `split("e")` on it always yields a head, so the upstream
    // null/blank checks around the strip are dead.
    const mantissa = (rounded.toExponential(5).split('e')[0] as string)
      .replace(/0+$/u, '')
      .replace(/\.$/u, '')
    const sign = exponent < 0 ? '-' : '+'
    return `${negative ? '-' : ''}${mantissa}e${sign}${String(Math.abs(exponent)).padStart(2, '0')}`
  }
  let text = rounded.toFixed(Math.max(0, 5 - exponent))
  if (text.includes('.')) {
    text = text.replace(/0+$/u, '').replace(/\.$/u, '')
  }
  return `${negative ? '-' : ''}${text}`
}

/** Subset test over string sets. */
function isSubset(superset: ReadonlySet<string>, candidate: ReadonlySet<string>): boolean {
  for (const item of superset) {
    if (!candidate.has(item)) {
      return false
    }
  }
  return true
}

/**
 * Runtime risk reminder for the member assistant, mirroring
 * `_render_dynamic_internal_risk`: structured data checks plus the standing
 * promise boundary, with the customer's target score appending its reminder.
 */
function renderDynamicInternalRisk(
  route: CatalogRoute,
  context: CardRenderContext,
  target_if: number | null = null,
): string {
  const checks = dynamicDataChecks(route)
  const sections: string[] = []
  if (checks.length > 0) {
    sections.push(`**数据核对**\n需联系售前确认：${checks.join('；')}。`)
  }
  let requested_score = target_if
  if ('department' in context) {
    requested_score = context.target_if
  }
  let boundary =
    '客户指定的基因、通路、细胞或药物可以优先关注，但不能保证一定筛选到、一定显著或一定得到阳性结果，最终以实际分析结果为准；如需确认表达和功能，建议增加实验验证。'
  if (requested_score !== null) {
    boundary += ' 目标分数仅作为沟通目标，不构成发表或录用承诺。'
  }
  sections.push(`**承诺边界**\n${boundary}`)
  return sections.join('\n\n')
}
