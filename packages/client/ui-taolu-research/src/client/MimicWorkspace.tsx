/**
 * The MIMIC feasibility module's workspace: the structured cohort-definition
 * builder, then the reading of the run the Host folded.
 *
 * The builder mirrors the tool contract (`taolu_mimic_cohort_feasibility`)
 * field for field: coded criteria (diagnosis / procedure / comorbidity,
 * include or exclude) picked from the generated ICD manifest or entered as
 * custom codes, plus the three scalar criteria (age band, first admission,
 * minimum admission hours). The composed request embeds the criteria as JSON
 * the model passes verbatim, so the funnel the Host measures is exactly the
 * definition the user saw.
 *
 * Everything shown after a run is a durable field of the `taoluMimic` record:
 * the funnel steps with their `executed` semantics, the final count, the
 * verdict and its fixed threshold, the source identity, and the limitations.
 * A field an outcome did not reach is presented as absent rather than as a
 * zero, and no patient-level field is presented at all, because no slot of
 * the record carries one.
 *
 * A record whose payload this build cannot read — one stored before the tool
 * persisted an envelope, or a nested call — is presented as `legacy` with the
 * page's own explanation; the page never claims the capability is missing.
 *
 * The one verb here hands a localized request to the owning Session's own
 * composer input path, so this package talks to no Remote, HTTP endpoint, or
 * capability of its own.
 */

import { useMemo, useRef, useState, type ReactNode } from 'react'
import { clsx } from 'clsx'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { IconSearchOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  TaoluMimicMeta, TaoluMimicPresentedRun, TaoluMimicProjection,
} from '@deepseek-ai/dsh-tool-mimic/types'
import {
  MIMIC_COHORT_ID_LIMIT, MIMIC_STATUS_KEYS, mimicStatusDetailKey, mimicViewOf, type MimicView,
} from './mimic-view.ts'
import { MIMIC_ICD_MANIFEST, type MimicIcdCode, type MimicIcdEntry } from './mimic-icd-manifest.generated.ts'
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

/** The coded criterion kinds the tool contract accepts. */
export type MimicCodedKind = 'diagnosis' | 'procedure' | 'comorbidity'

/** One coded criterion as the tool contract receives it. */
export interface MimicCodedCriterionInput {
  readonly kind: MimicCodedKind
  readonly id: string
  readonly mode: 'include' | 'exclude'
  readonly label: string
  readonly codes: readonly MimicIcdCode[]
}

/** One criterion of any kind, exactly the tool contract's shape. */
export type MimicCriterionInput =
  | MimicCodedCriterionInput
  | { readonly kind: 'age'; readonly id: string; readonly min: number; readonly max: number }
  | { readonly kind: 'first_admission'; readonly id: string; readonly value: boolean }
  | { readonly kind: 'min_admission_hours'; readonly id: string; readonly hours: number }

/**
 * Criteria and per-criterion code bounds, as this panel's copies of the Host's
 * `MAX_CRITERIA_COUNT` and `MAX_CODES_PER_CRITERION`; the Host validates every
 * call against its own values regardless.
 */
export const MIMIC_CRITERIA_LIMIT = 32
export const MIMIC_CODES_PER_CRITERION_LIMIT = 128

/** The stable ids the three scalar criteria carry, in their fixed funnel order. */
const SCALAR_IDS = {
  age: 'age-range',
  firstAdmission: 'first-admission',
  minHours: 'min-admission-hours',
} as const

/**
 * The one request string a cohort definition submits.
 *
 * The criteria travel as pretty-printed JSON in the tool contract's own shape,
 * with the request text instructing the model to pass it verbatim: the funnel
 * the Host measures is then exactly the definition the user built, never a
 * paraphrase. The same values the counters report, the guard measures, and
 * the composer receives, so the three can never disagree about what is being
 * submitted.
 * @param cohortId - the definition id as typed.
 * @param basePopulation - the selected baseline population.
 * @param criteria - the criteria in funnel order, coded first then scalars.
 * @param t - the workspace's translate thunk.
 * @returns the composed request, or an empty string when a required part is blank.
 */
export function composeMimicRequest(
  cohortId: string,
  basePopulation: string,
  criteria: readonly MimicCriterionInput[],
  t: MimicT,
): string {
  const id = cohortId.trim()
  if (id === '' || criteria.length === 0) return ''
  return t('mimic.request', { cohortId: id, base: basePopulation, criteriaJson: JSON.stringify(criteria, null, 2) })
}

/** The two baseline populations the tool declares, in its own order. */
const BASE_POPULATIONS = ['icu', 'hospital'] as const

/** The localized word for one baseline population. */
const BASE_KEYS = {
  icu: 'mimic.base.icu',
  hospital: 'mimic.base.hospital',
} as const satisfies Record<typeof BASE_POPULATIONS[number], TaoluResearchKey>

/** The coded criterion kinds, in selector order. */
const CODED_KINDS = ['diagnosis', 'procedure', 'comorbidity'] as const

/** The localized word for one coded criterion kind. */
const KIND_KEYS = {
  diagnosis: 'mimic.criteria.kind.diagnosis',
  procedure: 'mimic.criteria.kind.procedure',
  comorbidity: 'mimic.criteria.kind.comorbidity',
} as const satisfies Record<MimicCodedKind, TaoluResearchKey>

/** The localized word for one coded criterion mode. */
const MODE_KEYS = {
  include: 'mimic.criteria.mode.include',
  exclude: 'mimic.criteria.mode.exclude',
} as const satisfies Record<'include' | 'exclude', TaoluResearchKey>

/** The code systems a custom code entry selects between. */
const CODE_SYSTEMS = ['icd10', 'icd9'] as const

/** The localized label of one code system — a standard's name, identical in both dictionaries. */
const SYSTEM_KEYS = {
  icd10: 'mimic.icd.system.icd10',
  icd9: 'mimic.icd.system.icd9',
} as const satisfies Record<typeof CODE_SYSTEMS[number], TaoluResearchKey>

/** Localized errors the controls can report. */
const ERROR_KEYS = {
  needId: 'mimic.needInput',
  tooLong: 'mimic.tooLong',
  needCriteria: 'mimic.needCriteria',
  badAge: 'mimic.age.bad',
  badHours: 'mimic.hours.bad',
  badCodes: 'mimic.icd.custom.bad',
  tooManyCriteria: 'mimic.criteria.tooMany',
  tooManyCodes: 'mimic.codes.tooMany',
} as const

/** Which of the builder's validations failed. */
type MimicBuilderError = keyof typeof ERROR_KEYS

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

/** One custom code entry parsed into the contract's code shape. */
function parseCustomCodes(text: string, system: typeof CODE_SYSTEMS[number]): MimicIcdCode[] | undefined {
  const tokens = text.split(/[,，;；\s]+/u).map(token => token.trim()).filter(token => token !== '')
  if (tokens.length === 0) return undefined
  if (tokens.some(token => !/^[A-Za-z0-9.]+$/u.test(token))) return undefined
  const version = system === 'icd10' ? 'ICD-10' : 'ICD-9' as const
  return tokens.map(token => ({ code: token, system, label: token, version }))
}

/** The diseases the picker's query matches, capped for display. */
function matchDiseases(query: string): readonly MimicIcdEntry[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return []
  return MIMIC_ICD_MANIFEST.entries
    .filter(entry => entry.name.toLowerCase().includes(needle))
    .slice(0, 50)
}

/**
 * The cohort-definition builder.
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
  const [coded, setCoded] = useState<MimicCodedCriterionInput[]>([])
  const [kind, setKind] = useState<MimicCodedKind>(CODED_KINDS[0])
  const [mode, setMode] = useState<'include' | 'exclude'>('include')
  const [search, setSearch] = useState('')
  const [customSystem, setCustomSystem] = useState<typeof CODE_SYSTEMS[number]>('icd10')
  const [customCodes, setCustomCodes] = useState('')
  const [ageMin, setAgeMin] = useState('')
  const [ageMax, setAgeMax] = useState('')
  const [firstAdmission, setFirstAdmission] = useState(false)
  const [minHours, setMinHours] = useState('')
  const [error, setError] = useState<MimicBuilderError | undefined>(undefined)
  const nextId = useRef(1)
  const trimmed = cohortId.trim()

  const matches = useMemo(() => matchDiseases(search), [search])

  /** The scalar criteria the controls currently declare, in fixed funnel order. */
  const scalars = (): MimicCriterionInput[] => {
    const result: MimicCriterionInput[] = []
    const min = ageMin.trim() === '' ? undefined : Number(ageMin)
    const max = ageMax.trim() === '' ? undefined : Number(ageMax)
    if (min !== undefined || max !== undefined) {
      if (min === undefined || max === undefined || !Number.isInteger(min) || !Number.isInteger(max)
        || min < 0 || max > 120 || min > max) {
        return [{ kind: 'age', id: SCALAR_IDS.age, min: Number.NaN, max: Number.NaN }]
      }
      result.push({ kind: 'age', id: SCALAR_IDS.age, min, max })
    }
    if (firstAdmission) result.push({ kind: 'first_admission', id: SCALAR_IDS.firstAdmission, value: true })
    const hours = minHours.trim() === '' ? undefined : Number(minHours)
    if (hours !== undefined) {
      result.push({ kind: 'min_admission_hours', id: SCALAR_IDS.minHours, hours })
    }
    return result
  }

  const addDisease = (entry: MimicIcdEntry) => {
    setError(undefined)
    if (coded.length + 1 > MIMIC_CRITERIA_LIMIT) {
      setError('tooManyCriteria')
      return
    }
    if (entry.codes.length > MIMIC_CODES_PER_CRITERION_LIMIT) {
      setError('tooManyCodes')
      return
    }
    if (coded.some(criterion => criterion.kind === kind && criterion.mode === mode && criterion.label === entry.name)) return
    setCoded([...coded, { kind, id: `c${String(nextId.current++)}`, mode, label: entry.name, codes: entry.codes }])
    setSearch('')
  }

  const addCustom = () => {
    setError(undefined)
    const codes = parseCustomCodes(customCodes, customSystem)
    if (codes === undefined) {
      setError('badCodes')
      return
    }
    if (coded.length + 1 > MIMIC_CRITERIA_LIMIT) {
      setError('tooManyCriteria')
      return
    }
    if (codes.length > MIMIC_CODES_PER_CRITERION_LIMIT) {
      setError('tooManyCodes')
      return
    }
    const label = codes.map(code => code.code).join(', ')
    setCoded([...coded, {
      kind,
      id: `c${String(nextId.current++)}`,
      mode,
      label: label.length > 60 ? `${label.slice(0, 60)}…` : label,
      codes,
    }])
    setCustomCodes('')
  }

  const submit = () => {
    if (!composerFree) return
    if (trimmed === '') {
      setError('needId')
      return
    }
    // The bound the Host declares is on the definition id it receives, so the
    // guard measures the id; the composed message is what reaches the composer.
    if (trimmed.length > MIMIC_COHORT_ID_LIMIT) {
      setError('tooLong')
      return
    }
    const scalarCriteria = scalars()
    const ageCriterion = scalarCriteria[0]
    if (ageCriterion !== undefined && ageCriterion.kind === 'age' && Number.isNaN(ageCriterion.min)) {
      setError('badAge')
      return
    }
    const hoursCriterion = scalarCriteria.find(criterion => criterion.kind === 'min_admission_hours')
    if (hoursCriterion !== undefined && hoursCriterion.kind === 'min_admission_hours'
      && (!Number.isFinite(hoursCriterion.hours) || hoursCriterion.hours < 0 || hoursCriterion.hours > 8760)) {
      setError('badHours')
      return
    }
    const criteria: MimicCriterionInput[] = [...coded, ...scalarCriteria]
    if (criteria.length === 0) {
      setError('needCriteria')
      return
    }
    setError(undefined)
    onSubmitRequest(composeMimicRequest(cohortId, base, criteria, t))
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

      <p className={css.sectionLabel}>{t('mimic.criteria')}</p>
      <div className={css.fieldRow}>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('mimic.criteria.kind')}</span>
          <select
            className={css.select}
            value={kind}
            aria-label={t('mimic.criteria.kind')}
            onChange={(event) => { setKind(event.target.value as MimicCodedKind) }}
          >
            {CODED_KINDS.map(id => <option key={id} value={id}>{t(KIND_KEYS[id])}</option>)}
          </select>
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('mimic.criteria.mode')}</span>
          <select
            className={css.select}
            value={mode}
            aria-label={t('mimic.criteria.mode')}
            onChange={(event) => { setMode(event.target.value as 'include' | 'exclude') }}
          >
            <option value="include">{t(MODE_KEYS.include)}</option>
            <option value="exclude">{t(MODE_KEYS.exclude)}</option>
          </select>
        </label>
      </div>
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('mimic.icd.search')}</span>
        <input
          className={css.input}
          type="text"
          value={search}
          placeholder={t('mimic.icd.search.placeholder')}
          aria-label={t('mimic.icd.search.aria')}
          onChange={(event) => { setSearch(event.target.value) }}
        />
      </label>
      {search.trim() !== '' && (
        matches.length === 0
          ? <p className={css.muted}>{t('mimic.icd.none')}</p>
          : (
            <ul className={css.matchList}>
              {matches.map(entry => (
                <li key={entry.name}>
                  <button
                    type="button"
                    className={css.matchItem}
                    onClick={() => { addDisease(entry) }}
                  >
                    {t('mimic.icd.result', { name: entry.name, count: String(entry.codes.length) })}
                  </button>
                </li>
              ))}
            </ul>
          )
      )}
      <div className={css.fieldRow}>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('mimic.icd.custom', { system: t(SYSTEM_KEYS[customSystem]) })}</span>
          <input
            className={css.input}
            type="text"
            value={customCodes}
            placeholder={t('mimic.icd.custom.placeholder')}
            aria-label={t('mimic.icd.custom.aria')}
            onChange={(event) => { setCustomCodes(event.target.value) }}
          />
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('mimic.icd.custom.system')}</span>
          <select
            className={css.select}
            value={customSystem}
            aria-label={t('mimic.icd.custom.system')}
            onChange={(event) => { setCustomSystem(event.target.value as typeof CODE_SYSTEMS[number]) }}
          >
            {CODE_SYSTEMS.map(id => <option key={id} value={id}>{t(SYSTEM_KEYS[id])}</option>)}
          </select>
        </label>
      </div>
      <button type="button" className={css.addBtn} onClick={addCustom}>
        {t('mimic.icd.custom.add')}
      </button>

      <p className={css.sectionLabel}>{t('mimic.general')}</p>
      <div className={css.fieldRow}>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('mimic.age.min')}</span>
          <input
            className={css.input}
            type="number"
            value={ageMin}
            placeholder={t('mimic.age.placeholder')}
            aria-label={t('mimic.age.min')}
            onChange={(event) => {
              setAgeMin(event.target.value)
              setError(undefined)
            }}
          />
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('mimic.age.max')}</span>
          <input
            className={css.input}
            type="number"
            value={ageMax}
            placeholder={t('mimic.age.placeholder')}
            aria-label={t('mimic.age.max')}
            onChange={(event) => {
              setAgeMax(event.target.value)
              setError(undefined)
            }}
          />
        </label>
      </div>
      <div className={css.fieldRow}>
        <label className={css.checkRow}>
          <input
            type="checkbox"
            checked={firstAdmission}
            onChange={(event) => {
              setFirstAdmission(event.target.checked)
              setError(undefined)
            }}
          />
          <span>{t('mimic.firstAdmission')}</span>
        </label>
        <label className={css.field}>
          <span className={css.fieldLabel}>{t('mimic.minHours')}</span>
          <input
            className={css.input}
            type="number"
            value={minHours}
            placeholder={t('mimic.minHours.placeholder')}
            aria-label={t('mimic.minHours')}
            onChange={(event) => {
              setMinHours(event.target.value)
              setError(undefined)
            }}
          />
        </label>
      </div>

      {coded.length > 0 && (
        <ul className={css.chipRow} aria-label={t('mimic.criteria.list')}>
          {coded.map(criterion => (
            <li key={criterion.id} className={css.chip}>
              <span>
                {t('mimic.criteria.item', {
                  mode: t(MODE_KEYS[criterion.mode]),
                  kind: t(KIND_KEYS[criterion.kind]),
                  label: criterion.label,
                  count: String(criterion.codes.length),
                })}
              </span>
              <button
                type="button"
                className={css.chipRemove}
                aria-label={t('mimic.criteria.remove', { label: criterion.label })}
                onClick={() => { setCoded(coded.filter(candidate => candidate.id !== criterion.id)) }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className={css.muted} role="status">
        {t('mimic.criteria.count', { n: String(coded.length + scalars().filter(criterion => criterion.kind !== 'age' || !Number.isNaN(criterion.min)).length) })}
      </p>
      <p className={css.detail}>{t('mimic.draftLifetime')}</p>
      {error !== undefined && <p className={css.error} role="alert">{t(ERROR_KEYS[error] as TaoluResearchKey)}</p>}
      {!composerFree && <p className={css.attention} role="status">{t('mimic.composerBusy')}</p>}
      <button type="button" className={css.start} disabled={!composerFree} onClick={submit}>
        <IconSearchOutline16 className={css.startGlyph} size={14} />
        {t('mimic.start')}
      </button>
    </div>
  )
}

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
