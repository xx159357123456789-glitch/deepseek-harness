/**
 * The composer's research-module entry: one compact chip in the tool row that
 * opens the module palette.
 *
 * It is a navigator, not a launcher. Choosing a module selects which page the
 * right column shows; a research run starts only from the page's own control,
 * so a module row can never be mistaken for proof that a module ran. A palette
 * row carries two independent decisions: the checkbox narrows the session's
 * module scope, which is Host state submitted as one `/modules` command line,
 * and the row itself opens that module's page. The chip is a neutral selector:
 * it names no module and never "the current module" — the tool row cannot read
 * which page the right column is showing, and every module's own name belongs
 * to the palette rows behind the chip. The chip exists only while a Session
 * does, because `conversation.input.left` renders only then and a module page
 * is Session-scoped.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: the Conversation shell declares the `conversation.input.left` SlotMap entry.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: pulls the `taoluModules` SessionProjectionMap merge the projection read resolves against.
import type { TaoluModulesProjection } from '@deepseek-ai/dsh-taolu-module-selection'
import { IconBrowseOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import { ModulePicker } from './ModulePicker.tsx'
import { TAOLU_MODULES } from './modules.ts'
import type { TaoluModuleId } from './modules.ts'
import type { TaoluNavigatorInjected } from './faces.ts'
import css from './ModuleNavigator.module.css'

/** Full props of the composer's module chip: the injected verbs and copy. */
export type ModuleNavigatorProps =
  PropsRuntime<'conversation.input.left'>
  & InjectFace<TaoluNavigatorInjected>
  & PropsLocale<'taoluResearch'>

/** Every module this build lists, in navigator order — the selection a session starts with. */
const ALL_MODULES: readonly TaoluModuleId[] = TAOLU_MODULES.map(module => module.id)

/**
 * The selection a click produced, before the Host has answered it.
 *
 * The ids stay the Host's own strings: the wire carries plain ids, the palette
 * lists this build's registry, and a reader of the set puts each id back through
 * the registry that gave the row its identity.
 */
interface SelectionEcho {
  /** The set the click asked the Host for, in navigator order. */
  readonly modules: readonly string[]
}

/**
 * One session's scope as a comparable value.
 *
 * The projection's own field rather than its object identity: an unchanged
 * scope is one scope whatever the reader's implementation does with the object
 * around it, and a gesture must not be discarded because a value was rebuilt.
 * @param projection - the `taoluModules` projection value, or undefined while the capability is absent.
 * @returns the scope as a list of ids in the order the Host reported them.
 */
function scopeOf(projection: TaoluModulesProjection | undefined): string {
  return projection === undefined ? '' : projection.modules.join(',')
}

/**
 * Whether a click's own set is still the value to present.
 *
 * The echo stands from the click until the Host answers the submission it
 * started, and both answers are facts about the projection. The first is
 * `pending` turning on, which is the submission reaching the log's lifecycle:
 * `answered` records that it happened, and from then on the echo speaks only
 * while a submission is in flight. Until then the echo stands while the
 * projection still reports the scope the click replaced, so a Host that answers
 * by moving the scope on takes over immediately.
 * @param projection - the `taoluModules` projection value, or undefined while the capability is absent.
 * @param echo - the click's own set, or null while no click is outstanding.
 * @param echoScope - the scope the click replaced, as {@link scopeOf} reads it.
 * @param answered - whether the submission has already been through `pending`.
 * @returns whether the click's set is what the boxes must draw.
 */
function echoStands(
  projection: TaoluModulesProjection | undefined,
  echo: SelectionEcho | null,
  echoScope: string,
  answered: boolean,
): echo is SelectionEcho {
  if (echo === null) return false
  if (answered) return projection?.pending === true
  return scopeOf(projection) === echoScope
}

/**
 * Render the composer tool row's module chip.
 *
 * One form at every card width: a neutral glyph, the word "module", and the
 * chevron that says the chip opens something. The chip carries no per-module
 * claim — not the default module, not the shown page — because it is the way
 * into a palette that lists every module; the accessible name states the verb
 * the drawn words cannot fit.
 * @param props - the injected open verbs, the module-scope command path, and copy.
 * @returns the chip element.
 */
export function ModuleNavigator({
  onOpenGbd, onOpenQa, onOpenPhenotype, onOpenLit, onOpenScheme, onOpenGeo, onOpenCohortDictionary, onOpenNhanes,
  onOpenMimic, onOpenFaers, onOpenMr, onOpenNetworkPharmacology, setModules,
  useProjection, t,
}: ModuleNavigatorProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const projection = useProjection('taoluModules')
  const [echo, setEcho] = useState<SelectionEcho | null>(null)
  // The scope the outstanding click replaced, as a comparable value, and whether
  // that submission has already been through `pending` — the Host's own signal
  // that it took the selection.
  const [echoScope, setEchoScope] = useState('')
  const [answered, setAnswered] = useState(false)
  const openers: Partial<Record<TaoluModuleId, (() => void) | undefined>> = {
    gbd: onOpenGbd,
    qa: onOpenQa,
    phenotype: onOpenPhenotype,
    bibliometrics: onOpenLit,
    'scheme-design': onOpenScheme,
    geo: onOpenGeo,
    'cohort-dictionary': onOpenCohortDictionary,
    nhanes: onOpenNhanes,
    mimic: onOpenMimic,
    faers: onOpenFaers,
    mr: onOpenMr,
    'network-pharmacology': onOpenNetworkPharmacology,
  }

  // A checked box is a submitted `/modules` line until the Host answers it, so
  // the click's own set is presented while it is outstanding — that is the
  // optimistic echo of the user's gesture, not a second scope.
  //
  // The capability's absence is carried beside the set rather than folded into
  // it: the palette lists every module checked either way, and "every module is
  // selected" and "there is no scope to select" are different facts.
  const selection = useMemo(() => {
    const standing = echoStands(projection, echo, echoScope, answered)
    return {
      // The cast re-establishes the registry's id union on ids that came back
      // through the wire: every checked id names a module of this build's
      // registry, because this build is the one that submitted the line.
      checked: (standing ? echo.modules : (projection?.modules ?? ALL_MODULES)) as readonly TaoluModuleId[],
      pending: projection?.pending ?? false,
      scopeAbsent: projection === undefined,
    }
  }, [projection, echo, echoScope, answered])

  // The Host took the submission: the echo's job is done, and the scope the
  // projection reports is what every box draws — whether it recorded the click
  // or refused it.
  useEffect(() => {
    if (projection?.pending === true) setAnswered(true)
  }, [projection])

  return (
    <div className={css.navigator}>
      <button
        ref={triggerRef}
        type="button"
        className={css.trigger}
        // The chip's accessible name carries the instruction the cell has no
        // width to draw beside the composer's other controls.
        aria-label={t('navigator.chip.aria')}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={t('navigator.chip.aria')}
        onClick={() => { setOpen(value => !value) }}
      >
        <span className={css.glyph} aria-hidden><IconBrowseOutline16 size={14} /></span>
        <span className={css.name}>{t('navigator.chip')}</span>
        <span className={css.chevron} aria-hidden>
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
            <path d="M4 6.5 8 10.5 12 6.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>
      <ModulePicker
        open={open}
        openers={openers}
        checked={selection.checked}
        // A submission already in flight, and a deployment that provides no
        // scope at all, are the two states a box refuses a click in.
        disabled={selection.pending || selection.scopeAbsent}
        pending={selection.pending}
        onToggle={(id) => {
          // The select side of the command path changes the set this click
          // replaces; the open side changes which page the column shows. Neither
          // is a local edit, and a box is only clickable while the projection
          // carries a scope.
          if (selection.scopeAbsent || selection.pending) return
          // Whole-value replacement in navigator order: the Host's grammar takes
          // the complete set, never a delta, so the line is always a set the
          // registry can spell one way.
          const next = ALL_MODULES.filter(candidate =>
            candidate === id ? !selection.checked.includes(id) : selection.checked.includes(candidate))
          setEcho({ modules: next })
          // A new click is a new submission: it is unanswered until the
          // projection reports it as pending.
          setEchoScope(scopeOf(projection))
          setAnswered(false)
          setModules(`/modules ${next.join(',')}`)
        }}
        // This seat is session-scoped, so the Session-less refusal is unreachable here.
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
