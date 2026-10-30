/**
 * The cohort-dictionary module's workspace: the keyword control, then the
 * reading of the run the Host folded.
 *
 * Everything shown is a durable field of the `taoluCohortDictionary` record. A
 * field an outcome did not reach is presented as absent rather than as a zero,
 * and the conclusion is the record's own text verbatim: this panel translates
 * nothing and computes no match judgement of its own.
 *
 * The one verb here hands a localized request to the owning Session's own
 * composer input path — the same draft write and submit the other research
 * panels perform — so this package talks to no Remote, HTTP endpoint, or
 * capability of its own.
 */

import { useState, type ReactNode } from 'react'
import { clsx } from 'clsx'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { IconSearchOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  TaoluCohortHit, TaoluCohortPresentedRun, TaoluCohortProjection, TaoluCohortSource,
} from '@deepseek-ai/dsh-tool-cohort-dictionary/types'
import {
  COHORT_KEYWORD_LIMIT, COHORT_STATUS_KEYS, cohortStatusDetailKey, cohortViewOf, type CohortView,
} from './cohort-view.ts'
import { composerIsFree } from './TaoluResearchPanel.tsx'
import type { TaoluResearchKey } from './locales.ts'
import css from './CohortWorkspace.module.css'

/** The workspace's translate thunk. */
type CohortT = PropsLocale<'taoluResearch'>['t']

/** Props of the cohort-dictionary workspace: liveness, the projection, composer availability, submit verb, copy. */
export interface CohortWorkspaceProps extends PropsLocale<'taoluResearch'> {
  /** Whether the owning Session is still running; what separates `running` from `interrupted`. */
  running: boolean
  /** The accepted `taoluCohortDictionary` projection, or `undefined` while the capability is absent. */
  projection: TaoluCohortProjection | undefined
  /** Whether the Session composer holds nothing this panel would have to replace. */
  composerFree: boolean
  /** Submit one dictionary search through the owning Session's composer input. */
  onSubmitRequest(request: string): void
}

/** Full props of the page: the tab's runtime share and the locale seat. */
export type CohortResearchPanelProps =
  PropsRuntime<'taolu.workbench.module'>
  & PropsLocale<'taoluResearch'>

/**
 * Render the right column's cohort-dictionary page: the tab's own reads, then
 * the workspace over them.
 *
 * The reads are the page's, not the workspace's, so the workspace stays a pure
 * function of values a test can hand it directly.
 * @param props - the Session standard kit and copy.
 * @returns the page element.
 */
export function CohortResearchPanel({ useSession, useProjection, useInput, inputActions, t }: CohortResearchPanelProps) {
  const running = useSession(state => state.running)
  const input = useInput(state => state)
  const projection = useProjection('taoluCohortDictionary')
  return (
    <section className={css.page} aria-label={t('cohort.title')}>
      <CohortWorkspace
        running={running}
        projection={projection}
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
 * The one request string a keyword submits.
 *
 * The same value the counter reports, the guard measures, and the composer
 * receives, so the three can never disagree about what is being submitted. The
 * message names the tool the model is asked for, in Chinese, as the request the
 * product's own workflow expects.
 * @param keyword - the keyword as typed.
 * @param t - the workspace's translate thunk.
 * @returns the composed request, or an empty string when the keyword is blank.
 */
export function composeCohortRequest(keyword: string, t: CohortT): string {
  const trimmed = keyword.trim()
  if (trimmed === '') return ''
  return t('cohort.request', { keyword: trimmed })
}

/**
 * Render the cohort-dictionary workspace.
 * @param props - liveness, projection, composer availability, submit verb, and copy.
 * @returns the workspace element.
 */
export function CohortWorkspace({ running, projection, composerFree, onSubmitRequest, t }: CohortWorkspaceProps) {
  const view = cohortViewOf(projection, running)
  return (
    <>
      <CohortControls composerFree={composerFree} onSubmitRequest={onSubmitRequest} t={t} />
      {view.kind === 'empty' ? <EmptyRun t={t} /> : <RunRecord view={view} t={t} />}
    </>
  )
}

/**
 * The keyword control.
 *
 * The request starts only while the Session composer is empty and idle: a
 * composer holding a draft, an attachment, or a submission in flight is the
 * user's, and this control refuses rather than replacing it.
 */
function CohortControls({ composerFree, onSubmitRequest, t }: {
  composerFree: boolean
  onSubmitRequest: (request: string) => void
  t: CohortT
}) {
  const [keyword, setKeyword] = useState('')
  const [error, setError] = useState<'empty' | 'tooLong' | undefined>(undefined)
  const trimmed = keyword.trim()
  const request = composeCohortRequest(keyword, t)
  const submit = () => {
    if (!composerFree) return
    if (trimmed === '') {
      setError('empty')
      return
    }
    // The bound the Host declares is on the keyword it receives as this call's
    // request field, so the guard measures the keyword; the composed message is
    // what actually reaches the composer.
    if (trimmed.length > COHORT_KEYWORD_LIMIT) {
      setError('tooLong')
      return
    }
    setError(undefined)
    onSubmitRequest(request)
  }
  return (
    <div className={css.controls}>
      <p className={css.controlsTitle}>{t('cohort.title')}</p>
      <p className={css.intro}>{t('cohort.intro')}</p>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('cohort.keyword')}</span>
        <input
          className={css.input}
          type="text"
          value={keyword}
          placeholder={t('cohort.keyword.placeholder')}
          aria-label={t('cohort.keyword.aria')}
          onChange={(event) => {
            setKeyword(event.target.value)
            setError(undefined)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit()
          }}
        />
      </label>
      {/* The count is the keyword's own characters, which is the value the
          Host's `maxQueryChars` bounds. The bound is this panel's copy of the
          ceiling the Host declares; a deployment configured below it still
          rejects at the Host. */}
      <p className={clsx(css.counter, trimmed.length > COHORT_KEYWORD_LIMIT ? css.counterOver : undefined)} role="status">
        {t('cohort.counter', { used: String(trimmed.length), limit: String(COHORT_KEYWORD_LIMIT) })}
      </p>
      <p className={css.detail}>{t('cohort.draftLifetime')}</p>
      {error !== undefined && <p className={css.error} role="alert">{t(ERROR_KEYS[error])}</p>}
      {!composerFree && <p className={css.attention} role="status">{t('cohort.composerBusy')}</p>}
      <button type="button" className={css.start} disabled={!composerFree} onClick={submit}>
        <IconSearchOutline16 className={css.startGlyph} size={14} />
        {t('cohort.start')}
      </button>
    </div>
  )
}

/** Localized message key for each refusal the controls can report. */
const ERROR_KEYS = {
  empty: 'cohort.needKeyword',
  tooLong: 'cohort.tooLong',
} as const satisfies Record<'empty' | 'tooLong', TaoluResearchKey>

/** The state a Session with no dictionary search shows. */
function EmptyRun({ t }: { t: CohortT }) {
  return (
    <div className={css.empty}>
      <p className={css.emptyTitle}>{t('cohort.empty.title')}</p>
      <p className={css.detail}>{t('cohort.empty.detail')}</p>
    </div>
  )
}

/**
 * One presented run, in the order the panel contract fixes: the status it
 * settled with, the keyword it searched, the record's own conclusion, the hit
 * entries with their provenance, the two dictionary reads behind them, and the
 * limits it states.
 */
function RunRecord({ view, t }: { view: Extract<CohortView, { kind: 'run' }>; t: CohortT }) {
  const { run, status } = view
  const hits = run.hits ?? []
  const sources = run.sources ?? []
  const limitations = run.limitations ?? []
  return (
    <>
      <Section title={t('cohort.section.status')}>
        <p className={css.badge}>
          <span className={css.badgeLabel}>{t(COHORT_STATUS_KEYS[status])}</span>
        </p>
        {detailLine(status, t)}
        {run.error !== undefined && (
          <>
            <p className={css.error}>{t('failed.code', { code: run.error.code })}</p>
            {run.error.message !== '' && <p className={css.muted}>{run.error.message}</p>}
          </>
        )}
      </Section>
      <Section title={t('cohort.section.input')}>
        {run.input.keyword === ''
          ? <p className={css.muted}>{t('cohort.input.unavailable')}</p>
          : <p className={css.text}>{t('cohort.input.keyword', { keyword: run.input.keyword })}</p>}
      </Section>
      <Section title={t('cohort.section.reading')}>
        {run.conclusion === undefined || run.conclusion === ''
          ? <p className={css.muted}>{t('cohort.conclusion.none')}</p>
          : <p className={css.text}>{run.conclusion}</p>}
      </Section>
      <Section title={t('cohort.section.hits', { n: String(hits.length) })}>
        {run.totalMatches !== undefined
          && <p className={css.muted}>{t('cohort.matches.total', { total: String(run.totalMatches) })}</p>}
        {run.truncated === true && <p className={css.attention}>{t('cohort.matches.truncated')}</p>}
        {hits.length === 0
          ? <p className={css.muted}>{t('cohort.hits.none')}</p>
          : <Hits hits={hits} t={t} />}
      </Section>
      <Section title={t('cohort.section.sources')}>
        {sources.length === 0
          ? <p className={css.muted}>{t('cohort.source.none')}</p>
          : <Sources sources={sources} t={t} />}
      </Section>
      <Section title={t('cohort.section.limitations')}>
        <div className={css.limits}>
          <p className={css.limitsTitle}>{t('cohort.section.limitations.title')}</p>
          {limitations.length === 0
            ? <p className={css.muted}>{t('cohort.limitations.none')}</p>
            : (
              <ul className={css.list}>
                {limitations.map(line => <li key={line}>{line}</li>)}
              </ul>
            )}
        </div>
      </Section>
    </>
  )
}

/**
 * The one-line meaning of a status whose label alone does not carry it.
 * @param status - the presented status.
 * @param t - the workspace's translate thunk.
 * @returns the detail line, or null for a status the record itself explains.
 */
function detailLine(status: TaoluCohortPresentedRun['status'], t: CohortT): ReactNode {
  const key = cohortStatusDetailKey(status)
  return key === undefined ? null : <p className={css.detail}>{t(key)}</p>
}

/** One dictionary hit: the matched variable and the provenance to find it again. */
function Hits({ hits, t }: { hits: readonly TaoluCohortHit[]; t: CohortT }) {
  return (
    <ul className={css.list}>
      {hits.map(hit => (
        <li key={`${hit.queue}:${hit.variable}`} className={css.article}>
          <p className={css.articleTitle}>{t('cohort.hit.entry', {
            queue: hit.queue,
            variable: hit.variable,
            meaning: hit.meaning,
          })}</p>
          <p className={css.muted}>{t('cohort.hit.file', { file: hit.file, row: String(hit.rowNumber) })}</p>
        </li>
      ))}
    </ul>
  )
}

/** One dictionary read: which file, which decoding, and how many entries it holds. */
function Sources({ sources, t }: { sources: readonly TaoluCohortSource[]; t: CohortT }) {
  return (
    <ul className={css.list}>
      {sources.map(source => (
        <li key={source.queue} className={css.article}>
          <p className={css.articleTitle}>{t('cohort.source.entry', {
            queue: source.queue,
            file: source.file,
            records: String(source.records),
          })}</p>
          <p className={css.muted}>{source.encoding}</p>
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
