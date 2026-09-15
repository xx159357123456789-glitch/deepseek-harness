/**
 * The right panel's research-module page: the GBD module's input surface and the
 * block that states which run is in flight or how the last one settled.
 *
 * The page is the column's input side. A run's conclusions, limitations,
 * evidence, and artifacts belong to the result card the settled call renders in
 * the conversation, so the block below the controls states a run and stops
 * there: it offers no control and navigates nowhere, because no seat reachable
 * from an occupant addresses a transcript anchor.
 *
 * Which module the column shows is the left navigator's decision — its `openTab`
 * names this page kind — so the page carries no module tag row of its own.
 *
 * The one submit path is the Session standard kit's own composer input — the
 * same draft write and submit the center composer's Send button performs — and
 * it runs only while that composer is empty and idle, so the panel can never
 * discard a draft or attachment the user is still working on.
 */
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { InputState } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { TaoluGbdProjection } from '@deepseek-ai/dsh-tool-gbd/types'
import { GbdWorkspace } from './GbdWorkspace.tsx'
import { StatusDot } from './ModuleState.tsx'
import {
  PRESENTED_STATUS_KEYS, presentedStatusOf, statusDetailKey, type TaoluStatusDetailKey,
} from './gbd-view.ts'
import type { TaoluResearchT } from './locales.ts'
import css from './TaoluResearchPanel.module.css'

/** Full props of the page: the tab's runtime share and the locale seat. */
export type TaoluResearchPanelProps =
  PropsRuntime<'sidebar.right.pane.tab'>
  & PropsLocale<'taoluResearch'>

/**
 * Whether this page may write into the composer.
 *
 * An empty, idle composer is the only state the panel replaces: a draft, a
 * pending attachment, or a submission already in flight belongs to the user and
 * survives the click.
 * @param input - the Session input machine's current state.
 * @returns whether the panel may set and submit a draft.
 */
export function composerIsFree(input: InputState | undefined): boolean {
  return input !== undefined && input.draft.trim() === '' && input.attachmentIds.length === 0 && input.phase === 'plain'
}

/**
 * Render the research-module page.
 * @param props - the Session standard kit and copy.
 * @returns the page element.
 */
export function TaoluResearchPanel({
  useSession, useProjection, useInput, inputActions, t,
}: TaoluResearchPanelProps) {
  const running = useSession(state => state.running)
  const input = useInput(state => state)
  const projection = useProjection('taoluGbd')

  return (
    <section className={css.page} aria-label={t('page.aria')}>
      {/* The column's own header. Which module the page shows was decided by the
          left navigator, so the title states the page and nothing else. */}
      <header className={css.head}>
        <h2 className={css.panelTitle}>{t('controls.title')}</h2>
      </header>
      <GbdWorkspace
        composerFree={composerIsFree(input)}
        onStartRun={(topic) => {
          inputActions.setDraft(topic)
          inputActions.submit()
        }}
        t={t}
      />
      <RunState
        running={running}
        projection={projection as TaoluGbdProjection | undefined}
        t={t}
      />
    </section>
  )
}

/**
 * The freed block: the run in flight, or how the last run settled.
 *
 * The projected record is one run, so this block states that run and nothing
 * about any other. It is not a control and it navigates nowhere; it says where
 * the record lives and leaves the jump to the user.
 */
function RunState({ running, projection, t }: {
  running: boolean
  projection: TaoluGbdProjection | undefined
  t: TaoluResearchT
}) {
  const run = projection?.latest ?? null
  const status = presentedStatusOf(run, running)
  const detail: TaoluStatusDetailKey | undefined = status === undefined ? undefined : statusDetailKey(status)
  return (
    <section className={css.run} aria-label={t('run.aria')}>
      <p className={css.runTitle}>{status === 'running' ? t('run.running') : t('run.title')}</p>
      {status === undefined || run === null
        ? (
          <>
            <p className={css.runState}>{t('empty.title')}</p>
            <p className={css.runDetail}>{t('empty.detail')}</p>
          </>
        )
        : (
          <>
            {/* The badge states the status in words beside the dot; the dot is
                the same glyph the card uses, so the two cannot disagree. */}
            <p className={css.runBadge} title={t('section.badge', { status: t(PRESENTED_STATUS_KEYS[status]) })}>
              <StatusDot status={status} label={t(PRESENTED_STATUS_KEYS[status])} />
              <span>{t(PRESENTED_STATUS_KEYS[status])}</span>
            </p>
            <p className={css.runTopic}>
              {run.input.diseaseOrTopic === ''
                ? t('card.topicUnavailable')
                : t('section.conclusion.forTopic', { topic: run.input.diseaseOrTopic })}
            </p>
            {detail !== undefined && <p className={css.runDetail}>{t(detail)}</p>}
          </>
        )}
      <p className={css.runHint}>{t('run.hint')}</p>
    </section>
  )
}
