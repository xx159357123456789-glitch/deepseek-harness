import type { KbStore, KbDailyRecord, KbSourceRecord } from '@deepseek-ai/dsh-kb-source-store'

/**
 * E: the same-day query entry. Answers "今天入库的资料讲了什么" from the
 * persistent store alone — no session context needed. This is the temporary
 * M2 entry; the formal query experience belongs to M3.
 */

export interface KbTodayAnswer {
  readonly date: string
  readonly interpreted: Array<{ readonly record: KbDailyRecord; readonly source: KbSourceRecord | null }>
  readonly failed: KbSourceRecord[]
  readonly summary: string
}

/** All records ingested on `date` (UTC calendar day), interpreted and failed. */
export function queryToday(store: KbStore, date: string): KbTodayAnswer {
  const records = store.listDailyRecordsByDate(date)
  const interpreted = records.map(record => ({ record, source: store.getSource(record.sourceId) }))
  const failed = store.listSourcesByDate(date).filter(source => source.status === 'failed' || source.status === 'rejected')
  const summary = interpreted.length === 0
    ? `${date} 没有已入库并解读的资料。`
    : `${date} 共入库并解读 ${interpreted.length} 条资料：` +
      interpreted.map(({ record, source }) => `${source?.title ?? record.sourceId}（${record.coverageState === 'partial' ? '部分覆盖' : record.coverageState}）`).join('；')
  return { date, interpreted, failed, summary }
}

/** Substring search across today's interpretations (case-insensitive for ASCII). */
export function searchToday(store: KbStore, date: string, keyword: string): KbDailyRecord[] {
  const needle = keyword.toLowerCase()
  return store
    .listDailyRecordsByDate(date)
    .filter(record =>
      record.interpretation.toLowerCase().includes(needle) ||
      record.keyClaims.some(claim => claim.claim.toLowerCase().includes(needle)),
    )
}

/** Format the human-readable answer for the CLI. */
export function formatTodayAnswer(answer: KbTodayAnswer): string {
  const lines: string[] = [answer.summary, '']
  for (const { record, source } of answer.interpreted) {
    lines.push(`## ${source?.title ?? record.sourceId}`)
    if (source !== null) {
      lines.push(`- 来源：${source.urlOriginal}`)
      lines.push(`- 获取方式：${source.method}｜覆盖率：${source.coverage === null ? '未知' : `${(source.coverage * 100).toFixed(1)}%`}（${source.coverageState === 'partial' ? '部分覆盖' : source.coverageState}）`)
    }
    lines.push(`- 记录：${record.recordId}（可查时间 ${record.queryableAt}）`)
    if (record.keyClaims.length > 0) {
      lines.push('- 关键主张：')
      for (const claim of record.keyClaims) lines.push(`  - ${claim.claim} —— 出处：${claim.locator}`)
    }
    lines.push('- 解读摘要：')
    lines.push(record.interpretation)
    lines.push('')
  }
  for (const source of answer.failed) {
    lines.push(`## ${source.title}`)
    lines.push(`- 状态：${source.status === 'rejected' ? '拒收' : '失败'}｜环节：${source.failureStage ?? '未知'}`)
    lines.push(`- 说明：${source.failureNote ?? '（无）'}`)
    lines.push(`- 来源：${source.urlOriginal}`)
    lines.push('')
  }
  return lines.join('\n')
}
