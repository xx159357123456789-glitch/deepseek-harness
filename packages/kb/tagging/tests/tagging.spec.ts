import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { KbStore } from '@deepseek-ai/dsh-kb-source-store'
import { classifyByModel, classifyByRules, getRelevanceTag, listRelevanceTags, saveRelevanceTag } from '../src/index.ts'

let dataDir: string
let store: KbStore

beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'kb-tagging-'))
  store = new KbStore(dataDir)
})

afterAll(() => {
  try {
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  } catch {
    /* temp dir, harmless to leave behind */
  }
})

describe('classifyByRules (task D acceptance samples)', () => {
  it('tags the math course low', () => {
    const verdict = classifyByRules({
      title: '【高数学习】函数的微分',
      topics: ['高等数学'],
      interpretationHead: '这节高数课讲解函数的微分：微分与导数的关系、可导函数的线性主部。',
    })
    expect(verdict).not.toBeNull()
    expect(verdict?.relevance).toBe('low')
    expect(verdict?.reason).toContain('课程')
  })

  it('tags the history course low (even with an English track)', () => {
    const verdict = classifyByRules({
      title: '一口气学完九年级上册历史世界历史，从古埃及到马克思主义诞生',
      topics: ['历史', '世界历史'],
      interpretationHead: '这是一节英文讲解的世界历史课，介绍了古埃及文明的起源。',
    })
    expect(verdict?.relevance).toBe('low')
    expect(verdict?.reason).toContain('课程')
  })

  it('tags the AI science-commentary video high', () => {
    const verdict = classifyByRules({
      title: '炮轰AI科普乱象！硅基科普大众喜爱😅你的碳基科普根本没技巧🤏🤪',
      topics: ['人工智能', '科普'],
      interpretationHead: '这期视频讨论 AI 科普的现状：什么样的 AI 科普受欢迎。',
    })
    expect(verdict?.relevance).toBe('high')
    expect(verdict?.reason).toContain('AI')
  })

  it('tags the AI course high even when marked partial coverage', () => {
    const verdict = classifyByRules({
      title: '【硬核科普】一次看懂人工智能',
      topics: ['人工智能'],
      interpretationHead: '这期视频系统讲解人工智能：从机器学习到深度学习，再到大语言模型。',
    })
    expect(verdict?.relevance).toBe('high')
  })

  it('returns null when no rule is confident (model fallback case)', () => {
    const verdict = classifyByRules({
      title: 'HackerTube',
      topics: [],
      interpretationHead: '作者记录了自己做一个视频网站的周末项目。',
    })
    expect(verdict).toBeNull()
  })

  it('does not let a subject word inside the interpretation tag low (regression: 炮轰AI科普乱象)', () => {
    // Its briefing mentions 概率论 once, but the material is AI commentary.
    const verdict = classifyByRules({
      title: '炮轰AI科普乱象！硅基科普大众喜爱😅你的碳基科普根本没技巧🤏🤪',
      topics: ['人工智能', '科普'],
      interpretationHead: '这期视频讨论 AI 科普，提到讲解概率论时观众流失的问题。',
    })
    expect(verdict?.relevance).toBe('high')
  })

  it('keeps a course verdict when the course words are in the title even if the briefing mentions AI', () => {
    const verdict = classifyByRules({
      title: '【高数学习】函数的微分',
      topics: ['高等数学'],
      interpretationHead: '这节高数课提到可以用 AI 辅助推导。',
    })
    expect(verdict?.relevance).toBe('low')
  })

  it('does not let the briefing template wording tag high (regression: example.com)', () => {
    // The briefing template asks "对 AI 应用开发者有什么用", so nearly every
    // model-written briefing mentions AI — the rules must not read that prose.
    const verdict = classifyByRules({
      title: 'Example Domain',
      topics: [],
      interpretationHead: '## 实际用途 对 AI 应用开发者而言，这份资料不提供可落地的技术方案。',
    })
    expect(verdict).toBeNull()
  })
})

describe('classifyByModel (one-call fallback)', () => {
  it('parses a high verdict with reason from the model reply', async () => {
    const fetcher = (async () => new Response(JSON.stringify({
      choices: [{ message: { content: 'high\n周末项目构建了视频推荐网站，属于开发者实践' } }],
    }), { status: 200 })) as unknown as typeof fetch
    const verdict = await classifyByModel(
      { title: 'HackerTube', topics: [], interpretationHead: '做一个视频网站的周末项目' },
      { baseUrl: 'https://api.test', key: 'test-key', model: 'test-model' },
      fetcher,
    )
    expect(verdict.relevance).toBe('high')
    expect(verdict.reason).toContain('视频推荐网站')
  })

  it('fails loud when the reply carries no verdict', async () => {
    const fetcher = (async () => new Response(JSON.stringify({
      choices: [{ message: { content: '这份资料看起来与方向无关。' } }],
    }), { status: 200 })) as unknown as typeof fetch
    await expect(classifyByModel(
      { title: 'HackerTube', topics: [], interpretationHead: '做一个视频网站的周末项目' },
      { baseUrl: 'https://api.test', key: 'test-key', model: 'test-model' },
      fetcher,
    )).rejects.toThrow('high/low')
  })
})

describe('ledger visibility', () => {
  it('persists tags with reasons and reads them back', () => {
    const db = store.database
    saveRelevanceTag(db, {
      sourceId: 'src-test-math',
      recordId: 'dr-test-math',
      relevance: 'low',
      reason: '课程类主题（命中「高数」），与用户的 AI 应用开发方向不直接相关',
      basis: 'rule',
      taggedAt: '2026-11-16T12:00:00.000Z',
    })
    saveRelevanceTag(db, {
      sourceId: 'src-test-ai',
      recordId: 'dr-test-ai',
      relevance: 'high',
      reason: 'AI 方向主题（命中「人工智能」），与用户的 AI 应用开发方向相关',
      basis: 'rule',
      taggedAt: '2026-11-16T12:01:00.000Z',
    })
    const math = getRelevanceTag(db, 'src-test-math')
    expect(math?.relevance).toBe('low')
    expect(math?.reason).toContain('高数')
    expect(math?.basis).toBe('rule')
    const ledger = listRelevanceTags(db)
    expect(ledger.length).toBe(2)
    expect(ledger.map(tag => tag.relevance)).toEqual(['low', 'high'])
  })

  it('upserts: re-tagging one source replaces its row', () => {
    const db = store.database
    saveRelevanceTag(db, {
      sourceId: 'src-test-math',
      recordId: 'dr-test-math',
      relevance: 'low',
      reason: '复核后维持低相关',
      basis: 'rule',
      taggedAt: '2026-11-16T13:00:00.000Z',
    })
    expect(getRelevanceTag(db, 'src-test-math')?.reason).toContain('复核')
    expect(listRelevanceTags(db).length).toBe(2)
  })
})
