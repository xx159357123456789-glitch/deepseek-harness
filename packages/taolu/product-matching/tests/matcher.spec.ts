/**
 * Behaviour tests for the ported decision tree: each spec names the business
 * rule it pins and asserts the user-visible output (priority, reason,
 * constraint, catalogue fields) in full wording, independent of the oracle
 * fixtures. See `tests/oracle.spec.ts` for the field-by-field Python
 * equivalence and `tests/fixtures/oracle/profiles.json` for its inputs.
 */
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_EVALUATION_PRODUCTS,
  FUND_CATEGORIES,
  FUND_PATHS,
  PRODUCTS,
  fundPath,
  matchProducts,
} from '../src/index.ts'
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

describe('matchProducts: graduation branch', () => {
  it('matches in-study members with a degree deliverable to shuobo primary and xueqiu alternative', () => {
    const matches = matchProducts(profile({
      goal: '毕业',
      role: '硕士在读',
      has_degree_delivery: '是',
      timeline: '1年内',
    }))
    expect(matches.map(match => [match.product_id, match.priority])).toEqual([
      ['shuobo', '主推荐'],
      ['xueqiu', '备选'],
    ])
    expect(matches[0]!.reason).toBe('会员本人在读且有毕业论文交付，优先匹配覆盖学位论文与小论文的硕博陪跑')
    expect(matches[1]!.reason).toBe('若仅需要单篇公共数据发文成果，可进一步沟通雪球个性化陪跑')
    expect(matches[0]!.price_text).toBe('待业务确认')
  })

  it('drops the xueqiu alternative when the evaluation scope excludes it', () => {
    const matches = matchProducts(profile({
      goal: '毕业',
      role: '硕士在读',
      has_degree_delivery: '是',
      evaluation_products: 'shuobo',
    }))
    expect(matches.map(match => match.product_id)).toEqual(['shuobo'])
  })

  it('falls back to the default five-product scope when evaluation_products names only unknown ids', () => {
    const matches = matchProducts(profile({
      goal: '毕业',
      role: '硕士在读',
      has_degree_delivery: '是',
      evaluation_products: ' 不存在的产品 ,',
    }))
    expect(matches.map(match => match.product_id)).toEqual(['shuobo', 'xueqiu'])
  })

  it('recommends xueqiu primary when the member is not in study, even with a degree deliverable', () => {
    const matches = matchProducts(profile({ goal: '毕业', role: '临床医生', has_degree_delivery: '是' }))
    expect(matches.map(match => [match.product_id, match.priority])).toEqual([['xueqiu', '主推荐']])
    expect(matches[0]!.reason).toBe('毕业目标未确认学位论文交付范围，先评估单篇成果服务更稳妥')
  })

  it('recommends xueqiu primary when no degree deliverable exists', () => {
    const matches = matchProducts(profile({ goal: '毕业', role: '硕士在读', has_degree_delivery: '否' }))
    expect(matches.map(match => match.product_id)).toEqual(['xueqiu'])
  })

  it('hands over to manual review when the scope admits no graduation product', () => {
    const matches = matchProducts(profile({
      goal: '毕业',
      has_degree_delivery: '否',
      evaluation_products: 'shuobo,zhuoyue',
    }))
    expect(matches).toHaveLength(1)
    expect(matches[0]!.product_id).toBe('manual_review')
    expect(matches[0]!.reason).toBe('毕业交付或可评估产品范围不足，需要人工确认后再推荐')
  })
})

describe('matchProducts: publish branch', () => {
  it('matches self-learners to zhuoyue primary without a constraint note on a half-year timeline', () => {
    const matches = matchProducts(profile({ learning_preference: '希望自己学习' }))
    expect(matches.map(match => [match.product_id, match.priority])).toEqual([
      ['zhuoyue', '主推荐'],
      ['xueqiu', '备选'],
    ])
    expect(matches[0]!.reason).toBe('目标是学习后自主发文，优先匹配系统化生信能力培养')
  })

  it('appends the teaching-cycle note when a self-learner expects results within three months', () => {
    const matches = matchProducts(profile({
      learning_preference: '希望自己学习',
      timeline: '3个月内',
    }))
    expect(matches[0]!.reason).toBe(
      '目标是学习后自主发文，优先匹配系统化生信能力培养'
      + '；教学类产品通常需要半年以上的学习周期，当前期望 3 个月内完成，需调整时间预期',
    )
  })

  it('serves direct-service members through xueqiu with a zhuoyue alternative on a teaching timeline', () => {
    const matches = matchProducts(profile({ learning_preference: '希望直接做服务', timeline: '1年以上' }))
    expect(matches.map(match => [match.product_id, match.priority])).toEqual([
      ['xueqiu', '主推荐'],
      ['zhuoyue', '备选'],
    ])
    expect(matches[0]!.reason).toBe('目标是发文且希望获得个性化成果服务，优先匹配雪球个性化陪跑')
  })

  it('defers to direct-result service with the timeline note when a self-learner is scoped to xueqiu only', () => {
    const matches = matchProducts(profile({
      learning_preference: '希望自己学习',
      timeline: '3个月内',
      evaluation_products: 'xueqiu',
    }))
    expect(matches.map(match => match.product_id)).toEqual(['xueqiu'])
    expect(matches[0]!.reason).toBe(
      '目标是发文且希望获得个性化成果服务，优先匹配雪球个性化陪跑'
      + '；教学类产品通常需要半年以上的学习周期，当前期望 3 个月内完成，需调整时间预期，暂优先直接成果服务',
    )
  })

  it('adds the shuobo alternative for an in-study member with a degree deliverable', () => {
    const matches = matchProducts(profile({
      role: '硕士在读',
      has_degree_delivery: '是',
      learning_preference: '希望老师陪跑',
      timeline: '半年内',
    }))
    expect(matches.map(match => match.product_id)).toEqual(['xueqiu', 'shuobo', 'zhuoyue'])
    expect(matches[1]!.reason).toBe('若发文同时服务于学位论文交付，可进一步评估硕博陪跑')
    expect(matches[2]!.reason).toBe('若希望同步沉淀自主分析能力，可选择卓越计划')
  })

  it('hands over to manual review when only zhuoyue is in scope and the timeline is too short', () => {
    const matches = matchProducts(profile({
      learning_preference: '希望老师陪跑',
      timeline: '3个月内',
      evaluation_products: 'zhuoyue',
    }))
    expect(matches).toHaveLength(1)
    expect(matches[0]!.product_id).toBe('manual_review')
    expect(matches[0]!.reason).toBe(
      '教学类产品通常需要半年以上的学习周期，当前期望 3 个月内完成，需调整时间预期，需人工确认替代路径',
    )
  })
})

describe('matchProducts: grant branch', () => {
  it('stops at manual review when the longmen learning investment is insufficient', () => {
    const matches = matchProducts(profile({
      goal: '课题申报',
      learning_preference: '希望自己学习',
      weekly_hours: '少于5小时',
      timeline: '1年内',
    }))
    expect(matches).toHaveLength(1)
    expect(matches[0]!.product_id).toBe('manual_review')
    expect(matches[0]!.reason).toBe('每周可投入时间低于约 5–8 小时，不满足龙门计划的学习投入条件，需人工确认替代路径')
  })

  it('keeps longmen with the follow-up note when the weekly investment is unconfirmed and no foundation exists', () => {
    const matches = matchProducts(profile({
      goal: '课题申报',
      role: '博士在读',
      learning_preference: '希望自己学习',
      weekly_hours: '',
      timeline: '3个月内',
    }))
    expect(matches.map(match => match.product_id)).toEqual(['longmen'])
    expect(matches[0]!.reason).toBe(
      '希望自己系统学习标书写作并投入作业训练，优先匹配龙门计划'
      + '；教学类产品通常需要半年以上的学习周期，当前期望 3 个月内完成，需调整时间预期'
      + '；尚未确认每周约 5–8 小时的稳定投入，需先补问并确认',
    )
  })

  it('offers linghang as an alternative once any research-foundation signal exists', () => {
    const matches = matchProducts(profile({
      goal: '课题申报',
      role: '硕士在读',
      learning_preference: '希望自己学习',
      weekly_hours: '6-8小时',
      research_foundation: '已发表1篇SCI论文，并有初步测序数据',
      timeline: '半年内',
    }))
    expect(matches.map(match => [match.product_id, match.priority])).toEqual([
      ['longmen', '主推荐'],
      ['linghang', '备选'],
    ])
    expect(matches[0]!.reason).toBe('希望自己系统学习标书写作并投入作业训练，优先匹配龙门计划')
    expect(matches[1]!.reason).toBe('若转为当年直接申报并需要老师参与设计，可进一步评估领航国自然')
  })

  it('recognizes every research-foundation signal the upstream rule admits', () => {
    const foundations: Partial<ClientProfile>[] = [
      { sci_status: '是，发表过' },
      { clinical_sample: '有门诊随访队列' },
      { sample_models: '人源肿瘤移植瘤模型（PDX）' },
      { experiment_condition: '有细胞培养与实验台条件' },
    ]
    for (const foundation of foundations) {
      const matches = matchProducts(profile({
        goal: '课题申报',
        learning_preference: '希望 AI 辅助',
        research_foundation: '   ',
        timeline: '半年内',
        ...foundation,
      }))
      expect(matches.map(match => match.product_id), JSON.stringify(foundation)).toContain('linghang')
    }
  })

  it('excludes the unusable clinical-sample answer from the foundation signals', () => {
    const matches = matchProducts(profile({
      goal: '课题申报',
      learning_preference: '希望AI辅助',
      research_foundation: '',
      clinical_sample: '无法获取任何临床样本',
      evaluation_products: 'linghang',
      timeline: '1年内',
    }))
    expect(matches).toHaveLength(1)
    expect(matches[0]!.product_id).toBe('manual_review')
    expect(matches[0]!.reason).toBe('领航评估缺少论文、初步数据、临床资源、样本或实验条件等研究基础')
  })

  it('matches direct-service members with foundation to linghang primary and appends the urgent note under 30 days', () => {
    const matches = matchProducts(profile({
      goal: '课题申报',
      learning_preference: '希望直接做服务',
      research_foundation: '已有临床样本队列',
      grant_deadline_days: 15,
      timeline: '半年内',
    }))
    expect(matches.map(match => match.product_id)).toEqual(['linghang', 'longmen'])
    expect(matches[0]!.reason).toBe('近期有课题申报需求，且已提供研究基础并希望老师直接支持；距离申报不足 1 个月，需加急人工确认')
    expect(matches[1]!.reason).toBe('若希望在本次申报后沉淀长期标书能力，可选择龙门计划')
  })

  it('does not append the urgent note at 30 days or more', () => {
    const matches = matchProducts(profile({
      goal: '课题申报',
      learning_preference: '希望直接做服务',
      research_foundation: '已有临床样本队列',
      grant_deadline_days: 30,
      timeline: '半年内',
    }))
    expect(matches[0]!.reason).toBe('近期有课题申报需求，且已提供研究基础并希望老师直接支持')
  })

  it('hands over to manual review when the scope admits no proposal-writing path', () => {
    const matches = matchProducts(profile({
      goal: '课题申报',
      learning_preference: '希望自己学习',
      research_foundation: '已发表1篇SCI论文',
      evaluation_products: 'xueqiu',
    }))
    expect(matches).toHaveLength(1)
    expect(matches[0]!.product_id).toBe('manual_review')
    expect(matches[0]!.reason).toBe('未选择可评估的标书服务路径，需要人工补问')
  })
})

describe('matchProducts: skill branch and goal normalization', () => {
  it('matches skill goals to zhuoyue primary', () => {
    const matches = matchProducts(profile({ goal: '学技能' }))
    expect(matches.map(match => [match.product_id, match.priority])).toEqual([['zhuoyue', '主推荐']])
    expect(matches[0]!.reason).toBe('目标是学习科研/生信技能，优先匹配卓越计划')
  })

  it('matches skill goals to longmen with the teaching-cycle note when scoped to it on a short timeline', () => {
    const matches = matchProducts(profile({ goal: '学技能', evaluation_products: 'longmen', timeline: '3个月内' }))
    expect(matches.map(match => match.product_id)).toEqual(['longmen'])
    expect(matches[0]!.reason).toBe(
      '本次评估范围为标书能力培养，优先匹配龙门计划'
      + '；教学类产品通常需要半年以上的学习周期，当前期望 3 个月内完成，需调整时间预期',
    )
  })

  it('hands over to manual review when the scope fits no skill product', () => {
    const matches = matchProducts(profile({ goal: '学技能', evaluation_products: 'xueqiu' }))
    expect(matches[0]!.product_id).toBe('manual_review')
    expect(matches[0]!.reason).toBe('学习目标与评估范围不匹配，需要人工补问具体学习方向')
  })

  it('normalizes the grant-application alias to the grant branch', () => {
    const matches = matchProducts(profile({
      goal: '申基金',
      learning_preference: '希望老师陪跑',
      research_foundation: '已主持院校级课题',
      timeline: '半年内',
    }))
    expect(matches.map(match => match.product_id)).toEqual(['linghang', 'longmen'])
  })

  it('hands unclear goals over to manual research review', () => {
    const matches = matchProducts(profile({ goal: '迷茫' }))
    expect(matches).toHaveLength(1)
    expect(matches[0]).toEqual({
      product_id: 'manual_review',
      name: '人工科研评估',
      price_text: '人工确认',
      priority: '主推荐',
      reason: '当前核心目标不够明确，需要人工补问后再进行产品推荐',
      deliverable: '由科研老师核对研究基础、服务可行性与后续所需材料',
      selling_point: '避免在信息不足时输出不可靠的产品或研究结论',
      constraint: '',
      capabilities: [],
    })
  })
})

describe('matchProducts: compiled catalogue surface', () => {
  it('carries every catalogue product id, with xueqiu_tutor never matched by a branch', () => {
    expect(Object.keys(PRODUCTS).sort()).toEqual([
      'linghang',
      'longmen',
      'shuobo',
      'xueqiu',
      'xueqiu_tutor',
      'zhuoyue',
    ])
    const everyMatch = [
      '毕业',
      '发文',
      '课题申报',
      '学技能',
      '迷茫',
    ].flatMap(goal => matchProducts(profile({ goal, learning_preference: '希望自己学习', weekly_hours: '8小时' })))
    expect(everyMatch.map(match => match.product_id)).not.toContain('xueqiu_tutor')
  })

  it('exposes the default evaluation scope without xueqiu_tutor', () => {
    expect([...DEFAULT_EVALUATION_PRODUCTS].sort()).toEqual([
      'linghang',
      'longmen',
      'shuobo',
      'xueqiu',
      'zhuoyue',
    ])
  })
})

describe('fundPath: role-based application paths', () => {
  it('returns the declared path for each role that has one', () => {
    expect(fundPath(profile({ role: '硕士在读' })).map(category => category.id)).toEqual(['xiaoyuan', 'sheng'])
    expect(fundPath(profile({ role: '博士在读' })).map(category => category.id)).toEqual(['xiaoyuan', 'sheng', 'qingnian'])
    expect(fundPath(profile({ role: '临床医生' })).map(category => category.id)).toEqual(['sheng', 'qingnian', 'mianshang'])
    expect(fundPath(profile({ role: '在校老师' })).map(category => category.id)).toEqual(['sheng', 'qingnian', 'mianshang'])
    expect(fundPath(profile({ role: '其他' })).map(category => category.id)).toEqual(['sheng', 'qingnian', 'mianshang'])
  })

  it('falls back to the 其他 path for an unknown role', () => {
    expect(fundPath(profile({ role: '医生' })).map(category => category.id)).toEqual(['sheng', 'qingnian', 'mianshang'])
  })

  it('returns full category records with the verbatim eligibility conditions', () => {
    const [qingnian] = fundPath(profile({ role: '博士在读' })).filter(category => category.id === 'qingnian')
    expect(qingnian).toBe(FUND_CATEGORIES.qingnian)
    expect(qingnian!.conditions).toEqual([
      '男性申请人当年1月1日未满35周岁，女性未满38周岁（以官方当年通告为准）',
      '具有博士学位，或中级及以上职称',
      '未主持过国家级项目',
    ])
  })

  it('keeps every path id pointing at a compiled category and keeps the declared diqu category', () => {
    const pathIds = new Set(Object.values(FUND_PATHS).flat())
    expect(FUND_CATEGORIES.diqu).toBeDefined()
    for (const pathId of pathIds) {
      expect(FUND_CATEGORIES[pathId], `path id ${pathId} must name a compiled category`).toBeDefined()
    }
  })
})
