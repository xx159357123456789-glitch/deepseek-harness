/**
 * The right pane's persistent module strip: one row of the modules this
 * composition can open, above whichever page body is showing.
 *
 * The strip is the pane's own module entry — it mirrors the openers the seat
 * declares, so it shows exactly the modules the conversation box can activate,
 * and the active page's label is marked current. It starts nothing: clicking a
 * label opens that module's page, and a research run starts only from the
 * page's own control.
 */

import { clsx } from 'clsx'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { ReactNode } from 'react'
import { MODULE_LABEL_KEYS, TAOLU_MODULES } from './modules.ts'
import type { TaoluModuleId } from './modules.ts'
import type { TaoluResearchT } from './locales.ts'
import type { TaoluNavigatorInjected } from './faces.ts'
import css from './ModuleStrip.module.css'

/** Props of the strip: the page showing now, the injected open verbs, and copy. */
export interface ModuleStripProps {
  /** The module whose page this pane presents; its label is marked current. */
  activeId: TaoluModuleId
  /** The injected open verbs: a module gets a label exactly when it has one here. */
  openers: Partial<Record<TaoluModuleId, (() => void) | undefined>>
  /** The workspace's translate seat. */
  t: TaoluResearchT
}

/**
 * Render the pane's module strip.
 * @param props - the active page, the open verbs, and copy.
 * @returns the strip element.
 */
export function ModuleStrip({ activeId, openers, t }: ModuleStripProps) {
  const entries = TAOLU_MODULES.filter(module => openers[module.id] !== undefined)
  return (
    <nav className={css.strip} aria-label={t('strip.aria')}>
      {entries.map(module => {
        const active = module.id === activeId
        return (
          <button
            key={module.id}
            type="button"
            className={clsx(css.tab, active && css.tabActive)}
            aria-current={active ? 'true' : undefined}
            onClick={() => { openers[module.id]?.() }}
          >
            {t(MODULE_LABEL_KEYS[module.id])}
          </button>
        )
      })}
    </nav>
  )
}

/** Props every pane body accepts: the seat runtime, copy, and the strip's verbs. */
type PaneProps =
  PropsRuntime<'sidebar.right.pane.tab'>
  & PropsLocale<'taoluResearch'>
  & Partial<InjectFace<TaoluNavigatorInjected>>

/**
 * Wrap one page body with the module strip: the strip is the pane's persistent
 * module entry — it mirrors the seat's open verbs, so it lists exactly the
 * modules this composition can open, and marks the wrapped page current. The
 * wrapper reads only the verbs and copy it declares; the seat props flow
 * through untouched, and the body's own props type stays the owner of its
 * contract.
 * @param activeId - the module whose page the wrapped body presents.
 * @param Body - the page body component.
 * @returns the pane component the seat renders.
 */
export function stripPane(activeId: TaoluModuleId, Body: (props: PaneProps) => ReactNode): (props: PaneProps) => ReactNode {
  return function StripPane(props: PaneProps) {
    const openers: Partial<Record<TaoluModuleId, (() => void) | undefined>> = {
      gbd: props.onOpenGbd,
      qa: props.onOpenQa,
      bibliometrics: props.onOpenLit,
      'scheme-design': props.onOpenScheme,
      geo: props.onOpenGeo,
      'cohort-dictionary': props.onOpenCohortDictionary,
      mimic: props.onOpenMimic,
      faers: props.onOpenFaers,
      mr: props.onOpenMr,
      'network-pharmacology': props.onOpenNetworkPharmacology,
    }
    return (
      <div className={css.host}>
        <ModuleStrip activeId={activeId} openers={openers} t={props.t} />
        <div className={css.page}>
          <Body {...props} />
        </div>
      </div>
    )
  }
}
