import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { KbStore } from '@deepseek-ai/dsh-kb-source-store'
import { indexRecord, reindexDate, searchKnowledge, parseQuery, tokenizeDocument, MIN_TRIGRAM_QUERY_LENGTH, probeFtsAvailability } from '../src/index.ts'

let dataDir: string
let store: KbStore

/** Ingest-shaped helper: source + record + index row in one call. */
function addIndexedSample(input: {
  url: string
  title: string
  snapshotText: string
  method: 'web' | 'subtitle' | 'audio'
  interpretation: string
  claims: ReadonlyArray<{ claim: string; locator: string }>
  topics?: readonly string[]
  createdAt?: string
}): void {
  const source = store.upsertSource({
    urlOriginal: input.url,
    title: input.title,
    snapshotText: input.snapshotText,
    method: input.method,
    coverageState: 'full',
    coverage: 1,
  })
  const record = store.addDailyRecord({
    sourceId: source.source.sourceId,
    sourceVersion: source.source.sourceVersion,
    interpretation: input.interpretation,
    keyClaims: input.claims,
    topics: input.topics ?? [],
    ...(input.createdAt !== undefined ? { createdAt: input.createdAt } : {}),
  })
  indexRecord(store.database, { record, source: source.source, snapshotText: input.snapshotText })
}

beforeAll(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'kb-retrieval-'))
  store = new KbStore(dataDir)

  // English-language source (English subtitle track): Chinese briefing, English snapshot.
  addIndexedSample({
    url: 'https://www.bilibili.com/video/BV1v7mdBNEb4',
    title: '一口气学完九年级上册历史世界历史',
    snapshotText: 'Ancient Egypt was one of the earliest civilizations. The Nile river enabled agriculture. Cleopatra ruled Egypt.',
    method: 'subtitle',
    interpretation: '这是一节英文讲解的世界历史课，介绍了古埃及文明（Ancient Egypt）的起源，尼罗河与农业的关系，以及克利奥帕特拉（Cleopatra）统治时期。',
    claims: [
      { claim: '古埃及是最早的文明之一', locator: '[00:30] Ancient Egypt was one of the earliest civilizations' },
      { claim: '尼罗河支撑了农业', locator: '[02:10] The Nile river enabled agriculture' },
    ],
    topics: ['历史', '世界历史'],
    createdAt: '2026-11-16T03:16:25.310Z',
  })

  // Chinese-language source (Chinese subtitle): keeps English technical terms.
  addIndexedSample({
    url: 'https://www.bilibili.com/video/BV1134y1d72L',
    title: '【硬核科普】一次看懂人工智能',
    snapshotText: '人工智能的核心是 machine learning，也就是机器学习。深度学习 deep learning 用神经网络拟合数据。大模型 LLM 通过 prompt 指令交互。',
    method: 'subtitle',
    interpretation: '这期视频系统讲解人工智能（AI）：从机器学习（machine learning）到深度学习（deep learning），再到大语言模型（LLM）与提示词工程（prompt engineering）。',
    claims: [
      { claim: '机器学习是人工智能的核心', locator: '[01:05] 人工智能的核心是 machine learning' },
    ],
    topics: ['人工智能', '科普'],
    createdAt: '2026-11-16T03:16:39.995Z',
  })

  // Off-topic source (math course) — must NOT be recalled by AI queries.
  addIndexedSample({
    url: 'https://www.bilibili.com/video/BV1a4Wq6XEEd',
    title: '【高数学习】函数的微分',
    snapshotText: '函数的微分是导数的推广。设函数 y=f(x) 在某点可导，则 dy=f′(x)dx。',
    method: 'subtitle',
    interpretation: '这节高数课讲解函数的微分：微分与导数的关系、可导函数的线性主部。',
    claims: [
      { claim: '微分是导数的推广', locator: '[00:20] 函数的微分是导数的推广' },
    ],
    topics: ['高等数学'],
    createdAt: '2026-11-16T03:15:48.981Z',
  })
})

afterAll(() => {
  try {
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  } catch {
    /* temp dir, harmless to leave behind */
  }
})

describe('probeFtsAvailability', () => {
  it('confirms FTS5 with the trigram tokenizer on the runtime SQLite', () => {
    const availability = probeFtsAvailability(store.database)
    expect(availability.fts5).toBe(true)
    expect(availability.trigram).toBe(true)
    expect(availability.sqliteVersion).toMatch(/^\d+\.\d+\.\d+/)
  })
})

describe('parseQuery / tokenizeDocument', () => {
  it('builds sliding-window trigram phrases for CJK runs', () => {
    const parsed = parseQuery('函数的微分')
    expect(parsed.match).toContain('"函数的"')
    expect(parsed.match).toContain('"数的微"')
    expect(parsed.match).toContain('"的微分"')
    expect(parsed.likeTerms).toEqual([])
  })

  it('routes short CJK and short ASCII terms to LIKE fallbacks', () => {
    expect(MIN_TRIGRAM_QUERY_LENGTH).toBe(3)
    const parsed = parseQuery('微分 AI')
    expect(parsed.match).toBe('')
    expect(parsed.likeTerms).toEqual(['微分', 'ai'])
  })

  it('keeps ASCII words whole and lowercase', () => {
    const parsed = parseQuery('Deep Learning')
    expect(parsed.match).toBe('"deep" OR "learning"')
  })

  it('tokenizeDocument mirrors the trigram window the index applies', () => {
    const tokens = tokenizeDocument('函数的微分 derivative')
    expect(tokens.grams).toEqual(['函数的', '数的微', '的微分'])
    expect(tokens.words).toEqual(['derivative'])
  })
})

describe('searchKnowledge cross-language recall (baseline assertions)', () => {
  it('a Chinese query recalls the English-language source through its Chinese briefing', () => {
    const result = searchKnowledge(store.database, '古埃及文明是怎么起源的')
    expect(result.hits.length).toBeGreaterThanOrEqual(1)
    expect(result.hits.some(hit => hit.title.includes('九年级上册历史'))).toBe(true)
  })

  it('an English term recalls the Chinese-language source through kept original terms', () => {
    const result = searchKnowledge(store.database, 'prompt engineering 风险')
    expect(result.hits.length).toBeGreaterThanOrEqual(1)
    expect(result.hits.some(hit => hit.title.includes('人工智能'))).toBe(true)
  })

  it('an unrelated query does not recall the off-topic source', () => {
    const result = searchKnowledge(store.database, '大语言模型 prompt')
    expect(result.hits.every(hit => !hit.title.includes('函数的微分'))).toBe(true)
  })

  it('hits carry source locating metadata (url, method, record)', () => {
    const result = searchKnowledge(store.database, '尼罗河 农业')
    const hit = result.hits.find(candidate => candidate.title.includes('九年级上册历史'))
    expect(hit).toBeDefined()
    expect(hit?.url).toContain('bilibili.com/video/BV1v7mdBNEb4')
    expect(hit?.method).toBe('subtitle')
    expect(hit?.recordId).toMatch(/^dr-/)
    expect(hit?.matchedIn.length).toBeGreaterThan(0)
  })

  it('the date filter restricts results to one UTC day', () => {
    const result = searchKnowledge(store.database, '历史', { date: '2026-11-15' })
    expect(result.hits).toEqual([])
    const today = searchKnowledge(store.database, '历史', { date: '2026-11-16' })
    expect(today.hits.length).toBeGreaterThanOrEqual(1)
  })
})

describe('long-term knowledge empty contract', () => {
  it('returns an empty long-term page with an explicit note', () => {
    const result = searchKnowledge(store.database, '古埃及')
    expect(result.longterm).toEqual([])
    expect(result.note).toContain('长期知识页当前为空')
    expect(result.note).toContain('M4')
  })
})

describe('reindexDate', () => {
  it('rebuilds the day rows from the store and keeps recall working', () => {
    // Wipe the corpus rows, then rebuild from the persistent store alone.
    store.database.exec('DELETE FROM kb_fts')
    expect(searchKnowledge(store.database, '古埃及文明').hits).toEqual([])
    const count = reindexDate(store, '2026-11-16')
    expect(count).toBe(3)
    const result = searchKnowledge(store.database, '古埃及文明')
    expect(result.hits.length).toBeGreaterThanOrEqual(1)
  })
})
