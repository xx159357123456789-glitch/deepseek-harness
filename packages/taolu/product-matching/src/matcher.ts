/**
 * The product-matching decision tree, ported 1:1 from
 * `D:\claude\yunying\core\product_matcher.py` (`match_products`).
 *
 * Only business rules decide a recommendation — no language model and no
 * runtime IO. The catalogue compiles in through `./products-data.ts`; the
 * upstream `load_products` YAML loader and its injectable `products`
 * parameter are deliberately not ported, because a compiled-data library has
 * no second catalogue for a caller to supply. Every user-visible string —
 * priorities, reasons, constraint sentences — keeps the upstream Chinese
 * wording character for character.
 *
 * @module
 */

import type { ClientProfile, ProductDefinition, ProductId, ProductMatch } from './types.ts'
import { PRODUCTS } from './products-data.ts'

/** Product ids the decision tree admits into the evaluation scope (upstream `PRODUCT_IDS`). */
export const PRODUCT_IDS: ReadonlySet<string> = new Set([
  'xueqiu',
  'xueqiu_tutor',
  'shuobo',
  'zhuoyue',
  'longmen',
  'linghang',
])

/**
 * Evaluation scope when `evaluation_products` names no valid product
 * (upstream `DEFAULT_EVALUATION_PRODUCTS`): five products, without
 * `xueqiu_tutor`.
 */
export const DEFAULT_EVALUATION_PRODUCTS: ReadonlySet<string> = new Set([
  'xueqiu',
  'shuobo',
  'zhuoyue',
  'longmen',
  'linghang',
])

const STUDENT_ROLES: ReadonlySet<string> = new Set(['硕士在读', '博士在读'])
const EMPTY_FOUNDATION_VALUES: ReadonlySet<string> = new Set(['', '无', '暂无', '不确定', '没有'])
const INSUFFICIENT_LONGMEN_HOURS: ReadonlySet<string> = new Set([
  '少于5小时',
  '少于 5 小时',
  '<5小时',
  '< 5 小时',
])
const TEACHING_TIMELINES: ReadonlySet<string> = new Set(['半年内', '1年内', '1年以上'])
const DIRECT_SERVICE_PREFERENCES: ReadonlySet<string> = new Set(['希望直接做服务', '希望老师陪跑'])
const SCI_STATUS_WITH_PUBLICATION: ReadonlySet<string> = new Set(['是，发表过', '投稿阶段，还未发表'])
const GOAL_ALIASES: Readonly<Record<string, string>> = { 申基金: '课题申报' }

/** Upstream dataclass defaults make absent optional fields `''`; this port normalizes `undefined` the same way. */
function text(value: string | undefined): string {
  return value ?? ''
}

/** Evaluation scope decides which modules run; empty or invalid input falls back to the default five-product scope. */
function selectedProducts(profile: ClientProfile): ReadonlySet<string> {
  const selected = new Set(
    text(profile.evaluation_products)
      .split(',')
      .map(value => value.trim())
      .filter(value => PRODUCT_IDS.has(value)),
  )
  return selected.size > 0 ? selected : DEFAULT_EVALUATION_PRODUCTS
}

/** `linghang` only checks that research foundation was provided, never its scientific quality. */
function foundationAvailable(profile: ClientProfile): boolean {
  if (!EMPTY_FOUNDATION_VALUES.has(text(profile.research_foundation).trim())) return true
  if (SCI_STATUS_WITH_PUBLICATION.has(text(profile.sci_status))) return true
  const clinicalSample = text(profile.clinical_sample)
  if (clinicalSample && clinicalSample !== '无法获取任何临床样本') return true
  if (text(profile.sample_models).trim() !== '') return true
  return !['', '无'].includes(text(profile.experiment_condition))
}

function inStudy(profile: ClientProfile): boolean {
  return STUDENT_ROLES.has(profile.role)
    || text(profile.degree_type).includes('研究生')
    || text(profile.degree_type).includes('博')
}

function wantsLearning(profile: ClientProfile): boolean {
  return text(profile.learning_preference) === '希望自己学习'
}

function wantsDirectService(profile: ClientProfile): boolean {
  return DIRECT_SERVICE_PREFERENCES.has(text(profile.learning_preference))
}

/**
 * The weekly investment is a business admission condition of `longmen`; an
 * empty value only prompts a follow-up question and never stands in for the
 * member's confirmation.
 */
function longmenLearningConstraint(profile: ClientProfile): string {
  const weeklyHours = text(profile.weekly_hours)
  if (INSUFFICIENT_LONGMEN_HOURS.has(weeklyHours)) {
    return '每周可投入时间低于约 5–8 小时，不满足龙门计划的学习投入条件'
  }
  if (!weeklyHours) {
    return '尚未确认每周约 5–8 小时的稳定投入，需先补问并确认'
  }
  return ''
}

/** `zhuoyue`/`longmen` are teaching products; results need at least half a year. */
function teachingTimelineOk(profile: ClientProfile): boolean {
  return TEACHING_TIMELINES.has(profile.timeline)
}

function teachingTimelineConstraint(profile: ClientProfile): string {
  if (teachingTimelineOk(profile)) return ''
  if (profile.timeline === '3个月内') {
    return '教学类产品通常需要半年以上的学习周期，当前期望 3 个月内完成，需调整时间预期'
  }
  return '尚未确认至少半年以上的学习周期，需先补问并确认时间预期'
}

function goalOf(profile: ClientProfile): string {
  return GOAL_ALIASES[profile.goal] ?? profile.goal
}

/** Builds the match from the compiled catalogue entry; upstream reads the same keys from the loaded YAML dict. */
function fromConfig(productId: string, priority: string, reason: string): ProductMatch {
  const product: ProductDefinition = PRODUCTS[productId as ProductId]
  return {
    product_id: productId,
    name: product.name,
    price_text: product.price_text,
    priority,
    reason,
    deliverable: product.deliverable,
    selling_point: product.selling_point,
    constraint: product.constraint,
    capabilities: [...product.capabilities],
  }
}

/** The safe fallback when no product path fits: hand the profile to a human researcher. */
function manualReview(reason: string): ProductMatch {
  return {
    product_id: 'manual_review',
    name: '人工科研评估',
    price_text: '人工确认',
    priority: '主推荐',
    reason,
    deliverable: '由科研老师核对研究基础、服务可行性与后续所需材料',
    selling_point: '避免在信息不足时输出不可靠的产品或研究结论',
    constraint: '',
    capabilities: [],
  }
}

/**
 * Appends the product once, only when the evaluation scope admits it.
 *
 * The upstream `_append` also skips a product already present in `matches`;
 * that condition is unsatisfiable at every upstream call site (each branch
 * appends distinct product ids at most once), so the port drops the dead
 * check while keeping the scope gate, which `match_products` does exercise
 * (the graduation branch offers `xueqiu` without pre-checking its scope).
 */
function append(
  matches: ProductMatch[],
  selected: ReadonlySet<string>,
  productId: string,
  priority: string,
  reason: string,
): void {
  if (!selected.has(productId)) return
  matches.push(fromConfig(productId, priority, reason))
}

/**
 * Returns the primary recommendation and its alternatives for a profile;
 * falls back safely to a manual research review when no path fits.
 *
 * Branch structure, guard order, and every reason/constraint string mirror
 * `match_products` in `core/product_matcher.py`; see the oracle fixture test
 * (`tests/oracle.spec.ts`) that pins this equivalence against the Python
 * implementation field by field.
 *
 * @param profile - The client profile to match against.
 * @returns The matches in upstream output order; empty never happens (the unknown-goal branch always yields the manual review).
 */
export function matchProducts(profile: ClientProfile): readonly ProductMatch[] {
  const selected = selectedProducts(profile)
  const goal = goalOf(profile)
  const foundation = foundationAvailable(profile)
  const studying = inStudy(profile)
  const hasDelivery = profile.has_degree_delivery === '是'
  const matches: ProductMatch[] = []

  if (goal === '毕业') {
    if (studying && hasDelivery && selected.has('shuobo')) {
      append(matches, selected, 'shuobo', '主推荐',
        '会员本人在读且有毕业论文交付，优先匹配覆盖学位论文与小论文的硕博陪跑')
      append(matches, selected, 'xueqiu', '备选',
        '若仅需要单篇公共数据发文成果，可进一步沟通雪球个性化陪跑')
    } else if (selected.has('xueqiu')) {
      append(matches, selected, 'xueqiu', '主推荐',
        '毕业目标未确认学位论文交付范围，先评估单篇成果服务更稳妥')
    } else {
      matches.push(manualReview('毕业交付或可评估产品范围不足，需要人工确认后再推荐'))
    }
  } else if (goal === '发文') {
    if (wantsLearning(profile) && selected.has('zhuoyue')) {
      let learningReason = '目标是学习后自主发文，优先匹配系统化生信能力培养'
      if (!teachingTimelineOk(profile)) {
        learningReason += `；${teachingTimelineConstraint(profile)}`
      }
      append(matches, selected, 'zhuoyue', '主推荐', learningReason)
      append(matches, selected, 'xueqiu', '备选',
        '若后续转为近期直接获得成果，可再评估雪球个性化陪跑')
    } else if (selected.has('xueqiu')) {
      let reason = '目标是发文且希望获得个性化成果服务，优先匹配雪球个性化陪跑'
      if (wantsLearning(profile) && !teachingTimelineOk(profile)) {
        reason += `；${teachingTimelineConstraint(profile)}，暂优先直接成果服务`
      }
      append(matches, selected, 'xueqiu', '主推荐', reason)
      if (studying && hasDelivery) {
        append(matches, selected, 'shuobo', '备选',
          '若发文同时服务于学位论文交付，可进一步评估硕博陪跑')
      }
      if (teachingTimelineOk(profile)) {
        append(matches, selected, 'zhuoyue', '备选',
          '若希望同步沉淀自主分析能力，可选择卓越计划')
      }
    } else if (selected.has('zhuoyue') && teachingTimelineOk(profile)) {
      append(matches, selected, 'zhuoyue', '主推荐',
        '本次未评估雪球，发文需求先以能力培养路径匹配')
    } else if (selected.has('zhuoyue')) {
      matches.push(manualReview(`${teachingTimelineConstraint(profile)}，需人工确认替代路径`))
    } else {
      matches.push(manualReview('发文需求未选择可评估的成果或学习路径，需要人工补问'))
    }
  } else if (goal === '课题申报') {
    const urgentNote = profile.grant_deadline_days != null && profile.grant_deadline_days < 30
      ? '；距离申报不足 1 个月，需加急人工确认'
      : ''
    if (wantsLearning(profile) && selected.has('longmen')) {
      const teachingConstraint = teachingTimelineConstraint(profile)
      const learningConstraint = longmenLearningConstraint(profile)
      if (learningConstraint !== '' && INSUFFICIENT_LONGMEN_HOURS.has(text(profile.weekly_hours))) {
        matches.push(manualReview(`${learningConstraint}，需人工确认替代路径`))
        return matches
      }
      append(matches, selected, 'longmen', '主推荐',
        '希望自己系统学习标书写作并投入作业训练，优先匹配龙门计划'
        + (teachingConstraint === '' ? '' : `；${teachingConstraint}`)
        + (learningConstraint === '' ? '' : `；${learningConstraint}`))
      if (foundation) {
        append(matches, selected, 'linghang', '备选',
          '若转为当年直接申报并需要老师参与设计，可进一步评估领航国自然' + urgentNote)
      }
    } else if ((wantsDirectService(profile) || !wantsLearning(profile)) && foundation && selected.has('linghang')) {
      append(matches, selected, 'linghang', '主推荐',
        '近期有课题申报需求，且已提供研究基础并希望老师直接支持' + urgentNote)
      if (teachingTimelineOk(profile)) {
        append(matches, selected, 'longmen', '备选',
          '若希望在本次申报后沉淀长期标书能力，可选择龙门计划')
      }
    } else if (selected.has('linghang') && !foundation) {
      matches.push(manualReview('领航评估缺少论文、初步数据、临床资源、样本或实验条件等研究基础'))
    } else if (selected.has('longmen') && teachingTimelineOk(profile)) {
      append(matches, selected, 'longmen', '主推荐',
        '以学习标书写作能力为主要诉求，优先匹配龙门计划')
    } else if (selected.has('longmen')) {
      matches.push(manualReview(`${teachingTimelineConstraint(profile)}，需人工确认替代路径`))
    } else {
      matches.push(manualReview('未选择可评估的标书服务路径，需要人工补问'))
    }
  } else if (goal === '学技能') {
    if (selected.has('zhuoyue')) {
      let reason = '目标是学习科研/生信技能，优先匹配卓越计划'
      if (!teachingTimelineOk(profile)) {
        reason += `；${teachingTimelineConstraint(profile)}`
      }
      append(matches, selected, 'zhuoyue', '主推荐', reason)
    } else if (selected.has('longmen')) {
      let reason = '本次评估范围为标书能力培养，优先匹配龙门计划'
      if (!teachingTimelineOk(profile)) {
        reason += `；${teachingTimelineConstraint(profile)}`
      }
      append(matches, selected, 'longmen', '主推荐', reason)
    } else {
      matches.push(manualReview('学习目标与评估范围不匹配，需要人工补问具体学习方向'))
    }
  } else {
    matches.push(manualReview('当前核心目标不够明确，需要人工补问后再进行产品推荐'))
  }

  return matches
}
