/**
 * The MIMIC feasibility module's workspace: the cohort-definition controls,
 * then the reading of the run the Host folded.
 *
 * Everything shown is a durable field of the `taoluMimic` record: the funnel
 * steps with their `executed` semantics, the final count, the verdict and its
 * fixed threshold, the source identity, and the limitations. A field an
 * outcome did not reach is presented as absent rather than as a zero, and no
 * patient-level field is presented at all, because no slot of the record
 * carries one.
 *
 * A record whose payload this build cannot read — one stored before the tool
 * persisted an envelope, or a nested call — is presented as `legacy` with the
 * page's own explanation; the page never claims the capability is missing.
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
  TaoluMimicMeta, TaoluMimicPresentedRun, TaoluMimicProjection,
} from '@deepseek-ai/dsh-tool-mimic/types'
import {
  MIMIC_COHORT_ID_LIMIT, MIMIC_STATUS_KEYS, mimicStatusDetailKey, mimicViewOf, type MimicView,
} from './mimic-view.ts'
import { composerIsFree } from './TaoluResearchPanel.tsx'
import type { TaoluResearchKey } from './locales.ts'
import css from './RecordWorkspace.module.css'

/** The workspace's translate thunk. */
type MimicT = PropsLocale<'taoluResearch'>['t']

/** Props of the MIMIC workspace: liveness, the projection, composer availability, submit verb, copy. */
export interface MimicWorkspaceProps extends PropsLocale<'taoluResearch'> {
  /** Whether the owning Session is still running; what separates `running` from `interrupted`. */
  running: boolean
  /** The accepted `taoluMimic` projection, or `undefined` while the capability is absent. */
  projection: TaoluMimicProjection | undefined
  /** Whether the Session composer holds nothing this panel would have to replace. */
  composerFree: boolean
  /** Submit one MIMIC request through the owning Session's composer input. */
  onSubmitRequest(request: string): void
}

/** Full props of the page: the tab's runtime share and the locale seat. */
export type MimicResearchPanelProps =
  PropsRuntime<'sidebar.right.pane.tab'>
  & PropsLocale<'taoluResearch'>

/**
 * Render the right column's MIMIC feasibility page: the tab's own reads, then
 * the workspace over them.
 * @param props - the Session standard kit and copy.
 * @returns the page element.
 */
export function MimicResearchPanel({ useSession, useProjection, useInput, inputActions, t }: MimicResearchPanelProps) {
  const running = useSession(state => state.running)
  const input = useInput(state => state)
  const projection = useProjection('taoluMimic')
  return (
    <section className={css.page} aria-label={t('mimic.title')}>
      <MimicWorkspace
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
 * The one request string a cohort definition submits.
 *
 * The same values the counters report, the guard measures, and the composer
 * receives, so the three can never disagree about what is being submitted. The
 * message names the tool the model is asked for, in Chinese, as the request the
 * product's own workflow expects.
 * @param cohortId - the definition id as typed.
 * @param basePopulation - the selected baseline population.
 * @param criteria - the criteria description as typed.
 * @param t - the workspace's translate thunk.
 * @returns the composed request, or an empty string when a required part is blank.
 */
export function composeMimicRequest(
  cohortId: string,
  basePopulation: string,
  criteria: string,
  t: MimicT,
): string {
  const id = cohortId.trim()
  const described = criteria.trim()
  if (id === '' || described === '') return ''
  return t('mimic.request', { cohortId: id, base: basePopulation, criteria: described })
}

/** The two baseline populations the tool declares, in its own order. */
const BASE_POPULATIONS = ['icu', 'hospital'] as const

/** The localized word for one baseline population. */
const BASE_KEYS = {
  icu: 'mimic.base.icu',
  hospital: 'mimic.base.hospital',
} as const satisfies Record<typeof BASE_POPULATIONS[number], TaoluResearchKey>

/**
 * Render the MIMIC workspace.
 * @param props - liveness, projection, composer availability, submit verb, and copy.
 * @returns the workspace element.
 */
export function MimicWorkspace({ running, projection, composerFree, onSubmitRequest, t }: MimicWorkspaceProps) {
  const view = mimicViewOf(projection, running)
  return (
    <>
      <MimicControls composerFree={composerFree} onSubmitRequest={onSubmitRequest} t={t} />
      {view.kind === 'empty' ? <EmptyRun t={t} /> : <RunRecord view={view} t={t} />}
    </>
  )
}

/**
 * The cohort-definition controls.
 *
 * The request starts only while the Session composer is empty and idle: a
 * composer holding a draft, an attachment, or a submission in flight is the
 * user's, and this control refuses rather than replacing it.
 */
function MimicControls({ composerFree, onSubmitRequest, t }: {
  composerFree: boolean
  onSubmitRequest: (request: string) => void
  t: MimicT
}) {
  const [cohortId, setCohortId] = useState('')
  const [base, setBase] = useState<string>(BASE_POPULATIONS[0])
  const [criteria, setCriteria] = useState('')
  const [error, setError] = useState<'needId' | 'needCriteria' | undefined>(undefined)
  const trimmed = cohortId.trim()
  const request = composeMimicRequest(cohortId, base, criteria, t)
  const submit = () => {
    if (!composerFree) return
    if (trimmed === '') {
      setError('needId')
      return
    }
    if (criteria.trim() === '') {
      setError('needCriteria')
      return
    }
    // The bound the Host declares is on the definition id it receives, so the
    // guard measures the id; the composed message is what reaches the composer.
    if (trimmed.length > MIMIC_COHORT_ID_LIMIT) {
      setError('needId')
      return
    }
    setError(undefined)
    onSubmitRequest(request)
  }
  return (
    <div className={css.controls}>
      <p className={css.controlsTitle}>{t('mimic.title')}</p>
      <p className={css.intro}>{t('mimic.intro')}</p>
      <div className={css.fieldRow}>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('mimic.cohortId')}</span>
          <input
            className={css.input}
            type="text"
            value={cohortId}
            placeholder={t('mimic.cohortId.placeholder')}
            aria-label={t('mimic.cohortId.aria')}
            onChange={(event) => {
              setCohortId(event.target.value)
              setError(undefined)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submit()
            }}
          />
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('mimic.base')}</span>
          <select
            className={css.select}
            value={base}
            aria-label={t('mimic.base')}
            onChange={(event) => { setBase(event.target.value) }}
          >
            {BASE_POPULATIONS.map(id => <option key={id} value={id}>{t(BASE_KEYS[id])}</option>)}
          </select>
        </label>
      </div>
      {/* The count is the definition id's own characters, which is the bound
          the Host validates. */}
      <p className={clsx(css.counter, trimmed.length > MIMIC_COHORT_ID_LIMIT ? css.counterOver : undefined)} role="status">
        {t('mimic.counter', { used: String(trimmed.length), limit: String(MIMIC_COHORT_ID_LIMIT) })}
      </p>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('mimic.criteria')}</span>
        <textarea
          className={css.textarea}
          value={criteria}
          placeholder={t('mimic.criteria.placeholder')}
          aria-label={t('mimic.criteria.aria')}
          onChange={(event) => {
            setCriteria(event.target.value)
            setError(undefined)
          }}
        />
      </label>
      <p className={css.detail}>{t('mimic.draftLifetime')}</p>
      {error !== undefined && <p className={css.error} role="alert">{t(ERROR_KEYS[error])}</p>}
      {!composerFree && <p className={css.attention} role="status">{t('mimic.composerBusy')}</p>}
      <button type="button" className={css.start} disabled={!composerFree} onClick={submit}>
        <IconSearchOutline16 className={css.startGlyph} size={14} />
        {t('mimic.start')}
      </button>
    </div>
  )
}

/** Localized message key for each refusal the controls can report. */
const ERROR_KEYS = {
  needId: 'mimic.needInput',
  needCriteria: 'mimic.needCriteria',
} as const satisfies Record<'needId' | 'needCriteria', TaoluResearchKey>

/** The state a Session with no MIMIC record shows. */
function EmptyRun({ t }: { t: MimicT }) {
  return (
    <div className={css.empty}>
      <p className={css.emptyTitle}>{t('mimic.empty.title')}</p>
      <p className={css.detail}>{t('mimic.empty.detail')}</p>
    </div>
  )
}

/** The localized word for one feasibility verdict. */
const VERDICT_KEYS = {
  met: 'mimic.verdict.met',
  not_met: 'mimic.verdict.notMet',
  unable_to_determine: 'mimic.verdict.undetermined',
} as const satisfies Record<TaoluMimicMeta['verdict'], TaoluResearchKey>

/**
 * One presented run, in the order the panel contract fixes: the status it
 * settled with, the definition it carried, the record's own conclusion, the
 * funnel it measured, the source evidence it read from, and the limits it
 * states.
 */
function RunRecord({ view, t }: { view: Extract<MimicView, { kind: 'run' }>; t: MimicT }) {
  const { run, status } = view
  const meta = run.result
  const limitations = meta?.limitations ?? []
  return (
    <>
      <Section title={t('mimic.section.status')}>
        <p className={css.badge}>
          <span className={css.badgeLabel}>{t(MIMIC_STATUS_KEYS[status])}</span>
        </p>
        {detailLine(status, t)}
        {run.error !== undefined && (
          <>
            <p className={css.error}>{t('failed.code', { code: run.error.code })}</p>
            {run.error.message !== '' && <p className={css.muted}>{run.error.message}</p>}
          </>
        )}
      </Section>
      <Section title={t('mimic.section.input')}>
        {run.input.cohortId === ''
          ? <p className={css.muted}>{t('mimic.input.unavailable')}</p>
          : <p className={css.text}>{t('mimic.input.cohortId', { cohortId: run.input.cohortId })}</p>}
        {run.input.basePopulation !== ''
          && <p className={css.muted}>{t('mimic.input.base', { base: run.input.basePopulation })}</p>}
        {run.input.criteriaCount > 0
          && <p className={css.muted}>{t('mimic.input.criteria', { n: String(run.input.criteriaCount) })}</p>}
      </Section>
      <Section title={t('mimic.section.reading')}>
        {meta === undefined
          ? <p className={css.muted}>{t('mimic.conclusion.none')}</p>
          : <p className={css.text}>{meta.conclusion}</p>}
      </Section>
      <Section title={t('mimic.section.funnel')}>
        <Funnel meta={meta} t={t} />
      </Section>
      <Section title={t('mimic.section.evidence')}>
        {meta === undefined
          ? <p className={css.muted}>{t('mimic.evidence.none')}</p>
          : (
            <>
              <p className={css.text}>{t('mimic.evidence.source', {
                id: meta.source.id, locator: meta.source.locator, version: meta.source.version,
              })}</p>
              <p className={css.muted}>{t('mimic.evidence.observedAt', { at: meta.observedAt })}</p>
            </>
          )}
      </Section>
      <Section title={t('mimic.section.limitations')}>
        <div className={css.limits}>
          <p className={css.limitsTitle}>{t('mimic.section.limitations.title')}</p>
          {limitations.length === 0
            ? <p className={css.muted}>{t('mimic.limitations.none')}</p>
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

/** The funnel a settled record carries, or its stated absence. */
function Funnel({ meta, t }: { meta: TaoluMimicMeta | undefined; t: MimicT }) {
  if (meta === undefined) return <p className={css.muted}>{t('mimic.funnel.none')}</p>
  return (
    <>
      {meta.finalCount !== undefined
        && <p className={css.text}>{t('mimic.finalCount', { count: String(meta.finalCount) })}</p>}
      <p className={css.muted}>{t(VERDICT_KEYS[meta.verdict])}</p>
      <ul className={css.list}>
        {meta.funnel.map((step, index) => (
          <li key={step.criterionId} className={css.article}>
            <p className={css.articleTitle}>{step.executed
              ? t('mimic.funnel.entry', {
                step: String(index + 1), label: step.label, count: String(step.count), excluded: String(step.excluded),
              })
              : t('mimic.funnel.unexecuted', { step: String(index + 1), label: step.label })}</p>
          </li>
        ))}
      </ul>
    </>
  )
}

/**
 * The one-line meaning of a status whose label alone does not carry it.
 * @param status - the presented status.
 * @param t - the workspace's translate thunk.
 * @returns the detail line, or null for a status the record itself explains.
 */
function detailLine(status: TaoluMimicPresentedRun['status'], t: MimicT): ReactNode {
  const key = mimicStatusDetailKey(status)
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
