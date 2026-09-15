// @vitest-environment jsdom
/**
 * The module command palette as a user sees it: where it renders, how the nine
 * registry modules are grouped and described, which rows open a page, what the
 * search keeps, the empty state, and the keyboard and focus model.
 *
 * Props are fed directly — no render machinery — so each case is one piece of
 * real behavior. The trigger itself is covered in
 * `taolu-research-panel.client.spec.tsx`; this suite drives the palette it
 * opens.
 *
 * The last block replaces the module registry itself. Every shipped module is
 * connected today, so `not_connected` and the missing-default registry are states
 * a reader can only reach by rewriting what the registry declares; both are
 * supported registry states, and both are pinned there rather than left to be
 * discovered.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots'
import { ModuleNavigator, type ModuleNavigatorProps } from '../src/client/ModuleNavigator.tsx'
import { firstEnabled, moveActive, nextFocusIndex, paletteGroups } from '../src/client/ModulePicker.tsx'
import {
  AVAILABILITY_LABEL_KEYS, GROUP_LABEL_KEYS, MODULE_DESCRIPTION_KEYS, MODULE_LABEL_KEYS,
  TAOLU_MODULE_GROUPS, TAOLU_MODULES, rowState,
} from '../src/client/modules.ts'
import type { TaoluModule } from '../src/client/modules.ts'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

/** The palette's own stylesheet: what this package decides about its layout. */
const pickerCss = readFileSync(
  resolve('packages/client/ui-taolu-research/src/client/ModulePicker.module.css'),
  'utf8',
)

const SESSION_ID = 'session-1' as SessionId

/**
 * The real locale runtime bound to this package's namespace, so the copy under
 * test is the shipped dictionary and its placeholder substitution.
 * @param dict - the dictionary to install as the active locale.
 * @returns the namespace-bound translate function.
 */
function seat(dict: Record<string, string>): ModuleNavigatorProps['t'] {
  const ctx = new Context()
  const locale = new LocaleRuntime(ctx)
  locale.register('taoluResearch', 'en', dict)
  return locale.bind('taoluResearch') as ModuleNavigatorProps['t']
}

const enSeat = seat(en)
const zhSeat = seat(zh)

/**
 * The foot entry's accessible name: the copy the trigger states, substituted
 * through the same dictionary it renders from.
 * @param dict - the dictionary the entry renders under.
 * @returns the entry's accessible name.
 */
function triggerName(dict: Record<string, string>): string {
  return dict['navigator.trigger']!
    .replace('{module}', dict['module.gbd']!)
    .replace('{availability}', dict['module.availability.connected']!)
}

/**
 * One dictionary's copy for a key, substituted through the same entries the
 * component reads: a case that asserts a sentence reads it from here.
 * @param dict - the dictionary to read.
 * @param key - the key to substitute.
 * @param values - the placeholder values to fill in.
 * @returns the rendered sentence.
 */
function copy(dict: Record<string, string>, key: string, values: Record<string, string> = {}): string {
  let text = dict[key]!
  for (const [name, value] of Object.entries(values)) text = text.replace(`{${name}}`, value)
  return text
}

/** A Session list state with or without a current Session. */
function sessionList(current: SessionId | undefined): SessionListState {
  return {
    ids: [],
    byId: {},
    current,
    phase: 'ready',
    subagentsByParent: {},
    jobsBySession: {},
    currentAddress: undefined,
  }
}

/** The `useSessions` standard hook over one list state. */
const sessionsHook = (state: SessionListState): ModuleNavigatorProps['useSessions'] =>
  ((selector: (value: SessionListState) => unknown) => selector(state)) as unknown as ModuleNavigatorProps['useSessions']

/** The global seats other UI plugins merge into every slot component. */
const usePanelInfo: GlobalStandardProps['usePanelInfo'] = selector => selector({ activePanelId: null })
const useResource = (() => ({ status: 'none' as const, value: undefined, failure: undefined, reload: () => {} })) as GlobalStandardProps['useResource']
const useSessionPendingInteraction = (() => new Map()) as GlobalStandardProps['useSessionPendingInteraction']
const useWorkspaces = ((selector: (value: unknown) => unknown) => selector({
  items: [],
  archivedSessionIds: [],
  state: 'idle',
  phase: 'ready',
  error: null,
})) as unknown as GlobalStandardProps['useWorkspaces']

/**
 * The foot entry's props: every opener injected, a current Session, and one seat.
 * @param overrides - the prop overrides one case needs.
 * @returns the composed entry props.
 */
function navigatorProps(overrides: Partial<ModuleNavigatorProps> = {}): ModuleNavigatorProps {
  return {
    wide: true,
    onOpenGbd: vi.fn(),
    onOpenQa: vi.fn(),
    onOpenLit: vi.fn(),
    t: enSeat,
    useSessions: sessionsHook(sessionList(SESSION_ID)),
    usePanelInfo,
    useResource,
    useSessionPendingInteraction,
    useWorkspaces,
    ...overrides,
  }
}

/** The entry's one trigger. */
function trigger(dict: Record<string, string> = en): HTMLButtonElement {
  return screen.getByRole('button', { name: triggerName(dict) }) as HTMLButtonElement
}

/** The dialog the palette renders. */
function dialog(): HTMLElement {
  return screen.getByRole('dialog')
}

/** The search field the palette opens on. */
function search(): HTMLInputElement {
  return screen.getByRole('combobox') as HTMLInputElement
}

/**
 * One palette row, by the module it names.
 * @param name - the module's localized name.
 * @returns the row element.
 */
function row(name: string): HTMLElement {
  return screen.getByRole('option', { name: new RegExp(`^${name}`) })
}

/** The active row's id, as the search field declares it. */
function activeDescendant(): string | null {
  return search().getAttribute('aria-activedescendant')
}

/** Open the palette from the foot entry. */
function openPalette(props: Partial<ModuleNavigatorProps> = {}): void {
  render(<ModuleNavigator {...navigatorProps(props)} />)
  fireEvent.click(trigger())
}

/** One element's text with runs of whitespace collapsed, the way it reads. */
function textOf(node: Element): string {
  return (node.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/**
 * The palette's groups in render order: each heading over its own row names.
 * @returns one entry per rendered group.
 */
function groups(): string[][] {
  return screen.getAllByRole('group').map(group => [
    textOf(group.querySelector('[aria-hidden]') as Element),
    ...[...group.querySelectorAll('[role="option"]')]
      .map(option => textOf(option.querySelectorAll('span > span')[0] as Element)),
  ])
}

describe('ModulePicker', () => {
  it('renders a centered dialog outside the sidebar subtree, on the theme surface pair', () => {
    const { container } = render(<ModuleNavigator {...navigatorProps()} />)
    fireEvent.click(trigger())

    const palette = dialog()
    // The card's surface and ink are one scheme's pair only outside the sidebar:
    // inside it the sidebar's near-white literals would land on a light surface,
    // the 1.73:1 defect this shape replaces.
    expect(container.contains(palette)).toBe(false)
    expect(palette.parentElement?.parentElement).toBe(document.body)
    // Centered: the primitive's fixed layer centers the dialog it portals.
    expect(palette.className).toContain('dialog')
    expect(palette.getAttribute('aria-modal')).toBe('true')
    expect(palette.getAttribute('aria-label')).toBe(en['navigator.picker'])
    // The card stays in the foot: the entry is not moved with the dialog.
    expect(container.contains(trigger())).toBe(true)
    expect(pickerCss).toMatch(/width: min\(760px, 100%\);/)
  })

  it('lists every registry module in two columns under four research directions', () => {
    openPalette()

    expect(screen.getByText(en['navigator.picker.subtitle'])).toBeTruthy()
    expect(screen.getByRole('listbox', { name: en['navigator.picker'] })).toBeTruthy()
    // Nine modules, each listed exactly once.
    expect(screen.getAllByRole('option')).toHaveLength(TAOLU_MODULES.length)
    // Four directions, in the registry's own order, each heading its own rows.
    expect(groups().map(group => group[0])).toEqual(TAOLU_MODULE_GROUPS.map(group => en[GROUP_LABEL_KEYS[group]]))
    expect(groups()).toEqual([
      ['Feasibility checks', 'GBD feasibility', 'GEO data', 'MIMIC feasibility'],
      ['Evidence and literature', 'Scheme answers', 'Bibliometrics'],
      ['Real-world data', 'FAERS signals', 'Cohort dictionaries'],
      ['Mechanism and causality', 'Network pharmacology', 'Mendelian randomization'],
    ])
    // Two columns per direction.
    expect(pickerCss).toMatch(/grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/)
  })

  it('states each row as a name, a one-line description, and a state badge', () => {
    openPalette()

    const gbd = row('GBD feasibility')
    const lines = [...gbd.querySelectorAll('span')].map(node => textOf(node))
    expect(lines).toContain('GBD feasibility')
    expect(lines).toContain(en['module.gbd.desc'])
    // The badge carries the dot's word as well as the dot.
    expect(lines).toContain(en['module.availability.connected'])
    expect(gbd.querySelector('svg')).not.toBeNull()
    // Every registry module names a description the dictionary holds.
    for (const module of TAOLU_MODULES) {
      expect(en[MODULE_DESCRIPTION_KEYS[module.id]]).toBeTruthy()
      expect(zh[MODULE_DESCRIPTION_KEYS[module.id]]).toBeTruthy()
    }
  })

  it('carries the counts and the key hints in a footer', () => {
    openPalette()

    const footer = screen.getByText(en['navigator.picker.keys']).parentElement as HTMLElement
    expect(textOf(footer)).toContain(copy(en, 'navigator.picker.count', {
      connected: String(TAOLU_MODULES.length),
      total: String(TAOLU_MODULES.length),
    }))
    expect(textOf(footer)).toContain(en['navigator.picker.search.hint'])
  })

  it('filters by name and by description, and states when nothing matches', () => {
    openPalette()

    // A mouse press on the field must not blur it.
    fireEvent.mouseDown(search())
    expect(document.activeElement).toBe(search())

    fireEvent.change(search(), { target: { value: 'mimic' } })
    expect(screen.getAllByRole('option').map(option => textOf(option))).toHaveLength(1)
    expect(row('MIMIC feasibility')).toBeTruthy()

    // A word that appears only in a description keeps that module.
    fireEvent.change(search(), { target: { value: 'pharmacovigilance' } })
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(row('FAERS signals')).toBeTruthy()

    fireEvent.change(search(), { target: { value: 'nothing matches this' } })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.queryAllByRole('option')).toHaveLength(0)
    expect(screen.getByRole('status').textContent)
      .toBe(`${en['navigator.picker.empty.title']}${en['navigator.picker.empty.detail']}`)
    expect(activeDescendant()).toBeNull()
  })

  it('opens the page of each module that owns one, and dismisses the palette', () => {
    const onOpenGbd = vi.fn()
    const onOpenQa = vi.fn()
    const onOpenLit = vi.fn()
    render(<ModuleNavigator {...navigatorProps({ onOpenGbd, onOpenQa, onOpenLit })} />)

    fireEvent.click(trigger())
    fireEvent.click(row('GBD feasibility'))
    expect(onOpenGbd).toHaveBeenCalledExactlyOnceWith()
    expect(onOpenQa).not.toHaveBeenCalled()
    expect(onOpenLit).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger().getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(trigger())
    // A mouse press on a row is the row's pick, not a focus change: the search
    // field keeps the keyboard either way.
    fireEvent.mouseDown(row('Scheme answers'))
    expect(document.activeElement).toBe(search())
    fireEvent.click(row('Scheme answers'))
    expect(onOpenQa).toHaveBeenCalledExactlyOnceWith()
    expect(onOpenGbd).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(trigger())
    fireEvent.click(row('Bibliometrics'))
    expect(onOpenLit).toHaveBeenCalledExactlyOnceWith()
    expect(onOpenGbd).toHaveBeenCalledOnce()
    expect(onOpenQa).toHaveBeenCalledOnce()
  })

  it('disables the rows that have no page and never opens them', () => {
    const onOpenGbd = vi.fn()
    render(<ModuleNavigator {...navigatorProps({ onOpenGbd })} />)
    fireEvent.click(trigger())

    // REQ-W3-005 shares the research modules with every entry, so all six name a
    // Host capability; without a page of their own they still refuse the click.
    for (const name of ['Network pharmacology', 'GEO data', 'MIMIC feasibility', 'FAERS signals', 'Mendelian randomization', 'Cohort dictionaries']) {
      expect(row(name).getAttribute('aria-disabled')).toBe('true')
      fireEvent.click(row(name))
    }
    expect(onOpenGbd).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeTruthy()
    // The three with a page stay openable.
    for (const name of ['GBD feasibility', 'Scheme answers', 'Bibliometrics']) {
      expect(row(name).getAttribute('aria-disabled')).toBe('false')
    }
  })

  it('refuses every module while no Session is current', () => {
    const onOpenGbd = vi.fn()
    render(<ModuleNavigator {...navigatorProps({
      onOpenGbd,
      useSessions: sessionsHook(sessionList(undefined)),
    })} />)
    fireEvent.click(trigger())

    // The palette still lists every module — it is the rows that refuse, so the
    // refusal is legible instead of silent.
    expect(screen.getAllByRole('option')).toHaveLength(TAOLU_MODULES.length)
    for (const name of ['GBD feasibility', 'Scheme answers', 'Bibliometrics', 'MIMIC feasibility']) {
      expect(row(name).getAttribute('aria-disabled')).toBe('true')
    }
    fireEvent.click(row('GBD feasibility'))
    expect(onOpenGbd).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('dismisses on Escape and on a mask click, returning focus to the trigger', () => {
    render(<ModuleNavigator {...navigatorProps()} />)

    trigger().focus()
    fireEvent.click(trigger())
    // Focus enters the palette on its search field.
    expect(document.activeElement).toBe(search())

    // Escape reaches the field's own handler, not only the primitive's document
    // listener; both close the palette the same way.
    fireEvent.keyDown(search(), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
    // The entry is where the user was: the palette never strands focus on a node
    // it unmounted.
    expect(document.activeElement).toBe(trigger())

    fireEvent.click(trigger())
    expect(document.activeElement).toBe(search())
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger())

    fireEvent.click(trigger())
    expect(document.activeElement).toBe(search())
    // The mask is the layer outside the dialog: a click on it dismisses.
    fireEvent.click(dialog().parentElement?.firstElementChild as Element)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })

  it('moves the active row with the arrow keys, wrapping at both ends', () => {
    openPalette()

    // The palette opens on the first openable row.
    expect(activeDescendant()).toBe('taolu-module-option-gbd')
    expect(row('GBD feasibility').getAttribute('aria-selected')).toBe('true')

    // `GEO data` and `MIMIC feasibility` have no page, so ↓ passes over both and
    // lands on the next module that opens one.
    fireEvent.keyDown(search(), { key: 'ArrowDown' })
    expect(activeDescendant()).toBe('taolu-module-option-qa')
    expect(row('Scheme answers').getAttribute('aria-selected')).toBe('true')
    expect(row('GEO data').getAttribute('aria-disabled')).toBe('true')
    // Exactly one row is active at a time.
    expect(screen.getAllByRole('option').filter(option => option.getAttribute('aria-selected') === 'true'))
      .toHaveLength(1)

    fireEvent.keyDown(search(), { key: 'ArrowDown' })
    expect(activeDescendant()).toBe('taolu-module-option-bibliometrics')
    fireEvent.keyDown(search(), { key: 'ArrowUp' })
    expect(activeDescendant()).toBe('taolu-module-option-qa')
    // ↑ from the first openable row wraps to the last one, and back again.
    fireEvent.keyDown(search(), { key: 'ArrowUp' })
    expect(activeDescendant()).toBe('taolu-module-option-gbd')
    fireEvent.keyDown(search(), { key: 'ArrowUp' })
    expect(activeDescendant()).toBe('taolu-module-option-bibliometrics')
    fireEvent.keyDown(search(), { key: 'ArrowDown' })
    expect(activeDescendant()).toBe('taolu-module-option-gbd')
    // Any other key is typing, not moving.
    fireEvent.keyDown(search(), { key: 'a' })
    expect(activeDescendant()).toBe('taolu-module-option-gbd')
  })

  it('walks only the rows that open a page, and never activates a refused one', () => {
    openPalette()

    const walked: (string | null)[] = []
    for (let step = 0; step < TAOLU_MODULES.length; step += 1) {
      fireEvent.keyDown(search(), { key: 'ArrowDown' })
      walked.push(activeDescendant())
    }

    // Every openable module is reachable, in registry order, and no other row
    // ever becomes the active one.
    expect(walked).toEqual([
      'taolu-module-option-qa',
      'taolu-module-option-bibliometrics',
      'taolu-module-option-gbd',
      'taolu-module-option-qa',
      'taolu-module-option-bibliometrics',
      'taolu-module-option-gbd',
      'taolu-module-option-qa',
      'taolu-module-option-bibliometrics',
      'taolu-module-option-gbd',
    ])
  })

  it('opens the active row on Enter and leaves a refused one alone', () => {
    const onOpenGbd = vi.fn()
    render(<ModuleNavigator {...navigatorProps({ onOpenGbd })} />)
    fireEvent.click(trigger())

    fireEvent.keyDown(search(), { key: 'Enter' })
    expect(onOpenGbd).toHaveBeenCalledExactlyOnceWith()
    expect(screen.queryByRole('dialog')).toBeNull()

    // A pointer resting on a refused row takes the highlight off the openable
    // one, so ↵ has nothing to open and the palette stays open.
    fireEvent.click(trigger())
    fireEvent.mouseMove(row('MIMIC feasibility'))
    expect(activeDescendant()).toBeNull()
    expect(row('MIMIC feasibility').getAttribute('aria-selected')).toBe('false')
    fireEvent.keyDown(search(), { key: 'Enter' })
    expect(onOpenGbd).toHaveBeenCalledOnce()
    expect(screen.getByRole('dialog')).toBeTruthy()

    // ↵ on a row that does open a page opens it, whatever the pointer did.
    fireEvent.mouseMove(row('GBD feasibility'))
    expect(activeDescendant()).toBe('taolu-module-option-gbd')
    fireEvent.keyDown(search(), { key: 'Enter' })
    expect(onOpenGbd).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps Tab inside the dialog, in both directions', () => {
    openPalette()

    // The card is headless, so the search field is the dialog's only focusable
    // element: both wrap directions land back on it.
    const items = [...dialog().querySelectorAll<HTMLElement>('button, input')]
    const only = items[0] as HTMLElement
    expect(items).toHaveLength(1)
    expect(document.activeElement).toBe(only)

    fireEvent.keyDown(only, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(only)
    fireEvent.keyDown(only, { key: 'Tab' })
    expect(document.activeElement).toBe(only)
    // Only Tab is trapped.
    fireEvent.keyDown(only, { key: 'a' })
    expect(document.activeElement).toBe(only)
  })

  it('renders the palette in the Chinese dictionary', () => {
    render(<ModuleNavigator {...navigatorProps({ t: zhSeat })} />)
    fireEvent.click(trigger(zh))

    expect(dialog().getAttribute('aria-label')).toBe(zh['navigator.picker'])
    expect(screen.getByRole('listbox', { name: '研究模块' })).toBeTruthy()
    expect(screen.getByText('可行性核验')).toBeTruthy()
    expect(screen.getByText('证据与文献')).toBeTruthy()
    expect(screen.getByText('真实世界数据')).toBeTruthy()
    expect(screen.getByText('机制与因果')).toBeTruthy()
    expect(row('MIMIC 可行性').getAttribute('aria-disabled')).toBe('true')
    expect(row('文献计量').getAttribute('aria-disabled')).toBe('false')
    expect(screen.getByText(zh['navigator.picker.keys'])).toBeTruthy()
  })
})

describe('the keyboard model', () => {
  /** Three rows the model moves between, one of them disabled. */
  const ROWS = [
    { id: 'gbd', disabled: false },
    { id: 'geo', disabled: true },
    { id: 'qa', disabled: false },
  ] as const

  it('activates the first row a fresh palette can open', () => {
    expect(firstEnabled(ROWS)).toBe('gbd')
    // A registry whose first row refuses falls to the next row that accepts.
    expect(firstEnabled([ROWS[1], ROWS[0]])).toBe('gbd')
    // A registry where every row refuses still names a row: ↵ refuses it anyway.
    expect(firstEnabled([ROWS[1]])).toBe('geo')
    expect(firstEnabled([])).toBeNull()
  })

  it('moves to the next openable row and wraps at both ends', () => {
    // `geo` refuses the click, so ↓ from `gbd` passes over it: only a row that
    // accepts the click is ever the active one.
    expect(moveActive(ROWS, 'gbd', 1)).toBe('qa')
    expect(moveActive(ROWS, 'qa', 1)).toBe('gbd')
    expect(moveActive(ROWS, 'gbd', -1)).toBe('qa')
    expect(moveActive(ROWS, 'qa', -1)).toBe('gbd')
    // With no active row, ↓ enters at the top and ↑ at the bottom.
    expect(moveActive(ROWS, null, 1)).toBe('gbd')
    expect(moveActive(ROWS, null, -1)).toBe('qa')
    // A registry whose rows all refuse has nothing to activate.
    expect(moveActive([ROWS[1]], null, 1)).toBeNull()
    expect(moveActive([], null, 1)).toBeNull()
  })

  it('cycles the Tab focus inside the dialog', () => {
    expect(nextFocusIndex(3, 0, false)).toBe(1)
    expect(nextFocusIndex(3, 2, false)).toBe(0)
    expect(nextFocusIndex(3, 0, true)).toBe(2)
    expect(nextFocusIndex(3, 1, true)).toBe(0)
    // Focus outside the list enters at the front, or at the back when reversed.
    expect(nextFocusIndex(3, -1, false)).toBe(0)
    expect(nextFocusIndex(3, -1, true)).toBe(2)
    expect(nextFocusIndex(0, -1, false)).toBe(-1)
  })
})

describe('rowState', () => {
  /** A registry row the shipped registry does not carry: connected, with no page. */
  const unconnected: TaoluModule = { id: 'mimic', availability: 'not_connected', group: 'feasibility' }

  it('refuses an unconnected module whatever else holds', () => {
    // A module the registry does not mark connected cannot be opened even where
    // an opener is injected for its id and a Session is current.
    expect(rowState(unconnected, true, () => {})).toEqual({ disabled: true })
  })

  it('names the reason that actually decides the row', () => {
    const gbd = TAOLU_MODULES.filter(module => module.id === 'gbd')[0] as TaoluModule

    // No Session outranks the missing page: nothing can open without one.
    expect(rowState(gbd, false, undefined)).toEqual({ disabled: true })
    expect(rowState(gbd, true, undefined)).toEqual({ disabled: true })
    expect(rowState(gbd, true, () => {})).toEqual({ disabled: false })
  })
})

describe('the registry the foot reads', () => {
  /** A registry whose modules are all present, with one of them not connected. */
  const WITH_UNCONNECTED: readonly TaoluModule[] = [
    { id: 'gbd', availability: 'connected', group: 'feasibility' },
    { id: 'mimic', availability: 'not_connected', group: 'feasibility' },
  ]

  it('keeps an unconnected module in its direction as an inert row whatever else holds', () => {
    // Every shipped module is connected, so this registry state is reachable
    // only by presenting one that is not: the palette reads refusal from the
    // registry rather than from the opener map.
    const groups = paletteGroups(WITH_UNCONNECTED, '', true, { gbd: () => {} }, enSeat)

    expect(groups).toHaveLength(1)
    expect(groups[0]?.group).toBe('feasibility')
    expect(groups[0]?.rows).toEqual([
      { id: 'gbd', disabled: false },
      // An opener for `mimic` would not help: a module the registry does not
      // connect refuses the click whatever else holds.
      { id: 'mimic', disabled: true },
    ])
  })

  it('drops a direction once no module of it matches the query', () => {
    expect(paletteGroups(WITH_UNCONNECTED, 'gbd', true, { gbd: () => {} }, enSeat))
      .toEqual([{ group: 'feasibility', rows: [{ id: 'gbd', disabled: false }] }])
    expect(paletteGroups(WITH_UNCONNECTED, 'nothing matches this', true, {}, enSeat)).toEqual([])
  })

  it('lists the shipped registry in four headed directions of two or three rows', () => {
    const groups = paletteGroups(TAOLU_MODULES, '', true, { gbd: () => {}, qa: () => {}, bibliometrics: () => {} }, enSeat)

    expect(groups.map(entry => [entry.group, entry.rows.length]))
      .toEqual([['feasibility', 3], ['evidence', 2], ['real-world', 2], ['mechanism', 2]])
    expect(groups.flatMap(entry => entry.rows)).toHaveLength(TAOLU_MODULES.length)
  })

  it('renders an unconnected module as an inert row in the same vocabulary', async () => {
    vi.resetModules()
    vi.doMock('../src/client/modules.ts', async () => ({
      ...await vi.importActual<typeof import('../src/client/modules.ts')>('../src/client/modules.ts'),
      TAOLU_MODULES: WITH_UNCONNECTED,
    }))
    try {
      const { ModulePicker: Picker } = await import('../src/client/ModulePicker.tsx')
      render(
        <Picker
          open
          openers={{ gbd: () => {} }}
          hasSession
          triggerRef={{ current: null }}
          onClose={() => {}}
          onOpen={() => {}}
          t={enSeat}
        />,
      )

      // Neither the dot nor its word changes: an unconnected module states
      // itself in the same availability vocabulary wherever it is listed.
      expect(row('MIMIC feasibility').getAttribute('aria-disabled')).toBe('true')
      expect(textOf(row('MIMIC feasibility'))).toContain(en['module.availability.notConnected'])
      expect(textOf(row('GBD feasibility'))).toContain(en['module.availability.connected'])
    } finally {
      cleanup()
    }
  })

  it('refuses to render an entry when the registry declares no default module', async () => {
    vi.resetModules()
    vi.doMock('../src/client/modules.ts', async () => ({
      ...await vi.importActual<typeof import('../src/client/modules.ts')>('../src/client/modules.ts'),
      TAOLU_MODULES: WITH_UNCONNECTED.filter(module => module.id !== 'gbd'),
    }))
    const { ModuleNavigator: Navigator } = await import('../src/client/ModuleNavigator.tsx')

    // React reports a render error through console.error on its way to the
    // caller; the assertion below reads the throw, so the report is swallowed
    // for exactly this case rather than left to noise the suite's output.
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      // A registry the foot cannot read a default page from is a broken
      // composition, not something to render as an entry naming nothing.
      expect(() => render(<Navigator {...navigatorProps()} />))
        .toThrow('ui-taolu-research: the module registry declares no gbd module')
    } finally {
      reported.mockRestore()
      cleanup()
    }
  })
})

describe('the palette copy', () => {
  it('names the four research directions and the entry card in both dictionaries', () => {
    expect(TAOLU_MODULE_GROUPS).toEqual(['feasibility', 'evidence', 'real-world', 'mechanism'])
    expect(GROUP_LABEL_KEYS).toEqual({
      feasibility: 'navigator.group.feasibility',
      evidence: 'navigator.group.evidence',
      'real-world': 'navigator.group.realWorld',
      mechanism: 'navigator.group.mechanism',
    })
    expect(zh['navigator.group.feasibility']).toBe('可行性核验')
    expect(zh['navigator.group.evidence']).toBe('证据与文献')
    expect(zh['navigator.group.realWorld']).toBe('真实世界数据')
    expect(zh['navigator.group.mechanism']).toBe('机制与因果')
    expect(zh['navigator.page']).toBe('工作页')
    expect(zh['navigator.change']).toBe('更换模块')
    // The removed grouping axis is gone from the dictionary, not left unread:
    // the palette groups by research direction, not by opener presence. The keys
    // are read off the shipped table rather than the key union, which no longer
    // carries them.
    const keys: readonly string[] = Object.keys(zh)
    expect(keys).not.toContain('navigator.group.openable')
    expect(keys).not.toContain('navigator.group.sessionOnly')
  })

  it('keeps the whole key hint in the dictionary, where the letters can be translated', () => {
    // `verify-client-ui-i18n` rejects a literal that contains letters, so `Esc`
    // and `⌘K` cannot be TSX text: both strings are dictionary entries.
    expect(zh['navigator.picker.keys']).toContain('Esc')
    expect(en['navigator.picker.keys']).toContain('Esc')
    expect(zh['navigator.picker.search.hint']).toBe('⌘K')
    expect(en['navigator.picker.search.hint']).toBe('⌘K')
  })

  it('names the modules and their availability in both dictionaries', () => {
    for (const module of TAOLU_MODULES) {
      expect(zh[MODULE_LABEL_KEYS[module.id]]).toBeTruthy()
      expect(en[MODULE_LABEL_KEYS[module.id]]).toBeTruthy()
      expect(zh[MODULE_DESCRIPTION_KEYS[module.id]]).toBeTruthy()
      expect(en[MODULE_DESCRIPTION_KEYS[module.id]]).toBeTruthy()
      expect(zh[AVAILABILITY_LABEL_KEYS[module.availability]]).toBeTruthy()
    }
  })
})
