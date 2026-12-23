/**
 * The scheme-design module's workspace: a three-step guided flow over the
 * archived template library — a requirements form that filters the catalogue,
 * a picker dialog that prices the matches and renders the candidate card's
 * original `.docx` beside them, and a fill view over the variables of the one
 * template the reader picks.
 *
 * Every fact shown comes from the generated manifest
 * (`scheme-manifest.generated.ts`) through the pure derivations of
 * `scheme-catalog.ts`, so this page restates no marker or price the archive
 * does not carry. The two editable marker groups are the author's; the third
 * is what the AI pass drafts when the reader generates.
 *
 * The one verb of the fill view, 生成方案, hands a composed request — the
 * template id, the human-filled values verbatim, and the AI slot names — to
 * the owning Session's own composer input path (the same draft write and
 * submit the center composer's Send button performs, the QaWorkspace
 * precedent). The manual generation action calls no tool or HTTP endpoint:
 * the agent drafts the AI materials from the session's
 * research context and calls `taolu_scheme_generate`. The generation's state
 * and its settled artifact path arrive back through the `taoluScheme` Session
 * projection (see `scheme-view.ts`); export goes as far as copying the draft
 * path — in-browser download and preview are follow-up work.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { SchemeFormPage } from './SchemeFormPage.tsx'
import { clsx } from 'clsx'
import { renderAsync } from 'docx-preview'
import {
  Button, IconChevronDownOutline14, IconCopyOutline16, IconListPenOutline16, Input, Menu, Modal, writeClipboard,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { SCHEME_MANIFEST } from './scheme-manifest.generated.ts'
import {
  buildSchemeCatalog, formatSchemePrice, matchSchemeEntries, parseSchemeBudget,
  SCHEME_ACTIVITIES, SCHEME_MODULE_IDS, schemeBudgetVerdict, seedMarkerValues,
  type SchemeActivity, type SchemeCatalogEntry, type SchemeMatch, type SchemeModuleId, type SchemeTemplateEntry,
} from './scheme-catalog.ts'
import {
  composeSchemeRequest, SCHEME_STATE_KEYS, schemeGenerationViewOf, schemeZeroResidueFree,
  type TaoluSchemeProjection, type TaoluSchemeResult,
} from './scheme-view.ts'
import type {} from '@deepseek-ai/dsh-taolu-scheme-task'
import type { TaoluSchemeTaskInjected } from './faces.ts'
import { composerIsFree } from './TaoluResearchPanel.tsx'
import type { TaoluResearchKey } from './locales.ts'
import css from './SchemeWorkspace.module.css'

/** The workspace's translate thunk. */
type SchemeT = PropsLocale<'taoluResearch'>['t']

/** Props of the scheme-design workspace: the manifest it presents, the generation link, and copy. */
export interface SchemeWorkspaceProps extends PropsLocale<'taoluResearch'> {
  /**
   * The template library to present, in manifest order.
   *
   * A parameter rather than the module constant so the page's presentation of
   * a library can be read on its own, the shipped 46 entries included.
   */
  readonly templates?: readonly SchemeTemplateEntry[]
  /** Whether the owning Session is still running; what separates 生成中 from 已中断. */
  readonly running: boolean
  /** The accepted `taoluScheme` projection, or `undefined` while the capability is absent. */
  readonly projection: TaoluSchemeProjection | undefined
  /** Whether the Session composer is empty and idle, so this page may write into it. */
  readonly composerFree: boolean
  /** Submit one generation request through the owning Session's composer input. */
  readonly onSubmitRequest: (request: string) => void
}

/** Full props of the page: the tab's runtime share and the locale seat. */
export type SchemeResearchPanelProps =
  PropsRuntime<'taolu.workbench.module'>
  & PropsLocale<'taoluResearch'>
  & InjectFace<TaoluSchemeTaskInjected>

/**
 * Render the right column's scheme-design page: the tab's own reads, then the
 * workspace over them.
 *
 * The reads are the page's, not the workspace's, so the workspace stays a pure
 * function of values a test can hand it directly. The one submission path is
 * the Session standard kit's composer input, and it runs only while that
 * composer is empty and idle (the QaResearchPanel precedent).
 * @param props - the Session standard kit and copy.
 * @returns the page element.
 */
export function SchemeResearchPanel({ useSession, useProjection, useInput, inputActions, taskCommands, t }: SchemeResearchPanelProps) {
  const running = useSession(state => state.running)
  const input = useInput(state => state)
  return <SchemeFormPage
    running={running}
    projection={useProjection('taoluScheme')}
    draftProjection={useProjection('taoluSchemeTask')}
    composerFree={composerIsFree(input)}
    commands={taskCommands}
    onSubmitRequest={(request) => { inputActions.setDraft(request); inputActions.submit() }}
    t={t}
  />
}

/** Localized chip label key for each selectable module id. */
const MODULE_LABEL_KEYS: Record<SchemeModuleId, TaoluResearchKey> = {
  '转录组': 'scheme.module.transcriptome',
  '单细胞': 'scheme.module.singleCell',
  '网络药理学': 'scheme.module.networkPharmacology',
  '网络毒理学': 'scheme.module.networkToxicology',
  '孟德尔随机化': 'scheme.module.mendelianRandomization',
  'FAERS数据库': 'scheme.module.faers',
  '文献计量学': 'scheme.module.bibliometrics',
}

/** One budget badge's text and tone, as a verdict gives it. */
interface BudgetBadge {
  readonly text: string
  readonly tone: 'extra' | 'exact' | 'over'
}

/**
 * The menu id of the default dropdown row, 全部活动. It is deliberately not a
 * vocabulary id: picking it clears the campaign filter rather than naming one.
 */
const ACTIVITY_ALL_ID = 'all'

/**
 * The badge one priced template earns from the reader's budget: the headroom
 * note under it, the plain word at it, and the caution above it.
 * @param priceTenths - the template's derived price in tenths of a `w`.
 * @param budgetTenths - the parsed budget, or `undefined` when the field holds no number.
 * @param t - the workspace's translate thunk.
 * @returns the badge, or `undefined` when no budget participates.
 */
function budgetBadge(priceTenths: number, budgetTenths: number | undefined, t: SchemeT): BudgetBadge | undefined {
  if (budgetTenths === undefined) return undefined
  const verdict = schemeBudgetVerdict(priceTenths, budgetTenths)
  if (verdict === 'extra') {
    return { text: t('scheme.budget.extra', { rest: formatSchemePrice(budgetTenths - priceTenths) }), tone: 'extra' }
  }
  if (verdict === 'exact') return { text: t('scheme.budget.exact'), tone: 'exact' }
  return { text: t('scheme.budget.over', { over: formatSchemePrice(priceTenths - budgetTenths) }), tone: 'over' }
}

/**
 * Render the scheme-design page.
 *
 * The library is the generated manifest; the form values, the picker state,
 * and the marker values are local to the page. The generation link arrives as
 * plain props: the Session's liveness, the `taoluScheme` projection read, the
 * composer's freeness, and the one submit verb — the panel above owns the
 * framework reads, so this component stays a pure function of handed values.
 * @param props - the template library, the generation link, and copy.
 * @returns the page element.
 */
export function SchemeWorkspace({
  templates = SCHEME_MANIFEST, running, projection, composerFree, onSubmitRequest, t,
}: SchemeWorkspaceProps) {
  const catalog = useMemo(() => buildSchemeCatalog(templates), [templates])
  const [disease, setDisease] = useState('')
  const [modules, setModules] = useState<readonly SchemeModuleId[]>([])
  const [activity, setActivity] = useState<SchemeActivity | undefined>(undefined)
  const [activityMenuOpen, setActivityMenuOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [budgetRaw, setBudgetRaw] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [candidate, setCandidate] = useState<SchemeCatalogEntry | undefined>(undefined)
  const [pickedId, setPickedId] = useState<string | undefined>(undefined)
  const [values, setValues] = useState<Record<string, string>>({})

  const matches = matchSchemeEntries(catalog, { modules, activity: activity?.id, query })
  const budgetTenths = parseSchemeBudget(budgetRaw)
  const picked = pickedId === undefined ? undefined : catalog.find(entry => entry.template.id === pickedId)
  const combo = modules.map(id => t(MODULE_LABEL_KEYS[id])).join(' + ')
  // A picked campaign the library records no template for states so below the
  // dropdown, whatever the other filters hold.
  const activityEmpty = activity !== undefined && !catalog.some(entry => entry.activity === activity.id)

  const toggleModule = (id: SchemeModuleId): void => {
    setModules(current => current.includes(id) ? current.filter(other => other !== id) : [...current, id])
  }
  const openPicker = (): void => {
    setCandidate(undefined)
    setPickerOpen(true)
  }
  const confirmPick = (entry: SchemeCatalogEntry): void => {
    setPickedId(entry.template.id)
    setValues(seedMarkerValues(entry.template, disease))
    setPickerOpen(false)
  }
  const repick = (): void => {
    setCandidate(picked)
    setPickedId(undefined)
    setPickerOpen(true)
  }

  return (
    <section className={css.page} aria-label={t('scheme.title')}>
      {picked === undefined
        ? (
          <>
            <div className={css.controls}>
              <p className={css.controlsTitle}>{t('scheme.title')}</p>
              <p className={css.intro}>{t('scheme.intro')}</p>
            </div>
            <div className={css.form}>
              <FieldBlock name={t('scheme.form.disease')} hint={t('scheme.form.disease.hint')}>
                <Input
                  type="text"
                  value={disease}
                  aria-label={t('scheme.form.disease.aria')}
                  placeholder={t('scheme.form.disease.placeholder')}
                  onChange={(event) => { setDisease(event.target.value) }}
                />
              </FieldBlock>
              <FieldBlock name={t('scheme.form.modules')} hint={t('scheme.form.modules.hint')}>
                <div className={css.chips} role="group" aria-label={t('scheme.form.modules.aria')}>
                  {SCHEME_MODULE_IDS.map(id => (
                    <button
                      key={id}
                      type="button"
                      className={clsx(css.chip, modules.includes(id) && css.chipSelected)}
                      aria-pressed={modules.includes(id)}
                      onClick={() => { toggleModule(id) }}
                    >
                      {t(MODULE_LABEL_KEYS[id])}
                    </button>
                  ))}
                </div>
                {modules.length > 0 && (
                  <p className={css.combo}>{t('scheme.form.combo', { combo })}</p>
                )}
              </FieldBlock>
              <FieldBlock name={t('scheme.form.activity')} hint={t('scheme.form.activity.hint')}>
                <Menu
                  open={activityMenuOpen}
                  // The campaign names are the Feishu field's own wording,
                  // rendered verbatim — they ride no locale dictionary.
                  items={[
                    { id: ACTIVITY_ALL_ID, label: t('scheme.form.activity.all') },
                    ...SCHEME_ACTIVITIES.map(item => ({ id: item.id, label: item.name })),
                  ]}
                  selectedId={activity?.id ?? ACTIVITY_ALL_ID}
                  onSelect={(id) => {
                    setActivityMenuOpen(false)
                    // The default row's id is no vocabulary id, so the lookup
                    // misses it and the pick clears the campaign filter.
                    setActivity(SCHEME_ACTIVITIES.find(item => item.id === id))
                  }}
                  onClose={() => { setActivityMenuOpen(false) }}
                  anchor={(
                    <button
                      type="button"
                      className={css.activityTrigger}
                      aria-label={t('scheme.form.activity.aria')}
                      aria-haspopup="menu"
                      aria-expanded={activityMenuOpen}
                      onClick={() => { setActivityMenuOpen(open => !open) }}
                    >
                      <span className={css.activityValue}>{activity?.name ?? t('scheme.form.activity.all')}</span>
                      <IconChevronDownOutline14 size={14} />
                    </button>
                  )}
                />
                {activityEmpty && <p className={css.activityHint}>{t('scheme.form.activity.empty')}</p>}
              </FieldBlock>
              <FieldBlock name={t('scheme.form.search')} hint={t('scheme.form.search.hint')}>
                <Input
                  type="search"
                  value={query}
                  aria-label={t('scheme.form.search.aria')}
                  placeholder={t('scheme.form.search.placeholder')}
                  icon={<IconListPenOutline16 size={14} />}
                  onChange={(event) => { setQuery(event.target.value) }}
                />
              </FieldBlock>
              <FieldBlock name={t('scheme.form.budget')} hint={t('scheme.form.budget.hint')}>
                <span className={css.budgetRow}>
                  <span className={css.budgetInput}>
                    <Input
                      type="text"
                      inputMode="decimal"
                      value={budgetRaw}
                      aria-label={t('scheme.form.budget.aria')}
                      onChange={(event) => { setBudgetRaw(event.target.value) }}
                    />
                  </span>
                  <span className={css.budgetUnit}>{t('scheme.form.budget.unit')}</span>
                  <span className={css.budgetNote}>{t('scheme.form.budget.note')}</span>
                </span>
              </FieldBlock>
            </div>
            <div className={css.matchbar}>
              <p className={css.matchCount}>{t('scheme.match.count', { n: String(matches.length) })}</p>
              <Button
                variant="primary"
                size="md"
                disabled={modules.length === 0 || matches.length === 0}
                onClick={openPicker}
              >
                {t('scheme.match.pick')}
              </Button>
            </div>
          </>
        )
        : (
          <FillView
            entry={picked}
            disease={disease}
            values={values}
            setValues={setValues}
            onRepick={repick}
            running={running}
            projection={projection}
            composerFree={composerFree}
            onSubmitRequest={onSubmitRequest}
            t={t}
          />
        )}
      <TemplatePicker
        open={pickerOpen}
        matches={matches}
        candidate={candidate}
        budgetTenths={budgetTenths}
        combo={combo}
        onCandidate={setCandidate}
        onConfirm={confirmPick}
        onClose={() => { setPickerOpen(false) }}
        t={t}
      />
    </section>
  )
}

/** One named form field: the label line over the control. */
function FieldBlock({ name, hint, children }: {
  readonly name: string
  readonly hint: string
  readonly children: ReactNode
}) {
  return (
    <div className={css.fieldBlock}>
      <div className={css.fieldHead}>
        <span className={css.fieldName}>{name}</span>
        <span className={css.fieldHint}>{hint}</span>
      </div>
      {children}
    </div>
  )
}

/** The picker dialog: one priced card per matched template, with a live preview column. */
function TemplatePicker({ open, matches, candidate, budgetTenths, combo, onCandidate, onConfirm, onClose, t }: {
  readonly open: boolean
  readonly matches: readonly SchemeMatch[]
  readonly candidate: SchemeCatalogEntry | undefined
  readonly budgetTenths: number | undefined
  readonly combo: string
  readonly onCandidate: (entry: SchemeCatalogEntry) => void
  readonly onConfirm: (entry: SchemeCatalogEntry) => void
  readonly onClose: () => void
  readonly t: SchemeT
}) {  return (
  <Modal
    open={open}
    title={t('scheme.match.pick')}
    closeLabel={t('scheme.picker.close')}
    description={t('scheme.picker.summary', { combo, n: String(matches.length) })}
    // `noUncheckedIndexedAccess` types the class lookup as possibly absent;
    // the sheet always carries it, and clsx treats the empty string as nothing.
    /* v8 ignore next -- a local class is always emitted, so the empty-string arm is type-level only */
    className={css.pickerDialog ?? ''}
    onClose={onClose}
    footer={(
      <>
        <Button variant="ghost" size="md" onClick={onClose}>{t('scheme.picker.back')}</Button>
        {candidate === undefined
          ? <Button variant="primary" size="md" disabled>{t('scheme.picker.confirm')}</Button>
          : (
            <Button variant="primary" size="md" onClick={() => { onConfirm(candidate) }}>
              {t('scheme.picker.confirm')}
            </Button>
          )}
      </>
    )}
  >
    <div className={css.pickerBody}>
      <ul className={css.cards}>
        {matches.map(match => (
          <PickerCard
            key={match.entry.template.id}
            match={match}
            selected={candidate?.template.id === match.entry.template.id}
            budgetTenths={budgetTenths}
            onCandidate={onCandidate}
            t={t}
          />
        ))}
      </ul>
      <CandidatePreview candidate={candidate} t={t} />
    </div>
  </Modal>
)
}

/**
 * The picker's right column: the candidate template's original `.docx`,
 * rendered read-only.
 *
 * Until a card is picked the column carries only its empty-state hint. Once
 * one is, the column keeps the card's title as its heading and mounts the
 * document renderer for the entry's own `relativePath`, so the preview can
 * never disagree with the file the card stands for. Nothing here takes input
 * — previewing is looking, not filling.
 * @param props.candidate - the picked card's catalog entry, when one is picked.
 * @param props.t - the workspace's translate thunk.
 * @returns the preview column.
 */
function CandidatePreview({ candidate, t }: {
  readonly candidate: SchemeCatalogEntry | undefined
  readonly t: SchemeT
}) {
  if (candidate === undefined) {
    return (
      <aside className={css.previewEmpty} aria-label={t('scheme.preview.aria')}>
        <p className={css.previewEmptyText}>{t('scheme.preview.empty')}</p>
      </aside>
    )
  }
  return (
    <aside className={css.preview} aria-label={t('scheme.preview.aria')}>
      <p className={css.previewTitle}>{candidate.title}</p>
      <CandidateDocument relativePath={candidate.template.relativePath} t={t} />
    </aside>
  )
}

/** How far one candidate document's load-and-render pass has got. */
type DocumentStatus = 'loading' | 'ready' | 'error'

/**
 * The upper bound of the fit-to-width scale. A page narrower than the column
 * may be enlarged to fill it, but magnifying a rendered page past this reads
 * blurry without making more of the document legible, so the scale stops here.
 */
const MAX_PREVIEW_SCALE = 1.5

/** The measured fit of the rendered document into the preview column's width. */
interface PreviewFit {
  /** The factor the rendered document is scaled by. */
  readonly scale: number
  /** The scaled pixel height the host box is set to, so the column's vertical scroll matches what is on screen. */
  readonly height: number
}

/**
 * The candidate template's `.docx`, fetched on demand and rendered in place.
 *
 * The document is not part of the bundle: the component GETs the entry's
 * `relativePath` under the static `/scheme-templates/` tree (each segment
 * URL-encoded, so the archive's Chinese directory names survive), then hands
 * the bytes to docx-preview, which draws the original headings, tables, and
 * images into the host div. The render skips the library's gray desk wrapper
 * (`inWrapper: false`), so the pages sit directly in the host and no gray band
 * is painted above them. The pages lay out at Word's own page width, wider
 * than the column, so after each render the host measures the document
 * against its own width and scales it to fit; a `ResizeObserver` re-fits when
 * the column's size follows the dialog. A re-pick re-runs the whole pass,
 * resets the fit, and disconnects the observer; a response that settles after
 * the pass was superseded writes nothing, so a slow answer for card A can
 * never overwrite card B's render. The rendered DOM is docx-preview's own —
 * the page mounts no control inside it.
 * @param props.relativePath - the entry's path relative to the template root, `/`-separated.
 * @param props.t - the workspace's translate thunk.
 * @returns the loading, failure, or rendered document region.
 */
export function CandidateDocument({ relativePath, t }: {
  readonly relativePath: string
  readonly t: SchemeT
}) {
  const host = useRef<HTMLDivElement | null>(null)
  const [status, setStatus] = useState<DocumentStatus>('loading')
  const [attempt, setAttempt] = useState(0)
  const [fit, setFit] = useState<PreviewFit | undefined>(undefined)
  useEffect(() => {
    const container = host.current
    /* v8 ignore next -- ref-null guard: React attaches the host div before running effects. */
    if (container === null) return
    let stale = false
    setStatus('loading')
    setFit(undefined)
    container.replaceChildren()
    const url = `/scheme-templates/${relativePath.split('/').map(encodeURIComponent).join('/')}`
    // A transform changes no layout, so the host's scroll sizes stay the
    // document's unscaled page geometry whatever the current fit draws.
    const refit = (): void => {
      const documentWidth = container.scrollWidth
      const availableWidth = container.clientWidth
      // An unmeasured render — an interrupted pass, a host with no layout, or
      // a column with no width — fits nothing; keep the natural layout.
      if (documentWidth <= 0 || availableWidth <= 0) {
        setFit(undefined)
        return
      }
      const scale = Math.min(availableWidth / documentWidth, MAX_PREVIEW_SCALE)
      setFit({ scale, height: container.scrollHeight * scale })
    }
    // Every browser ships ResizeObserver; jsdom does not, and the specs stub
    // it on globalThis — no capability branch in production code.
    const observer = new globalThis.ResizeObserver(refit)
    observer.observe(container)
    fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`GET ${url} answered ${String(response.status)}`)
        return response.arrayBuffer()
      })
      .then(async (buffer) => {
        if (stale) return
        await renderAsync(buffer, container, undefined, { inWrapper: false })
        if (stale) return
        refit()
        setStatus('ready')
      })
      .catch(() => {
        // Any failure — transport, non-200, or a document docx-preview cannot
        // read — lands in the same failure state; the retry button reruns the pass.
        if (!stale) setStatus('error')
      })
    return () => {
      stale = true
      observer.disconnect()
    }
  }, [relativePath, attempt])
  return (
    <div className={css.previewDocument}>
      {status === 'loading' && <p className={css.previewStatus}>{t('scheme.preview.loading')}</p>}
      {status === 'error' && (
        <>
          <p className={css.previewStatus} role="alert">{t('scheme.preview.error')}</p>
          <Button variant="ghost" size="md" onClick={() => { setAttempt(current => current + 1) }}>
            {t('scheme.preview.retry')}
          </Button>
        </>
      )}
      <div
        ref={host}
        className={css.previewDocx}
        // The explicit height takes back the layout box the unscaled content
        // would keep — transform leaves layout size alone — so the column's
        // vertical scroll matches the scaled page instead of a huge blank tail.
        style={fit === undefined ? undefined : { transform: `scale(${fit.scale})`, height: `${fit.height}px` }}
      />
    </div>
  )
}

/** One matched template's card: title, price, tags, and the raw file name beneath. */
function PickerCard({ match, selected, budgetTenths, onCandidate, t }: {
  readonly match: SchemeMatch
  readonly selected: boolean
  readonly budgetTenths: number | undefined
  readonly onCandidate: (entry: SchemeCatalogEntry) => void
  readonly t: SchemeT
}) {
  const entry = match.entry
  const badge = budgetBadge(entry.priceTenths, budgetTenths, t)
  return (
    <li>
      <button
        type="button"
        className={clsx(css.card, selected && css.cardSelected, badge?.tone === 'over' && css.cardOver)}
        aria-pressed={selected}
        onClick={() => { onCandidate(entry) }}
      >
        <span className={css.cardTop}>
          <span className={css.cardTitle}>{entry.title}</span>
          <span className={css.cardPrice}>{t('scheme.card.price', { price: formatSchemePrice(entry.priceTenths) })}</span>
        </span>
        <span className={css.tags}>
          <span className={clsx(css.tag, css.tagStrong)}>{entry.tierLabel}</span>
          {entry.express && <span className={css.tag}>{t('scheme.card.delivery')}</span>}
          {badge !== undefined && (
            <span className={clsx(css.tag, badge.tone === 'extra' && css.tagOk, badge.tone === 'over' && css.tagWarn)}>
              {badge.text}
            </span>
          )}
          {match.extraModules.length > 0 && (
            <span className={css.tag}>
              {t('scheme.card.extra', { modules: match.extraModules.map(id => t(MODULE_LABEL_KEYS[id])).join(' + ') })}
            </span>
          )}
          <span className={css.tag}>{t('scheme.card.pending', { n: String(entry.pendingCount) })}</span>
        </span>
        <span className={css.cardFile}>{entry.template.fileName}</span>
      </button>
    </li>
  )
}

/** The fill view: the picked template's identity card over its three marker groups, then the generation link. */
function FillView({ entry, disease, values, setValues, onRepick, running, projection, composerFree, onSubmitRequest, t }: {
  readonly entry: SchemeCatalogEntry
  readonly disease: string
  readonly values: Record<string, string>
  readonly setValues: (update: (current: Record<string, string>) => Record<string, string>) => void
  readonly onRepick: () => void
  readonly running: boolean
  readonly projection: TaoluSchemeProjection | undefined
  readonly composerFree: boolean
  readonly onSubmitRequest: (request: string) => void
  readonly t: SchemeT
}) {
  const template = entry.template
  const carried = disease.trim() !== ''
  // The one submission: the composed request names the template, lists every
  // editable marker's value as typed, and asks the model to draft the AI
  // markers from the session's research context before calling the tool. The
  // disabled verb is the gate — a composer holding the user's own draft is
  // never overwritten (the QaControls precedent).
  const generate = (): void => {
    onSubmitRequest(composeSchemeRequest({
      templateId: template.id,
      title: entry.title,
      values: [...template.curlyVars, ...template.userMarkers]
        // Picking a template seeded one value per editable marker, so the
        // record holds each of these keys.
        .map(marker => ({ marker, value: values[marker] ?? '' })),
      aiMarkers: template.aiMarkers,
    }, t))
  }
  const field = (marker: string, group: 'curly' | 'user') => (
    <label key={marker} className={css.field}>
      <span className={css.fieldLabel}>
        {marker}
        {group === 'curly' && carried && marker === '疾病' && (
          <span className={css.carried}>{t('scheme.curly.carried')}</span>
        )}
      </span>
      <Input
        type="text"
        // Picking a template seeded one value per editable marker, so the
        // record holds this key.
        value={values[marker]}
        aria-label={marker}
        onChange={(event) => {
          const next = event.target.value
          setValues(current => ({ ...current, [marker]: next }))
        }}
      />
    </label>
  )
  return (
    <>
      <div className={css.backRow}>
        <button type="button" className={css.backLink} onClick={onRepick}>{t('scheme.fill.back')}</button>
      </div>
      <div className={css.fillBody}>
        <div className={css.identity}>
          <p className={css.identityTitle}>{entry.title}</p>
          <div className={css.tags}>
            <span className={clsx(css.tag, css.tagStrong)}>{entry.tierLabel}</span>
            <span className={css.tag}>{t('scheme.card.price', { price: formatSchemePrice(entry.priceTenths) })}</span>
            {entry.express && <span className={css.tag}>{t('scheme.card.delivery')}</span>}
            <span className={css.tag}>{t('scheme.card.pending', { n: String(entry.pendingCount) })}</span>
          </div>
          <p className={css.muted}>{template.fileName}</p>
        </div>
        <MarkerGroup
          title={t('scheme.curly.title')}
          detail={t('scheme.curly.detail')}
          empty={t('scheme.curly.none')}
          markers={template.curlyVars}
        >
          {template.curlyVars.map(marker => field(marker, 'curly'))}
        </MarkerGroup>
        <MarkerGroup
          title={t('scheme.user.title')}
          detail={t('scheme.user.detail')}
          empty={t('scheme.user.none')}
          markers={template.userMarkers}
        >
          {template.userMarkers.map(marker => field(marker, 'user'))}
        </MarkerGroup>
        <details className={css.fold}>
          <summary className={css.foldSummary}>
            {t('scheme.ai.fold', { n: String(template.aiMarkers.length) })}
          </summary>
          <div className={css.foldBody}>
            {template.aiMarkers.length === 0
              ? <p className={css.muted}>{t('scheme.ai.none')}</p>
              : template.aiMarkers.map(marker => <p key={marker} className={css.aiMarker}>{marker}</p>)}
          </div>
        </details>
        <details className={css.fold}>
          <summary className={css.foldSummary}>{t('scheme.detail.fold')}</summary>
          <div className={css.foldBody}>
            <p className={css.muted}>{t('scheme.template.path') + ': ' + template.relativePath}</p>
            <p className={css.muted}>
              {t('scheme.template.bytes') + ': ' + t('scheme.template.bytesUnit', { bytes: String(template.bytes) })}
            </p>
            <p className={css.muted}>{t('scheme.template.sha256') + ': ' + template.sha256}</p>
          </div>
        </details>
        <div className={css.generate}>
          <Button
            variant="primary"
            size="md"
            disabled={!composerFree}
            icon={<IconListPenOutline16 size={14} />}
            onClick={generate}
          >
            {t('scheme.generate')}
          </Button>
          {!composerFree && <p className={css.attention} role="status">{t('scheme.composerBusy')}</p>}
          <p className={css.detail}>{t('scheme.generate.note')}</p>
        </div>
        <GenerationStatus projection={projection} running={running} t={t} />
      </div>
    </>
  )
}

/**
 * The generation status block: the latest `taoluScheme` run as the projection
 * states it.
 *
 * The honest empty state says 尚未生成 while the session carries no record; a
 * run in flight reads 生成中 only while its Session still runs; a failure
 * states the durable code and message; a completion carries the artifact path
 * and the self-check summary. The block derives nothing of its own — the view
 * mapping lives in `scheme-view.ts`.
 * @param props.projection - the `taoluScheme` projection read, or `undefined` while the capability is absent.
 * @param props.running - whether the owning Session is still running.
 * @param props.t - the workspace's translate thunk.
 * @returns the status block element.
 */
export function GenerationStatus({ projection, running, t }: {
  readonly projection: TaoluSchemeProjection | undefined
  readonly running: boolean
  readonly t: SchemeT
}) {
  const view = schemeGenerationViewOf(projection, running)
  return (
    <section className={css.result} aria-label={t('scheme.result.title')}>
      <p className={css.sectionTitle}>{t('scheme.result.title')}</p>
      {view.kind === 'empty' && (
        <>
          <p className={css.detail}>{t('scheme.result.empty.title')}</p>
          <p className={css.muted}>{t('scheme.result.empty.detail')}</p>
        </>
      )}
      {view.kind === 'running' && (
        <>
          <p className={css.tags}>
            <span className={clsx(css.tag, css.tagStrong)}>{t(SCHEME_STATE_KEYS[view.status])}</span>
          </p>
          <p className={css.detail}>
            {t(view.status === 'running' ? 'scheme.result.running.detail' : 'scheme.result.interrupted.detail')}
          </p>
        </>
      )}
      {view.kind === 'failed' && (
        <>
          <p className={css.tags}>
            <span className={clsx(css.tag, view.status === 'failed' ? css.tagWarn : undefined)}>
              {t(SCHEME_STATE_KEYS[view.status])}
            </span>
          </p>
          {view.status === 'failed' && (
            <>
              <p className={css.attention} role="alert">{t('failed.code', { code: view.code })}</p>
              {view.message !== '' && <p className={css.muted}>{view.message}</p>}
            </>
          )}
        </>
      )}
      {view.kind === 'completed' && <GenerationResult status={view.status} result={view.result} t={t} />}
    </section>
  )
}

/**
 * The settled generation's card: the artifact path with its copy verb, then
 * the self-check summary.
 *
 * The badge carries the run's own settlement: a draft with the 待定
 * placeholder is a successful generation and reads 已完成 · 含待定项, never a
 * failure. Export goes as far as the copy verb — the draft lives at the path
 * the engine wrote, and the card states that in-browser download and preview
 * are follow-up work rather than offering a control it cannot honour. The
 * copied feedback keys on the path copied, so a newer result never inherits
 * the previous one's 已复制.
 * @param props.status - the run's settled status: `generated`, or `generated_with_pending` when the draft carries the 待定 placeholder.
 * @param props.result - the settled run's result, as the projection carries it.
 * @param props.t - the workspace's translate thunk.
 * @returns the result card's body.
 */
function GenerationResult({ status, result, t }: {
  readonly status: 'generated' | 'generated_with_pending'
  readonly result: TaoluSchemeResult
  readonly t: SchemeT
}) {
  const [copy, setCopy] = useState<{ readonly path: string; readonly ok: boolean } | null>(null)
  const copied = copy !== null && copy.ok && copy.path === result.outputPath
  const copyFailed = copy !== null && !copy.ok && copy.path === result.outputPath
  return (
    <>
      <p className={css.tags}>
        <span className={clsx(css.tag, css.tagStrong)}>{t(SCHEME_STATE_KEYS[status])}</span>
      </p>
      <p className={css.muted}>{t('scheme.result.template', { id: result.templateId })}</p>
      <p className={css.muted}>{t('scheme.result.path')}</p>
      <div className={css.pathRow}>
        <p className={css.pathText}>{result.outputPath}</p>
        <Button
          variant="ghost"
          size="sm"
          icon={<IconCopyOutline16 size={14} />}
          aria-label={t('scheme.result.copy')}
          onClick={() => {
            void writeClipboard(result.outputPath).then((ok) => { setCopy({ path: result.outputPath, ok }) })
          }}
        >
          {copied ? t('scheme.result.copied') : t('scheme.result.copy')}
        </Button>
      </div>
      {copyFailed && <p className={css.attention} role="alert">{t('scheme.result.copyFailed')}</p>}
      <p className={css.sectionTitle}>{t('scheme.result.selfcheck')}</p>
      <ul className={css.checkList}>
        <li>{schemeZeroResidueFree(result) ? t('scheme.result.residual.ok') : t('scheme.result.residual.left')}</li>
        <li>{t('scheme.result.filled', { n: String(result.filledSlots) })}</li>
        <li>
          {result.pendingSlots.length === 0
            ? t('scheme.result.pending.none')
            : t('scheme.result.pending.some', { names: result.pendingSlots.join(', ') })}
        </li>
        {result.report.commentsResidue.length > 0 && (
          <li>{t('scheme.result.comments', { n: String(result.report.commentsResidue.length) })}</li>
        )}
      </ul>
      <p className={css.muted}>{t('scheme.result.exportNote')}</p>
    </>
  )
}

/**
 * One titled group of markers over the controls, or the group's own empty
 * state when the template carries none.
 * @param props.title - the group's heading.
 * @param props.detail - the group's supporting line.
 * @param props.empty - the empty-state text.
 * @param props.markers - the markers the template carries in this group.
 * @param props.children - one control per marker.
 * @returns the group element.
 */
function MarkerGroup({ title, detail, empty, markers, children }: {
  readonly title: string
  readonly detail: string
  readonly empty: string
  readonly markers: readonly string[]
  readonly children: ReactNode
}) {
  return (
    <fieldset className={css.markerGroup}>
      <legend className={css.sectionTitle}>{title}</legend>
      <p className={css.detail}>{detail}</p>
      {markers.length === 0
        ? <p className={css.muted}>{empty}</p>
        : <div className={css.fields}>{children}</div>}
    </fieldset>
  )
}
