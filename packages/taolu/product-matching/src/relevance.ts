/**
 * The customer-facing product relevance boundary, ported 1:1 from
 * `D:\claude\yunying\core\product_relevance.py`.
 *
 * Whether a product joins the evaluation and whether it appears in the
 * customer report are two different questions: the evaluation scope covers
 * products by default to discover potential paths, while the customer report
 * shows only the products with a clear relation to the current goal, stage,
 * and filled-in conditions. The functions here make that deterministic
 * business judgment only — no language model, and no ordering: ordering stays
 * with `match_products` for internal compatibility, and new reports consume
 * the relevant-id set from this module.
 *
 * @module
 */

import type { ClientProfile } from './types.ts'
import { DEFAULT_EVALUATION_PRODUCTS, PRODUCT_IDS } from './matcher.ts'

/** Display order of the five customer-visible products (no `xueqiu_tutor`); fixes {@link relevantProductIds} output order. */
export const DISPLAY_ORDER = ['shuobo', 'xueqiu', 'zhuoyue', 'longmen', 'linghang'] as const

/** Learning preferences that signal a self-learning intent. */
const LEARNING_PREFERENCES: ReadonlySet<string> = new Set(['希望自己学习', '希望AI辅助', '希望 AI 辅助'])

/** Natural-language placeholder values meaning "no concrete research problem yet". */
const PLACEHOLDER_PROBLEMS: ReadonlySet<string> = new Set(['无', '暂无', '未明确', '暂时没有'])

/** Upstream dataclass defaults make absent optional fields `''`; this port normalizes `undefined` the same way. */
function text(value: string | undefined): string {
  return value ?? ''
}

/**
 * One customer-facing sentence explaining why a product card relates to this
 * profile.
 *
 * This is not a ranking argument and not an admission conclusion; it only
 * explains why the product sits in its solution layer this time. The concrete
 * service scope remains a matter of the product knowledge base and human
 * confirmation. Unknown product ids get the generic last sentence.
 *
 * @param profile - The client profile the card is rendered for.
 * @param productId - The product the sentence describes.
 * @returns The relation sentence in upstream Chinese wording.
 */
export function productRelevanceReason(profile: ClientProfile, productId: string): string {
  const problem = text(profile.research_problem).trim()
  const problemText = problem !== '' && !PLACEHOLDER_PROBLEMS.has(problem)
    ? problem
    : '具体研究问题尚未明确'
  if (productId === 'xueqiu') {
    return `您当前以${profile.goal || '科研推进'}为目标，处于${profile.current_stage || '当前阶段'}，需要把“${problemText}”与公开数据、分析方案和成果推进接起来。`
  }
  if (productId === 'shuobo') {
    return '您已填写在读及学位论文交付场景，当前需要把毕业节点、课题推进和成果交付放在同一条计划中。'
  }
  if (productId === 'zhuoyue') {
    return '您表达了学习或自主分析诉求，适合先补齐科研工具、生信分析和图表解读能力。'
  }
  if (productId === 'longmen') {
    return '您已出现课题申报相关需求，适合通过训练和作业建立可复用的标书设计与写作能力。'
  }
  if (productId === 'linghang') {
    return '您已出现真实课题申报信号，适合进一步确认申报类型、研究基础和希望专家直接参与的交付内容。'
  }
  return '本次表单信息与该产品存在关联，可在沟通中进一步确认服务范围。'
}

/** Resolves the admitted evaluation scope: an explicit list wins (filtered to known ids), else the profile field, else the default five. */
function selectedIdsOf(profile: ClientProfile, selected?: Iterable<string>): ReadonlySet<string> {
  if (selected !== undefined) {
    return new Set([...selected].filter(item => PRODUCT_IDS.has(item)))
  }
  const raw = new Set(
    text(profile.evaluation_products)
      .split(',')
      .map(item => item.trim())
      .filter(item => PRODUCT_IDS.has(item)),
  )
  return raw.size > 0 ? raw : new Set(DEFAULT_EVALUATION_PRODUCTS)
}

function hasDegreeDelivery(profile: ClientProfile): boolean {
  return profile.has_degree_delivery === '是'
}

/** Whether the form carries enough grant-related signal to show the proposal-writing paths. */
function hasGrantSignal(profile: ClientProfile): boolean {
  return profile.goal === '课题申报'
    || text(profile.grant_year) !== ''
    || text(profile.grant_type) !== ''
    || text(profile.grant_materials) !== ''
    || text(profile.grant_support_items) !== ''
    || profile.grant_deadline_days != null
    || profile.has_project === '有'
}

/**
 * Returns the product ids the customer report should show, without priority
 * judgment.
 *
 * Each rule answers only "does this situation relate to the product", never
 * "which product comes first". With no clear relation the result is empty, so
 * the report can say that more information is needed instead of forcing
 * products in.
 *
 * @param profile - The client profile to judge.
 * @param selected - Optional explicit evaluation scope; when omitted, the profile's
 * `evaluation_products` field decides, falling back to the default five-product scope.
 * @returns Related product ids in {@link DISPLAY_ORDER}.
 */
export function relevantProductIds(
  profile: ClientProfile,
  selected?: Iterable<string>,
): readonly string[] {
  const selectedIds = selectedIdsOf(profile, selected)
  const relevant = new Set<string>()

  if ((profile.goal === '发文' || profile.goal === '毕业' || profile.goal === '晋升') && selectedIds.has('xueqiu')) {
    relevant.add('xueqiu')
  }

  if (
    (profile.goal === '毕业' || hasDegreeDelivery(profile))
    && (profile.role === '硕士在读' || profile.role === '博士在读')
    && selectedIds.has('shuobo')
  ) {
    relevant.add('shuobo')
  }

  if (
    (profile.goal === '学技能' || LEARNING_PREFERENCES.has(text(profile.learning_preference)))
    && selectedIds.has('zhuoyue')
  ) {
    relevant.add('zhuoyue')
  }

  if (hasGrantSignal(profile)) {
    if (selectedIds.has('longmen')) {
      relevant.add('longmen')
    }
    if (selectedIds.has('linghang')) {
      relevant.add('linghang')
    }
  }

  return DISPLAY_ORDER.filter(productId => relevant.has(productId))
}
