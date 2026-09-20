/**
 * Behaviour tests for the customer-facing relevance boundary: which products
 * relate to a profile and in which display order, plus the per-product
 * customer sentences. The oracle fixtures pin Python equivalence; these specs
 * pin each rule's own trigger conditions.
 */
import { describe, expect, it } from 'vitest'
import { DISPLAY_ORDER, productRelevanceReason, relevantProductIds } from '../src/index.ts'
import type { ClientProfile } from '../src/types.ts'

/** Builds a profile with the six upstream-required fields plus the overrides under test. */
function profile(overrides: Partial<ClientProfile>): ClientProfile {
  return {
    role: '临床医生',
    disease: '结直肠癌',
    goal: '发文',
    data_situation: '无数据',
    budget: '10W内',
    timeline: '半年内',
    ...overrides,
  }
}

describe('relevantProductIds', () => {
  it('orders the result by DISPLAY_ORDER, which fixes shuobo before xueqiu', () => {
    const ids = relevantProductIds(profile({
      goal: '毕业',
      role: '硕士在读',
      has_degree_delivery: '是',
      learning_preference: '希望自己学习',
      grant_year: '2027',
    }))
    expect(ids).toEqual(['shuobo', 'xueqiu', 'zhuoyue', 'longmen', 'linghang'])
    expect([...DISPLAY_ORDER]).toEqual(['shuobo', 'xueqiu', 'zhuoyue', 'longmen', 'linghang'])
  })

  it('relates xueqiu to the publish, graduation, and promotion goals', () => {
    for (const goal of ['发文', '毕业', '晋升']) {
      expect(relevantProductIds(profile({ goal }))).toContain('xueqiu')
    }
    expect(relevantProductIds(profile({ goal: '学技能' }))).not.toContain('xueqiu')
  })

  it('relates shuobo to student roles with a graduation goal or degree deliverable', () => {
    expect(relevantProductIds(profile({ goal: '毕业', role: '博士在读' }))).toContain('shuobo')
    expect(relevantProductIds(profile({ goal: '发文', role: '硕士在读', has_degree_delivery: '是' }))).toContain('shuobo')
    expect(relevantProductIds(profile({ goal: '毕业', role: '临床医生' }))).not.toContain('shuobo')
    expect(relevantProductIds(profile({ goal: '发文', role: '硕士在读', has_degree_delivery: '否' }))).not.toContain('shuobo')
  })

  it('relates zhuoyue to skill goals and every self-learning preference spelling', () => {
    expect(relevantProductIds(profile({ goal: '学技能' }))).toContain('zhuoyue')
    for (const learningPreference of ['希望自己学习', '希望AI辅助', '希望 AI 辅助']) {
      expect(relevantProductIds(profile({ learning_preference: learningPreference })), learningPreference).toContain('zhuoyue')
    }
    expect(relevantProductIds(profile({}))).not.toContain('zhuoyue')
  })

  it('relates longmen and linghang together to any grant signal', () => {
    const signals: Partial<ClientProfile>[] = [
      { goal: '课题申报' },
      { grant_year: '2027' },
      { grant_type: '省自然' },
      { grant_materials: '已有标书提纲' },
      { grant_support_items: '标书精修' },
      { grant_deadline_days: 45 },
      { has_project: '有' },
    ]
    for (const signal of signals) {
      const ids = relevantProductIds(profile({ ...signal, goal: signal.goal ?? '发文' }))
      expect(ids, JSON.stringify(signal)).toContain('longmen')
      expect(ids, JSON.stringify(signal)).toContain('linghang')
    }
  })

  it('returns an empty result when no relation signal exists', () => {
    expect(relevantProductIds(profile({ goal: '迷茫' }))).toEqual([])
  })

  it('honors an explicit evaluation scope instead of the profile field and filters unknown ids', () => {
    const scoped = profile({ evaluation_products: 'zhuoyue', learning_preference: '希望自己学习' })
    expect(relevantProductIds(scoped, ['xueqiu', '不存在的产品'])).toEqual(['xueqiu'])
    expect(relevantProductIds(scoped, [])).toEqual([])
  })

  it('falls back to the default five-product scope when the profile field names none', () => {
    const ids = relevantProductIds(profile({
      goal: '课题申报',
      evaluation_products: ' 不存在的产品 ,',
    }))
    expect(ids).toEqual(['longmen', 'linghang'])
  })
})

describe('productRelevanceReason', () => {
  it('interpolates the xueqiu sentence from goal, stage, and the stated research problem', () => {
    expect(productRelevanceReason(
      profile({ current_stage: '选题', research_problem: '结直肠癌免疫微环境与预后的公共数据验证' }),
      'xueqiu',
    )).toBe('您当前以发文为目标，处于选题，需要把“结直肠癌免疫微环境与预后的公共数据验证”与公开数据、分析方案和成果推进接起来。')
  })

  it('falls back to placeholder wording for empty goal, stage, or a placeholder problem', () => {
    expect(productRelevanceReason(profile({ goal: '', research_problem: '暂无' }), 'xueqiu')).toBe(
      '您当前以科研推进为目标，处于当前阶段，需要把“具体研究问题尚未明确”与公开数据、分析方案和成果推进接起来。',
    )
  })

  it('keeps the fixed sentence for shuobo', () => {
    expect(productRelevanceReason(profile({ role: '硕士在读' }), 'shuobo')).toBe(
      '您已填写在读及学位论文交付场景，当前需要把毕业节点、课题推进和成果交付放在同一条计划中。',
    )
  })

  it('keeps the fixed sentence for zhuoyue', () => {
    expect(productRelevanceReason(profile({}), 'zhuoyue')).toBe(
      '您表达了学习或自主分析诉求，适合先补齐科研工具、生信分析和图表解读能力。',
    )
  })

  it('keeps the fixed sentence for longmen', () => {
    expect(productRelevanceReason(profile({}), 'longmen')).toBe(
      '您已出现课题申报相关需求，适合通过训练和作业建立可复用的标书设计与写作能力。',
    )
  })

  it('keeps the fixed sentence for linghang', () => {
    expect(productRelevanceReason(profile({}), 'linghang')).toBe(
      '您已出现真实课题申报信号，适合进一步确认申报类型、研究基础和希望专家直接参与的交付内容。',
    )
  })

  it('answers unknown product ids with the generic sentence', () => {
    expect(productRelevanceReason(profile({}), 'xueqiu_tutor')).toBe(
      '本次表单信息与该产品存在关联，可在沟通中进一步确认服务范围。',
    )
  })
})
