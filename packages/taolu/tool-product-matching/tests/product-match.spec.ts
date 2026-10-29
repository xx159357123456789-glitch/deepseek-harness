/**
 * Library alignment and input-schema behavior.
 *
 * The sampled profiles come from `@deepseek-ai/dsh-product-matching`'s oracle
 * fixture (`tests/fixtures/oracle/profiles.json`) — the same file the
 * library's own oracle spec replays against the Python implementation — so
 * this package keeps no second copy to drift. For every sampled profile the
 * tool's result must equal the library's own `matchProducts` and `fundPath`
 * output field by field: the tool relays, it never rewrites. The schema cases
 * pin which profiles reach the decision tree at all.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fundPath, matchProducts } from '@deepseek-ai/dsh-product-matching'
import type { ClientProfile } from '@deepseek-ai/dsh-product-matching'
import { TAOLU_PRODUCT_MATCH_META_VERSION, TAOLU_PRODUCT_MATCH_TOOL_NAME } from '../src/constants.ts'
import { runProductMatch } from '../src/tool.ts'
import { profileSchema, resultMetaSchema, WIRE_BOUNDS } from '../src/wire.ts'

interface ProfileFixture {
  readonly id: string
  readonly profile: ClientProfile
}

const { profiles } = JSON.parse(
  readFileSync(new URL('../../product-matching/tests/fixtures/oracle/profiles.json', import.meta.url), 'utf8'),
) as { profiles: readonly ProfileFixture[] }
const fixtureById = new Map(profiles.map(fixture => [fixture.id, fixture]))

/**
 * The sampled fixture ids and the status the tree reaches for each: one or
 * more per decision-tree branch family — graduation, publish, grant (learning
 * and direct-service), skill, the goal alias, the unknown-goal fallback, and
 * the scoped-evaluation variants that end in the manual review.
 */
const SAMPLE: readonly (readonly [string, 'matched' | 'manual_review'])[] = [
  ['graduation-master-delivery-yes', 'matched'],
  ['graduation-scope-without-xueqiu-manual', 'manual_review'],
  ['publish-direct-service', 'matched'],
  ['publish-zhuoyue-scope-short-timeline-manual', 'manual_review'],
  ['grant-linghang-urgent-no-teaching-backup', 'matched'],
  ['grant-longmen-full-hours-with-foundation', 'matched'],
  ['grant-longmen-insufficient-hours-manual', 'manual_review'],
  ['grant-linghang-no-foundation-manual', 'manual_review'],
  ['skill-zhuoyue', 'matched'],
  ['grant-shenjijin-alias', 'matched'],
  ['goal-lost-manual', 'manual_review'],
  ['empty-goal-xueqiu-tutor-scope', 'manual_review'],
]

/** Returns the fixture profile, failing the test when the id is absent from the fixture file. */
function fixtureProfile(id: string): ClientProfile {
  const fixture = fixtureById.get(id)
  expect(fixture, `profiles.json must contain fixture ${id}`).toBeDefined()
  return fixture!.profile
}

/** One minimal valid profile: the six required fields of the library contract. */
function minimalProfile(): Record<string, unknown> {
  return {
    role: '硕士在读',
    disease: '乳腺癌',
    goal: '发文',
    data_situation: '无数据',
    budget: '10W内',
    timeline: '半年内',
  }
}

describe('the tool result equals the library output field by field', () => {
  for (const [id, status] of SAMPLE) {
    it(`relays the library output for ${id}`, () => {
      const profile = fixtureProfile(id)
      const result = runProductMatch({ profile })
      expect(result.tool).toBe(TAOLU_PRODUCT_MATCH_TOOL_NAME)
      expect(result.metaVersion).toBe(TAOLU_PRODUCT_MATCH_META_VERSION)
      expect(result.status).toBe(status)
      expect(result.matches).toEqual([...matchProducts(profile)])
      expect(result.fund_path).toEqual([...fundPath(profile)])
      // The settled envelope validates against its own wire schema on every profile.
      expect(() => resultMetaSchema.parse(result)).not.toThrow()
    })
  }

  it('never invents a product when the tree falls back to the manual review', () => {
    const result = runProductMatch({ profile: fixtureProfile('goal-lost-manual') })
    expect(result.status).toBe('manual_review')
    expect(result.matches).toHaveLength(1)
    expect(result.matches[0]!.product_id).toBe('manual_review')
    expect(result.matches[0]!.reason).toBe('当前核心目标不够明确，需要人工补问后再进行产品推荐')
    // The hand-off is stated as a hand-off, never as a "no product fits" verdict.
    expect(result.limitations.some(line => line.includes('人工科研评估'))).toBe(true)
  })
})

describe('the profile schema admits only bounded ClientProfile-shaped input', () => {
  it('accepts the six required fields alone, empty strings included', () => {
    expect(profileSchema.safeParse({ ...minimalProfile(), goal: '' }).success).toBe(true)
  })

  it('accepts every optional field of the library contract', () => {
    const parsed = profileSchema.safeParse({
      ...minimalProfile(),
      experiment_condition: '有细胞房',
      product_preference: '雪球个性化陪跑',
      degree_type: '博士生',
      institution_type: '高校',
      hospital_level: '三甲',
      department: '肿瘤科',
      professional_title: '主治医师',
      research_field: '肿瘤免疫',
      sci_if: '5分以上',
      sci_status: '是，发表过',
      has_project: '有',
      current_stage: '选题',
      proposal_status: '已开题',
      graduation_requirement: '一篇SCI',
      clinical_sample: '有门诊随访队列',
      bioinfo_basis: '零基础',
      difficulties: '不会选题,不会统计分析',
      sample_models: '人源肿瘤移植瘤模型（PDX）',
      funding_source: '科室经费',
      weekly_hours: '6-8小时',
      full_time_status: '脱产',
      learning_preference: '希望自己学习',
      evaluation_products: 'xueqiu,shuobo',
      has_degree_delivery: '是',
      research_problem: '乳腺癌免疫微环境与预后关联',
      research_foundation: '已发表1篇SCI论文，并有初步测序数据',
      hypothesis_status: '有初步想法',
      hypothesis_text: '会员填写的假说原文',
      grant_year: '2027',
      grant_type: '省自然',
      grant_deadline_days: 45,
      grant_materials: '已有标书提纲',
      grant_support_items: '分析报告与写作指导',
      network_research_type: '网络药理',
      chinese_medicines: '复方丹参滴丸',
      western_drugs: '阿司匹林',
      toxicants: 'PM2.5',
      compound_molecular_weight: '300.5',
      planned_experiments: '细胞实验,动物实验',
      snowball_routes: 'gbd,geo',
    })
    expect(parsed.success).toBe(true)
  })

  it('accepts a null grant_deadline_days, the upstream default', () => {
    expect(profileSchema.safeParse({ ...minimalProfile(), grant_deadline_days: null }).success).toBe(true)
  })

  it('rejects a missing required field', () => {
    const { role: _role, ...withoutRole } = minimalProfile()
    expect(profileSchema.safeParse(withoutRole).success).toBe(false)
  })

  it('rejects a non-string field', () => {
    expect(profileSchema.safeParse({ ...minimalProfile(), budget: 42 }).success).toBe(false)
  })

  it('rejects a tag field beyond its bound', () => {
    const profile = { ...minimalProfile(), disease: '癌'.repeat(WIRE_BOUNDS.profileTag + 1) }
    expect(profileSchema.safeParse(profile).success).toBe(false)
  })

  it('rejects a text field beyond its bound', () => {
    const profile = { ...minimalProfile(), hypothesis_text: '假'.repeat(WIRE_BOUNDS.profileText + 1) }
    expect(profileSchema.safeParse(profile).success).toBe(false)
  })

  it('rejects an unknown field, so an unchecked value cannot leak into the tree', () => {
    expect(profileSchema.safeParse({ ...minimalProfile(), nickname: '小明' }).success).toBe(false)
  })

  it('rejects a negative, fractional, or over-bound grant_deadline_days', () => {
    for (const days of [-1, 1.5, WIRE_BOUNDS.grantDeadlineDays + 1]) {
      expect(profileSchema.safeParse({ ...minimalProfile(), grant_deadline_days: days }).success).toBe(false)
    }
  })
})
