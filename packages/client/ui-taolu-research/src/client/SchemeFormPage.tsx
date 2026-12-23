/**
 * The stepped scheme-design form, rebuilt to the SaaS-form preview: a left form
 * column (STEP 1 picks one routine, STEP 2 fills the template's human
 * variables) and a right preview column (the scheme preview with its two
 * unwired verbs, then the research preview over the real generation state).
 *
 * This page is the render target of the module entry; the earlier
 * `SchemeUnifiedWorkspace` stays in place untouched and can still be mounted
 * directly. The AI verbs only submit a session request — nothing they do writes
 * page state back. The preview column derives every line from the projection's
 * own state and result fields; it never invents research findings.
 *
 * The one exception is the phenotype slot's own ✦ AI 生成 verb: it opens the
 * candidate dialog (`SchemePhenotypeDialog.tsx`), which pre-screens the dedup
 * snapshot locally and fills the composed selection back into the row — a
 * local write, never a session request.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { clsx } from 'clsx'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { SchemeTaskProjection } from '@deepseek-ai/dsh-taolu-scheme-task/types'
import { SCHEME_MANIFEST } from './scheme-manifest.generated.ts'
import { buildSchemeCatalog, formatSchemePrice, matchSchemeEntries, seedMarkerValues, type SchemeCatalogEntry } from './scheme-catalog.ts'
import {
  composeSchemeRequest, SCHEME_STATE_KEYS, schemeGenerationViewOf, schemeZeroResidueFree,
  type TaoluSchemeProjection,
} from './scheme-view.ts'
import { SchemePhenotypeDialog } from './SchemePhenotypeDialog.tsx'
import { isSchemePhenotypeMarker } from './scheme-phenotype-candidates.ts'
import type { SchemeTaskCommands } from './faces.ts'
import css from './SchemeFormPage.module.css'

/** The same props contract the earlier workspace takes, so the entry only swaps its render target. */
export interface SchemeFormPageProps extends PropsLocale<'taoluResearch'> {
  readonly running: boolean
  readonly projection: TaoluSchemeProjection | undefined
  readonly draftProjection: SchemeTaskProjection | undefined
  readonly composerFree: boolean
  readonly commands: SchemeTaskCommands | undefined
  readonly onSubmitRequest: (request: string) => void
}

/** One template row of STEP 1: the picked state lives on the page, the facets on the catalog. */
function FormCard({ entry, picked, recommended, onPick, t }: {
  readonly entry: SchemeCatalogEntry
  readonly picked: boolean
  readonly recommended: boolean
  readonly onPick: (entry: SchemeCatalogEntry) => void
  readonly t: SchemeFormPageProps['t']
}) {
  return <button type="button" className={clsx(css.tpl, picked && css.tplSelected)} aria-pressed={picked} onClick={() => { onPick(entry) }}>
    <span className={css.tplTop}><strong className={css.tplTitle}>{entry.title}</strong>{recommended && <span className={css.aiChip}>{t('schemeDraft.recommended')}</span>}<span className={css.tplPrice}>{t('scheme.card.price', { price: formatSchemePrice(entry.priceTenths) })}</span></span>
    <span className={css.tplMeta}>{entry.modules.join(' + ')} · {entry.tierLabel} · {t('scheme.card.pending', { n: String(entry.pendingCount) })}</span>
  </button>
}

/** One blue-sourced line of the research preview: a real state or result field, never a story. */
function ResearchItem({ title, body, source, t }: {
  readonly title: string
  readonly body: string
  readonly source: string
  readonly t: SchemeFormPageProps['t']
}) {
  return <article className={css.finding}>
    <b className={css.findingTitle}>{title}</b>
    {body !== '' && <p className={css.findingBody}>{body}</p>}
    <span className={css.source}>{t('schemeForm.research.source', { source })}</span>
  </article>
}

/**
 * The research preview: the projection's real state and result fields, each
 * carrying its source label. Nothing here is synthesized — an empty projection
 * shows only the hint, and a settled run lists exactly what the result reports.
 */
function ResearchPreview({ projection, running, t }: {
  readonly projection: TaoluSchemeProjection | undefined
  readonly running: boolean
  readonly t: SchemeFormPageProps['t']
}) {
  const view = schemeGenerationViewOf(projection, running)
  if (view.kind === 'empty') return <p className={css.researchHint}>{t('schemeForm.research.hint')}</p>
  const stateSource = t('schemeForm.research.source.state')
  if (view.kind === 'running') {
    return <ResearchItem
      title={t(SCHEME_STATE_KEYS[view.status])}
      body={t(view.status === 'running' ? 'scheme.result.running.detail' : 'scheme.result.interrupted.detail')}
      source={stateSource}
      t={t}
    />
  }
  if (view.kind === 'failed') {
    return <>
      <ResearchItem title={t(SCHEME_STATE_KEYS[view.status])} body={t('failed.code', { code: view.code })} source={stateSource} t={t} />
      {view.message !== '' && <ResearchItem title={t('scheme.result.selfcheck')} body={view.message} source={t('schemeForm.research.source.result')} t={t} />}
    </>
  }
  const result = view.result
  const checkSource = t('schemeForm.research.source.selfcheck')
  return <>
    <ResearchItem title={t(SCHEME_STATE_KEYS[view.status])} body={t('scheme.result.template', { id: result.templateId })} source={t('schemeForm.research.source.result')} t={t} />
    <ResearchItem title={t('scheme.result.path')} body={result.outputPath} source={t('schemeForm.research.source.result')} t={t} />
    <ResearchItem title={schemeZeroResidueFree(result) ? t('scheme.result.residual.ok') : t('scheme.result.residual.left')} body="" source={checkSource} t={t} />
    <ResearchItem title={t('scheme.result.filled', { n: String(result.filledSlots) })} body="" source={checkSource} t={t} />
    <ResearchItem title={result.pendingSlots.length === 0 ? t('scheme.result.pending.none') : t('scheme.result.pending.some', { names: result.pendingSlots.join(', ') })} body="" source={checkSource} t={t} />
    {result.report.commentsResidue.length > 0 && <ResearchItem title={t('scheme.result.comments', { n: String(result.report.commentsResidue.length) })} body="" source={checkSource} t={t} />}
  </>
}

/** The scheme preview card's body: a dashed empty state, or the settled run's real identity. */
function SchemePreview({ projection, running, t }: {
  readonly projection: TaoluSchemeProjection | undefined
  readonly running: boolean
  readonly t: SchemeFormPageProps['t']
}) {
  const view = schemeGenerationViewOf(projection, running)
  if (view.kind !== 'completed') return <div className={css.previewEmpty}>{t('schemeForm.preview.empty')}</div>
  return <div className={css.planDoc}>
    <h3>{t('scheme.result.template', { id: view.result.templateId })}</h3>
    <p className={css.planNote}>{t('schemeForm.preview.wordNote')}</p>
    <span className={css.planState}>{t(SCHEME_STATE_KEYS[view.status])}</span>
  </div>
}

/** The stepped form over one template: choose, fill, then generate. */
export function SchemeFormPage({ running, projection, draftProjection, composerFree, commands, onSubmitRequest, t }: SchemeFormPageProps) {
  const catalog = useMemo(() => buildSchemeCatalog(SCHEME_MANIFEST), [])
  const [requirement, setRequirement] = useState(draftProjection?.requirement ?? '')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string>()
  const [values, setValues] = useState<Record<string, string>>({})
  const [rationale, setRationale] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  /** The phenotype marker whose candidate dialog is open, `undefined` while closed. */
  const [phenotypeSlot, setPhenotypeSlot] = useState<string | undefined>(undefined)
  const localEdit = useRef(false)
  const matches = matchSchemeEntries(catalog, { modules: [], activity: undefined, query })
  const selected = selectedId === undefined ? undefined : catalog.find(entry => entry.template.id === selectedId)
  const aiTemplateId = draftProjection?.draft?.source === 'ai' ? draftProjection.draft.templateId : undefined
  const markers = selected === undefined ? [] : [...selected.template.curlyVars, ...selected.template.userMarkers]
  const filled = markers.filter(marker => (values[marker] ?? '').trim() !== '').length
  // The disease the phenotype pre-screen screens by: the form's own disease
  // read, which a tumor template names 肿瘤 instead of 疾病.
  const diseaseKeyword = (values['疾病'] ?? values['肿瘤'] ?? '').trim()

  useEffect(() => {
    const draft = draftProjection?.draft
    if (draft === null || draft === undefined || localEdit.current) return
    const entry = catalog.find(item => item.template.id === draft.templateId)
    if (entry === undefined) return
    setSelectedId(entry.template.id)
    setValues(seedMarkerValues(entry.template, draft.values['疾病'] ?? draft.values['肿瘤'] ?? ''))
    for (const [key, value] of Object.entries(draft.values)) setValues(current => ({ ...current, [key]: value }))
    setRationale(draft.rationale)
  }, [draftProjection?.draft, catalog])

  const save = async (entry: SchemeCatalogEntry, next: Record<string, string>): Promise<boolean> => {
    if (commands === undefined) return true
    const outcome = await commands.selectTemplate({ templateId: entry.template.id, values: next })
    if (outcome.kind === 'refused') { setNotice(outcome.detail); return false }
    return true
  }
  const choose = (entry: SchemeCatalogEntry): void => {
    localEdit.current = true
    setSelectedId(entry.template.id)
    const next = seedMarkerValues(entry.template, values['疾病'] ?? values['肿瘤'] ?? '')
    setValues(next)
    setRationale('')
    setNotice('')
    void save(entry, next).then(ok => { if (ok) localEdit.current = false })
  }
  const start = async (): Promise<void> => {
    if (commands === undefined || requirement.trim() === '' || busy) return
    setBusy(true); setNotice('')
    const result = await commands.startMatch({ requirement, expectedRevision: draftProjection?.revision ?? 0 })
    if (result.kind === 'refused') setNotice(result.detail)
    setBusy(false)
  }
  const assist = (marker: string): void => {
    if (selected === undefined) return
    onSubmitRequest(t('schemeForm.assistRequest', { id: selected.template.id, marker, value: values[marker] ?? '' }))
  }
  const fillPhenotype = (value: string): void => {
    // The dialog hands the composed selection of the phenotype marker it was
    // opened for; the write follows the row editor's own persist path.
    /* v8 ignore next -- the dialog opens only from a picked template's rendered phenotype row, and no control unpicks the template while the dialog is up */
    if (selected === undefined || phenotypeSlot === undefined) return
    setPhenotypeSlot(undefined)
    const next = { ...values, [phenotypeSlot]: value }
    localEdit.current = true
    setValues(next)
    void save(selected, next).then(ok => { if (ok) localEdit.current = false })
  }
  const generate = (): void => {
    if (selected === undefined || busy || !composerFree || running) return
    setBusy(true)
    void save(selected, values).then(ok => {
      if (!ok) { setBusy(false); return }
      onSubmitRequest(composeSchemeRequest({ templateId: selected.template.id, title: selected.title, values: markers.map(marker => ({ marker, value: values[marker] ?? '' })), aiMarkers: selected.template.aiMarkers }, t))
      setBusy(false)
    })
  }
  return <section className={css.page} aria-label={t('scheme.title')}>
    <div className={css.layout}>
      <main className={css.left} data-testid="scheme-form-left">
        <header className={css.pageHead}>
          <h1>{t('scheme.title')}</h1>
          <span className={css.aiChip}>{t('schemeForm.pageChip')}</span>
        </header>
        <p className={css.pageHint}>{t('schemeForm.pageHint')}</p>
        <section className={css.card} aria-label={t('schemeForm.step1')}>
          <div className={css.cardHead}><span className={css.stepNo}>{t('schemeForm.step1Badge')}</span><h2>{t('schemeForm.step1')}</h2></div>
          <p className={css.hint}>{t('schemeForm.step1Hint')}</p>
          <div className={css.requestRow}><input type="text" className={css.input} value={requirement} aria-label={t('schemeDraft.requirement')} placeholder={t('schemeDraft.placeholder')} onChange={event => { setRequirement(event.target.value) }} /><button type="button" className={css.primary} disabled={commands === undefined || requirement.trim() === '' || busy || running || !composerFree} onClick={() => { void start() }}>{busy ? t('schemeDraft.working') : t('schemeDraft.start')}</button></div>
          <input type="search" className={css.input} value={query} aria-label={t('schemeForm.search')} placeholder={t('schemeForm.search')} onChange={event => { setQuery(event.target.value) }} />
          <div className={css.tplGrid}>
            {matches.map(({ entry }) => <FormCard key={entry.template.id} entry={entry} picked={selectedId === entry.template.id} recommended={aiTemplateId === entry.template.id} onPick={choose} t={t} />)}
          </div>
          {matches.length === 0 && <p className={css.empty}>{t('schemeForm.noMatches')}</p>}
          {commands === undefined && <p className={css.notice}>{t('schemeDraft.unavailable')}</p>}
          {notice !== '' && <p className={css.notice} role="alert">{notice}</p>}
        </section>
        <section className={css.card} aria-label={t('schemeForm.step2')}>
          <div className={css.cardHead}><span className={css.stepNo}>{t('schemeForm.step2Badge')}</span><h2>{t('schemeForm.step2')}</h2></div>
          <p className={css.hint}>{t('schemeForm.step2Hint')}</p>
          {selected === undefined ? <div className={css.previewEmpty}>{t('schemeForm.empty')}</div> : <>
            <div className={css.file}><span>{selected.template.fileName}</span></div>
            {rationale !== '' && <p className={css.rationale}>{rationale}</p>}
            <div className={css.fields}>{markers.map(marker => <div className={css.field} key={marker}>
              <span className={css.fieldLabel}>{marker}</span>
              <input type="text" className={css.input} value={values[marker] ?? ''} aria-label={marker} placeholder={t('schemeDraft.pending')} onChange={event => { localEdit.current = true; setValues(current => ({ ...current, [marker]: event.target.value })) }} onBlur={() => { void save(selected, values).then(ok => { if (ok) localEdit.current = false }) }} />
              <span className={css.phActions}>
                {isSchemePhenotypeMarker(marker) && (
                  <button
                    type="button"
                    className={css.phGenerate}
                    disabled={diseaseKeyword === ''}
                    onClick={() => { setPhenotypeSlot(marker) }}
                  >{t('schemePheno.generate')}</button>
                )}
                <button type="button" className={css.aiButton} disabled={!composerFree || running} onClick={() => { assist(marker) }}>{t('schemeForm.assist')}</button>
              </span>
              {isSchemePhenotypeMarker(marker) && (diseaseKeyword === ''
                ? <p className={css.phNote}>{t('schemePheno.needDisease')}</p>
                : <p className={css.phNoteAlt}>{t('schemePheno.hint')}</p>)}
            </div>)}</div>
          </>}
          <p className={css.count}>{t('schemeForm.count', { filled: String(filled), total: String(markers.length) })}</p>
          <p className={css.note}>{t('schemeDraft.generationNote')}</p>
          <div className={css.footer}>
            <button type="button" className={clsx(css.primary, css.bigGenerate)} disabled={selected === undefined || !composerFree || running || busy} onClick={() => { generate() }}>{t('schemeForm.generate')}</button>
          </div>
          {!composerFree && <p className={css.notice} role="status">{t('scheme.composerBusy')}</p>}
        </section>
      </main>
      <aside className={css.right} data-testid="scheme-form-right">
        <section className={css.card} aria-label={t('schemeForm.preview.title')}>
          <div className={css.cardHead}><h2>{t('schemeForm.preview.title')}</h2><div className={css.cardActions}>
            <button type="button" className={css.ghostSmall} disabled>{t('schemeForm.preview.edit')}</button>
            <button type="button" className={css.ghostSmall} disabled>{t('schemeForm.preview.download')}</button>
          </div></div>
          <SchemePreview projection={projection} running={running} t={t} />
          <p className={css.offline}>{t('schemeForm.preview.offline')}</p>
        </section>
        <section className={css.card} aria-label={t('schemeForm.research.title')}>
          <div className={css.cardHead}><h2>{t('schemeForm.research.title')}</h2></div>
          <ResearchPreview projection={projection} running={running} t={t} />
        </section>
      </aside>
    </div>
    <SchemePhenotypeDialog
      open={phenotypeSlot !== undefined}
      disease={diseaseKeyword}
      onClose={() => { setPhenotypeSlot(undefined) }}
      onFill={fillPhenotype}
      t={t}
    />
  </section>
}
