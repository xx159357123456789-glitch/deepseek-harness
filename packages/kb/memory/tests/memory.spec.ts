import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { KbStore } from '@deepseek-ai/dsh-kb-source-store'
import { KbMemoryStore } from '../src/index.ts'

let dataDir: string
let store: KbStore

beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'kb-memory-'))
  store = new KbStore(dataDir)
})

afterAll(() => {
  try {
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  } catch {
    /* temp dir, harmless to leave behind */
  }
})

describe('preference replacement A → B (task B acceptance)', () => {
  it('takes effect on the very next read and never reverts', () => {
    const memory = new KbMemoryStore(store.database)
    const a = memory.addMemory({ kind: 'preference', source: 'user-statement', content: '简报要详细，包含所有机制细节', topic: 'briefing-style' })
    expect(memory.listActive().map(entry => entry.content)).toEqual(['简报要详细，包含所有机制细节'])

    const b = memory.addMemory({ kind: 'preference', source: 'user-statement', content: '简报要简短，只保留结论', topic: 'briefing-style' })
    // Immediate effect: the next read sees only B.
    const active = memory.listActive()
    expect(active.map(entry => entry.content)).toEqual(['简报要简短，只保留结论'])
    expect(active[0]?.memoryId).toBe(b.memoryId)
    // A is retained as evidence, marked superseded, pointing at B.
    const aAfter = memory.getMemory(a.memoryId)
    expect(aAfter?.status).toBe('superseded')
    expect(aAfter?.supersededBy).toBe(b.memoryId)
  })

  it('survives a full store reopen (restart does not revert)', () => {
    // Reopen the same data root through a fresh store instance (fresh SQLite handle).
    const reopened = new KbStore(dataDir)
    const memory = new KbMemoryStore(reopened.database)
    const active = memory.listActive()
    expect(active.map(entry => entry.content)).toEqual(['简报要简短，只保留结论'])
  })
})

describe('correction with source evidence', () => {
  it('supersedes the misreading and the old wording does not come back', () => {
    const memory = new KbMemoryStore(store.database)
    const misreading = memory.addMemory({
      kind: 'fact',
      source: 'model-inference',
      content: '用户说的「向量数据库」指 Milvus',
      topic: 'fact:vector-db',
    })
    expect(memory.listActive().some(entry => entry.content.includes('Milvus'))).toBe(true)

    const corrected = memory.correctMemory(misreading.memoryId, {
      kind: 'correction',
      source: 'user-statement',
      content: '用户说的「向量数据库」是自建的 SQLite 快照库，不是 Milvus',
      evidence: '用户原话：「向量数据库就是我们自己的 kb.sqlite，别理解成 Milvus」',
    })
    const active = memory.listActive()
    expect(active.some(entry => entry.memoryId === corrected.memoryId)).toBe(true)
    // The old wording ("指 Milvus") is gone from every active entry.
    expect(active.every(entry => !entry.content.includes('指 Milvus'))).toBe(true)
    // The superseded misreading is still queryable as evidence.
    expect(memory.getMemory(misreading.memoryId)?.status).toBe('superseded')
    expect(memory.getMemory(misreading.memoryId)?.supersededBy).toBe(corrected.memoryId)
  })
})

describe('source-composition guard (cross-source replacement)', () => {
  it('rejects a cross-source topic replacement without correction+evidence', () => {
    const memory = new KbMemoryStore(store.database)
    memory.addMemory({ kind: 'fact', source: 'user-statement', content: '用户的工作目录是 D:/proj', topic: 'workdir' })
    // A model-inference entry tries to displace the user statement — refused.
    expect(() => memory.addMemory({
      kind: 'fact',
      source: 'model-inference',
      content: '推断用户的工作目录已改为 E:/other',
      topic: 'workdir',
    })).toThrow('跨来源替代被拒绝')
    // The user statement stays current and intact.
    expect(memory.listActive().some(entry => entry.content.includes('D:/proj'))).toBe(true)
  })

  it('rejects a cross-source replacement that has evidence but is not a correction', () => {
    const memory = new KbMemoryStore(store.database)
    memory.addMemory({ kind: 'preference', source: 'user-statement', content: '检索结果要带全文', topic: 'search-style' })
    expect(() => memory.addMemory({
      kind: 'fact',
      source: 'model-inference',
      content: '推断用户要摘要',
      topic: 'search-style',
      evidence: '随便引了一句',
    })).toThrow('跨来源替代被拒绝')
  })

  it('admits a cross-source replacement only as correction with evidence', () => {
    const memory = new KbMemoryStore(store.database)
    const original = memory.addMemory({ kind: 'fact', source: 'model-inference', content: '推断用户在意召回率', topic: 'recall' })
    const admitted = memory.addMemory({
      kind: 'correction',
      source: 'user-statement',
      content: '用户更正：在意的是精确率，不是召回率',
      topic: 'recall',
      evidence: '用户原话：「我说的是精确率 precision」',
    })
    const active = memory.listActive()
    expect(active.some(entry => entry.memoryId === admitted.memoryId)).toBe(true)
    expect(memory.getMemory(original.memoryId)?.status).toBe('superseded')
    expect(memory.getMemory(original.memoryId)?.supersededBy).toBe(admitted.memoryId)
  })

  it('keeps same-source replacement unrestricted (A→B stays a plain write)', () => {
    const memory = new KbMemoryStore(store.database)
    memory.addMemory({ kind: 'preference', source: 'user-statement', content: '简报用表格', topic: 'same-source-style' })
    const b = memory.addMemory({ kind: 'preference', source: 'user-statement', content: '简报用清单', topic: 'same-source-style' })
    const sameTopic = memory.listActive().filter(entry => entry.topic === 'same-source-style')
    expect(sameTopic.map(entry => entry.memoryId)).toEqual([b.memoryId])
    expect(sameTopic[0]?.content).toBe('简报用清单')
  })

  it('correctMemory without a topic enforces the same guard on the exact entry', () => {
    const memory = new KbMemoryStore(store.database)
    const authorView = memory.addMemory({ kind: 'fact', source: 'author-view', content: '作者认为X', topic: null })
    expect(() => memory.correctMemory(authorView.memoryId, {
      kind: 'fact',
      source: 'user-statement',
      content: '用户否认X',
    })).toThrow('跨来源更正被拒绝')
    // With evidence it passes.
    const corrected = memory.correctMemory(authorView.memoryId, {
      kind: 'correction',
      source: 'user-statement',
      content: '用户否认X',
      evidence: '用户原话：「X 不是我的观点」',
    })
    expect(memory.getMemory(authorView.memoryId)?.status).toBe('superseded')
    expect(memory.getMemory(authorView.memoryId)?.supersededBy).toBe(corrected.memoryId)
  })
})

describe('epistemic sources stay separate', () => {
  it('keeps user statements, author views, and model inferences in their own fields', () => {
    const memory = new KbMemoryStore(store.database)
    memory.addMemory({ kind: 'fact', source: 'user-statement', content: '用户方向是 AI 应用开发', topic: 'direction' })
    memory.addMemory({ kind: 'fact', source: 'author-view', content: '作者 Karpathy 认为验证性重要', topic: 'verifiability-author' })
    memory.addMemory({ kind: 'fact', source: 'model-inference', content: '推断用户对 RAG 感兴趣', topic: 'rag-interest' })

    const active = memory.listActive()
    const sources = new Set(active.map(entry => entry.source))
    expect(sources.has('user-statement')).toBe(true)
    expect(sources.has('author-view')).toBe(true)
    expect(sources.has('model-inference')).toBe(true)
  })

  it('labels user statements as unverified in the model-facing formatting', () => {
    const memory = new KbMemoryStore(store.database)
    const text = memory.formatActiveMemories()
    expect(text).toContain('用户陈述（未经核实）')
    expect(text).toContain('作者观点')
    expect(text).toContain('模型推断')
    expect(text).not.toContain('已核实')
  })

  it('renders the empty state explicitly instead of silence', () => {
    const fresh = new KbMemoryStore(new KbStore(dataDir + '-empty').database)
    expect(fresh.formatActiveMemories()).toContain('没有生效的个人记忆')
  })
})
