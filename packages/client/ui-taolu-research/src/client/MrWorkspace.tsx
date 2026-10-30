/**
 * The Mendelian-randomization module's workspace: the keyword control, then the
 * reading of the run the Host folded.
 *
 * Everything shown is a durable field of the `taoluMr` record: the per-catalog
 * read stamps, the candidate entries with their stored licensing status and
 * provenance, the catalogue-summary or search settlement, and the limits. A
 * `no_match` and a `need_english_query` settlement are presented as the
 * distinct answers they are, never as failures.
 *
 * The one verb here hands a localized request to the owning Session's own
 * composer input path, so this package talks to no Remote, HTTP endpoint, or
 * capability of its own.
 */

import { useState, type ReactNode } from 'react'
import { clsx } from 'clsx'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { IconSearchOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  TaoluMrMatch, TaoluMrPresentedRun, TaoluMrProjection, TaoluMrSourceStamp,
} from '@deepseek-ai/dsh-tool-mr/types'
import {
  MR_QUERY_LIMIT, MR_STATUS_KEYS, mrStatusDetailKey, mrViewOf, type MrView,
} from './mr-view.ts'
import { composerIsFree } from './TaoluResearchPanel.tsx'
import type { TaoluResearchKey } from './locales.ts'
import css from './RecordWorkspace.module.css'

/** The workspace's translate thunk. */
type MrT = PropsLocale<'taoluResearch'>['t']

/** Props of the MR workspace: liveness, the projection, composer availability, submit verb, copy. */
export interface MrWorkspaceProps extends PropsLocale<'taoluResearch'> {
  /** Whether the owning Session is still running; what separates `running` from `interrupted`. */
  running: boolean
  /** The accepted `taoluMr` projection, or `undefined` while the capability is absent. */
  projection: TaoluMrProjection | undefined
  /** Whether the Session composer holds nothing this panel would have to replace. */
  composerFree: boolean
  /** Submit one catalog search through the owning Session's composer input. */
  onSubmitRequest(request: string): void
}

/** Full props of the page: the tab's runtime share and the locale seat. */
export type MrResearchPanelProps =
  PropsRuntime<'taolu.workbench.module'>
  & PropsLocale<'taoluResearch'>

/**
 * Render the right column's Mendelian-randomization page.
 * @param props - the Session standard kit and copy.
 * @returns the page element.
 */
export function MrResearchPanel({ useSession, useProjection, useInput, inputActions, t }: MrResearchPanelProps) {
  const running = useSession(state => state.running)
  const input = useInput(state => state)
  const projection = useProjection('taoluMr')
  return (
    <section className={css.page} aria-label={t('mr.title')}>
      <MrWorkspace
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
export function composeMrRequest(query: string, t: MrT): string {
  const trimmed = query.trim()
  if (trimmed === '') return ''
  return t('mr.request', { query: trimmed })
}

/**
 * Render the MR workspace.
 * @param props - liveness, projection, composer availability, submit verb, and copy.
 * @returns the workspace element.
 */
export function MrWorkspace({ running, projection, composerFree, onSubmitRequest, t }: MrWorkspaceProps) {
  const view = mrViewOf(projection, running)
  return (
    <>
      <MrControls composerFree={composerFree} onSubmitRequest={onSubmitRequest} t={t} />
      {view.kind === 'empty' ? <EmptyRun t={t} /> : <RunRecord view={view} t={t} />}
    </>
  )
}

/** The keyword control; it refuses rather than replacing a composer in use. */
function MrControls({ composerFree, onSubmitRequest, t }: {
  composerFree: boolean
  onSubmitRequest: (request: string) => void
  t: MrT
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
    if (trimmed.length > MR_QUERY_LIMIT) {
      setError('tooLong')
      return
    }
    setError(undefined)
    onSubmitRequest(composeMrRequest(query, t))
  }
  return (
    <div className={css.controls}>
      <p className={css.controlsTitle}>{t('mr.title')}</p>
      <p className={css.intro}>{t('mr.intro')}</p>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('mr.field')}</span>
        <input
          className={css.input}
          type="text"
          value={query}
          placeholder={t('mr.field.placeholder')}
          aria-label={t('mr.field.aria')}
          onChange={(event) => {
            setQuery(event.target.value)
            setError(undefined)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit()
          }}
        />
      </label>
      <p className={clsx(css.counter, trimmed.length > MR_QUERY_LIMIT ? css.counterOver : undefined)} role="status">
        {t('mr.counter', { used: String(trimmed.length), limit: String(MR_QUERY_LIMIT) })}
      </p>
      <p className={css.detail}>{t('mr.draftLifetime')}</p>
      {error !== undefined && <p className={css.error} role="alert">{t(ERROR_KEYS[error])}</p>}
      {!composerFree && <p className={css.attention} role="status">{t('mr.composerBusy')}</p>}
      <button type="button" className={css.start} disabled={!composerFree} onClick={submit}>
        <IconSearchOutline16 className={css.startGlyph} size={14} />
        {t('mr.start')}
      </button>
    </div>
  )
}

/** Localized message key for each refusal the controls can report. */
const ERROR_KEYS = {
  empty: 'mr.needInput',
  tooLong: 'mr.tooLong',
} as const satisfies Record<'empty' | 'tooLong', TaoluResearchKey>

/** The state a Session with no MR record shows. */
function EmptyRun({ t }: { t: MrT }) {
  return (
    <div className={css.empty}>
      <p className={css.emptyTitle}>{t('mr.empty.title')}</p>
      <p className={css.detail}>{t('mr.empty.detail')}</p>
    </div>
  )
}

/**
 * One presented run, in the order the panel contract fixes: the status it
 * settled with, the keyword it searched, the record's own conclusion, the
 * catalog reads behind it, the candidate entries, and the limits it states.
 */
function RunRecord({ view, t }: { view: Extract<MrView, { kind: 'run' }>; t: MrT }) {
  const { run, status } = view
  const result = run.result
  const sources = result?.sources ?? []
  const matches = result?.matches ?? []
  const limitations = result?.limitations ?? []
  return (
    <>
      <Section title={t('mr.section.status')}>
        <p className={css.badge}><span className={css.badgeLabel}>{t(MR_STATUS_KEYS[status])}</span></p>
        {detailLine(status, t)}
        {run.error !== undefined && (
          <>
            <p className={css.error}>{t('failed.code', { code: run.error.code })}</p>
            {run.error.message !== '' && <p className={css.muted}>{run.error.message}</p>}
          </>
        )}
      </Section>
      <Section title={t('mr.section.input')}>
        {run.input.query === ''
          ? <p className={css.muted}>{t('mr.input.summary')}</p>
          : <p className={css.text}>{t('mr.input.query', { query: run.input.query })}</p>}
      </Section>
      <Section title={t('mr.section.reading')}>
        {result === undefined
          ? <p className={css.muted}>{t('mr.conclusion.none')}</p>
          : (
            <>
              <p className={css.text}>{result.conclusion}</p>
              <p className={css.muted}>{t('mr.matches.total', { total: String(result.matchedTotal) })}</p>
              {result.matchesTruncated && <p className={css.attention}>{t('mr.matches.truncated')}</p>}
              <p className={css.muted}>{t('mr.evidence.queriedAt', { at: result.queriedAt })}</p>
            </>
          )}
      </Section>
      <Section title={t('mr.section.sources')}>
        {sources.length === 0
          ? <p className={css.muted}>{t('mr.source.none')}</p>
          : <Sources sources={sources} t={t} />}
      </Section>
      <Section title={t('mr.section.matches', { n: String(matches.length) })}>
        {matches.length === 0
          ? <p className={css.muted}>{t('mr.matches.none')}</p>
          : <Matches matches={matches} t={t} />}
      </Section>
      <Section title={t('mr.section.limitations')}>
        <div className={css.limits}>
          <p className={css.limitsTitle}>{t('mr.section.limitations.title')}</p>
          {limitations.length === 0
            ? <p className={css.muted}>{t('mr.limitations.none')}</p>
            : <ul className={css.list}>{limitations.map(line => <li key={line}>{line}</li>)}</ul>}
        </div>
      </Section>
    </>
  )
}

/** One catalog read: which file, which sheet, and how many data rows it holds. */
function Sources({ sources, t }: { sources: readonly TaoluMrSourceStamp[]; t: MrT }) {
  return (
    <ul className={css.list}>
      {sources.map(source => (
        <li key={source.source} className={css.article}>
          <p className={css.articleTitle}>{t('mr.source.entry', {
            source: source.source, file: source.file, rows: String(source.totalDataRows),
          })}</p>
          <p className={css.muted}>{t('mr.source.provenance', { sha256: source.sha256, at: source.modifiedAt })}</p>
        </li>
      ))}
    </ul>
  )
}

/** One candidate entry: its accession and phenotype over its provenance. */
function Matches({ matches, t }: { matches: readonly TaoluMrMatch[]; t: MrT }) {
  return (
    <ul className={css.list}>
      {matches.map(match => (
        <li key={`${match.source}:${match.accession}:${String(match.rowNumber)}`} className={css.article}>
          <p className={css.articleTitle}>{t('mr.match.entry', {
            source: match.source, accession: match.accession, phenotype: match.phenotype,
          })}</p>
          <p className={css.muted}>{t('mr.match.file', {
            file: match.file, sheet: match.sheet, row: String(match.rowNumber), field: match.matchedField,
          })}</p>
          <p className={css.muted}>{t('mr.match.license', { status: match.licenseStatus })}</p>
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
function detailLine(status: TaoluMrPresentedRun['status'], t: MrT): ReactNode {
  const key = mrStatusDetailKey(status)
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
