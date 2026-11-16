import type { DatabaseSync } from 'node:sqlite'

/**
 * Relevance tagging for the KB ingest pipeline (M3 task D, lightweight).
 *
 * The user's direction is AI application development — the briefing template
 * already asks "what use is this to AI application developers", so relevance
 * is tagged against that direction at ingest time. Rules run first: a
 * course-subject match (math, history, language, and school-subject context)
 * tags low, an AI-direction match tags high, and only when no rule is
 * confident does the tagger fall back to one model call. Every tag carries a
 * one-sentence reason and is visible in the ledger.
 * @module tagging
 */

/** Tag verdict: relevant to the user's AI-application direction, or not. */
export type KbRelevance = 'high' | 'low'

/** How the verdict was reached. */
export type KbRelevanceBasis = 'rule' | 'model'

/** One recorded relevance tag. */
export interface KbRelevanceTag {
  readonly sourceId: string
  readonly recordId: string | null
  readonly relevance: KbRelevance
  /** One-sentence reason, ledger-visible. */
  readonly reason: string
  readonly basis: KbRelevanceBasis
  readonly taggedAt: string
}

/** Classifier input: the pipeline facts, sanitized upstream. */
export interface KbClassifyInput {
  readonly title: string
  readonly topics: readonly string[]
  /** Briefing markdown (first sections carry subject vocabulary). */
  readonly interpretationHead: string
}

/**
 * Rule result: confident tags return a verdict; an unconfident rule pass
 * returns `null` so the caller may fall back to one model call.
 */
export type KbRuleVerdict = { relevance: KbRelevance; reason: string } | null

/** AI-direction vocabulary (matched against title + topics + interpretation head). */
const AI_DIRECTION_TERMS = [
  // Chinese
  '人工智能', '大模型', '大语言模型', '机器学习', '深度学习', '神经网络', '提示词', '智能体',
  '向量数据库', '检索增强', '微调', '预训练', '推理模型', '多模态', '编程',
  '程序设计', '软件开发', '算法工程',
  // English
  'ai', 'llm', 'large language model', 'machine learning', 'deep learning', 'neural network',
  'prompt', 'rag', 'retrieval', 'agent', 'fine-tun', 'transformer', 'embedding', 'vector database',
  'gpt', 'artificial intelligence', 'software', 'programming', 'developer', 'coding',
]

/** Course-subject terms that identify a school course on their own. */
const COURSE_SUBJECT_TERMS = [
  // Chinese
  '高数', '高等数学', '微积分', '线性代数', '概率论', '函数的', '导数', '几何',
  '历史', '语文', '文言文', '古诗词',
  '九年级', '八年级', '七年级', '年级上册', '年级下册', '第一课', '第二课', '教材',
  // English
  'calculus', 'derivative', 'algebra', 'geometry', 'history course', 'curriculum', 'lecture notes',
]

/**
 * Course-context markers: when one of these appears beside an ambiguous
 * subject word (数学, 物理, 生物 — words that also appear in research or
 * engineering contexts), the combination reads as a school course.
 */
const COURSE_AMBIGUOUS_TERMS = ['数学', '物理', '化学', '生物', '地理', '英语']
const COURSE_CONTEXT_TERMS = ['学习', '课', '年级', '教程', '讲解', '复习', 'lesson', 'course']

function containsAny(text: string, terms: readonly string[]): string | null {
  const lowered = text.toLowerCase()
  for (const term of terms) {
    // Short ASCII terms ('ai', 'gpt', 'rag') are word-boundary matched: as bare
    // substrings they fire inside ordinary English words (certain, contain).
    if (/^[a-z0-9]{1,4}$/.test(term)) {
      if (new RegExp(`\\b${term}\\b`).test(lowered)) return term
      continue
    }
    if (lowered.includes(term)) return term
  }
  return null
}

/**
 * The rule pass. Both verdicts read only the identity fields (title + topics)
 * — never the interpretation. The briefing is model-generated against a
 * template that asks "对 AI 应用开发者有什么用", so its prose carries the
 * template's own vocabulary and tags nearly everything high (observed:
 * example.com's briefing mentions AI 应用 once); subject words in a briefing
 * must not tag low for the same reason. When the identity fields carry no
 * confident signal, the caller falls back to one model call.
 * @returns the verdict, or null when no rule applies confidently.
 */
export function classifyByRules(input: KbClassifyInput): KbRuleVerdict {
  // Course verdicts read only title + topics: identity fields, not prose.
  const identity = `${input.title}\n${input.topics.join('\n')}`
  const courseSubject = containsAny(identity, COURSE_SUBJECT_TERMS)
  if (courseSubject !== null) {
    return { relevance: 'low', reason: `课程类主题（标题/主题命中「${courseSubject}」），与用户的 AI 应用开发方向不直接相关` }
  }
  const ambiguous = containsAny(identity, COURSE_AMBIGUOUS_TERMS)
  if (ambiguous !== null && containsAny(identity, COURSE_CONTEXT_TERMS) !== null) {
    return { relevance: 'low', reason: `课程类主题（标题/主题命中「${ambiguous}」与课程语境词），与用户的 AI 应用开发方向不直接相关` }
  }
  const aiTerm = containsAny(identity, AI_DIRECTION_TERMS)
  if (aiTerm !== null) {
    return { relevance: 'high', reason: `AI 方向主题（标题/主题命中「${aiTerm}」），与用户的 AI 应用开发方向相关` }
  }
  return null
}

/**
 * One model-call fallback for inputs the rules cannot classify. The request
 * is fixed text; the model returns exactly `high` or `low` plus a one-line
 * reason. The fetcher is injectable for tests; a missing model must throw —
 * the caller records the failure instead of inventing a tag.
 */
export async function classifyByModel(
  input: KbClassifyInput,
  config: { baseUrl: string; key: string; model: string; timeoutMs?: number },
  fetcher: (input: string, init?: RequestInit) => Promise<Response> = fetch,
): Promise<{ relevance: KbRelevance; reason: string }> {
  const prompt = `判断下面这份资料与「AI 应用开发」这一用户方向的相关性。只回答两行：
第一行：high 或 low
第二行：一句中文理由（不超过 40 字）

标题：${input.title}
主题：${input.topics.join('、') || '（无）'}
解读开头：${input.interpretationHead.slice(0, 600)}`
  const response = await fetcher(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    signal: AbortSignal.timeout(config.timeoutMs ?? 60_000),
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${config.key}`,
    },
    body: JSON.stringify({
      model: config.model,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0,
      max_tokens: 100,
    }),
  })
  if (!response.ok) {
    throw new Error(`kb tagging: model call failed with HTTP ${response.status}`)
  }
  const payload = JSON.parse(await response.text()) as { choices?: Array<{ message?: { content?: string } }> }
  const text = payload.choices?.[0]?.message?.content ?? ''
  const verdict = /\bhigh\b/i.test(text) ? 'high' : /\blow\b/i.test(text) ? 'low' : null
  if (verdict === null) {
    throw new Error(`kb tagging: model reply did not contain high/low: ${text.slice(0, 80)}`)
  }
  const reason = text.split('\n').map(line => line.trim()).find(line => line !== '' && !/^(high|low)$/i.test(line))
    ?? `模型判定：${verdict}`
  return { relevance: verdict, reason }
}

/** Read one recorded tag back. */
export function getRelevanceTag(db: DatabaseSync, sourceId: string): KbRelevanceTag | null {
  const row = db.prepare('SELECT * FROM relevance_tags WHERE source_id = ?').get(sourceId) as unknown as {
    source_id: string
    record_id: string | null
    relevance: string
    reason: string
    basis: string
    tagged_at: string
  } | undefined
  if (row === undefined) return null
  return {
    sourceId: row.source_id,
    recordId: row.record_id,
    relevance: row.relevance as KbRelevance,
    reason: row.reason,
    basis: row.basis as KbRelevanceBasis,
    taggedAt: row.tagged_at,
  }
}

/** Write one tag (upsert on the source; the latest tag wins). */
export function saveRelevanceTag(db: DatabaseSync, tag: KbRelevanceTag): void {
  db.prepare(`
    INSERT INTO relevance_tags (source_id, record_id, relevance, reason, basis, tagged_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (source_id) DO UPDATE SET
      record_id = excluded.record_id,
      relevance = excluded.relevance,
      reason = excluded.reason,
      basis = excluded.basis,
      tagged_at = excluded.tagged_at
  `).run(tag.sourceId, tag.recordId, tag.relevance, tag.reason, tag.basis, tag.taggedAt)
}

/** All tags in ledger order (tagging time ascending). */
export function listRelevanceTags(db: DatabaseSync): KbRelevanceTag[] {
  const rows = db.prepare('SELECT * FROM relevance_tags ORDER BY tagged_at ASC').all() as unknown as Array<{
    source_id: string
    record_id: string | null
    relevance: string
    reason: string
    basis: string
    tagged_at: string
  }>
  return rows.map(row => ({
    sourceId: row.source_id,
    recordId: row.record_id,
    relevance: row.relevance as KbRelevance,
    reason: row.reason,
    basis: row.basis as KbRelevanceBasis,
    taggedAt: row.tagged_at,
  }))
}

/** Build a tag value from a verdict (shared timestamp handling). */
export function tagFromVerdict(
  sourceId: string,
  recordId: string | null,
  verdict: { relevance: KbRelevance; reason: string },
  basis: KbRelevanceBasis,
): KbRelevanceTag {
  return {
    sourceId,
    recordId,
    relevance: verdict.relevance,
    reason: verdict.reason,
    basis,
    taggedAt: new Date().toISOString(),
  }
}
