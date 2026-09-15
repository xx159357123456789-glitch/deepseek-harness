/**
 * The bibliometrics module's workspace: the topic control, then the reading of
 * the run the Host folded.
 *
 * Everything shown is a durable field of the `taoluLit` record. A field an
 * outcome did not reach is presented as absent rather than as a zero, and the
 * conclusion is the record's own text verbatim: this panel translates nothing
 * and computes no coverage judgement of its own.
 *
 * The one verb here hands a localized request to the owning Session's own
 * composer input path — the same draft write and submit the GBD and scheme-answer
 * panels perform — so this package talks to no Remote, HTTP endpoint, or
 * capability of its own.
 */

import { useState, type ReactNode } from 'react'
import { clsx } from 'clsx'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { IconSearchOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  TaoluLitArticle, TaoluLitProjection, TaoluLitSimilarTopic,
} from '@deepseek-ai/dsh-tool-literature/types'
import {
  LIT_OUTCOME_KEYS, LIT_STATUS_KEYS, LIT_QUERY_LIMIT, evidenceKeyOf, litViewOf, type LitView,
} from './lit-view.ts'
import { composerIsFree } from './TaoluResearchPanel.tsx'
import type { TaoluResearchKey } from './locales.ts'
import css from './LitWorkspace.module.css'

/** The workspace's translate thunk. */
type LitT = PropsLocale<'taoluResearch'>['t']

/** Props of the bibliometrics workspace: liveness, the projection, composer availability, submit verb, copy. */
export interface LitWorkspaceProps extends PropsLocale<'taoluResearch'> {
  /** Whether the owning Session is still running; what separates `running` from `interrupted`. */
  running: boolean
  /** The accepted `taoluLit` projection, or `undefined` while the capability is absent. */
  projection: TaoluLitProjection | undefined
  /** Whether the Session composer holds nothing this panel would have to replace. */
  composerFree: boolean
  /** Submit one literature request through the owning Session's composer input. */
  onSubmitRequest(request: string): void
}

/** Full props of the page: the tab's runtime share and the locale seat. */
export type LitResearchPanelProps =
  PropsRuntime<'sidebar.right.pane.tab'>
  & PropsLocale<'taoluResearch'>

/**
 * Render the right column's bibliometrics page: the tab's own reads, then the
 * workspace over them.
 *
 * The reads are the page's, not the workspace's, so the workspace stays a pure
 * function of values a test can hand it directly.
 * @param props - the Session standard kit and copy.
 * @returns the page element.
 */
export function LitResearchPanel({ useSession, useProjection, useInput, inputActions, t }: LitResearchPanelProps) {
  const running = useSession(state => state.running)
  const input = useInput(state => state)
  const projection = useProjection('taoluLit')
  return (
    <section className={css.page} aria-label={t('lit.title')}>
      <LitWorkspace
        running={running}
        projection={projection as TaoluLitProjection | undefined}
        composerFree={composerIsFree(input)}
        onSubmitRequest={(request) => {
          inputActions.setDraft(request)
          inputActions.submit()
        }}
        t={t}
      />
    </section>
  )
}

/**
 * The one request string a topic submits.
 *
 * The same value the counter reports, the guard measures, and the composer
 * receives, so the three can never disagree about what is being submitted. The
 * message names the tool the model is asked for, in Chinese, as the request the
 * product's own workflow expects.
 * @param topic - the topic as typed.
 * @param t - the workspace's translate thunk.
 * @returns the composed request, or an empty string when the topic is blank.
 */
export function composeLitRequest(topic: string, t: LitT): string {
  const trimmed = topic.trim()
  if (trimmed === '') return ''
  return t('lit.request', { topic: trimmed })
}

/**
 * Render the bibliometrics workspace.
 * @param props - liveness, projection, composer availability, submit verb, and copy.
 * @returns the workspace element.
 */
export function LitWorkspace({ running, projection, composerFree, onSubmitRequest, t }: LitWorkspaceProps) {
  const view = litViewOf(projection, running)
  return (
    <>
      <LitControls composerFree={composerFree} onSubmitRequest={onSubmitRequest} t={t} />
      {view.kind === 'empty' ? <EmptyRun t={t} /> : <RunRecord view={view} t={t} />}
    </>
  )
}

/**
 * The topic control.
 *
 * The request starts only while the Session composer is empty and idle: a
 * composer holding a draft, an attachment, or a submission in flight is the
 * user's, and this control refuses rather than replacing it.
 */
function LitControls({ composerFree, onSubmitRequest, t }: {
  composerFree: boolean
  onSubmitRequest: (request: string) => void
  t: LitT
}) {
  const [topic, setTopic] = useState('')
  const [error, setError] = useState<'empty' | 'tooLong' | undefined>(undefined)
  const trimmed = topic.trim()
  const request = composeLitRequest(topic, t)
  const submit = () => {
    if (!composerFree) return
    if (trimmed === '') {
      setError('empty')
      return
    }
    // The bound the Host declares is on the topic it receives as this call's
    // request field, so the guard measures the topic; the composed message is
    // what actually reaches the composer.
    if (trimmed.length > LIT_QUERY_LIMIT) {
      setError('tooLong')
      return
    }
    setError(undefined)
    onSubmitRequest(request)
  }
  return (
    <div className={css.controls}>
      <p className={css.controlsTitle}>{t('lit.title')}</p>
      <p className={css.intro}>{t('lit.intro')}</p>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('lit.topic')}</span>
        <input
          className={css.input}
          type="text"
          value={topic}
          placeholder={t('lit.topic.placeholder')}
          aria-label={t('lit.topic.aria')}
          onChange={(event) => {
            setTopic(event.target.value)
            setError(undefined)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit()
          }}
        />
      </label>
      {/* The count is the topic's own characters, which is the value the Host's
          `maxQueryChars` bounds. The bound is this panel's copy of the ceiling
          the Host declares; a deployment configured below it still rejects at the
          Host. */}
      <p className={clsx(css.counter, trimmed.length > LIT_QUERY_LIMIT ? css.counterOver : undefined)} role="status">
        {t('lit.counter', { used: String(trimmed.length), limit: String(LIT_QUERY_LIMIT) })}
      </p>
      <p className={css.detail}>{t('lit.draftLifetime')}</p>
      {error !== undefined && <p className={css.error} role="alert">{t(ERROR_KEYS[error])}</p>}
      {!composerFree && <p className={css.attention} role="status">{t('lit.composerBusy')}</p>}
      <button type="button" className={css.start} disabled={!composerFree} onClick={submit}>
        <IconSearchOutline16 className={css.startGlyph} size={14} />
        {t('lit.start')}
      </button>
    </div>
  )
}

/** Localized message key for each refusal the controls can report. */
const ERROR_KEYS = {
  empty: 'lit.needTopic',
  tooLong: 'lit.tooLong',
} as const satisfies Record<'empty' | 'tooLong', TaoluResearchKey>

/** The state a Session with no literature record shows. */
function EmptyRun({ t }: { t: LitT }) {
  return (
    <div className={css.empty}>
      <p className={css.emptyTitle}>{t('lit.empty.title')}</p>
      <p className={css.detail}>{t('lit.empty.detail')}</p>
    </div>
  )
}

/**
 * One presented run, in the order the panel contract fixes: the status it
 * settled with, the literature volume with its source, the coverage judgement,
 * the candidate articles, the similar topics, the record's own conclusion, and
 * the limits it states.
 */
function RunRecord({ view, t }: { view: Extract<LitView, { kind: 'run' }>; t: LitT }) {
  const { run, status } = view
  return (
    <>
      <Section title={t('lit.section.status')}>
        <p className={css.badge}>
          <span className={css.badgeLabel}>{t(LIT_STATUS_KEYS[status])}</span>
        </p>
        {status === 'running' && <p className={css.detail}>{t('lit.status.running.detail')}</p>}
        {status === 'interrupted' && <p className={css.detail}>{t('lit.status.interrupted.detail')}</p>}
        {status === 'no_results' && <p className={css.detail}>{t('lit.status.noResults.detail')}</p>}
        {status === 'conditional' && <p className={css.detail}>{t('lit.status.conditional.detail')}</p>}
        {status === 'cancelled' && <p className={css.detail}>{t('lit.status.cancelled.detail')}</p>}
        {run.topic !== undefined && run.topic !== '' && (
          <p className={css.detail}>{t('lit.topicOf', { topic: run.topic })}</p>
        )}
        {run.outcome !== undefined && <p className={css.muted}>{t(LIT_OUTCOME_KEYS[run.outcome])}</p>}
        {run.error !== undefined && (
          <>
            <p className={css.error}>{t('failed.code', { code: run.error.code })}</p>
            {run.error.message !== '' && <p className={css.muted}>{run.error.message}</p>}
          </>
        )}
      </Section>
      <Section title={t('lit.section.volume')}>
        {run.volume === undefined
          ? <p className={css.muted}>{t('lit.volume.none')}</p>
          : (
            <>
              <p className={css.text}>{t('lit.volume.total', { total: String(run.volume.totalResults) })}</p>
              <p className={css.muted}>{t('lit.volume.source', { source: run.volume.source })}</p>
              <p className={css.muted}>{t('lit.volume.retrievedAt', { at: run.volume.retrievedAt })}</p>
            </>
          )}
        {/* The locator is the record's own evidence of where the reading came
            from, so it is stated verbatim with the version of the descriptor it
            was read under: a reader reproducing this run needs both. */}
        {run.source !== undefined && (
          <>
            <p className={css.text}>{run.source.locator}</p>
            <p className={css.muted}>
              {t('lit.source.version', { id: run.source.id, version: String(run.source.version) })}
            </p>
          </>
        )}
        {run.query !== undefined && run.query !== '' && (
          <p className={css.muted}>{t('lit.volume.query', { query: run.query })}</p>
        )}
      </Section>
      <Section title={t('lit.section.coverage')}>
        {run.duplicateCheck === undefined
          ? <p className={css.muted}>{t('lit.coverage.none')}</p>
          : (
            <>
              <p className={css.text}>
                {t('lit.coverage.level', { level: coverageWord(run.duplicateCheck.evidenceLevel, t) })}
              </p>
              <p className={css.muted}>{t('lit.coverage.notDuplicate')}</p>
              <p className={css.muted}>
                {t('lit.coverage.detail', { total: String(run.duplicateCheck.totalResults) })}
              </p>
            </>
          )}
      </Section>
      <Section title={t('lit.section.articles', { n: String(run.topArticles?.length ?? 0) })}>
        {(run.topArticles ?? []).length === 0
          ? <p className={css.muted}>{t('lit.articles.none')}</p>
          : <Articles articles={run.topArticles ?? []} t={t} />}
      </Section>
      <Section title={t('lit.section.similar', { n: String(run.similarTopics?.length ?? 0) })}>
        {(run.similarTopics ?? []).length === 0
          ? <p className={css.muted}>{t('lit.similar.none')}</p>
          : <SimilarTopics topics={run.similarTopics ?? []} t={t} />}
      </Section>
      <Section title={t('lit.section.conclusion')}>
        {run.conclusion === undefined || run.conclusion === ''
          ? <p className={css.muted}>{t('lit.conclusion.none')}</p>
          : <p className={css.text}>{run.conclusion}</p>}
      </Section>
      <Section title={t('lit.section.limitations')}>
        <div className={css.limits}>
          <p className={css.limitsTitle}>{t('lit.section.limitations.title')}</p>
          {(run.limitations ?? []).length === 0
            ? <p className={css.muted}>{t('lit.limitations.none')}</p>
            : (
              <ul className={css.list}>
                {(run.limitations ?? []).map(line => <li key={line}>{line}</li>)}
              </ul>
            )}
        </div>
      </Section>
    </>
  )
}

/**
 * The word for one coverage level.
 *
 * A level this build has no label for is stated by the raw value it read: that
 * keeps a record written by another build readable without inventing a word for
 * it.
 * @param level - the level the record reported.
 * @param t - the workspace's translate thunk.
 * @returns the localized word, or the raw level.
 */
function coverageWord(level: string, t: LitT): string {
  const key = evidenceKeyOf(level)
  return key === undefined ? level : t(key)
}

/** One candidate article: its identifier, title, journal, and year, each when the record carries it. */
function Articles({ articles, t }: { articles: readonly TaoluLitArticle[]; t: LitT }) {
  return (
    <ul className={css.list}>
      {articles.map(article => (
        <li key={article.pmid} className={css.article}>
          <p className={css.articleTitle}>{article.title}</p>
          <p className={css.muted}>{t('lit.article.pmid', { pmid: article.pmid })}</p>
          {article.journal !== null && article.journal !== '' && (
            <p className={css.muted}>{t('lit.article.journal', { journal: article.journal })}</p>
          )}
          {article.year !== null && article.year !== '' && (
            <p className={css.muted}>{t('lit.article.year', { year: article.year })}</p>
          )}
        </li>
      ))}
    </ul>
  )
}

/** One neighbouring topic: its own count and the ratio the record measured. */
function SimilarTopics({ topics, t }: { topics: readonly TaoluLitSimilarTopic[]; t: LitT }) {
  return (
    <ul className={css.list}>
      {topics.map(topic => (
        <li key={topic.topic} className={css.article}>
          <p className={css.articleTitle}>{topic.topic}</p>
          <p className={css.muted}>
            {t('lit.similar.measured', {
              total: String(topic.totalResults),
              ratio: topic.ratio.toFixed(2),
            })}
          </p>
        </li>
      ))}
    </ul>
  )
}

/** One titled block of the run record. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={css.section}>
      <h3 className={css.sectionTitle}>{title}</h3>
      {children}
    </section>
  )
}
