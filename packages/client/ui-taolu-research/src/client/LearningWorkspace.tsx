/**
 * The learning workspace page: the catalog on the left, the selected lesson's
 * material on the right.
 *
 * The page is global read-only content: it owns no Session state and calls no
 * model tool. The catalog loads in the page on mount (a cold start shows the
 * loading state and a failure offers retry, never a silent empty list), and
 * every lesson/video response is stamped with a request sequence, so a slow
 * response for an earlier selection can never overwrite the one the user is
 * looking at now. A lesson with a materials分区 renders tabbed partitions
 * (handout, slides, exercise, solution, skill sample) with a text download
 * per partition; the Skill sample states it is a reference sample, not
 * installed. A lesson the catalog marks todo renders the still-to-be-written
 * state without a load.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { clsx } from 'clsx'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type { LearningAssetValue, LearningCatalog, LearningLesson, LearningLessonMaterial, LearningVideoValue } from '@deepseek-ai/dsh-taolu-learning/types'
import { LessonPreview } from './LessonPreview.tsx'
import type { TaoluResearchKey } from './locales.ts'
import css from './LearningWorkspace.module.css'

/** The one lesson id the style prototype renders through LessonPreview. */
const PROTOTYPE_LESSON_ID = 'dsh-readonly-project-preview'

/** Full props of the page: loaders, the video opener, and copy. */
export type LearningWorkspaceProps = PropsLocale<'taoluResearch'> & {
  /** Load the whole catalog; rejects with the Remote failure. */
  loadCatalog: () => Promise<LearningCatalog>
  /** Read one lesson's material; rejects with the Remote failure. */
  loadLesson: (lessonId: string) => Promise<LearningLessonMaterial>
  /** Load one material asset by ids; rejects with the Remote failure. */
  loadAsset: (lessonId: string, assetId: string) => Promise<LearningAssetValue>
  /** Resolve one lesson's embed URL; rejects with the Remote failure. */
  loadVideo: (lessonId: string) => Promise<LearningVideoValue>
  /** Open the controlled right-Sidebar video tab for one resolved URL. */
  openVideoTab: (lessonId: string, title: string, embedUrl: string) => void
}

/** Where the catalog load stands. */
type CatalogState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly catalog: LearningCatalog }
  | { readonly kind: 'error' }

/** Which side of the page the selected lesson's state describes. */
interface MaterialState {
  readonly kind: 'idle' | 'loading' | 'ready' | 'todo' | 'error'
  readonly material?: LearningLessonMaterial
  readonly error?: string
}

/** One evidence state's copy key. */
const EVIDENCE_KEYS = {
  probed: 'learning.evidence.probed',
  candidate: 'learning.evidence.candidate',
  todo: 'learning.evidence.todo',
} as const satisfies Record<LearningLesson['evidence'], TaoluResearchKey>

/**
 * Trigger a client-side text download for one resolved asset: a Blob URL
 * anchored with the asset's download name, revoked after the click. The asset
 * arrives from the Host with text and a derived name — no server path ever
 * reaches the page.
 * @param asset - the resolved asset value.
 */
function downloadAsset(asset: LearningAssetValue): void {
  const blob = new Blob([asset.content], { type: asset.mediaType })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = asset.downloadName
  anchor.click()
  URL.revokeObjectURL(url)
}

/**
 * Render the learning workspace.
 * @param props - the loaders, the video opener, and copy.
 * @returns the page element.
 */
export function LearningWorkspace({ loadCatalog, loadLesson, loadAsset, loadVideo, openVideoTab, t }: LearningWorkspaceProps) {
  const [catalogState, setCatalogState] = useState<CatalogState>({ kind: 'loading' })
  const [selected, setSelected] = useState<string | null>(null)
  const [state, setState] = useState<MaterialState>({ kind: 'idle' })
  const [videoPending, setVideoPending] = useState(false)
  const [activeAsset, setActiveAsset] = useState<string | null>(null)
  const [assetContent, setAssetContent] = useState<string | null>(null)
  const [assetLoading, setAssetLoading] = useState(false)
  const [assetError, setAssetError] = useState<string | null>(null)
  // Request sequences: one per async read the page makes. A response only
  // commits when its sequence is still the newest, so a slow earlier read
  // never overwrites the selection the user is looking at now.
  const lessonRequest = useRef(0)
  const videoRequest = useRef(0)
  const assetRequest = useRef(0)

  const loadTheCatalog = useCallback(() => {
    loadCatalog().then(
      catalog => { setCatalogState({ kind: 'ready', catalog }) },
      () => { setCatalogState({ kind: 'error' }) },
    )
  }, [loadCatalog])

  useEffect(() => { loadTheCatalog() }, [loadTheCatalog])

  const catalog = catalogState.kind === 'ready' ? catalogState.catalog : undefined
  const lesson = selected === null || catalog === undefined
    ? undefined
    : catalog.lessons.find(candidate => candidate.id === selected)

  const select = useCallback((id: string) => {
    const target = catalog?.lessons.find(candidate => candidate.id === id)
    setSelected(id)
    setVideoPending(false)
    setActiveAsset(null)
    setAssetContent(null)
    setAssetError(null)
    const sequence = ++lessonRequest.current
    if (target === undefined || !target.material) {
      setState({ kind: 'todo' })
      return
    }
    setState({ kind: 'loading' })
    loadLesson(id).then(
      material => {
        if (sequence !== lessonRequest.current) return
        setState({ kind: 'ready', material })
      },
      error => {
        if (sequence !== lessonRequest.current) return
        setState({ kind: 'error', error: error instanceof Error ? error.message : String(error) })
      },
    )
  }, [catalog, loadLesson])

  const retry = useCallback(() => {
    if (selected !== null) select(selected)
  }, [select, selected])

  const openAsset = useCallback((lessonId: string, assetId: string) => {
    const sequence = ++assetRequest.current
    setActiveAsset(assetId)
    setAssetLoading(true)
    setAssetError(null)
    loadAsset(lessonId, assetId).then(
      asset => {
        if (sequence !== assetRequest.current) return
        setAssetLoading(false)
        setAssetContent(asset.content)
      },
      error => {
        if (sequence !== assetRequest.current) return
        setAssetLoading(false)
        setAssetContent(null)
        setAssetError(error instanceof Error ? error.message : String(error))
      },
    )
  }, [loadAsset])

  const download = useCallback((lessonId: string, assetId: string) => {
    const sequence = ++assetRequest.current
    loadAsset(lessonId, assetId).then(
      asset => {
        if (sequence !== assetRequest.current) return
        downloadAsset(asset)
      },
      () => {
        if (sequence !== assetRequest.current) return
        // The reader area already reports load failures; a download click
        // races nothing visible, so a silent drop on a superseded click is
        // the honest behavior.
      },
    )
  }, [loadAsset])

  const openVideo = useCallback(() => {
    if (selected === null) return
    const sequence = ++videoRequest.current
    setVideoPending(true)
    loadVideo(selected).then(
      resolved => {
        if (sequence !== videoRequest.current) return
        setVideoPending(false)
        openVideoTab(selected, lesson?.title ?? selected, resolved.embedUrl)
      },
      () => {
        if (sequence !== videoRequest.current) return
        setVideoPending(false)
      },
    )
  }, [selected, lesson, loadVideo, openVideoTab])

  if (catalogState.kind === 'loading') {
    return (
      <div className={css.page} data-learning-workspace>
        <p className={css.placeholder} role="status">{t('learning.catalog.loading')}</p>
      </div>
    )
  }
  if (catalogState.kind === 'error') {
    return (
      <div className={css.page} data-learning-workspace>
        <div className={css.errorBox} role="alert">
          <p>{t('learning.catalog.failed')}</p>
          <button type="button" onClick={loadTheCatalog}>{t('learning.retry')}</button>
        </div>
      </div>
    )
  }
  return (
    <div className={css.page} data-learning-workspace>
      <aside className={css.catalog} aria-label={t('learning.title')}>
        {catalog?.chapters.map(chapter => (
          <section key={chapter.id} className={css.chapter}>
            <h3 className={css.chapterTitle}>{chapter.title}</h3>
            <ul className={css.lessonList}>
              {catalog.lessons.filter(candidate => candidate.chapterId === chapter.id).map(candidate => (
                <li key={candidate.id}>
                  <button
                    type="button"
                    className={clsx(css.lesson, candidate.id === selected && css.lessonActive)}
                    onClick={() => { select(candidate.id) }}
                  >
                    <span className={css.lessonName}>{candidate.title}</span>
                    <span className={css.evidence}>{t(EVIDENCE_KEYS[candidate.evidence])}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </aside>
      <section className={css.reader} aria-live="polite">
        {lesson === undefined
          ? <p className={css.placeholder}>{t('learning.placeholder')}</p>
          : (
            <>
              <header className={css.readerHead}>
                <h2 className={css.readerTitle}>{lesson.title}</h2>
                <span className={css.evidence}>{t(EVIDENCE_KEYS[lesson.evidence])}</span>
                {lesson.evidence !== 'todo' && (
                  <button type="button" className={css.videoButton} disabled={videoPending} onClick={openVideo}>
                    {videoPending ? t('learning.video.loading') : t('learning.video.open')}
                  </button>
                )}
              </header>
              {state.kind === 'todo' && <p className={css.todo}>{t('learning.todo')}</p>}
              {state.kind === 'loading' && <p className={css.placeholder}>{t('learning.loading')}</p>}
              {state.kind === 'error' && (
                <div className={css.errorBox} role="alert">
                  <p>{t('learning.failed', { message: state.error ?? '' })}</p>
                  <button type="button" onClick={retry}>{t('learning.retry')}</button>
                </div>
              )}
              {state.kind === 'ready' && state.material !== undefined && state.material.preview !== undefined && (
                /* The style prototype renders through the structured preview
                   page; the header (title, evidence, video) above stays. */
                <LessonPreview
                  lesson={state.material.preview}
                  downloadAsset={(assetId) => { if (selected !== null) download(selected, assetId) }}
                  t={t}
                />
              )}
              {state.kind === 'ready' && state.material !== undefined && state.material.preview === undefined && (
                <article className={css.material}>
                  <div className={css.assetTabs} role="tablist" aria-label={t('learning.asset.tabs')}>
                    {state.material.materials !== undefined && state.material.materials.length > 0 ? state.material.materials.map(meta => (
                      <button
                        key={meta.assetId}
                        type="button"
                        role="tab"
                        aria-selected={activeAsset === meta.assetId}
                        className={clsx(css.assetTab, activeAsset === meta.assetId && css.assetTabActive)}
                        onClick={() => { if (selected !== null) openAsset(selected, meta.assetId) }}
                      >
                        {meta.title}
                      </button>
                    )) : (
                      <p className={css.placeholder}>{t('learning.material.legacy')}</p>
                    )}
                  </div>
                  {activeAsset !== null && (
                    <div className={css.assetReader}>
                      {assetLoading && <p className={css.placeholder} role="status">{t('learning.loading')}</p>}
                      {assetError !== null && (
                        <div className={css.errorBox} role="alert">
                          <p>{t('learning.failed', { message: assetError })}</p>
                          <button type="button" onClick={() => { if (selected !== null) openAsset(selected, activeAsset) }}>
                            {t('learning.retry')}
                          </button>
                        </div>
                      )}
                      {assetContent !== null && (
                        <>
                          <pre className={css.markdown}>{assetContent}</pre>
                          <button
                            type="button"
                            className={css.videoButton}
                            onClick={() => { if (selected !== null) download(selected, activeAsset) }}
                          >
                            {t('learning.asset.download')}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                  {/* Legacy single-document lessons have no partitions: their
                      markdown body must still render, or an old lesson would
                      show only the legacy notice. Partitioned lessons render
                      their body through the selected tab's reader above. */}
                  {(state.material.materials === undefined || state.material.materials.length === 0) && (
                    <pre className={css.markdown}>{state.material.markdown}</pre>
                  )}
                  {activeAsset === null && state.material.todo.length > 0 && (
                    <footer className={css.todoList}>
                      <h4>{t('learning.todoHeading')}</h4>
                      <ul>{state.material.todo.map(entry => <li key={entry}>{entry}</li>)}</ul>
                    </footer>
                  )}
                </article>
              )}
            </>
          )}
      </section>
    </div>
  )
}
