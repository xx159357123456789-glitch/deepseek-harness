import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

/**
 * Personal memory persistence (M3 task B). A memory is one user-owned
 * statement with an explicit epistemic source, a topic key, and a lifecycle
 * status. Three source kinds stay separate fields forever: the user's own
 * statements are NOT auto-promoted to verified facts; author views and model
 * inferences never mix into the user's record.
 *
 * Lifecycle: `addMemory` supersedes any current memory on the same topic —
 * the correction takes effect immediately (the next `listActive` reflects it)
 * and persists across process restarts (SQLite is the only authority).
 * Superseded entries are retained as evidence, never deleted.
 * @module memory
 */

/** What kind of memory this is. */
export type KbMemoryKind = 'preference' | 'correction' | 'fact' | 'goal'

/** Who the content comes from — kept as its own field, never merged. */
export type KbMemorySource = 'user-statement' | 'author-view' | 'model-inference'

/** Lifecycle status: current until superseded by a newer entry on the topic. */
export type KbMemoryStatus = 'current' | 'superseded'

/** One persisted memory entry. */
export interface KbMemoryRecord {
  readonly memoryId: string
  readonly kind: KbMemoryKind
  readonly source: KbMemorySource
  /** Replacement key; a new entry on the same topic supersedes this one. */
  readonly topic: string | null
  readonly content: string
  /** Where this entry is grounded (origin note or quoted source text). */
  readonly evidence: string | null
  /** ISO 8601 UTC instant the entry takes effect. */
  readonly effectiveAt: string
  readonly status: KbMemoryStatus
  /** The memory id that replaced this entry, when superseded. */
  readonly supersededBy: string | null
  readonly createdAt: string
}

/** Input for recording one memory. */
export interface KbMemoryInput {
  readonly kind: KbMemoryKind
  readonly source: KbMemorySource
  readonly content: string
  /** Replacement key; when set, current entries on the same topic are superseded. */
  readonly topic?: string
  /** Origin note or quoted source text this entry is grounded in. */
  readonly evidence?: string
  /** ISO 8601 instant; defaults to now. */
  readonly effectiveAt?: string
}

interface MemoryRow {
  memory_id: string
  kind: string
  source: string
  topic: string | null
  content: string
  evidence: string | null
  effective_at: string
  status: string
  superseded_by: string | null
  created_at: string
}

function rowToMemory(row: MemoryRow): KbMemoryRecord {
  return {
    memoryId: row.memory_id,
    kind: row.kind as KbMemoryKind,
    source: row.source as KbMemorySource,
    topic: row.topic,
    content: row.content,
    evidence: row.evidence,
    effectiveAt: row.effective_at,
    status: row.status as KbMemoryStatus,
    supersededBy: row.superseded_by,
    createdAt: row.created_at,
  }
}

/**
 * The personal memory store over the shared KB database. Corrections take
 * effect on the next read in the same process and survive restarts, because
 * the SQLite rows are the only authority and reads never consult in-memory
 * state.
 */
export class KbMemoryStore {
  private readonly db: DatabaseSync

  constructor(db: DatabaseSync) {
    this.db = db
  }

  /**
   * Record one memory. When `topic` is set, every current memory on the same
   * topic is marked superseded (pointing at the new entry) in the same
   * transaction — the correction is visible to the very next read.
   *
   * Source-composition guard: replacing a current entry of a DIFFERENT
   * epistemic source requires `kind: 'correction'` with non-empty evidence.
   * Without it, a model-inference entry could silently displace a user
   * statement (or the reverse), which the three-way sourcing contract forbids.
   */
  addMemory(input: KbMemoryInput): KbMemoryRecord {
    const now = new Date().toISOString()
    const effectiveAt = input.effectiveAt ?? now
    const memoryId = `mem-${randomUUID().slice(0, 12)}`
    const supersede = this.db.prepare('UPDATE memories SET status = \'superseded\', superseded_by = ? WHERE topic = ? AND status = \'current\'')
    const insert = this.db.prepare(`
      INSERT INTO memories (memory_id, kind, source, topic, content, evidence, effective_at, status, superseded_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'current', NULL, ?)
    `)
    this.db.exec('BEGIN')
    try {
      if (input.topic !== undefined) {
        const currents = this.db
          .prepare('SELECT DISTINCT source FROM memories WHERE topic = ? AND status = \'current\'')
          .all(input.topic) as unknown as Array<{ source: string }>
        const crossSource = currents.some(row => row.source !== input.source)
        if (crossSource && (input.kind !== 'correction' || (input.evidence ?? '') === '')) {
          throw new Error(
            `kb memory: 跨来源替代被拒绝（现有来源 ${currents.map(row => row.source).join('/')} → 新来源 ${input.source}）；`
            + '跨来源的替代必须 kind=correction 且附 evidence（原文依据）',
          )
        }
        supersede.run(memoryId, input.topic)
      }
      insert.run(
        memoryId,
        input.kind,
        input.source,
        input.topic ?? null,
        input.content,
        input.evidence ?? null,
        effectiveAt,
        now,
      )
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
    const stored = this.getMemory(memoryId)
    if (stored === null) throw new Error('kb memory: insert did not round-trip')
    return stored
  }

  /** Explicit correction: supersede one exact entry and record its replacement. */
  correctMemory(oldMemoryId: string, replacement: Omit<KbMemoryInput, 'topic'> & { topic?: string }): KbMemoryRecord {
    const old = this.getMemory(oldMemoryId)
    if (old === null) throw new Error(`kb memory: unknown memory ${oldMemoryId}`)
    const topic = replacement.topic ?? old.topic ?? undefined
    // The no-topic path bypasses addMemory's topic guard, so the same source-
    // composition rule is enforced here for the exact-entry replacement.
    if (old.source !== replacement.source
      && (replacement.kind !== 'correction' || (replacement.evidence ?? '') === '')) {
      throw new Error(
        `kb memory: 跨来源更正被拒绝（原条目来源 ${old.source} → 新来源 ${replacement.source}）；`
        + '跨来源的更正必须 kind=correction 且附 evidence（原文依据）',
      )
    }
    const stored = this.addMemory({ ...replacement, ...(topic === undefined ? {} : { topic }) })
    // addMemory superseded every current entry on the topic, which includes the
    // corrected entry when it carried the topic; an entry without a topic is
    // superseded directly here.
    if (old.topic === null) {
      this.db.prepare('UPDATE memories SET status = \'superseded\', superseded_by = ? WHERE memory_id = ? AND status = \'current\'')
        .run(stored.memoryId, oldMemoryId)
    }
    return stored
  }

  /** One memory by id, superseded or not. */
  getMemory(memoryId: string): KbMemoryRecord | null {
    const row = this.db.prepare('SELECT * FROM memories WHERE memory_id = ?').get(memoryId) as unknown as MemoryRow | undefined
    return row === undefined ? null : rowToMemory(row)
  }

  /** All current memories, oldest first — what the next answer must respect. */
  listActive(): KbMemoryRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM memories WHERE status = \'current\' ORDER BY effective_at ASC')
      .all() as unknown as MemoryRow[]
    return rows.map(rowToMemory)
  }

  /** All memories including superseded ones (evidence is retained, never deleted). */
  listAll(): KbMemoryRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM memories ORDER BY created_at ASC')
      .all() as unknown as MemoryRow[]
    return rows.map(rowToMemory)
  }

  /**
   * Format the active memories as the model-facing context block. User
   * statements are labelled as unverified by source kind, never silently
   * presented as established facts.
   */
  formatActiveMemories(): string {
    const active = this.listActive()
    if (active.length === 0) return '（当前没有生效的个人记忆。）'
    const sourceLabel: Record<KbMemorySource, string> = {
      'user-statement': '用户陈述（未经核实）',
      'author-view': '作者观点',
      'model-inference': '模型推断',
    }
    return active.map(memory =>
      `- [${sourceLabel[memory.source]}｜${memory.kind}] ${memory.content}${memory.evidence === null ? '' : `（出处：${memory.evidence}）`}`,
    ).join('\n')
  }
}

/** Deterministic id helper kept for tests that need reproducible rows. */
export function memoryIdFromSeed(seed: string): string {
  return `mem-${createHash('sha256').update(seed).digest('hex').slice(0, 12)}`
}
