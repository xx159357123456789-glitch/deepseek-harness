/**
 * The pixel contract for the GBD workspace's own copy.
 *
 * These strings are what the panel says a check will and will not establish;
 * a silent rewording would change the claim a reader takes away, so they are
 * pinned here rather than only exercised through a rendered fixture.
 */
import { describe, expect, it } from 'vitest'
import { en, zh } from '../src/client/locales.ts'

describe('taolu research copy', () => {
  it('labels the three fixed parameters of a check', () => {
    expect(zh['controls.title']).toBe('GBD 数据库核验')
    expect(zh['controls.language']).toBe('检索语言')
    expect(zh['controls.language.auto']).toBe('自动识别中英文')
    expect(zh['controls.verification']).toBe('核验路径')
    expect(zh['controls.verification.table']).toBe('GBD 疾病分类表')
    expect(zh['controls.verification.pubmed']).toBe('PubMed 文献核验')
    expect(zh['controls.scope']).toBe('文献读取范围')
    expect(zh['controls.scope.twoAbstracts']).toBe('读取前 2 篇摘要')
    expect(zh['controls.start']).toBe('用于下一次核验')
  })

  it('states the locked row and its badge without claiming the capability', () => {
    expect(zh['controls.unsupported']).toBe('完整指标分析（地区/年份/年龄/发病/死亡/DALYs）')
    expect(zh['controls.unsupportedBadge']).toBe('数据源尚未接入')
    expect(en['controls.unsupportedBadge']).toBe('Data source not connected')
  })

  it('titles the evidence groups and the artifact empty state', () => {
    expect(zh['section.evidence']).toBe('证据来源 · {n}')
    expect(zh['section.evidenceTable']).toBe('GBD 疾病分类表')
    expect(zh['section.evidencePubmed']).toBe('PubMed 核验')
    expect(zh['section.query']).toBe('查询记录')
    expect(en['section.evidence']).toBe('Evidence sources · {n}')
    expect(zh['artifacts.none']).toBe('尚未生成可下载产出物')
    expect(en['artifacts.none']).toBe('No downloadable artifact yet')
  })
})

describe('the bibliometrics flow copy', () => {
  it('names the tool each step asks the model for', () => {
    expect(zh['lit.request.decompose']).toContain('taolu_literature_decompose_topic')
    expect(zh['lit.request.expand']).toContain('taolu_literature_expand_plan')
    expect(zh['lit.request.execute']).toContain('taolu_literature_execute_query')
    expect(en['lit.request.execute']).toContain('taolu_literature_execute_query')
  })

  it('states the four placeholders one expansion relay fills', () => {
    for (const placeholder of ['{topic}', '{terms}', '{relations}', '{omit}']) {
      expect(zh['lit.request.expand']).toContain(placeholder)
      expect(en['lit.request.expand']).toContain(placeholder)
    }
  })

  it('tells the model to relay the confirmed structure rather than to plan it', () => {
    // The confirmation gate is a product rule carried by the message: the panel
    // names the structure, and the model copies it.
    expect(zh['lit.request.expand']).toContain('严格照抄')
    expect(zh['lit.request.expand']).toContain('不要改动关系')
    expect(en['lit.request.expand']).toContain('严格照抄')
    expect(zh['lit.request.execute']).toContain('原样调用')
    expect(en['lit.request.execute']).toContain('原样调用')
  })

  it('states the left-associative limit and the hand-edit escape in both dictionaries', () => {
    expect(zh['lit.builder.leftAssociative']).toContain('A OR (B AND C)')
    expect(en['lit.builder.leftAssociative']).toContain('A OR (B AND C)')
    expect(zh['lit.builder.queryNone']).toContain('手写')
    expect(en['lit.builder.queryNone']).toContain('by hand')
    expect(en['lit.confirm']).toBe('Confirm and search')
    expect(en['lit.step.confirm']).toBe('④ Confirm and search')
  })
})
