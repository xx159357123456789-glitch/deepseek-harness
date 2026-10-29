// @vitest-environment jsdom
/**
 * The module command palette as a user sees it: where it renders, how the
 * twelve registry modules are grouped and described, which rows open a page, what the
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
import { ModulePicker, firstEnabled, focusReturnTarget, moveActive, nextFocusIndex, paletteGroups } from '../src/client/ModulePicker.tsx'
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
 * The foot entry's accessible name: the copy the trigger states, read through
 * the same dictionary it renders from.
 * @param dict - the dictionary the entry renders under.
 * @returns the entry's accessible name.
 */
function triggerName(dict: Record<string, string>): string {
  return dict['navigator.chip.aria']!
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

/**
 * The Session seats the composer tool row supplies to its occupants. The chip
 * reads none of them — it is a neutral selector for the palette — so these
 * stand in for the Session the seat renders under.
 */
const useSession = (() => undefined) as unknown as ModuleNavigatorProps['useSession']
const sessionId = SESSION_ID
const useProjection = (() => undefined) as unknown as ModuleNavigatorProps['useProjection']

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
 * The composer chip's props: every opener injected, a current Session, and one seat.
 * @param overrides - the prop overrides one case needs.
 * @returns the composed chip props.
 */
function navigatorProps(overrides: Partial<ModuleNavigatorProps> = {}): ModuleNavigatorProps {
  return {
    onOpenGbd: vi.fn(),
    onOpenQa: vi.fn(),
    onOpenPhenotype: vi.fn(),
    onOpenLit: vi.fn(),
    onOpenScheme: vi.fn(),
    onOpenGeo: vi.fn(),
    onOpenCohortDictionary: vi.fn(),
    onOpenNhanes: vi.fn(),
    onOpenMimic: vi.fn(),
    onOpenFaers: vi.fn(),
    onOpenMr: vi.fn(),
    onOpenNetworkPharmacology: vi.fn(),
    t: enSeat,
    useSession,
    sessionId,
    useProjection,
    useSessions: sessionsHook(sessionList(SESSION_ID)),
    usePanelInfo,
    useResource,
    useSessionPendingInteraction,
    useWorkspaces,
    ...overrides,
  } as ModuleNavigatorProps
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

/**
 * Wait for the frame the focus return is repeated on.
 *
 * The restore's first pass runs in the layout phase of the commit that removes
 * the dialog — a jsdom case therefore reads the focused element right after the
 * event — and this waits for the second pass, which must leave an already
 * restored focus alone. Both prove the effect's wiring, not a browser's focus
 * behaviour; that is measured in the running application.
 */
async function settleFocus(): Promise<void> {
  await new Promise<void>((resolve) => { requestAnimationFrame(() => { resolve() }) })
  await new Promise<void>((resolve) => { requestAnimationFrame(() => { resolve() }) })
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

  it('lists every registry module in two columns under the four registry groups', () => {
    openPalette()

    expect(screen.getByText(en['navigator.picker.subtitle'])).toBeTruthy()
    expect(screen.getByRole('listbox', { name: en['navigator.picker'] })).toBeTruthy()
    // Twelve modules, each listed exactly once.
    expect(screen.getAllByRole('option')).toHaveLength(TAOLU_MODULES.length)
    // Four groups, in the registry's own order, each heading its own rows.
    expect(groups().map(group => group[0])).toEqual(TAOLU_MODULE_GROUPS.map(group => en[GROUP_LABEL_KEYS[group]]))
    expect(groups()).toEqual([
      ['Clinical', 'GBD Database', 'MIMIC feasibility', 'FAERS signals', 'Cohort dictionaries', 'NHANES dictionary'],
      ['Omics', 'Network pharmacology', 'GEO data', 'Mendelian randomization'],
      ['Scheme', 'Scheme answers', 'Phenotype recommendation', 'Scheme design'],
      ['Other', 'Bibliometrics'],
    ])
    // Two columns per group.
    expect(pickerCss).toMatch(/grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/)
  })

  it('states each row as a name, a one-line description, and a state badge', () => {
    openPalette()

    const gbd = row('GBD Database')
    const lines = [...gbd.querySelectorAll('span')].map(node => textOf(node))
    expect(lines).toContain('GBD Database')
    expect(lines).toContain(en['module.gbd.desc'])
    // The badge carries the dot's word as well as the dot.
    expect(lines).toContain(en['module.availability.connected'])
    expect(gbd.querySelector('svg')).not.toBeNull()
    // The scope box is the row's own decision, beside the row that opens a page.
    expect(gbd.querySelector('input[type="checkbox"]')).not.toBeNull()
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
    const onOpenPhenotype = vi.fn()
    const onOpenLit = vi.fn()
    const onOpenScheme = vi.fn()
    const onOpenGeo = vi.fn()
    const onOpenCohortDictionary = vi.fn()
    render(<ModuleNavigator {...navigatorProps({
      onOpenGbd, onOpenQa, onOpenPhenotype, onOpenLit, onOpenScheme, onOpenGeo, onOpenCohortDictionary,
    })} />)

    fireEvent.click(trigger())
    fireEvent.click(row('GBD Database'))
    expect(onOpenGbd).toHaveBeenCalledExactlyOnceWith()
    expect(onOpenQa).not.toHaveBeenCalled()
    expect(onOpenPhenotype).not.toHaveBeenCalled()
    expect(onOpenLit).not.toHaveBeenCalled()
    expect(onOpenScheme).not.toHaveBeenCalled()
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

    // The scheme-design page is this workbench's own, so its row opens it
    // through the verb injected for it rather than through a Host capability.
    fireEvent.click(trigger())
    fireEvent.click(row('Scheme design'))
    expect(onOpenScheme).toHaveBeenCalledExactlyOnceWith()
    expect(onOpenGbd).toHaveBeenCalledOnce()
    expect(onOpenQa).toHaveBeenCalledOnce()
    expect(onOpenLit).toHaveBeenCalledOnce()

    // The GEO data and cohort-dictionary pages read their tools' projections,
    // so their rows open them through the same injected verbs.
    fireEvent.click(trigger())
    fireEvent.click(row('GEO data'))
    expect(onOpenGeo).toHaveBeenCalledExactlyOnceWith()
    expect(onOpenScheme).toHaveBeenCalledOnce()

    fireEvent.click(trigger())
    fireEvent.click(row('Cohort dictionaries'))
    expect(onOpenCohortDictionary).toHaveBeenCalledExactlyOnceWith()
    expect(onOpenGeo).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('opens every module, because every one of them owns a page', () => {
    const onOpenGeo = vi.fn()
    const onOpenCohortDictionary = vi.fn()
    render(<ModuleNavigator {...navigatorProps({ onOpenGeo, onOpenCohortDictionary })} />)
    fireEvent.click(trigger())

    // REQ-W3-005 shares the research modules with every entry, and the shipped
    // composition injects one verb per page, so no registry row refuses the click.
    for (const name of ['Network pharmacology', 'MIMIC feasibility', 'FAERS signals', 'Mendelian randomization']) {
      expect(row(name).getAttribute('aria-disabled')).toBe('false')
    }
    fireEvent.click(row('MIMIC feasibility'))
    // The chosen page opens through its own verb, so the two verbs this case
    // spies on stay untouched, and the palette dismisses.
    expect(onOpenGeo).not.toHaveBeenCalled()
    expect(onOpenCohortDictionary).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(trigger())
    for (const name of ['GBD Database', 'Scheme answers', 'Bibliometrics', 'Scheme design', 'GEO data', 'Cohort dictionaries']) {
      expect(row(name).getAttribute('aria-disabled')).toBe('false')
    }
  })

  it('lists every module and refuses only a row this composition injects no opener for', () => {
    // The chip renders only inside a Session-scoped seat, so a row's refusal is
    // the opener map's fact alone; what this suite holds is that a refused row
    // stays listed and states its refusal.
    render(
      <ModulePicker
        open
        openers={{
          gbd: () => {},
          qa: () => {},
          bibliometrics: () => {},
          'scheme-design': () => {},
          geo: () => {},
          'cohort-dictionary': () => {},
          nhanes: () => {},
        }}
        checked={TAOLU_MODULES.map(module => module.id)}
        disabled={false}
        pending={false}
        onToggle={() => {}}
        triggerRef={{ current: null }}
        onClose={() => {}}
        onOpen={() => {}}
        t={enSeat}
      />,
    )

    expect(screen.getAllByRole('option')).toHaveLength(TAOLU_MODULES.length)
    for (const name of ['GBD Database', 'Scheme answers', 'Bibliometrics', 'Scheme design', 'GEO data', 'Cohort dictionaries', 'NHANES dictionary']) {
      expect(row(name).getAttribute('aria-disabled')).toBe('false')
    }
    for (const name of ['MIMIC feasibility', 'Network pharmacology', 'FAERS signals', 'Mendelian randomization']) {
      expect(row(name).getAttribute('aria-disabled')).toBe('true')
    }
    fireEvent.click(row('MIMIC feasibility'))
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('dismisses on Escape and on a mask click, returning focus to the trigger', async () => {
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
    // it unmounted, and the layout pass has already returned it.
    expect(document.activeElement).toBe(trigger())
    await settleFocus()
    expect(document.activeElement).toBe(trigger())

    fireEvent.click(trigger())
    expect(document.activeElement).toBe(search())
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger())
    await settleFocus()
    expect(document.activeElement).toBe(trigger())

    fireEvent.click(trigger())
    expect(document.activeElement).toBe(search())
    // The mask is the layer outside the dialog: a click on it dismisses.
    fireEvent.click(dialog().parentElement?.firstElementChild as Element)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger())
    await settleFocus()
    expect(document.activeElement).toBe(trigger())
  })

  it('leaves a focus the user already moved alone when the palette closes', async () => {
    // The restore takes an unclaimed focus only, so a user who moved on between
    // the close and the frame keeps what they chose.
    const outside = document.createElement('button')
    outside.textContent = 'outside'
    document.body.append(outside)

    render(<ModuleNavigator {...navigatorProps()} />)
    fireEvent.click(trigger())
    fireEvent.keyDown(search(), { key: 'Escape' })
    outside.focus()
    await settleFocus()

    expect(document.activeElement).toBe(outside)
    expect(focusReturnTarget(outside, trigger())).toBeNull()
    outside.remove()
  })

  it('moves the active row with the arrow keys, wrapping at both ends', () => {
    openPalette()

    // The palette opens on the first openable row.
    expect(activeDescendant()).toBe('taolu-module-option-gbd')
    expect(row('GBD Database').getAttribute('aria-selected')).toBe('true')

    // ↓ from the default module lands on the next openable row of its own
    // direction; every registry row is openable, so the walk visits each in turn.
    fireEvent.keyDown(search(), { key: 'ArrowDown' })
    expect(activeDescendant()).toBe('taolu-module-option-mimic')
    expect(row('MIMIC feasibility').getAttribute('aria-selected')).toBe('true')
    expect(row('MIMIC feasibility').getAttribute('aria-disabled')).toBe('false')
    // The misc group is last, so ↑ wraps onto the bibliometrics row it holds.
    expect(row('Bibliometrics').getAttribute('aria-disabled')).toBe('false')
    // Exactly one row is active at a time.
    expect(screen.getAllByRole('option').filter(option => option.getAttribute('aria-selected') === 'true'))
      .toHaveLength(1)

    fireEvent.keyDown(search(), { key: 'ArrowDown' })
    expect(activeDescendant()).toBe('taolu-module-option-faers')
    fireEvent.keyDown(search(), { key: 'ArrowDown' })
    expect(activeDescendant()).toBe('taolu-module-option-cohort-dictionary')
    fireEvent.keyDown(search(), { key: 'ArrowDown' })
    expect(activeDescendant()).toBe('taolu-module-option-nhanes')
    fireEvent.keyDown(search(), { key: 'ArrowDown' })
    expect(activeDescendant()).toBe('taolu-module-option-network-pharmacology')
    fireEvent.keyDown(search(), { key: 'ArrowUp' })
    expect(activeDescendant()).toBe('taolu-module-option-nhanes')
    fireEvent.keyDown(search(), { key: 'ArrowUp' })
    expect(activeDescendant()).toBe('taolu-module-option-cohort-dictionary')
    fireEvent.keyDown(search(), { key: 'ArrowUp' })
    expect(activeDescendant()).toBe('taolu-module-option-faers')
    // ↑ from the first openable row wraps to the last one, and back again.
    fireEvent.keyDown(search(), { key: 'ArrowUp' })
    expect(activeDescendant()).toBe('taolu-module-option-mimic')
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

    // Every module is reachable, in palette row order, and no other row ever
    // becomes the active one.
    expect(walked).toEqual([
      'taolu-module-option-mimic',
      'taolu-module-option-faers',
      'taolu-module-option-cohort-dictionary',
      'taolu-module-option-nhanes',
      'taolu-module-option-network-pharmacology',
      'taolu-module-option-geo',
      'taolu-module-option-mr',
      'taolu-module-option-qa',
      'taolu-module-option-phenotype',
      'taolu-module-option-scheme-design',
      'taolu-module-option-bibliometrics',
      'taolu-module-option-gbd',
    ])
  })

  it('opens the active row on Enter and leaves a refused one alone', () => {
    // A composition that injects one verb: only its row opens, and every other
    // row keeps its refusal, which is the state this case drives.
    const onOpen = vi.fn()
    render(
      <ModulePicker
        open
        openers={{ gbd: () => onOpen('gbd') }}
        checked={TAOLU_MODULES.map(module => module.id)}
        disabled={false}
        pending={false}
        onToggle={() => {}}
        triggerRef={{ current: null }}
        onClose={() => {}}
        onOpen={onOpen}
        t={enSeat}
      />,
    )

    fireEvent.keyDown(search(), { key: 'Enter' })
    expect(onOpen).toHaveBeenCalledExactlyOnceWith('gbd')

    // A pointer resting on a refused row takes the highlight off the openable
    // one, so ↵ has nothing to open.
    fireEvent.mouseMove(row('MIMIC feasibility'))
    expect(activeDescendant()).toBeNull()
    expect(row('MIMIC feasibility').getAttribute('aria-selected')).toBe('false')
    fireEvent.keyDown(search(), { key: 'Enter' })
    expect(onOpen).toHaveBeenCalledOnce()

    // ↵ on a row that does open a page opens it, whatever the pointer did.
    fireEvent.mouseMove(row('GBD Database'))
    expect(activeDescendant()).toBe('taolu-module-option-gbd')
    fireEvent.keyDown(search(), { key: 'Enter' })
    expect(onOpen).toHaveBeenCalledTimes(2)
  })

  it('keeps Tab inside the dialog, in both directions', () => {
    // The scope boxes are focusable while the projection carries a scope, which
    // is the state this case walks.
    openPalette({
      useProjection: ((key: string, selector?: (value: unknown) => unknown) => {
        const value = key === 'taoluModules' ? { modules: TAOLU_MODULES.map(module => module.id), pending: false } : undefined
        return selector === undefined ? value : selector(value)
      }) as unknown as ModuleNavigatorProps['useProjection'],
    })

    // The card is headless, so the search field and the ten scope boxes are its
    // focusable elements: both wrap directions walk them and never leave.
    const items = [...dialog().querySelectorAll<HTMLElement>('button, input')]
    const searchField = items[0] as HTMLElement
    const lastBox = items[items.length - 1] as HTMLElement
    expect(items).toHaveLength(1 + TAOLU_MODULES.length)
    expect(document.activeElement).toBe(searchField)

    // Forwards walks into the boxes, and backwards off the field enters them at
    // the far end.
    fireEvent.keyDown(searchField, { key: 'Tab' })
    expect(document.activeElement).toBe(items[1])
    fireEvent.keyDown(items[1] as HTMLElement, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(searchField)
    fireEvent.keyDown(searchField, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(lastBox)
    fireEvent.keyDown(lastBox, { key: 'Tab' })
    expect(document.activeElement).toBe(searchField)
    // Only Tab is trapped.
    fireEvent.keyDown(searchField, { key: 'a' })
    expect(document.activeElement).toBe(searchField)
  })

  it('renders the palette in the Chinese dictionary', () => {
    render(<ModuleNavigator {...navigatorProps({ t: zhSeat })} />)
    fireEvent.click(trigger(zh))

    expect(dialog().getAttribute('aria-label')).toBe(zh['navigator.picker'])
    expect(screen.getByRole('listbox', { name: '研究模块' })).toBeTruthy()
    expect(screen.getByText('临床')).toBeTruthy()
    expect(screen.getByText('组学')).toBeTruthy()
    expect(screen.getByText('方案')).toBeTruthy()
    expect(screen.getByText('其他')).toBeTruthy()
    // The scheme group heads the page-only modules, whose names are longer
    // forms of related words.
    expect(screen.getByRole('group', { name: '方案' })).toBeTruthy()
    expect(row('方案设计').getAttribute('aria-disabled')).toBe('false')
    expect(row('表型推荐').getAttribute('aria-disabled')).toBe('false')
    expect(row('MIMIC 可行性').getAttribute('aria-disabled')).toBe('false')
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

describe('focusReturnTarget', () => {
  /** The card a restore would hand the focus back to. */
  const card = () => {
    const button = document.createElement('button')
    button.textContent = 'card'
    document.body.append(button)
    return button
  }

  it('takes a focus the dialog left unclaimed', () => {
    const trigger = card()
    // A removed dialog reports the body, and a window without one reports
    // nothing at all: both are unclaimed.
    expect(focusReturnTarget(document.body, trigger)).toBe(trigger)
    expect(focusReturnTarget(null, trigger)).toBe(trigger)
    trigger.remove()
  })

  it('leaves a claimed focus alone, including its own second visit', () => {
    const trigger = card()
    const other = card()
    expect(focusReturnTarget(other, trigger)).toBeNull()
    // The restore runs once; the card already holding the focus needs no work.
    expect(focusReturnTarget(trigger, trigger)).toBeNull()
    // A card that is gone with the palette has nowhere to put the focus.
    expect(focusReturnTarget(document.body, null)).toBeNull()
    trigger.remove()
    other.remove()
  })
})

describe('rowState', () => {
  /** A registry row the shipped registry does not carry: connected, with no page. */
  const unconnected: TaoluModule = { id: 'mimic', availability: 'not_connected', group: 'clinical' }

  it('refuses an unconnected module whatever else holds', () => {
    // A module the registry does not mark connected cannot be opened even where
    // an opener is injected for its id.
    expect(rowState(unconnected, () => {})).toEqual({ disabled: true })
  })

  it('opens a connected module exactly when an opener is injected', () => {
    const gbd = TAOLU_MODULES.filter(module => module.id === 'gbd')[0] as TaoluModule

    expect(rowState(gbd, undefined)).toEqual({ disabled: true })
    expect(rowState(gbd, () => {})).toEqual({ disabled: false })
  })
})

describe('the registry the foot reads', () => {
  /** A registry whose modules are all present, with one of them not connected. */
  const WITH_UNCONNECTED: readonly TaoluModule[] = [
    { id: 'gbd', availability: 'connected', group: 'clinical' },
    { id: 'mimic', availability: 'not_connected', group: 'clinical' },
  ]

  it('keeps an unconnected module in its direction as an inert row whatever else holds', () => {
    // Every shipped module is connected, so this registry state is reachable
    // only by presenting one that is not: the palette reads refusal from the
    // registry rather than from the opener map.
    const groups = paletteGroups(WITH_UNCONNECTED, '', { gbd: () => {} }, enSeat)

    expect(groups).toHaveLength(1)
    expect(groups[0]?.group).toBe('clinical')
    expect(groups[0]?.rows).toEqual([
      { id: 'gbd', disabled: false },
      // An opener for `mimic` would not help: a module the registry does not
      // connect refuses the click whatever else holds.
      { id: 'mimic', disabled: true },
    ])
  })

  it('drops a direction once no module of it matches the query', () => {
    expect(paletteGroups(WITH_UNCONNECTED, 'gbd', { gbd: () => {} }, enSeat))
      .toEqual([{ group: 'clinical', rows: [{ id: 'gbd', disabled: false }] }])
    expect(paletteGroups(WITH_UNCONNECTED, 'nothing matches this', {}, enSeat)).toEqual([])
  })

  it('lists the shipped registry in four headed groups of one to five rows', () => {
    const groups = paletteGroups(TAOLU_MODULES, '', {
      gbd: () => {},
      qa: () => {},
      phenotype: () => {},
      bibliometrics: () => {},
      'scheme-design': () => {},
      geo: () => {},
      'cohort-dictionary': () => {},
      nhanes: () => {},
    }, enSeat)

    expect(groups.map(entry => [entry.group, entry.rows.length]))
      .toEqual([['clinical', 5], ['omics', 3], ['scheme', 3], ['misc', 1]])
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
          checked={['gbd']}
          disabled={false}
          pending={false}
          onToggle={() => {}}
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
      expect(textOf(row('GBD Database'))).toContain(en['module.availability.connected'])
    } finally {
      cleanup()
    }
  })
})

describe('the palette copy', () => {
  it('names the four registry groups and the entry card in both dictionaries', () => {
    expect(TAOLU_MODULE_GROUPS).toEqual(['clinical', 'omics', 'scheme', 'misc'])
    expect(GROUP_LABEL_KEYS).toEqual({
      clinical: 'navigator.group.clinical',
      omics: 'navigator.group.omics',
      scheme: 'navigator.group.scheme',
      misc: 'navigator.group.misc',
    })
    expect(zh['navigator.group.clinical']).toBe('临床')
    expect(zh['navigator.group.omics']).toBe('组学')
    expect(zh['navigator.group.scheme']).toBe('方案')
    expect(zh['navigator.group.misc']).toBe('其他')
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
