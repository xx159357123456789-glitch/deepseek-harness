/** One Session-backed scheme draft: AI recommendation and manual selection share the same template and values. */
import { useEffect, useRef, useState } from 'react'
import { clsx } from 'clsx'
import { Button, IconListPenOutline16, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { SchemeTaskProjection } from '@deepseek-ai/dsh-taolu-scheme-task/types'
import { SCHEME_MANIFEST } from './scheme-manifest.generated.ts'
import { buildSchemeCatalog, formatSchemePrice, matchSchemeEntries, seedMarkerValues, type SchemeCatalogEntry } from './scheme-catalog.ts'
import { composeSchemeRequest, type TaoluSchemeProjection } from './scheme-view.ts'
import type { SchemeTaskCommands } from './faces.ts'
import { CandidateDocument, GenerationStatus } from './SchemeWorkspace.tsx'
import css from './SchemeUnifiedWorkspace.module.css'

export interface SchemeUnifiedWorkspaceProps extends PropsLocale<'taoluResearch'> {
  readonly running: boolean
  readonly projection: TaoluSchemeProjection | undefined
  readonly draftProjection: SchemeTaskProjection | undefined
  readonly composerFree: boolean
  readonly commands: SchemeTaskCommands | undefined
  readonly onSubmitRequest: (request: string) => void
}

/** The complete template workflow; document generation still requires a human click. */
export function SchemeUnifiedWorkspace({ running, projection, draftProjection, composerFree, commands, onSubmitRequest, t }: SchemeUnifiedWorkspaceProps) {
  const catalog = buildSchemeCatalog(SCHEME_MANIFEST)
  const [requirement, setRequirement] = useState(draftProjection?.requirement ?? '')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string>()
  const [values, setValues] = useState<Record<string, string>>({})
  const [rationale, setRationale] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(false)
  const localEdit = useRef(false)
  const matches = matchSchemeEntries(catalog, { modules: [], activity: undefined, query })
  const selected = selectedId === undefined ? undefined : catalog.find(entry => entry.template.id === selectedId)
  const aiTemplateId = draftProjection?.draft?.source === 'ai' ? draftProjection.draft.templateId : undefined
  const markers = selected === undefined ? [] : [...selected.template.curlyVars, ...selected.template.userMarkers]
  const missing = markers.filter(marker => (values[marker] ?? '').trim() === '').length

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
  const assist = (): void => {
    if (selected === undefined) return
    const lines = markers.map(marker => `- ${marker}：${values[marker] ?? ''}`).join('\n')
    onSubmitRequest(t('schemeDraft.assistRequest', { id: selected.template.id, values: lines }))
  }
  const generate = async (): Promise<void> => {
    if (selected === undefined || busy || !composerFree) return
    setBusy(true)
    if (!(await save(selected, values))) { setBusy(false); return }
    onSubmitRequest(composeSchemeRequest({ templateId: selected.template.id, title: selected.title, values: markers.map(marker => ({ marker, value: values[marker] ?? '' })), aiMarkers: selected.template.aiMarkers }, t))
    setBusy(false)
  }
  return <section className={css.page} aria-label={t('scheme.title')}>
    <div className={css.requirement}>
      <div className={css.heading}><h2>{t('schemeDraft.requirement')}</h2><p>{t('schemeDraft.requirementHint')}</p></div>
      <div className={css.requestRow}><Input type="text" value={requirement} aria-label={t('schemeDraft.requirement')} placeholder={t('schemeDraft.placeholder')} onChange={event => { setRequirement(event.target.value) }} /><Button variant="primary" size="md" disabled={commands === undefined || requirement.trim() === '' || busy || running || !composerFree} onClick={() => { void start() }}>{busy ? t('schemeDraft.working') : t('schemeDraft.start')}</Button></div>
      {commands === undefined && <p className={css.notice}>{t('schemeDraft.unavailable')}</p>}
      {notice !== '' && <p className={css.notice} role="alert">{notice}</p>}
    </div>
    <div className={css.columns}>
      <div className={css.library}>
        <div className={css.heading}><h2>{t('schemeDraft.library')}</h2><p>{t('schemeDraft.libraryHint')}</p></div>
        <Input type="search" value={query} aria-label={t('schemeDraft.search')} placeholder={t('schemeDraft.search')} onChange={event => { setQuery(event.target.value) }} />
        <div className={css.cards}>
          {matches.map(({ entry }) => <button type="button" key={entry.template.id} className={clsx(css.card, selectedId === entry.template.id && css.selected)} aria-pressed={selectedId === entry.template.id} onClick={() => { choose(entry) }}>
            <span className={css.cardTitle}><strong>{entry.title}</strong>{aiTemplateId === entry.template.id && <span className={css.recommended}>{t('schemeDraft.recommended')}</span>}<span className={css.price}>{t('scheme.card.price', { price: formatSchemePrice(entry.priceTenths) })}</span></span>
            <span className={css.cardMeta}>{entry.modules.join(' + ')} · {entry.tierLabel} · {t('scheme.card.pending', { n: String(entry.pendingCount) })}</span>
          </button>)}
        </div>
      </div>
      <div className={css.editor}>
        <div className={css.heading}><h2>{t('schemeDraft.editor')}</h2><Button variant="ghost" size="sm" disabled={selected === undefined || !composerFree || running} onClick={assist}>{t('schemeDraft.assist')}</Button></div>
        {selected === undefined ? <p className={css.empty}>{t('schemeDraft.empty')}</p> : <>
          <div className={css.file}><span>{selected.template.fileName}</span><Button variant="ghost" size="sm" onClick={() => { setPreview(true) }}>{t('schemeDraft.preview')}</Button></div>
          {rationale !== '' && <p className={css.rationale}>{rationale}</p>}
          <div className={css.fields}>{markers.map(marker => <label className={css.field} key={marker}><span>{marker}{(values[marker] ?? '') !== '' && <small>{t('schemeDraft.filled')}</small>}</span><Input type="text" value={values[marker] ?? ''} aria-label={marker} placeholder={t('schemeDraft.pending')} onChange={event => { localEdit.current = true; setValues(current => ({ ...current, [marker]: event.target.value })) }} onBlur={() => { void save(selected, values).then(ok => { if (ok) localEdit.current = false }) }} /></label>)}</div>
          <p className={css.note}>{missing === 0 ? t('schemeDraft.complete') : t('schemeDraft.missing', { n: String(missing) })}</p>
          <p className={css.note}>{t('schemeDraft.generationNote')}</p>
          <Button variant="primary" size="md" disabled={!composerFree || running || busy} icon={<IconListPenOutline16 size={14} />} onClick={() => { void generate() }}>{t('scheme.generate')}</Button>
          {!composerFree && <p className={css.notice}>{t('scheme.composerBusy')}</p>}
          <GenerationStatus projection={projection} running={running} t={t} />
        </>}
      </div>
    </div>
    <Modal open={preview} title={selected?.title ?? ''} closeLabel={t('scheme.picker.close')} onClose={() => { setPreview(false) }} className={css.previewDialog ?? ''}>
      {selected !== undefined && <CandidateDocument relativePath={selected.template.relativePath} t={t} />}
    </Modal>
  </section>
}
