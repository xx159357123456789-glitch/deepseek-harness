/**
 * Client-profile and product-match types of the product-matching port.
 *
 * Ported 1:1 from two read-only upstream sources: `ClientProfile` in
 * `D:\claude\yunying\core\report.py` and `ProductMatch` in
 * `D:\claude\yunying\core\product_matcher.py`. Property names keep the source
 * snake_case, because the profile fields key the upstream decision tree and
 * its fixture data verbatim. Business strings — role names, department names,
 * enumerated answer values — are data, not UI copy, and keep the upstream
 * Chinese wording.
 *
 * @module
 */

/**
 * The client profile that pre-sales operators or members fill in — tag-like,
 * de-identified answers.
 *
 * The upstream `@dataclass(frozen=True)` declares six required fields and
 * gives every later field a default, so this port declares the first six as
 * required and all later fields as optional: an absent optional field means
 * the upstream default (`''`, or `null` for `grant_deadline_days`), not
 * "unknown". The first six fields keep their upstream V1 order for
 * construction-site compatibility; the profile grew from V1's six-required/
 * two-optional shape to six required plus forty optional fields by V3.
 */
export interface ClientProfile {
  /** Required. Role: values such as `临床医生`, `在校老师`, `硕士在读`, `博士在读`, `其他`. */
  readonly role: string
  /** Required. Disease under study, in Chinese. */
  readonly disease: string
  /** Required. Core goal: values such as `发文`, `毕业`, `晋升`, `课题申报`, `学技能`, `迷茫`. */
  readonly goal: string
  /** Required. Data situation: values such as `有测序数据`, `有临床数据`, `无数据`. */
  readonly data_situation: string
  /** Required. Budget range. */
  readonly budget: string
  /** Required. Timeline milestone. */
  readonly timeline: string
  /** Experiment conditions available to the customer. */
  readonly experiment_condition?: string
  /** Product the customer already leans toward. */
  readonly product_preference?: string
  /** Degree type. */
  readonly degree_type?: string
  /** Institution type. */
  readonly institution_type?: string
  /** Hospital tier: values such as `三甲`, `三乙`, `二甲`, `其他`. */
  readonly hospital_level?: string
  /** Department, free text. */
  readonly department?: string
  /** Professional title. */
  readonly professional_title?: string
  /** Research field. */
  readonly research_field?: string
  /** Target SCI impact factor. */
  readonly sci_if?: string
  /** SCI publishing experience. */
  readonly sci_status?: string
  /** Whether the customer holds a project: `有`/`无`. */
  readonly has_project?: string
  /** Current stage: values such as `选题`, `数据收集`, `分析中`, `写作中`, `投稿中`. */
  readonly current_stage?: string
  /** Proposal (开题) status. */
  readonly proposal_status?: string
  /** Graduation requirement. */
  readonly graduation_requirement?: string
  /** How clinical samples can be obtained. */
  readonly clinical_sample?: string
  /** Bioinformatics background. */
  readonly bioinfo_basis?: string
  /**
   * Current difficulties, comma-separated multi-select, such as
   * `不会选题,不会统计分析,不会写作,没时间,没经费,不知如何开始`.
   */
  readonly difficulties?: string
  /** Sample-model conditions, comma-separated multi-select. */
  readonly sample_models?: string
  /** Funding source for experiments. */
  readonly funding_source?: string
  /** Weekly study hours the customer can invest. */
  readonly weekly_hours?: string
  /** Whether the customer studies full time (脱产情况). */
  readonly full_time_status?: string
  /** Learning preference: values such as `自己学习`, `AI辅助`, `老师陪跑`, `直接服务`. */
  readonly learning_preference?: string
  /**
   * Which evaluation products to run, comma-separated product ids. Upstream
   * treats an empty value as "run the default five"; the range only decides
   * which modules run, never the recommendation conclusion itself.
   */
  readonly evaluation_products?: string
  /** Whether a thesis or degree deliverable exists: `是`/`否`. */
  readonly has_degree_delivery?: string
  /** Research problem; usable by `linghang`/`longmen` and not required to equal `disease`. */
  readonly research_problem?: string
  /** Research foundation: papers, preliminary data, clinical resources, samples, experiment conditions. */
  readonly research_foundation?: string
  /** Hypothesis state: values such as `已有明确假说`, `有初步想法`, `暂无假说`. */
  readonly hypothesis_status?: string
  /** Hypothesis text, verbatim from the member or mentor; never generated or completed by the AI. */
  readonly hypothesis_text?: string
  /** Year the customer plans to apply for a grant. */
  readonly grant_year?: string
  /** Grant type; the exact proposal type is confirmed by pre-sales review. */
  readonly grant_type?: string
  /** Days until the grant deadline, when known. Upstream default: `null`. */
  readonly grant_deadline_days?: number | null
  /** Grant materials in hand: outline, draft, review comments, prior papers or data. */
  readonly grant_materials?: string
  /** Requested support deliverables, comma-separated. */
  readonly grant_support_items?: string
  /** Network-research type; kept for historical explicit calls, while the web form normalizes to the network category. */
  readonly network_research_type?: string
  /** Chinese medicines or formulas, possibly several. */
  readonly chinese_medicines?: string
  /** Western drugs, possibly several. */
  readonly western_drugs?: string
  /** Toxicants or environmental pollutants, possibly several. */
  readonly toxicants?: string
  /**
   * Compound molecular weight; kept for historical calls. The form does not
   * collect it and reports must not auto-conclude from it.
   */
  readonly compound_molecular_weight?: string
  /** Master/PhD companion track: experiments the customer plans to run, comma-separated. */
  readonly planned_experiments?: string
  /** Snowball or public-data screening routes chosen this time, comma-separated; empty falls back to the historical full screening. */
  readonly snowball_routes?: string
}

/**
 * One product match the upstream decision tree returns for a profile.
 *
 * Ported 1:1 from the `@dataclass ProductMatch` in
 * `D:\claude\yunying\core\product_matcher.py`. The upstream class is mutable
 * and declares defaults for the last two fields, so those two stay optional
 * here and the members stay writable.
 */
export interface ProductMatch {
  /** Matched product id, one of the six upstream ids (`xueqiu`, `xueqiu_tutor`, `shuobo`,
   * `zhuoyue`, `longmen`, `linghang`) or `manual_review`. */
  product_id: string
  /** Display name of the matched product. */
  name: string
  /** Price text as quoted to the member. */
  price_text: string
  /** Priority label used to order recommendations. */
  priority: string
  /** Why the product matches this profile. */
  reason: string
  /** Deliverable the product promises. */
  deliverable: string
  /** Selling point shown with the recommendation. */
  selling_point: string
  /** Admission or fit constraint, when the product has one. Upstream default: `''`. */
  constraint?: string
  /** Capability tags of the product. Upstream default: empty. */
  capabilities?: readonly string[]
}

/** Every product id the upstream catalogue declares. */
export type ProductId = 'xueqiu' | 'xueqiu_tutor' | 'shuobo' | 'zhuoyue' | 'longmen' | 'linghang'

/**
 * One catalogue entry of `D:\claude\yunying\config\products.yaml`.
 *
 * Property names keep the source YAML keys verbatim; business strings — names,
 * quotations, constraints, customer copy — carry the upstream Chinese wording.
 * `xueqiu_tutor` omits the four `customer_*` keys upstream, so they stay
 * optional here; every other key is present on all six entries.
 */
export interface ProductDefinition {
  /** Product id, one of {@link ProductId}. */
  readonly id: string
  /** Display name, such as `雪球个性化陪跑`. */
  readonly name: string
  /** Business category, such as `成果陪跑`. */
  readonly category: string
  /** Capability tags, such as `[陪跑型, 服务型]`. */
  readonly capabilities: readonly string[]
  /** Quotation text shown to the member; the business owner owns updates. */
  readonly price_text: string
  /** Minimum price in 万元, as a number for sorting only. */
  readonly price_min_wan: number
  /** Who the product fits. */
  readonly fit: string
  /** Roles the product serves, such as `[临床医生, 在校老师]`. */
  readonly audience: readonly string[]
  /** Deliverable the product promises. */
  readonly deliverable: string
  /** Selling point shown with the product. */
  readonly selling_point: string
  /** Admission or scope constraint the report must echo. */
  readonly constraint: string
  /** Customer-facing one-line summary of the product. */
  readonly customer_what?: string
  /** Customer-facing description of what the service does. */
  readonly customer_can_do?: string
  /** Customer-facing pain point the service resolves. */
  readonly customer_pain?: string
  /** Customer-facing outcome the service produces. */
  readonly customer_result?: string
}

/** Every fund category id the upstream `fund_rules.yaml` declares. */
export type FundCategoryId = 'qingnian' | 'mianshang' | 'diqu' | 'sheng' | 'xiaoyuan'

/**
 * One fund category of `D:\claude\yunying\config\fund_rules.yaml`.
 *
 * The conditions state eligibility facts that the form does not collect
 * (age, title); a report consuming a category must echo `conditions` verbatim
 * and let the operator and customer confirm them.
 */
export interface FundCategory {
  /** Category id, such as `qingnian`. */
  readonly id: string
  /** Display name, such as `国家自然科学基金青年科学基金项目`. */
  readonly name: string
  /** Funding level: `国家级`, `省部级`, or `院校级`. */
  readonly level: string
  /** Why this category fits a career stage. */
  readonly fit_text: string
  /** Eligibility conditions, echoed verbatim for manual confirmation. */
  readonly conditions: readonly string[]
  /** Roles the category suggests itself for. */
  readonly suggest_when: readonly string[]
}
