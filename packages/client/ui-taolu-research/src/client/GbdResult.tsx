/**
 * The GBD result presentation, and the two pieces the transcript card borrows
 * from it: the status badge and the conclusion.
 *
 * Every value is a durable field of the record or a localized label. The
 * presentation derives no conclusion from assistant prose and reads no
 * projection, so a card for an earlier run keeps presenting that run's own
 * record. The badge and the conclusion render as inline elements, which is what
 * lets the card's own button contain them.
 */
import type { ReactNode } from 'react'
import { StatusDot } from './ModuleState.tsx'
import { PRESENTED_STATUS_KEYS } from './gbd-view.ts'
import {
  READING_SCOPE_KEYS, RESULT_UNREADABLE, readingStatusOf,
  type GbdConclusionReading, type GbdResultReading, type GbdResultRecord,
} from './gbd-result.ts'
import type { TaoluResearchKey, TaoluResearchT } from './locales.ts'
import type { TaoluGbdArticle, TaoluGbdEvidenceRow, TaoluGbdQueryRecord } from '@deepseek-ai/dsh-tool-gbd/types'
import css from './GbdResult.module.css'

/** Localized label key for every field a workbook row may match on. */
const MATCH_FIELD_KEYS = {
  label: 'field.label',
  nameZh: 'field.nameZh',
  nameEn: 'field.nameEn',
  nameEnAbbreviation: 'field.nameEnAbbreviation',
} as const satisfies Record<TaoluGbdEvidenceRow['matchedField'], TaoluResearchKey>

/** Props of every piece of the result presentation: one reading and the copy seat. */
export interface GbdResultProps {
  /** The reading of one settled block. */
  readonly reading: GbdResultReading
  /** This package's translate thunk. */
  readonly t: TaoluResearchT
}

/**
 * Render one reading's status badge.
 * @param props - the reading and the copy seat.
 * @returns the badge element.
 */
export function GbdStatusBadge({ reading, t }: GbdResultProps) {
  const status = readingStatusOf(reading)
  const label = t(PRESENTED_STATUS_KEYS[status])
  return (
    <span className={css.badge} title={t('section.badge', { status: label })}>
      <StatusDot status={status} label={label} />
      <span className={css.badgeLabel}>{label}</span>
    </span>
  )
}

/**
 * Render what one reading concludes.
 *
 * A readable record states its own text, or the settlement that carries none; a
 * block with no readable record states the identity the fold reported for it,
 * verbatim and with no code invented in its place.
 * @param props - the reading and the copy seat.
 * @returns the conclusion element, or the statement of why there is none.
 */
export function GbdOutcome({ reading, t }: GbdResultProps) {
  if (reading.kind === 'failed') {
    return <span className={css.error}>{t('failed.code', { code: reading.code })}</span>
  }
  if (reading.kind === 'unreadable') {
    return (
      <>
        <span className={css.error}>{t('failed.code', { code: RESULT_UNREADABLE })}</span>
        <span className={css.muted}>{t('unreadable.detail')}</span>
      </>
    )
  }
  if (reading.kind === 'cancelled') return <span className={css.muted}>{t('status.detail.cancelled')}</span>
  if (reading.kind === 'stopped') return <span className={css.muted}>{t('status.detail.interrupted')}</span>
  return <Conclusion conclusion={reading.record.conclusion} t={t} />
}

/**
 * Render the whole record one reading presents.
 * @param props - the reading and the copy seat.
 * @returns the dialog's content.
 */
export function GbdResult({ reading, t }: GbdResultProps) {
  const topic = reading.topic === undefined
    ? t('card.topicUnavailable')
    : t('section.conclusion.forTopic', { topic: reading.topic })
  return (
    <div className={css.result} data-gbd-result={reading.kind}>
      <div className={css.headline}>
        <GbdStatusBadge reading={reading} t={t} />
        <span className={css.topic}>{topic}</span>
      </div>
      <Block title={t('section.conclusion')}>
        <GbdOutcome reading={reading} t={t} />
      </Block>
      {reading.kind === 'result' && <RecordSections record={reading.record} t={t} />}
      {/* No artifact producer is wired: the section states that rather than
          disappearing, so the place a produced file will appear is part of the
          record. */}
      <Block title={t('section.artifacts')}>
        <span className={css.muted}>{t('artifacts.none')}</span>
      </Block>
    </div>
  )
}

/** The conclusion section's own line, stated from the record. */
function Conclusion({ conclusion, t }: { conclusion: GbdConclusionReading; t: TaoluResearchT }) {
  if (conclusion.kind === 'text') return <span className={css.text}>{conclusion.text}</span>
  if (conclusion.kind === 'no_match') return <span className={css.muted}>{t('noMatch.detail')}</span>
  if (conclusion.kind === 'failed') {
    return (
      <>
        <span className={css.error}>{t('failed.code', { code: conclusion.code })}</span>
        {conclusion.message !== '' && <span className={css.muted}>{conclusion.message}</span>}
      </>
    )
  }
  return <span className={css.muted}>{t('noConclusion')}</span>
}

/** One titled block of the record. */
function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={css.block}>
      <h3 className={css.blockTitle}>{title}</h3>
      {children}
    </section>
  )
}

/** The limits, evidence, literature, and query sections of a readable record. */
function RecordSections({ record, t }: { record: GbdResultRecord; t: TaoluResearchT }) {
  const evidenceCount = record.sources.length + (record.query === undefined ? 0 : 1)
  return (
    <>
      <Block title={t('section.limitations')}>
        <p className={css.blockNote}>{t('section.limitations.title')}</p>
        {record.limitations.length === 0
          ? <span className={css.muted}>{t('noLimitations')}</span>
          : <ul className={css.list}>{record.limitations.map(line => <li key={line}>{line}</li>)}</ul>}
      </Block>
      <p className={css.roster}>{t('section.evidence', { n: String(evidenceCount) })}</p>
      <Block title={t('section.evidenceTable')}>
        {record.sources.length === 0
          ? <span className={css.muted}>{t('section.empty')}</span>
          : (
            <ul className={css.list}>
              {record.sources.map(row => (
                <EvidenceRow key={`${row.workbook}:${row.sheet}:${row.rowNumber}`} row={row} t={t} />
              ))}
            </ul>
          )}
      </Block>
      <Block title={t('section.evidencePubmed')}>
        <Articles articles={record.query?.articles ?? []} t={t} />
      </Block>
      <Block title={t('section.query')}>
        <Query query={record.query} t={t} />
      </Block>
    </>
  )
}

/** One evidence row this run matched, with the cells the workbook retained. */
function EvidenceRow({ row, t }: { row: TaoluGbdEvidenceRow; t: TaoluResearchT }) {
  return (
    <li className={css.entry}>
      <span className={css.entryLabel}>{row.label}</span>
      <span className={css.muted}>{t('evidence.matchedField', { field: t(MATCH_FIELD_KEYS[row.matchedField]) })}</span>
      <span className={css.muted}>{t('evidence.row', { sheet: row.sheet, row: String(row.rowNumber) })}</span>
      <span className={css.muted}>
        {t('evidence.source', { workbook: row.workbook, modifiedAt: row.workbookModifiedAt })}
      </span>
      {row.cells.length === 0
        ? <span className={css.muted}>{t('evidence.noCells')}</span>
        : (
          <dl className={css.cells}>
            {row.cells.map(cell => (
              <div key={cell.column} className={css.cell}>
                <dt className={css.cellColumn}>{cell.column}</dt>
                <dd className={css.cellValue}>{cell.value}</dd>
              </div>
            ))}
          </dl>
        )}
    </li>
  )
}

/** The articles the PubMed check read, or the statement that it read none. */
function Articles({ articles, t }: { articles: readonly TaoluGbdArticle[]; t: TaoluResearchT }) {
  if (articles.length === 0) return <span className={css.muted}>{t('section.empty')}</span>
  return (
    <ul className={css.list}>
      {articles.map(article => (
        <li key={article.pmid} className={css.entry}>
          <span className={css.entryLabel}>{article.title}</span>
          <span className={css.muted}>
            {t('query.articlePmid', { pmid: article.pmid })}
            {!article.abstractRead && ` · ${t('query.articleNoAbstract')}`}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** The one PubMed request the run issued, with its bounded result and warnings. */
function Query({ query, t }: { query: TaoluGbdQueryRecord | undefined; t: TaoluResearchT }) {
  if (query === undefined) return <span className={css.muted}>{t('query.none')}</span>
  return (
    <div className={css.query}>
      <Row label={t('query.database')} value={query.database} />
      <Row label={t('query.term')} value={query.term} />
      <Row label={t('query.url')} value={query.requestUrl} />
      {query.articlesRequestUrl !== null && <Row label={t('query.articlesUrl')} value={query.articlesRequestUrl} />}
      <Row label={t('query.statusCode')} value={String(query.statusCode)} />
      <Row label={t('query.retrievedAt')} value={query.retrievedAt} />
      {query.totalCount !== null && <Row label={t('query.totalCount')} value={String(query.totalCount)} />}
      <Row
        label={t('query.attempts', {
          search: String(query.searchAttempts),
          articles: String(query.articleAttempts ?? 0),
        })}
        value={t(READING_SCOPE_KEYS[query.readingScope])}
      />
      <Row label={t('query.articles')} value={String(query.articles.length)} />
      {query.pmidsTruncated && <span className={css.attention}>{t('query.pmidsTruncated')}</span>}
      {query.articlesTruncated && <span className={css.attention}>{t('query.truncated')}</span>}
      {query.unavailableReason !== null && (
        <span className={css.attention}>
          {t('query.unavailable', { code: query.unavailableReason.code })}
          {' '}
          {query.unavailableReason.message}
        </span>
      )}
    </div>
  )
}

/** One labelled fact of the query record. */
function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className={css.row}>
      <span className={css.rowLabel}>{label}</span>
      <span className={css.rowValue}>{value}</span>
    </div>
  )
}
