import type { KbStore, KbDailyRecord, KbSourceRecord } from '@deepseek-ai/dsh-kb-source-store'

/**
 * Knowledge queries over the shared KB store, reused by the kb_search /
 * kb_today tools and the runner's opening context. The search delegates to
 * the retrieval package; the today report adds relevance tags and the
 * long-term knowledge page status.
 * @module knowledge
 */

export { searchKnowledge, formatSearchHits } from '@deepseek-ai/dsh-kb-retrieval'
export type { KbSearchHit, KbSearchResult } from '@deepseek-ai/dsh-kb-retrieval'

/** One interpreted entry with its source and relevance tag. */
export interface KbTodayEntry {
  readonly record: KbDailyRecord
  readonly source: KbSourceRecord | null
  readonly relevance: 'high' | 'low' | null
  readonly relevanceReason: string | null
}

/** The full today report: interpreted entries, failures, and the page note. */
export interface KbTodayReport {
  readonly date: string
  readonly entries: readonly KbTodayEntry[]
  readonly failed: readonly KbSourceRecord[]
  readonly note: string
}

/** Build the today report for one UTC date (tags joined from the ledger). */
export function todayReport(store: KbStore, date?: string): KbTodayReport {
  const day = date ?? new Date().toISOString().slice(0, 10)
  const db = store.database
  const entries = store.listDailyRecordsByDate(day).map((record): KbTodayEntry => {
    const source = store.getSource(record.sourceId)
    const tag = db.prepare('SELECT relevance, reason FROM relevance_tags WHERE source_id = ?').get(record.sourceId) as unknown as { relevance: string; reason: string } | undefined
    return {
      record,
      source,
      relevance: tag?.relevance === 'high' || tag?.relevance === 'low' ? tag.relevance : null,
      relevanceReason: tag?.reason ?? null,
    }
  })
  const failed = store.listSourcesByDate(day).filter(source => source.status === 'failed' || source.status === 'rejected')
  const longtermCount = (db.prepare('SELECT COUNT(*) AS c FROM kb_longterm_knowledge').get() as { c: number }).c
  const note = longtermCount === 0
    ? '长期知识页当前为空（归并属 M4，尚未运行）；本报告为当日/历史解读记录。'
    : `长期知识 ${longtermCount} 条已并入本页。`
  return { date: day, entries, failed, note }
}

/** Format the report for the model-facing tool result. */
export function formatTodayReport(report: KbTodayReport): string {
  const lines: string[] = [`${report.date} 入库并解读 ${report.entries.length} 条资料：`, '']
  for (const entry of report.entries) {
    lines.push(`## ${entry.source?.title ?? entry.record.sourceId}`)
    if (entry.source !== null) {
      lines.push(`- 来源：${entry.source.urlOriginal}`)
      lines.push(`- 获取方式：${entry.source.method}｜覆盖率：${entry.source.coverage === null ? '未知' : `${(entry.source.coverage * 100).toFixed(1)}%`}（${entry.source.coverageState === 'partial' ? '部分覆盖' : entry.source.coverageState}）`)
    }
    if (entry.relevance !== null) lines.push(`- 相关性：${entry.relevance === 'high' ? '高' : '低'}（${entry.relevanceReason ?? ''}）`)
    lines.push(`- 记录：${entry.record.recordId}`)
    if (entry.record.keyClaims.length > 0) {
      lines.push('- 关键主张：')
      for (const claim of entry.record.keyClaims) lines.push(`  - ${claim.claim} —— 出处：${claim.locator}`)
    }
    lines.push('')
  }
  if (report.failed.length > 0) {
    lines.push(`当日失败/拒收 ${report.failed.length} 条：`)
    for (const source of report.failed) {
      lines.push(`- ${source.title}（${source.status === 'rejected' ? '拒收' : '失败'}｜${source.failureStage ?? '未知'}：${source.failureNote ?? '无说明'}）`)
    }
    lines.push('')
  }
  lines.push(report.note)
  return lines.join('\n')
}
