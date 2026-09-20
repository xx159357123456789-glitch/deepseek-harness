/**
 * The FAERS signal module's workspace: the keyword control, then the reading
 * of the run the Host folded.
 *
 * Everything shown is a durable field of the `taoluFaers` record. A `no_match`
 * settlement is presented as its own state — the database was reached and
 * matched nothing — never as a failure, and a source that could not be reached
 * is presented as the failure it is. The conclusion is the record's own text
 * verbatim.
 *
 * The one verb here hands a localized request to the owning Session's own
 * composer input path, so this package talks to no Remote, HTTP endpoint, or
 * capability of its own.
 */

import { useState, type ReactNode } from 'react'
import { clsx } from 'clsx'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { IconSearchOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { FaersSection, TaoluFaersPresentedRun, TaoluFaersProjection } from '@deepseek-ai/dsh-tool-faers/types'
import {
  FAERS_KEYWORD_LIMIT, FAERS_OUTCOME_KEYS, FAERS_SECTION_KEYS, FAERS_STATUS_KEYS, faersStatusDetailKey,
  faersViewOf, type FaersView,
} from './faers-view.ts'
import { composerIsFree } from './TaoluResearchPanel.tsx'
import type { TaoluResearchKey } from './locales.ts'
import css from './RecordWorkspace.module.css'

/** The workspace's translate thunk. */
type FaersT = PropsLocale<'taoluResearch'>['t']

/** Props of the FAERS workspace: liveness, the projection, composer availability, submit verb, copy. */
export interface FaersWorkspaceProps extends PropsLocale<'taoluResearch'> {
  /** Whether the owning Session is still running; what separates `running` from `interrupted`. */
  running: boolean
  /** The accepted `taoluFaers` projection, or `undefined` while the capability is absent. */
  projection: TaoluFaersProjection | undefined
  /** Whether the Session composer holds nothing this panel would have to replace. */
  composerFree: boolean
  /** Submit one FAERS precheck through the owning Session's composer input. */
  onSubmitRequest(request: string): void
}

/** Full props of the page: the tab's runtime share and the locale seat. */
export type FaersResearchPanelProps =
  PropsRuntime<'sidebar.right.pane.tab'>
  & PropsLocale<'taoluResearch'>

/**
 * Render the right column's FAERS signal page.
 * @param props - the Session standard kit and copy.
 * @returns the page element.
 */
export function FaersResearchPanel({ useSession, useProjection, useInput, inputActions, t }: FaersResearchPanelProps) {
  const running = useSession(state => state.running)
  const input = useInput(state => state)
  const projection = useProjection('taoluFaers')
  return (
    <section className={css.page} aria-label={t('faers.title')}>
      <FaersWorkspace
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
 * @param query - the keyword as typed.
 * @param t - the workspace's translate thunk.
 * @returns the composed request, or an empty string when the keyword is blank.
 */
export function composeFaersRequest(query: string, t: FaersT): string {
  const trimmed = query.trim()
  if (trimmed === '') return ''
  return t('faers.request', { query: trimmed })
}

/**
 * Render the FAERS workspace.
 * @param props - liveness, projection, composer availability, submit verb, and copy.
 * @returns the workspace element.
 */
export function FaersWorkspace({ running, projection, composerFree, onSubmitRequest, t }: FaersWorkspaceProps) {
  const view = faersViewOf(projection, running)
  return (
    <>
      <FaersControls composerFree={composerFree} onSubmitRequest={onSubmitRequest} t={t} />
      {view.kind === 'empty' ? <EmptyRun t={t} /> : <RunRecord view={view} t={t} />}
    </>
  )
}

/** The keyword control; it refuses rather than replacing a composer in use. */
function FaersControls({ composerFree, onSubmitRequest, t }: {
  composerFree: boolean
  onSubmitRequest: (request: string) => void
  t: FaersT
}) {
  const [query, setQuery] = useState('')
  const [error, setError] = useState<'empty' | 'tooLong' | undefined>(undefined)
  const trimmed = query.trim()
  const submit = () => {
    if (!composerFree) return
    if (trimmed === '') {
      setError('empty')
      return
    }
    // The bound is this panel's copy of the Host's keyword ceiling; a shorter
    // deployment bound still rejects at the Host.
    if (trimmed.length > FAERS_KEYWORD_LIMIT) {
      setError('tooLong')
      return
    }
    setError(undefined)
    onSubmitRequest(composeFaersRequest(query, t))
  }
  return (
    <div className={css.controls}>
      <p className={css.controlsTitle}>{t('faers.title')}</p>
      <p className={css.intro}>{t('faers.intro')}</p>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('faers.field')}</span>
        <input
          className={css.input}
          type="text"
          value={query}
          placeholder={t('faers.field.placeholder')}
          aria-label={t('faers.field.aria')}
          onChange={(event) => {
            setQuery(event.target.value)
            setError(undefined)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit()
          }}
        />
      </label>
      <p className={clsx(css.counter, trimmed.length > FAERS_KEYWORD_LIMIT ? css.counterOver : undefined)} role="status">
        {t('faers.counter', { used: String(trimmed.length), limit: String(FAERS_KEYWORD_LIMIT) })}
      </p>
      <p className={css.detail}>{t('faers.draftLifetime')}</p>
      {error !== undefined && <p className={css.error} role="alert">{t(ERROR_KEYS[error])}</p>}
      {!composerFree && <p className={css.attention} role="status">{t('faers.composerBusy')}</p>}
      <button type="button" className={css.start} disabled={!composerFree} onClick={submit}>
        <IconSearchOutline16 className={css.startGlyph} size={14} />
        {t('faers.start')}
      </button>
    </div>
  )
}

/** Localized message key for each refusal the controls can report. */
const ERROR_KEYS = {
  empty: 'faers.needInput',
  tooLong: 'faers.tooLong',
} as const satisfies Record<'empty' | 'tooLong', TaoluResearchKey>

/** The state a Session with no FAERS record shows. */
function EmptyRun({ t }: { t: FaersT }) {
  return (
    <div className={css.empty}>
      <p className={css.emptyTitle}>{t('faers.empty.title')}</p>
      <p className={css.detail}>{t('faers.empty.detail')}</p>
    </div>
  )
}

/**
 * One presented run, in the order the panel contract fixes: the status it
 * settled with, the request it carried, the record's own conclusion, the facet
 * families it counted, the source evidence, and the limits it states.
 */
function RunRecord({ view, t }: { view: Extract<FaersView, { kind: 'run' }>; t: FaersT }) {
  const { run, status } = view
  const record = run.result
  const sections = record?.sections ?? []
  const limitations = record?.limitations ?? []
  return (
    <>
      <Section title={t('faers.section.status')}>
        <p className={css.badge}><span className={css.badgeLabel}>{t(FAERS_STATUS_KEYS[status])}</span></p>
        {detailLine(status, t)}
        {run.error !== undefined && (
          <>
            <p className={css.error}>{t('failed.code', { code: run.error.code })}</p>
            {run.error.message !== '' && <p className={css.muted}>{run.error.message}</p>}
          </>
        )}
      </Section>
      <Section title={t('faers.section.input')}>
        {run.input.query === ''
          ? <p className={css.muted}>{t('faers.input.unavailable')}</p>
          : (
            <>
              <p className={css.text}>{t('faers.input.query', { query: run.input.query })}</p>
              {run.input.mode !== '' && <p className={css.muted}>{t('faers.input.mode', { mode: run.input.mode })}</p>}
            </>
          )}
      </Section>
      <Section title={t('faers.section.reading')}>
        {record === undefined
          ? <p className={css.muted}>{t('faers.conclusion.none')}</p>
          : (
            <>
              <p className={css.muted}>{t(FAERS_OUTCOME_KEYS[record.outcome])}</p>
              <p className={css.text}>{record.conclusion}</p>
              {record.matchedReportCount === null
                ? <p className={css.muted}>{t('faers.matched.none')}</p>
                : <p className={css.muted}>{t('faers.matched', { count: String(record.matchedReportCount) })}</p>}
            </>
          )}
      </Section>
      <Section title={t('faers.section.facets', { n: String(sections.length) })}>
        {sections.length === 0
          ? <p className={css.muted}>{t('faers.facets.none')}</p>
          : <Facets sections={sections} t={t} />}
      </Section>
      <Section title={t('faers.section.evidence')}>
        {record === undefined
          ? <p className={css.muted}>{t('faers.evidence.none')}</p>
          : (
            <>
              <p className={css.text}>{t('faers.evidence.source', {
                id: record.source.id, locator: record.source.locator, version: record.source.version,
              })}</p>
              <p className={css.muted}>{t('faers.evidence.retrievedAt', { at: record.retrievedAt })}</p>
            </>
          )}
      </Section>
      <Section title={t('faers.section.limitations')}>
        <div className={css.limits}>
          <p className={css.limitsTitle}>{t('faers.section.limitations.title')}</p>
          {limitations.length === 0
            ? <p className={css.muted}>{t('faers.limitations.none')}</p>
            : <ul className={css.list}>{limitations.map(line => <li key={line}>{line}</li>)}</ul>}
        </div>
      </Section>
    </>
  )
}

/** One facet family: its own name over its label/report-count buckets. */
function Facets({ sections, t }: { sections: readonly FaersSection[]; t: FaersT }) {
  return (
    <ul className={css.list}>
      {sections.map(section => (
        <li key={section.kind} className={css.article}>
          <p className={css.articleTitle}>{t('faers.facet.entry', {
            kind: t(FAERS_SECTION_KEYS[section.kind]), n: String(section.buckets.length),
          })}</p>
          <ul className={css.list}>
            {section.buckets.map(bucket => (
              <li key={bucket.label}>
                <p className={css.muted}>{t('faers.bucket.entry', {
                  label: bucket.label, count: String(bucket.reportCount),
                })}</p>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  )
}

/**
 * The one-line meaning of a status whose label alone does not carry it.
 * @param status - the presented status.
 * @param t - the workspace's translate thunk.
 * @returns the detail line, or null for a status the record itself explains.
 */
function detailLine(status: TaoluFaersPresentedRun['status'], t: FaersT): ReactNode {
  const key = faersStatusDetailKey(status)
  return key === undefined ? null : <p className={css.detail}>{t(key)}</p>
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
