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
