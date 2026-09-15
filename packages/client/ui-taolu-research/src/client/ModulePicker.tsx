/**
 * The module palette: a centered command palette listing every registry module
 * under the four research directions.
 *
 * The palette is the shipped `Modal` primitive, used headless so this package
 * draws the whole card: the primitive portals to `document.body`, which is a
 * colour requirement before a placement one. The sidebar rebinds its label ink
 * to literals for a dark ground while the theme's surfaces follow the color
 * scheme, so a card rendered inside that subtree puts one source's ink on the
 * other's surface — the 1.73:1 defect this shape replaces. Outside the subtree
 * one scheme supplies the dialog's surface and its ink together.
 *
 * The list is a `listbox` of `option` rows whose active row is declared by
 * `aria-activedescendant` on the search field: focus stays in the search box
 * while ↑/↓ move the active row, a `disabled` row states its refusal, and the
 * active row is what ↵ opens. `Modal` ships no focus trap while it asserts
 * `aria-modal="true"`, so the Tab cycle is written here; the correct home for
 * it is `ui-primitives`.
 */

import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from 'react'
import { clsx } from 'clsx'
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import {
  AVAILABILITY_LABEL_KEYS, GROUP_LABEL_KEYS, MODULE_DESCRIPTION_KEYS, MODULE_LABEL_KEYS,
  TAOLU_MODULE_GROUPS, TAOLU_MODULES, rowState,
} from './modules.ts'
import { AvailabilityDot, ModuleGlyph } from './ModuleState.tsx'
import type { TaoluModule, TaoluModuleAvailability, TaoluModuleGroup, TaoluModuleId } from './modules.ts'
import type { TaoluResearchKey } from './locales.ts'
import css from './ModulePicker.module.css'

/** Props of the module palette: the open state, the injected openers, and copy. */
export type ModulePickerProps = PropsLocale<'taoluResearch'> & {
  /** Whether the palette is showing. */
  open: boolean
  /** The injected openers by module id: a module is openable exactly when it has one here. */
  openers: Partial<Record<TaoluModuleId, (() => void) | undefined>>
  /** Whether a Session is current; no module page opens without one. */
  hasSession: boolean
  /** The card that opens the palette, and where focus returns on close. */
  triggerRef: RefObject<HTMLButtonElement | null>
  /** Dismiss the palette. */
  onClose: () => void
  /** Open one module's page; a disabled row never calls this. */
  onOpen: (id: TaoluModuleId) => void
}

/** One palette row as the listbox presents it. */
interface PickerRow {
  readonly id: TaoluModuleId
  readonly disabled: boolean
}

/** The listbox's DOM id, which the search field names as the list it controls. */
const LIST_ID = 'taolu-module-list'

/** The elements Tab cycles between inside the dialog. */
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** The DOM id of one palette row, which is also its `aria-activedescendant` target. */
function optionId(id: TaoluModuleId): string {
  return `taolu-module-option-${id}`
}

/**
 * The dictionary key naming one research direction.
 * @param group - the direction.
 * @returns its heading key.
 */
function groupHeadingKey(group: TaoluModuleGroup): TaoluResearchKey {
  return GROUP_LABEL_KEYS[group]
}

/**
 * One module's availability as the registry declares it.
 *
 * Rows carry identity and refusal rather than a copy of the registry; the badge
 * reads the declaration from the one place that holds it.
 * @param id - the module id.
 * @returns whether the registry connects that module.
 */
function availabilityOf(id: TaoluModuleId): TaoluModuleAvailability {
  const module = TAOLU_MODULES.find(candidate => candidate.id === id)
  // Every rendered row comes from this registry, so a row without its
  // declaration is a broken composition rather than a row to render blindly.
  /* v8 ignore next -- a row is built from a registry entry, so this arm is unreachable */
  if (module === undefined) return 'not_connected'
  return module.availability
}

/**
 * The palette rows of one module list.
 * @param modules - the registry rows to present, in order.
 * @param hasSession - whether a Session is current.
 * @param openers - the injected openers by module id.
 * @returns one row per module, in the order given.
 */
export function toRows(
  modules: readonly TaoluModule[],
  hasSession: boolean,
  openers: ModulePickerProps['openers'],
): readonly PickerRow[] {
  return modules.map(module => ({
    id: module.id,
    disabled: rowState(module, hasSession, openers[module.id]).disabled,
  }))
}

/**
 * The rows a query keeps: a module matches on its name or its one-line
 * description, case-insensitively.
 * @param modules - the registry rows to filter.
 * @param query - the raw search text.
 * @param nameOf - the module's localized name.
 * @param descriptionOf - the module's localized description.
 * @returns the matching rows, in the order given.
 */
function filterModules(
  modules: readonly TaoluModule[],
  query: string,
  nameOf: (id: TaoluModuleId) => string,
  descriptionOf: (id: TaoluModuleId) => string,
): readonly TaoluModule[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return modules
  return modules.filter(module => nameOf(module.id).toLowerCase().includes(needle)
    || descriptionOf(module.id).toLowerCase().includes(needle))
}

/**
 * The groups the palette renders: one per direction that still lists a module,
 * each in registry order and each carrying its own rows.
 *
 * The registry is a parameter rather than a module constant so the palette's
 * presentation of a registry can be read on its own, including the registry
 * states the shipped nine modules do not currently declare.
 * @param modules - the registry to present.
 * @param query - the raw search text.
 * @param hasSession - whether a Session is current.
 * @param openers - the injected openers by module id.
 * @param t - the namespace-bound translate seat.
 * @returns one entry per rendered direction, in the palette's order.
 */
export function paletteGroups(
  modules: readonly TaoluModule[],
  query: string,
  hasSession: boolean,
  openers: ModulePickerProps['openers'],
  t: ModulePickerProps['t'],
): readonly { readonly group: TaoluModuleGroup; readonly rows: readonly PickerRow[] }[] {
  const nameOf = (id: TaoluModuleId): string => t(MODULE_LABEL_KEYS[id])
  const descriptionOf = (id: TaoluModuleId): string => t(MODULE_DESCRIPTION_KEYS[id])
  return TAOLU_MODULE_GROUPS
    .map(group => ({
      group,
      rows: toRows(
        filterModules(modules.filter(module => module.group === group), query, nameOf, descriptionOf),
        hasSession,
        openers,
      ),
    }))
    .filter(entry => entry.rows.length > 0)
}

/**
 * The first row a fresh palette activates: the first row that accepts the
 * click. A registry whose every module refuses falls back to its first row, and
 * ↵ on a disabled row opens nothing either way.
 * @param rows - the rows the active row is drawn from.
 * @returns the id the palette activates, or null when there are no rows.
 */
export function firstEnabled(rows: readonly PickerRow[]): TaoluModuleId | null {
  const row = rows.find(candidate => !candidate.disabled) ?? rows[0]
  return row === undefined ? null : row.id
}

/**
 * The row ↑ or ↓ activates: the next openable row in that direction, wrapping
 * at both ends.
 *
 * Only an openable row can be active, which is what keeps `aria-selected` on a
 * row that ↵ will act on: a row stating `aria-disabled` is never the active
 * row, so ↵ on it can only be reached by a pointer.
 * @param rows - the rows the active row is drawn from.
 * @param activeId - the currently active row, or null while none is.
 * @param step - `1` for ↓, `-1` for ↑.
 * @returns the id to activate, or null when no row can be.
 */
export function moveActive(
  rows: readonly PickerRow[],
  activeId: TaoluModuleId | null,
  step: 1 | -1,
): TaoluModuleId | null {
  const current = rows.findIndex(row => row.id === activeId)
  for (let offset = 1; offset <= rows.length; offset += 1) {
    // The modulo keeps both wrap directions in one walk: ↓ runs off the end,
    // and ↑ runs off the start except where no row is active yet.
    const index = current === -1
      ? (step === 1 ? offset - 1 : rows.length - offset)
      : (current + step * offset + rows.length) % rows.length
    const row = rows[index]
    if (row !== undefined && !row.disabled) return row.id
  }
  return null
}

/**
 * The index Tab moves the focus to, cycling inside the dialog.
 * @param count - how many focusable elements the dialog holds.
 * @param current - the focused element's index, or -1 when focus is outside the list.
 * @param backwards - whether Shift is held.
 * @returns the next index, or -1 when the dialog holds nothing focusable.
 */
export function nextFocusIndex(count: number, current: number, backwards: boolean): number {
  if (count <= 0) return -1
  const step = backwards ? -1 : 1
  const from = current === -1 ? (backwards ? 0 : -1) : current
  return (from + step + count) % count
}

/**
 * Render the module palette over the module registry.
 * @param props - the open state, the injected openers, Session presence, the trigger, and copy.
 * @returns the modal element, or null while the palette is closed.
 */
export function ModulePicker({ open, openers, hasSession, triggerRef, onClose, onOpen, t }: ModulePickerProps) {
  const [query, setQuery] = useState('')
  const [activeId, setActiveId] = useState<TaoluModuleId | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  const nameOf = (id: TaoluModuleId): string => t(MODULE_LABEL_KEYS[id])
  const descriptionOf = (id: TaoluModuleId): string => t(MODULE_DESCRIPTION_KEYS[id])
  // Four directions, each in registry order; a direction with no matching module
  // is omitted rather than headed with nothing under it.
  const groups = paletteGroups(TAOLU_MODULES, query, hasSession, openers, t)
  const rows = groups.flatMap(entry => entry.rows)
  const connected = TAOLU_MODULES.filter(module => module.availability === 'connected').length

  // Focus enters the palette on the search field: the field is where the
  // keyboard is, and the open flag alone is the trigger, so typing a query
  // cannot pull the focus back to it.
  useEffect(() => {
    if (!open) {
      setActiveId(null)
      return
    }
    dialogRef.current?.querySelector<HTMLInputElement>('input')?.focus()
    // The palette opens on the row ↵ would open, which is the first row that
    // accepts a click.
    setActiveId(firstEnabled(rows))
  }, [open])

  // Focus returns to the card that opened the palette — after the removal, not
  // before it. `Modal` renders its dialog into a portal that React takes out of
  // `document.body` in the commit that flips the flag, and a browser hands the
  // focus of a removed element to the body. A restore made before that removal
  // is therefore undone by it, so this runs once immediately (the ordering a
  // jsdom test sees) and once on the next frame, which is after the portal is
  // gone in a browser. `restoreFocus` also refuses to take a focus the user has
  // already moved somewhere else.
  const everOpened = useRef(false)
  useEffect(() => {
    if (open) {
      everOpened.current = true
      return
    }
    if (!everOpened.current) return
    everOpened.current = false
    const restore = (): void => {
      const trigger = triggerRef.current
      if (trigger === null || document.activeElement === trigger) return
      // A removal leaves `document.body` focused; anything else is the user's.
      const active = document.activeElement
      if (active !== null && active !== document.body) return
      trigger.focus()
    }
    restore()
    const frame = requestAnimationFrame(restore)
    return () => { cancelAnimationFrame(frame) }
  }, [open])

  // `Modal` ships no focus trap while it asserts `aria-modal="true"`, so Tab
  // cycles here. The listener is bound to the dialog, and both wrap directions
  // are asserted.
  useEffect(() => {
    const dialog = dialogRef.current
    if (!open || dialog === null) return
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Tab') return
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)]
      const target = items[nextFocusIndex(items.length, items.indexOf(document.activeElement as HTMLElement), event.shiftKey)]
      // The dialog always holds the search field, and the index is taken modulo
      // the list, so this always resolves to a focusable element.
      /* v8 ignore next -- a cyclic index into a non-empty list is never undefined */
      if (target !== undefined) {
        event.preventDefault()
        target.focus()
      }
    }
    dialog.addEventListener('keydown', onKeyDown)
    return () => { dialog.removeEventListener('keydown', onKeyDown) }
  }, [open, groups.length])

  const openRow = (id: TaoluModuleId): void => {
    const row = rows.find(candidate => candidate.id === id)
    if (row === undefined || row.disabled) return
    onOpen(id)
  }

  const onSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      if (activeId !== null) openRow(activeId)
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const moved = moveActive(rows, activeId, event.key === 'ArrowDown' ? 1 : -1)
    if (moved !== null) setActiveId(moved)
  }

  const row = (entry: PickerRow): ReactNode => {
    const { id, disabled } = entry
    const availability = availabilityOf(id)
    const active = id === activeId && !disabled
    return (
      <div
        key={id}
        id={optionId(id)}
        role="option"
        aria-selected={active}
        aria-disabled={disabled}
        className={clsx(css.option, disabled && css.optionDisabled, active && css.optionActive)}
        // The search field keeps the focus (combobox model), so a row picks up
        // the pointer without taking it.
        onMouseDown={(event) => { event.preventDefault() }}
        onClick={() => { openRow(id) }}
        onMouseMove={active ? undefined : () => { setActiveId(disabled ? null : id) }}
      >
        <span className={css.optionGlyph} aria-hidden><ModuleGlyph id={id} size={16} /></span>
        <span className={css.optionText}>
          <span className={css.optionName}>{nameOf(id)}</span>
          <span className={css.optionDescription}>{descriptionOf(id)}</span>
        </span>
        <span className={css.badge}>
          <AvailabilityDot availability={availability} label={t(AVAILABILITY_LABEL_KEYS[availability])} />
          <span className={css.badgeText}>{t(AVAILABILITY_LABEL_KEYS[availability])}</span>
        </span>
      </div>
    )
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('navigator.picker')}
      // The card is this package's: a two-column palette is wider than the
      // primitive's 380px dialog, and the search field carries the keyboard.
      headless
      /* v8 ignore next -- a local class is always emitted, so the empty-string arm is type-level only */
      className={css.palette ?? ''}
    >
      <div ref={dialogRef} className={css.panel}>
        <div className={css.header}>
          <span className={css.title}>{t('navigator.picker')}</span>
          <span className={css.subtitle}>{t('navigator.picker.subtitle')}</span>
        </div>
        <div className={css.searchRow}>
          <input
            type="search"
            className={css.search}
            aria-label={t('navigator.picker.search.aria')}
            placeholder={t('navigator.picker.search')}
            role="combobox"
            aria-expanded="true"
            aria-controls={LIST_ID}
            aria-activedescendant={activeId === null ? undefined : optionId(activeId)}
            value={query}
            onChange={(event) => {
              const next = event.target.value
              setQuery(next)
              // The highlight follows the query: the first row still on screen is
              // the one ↵ would open, and a query that matches nothing leaves none.
              setActiveId(firstEnabled(
                paletteGroups(TAOLU_MODULES, next, hasSession, openers, t).flatMap(entry => entry.rows),
              ))
            }}
            onKeyDown={onSearchKeyDown}
            // A mouse press on a row must not become a blur of the search field.
            onMouseDown={(event) => { event.preventDefault() }}
          />
        </div>
        {groups.length === 0
          ? (
            <div className={css.empty} role="status">
              <span className={css.emptyTitle}>{t('navigator.picker.empty.title')}</span>
              <span className={css.emptyDetail}>{t('navigator.picker.empty.detail')}</span>
            </div>
          )
          : (
            <div id={LIST_ID} className={css.list} role="listbox" aria-label={t('navigator.picker')}>
              {groups.map(entry => (
                <div key={entry.group} className={css.group} role="group" aria-label={t(groupHeadingKey(entry.group))}>
                  {/* The heading is named by the group's own accessible name: a
                      plain element between a listbox and its options is invalid. */}
                  <div className={css.groupHeading} aria-hidden>{t(groupHeadingKey(entry.group))}</div>
                  <div className={css.groupRows}>
                    {entry.rows.map(option => row(option))}
                  </div>
                </div>
              ))}
            </div>
          )}
        <div className={css.footer}>
          <span className={css.count}>
            {t('navigator.picker.count', {
              connected: String(connected), total: String(TAOLU_MODULES.length),
            })}
          </span>
          <span className={css.keys}>{t('navigator.picker.keys')}</span>
          <kbd className={css.hint} aria-hidden>{t('navigator.picker.search.hint')}</kbd>
        </div>
      </div>
    </Modal>
  )
}
