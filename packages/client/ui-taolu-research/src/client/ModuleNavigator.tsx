/**
 * The left column's research-module entry: one card at the sidebar foot that
 * opens the module palette.
 *
 * It is a navigator, not a launcher. Choosing a module selects which page the
 * right column shows; a research run starts only from the page's own control,
 * so a module row can never be mistaken for proof that a module ran. The card
 * names the registry's **default** module and never "the current module": the
 * foot cannot read which page the right column is showing, so a claim about the
 * current page is a claim this component cannot support. With no current
 * Session the card still refuses, because a module page is Session-scoped and
 * there would be nothing to show.
 */

import { useRef, useState } from 'react'
import { clsx } from 'clsx'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: the sidebar shell declares the `sidebar.footer.action` SlotMap entry.
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import {
  AVAILABILITY_LABEL_KEYS, MODULE_LABEL_KEYS, TAOLU_DEFAULT_MODULE, TAOLU_MODULES,
} from './modules.ts'
import { AvailabilityDot, ModuleGlyph } from './ModuleState.tsx'
import { ModulePicker } from './ModulePicker.tsx'
import type { TaoluModule, TaoluModuleId } from './modules.ts'
import type { TaoluNavigatorInjected } from './faces.ts'
import css from './ModuleNavigator.module.css'

/** Full props of the sidebar footer entry: the sidebar's column state, the injected verbs, and copy. */
export type ModuleNavigatorProps =
  PropsRuntime<'sidebar.footer.action'>
  & InjectFace<TaoluNavigatorInjected>
  & PropsLocale<'taoluResearch'>

/**
 * Render the foot's module entry.
 *
 * The card states the default module's glyph, its name, its availability dot and
 * word, the `已接入 N / 共 M 个模块` count, and the 更换模块 affordance, all inside
 * one button. The rail keeps the same button and draws the glyph alone; its
 * accessible name still carries the words, so the rail entry states the same
 * fact without the text.
 * @param props - owner column state (`wide`), the injected open verbs, and copy.
 * @returns the navigator element.
 */
export function ModuleNavigator({ wide, onOpenGbd, onOpenQa, onOpenLit, t, useSessions }: ModuleNavigatorProps) {
  const hasSession = useSessions(state => state.current !== undefined)
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const openers: Partial<Record<TaoluModuleId, (() => void) | undefined>> = {
    gbd: onOpenGbd,
    qa: onOpenQa,
    bibliometrics: onOpenLit,
  }
  const module = defaultModule()
  const name = t(MODULE_LABEL_KEYS[module.id])
  const availability = t(AVAILABILITY_LABEL_KEYS[module.availability])
  const connected = TAOLU_MODULES.filter(candidate => candidate.availability === 'connected').length

  return (
    <div className={clsx(css.navigator, wide ? css.wide : css.rail)}>
      <button
        ref={triggerRef}
        type="button"
        className={css.trigger}
        // The card's words are its accessible name in both column widths,
        // including the rail, where only the glyph is drawn.
        aria-label={t('navigator.trigger', { module: name, availability })}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={hasSession ? t('navigator.open', { module: name }) : t('navigator.noSession')}
        onClick={() => { setOpen(value => !value) }}
      >
        <span className={css.glyph} aria-hidden><ModuleGlyph id={module.id} size={14} /></span>
        {wide && (
          <span className={css.body}>
            <span className={css.label}>{t('navigator.page')}</span>
            <span className={css.name}>{name}</span>
            <span className={css.state}>
              <AvailabilityDot availability={module.availability} label={availability} />
              <span className={css.stateLabel}>{availability}</span>
            </span>
            <span className={css.meta}>
              {t('navigator.meta', { connected: String(connected), total: String(TAOLU_MODULES.length) })}
            </span>
          </span>
        )}
        {wide && <span className={css.change}>{t('navigator.change')}</span>}
      </button>
      <ModulePicker
        open={open}
        openers={openers}
        hasSession={hasSession}
        triggerRef={triggerRef}
        onClose={() => { setOpen(false) }}
        onOpen={(id) => {
          setOpen(false)
          openers[id]?.()
        }}
        t={t}
      />
    </div>
  )
}

/**
 * The default module as the registry declares it.
 *
 * A registry without the default module cannot state which page the column opens
 * on, so this fails loud at the entry rather than rendering an entry that names
 * nothing.
 * @returns the default module's registry row.
 */
function defaultModule(): TaoluModule {
  const module = TAOLU_MODULES.find(candidate => candidate.id === TAOLU_DEFAULT_MODULE)
  if (module === undefined) {
    throw new Error(`ui-taolu-research: the module registry declares no ${TAOLU_DEFAULT_MODULE} module`)
  }
  return module
}
