/** Centered, Session-bound host for the twelve research workspaces. */
import { useLayoutEffect, useRef } from 'react'
import { clsx } from 'clsx'
import { IconCloseOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { GROUP_LABEL_KEYS, MODULE_DESCRIPTION_KEYS, MODULE_LABEL_KEYS, TAOLU_MODULE_GROUPS, TAOLU_MODULES } from './modules.ts'
import { ModuleGlyph } from './ModuleState.tsx'
import type { TaoluNavigatorInjected } from './faces.ts'
import type { createModuleWorkbenchStore } from './workbench-store.ts'
import type { TaoluModuleId } from './modules.ts'
import css from './ModuleWorkbench.module.css'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    /** A research workspace inside the module dialog, selected by module id. */
    'taolu.workbench.module': { kind: 'keyed'; scope: 'session' }
  }
}

export type ModuleWorkbenchFace = {
  showHistory(): void
  openModule(id: TaoluModuleId | 'scope'): void
  closeModule(): void
  setModules?: TaoluNavigatorInjected['setModules']
}

export type ModuleWorkbenchInjected = ModuleWorkbenchFace & {
  hooks: { moduleWorkbench: ReturnType<typeof createModuleWorkbenchStore>['source'] }
}

export type ModuleWorkbenchProps =
  PropsRuntime<'shell.overlay'>
  & PropsRenderSlots<'taolu.workbench.module'>
  & InjectFace<ModuleWorkbenchInjected>
  & PropsLocale<'taoluResearch'>

/** Render the module navigator and the active Session's existing workspace without duplicating its state. */
export function ModuleWorkbench({
  renderSlot, SessionProvider, showHistory, openModule, closeModule, useModuleWorkbench, t,}: ModuleWorkbenchProps) {
  const active = useModuleWorkbench(state => state.active)
  const open = useModuleWorkbench(state => state.open)
  const dialogRef = useRef<HTMLDivElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (open) {
      if (document.activeElement instanceof HTMLElement) returnFocus.current = document.activeElement
      dialogRef.current?.querySelector<HTMLButtonElement>('[aria-current="page"]')?.focus({ preventScroll: true })
      return
    }
    returnFocus.current?.focus({ preventScroll: true })
    returnFocus.current = null
  }, [open])
  const module = TAOLU_MODULES.find(item => item.id === active)
  const title = module === undefined ? t('workbench.scope') : t(MODULE_LABEL_KEYS[module.id])
  const description = module === undefined ? t('workbench.scopeDescription') : t(MODULE_DESCRIPTION_KEYS[module.id])
  return (
    <Modal
      open={open}
      onClose={closeModule}
      title={t('workbench.title')}
      headless
      className={css.dialog ?? ''}
    >
      <SessionProvider empty={() => <p className={css.empty}>{t('workbench.noSession')}</p>}>
        <div className={css.workbench} data-module-workbench={active} ref={dialogRef} onKeyDown={event => {
          if (event.key !== 'Tab') return
          const items = [...event.currentTarget.querySelectorAll<HTMLElement>('button, input, select, textarea, summary, a[href], [tabindex="0"]')].filter(item => item.getClientRects().length > 0 && !item.matches(':disabled') && item.tabIndex >= 0)
          const first = items[0], last = items.at(-1)
          if (first === undefined || last === undefined) return
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
        }}>
          <nav className={css.navigation} aria-label={t('workbench.modules')}>
            <p className={css.eyebrow}>{t('workbench.eyebrow')}</p>
            <h2 className={css.navTitle}>{t('workbench.title')}</h2>
            <p className={css.intro}>{t('workbench.intro')}</p>
            {TAOLU_MODULE_GROUPS.map(group => (
              <section className={css.group} key={group}>
                <h3 className={css.groupTitle}>{t(GROUP_LABEL_KEYS[group])}</h3>
                {TAOLU_MODULES.filter(item => item.group === group).map(item => (
                  <button
                    key={item.id}
                    type="button"
                    className={clsx(css.moduleButton, active === item.id && css.moduleActive)}
                    aria-current={active === item.id ? 'page' : undefined}
                    onClick={() => { openModule(item.id) }}
                  >
                    <ModuleGlyph id={item.id} size={16} />
                    <span>{t(MODULE_LABEL_KEYS[item.id])}</span>
                  </button>
                ))}
              </section>
            ))}
            <p className={css.navFoot}>{t('workbench.navFoot')}</p>
            <button type="button" className={css.moduleButton} onClick={() => { openModule('scope') }}>{t('workbench.scope')}</button>
          </nav>
          <section className={css.workspace}>
            <header className={css.header}>
              <div className={css.heading}>
                <span className={css.headingGlyph} aria-hidden>{module !== undefined && <ModuleGlyph id={module.id} size={24} />}</span>
                <div>
                  <h2 className={css.title}>{title}</h2>
                  <p className={css.description}>{description}</p>
                </div>
              </div>
              <div className={css.headerActions}>
                <button type="button" className={css.historyButton} onClick={showHistory}>{t('history.title')}</button>
                <button type="button" className={css.closeButton} aria-label={t('workbench.close')} onClick={closeModule}>
                  <IconCloseOutline16 size={16} />
                </button>
              </div>
            </header>
            <div className={css.body}>
              {active === 'scope' && renderSlot('taolu.workbench.module', {}, { entryKey: 'scope' })}
              {TAOLU_MODULES.map(item => (
                <div key={item.id} className={css.modulePage} hidden={active !== item.id}>
                  {renderSlot('taolu.workbench.module', {}, { entryKey: item.id })}
                </div>
              ))}
            </div>
            <div className={css.footer}>{t('workbench.footer')}</div>
          </section>
        </div>
      </SessionProvider>
    </Modal>
  )
}
