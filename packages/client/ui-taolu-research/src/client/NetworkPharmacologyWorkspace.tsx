/**
 * The network-pharmacology module's workspace: the name control, then the
 * reading of the run the Host folded.
 *
 * Everything shown is a durable field of the `taoluNetworkPharmacology`
 * record. The two evidence levels stay apart: a name-level hit states only
 * that the name appears in a source's rows, and target evidence exists only
 * for the sources that measurably carry a target column plus the CTD cache
 * hit — this panel never promotes one into the other, and it states no
 * feasibility verdict of its own.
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
  NetworkPharmacologyMeta, TaoluNetworkPharmacologyPresentedRun, TaoluNetworkPharmacologyProjection,
} from '@deepseek-ai/dsh-tool-network-pharmacology/types'
import {
  NETPHARM_QUERY_LIMIT, NETPHARM_STATUS_KEYS, networkPharmacologyStatusDetailKey,
  networkPharmacologyViewOf, type NetworkPharmacologyView,
} from './netpharm-view.ts'
import { composerIsFree } from './TaoluResearchPanel.tsx'
import type { TaoluResearchKey } from './locales.ts'
import css from './RecordWorkspace.module.css'

/** The workspace's translate thunk. */
type NetpharmT = PropsLocale<'taoluResearch'>['t']

/** Props of the network-pharmacology workspace: liveness, the projection, composer availability, submit verb, copy. */
export interface NetworkPharmacologyWorkspaceProps extends PropsLocale<'taoluResearch'> {
  /** Whether the owning Session is still running; what separates `running` from `interrupted`. */
  running: boolean
  /** The accepted `taoluNetworkPharmacology` projection, or `undefined` while the capability is absent. */
  projection: TaoluNetworkPharmacologyProjection | undefined
  /** Whether the Session composer holds nothing this panel would have to replace. */
  composerFree: boolean
  /** Submit one pre-check through the owning Session's composer input. */
  onSubmitRequest(request: string): void
}

/** Full props of the page: the tab's runtime share and the locale seat. */
export type NetworkPharmacologyResearchPanelProps =
  PropsRuntime<'sidebar.right.pane.tab'>
  & PropsLocale<'taoluResearch'>

/**
 * Render the right column's network-pharmacology page.
 * @param props - the Session standard kit and copy.
 * @returns the page element.
 */
export function NetworkPharmacologyResearchPanel({
  useSession, useProjection, useInput, inputActions, t,
}: NetworkPharmacologyResearchPanelProps) {
  const running = useSession(state => state.running)
  const input = useInput(state => state)
  const projection = useProjection('taoluNetworkPharmacology')
  return (
    <section className={css.page} aria-label={t('netpharm.title')}>
      <NetworkPharmacologyWorkspace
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
 * The one request string a name submits.
 * @param query - the name as typed.
 * @param t - the workspace's translate thunk.
 * @returns the composed request, or an empty string when the name is blank.
 */
export function composeNetworkPharmacologyRequest(query: string, t: NetpharmT): string {
  const trimmed = query.trim()
  if (trimmed === '') return ''
  return t('netpharm.request', { query: trimmed })
}

/**
 * Render the network-pharmacology workspace.
 * @param props - liveness, projection, composer availability, submit verb, and copy.
 * @returns the workspace element.
 */
export function NetworkPharmacologyWorkspace({
  running, projection, composerFree, onSubmitRequest, t,
}: NetworkPharmacologyWorkspaceProps) {
  const view = networkPharmacologyViewOf(projection, running)
  return (
    <>
      <NetpharmControls composerFree={composerFree} onSubmitRequest={onSubmitRequest} t={t} />
      {view.kind === 'empty' ? <EmptyRun t={t} /> : <RunRecord view={view} t={t} />}
    </>
  )
}

/** The name control; it refuses rather than replacing a composer in use. */
function NetpharmControls({ composerFree, onSubmitRequest, t }: {
  composerFree: boolean
  onSubmitRequest: (request: string) => void
  t: NetpharmT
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
    if (trimmed.length > NETPHARM_QUERY_LIMIT) {
      setError('tooLong')
      return
    }
    setError(undefined)
    onSubmitRequest(composeNetworkPharmacologyRequest(query, t))
  }
  return (
    <div className={css.controls}>
      <p className={css.controlsTitle}>{t('netpharm.title')}</p>
      <p className={css.intro}>{t('netpharm.intro')}</p>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('netpharm.field')}</span>
        <input
          className={css.input}
          type="text"
          value={query}
          placeholder={t('netpharm.field.placeholder')}
          aria-label={t('netpharm.field.aria')}
          onChange={(event) => {
            setQuery(event.target.value)
            setError(undefined)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit()
          }}
        />
      </label>
      <p className={clsx(css.counter, trimmed.length > NETPHARM_QUERY_LIMIT ? css.counterOver : undefined)} role="status">
        {t('netpharm.counter', { used: String(trimmed.length), limit: String(NETPHARM_QUERY_LIMIT) })}
      </p>
      <p className={css.detail}>{t('netpharm.draftLifetime')}</p>
      {error !== undefined && <p className={css.error} role="alert">{t(ERROR_KEYS[error])}</p>}
      {!composerFree && <p className={css.attention} role="status">{t('netpharm.composerBusy')}</p>}
      <button type="button" className={css.start} disabled={!composerFree} onClick={submit}>
        <IconSearchOutline16 className={css.startGlyph} size={14} />
        {t('netpharm.start')}
      </button>
    </div>
  )
}

/** Localized message key for each refusal the controls can report. */
const ERROR_KEYS = {
  empty: 'netpharm.needInput',
  tooLong: 'netpharm.tooLong',
} as const satisfies Record<'empty' | 'tooLong', TaoluResearchKey>

/** The state a Session with no pre-check record shows. */
function EmptyRun({ t }: { t: NetpharmT }) {
  return (
    <div className={css.empty}>
      <p className={css.emptyTitle}>{t('netpharm.empty.title')}</p>
      <p className={css.detail}>{t('netpharm.empty.detail')}</p>
    </div>
  )
}

/** The localized word for one measured boolean the record reports. */
const FLAG_KEYS = {
  true: 'netpharm.flag.yes',
  false: 'netpharm.flag.no',
} as const satisfies Record<'true' | 'false', TaoluResearchKey>

/** The localized word for one name-level hit's match fact. */
const MATCHED_KEYS = {
  true: 'netpharm.matched.yes',
  false: 'netpharm.matched.no',
} as const satisfies Record<'true' | 'false', TaoluResearchKey>

/**
 * One presented run, in the order the panel contract fixes: the status it
 * settled with, the name it searched, the record's own conclusion, the two
 * evidence levels, the source evidence, and the limits it states.
 */
function RunRecord({ view, t }: { view: Extract<NetworkPharmacologyView, { kind: 'run' }>; t: NetpharmT }) {
  const { run, status } = view
  const meta = run.result
  const limitations = meta?.limitations ?? []
  return (
    <>
      <Section title={t('netpharm.section.status')}>
        <p className={css.badge}><span className={css.badgeLabel}>{t(NETPHARM_STATUS_KEYS[status])}</span></p>
        {detailLine(status, t)}
        {run.error !== undefined && (
          <>
            <p className={css.error}>{t('failed.code', { code: run.error.code })}</p>
            {run.error.message !== '' && <p className={css.muted}>{run.error.message}</p>}
          </>
        )}
      </Section>
      <Section title={t('netpharm.section.input')}>
        {run.input.query === ''
          ? <p className={css.muted}>{t('netpharm.input.unavailable')}</p>
          : <p className={css.text}>{t('netpharm.input.query', { query: run.input.query })}</p>}
      </Section>
      <Section title={t('netpharm.section.reading')}>
        {/* This envelope carries no conclusion sentence of its own, so the page
            states that rather than inventing one from the limits. */}
        {meta === undefined
          ? <p className={css.muted}>{t('netpharm.conclusion.none')}</p>
          : <p className={css.text}>{t('netpharm.conclusion.absent')}</p>}
      </Section>
      <Section title={t('netpharm.section.nameLevel')}>
        {meta === undefined || meta.nameLevel.sources.length === 0
          ? <p className={css.muted}>{t('netpharm.nameLevel.none')}</p>
          : (
            <ul className={css.list}>
              {meta.nameLevel.sources.map(hit => (
                <li key={hit.source} className={css.article}>
                  <p className={css.articleTitle}>{t('netpharm.nameLevel.entry', {
                    source: hit.source,
                    matched: t(MATCHED_KEYS[String(hit.matched) as 'true' | 'false']),
                    ingredient: t(FLAG_KEYS[String(hit.hasIngredientColumn) as 'true' | 'false']),
                    target: t(FLAG_KEYS[String(hit.hasTargetColumn) as 'true' | 'false']),
                  })}</p>
                </li>
              ))}
            </ul>
          )}
      </Section>
      <Section title={t('netpharm.section.targetLevel')}>
        <TargetLevel meta={meta} t={t} />
      </Section>
      <Section title={t('netpharm.section.evidence')}>
        {meta === undefined
          ? <p className={css.muted}>{t('netpharm.evidence.none')}</p>
          : <p className={css.muted}>{t('netpharm.evidence.retrievedAt', { at: meta.retrievedAt })}</p>}
      </Section>
      <Section title={t('netpharm.section.limitations')}>
        <div className={css.limits}>
          <p className={css.limitsTitle}>{t('netpharm.section.limitations.title')}</p>
          {limitations.length === 0
            ? <p className={css.muted}>{t('netpharm.limitations.none')}</p>
            : <ul className={css.list}>{limitations.map(line => <li key={line}>{line}</li>)}</ul>}
        </div>
      </Section>
    </>
  )
}

/** The target level: the sources whose measured header carries targets, and the CTD cache hit. */
function TargetLevel({ meta, t }: { meta: NetworkPharmacologyMeta | undefined; t: NetpharmT }) {
  if (meta === undefined) return <p className={css.muted}>{t('netpharm.targetLevel.none')}</p>
  const { sources, ctd } = meta.targetLevel
  return (
    <>
      {sources.length === 0
        ? <p className={css.muted}>{t('netpharm.targetLevel.none')}</p>
        : (
          <ul className={css.list}>
            {sources.map(hit => (
              <li key={hit.source} className={css.article}>
                <p className={css.articleTitle}>{t('netpharm.targetLevel.entry', {
                  source: hit.source, count: String(hit.targetCount),
                })}</p>
                {hit.sampleTargets.length > 0
                  && <p className={css.muted}>{t('netpharm.targetLevel.sample', { targets: hit.sampleTargets.join('、') })}</p>}
              </li>
            ))}
          </ul>
        )}
      <p className={css.text}>{t('netpharm.targetLevel.ctd', {
        summary: ctd.matched ? t('netpharm.ctd.matched', { count: String(ctd.targetCount) }) : t('netpharm.matched.no'),
      })}</p>
      {ctd.sampleTargets.length > 0
        && <p className={css.muted}>{t('netpharm.targetLevel.sample', { targets: ctd.sampleTargets.join('、') })}</p>}
    </>
  )
}

/**
 * The one-line meaning of a status whose label alone does not carry it.
 * @param status - the presented status.
 * @param t - the workspace's translate thunk.
 * @returns the detail line, or null for a status the record itself explains.
 */
function detailLine(status: TaoluNetworkPharmacologyPresentedRun['status'], t: NetpharmT): ReactNode {
  const key = networkPharmacologyStatusDetailKey(status)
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
