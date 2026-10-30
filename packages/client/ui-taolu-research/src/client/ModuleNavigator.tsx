/** The composer entry into the centered, Session-bound research workbench. */
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { IconBrowseOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { TaoluNavigatorInjected } from './faces.ts'
import type { UseModuleWorkbench } from './workbench-store.ts'
import css from './ModuleNavigator.module.css'

export type ModuleNavigatorProps =
  PropsRuntime<'conversation.input.left'>
  & InjectFace<TaoluNavigatorInjected & { useModuleWorkbench: UseModuleWorkbench }>
  & PropsLocale<'taoluResearch'>

/** Open the workbench; the module's own controls, not this chip, start a research run. */
export function ModuleNavigator({ onOpenGbd, t }: ModuleNavigatorProps) {
  return (
    <div className={css.navigator}>
      <button
        type="button"
        className={css.trigger}
        aria-label={t('navigator.chip.aria')}
        aria-haspopup="dialog"
        title={t('navigator.chip.aria')}
        onClick={onOpenGbd}
      >
        <span className={css.glyph} aria-hidden><IconBrowseOutline16 size={14} /></span>
        <span className={css.name}>{t('navigator.chip')}</span>
        <span className={css.chevron} aria-hidden>
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
            <path d="M4 6.5 8 10.5 12 6.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>
    </div>
  )
}
