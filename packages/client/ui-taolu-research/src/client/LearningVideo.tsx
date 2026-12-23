/**
 * The tab definition's title reader: the registry hands it its own page
 * address (`sidebar://<kind>`), never a payload, so the chip's captured title
 * is the fixed video copy for any address. The lesson name reaches the body
 * through useTabInfo's navigation params, not through this function.
 * @param _address - the address the registry records the page under.
 * @param t - the namespace-bound translate seat.
 * @returns the video tab's fixed title.
 */
export function learningVideoTabTitle(_address: string, t: PropsLocale<'taoluResearch'>['t']): string {
  return t('learning.video.title')
}

/**
 * The right-Sidebar video tab: one sandboxed iframe over a validated
 * player.bilibili.com embed URL.
 *
 * The tab re-validates the URL the Host resolved before it renders the frame:
 * the Host allowlist is the authority, this check keeps a buggy or tampered
 * payload from reaching an iframe at all. A plain www.bilibili.com video page
 * or any http origin renders the refusal state instead of a frame, and an
 * absent URL renders the pending state.
 *
 * The URL the tab reads comes from the open params through the framework's
 * flat useTabInfo reader, which the slot runtime delivers as a prop. The
 * hook runs unconditionally at the top of the component; the states branch
 * only after it, and every navigation field is null-checked.
 */
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import css from './LearningVideo.module.css'

/** The only allowed origin for a learning video tab; mirrors the Host allowlist. */
const LEARNING_VIDEO_ORIGIN = 'https://player.bilibili.com'

/** Full props of the tab: the framework's runtime share, the optional direct-render overrides, and copy. */
export type LearningVideoProps = PropsRuntime<'sidebar.right.pane.tab'> & PropsLocale<'taoluResearch'> & {
  /** Direct-render override (component tests); the tab path reads navigation params instead. */
  lessonTitle?: string
  /** Direct-render override; the tab path reads navigation params instead. */
  embedUrl?: string
}

/** Why the tab is not showing a frame. */
type FrameState =
  | { readonly kind: 'pending' }
  | { readonly kind: 'refused' }
  | { readonly kind: 'allowed'; readonly src: string }

/**
 * Validate one candidate URL exactly as the Host allowlist does.
 * @param raw - the resolved embed URL.
 * @returns the frame state the URL justifies.
 */
function frameStateOf(raw: string): FrameState {
  let url: URL
  try { url = new URL(raw) } catch { return { kind: 'refused' } }
  if (url.protocol !== 'https:' || url.origin !== LEARNING_VIDEO_ORIGIN) return { kind: 'refused' }
  return { kind: 'allowed', src: url.toString() }
}

/** What the tab's navigation params may carry when the opener supplied them. */
interface VideoParams {
  readonly embedUrl?: string
  readonly title?: string
}

/**
 * Read the opener's params from the framework tab info, tolerating every
 * absent field the framework can hand a fresh or restored tab.
 * @param useTabInfo - the flat framework reader.
 * @returns the params when they carry a video payload, otherwise undefined.
 */
function videoParamsOf(useTabInfo: () => unknown): VideoParams | undefined {
  let info: unknown
  try { info = useTabInfo() } catch { return undefined }
  const params = (info as { tab?: { navigation?: { params?: unknown } } } | undefined)?.tab?.navigation?.params
  if (params === null || typeof params !== 'object' || !('embedUrl' in params)) return undefined
  const candidate = params as VideoParams
  return typeof candidate.embedUrl === 'string' ? candidate : undefined
}

/**
 * Render the controlled video tab.
 * @param props - the framework runtime share, the direct-render overrides, and copy.
 * @returns the tab element.
 */
export function LearningVideo({ useTabInfo, lessonTitle, embedUrl, t }: LearningVideoProps) {
  const fromNavigation = videoParamsOf(useTabInfo)
  // The tab's chip names the lesson the opener picked, so the navigation
  // params win; the direct-render override is the component tests' path.
  const title = fromNavigation?.title ?? lessonTitle ?? t('module.learning')
  const url = embedUrl ?? fromNavigation?.embedUrl
  const state = url === undefined ? { kind: 'pending' } as const : frameStateOf(url)
  return (
    <div className={css.page} role="region" aria-label={t('learning.video.tab.aria', { lesson: title })}>
      {state.kind === 'allowed' && (
        <iframe
          className={css.frame}
          src={state.src}
          title={title}
          sandbox="allow-scripts allow-same-origin allow-presentation"
          allow="autoplay; fullscreen; encrypted-media"
          referrerPolicy="no-referrer"
        />
      )}
      {state.kind === 'refused' && (
        <p className={css.notice} role="alert">{t('learning.video.refused')}</p>
      )}
      {state.kind === 'pending' && <p className={css.notice}>{t('learning.video.pending')}</p>}
    </div>
  )
}