/** Product navigation above the retained Workspace and Session browser. */
import { clsx } from 'clsx'
import { IconNewChatOutline16, IconQueueOutline14 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import { TAOLU_HISTORY_PANEL } from './history-panel.ts'
import css from './WorkspaceNavigation.module.css'

export type WorkspaceNavigationProps =
  PropsRuntime<'sidebar.footer.action'>
  & InjectFace<{ openHistory(): void; openWorkspace(): void }>
  & PropsLocale<'taoluResearch'>

/** Show the Conversation and research-history routes without replacing the shell's Workspace browser. */
export function WorkspaceNavigation({ wide, usePanelInfo, openHistory, openWorkspace, t }: WorkspaceNavigationProps) {
  const active = usePanelInfo(info => info.activePanelId)
  return (
    <nav className={clsx(css.navigation, !wide && css.compact)} aria-label={t('workspace.navigation')}>
      <button
        type="button"
        className={clsx(css.item, active === null && css.active)}
        aria-current={active === null ? 'page' : undefined}
        aria-label={t('workspace.presales')}
        onClick={openWorkspace}
      >
        <IconNewChatOutline16 size={16} />
        {wide && <span>{t('workspace.presales')}</span>}
      </button>
      <button
        type="button"
        className={clsx(css.item, active === TAOLU_HISTORY_PANEL && css.active)}
        aria-current={active === TAOLU_HISTORY_PANEL ? 'page' : undefined}
        aria-label={t('workspace.history')}
        onClick={openHistory}
      >
        <IconQueueOutline14 size={16} />
        {wide && <span>{t('workspace.history')}</span>}
      </button>
    </nav>
  )
}
