import type { DatabaseSync } from 'node:sqlite'
import { parseQuery } from './tokenize.ts'

/**
 * Full-text retrieval over the KB corpus (M3 task A).
 *
 * The corpus lives in the `kb_fts` FTS5 trigram table (schema v2 in
 * `@deepseek-ai/dsh-kb-source-store`): one row per interpreted daily record,
 * carrying the title, the briefing interpretation, the key claims, the
 * immutable snapshot text, and the topics. Cross-language recall works through
 * the corpus itself: an English-language source's briefing is written in
 * Chinese, and a Chinese source keeps original-language technical terms —
 * both language directions therefore match from either query language.
 *
 * Terms shorter than three characters (the trigram minimum) travel as LIKE
 * terms scanned over candidate rows in JS. The scan is bounded by the date
 * filter when present; at the current single-user daily volume this is a
 * small scan, and the honest bound is stated here rather than hidden.
 *
 * The long-term knowledge page (`kb_longterm_knowledge`) belongs to the M4
 * nightly merge. It is empty by contract at this milestone, and every query
 * answer states that explicitly instead of letting silence imply absence.
 * @module search
 */

/** One retrieval hit with its source locating metadata. */
export interface KbSearchHit {
  readonly sourceId: string
  readonly recordId: string
  /** UTC calendar day (YYYY-MM-DD) of the record. */
  readonly date: string
  readonly title: string
  readonly url: string
  /** acquisition method of the matched source (web | subtitle | audio). */
  readonly method: string
  readonly coverageState: string
  /** Which indexed column matched (title | interpretation | claims | snapshot | topics). */
  readonly matchedIn: string
  /** bm25 rank from FTS5 (lower is better); LIKE-only hits rank after indexed hits. */
  readonly rank: number
  /** A short matched-context excerpt from the matched column. */
  readonly snippet: string
  /** The relevance tag recorded at ingest time, when one exists. */
  readonly relevance: 'high' | 'low' | null
}

/** The full query answer: hits, the long-term page, and the explicit note. */
export interface KbSearchResult {
  readonly query: string
  readonly hits: readonly KbSearchHit[]
  /** Long-term knowledge entries (empty until M4 owns the nightly merge). */
  readonly longterm: ReadonlyArray<{ readonly knowledgeId: string; readonly title: string; readonly body: string }>
  /** Human-readable note; always states the long-term page status. */
  readonly note: string
}

interface FtsMatchRow {
  rowid: number
  source_id: string
  record_id: string
  date: string
  rank: number
  snip: string
}

interface FtsRow {
  title: string
  interpretation: string
  claims: string
  snapshot: string
  topics: string
  source_id: string
  record_id: string
  date: string
}

interface SourceMeta {
  url_original: string
  method: string
  coverage_state: string
  relevance: string | null
}

const MATCHED_COLUMNS = ['title', 'interpretation', 'claims', 'snapshot', 'topics'] as const

/** Extract a short excerpt around the first term occurrence in the text. */
function excerpt(text: string, terms: readonly string[]): string {
  const flat = text.replaceAll(/\s+/g, ' ').trim()
  for (const term of terms) {
    const at = flat.toLowerCase().indexOf(term.toLowerCase())
    if (at >= 0) {
      const start = Math.max(0, at - 20)
      const end = Math.min(flat.length, at + term.length + 40)
      return (start > 0 ? '…' : '') + flat.slice(start, end) + (end < flat.length ? '…' : '')
    }
  }
  return flat.slice(0, 60) + (flat.length > 60 ? '…' : '')
}

/** The first column whose content contains any query term; names the match location. */
function matchedIn(row: FtsRow, terms: readonly string[]): string {
  for (const column of MATCHED_COLUMNS) {
    const content = row[column]
    if (terms.some(term => content.toLowerCase().includes(term.toLowerCase()))) return column
  }
  return MATCHED_COLUMNS[0]
}

function hitFrom(
  row: FtsRow,
  meta: SourceMeta | undefined,
  rank: number,
  snippet: string,
  terms: readonly string[],
): KbSearchHit {
  return {
    sourceId: row.source_id,
    recordId: row.record_id,
    date: row.date,
    title: row.title,
    url: meta?.url_original ?? '',
    method: meta?.method ?? '',
    coverageState: meta?.coverage_state ?? '',
    matchedIn: matchedIn(row, terms),
    rank,
    snippet,
    relevance: meta?.relevance === 'high' || meta?.relevance === 'low' ? meta.relevance : null,
  }
}

/** Recover the bare phrase texts from the quoted MATCH expression for excerpting. */
function unquoteTerms(match: string): string[] {
  return [...match.matchAll(/"([^"]*)"/g)].map(m => m[1] ?? '')
}

/** Fetch the FTS row plus source metadata for one matched rowid. */
function loadFtsRow(db: DatabaseSync, rowid: number): FtsRow | undefined {
  const row = db.prepare(
    'SELECT title, interpretation, claims, snapshot, topics, source_id, record_id, date FROM kb_fts WHERE rowid = ?',
  ).get(rowid) as unknown as FtsRow | undefined
  return row
}

function loadSourceMeta(db: DatabaseSync, sourceIds: readonly string[]): Map<string, SourceMeta> {
  const map = new Map<string, SourceMeta>()
  const stmt = db.prepare(`
    SELECT s.url_original AS url_original, s.method AS method, s.coverage_state AS coverage_state,
           t.relevance AS relevance
    FROM sources s LEFT JOIN relevance_tags t ON t.source_id = s.source_id
    WHERE s.source_id = ?`)
  for (const sourceId of sourceIds) {
    const row = stmt.get(sourceId) as unknown as SourceMeta | undefined
    if (row !== undefined) map.set(sourceId, row)
  }
  return map
}

/**
 * Search the KB corpus. Phrase terms run through the FTS5 index with bm25
 * ranking; LIKE terms additionally admit candidate rows by a bounded JS scan.
 * Date filters restrict the scan (and the index query) to one UTC day.
 * @param db - the shared KB database (schema v2).
 * @param query - raw user query in any language mix.
 * @param options - optional UTC date (YYYY-MM-DD) and hit limit (default 20).
 * @returns hits ranked by bm25 (LIKE-only rows appended after), plus the
 *   long-term page status note.
 */
export function searchKnowledge(
  db: DatabaseSync,
  query: string,
  options: { date?: string; limit?: number } = {},
): KbSearchResult {
  const limit = options.limit ?? 20
  const parsed = parseQuery(query)
  const allTerms = [...unquoteTerms(parsed.match), ...parsed.likeTerms]

  const hits: KbSearchHit[] = []
  const seen = new Set<string>()

  if (parsed.match !== '') {
    const matchSql = options.date === undefined
      ? 'SELECT rowid, source_id, record_id, date, bm25(kb_fts) AS rank, snippet(kb_fts, 1, \'「\', \'」\', \'…\', 12) AS snip FROM kb_fts WHERE kb_fts MATCH ? ORDER BY rank LIMIT ?'
      : 'SELECT rowid, source_id, record_id, date, bm25(kb_fts) AS rank, snippet(kb_fts, 1, \'「\', \'」\', \'…\', 12) AS snip FROM kb_fts WHERE kb_fts MATCH ? AND date = ? ORDER BY rank LIMIT ?'
    const args = options.date === undefined ? [parsed.match, limit] : [parsed.match, options.date, limit]
    const matched = db.prepare(matchSql).all(...args) as unknown as FtsMatchRow[]
    const metas = loadSourceMeta(db, matched.map(row => row.source_id))
    for (const match of matched) {
      if (seen.has(match.record_id)) continue
      const row = loadFtsRow(db, match.rowid)
      if (row === undefined) continue
      seen.add(match.record_id)
      hits.push(hitFrom(row, metas.get(match.source_id), match.rank, match.snip, allTerms))
    }
  }

  // LIKE terms: rows the trigram index cannot admit (terms < 3 chars). The scan
  // is bounded by the date filter when set; volume is single-user daily scale.
  if (parsed.likeTerms.length > 0) {
    const scanSql = options.date === undefined
      ? 'SELECT title, interpretation, claims, snapshot, topics, source_id, record_id, date FROM kb_fts'
      : 'SELECT title, interpretation, claims, snapshot, topics, source_id, record_id, date FROM kb_fts WHERE date = ?'
    const scanArgs = options.date === undefined ? [] : [options.date]
    const candidates = db.prepare(scanSql).all(...scanArgs) as unknown as FtsRow[]
    const misses = candidates.filter(row => !seen.has(row.record_id))
    const metas = loadSourceMeta(db, misses.map(row => row.source_id))
    for (const row of misses) {
      const haystack = [row.title, row.interpretation, row.claims, row.topics].join('\n')
      if (parsed.likeTerms.some(term => haystack.toLowerCase().includes(term))) {
        seen.add(row.record_id)
        hits.push(hitFrom(row, metas.get(row.source_id), Number.POSITIVE_INFINITY, excerpt(row.interpretation, allTerms), allTerms))
      }
    }
  }

  const longtermRows = db.prepare('SELECT knowledge_id, title, body FROM kb_longterm_knowledge').all() as unknown as Array<{ knowledge_id: string; title: string; body: string }>
  const longterm = longtermRows.map(row => ({ knowledgeId: row.knowledge_id, title: row.title, body: row.body }))
  const note = longterm.length === 0
    ? '长期知识页当前为空（归并属 M4，尚未运行）；以上为检索命中的当日/历史解读记录。'
    : `长期知识 ${longterm.length} 条一并计入结果。`
  return { query, hits: hits.slice(0, limit), longterm, note }
}

/** Format hits as a human/LLM-readable listing with per-hit source locators. */
export function formatSearchHits(result: KbSearchResult): string {
  const lines: string[] = [`查询「${result.query}」命中 ${result.hits.length} 条：`, '']
  for (const hit of result.hits) {
    lines.push(`## ${hit.title}`)
    lines.push(`- 来源：${hit.url}`)
    lines.push(`- 记录：${hit.recordId}（日期 ${hit.date}｜方式 ${hit.method}｜${hit.coverageState}）`)
    if (hit.relevance !== null) lines.push(`- 相关性：${hit.relevance === 'high' ? '高' : '低'}`)
    lines.push(`- 命中位置：${hit.matchedIn}`)
    lines.push(`- 摘录：${hit.snippet}`)
    lines.push('')
  }
  lines.push(result.note)
  return lines.join('\n')
}
