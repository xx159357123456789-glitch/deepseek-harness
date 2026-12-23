/**
 * The NHANES dictionary module's workspace: the keyword control, then the
 * reading of the run the Host folded.
 *
 * Everything shown is a durable field of the `taoluNhanesDictionary` record. A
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
  TaoluNhanesMatchRow, TaoluNhanesPresentedRun, TaoluNhanesProjection,
} from '@deepseek-ai/dsh-tool-nhanes-dictionary/types'
import {
  NHANES_KEYWORD_LIMIT, NHANES_STATUS_KEYS, nhanesStatusDetailKey, nhanesViewOf, type NhanesView,
} from './nhanes-view.ts'
import { composerIsFree } from './TaoluResearchPanel.tsx'
import { NhanesAnalysisDialog, type NhanesAnalysisDialogLabels } from './nhanes-dict/index.ts'
import { NhanesDictDialog } from './nhanes-dict/index.ts'
import type { TaoluResearchKey } from './locales.ts'
import css from './NhanesWorkspace.module.css'

/** The workspace's translate thunk. */
type NhanesT = PropsLocale<'taoluResearch'>['t']

/** Which dialog of the two-level flow is showing: none, the dictionary, the analysis. */
type NhanesDialogState = 'none' | 'dict' | 'analysis'

/** Props of the NHANES dictionary workspace: liveness, the projection, composer availability, submit verb, copy. */
export interface NhanesWorkspaceProps extends PropsLocale<'taoluResearch'> {
  /** Whether the owning Session is still running; what separates `running` from `interrupted`. */
  running: boolean
  /** The accepted `taoluNhanesDictionary` projection, or `undefined` while the capability is absent. */
  projection: TaoluNhanesProjection | undefined
  /** Whether the Session composer holds nothing this panel would have to replace. */
  composerFree: boolean
  /** Submit one dictionary search through the owning Session's composer input. */
  onSubmitRequest(request: string): void
  /** Which dialog of the two-level flow is showing; the panel reads it to render the dialogs. */
  dialogOpen: NhanesDialogState
  /** Move the two-level flow between its three states; the workspace forwards the verb. */
  onDialogChange(state: NhanesDialogState): void
}

/** Full props of the page: the tab's runtime share and the locale seat. */
export type NhanesResearchPanelProps =
  PropsRuntime<'taolu.workbench.module'>
  & PropsLocale<'taoluResearch'>

/**
 * Render the right column's NHANES dictionary page: the tab's own reads, then
 * the workspace over them.
 *
 * The reads are the page's, not the workspace's, so the workspace stays a pure
 * function of values a test can hand it directly.
 * @param props - the Session standard kit and copy.
 * @returns the page element.
 */
export function NhanesResearchPanel({ useSession, useProjection, useInput, inputActions, t }: NhanesResearchPanelProps) {
  const running = useSession(state => state.running)
  const input = useInput(state => state)
  const projection = useProjection('taoluNhanesDictionary')
  // The two-level dialog flow: the workspace's dictionary button opens the
  // Step 1 dialog; its confirm closes it and opens the Step 2 analysis
  // dialog. The flow is per-page local state — nothing here survives the
  // panel unmounting, and no other entry reads it.
  const [dialogOpen, setDialogOpen] = useState<'none' | 'dict' | 'analysis'>('none')
  return (
    <section className={css.page} aria-label={t('nhanes.title')}>
      <NhanesWorkspace
        running={running}
        projection={projection}
        composerFree={composerIsFree(input)}
        onSubmitRequest={(request) => {
          inputActions.setDraft(request)
          inputActions.submit()
        }}
        dialogOpen={dialogOpen}
        onDialogChange={setDialogOpen}
        t={t}
      />
      <NhanesDictDialog
        open={dialogOpen === 'dict'}
        onClose={() => setDialogOpen('none')}
        labels={{
          title: t('nhanesDict.dialog.title'),
          subtitle: t('nhanesDict.dialog.subtitle'),
          close: t('nhanesDict.dialog.close'),
          footnote: t('nhanesDict.dialog.footnote'),
          exportLabel: t('nhanesDict.dialog.export'),
          confirmLabel: t('nhanesDict.dialog.confirm'),
        }}
        onConfirm={() => setDialogOpen('analysis')}
      />
      <NhanesAnalysisDialog
        open={dialogOpen === 'analysis'}
        onClose={() => setDialogOpen('none')}
        labels={analysisLabels(t)}
        onConfirm={() => setDialogOpen('none')}
        onBack={() => setDialogOpen('dict')}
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
export function composeNhanesRequest(keyword: string, t: NhanesT): string {
  const trimmed = keyword.trim()
  if (trimmed === '') return ''
  return t('nhanes.request', { keyword: trimmed })
}

/**
 * The analysis dialog's labels: the four config rows carry the static
 * preview's fixed values (the Menke 2015 defaults), each value sentence
 * localized verbatim — the dialog never computes them from live data.
 * @param t - the workspace's translate thunk.
 * @returns the labels the analysis dialog renders.
 */
export function analysisLabels(t: NhanesT): NhanesAnalysisDialogLabels {
  return {
    title: t('nhanesDict.analysis.title'),
    subtitle: t('nhanesDict.analysis.subtitle'),
    close: t('nhanesDict.analysis.close'),
    configRows: [
      { label: t('nhanesDict.analysis.population.label'), value: t('nhanesDict.analysis.population.value') },
      { label: t('nhanesDict.analysis.cycles.label'), value: t('nhanesDict.analysis.cycles.value') },
      { label: t('nhanesDict.analysis.design.label'), value: t('nhanesDict.analysis.design.value') },
      { label: t('nhanesDict.analysis.outputs.label'), value: t('nhanesDict.analysis.outputs.value') },
    ],
    sqlTitle: t('nhanesDict.analysis.sqlTitle'),
    sqlNote: t('nhanesDict.analysis.sqlNote'),
    confirmLabel: t('nhanesDict.analysis.confirm'),
    backLabel: t('nhanesDict.analysis.back'),
  }
}

/**
 * Render the NHANES dictionary workspace.
 * @param props - liveness, projection, composer availability, submit verb, and copy.
 * @returns the workspace element.
 */
export function NhanesWorkspace({ running, projection, composerFree, onSubmitRequest, onDialogChange, t }: NhanesWorkspaceProps) {
  const view = nhanesViewOf(projection, running)
  return (
    <>
      <NhanesControls
        composerFree={composerFree}
        onSubmitRequest={onSubmitRequest}
        onOpenDictionary={() => onDialogChange('dict')}
        t={t}
      />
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
function NhanesControls({ composerFree, onSubmitRequest, onOpenDictionary, t }: {
  composerFree: boolean
  onSubmitRequest: (request: string) => void
  /** Open the Step 1 dictionary dialog; the panel owns the flow state. */
  onOpenDictionary: () => void
  t: NhanesT
}) {
  const [keyword, setKeyword] = useState('')
  const [error, setError] = useState<'empty' | 'tooLong' | undefined>(undefined)
  const trimmed = keyword.trim()
  const request = composeNhanesRequest(keyword, t)
  const submit = () => {
    if (!composerFree) return
    if (trimmed === '') {
      setError('empty')
      return
    }
    // The bound the Host declares is on the keyword it receives as this call's
    // request field, so the guard measures the keyword; the composed message is
    // what actually reaches the composer.
    if (trimmed.length > NHANES_KEYWORD_LIMIT) {
      setError('tooLong')
      return
    }
    setError(undefined)
    onSubmitRequest(request)
  }
  return (
    <div className={css.controls}>
      <p className={css.controlsTitle}>{t('nhanes.title')}</p>
      <p className={css.intro}>{t('nhanes.intro')}</p>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('nhanes.keyword')}</span>
        <input
          className={css.input}
          type="text"
          value={keyword}
          placeholder={t('nhanes.keyword.placeholder')}
          aria-label={t('nhanes.keyword.aria')}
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
      <p className={clsx(css.counter, trimmed.length > NHANES_KEYWORD_LIMIT ? css.counterOver : undefined)} role="status">
        {t('nhanes.counter', { used: String(trimmed.length), limit: String(NHANES_KEYWORD_LIMIT) })}
      </p>
      <button type="button" className={css.start} onClick={onOpenDictionary}>
        {t('nhanesDict.open')}
      </button>
      <p className={css.detail}>{t('nhanes.draftLifetime')}</p>
      {error !== undefined && <p className={css.error} role="alert">{t(ERROR_KEYS[error])}</p>}
      {!composerFree && <p className={css.attention} role="status">{t('nhanes.composerBusy')}</p>}
      <button type="button" className={css.start} disabled={!composerFree} onClick={submit}>
        <IconSearchOutline16 className={css.startGlyph} size={14} />
        {t('nhanes.start')}
      </button>
    </div>
  )
}

/** Localized message key for each refusal the controls can report. */
const ERROR_KEYS = {
  empty: 'nhanes.needKeyword',
  tooLong: 'nhanes.tooLong',
} as const satisfies Record<'empty' | 'tooLong', TaoluResearchKey>

/** The state a Session with no dictionary search shows. */
function EmptyRun({ t }: { t: NhanesT }) {
  return (
    <div className={css.empty}>
      <p className={css.emptyTitle}>{t('nhanes.empty.title')}</p>
      <p className={css.detail}>{t('nhanes.empty.detail')}</p>
    </div>
  )
}

/**
 * One presented run, in the order the panel contract fixes: the status it
 * settled with, the keyword it searched, the record's own conclusion, the match
 * entries with their module provenance, the measured dictionary behind them,
 * and the limits it states.
 */
function RunRecord({ view, t }: { view: Extract<NhanesView, { kind: 'run' }>; t: NhanesT }) {
  const { run, status } = view
  const matches = run.matches ?? []
  const limitations = run.limitations ?? []
  const dictionary = run.dictionary
  return (
    <>
      <Section title={t('nhanes.section.status')}>
        <p className={css.badge}>
          <span className={css.badgeLabel}>{t(NHANES_STATUS_KEYS[status])}</span>
        </p>
        {detailLine(status, t)}
        {run.error !== undefined && (
          <>
            <p className={css.error}>{t('failed.code', { code: run.error.code })}</p>
            {run.error.message !== '' && <p className={css.muted}>{run.error.message}</p>}
          </>
        )}
      </Section>
      <Section title={t('nhanes.section.input')}>
        {run.input.keyword === ''
          ? <p className={css.muted}>{t('nhanes.input.unavailable')}</p>
          : <p className={css.text}>{t('nhanes.input.keyword', { keyword: run.input.keyword })}</p>}
      </Section>
      <Section title={t('nhanes.section.reading')}>
        {run.conclusion === undefined || run.conclusion === ''
          ? <p className={css.muted}>{t('nhanes.conclusion.none')}</p>
          : <p className={css.text}>{run.conclusion}</p>}
      </Section>
      <Section title={t('nhanes.section.matches', { n: String(matches.length) })}>
        {run.matchCount !== undefined
          && <p className={css.muted}>{t('nhanes.matches.total', { total: String(run.matchCount) })}</p>}
        {run.matchesTruncated === true && <p className={css.attention}>{t('nhanes.matches.truncated')}</p>}
        {matches.length === 0
          ? <p className={css.muted}>{t('nhanes.matches.none')}</p>
          : <Matches matches={matches} t={t} />}
      </Section>
      <Section title={t('nhanes.section.dictionary')}>
        {dictionary === undefined
          ? <p className={css.muted}>{t('cohort.source.none')}</p>
          : <Dictionary dictionary={dictionary} fields={run.dictionaryFields} t={t} />}
      </Section>
      <Section title={t('nhanes.section.limitations')}>
        <div className={css.limits}>
          <p className={css.limitsTitle}>{t('nhanes.section.limitations.title')}</p>
          {limitations.length === 0
            ? <p className={css.muted}>{t('nhanes.limitations.none')}</p>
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
function detailLine(status: TaoluNhanesPresentedRun['status'], t: NhanesT): ReactNode {
  const key = nhanesStatusDetailKey(status)
  return key === undefined ? null : <p className={css.detail}>{t(key)}</p>
}

/** One matched variable: its name, module provenance, and surveyed population. */
function Matches({ matches, t }: { matches: readonly TaoluNhanesMatchRow[]; t: NhanesT }) {
  return (
    <ul className={css.list}>
      {matches.map(match => (
        <li key={`${match.module}:${match.variableName}`} className={css.article}>
          <p className={css.articleTitle}>{t('nhanes.match.entry', {
            module: match.module,
            variable: match.variableName,
          })}</p>
          <p className={css.muted}>{t('nhanes.match.detail', { category: match.category, summary: match.summaryEn })}</p>
          <p className={css.muted}>{t('nhanes.match.population', { population: match.population })}</p>
        </li>
      ))}
    </ul>
  )
}

/** The measured dictionary: file identity, record and module counts, field list. */
function Dictionary({ dictionary, fields, t }: {
  dictionary: NonNullable<TaoluNhanesPresentedRun['dictionary']>
  fields: readonly string[] | undefined
  t: NhanesT
}) {
  const fieldList = fields === undefined ? [...dictionary.fields] : [...fields]
  return (
    <ul className={css.list}>
      <li className={css.article}>
        <p className={css.articleTitle}>{t('nhanes.dictionary.entry', {
          file: dictionary.source.fileName,
          records: String(dictionary.recordCount),
          modules: String(dictionary.moduleCount),
        })}</p>
        <p className={css.muted}>{t('nhanes.dictionary.sha', { sha256: dictionary.source.sha256 })}</p>
      </li>
      <li className={css.article}>
        <p className={css.muted}>{t('nhanes.dictionary.fields', { fields: fieldList.join(', ') })}</p>
      </li>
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
