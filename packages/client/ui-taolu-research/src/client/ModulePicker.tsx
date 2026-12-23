/**
 * The module palette: a centered command palette listing every registry module
 * under the four research groups.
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
 *
 * A row carries two decisions that must not be confused with each other: its
 * checkbox selects the module for this session's scope, and the row itself
 * opens the module's work page. The checkbox is a real `<input type="checkbox">`
 * — the control a reader already knows, with the keyboard behavior the browser
 * gives it — while the row keeps the combobox model above, so the two never
 * compete for the same key. The selection itself is Host state: this component
 * receives the set to draw and the callback that submits the replacement, and
 * writes nothing of its own.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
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
  /** The modules the session's scope covers, in navigator order. */
  checked: readonly TaoluModuleId[]
  /** Whether every scope box refuses a click; the reason is `pending` or an absent scope. */
  disabled: boolean
  /** Whether a submitted selection has not been recorded yet. */
  pending: boolean
  /** Submit the replacement scope one checkbox click asks for. */
  onToggle: (id: TaoluModuleId) => void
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
 * @param openers - the injected openers by module id.
 * @returns one row per module, in the order given.
 */
export function toRows(
  modules: readonly TaoluModule[],
  openers: ModulePickerProps['openers'],
): readonly PickerRow[] {
  return modules.map(module => ({
    id: module.id,
    disabled: rowState(module, openers[module.id]).disabled,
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
 * states the shipped twelve modules do not currently declare.
 * @param modules - the registry to present.
 * @param query - the raw search text.
 * @param openers - the injected openers by module id.
 * @param t - the namespace-bound translate seat.
 * @returns one entry per rendered direction, in the palette's order.
 */
export function paletteGroups(
  modules: readonly TaoluModule[],
  query: string,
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
 * The element the palette hands the focus back to, or null when the focus is not
 * the palette's to take.
 *
 * A removed dialog leaves the browser reporting no focused element or the body,
 * and both mean the focus is unclaimed; anything else is a focus the user has
 * already moved, including the card itself, which needs no second visit.
 * @param active - `document.activeElement` at the moment of the restore.
 * @param trigger - the card that opened the palette, or null when it is gone.
 * @returns the element to focus, or null when the focus should be left alone.
 */
export function focusReturnTarget(active: Element | null, trigger: HTMLElement | null): HTMLElement | null {
  if (trigger === null || trigger === active) return null
  return active === null || active === document.body ? trigger : null
}

/**
 * The element Tab moves the focus to inside the card.
 *
 * The listener runs on the card, so a key that started outside it is not this
 * trap's to answer; every other key passes through untouched.
 * @param dialog - the card that holds the focusable elements.
 * @param active - the document's focused element.
 * @param backwards - whether this is a Shift+Tab.
 * @returns the element to focus, or null when the key is not the trap's.
 */
function trappedFocus(dialog: HTMLElement, active: Element | null, backwards: boolean): HTMLElement | null {
  if (!dialog.contains(active)) return null
  const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)]
  const target = items[nextFocusIndex(items.length, items.indexOf(active as HTMLElement), backwards)]
  // The card always holds the search field, and the index is taken modulo the
  // list, so this always resolves to a focusable element.
  /* v8 ignore next -- a cyclic index into a non-empty list is never undefined */
  return target ?? null
}

/**
 * Render the module palette over the module registry.
 * @param props - the open state, the injected openers, the scope, the trigger, and copy.
 * @returns the modal element, or null while the palette is closed.
 */
export function ModulePicker({
  open, openers, checked, disabled, pending, onToggle, triggerRef, onClose, onOpen, t,
}: ModulePickerProps) {
  const [query, setQuery] = useState('')
  const [activeId, setActiveId] = useState<TaoluModuleId | null>(null)
  const dialogRef = useRef<HTMLDivElement>(null)

  const nameOf = (id: TaoluModuleId): string => t(MODULE_LABEL_KEYS[id])
  const descriptionOf = (id: TaoluModuleId): string => t(MODULE_DESCRIPTION_KEYS[id])
  // Four groups, each in registry order; a group with no matching module
  // is omitted rather than headed with nothing under it.
  const groups = paletteGroups(TAOLU_MODULES, query, openers, t)
  const rows = groups.flatMap(entry => entry.rows)
  // The counts and the selection line speak for the research scope only:
  // learning is global read-only content and holds no scope vote, so it is
  // excluded here exactly as the scope picker excludes it.
  const scopeModules = TAOLU_MODULES.filter(module => module.id !== 'learning')
  const connected = scopeModules.filter(module => module.availability === 'connected').length
  const selected = scopeModules.filter(module => checked.includes(module.id)).length
  // A box refuses a click for one of two reasons, and they read differently: a
  // submission is in flight, or this deployment provides no scope at all. Both
  // are stated where the boxes are, so an inert control is never left
  // unexplained.
  const absent = disabled && !pending
  const disabledReason = pending
    ? t('navigator.picker.select.pending')
    : t('navigator.picker.select.absent')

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

  // Focus returns to the card that opened the palette, twice over, because the
  // two passes cover different orderings. `Modal` renders the dialog into a
  // portal that React takes out of `document.body` in the commit that flips the
  // flag, and a browser hands the focus of a removed element to the body. That
  // removal is in this commit's mutation phase, so the layout pass already runs
  // after it and before the browser paints: the focus never reaches a painted
  // frame on the body. The next frame repeats the attempt for an ordering where
  // the removal lands later than the layout pass, and `focusReturnTarget`
  // refuses a focus the user has already moved somewhere else.
  const everOpened = useRef(false)
  useLayoutEffect(() => {
    if (open) {
      everOpened.current = true
      return
    }
    if (!everOpened.current) return
    everOpened.current = false
    const restore = (): void => {
      const target = focusReturnTarget(document.activeElement, triggerRef.current)
      if (target !== null) target.focus()
    }
    restore()
    const frame = requestAnimationFrame(restore)
    return () => { cancelAnimationFrame(frame) }
  }, [open])

  // `Modal` ships no focus trap while it asserts `aria-modal="true"`, so Tab
  // cycles here — see the card's own key handler below.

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
    const { id, disabled: rowDisabled } = entry
    const availability = availabilityOf(id)
    const active = id === activeId && !rowDisabled
    const isChecked = checked.includes(id)
    return (
      <div
        key={id}
        id={optionId(id)}
        role="option"
        aria-selected={active}
        aria-disabled={rowDisabled}
        className={clsx(css.option, rowDisabled && css.optionDisabled, active && css.optionActive)}
        // The search field keeps the focus (combobox model), so a row picks up
        // the pointer without taking it.
        onMouseDown={(event) => { event.preventDefault() }}
        // A dispatched click on a refused box still reaches this row: the box is
        // not a pick, so the row must not answer for it.
        onClick={(event) => {
          if (event.target instanceof HTMLInputElement) return
          openRow(id)
        }}
        onMouseMove={active ? undefined : () => { setActiveId(rowDisabled ? null : id) }}
      >
        {/* The scope decision, kept apart from the row's own: the press is
            stopped so the click cannot also open the page, and the box is the
            browser's own checkbox, so ↵ and ↑/↓ stay the row's keys. Learning
            is global read-only content and holds no scope vote, so its row
            renders no box at all rather than a permanently unchecked one. */}
        {id === 'learning' ? null : (
          <input
            type="checkbox"
            className={css.optionCheck}
            checked={isChecked}
            disabled={disabled}
            aria-label={t('navigator.picker.select.aria', { module: nameOf(id) })}
            title={disabled ? disabledReason : undefined}
            onClick={(event) => { event.stopPropagation() }}
            // A refused box submits nothing: a disabled control still receives a
            // dispatched event, and a click on one must not reach the Host.
            onChange={() => { if (!disabled) onToggle(id) }}
          />
        )}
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
      <div
        ref={dialogRef}
        className={css.panel}
        // The card now holds focusable rows as well as the search field, so
        // Escape is answered where the keypress lands rather than only by the
        // field; the primitive's own document listener dismisses the same way.
        onKeyDown={(event) => {
          if (event.key === 'Tab') {
            const target = trappedFocus(event.currentTarget, document.activeElement, event.shiftKey)
            if (target !== null) {
              event.preventDefault()
              target.focus()
            }
            return
          }
          if (event.key !== 'Escape') return
          event.preventDefault()
          onClose()
        }}
      >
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
                paletteGroups(TAOLU_MODULES, next, openers, t).flatMap(entry => entry.rows),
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
              connected: String(connected), total: String(scopeModules.length),
            })}
          </span>
          {/* The scope as the checkboxes state it, so the boxes and the line
              beside them are one value. It speaks without taking the empty
              state's own `status` role, which belongs to the query result. */}
          <span className={css.selected} aria-live="polite">
            {absent
              ? t('navigator.picker.select.absent')
              : t('navigator.picker.selected', {
                selected: String(selected), total: String(scopeModules.length),
              })}
          </span>
          <span className={css.keys}>{t('navigator.picker.keys')}</span>
          <kbd className={css.hint} aria-hidden>{t('navigator.picker.search.hint')}</kbd>
        </div>
      </div>
    </Modal>
  )
}
