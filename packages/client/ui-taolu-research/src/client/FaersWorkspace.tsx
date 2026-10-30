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
import type { FaersFilters, FaersMode, FaersSection, TaoluFaersPresentedRun, TaoluFaersProjection } from '@deepseek-ai/dsh-tool-faers/types'
import {
  FAERS_KEYWORD_LIMIT, FAERS_MODES, FAERS_MODE_KEYS, FAERS_OUTCOME_KEYS, FAERS_SECTION_KEYS, FAERS_STATUS_KEYS,
  faersFiltersSummary, faersSectionCsv, faersStatusDetailKey, faersViewOf, type FaersView,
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
  PropsRuntime<'taolu.workbench.module'>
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
 *
 * The request names the precheck mode explicitly, so the model never guesses
 * it from the keyword. A keyword containing CJK text additionally carries the
 * translation instruction, because the source's drug and term columns are
 * English and an untranslated keyword would read as a false `no_match`. A call
 * with filters embeds them as pretty-printed JSON in the tool contract's own
 * shape, with the same verbatim-passthrough instruction as the MIMIC criteria.
 * @param mode - the selected precheck mode.
 * @param query - the keyword as typed.
 * @param filters - the validated drug-mode filters, or `undefined` for none.
 * @param t - the workspace's translate thunk.
 * @returns the composed request, or an empty string when the keyword is blank.
 */
export function composeFaersRequest(mode: FaersMode, query: string, filters: FaersFilters | undefined, t: FaersT): string {
  const trimmed = query.trim()
  if (trimmed === '') return ''
  const request = filters === undefined
    ? t('faers.request', { mode, query: trimmed })
    : t('faers.request.filtered', { mode, query: trimmed, filtersJson: JSON.stringify(filters, null, 2) })
  return /[一-鿿]/u.test(trimmed) ? request + t('faers.request.translate') : request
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

/** Split one multi-value filter input on commas and semicolons (route and dose-form values contain spaces). */
function parseFilterList(text: string): string[] | undefined {
  const values = text.split(/[,，;；]/u).map(value => value.trim()).filter(value => value !== '')
  return values.length === 0 ? undefined : values
}

/** The sex options the page offers: the source's measured values, or no filter. */
const SEX_OPTIONS = ['', 'Female', 'Male'] as const

/** Localized label for one sex option; the wire values are `Female`/`Male`. */
const SEX_OPTION_KEYS = {
  '': 'faers.filters.sex.any',
  Female: 'faers.filters.sex.female',
  Male: 'faers.filters.sex.male',
} as const satisfies Record<typeof SEX_OPTIONS[number], TaoluResearchKey>

/** The keyword control; it refuses rather than replacing a composer in use. */
function FaersControls({ composerFree, onSubmitRequest, t }: {
  composerFree: boolean
  onSubmitRequest: (request: string) => void
  t: FaersT
}) {
  const [mode, setMode] = useState<FaersMode>('drug')
  const [query, setQuery] = useState('')
  const [showFilters, setShowFilters] = useState(false)
  const [sex, setSex] = useState<typeof SEX_OPTIONS[number]>('')
  const [ageMin, setAgeMin] = useState('')
  const [ageMax, setAgeMax] = useState('')
  const [years, setYears] = useState('')
  const [countries, setCountries] = useState('')
  const [routes, setRoutes] = useState('')
  const [doseForms, setDoseForms] = useState('')
  const [indication, setIndication] = useState('')
  const [error, setError] = useState<'empty' | 'tooLong' | 'badAge' | undefined>(undefined)
  const trimmed = query.trim()

  /** The filters the controls currently declare; `undefined` when none is set. */
  const buildFilters = (): FaersFilters | undefined | 'invalid' => {
    if (mode !== 'drug') return undefined
    const filters: FaersFilters = {}
    if (sex !== '') filters.sex = sex
    const min = ageMin.trim() === '' ? undefined : Number(ageMin)
    const max = ageMax.trim() === '' ? undefined : Number(ageMax)
    if (min !== undefined || max !== undefined) {
      if (min === undefined || max === undefined || !Number.isInteger(min) || !Number.isInteger(max)
        || min < 0 || max > 120 || min > max) {
        return 'invalid'
      }
      filters.ageMin = min
      filters.ageMax = max
    }
    const yearList = parseFilterList(years)
    if (yearList !== undefined) filters.years = yearList
    const countryList = parseFilterList(countries)
    if (countryList !== undefined) filters.countries = countryList
    const routeList = parseFilterList(routes)
    if (routeList !== undefined) filters.routes = routeList
    const doseFormList = parseFilterList(doseForms)
    if (doseFormList !== undefined) filters.doseForms = doseFormList
    if (indication.trim() !== '') filters.indication = indication.trim()
    return Object.keys(filters).length === 0 ? undefined : filters
  }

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
    const filters = buildFilters()
    if (filters === 'invalid') {
      setError('badAge')
      return
    }
    setError(undefined)
    onSubmitRequest(composeFaersRequest(mode, query, filters, t))
  }
  return (
    <div className={css.controls}>
      <p className={css.controlsTitle}>{t('faers.title')}</p>
      <p className={css.intro}>{t('faers.intro')}</p>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('faers.mode')}</span>
        <select
          className={css.select}
          value={mode}
          aria-label={t('faers.mode')}
          onChange={(event) => { setMode(event.target.value as FaersMode) }}
        >
          {FAERS_MODES.map(id => <option key={id} value={id}>{t(FAERS_MODE_KEYS[id])}</option>)}
        </select>
      </label>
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
      {mode === 'drug' && (
        <>
          <button
            type="button"
            className={css.addBtn}
            aria-expanded={showFilters}
            onClick={() => { setShowFilters(!showFilters) }}
          >
            {t('faers.filters.toggle')}
          </button>
          {showFilters && (
            <div className={css.filterArea}>
              <div className={css.fieldRow}>
                <label className={css.field}>
                  <span className={css.fieldLabel}>{t('faers.filters.dim.sex')}</span>
                  <select
                    className={css.select}
                    value={sex}
                    aria-label={t('faers.filters.dim.sex')}
                    onChange={(event) => { setSex(event.target.value as typeof SEX_OPTIONS[number]) }}
                  >
                    {SEX_OPTIONS.map(id => <option key={id} value={id}>{t(SEX_OPTION_KEYS[id])}</option>)}
                  </select>
                </label>
                <label className={css.field}>
                  <span className={css.fieldLabel}>{t('faers.filters.ageMin')}</span>
                  <input
                    className={css.input}
                    type="number"
                    value={ageMin}
                    placeholder={t('faers.filters.age.placeholder')}
                    aria-label={t('faers.filters.ageMin')}
                    onChange={(event) => { setAgeMin(event.target.value) }}
                  />
                </label>
                <label className={css.field}>
                  <span className={css.fieldLabel}>{t('faers.filters.ageMax')}</span>
                  <input
                    className={css.input}
                    type="number"
                    value={ageMax}
                    placeholder={t('faers.filters.age.placeholder')}
                    aria-label={t('faers.filters.ageMax')}
                    onChange={(event) => { setAgeMax(event.target.value) }}
                  />
                </label>
              </div>
              {([
                ['years', years, setYears],
                ['countries', countries, setCountries],
                ['routes', routes, setRoutes],
                ['doseForms', doseForms, setDoseForms],
              ] as const).map(([dim, value, setValue]) => (
                <label className={css.field} key={dim}>
                  <span className={css.fieldLabel}>{t(`faers.filters.dim.${dim}` as TaoluResearchKey)}</span>
                  <input
                    className={css.input}
                    type="text"
                    value={value}
                    placeholder={t('faers.filters.list.placeholder')}
                    aria-label={t(`faers.filters.dim.${dim}` as TaoluResearchKey)}
                    onChange={(event) => { setValue(event.target.value) }}
                  />
                </label>
              ))}
              <label className={css.field}>
                <span className={css.fieldLabel}>{t('faers.filters.dim.indication')}</span>
                <input
                  className={css.input}
                  type="text"
                  value={indication}
                  placeholder={t('faers.filters.indication.placeholder')}
                  aria-label={t('faers.filters.dim.indication')}
                  onChange={(event) => { setIndication(event.target.value) }}
                />
              </label>
            </div>
          )}
        </>
      )}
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
  badAge: 'faers.filters.badAge',
} as const satisfies Record<'empty' | 'tooLong' | 'badAge', TaoluResearchKey>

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
              {run.input.filters !== undefined
                && <p className={css.muted}>{t('faers.input.filters', { summary: faersFiltersSummary(run.input.filters, t) })}</p>}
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
          : <Facets sections={sections} startedAt={run.startedAt} t={t} />}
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

/** One facet family: its own name over its label/report-count buckets, plus its CSV export. */
function Facets({ sections, startedAt, t }: { sections: readonly FaersSection[]; startedAt: number; t: FaersT }) {
  /** Download one family's buckets as a BOM-prefixed CSV; the labels stay the record's verbatim data. */
  const exportSection = (section: FaersSection) => {
    const csv = faersSectionCsv(section, { label: t('faers.export.headerLabel'), count: t('faers.export.headerCount') })
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `faers-${section.kind}-${String(startedAt)}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }
  return (
    <ul className={css.list}>
      {sections.map(section => (
        <li key={section.kind} className={css.article}>
          <div className={css.exportRow}>
            <p className={css.articleTitle}>{t('faers.facet.entry', {
              kind: t(FAERS_SECTION_KEYS[section.kind]), n: String(section.buckets.length),
            })}</p>
            <button
              type="button"
              className={css.exportBtn}
              aria-label={t('faers.export.csvFor', { kind: t(FAERS_SECTION_KEYS[section.kind]) })}
              onClick={() => { exportSection(section) }}
            >
              {t('faers.export.csv')}
            </button>
          </div>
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
