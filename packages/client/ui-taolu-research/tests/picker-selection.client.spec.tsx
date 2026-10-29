// @vitest-environment jsdom
/**
 * The module palette's scope checkboxes as a user sees them: what the session's
 * selection is drawn as, what one click submits, and what the boxes refuse.
 *
 * The palette's grouping, search, empty state, keyboard walk, and focus model
 * are `module-picker.client.spec.tsx`; the chip they hang off is
 * `taolu-research-panel.client.spec.tsx`. This suite is the selection half, and
 * its last block drives the plugin body itself, because the command line a click
 * produces is claimed by the Host's parser and only the injected face decides
 * what reaches it.
 *
 * Props are fed directly — no render machinery — so each case is one piece of
 * real behavior.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SessionFace, SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { SidebarRightTabDefinition } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { TaoluModulesProjection } from '@deepseek-ai/dsh-taolu-module-selection'
import { ModuleNavigator, type ModuleNavigatorProps } from '../src/client/ModuleNavigator.tsx'
import { MODULE_LABEL_KEYS, TAOLU_MODULES } from '../src/client/modules.ts'
import { apply, inject } from '../src/client/index.ts'
import { en, zh } from '../src/client/locales.ts'
import { provideEntryDependencies } from './entry-dependencies.client.ts'

afterEach(cleanup)

const SESSION_ID = 'session-1' as SessionId

/** Every module this build lists, in navigator order. */
const ALL = TAOLU_MODULES.map(module => module.id)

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

/** A Session list state with a current Session. */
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

/** The Session seats the composer tool row supplies to its occupants. */
const useSession = (() => undefined) as unknown as ModuleNavigatorProps['useSession']

/**
 * The `useProjection` seat over the `taoluModules` key.
 *
 * The hook serves a finished whole value per key, so two reads of one unchanged
 * projection are one value even when the double builds a fresh object each
 * time. A double that handed out a new object per render would make every read
 * look like a frame landing, which is a state the shipped hook never produces.
 * @param read - reads the value the key carries at render time.
 * @returns the selector hook the props share declares.
 */
function projectionHook(
  read: () => TaoluModulesProjection | undefined,
): ModuleNavigatorProps['useProjection'] {
  let served: TaoluModulesProjection | undefined
  return ((key: string, selector?: (value: unknown) => unknown) => {
    if (key === 'taoluModules') served = read()
    const value = key === 'taoluModules' ? served : undefined
    return selector === undefined ? value : selector(value)
  }) as unknown as ModuleNavigatorProps['useProjection']
}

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

/** The link between the registry's module ids and the dictionary names they render. */
const MODULE_NAMES: Readonly<Record<string, string>> = Object.fromEntries(
  TAOLU_MODULES.map(module => [module.id, en[MODULE_LABEL_KEYS[module.id]]!]),
)

/**
 * One module's scope checkbox, by the accessible name it states.
 * @param id - the module id.
 * @returns the checkbox element.
 */
function boxOf(id: string): HTMLInputElement {
  return screen.getByRole('checkbox', { name: new RegExp(`^${MODULE_NAMES[id]}:`) }) as HTMLInputElement
}

/** One module's row, by the module it names. */
function row(name: string): HTMLElement {
  return screen.getByRole('option', { name: new RegExp(`^${name}`) })
}

/** The chip's one trigger, named by the copy it renders. */
function trigger(): HTMLButtonElement {
  return screen.getByRole('button', { name: en['navigator.chip.aria']! }) as HTMLButtonElement
}

/** The line the footer states the scope with. */
function scopeLine(): string {
  return document.querySelector('[aria-live="polite"]')?.textContent ?? ''
}

/**
 * The chip's props: every opener injected, the scope under test, and one seat.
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
    setModules: vi.fn(),
    t: enSeat,
    useSession,
    sessionId: SESSION_ID,
    useProjection: projectionHook(() => undefined),
    useSessions: sessionsHook(sessionList(SESSION_ID)),
    usePanelInfo,
    useResource,
    useSessionPendingInteraction,
    useWorkspaces,
    ...overrides,
  } as ModuleNavigatorProps
}

/** Open the palette from the chip. */
function openPalette(props: Partial<ModuleNavigatorProps> = {}): void {
  render(<ModuleNavigator {...navigatorProps(props)} />)
  fireEvent.click(trigger())
}

describe('the scope checkboxes', () => {
  it('lists every module checked while the projection is absent, and refuses a click', () => {
    const setModules = vi.fn()
    openPalette({ setModules })

    expect(screen.getAllByRole('checkbox')).toHaveLength(TAOLU_MODULES.length)
    for (const module of TAOLU_MODULES) {
      const control = boxOf(module.id)
      expect(control.disabled).toBe(true)
      // The capability is absent, so there is no Host value a click could
      // replace: every box is inert and the footer states why. jsdom leaves a
      // disabled box's `checked` short of its `defaultChecked`, so the drawn
      // selection is read off the attributes rather than off the property.
      expect(control.defaultChecked).toBe(true)
      expect(control.hasAttribute('checked')).toBe(true)
    }
    fireEvent.click(boxOf('gbd'))
    expect(setModules).not.toHaveBeenCalled()
    expect(scopeLine()).toBe(en['navigator.picker.select.absent'])
    // The box is not the row: a press on it never opens the module's page.
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('draws the projected selection and enables the boxes while the capability is present', () => {
    openPalette({ useProjection: projectionHook(() => ({ modules: ['gbd', 'geo'], pending: false })) })

    expect(boxOf('gbd').checked).toBe(true)
    expect(boxOf('geo').checked).toBe(true)
    expect(boxOf('mimic').checked).toBe(false)
    expect(boxOf('mimic').disabled).toBe(false)
    expect(scopeLine()).toBe('2 of 12 modules checked')
  })

  it('submits the whole replacement set on a click, in navigator order', () => {
    const setModules = vi.fn()
    openPalette({
      useProjection: projectionHook(() => ({ modules: ['gbd', 'geo'], pending: false })),
      setModules,
    })

    // Unchecking takes the module out of the set the Host is told about.
    fireEvent.click(boxOf('gbd'))
    expect(setModules).toHaveBeenCalledExactlyOnceWith('/modules geo')
    // The box states the click at once, before the Host has answered: the set
    // the next click replaces is the one on screen, not the Host's own.
    expect(boxOf('gbd').checked).toBe(false)
    expect(scopeLine()).toBe('1 of 12 modules checked')

    // Checking adds it where the registry lists it, not where it was clicked:
    // the grammar takes a set, and one set has one spelling.
    fireEvent.click(boxOf('mimic'))
    expect(setModules).toHaveBeenLastCalledWith('/modules geo,mimic')
    expect(setModules).toHaveBeenCalledTimes(2)
  })

  it('echoes the click before the Host answers, and keeps the palette open', () => {
    const onOpenGbd = vi.fn()
    const setModules = vi.fn()
    openPalette({
      useProjection: projectionHook(() => ({ modules: [...ALL], pending: false })),
      setModules,
      onOpenGbd,
    })

    fireEvent.click(boxOf('gbd'))
    // The box states the user's own gesture at once, and the row it sits in was
    // not the click's target: the palette stays open and no page opens.
    expect(boxOf('gbd').checked).toBe(false)
    expect(scopeLine()).toBe('11 of 12 modules checked')
    expect(onOpenGbd).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(trigger().getAttribute('aria-expanded')).toBe('true')
  })

  it('follows the Host once the submitted scope is recorded', () => {
    // The deployment's two values, each one object for as long as the Host holds
    // it: a projection key's value is stable between frames.
    const all: TaoluModulesProjection = { modules: [...ALL], pending: false }
    const withoutGbd: TaoluModulesProjection = { modules: ALL.filter(id => id !== 'gbd'), pending: false }
    const scope = { current: all }
    const setModules = vi.fn()
    const view = render(<ModuleNavigator {...navigatorProps({
      useProjection: projectionHook(() => scope.current),
      setModules,
    })} />)
    fireEvent.click(trigger())

    fireEvent.click(boxOf('gbd'))
    expect(setModules).toHaveBeenCalledExactlyOnceWith(`/modules ${withoutGbd.modules.join(',')}`)
    expect(scopeLine()).toBe('11 of 12 modules checked')

    // The Host records the submitted set and the projection moves: the echo has
    // nothing left to say, and the Host's value is what the boxes draw.
    scope.current = withoutGbd
    view.rerender(<ModuleNavigator {...navigatorProps({
      useProjection: projectionHook(() => scope.current),
      setModules,
    })} />)
    expect(boxOf('gbd').checked).toBe(false)
    expect(scopeLine()).toBe('11 of 12 modules checked')

    // A second click while the Host has not moved builds its set from what is on
    // screen, so the submission is the whole replaced scope rather than the
    // click's own id.
    fireEvent.click(boxOf('mimic'))
    expect(setModules).toHaveBeenLastCalledWith(
      `/modules ${withoutGbd.modules.filter(id => id !== 'mimic').join(',')}`,
    )
    expect(boxOf('mimic').checked).toBe(false)
    expect(scopeLine()).toBe('10 of 12 modules checked')

    // The Host answers with a scope of its own — this submission recorded, and a
    // module the user never touched dropped as well. The echo has nothing left
    // to say: the Host's scope is the one every box draws.
    scope.current = { modules: ALL.filter(id => id !== 'gbd' && id !== 'faers'), pending: false }
    view.rerender(<ModuleNavigator {...navigatorProps({
      useProjection: projectionHook(() => scope.current),
      setModules,
    })} />)
    expect(boxOf('mimic').checked).toBe(true)
    expect(boxOf('faers').checked).toBe(false)
    expect(scopeLine()).toBe('10 of 12 modules checked')
  })

  it('refuses every box while a submitted selection is in flight', () => {
    const setModules = vi.fn()
    openPalette({
      useProjection: projectionHook(() => ({ modules: [...ALL], pending: true })),
      setModules,
    })

    for (const module of TAOLU_MODULES) {
      const control = boxOf(module.id)
      expect(control.disabled).toBe(true)
      expect(control.getAttribute('title')).toBe(en['navigator.picker.select.pending'])
    }
    fireEvent.click(boxOf('gbd'))
    expect(setModules).not.toHaveBeenCalled()
  })

  it('keeps the row click opening the module page, with the box beside it', () => {
    const onOpenGbd = vi.fn()
    const setModules = vi.fn()
    openPalette({
      useProjection: projectionHook(() => ({ modules: [...ALL], pending: false })),
      setModules,
      onOpenGbd,
    })

    fireEvent.click(row('GBD Database'))
    expect(onOpenGbd).toHaveBeenCalledExactlyOnceWith()
    expect(setModules).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps Enter opening the active row while the boxes carry their own key', () => {
    const onOpenGbd = vi.fn()
    const setModules = vi.fn()
    openPalette({
      useProjection: projectionHook(() => ({ modules: [...ALL], pending: false })),
      setModules,
      onOpenGbd,
    })

    const search = screen.getByRole('combobox')
    fireEvent.keyDown(search, { key: 'Enter' })
    expect(onOpenGbd).toHaveBeenCalledExactlyOnceWith()
    expect(setModules).not.toHaveBeenCalled()
  })

  it('names every box in the Chinese dictionary too', () => {
    render(<ModuleNavigator {...navigatorProps({
      useProjection: projectionHook(() => ({ modules: [...ALL], pending: false })),
      t: zhSeat,
    })} />)
    fireEvent.click(screen.getByRole('button', { name: zh['navigator.chip.aria']! }))

    const control = screen.getByRole('checkbox', { name: /^GBD 数据库：/ }) as HTMLInputElement
    expect(control.checked).toBe(true)
    expect(scopeLine()).toBe('已勾选 12 / 共 12 个模块')
  })
})

const runtimes = new Set<SlotTestRuntime>()

afterEach(async () => {
  try {
    for (const runtime of runtimes) await runtime.dispose()
  } finally {
    runtimes.clear()
    cleanup()
  }
})

/**
 * Mount this package's browser half with the Session command channel stubbed,
 * so the line a click submits is read where it leaves the plugin.
 * @returns the bench handles each assertion reads.
 */
async function commandBench() {
  const runtime = await SlotTestRuntime.create()
  runtimes.add(runtime)
  const locale = new LocaleRuntime(runtime.ctx)
  locale.setLocale('en')
  // The Session's own command channel, stubbed at the face the plugin reaches.
  const command = vi.fn<SessionFace['command']>(() => Promise.resolve({ ok: true, value: { matched: true } }))
  await runtime.sessions.add({ id: SESSION_ID, session: { command } })
  const live = runtime.sessions.binding(SESSION_ID)
  await runtime.mount({
    inject: ['slots'],
    apply(ctx) {
      ctx.provide('locale', locale)
      ctx.slots.installLocale(locale)
      ctx.provide('sidebarRightTabs', { register: (_definition: SidebarRightTabDefinition) => () => {} } as never)
      ctx.provide('sidebarRight', { openTab: () => {} } as never)
      provideEntryDependencies(ctx)
    },
  })
  await runtime.declare({
    'sidebar.settings': { kind: 'single', scope: 'root' },
    'conversation.input.left': { kind: 'list', scope: 'session' },
    'sidebar.right.pane.tab': { kind: 'keyed', scope: 'session' },
    'tool.call.toolview': { kind: 'keyed', scope: 'session' },
  } as never)
  const fiber = await runtime.mount({ inject: [...inject], apply })
  return { runtime, fiber, command, live }
}

describe('the injected scope command path', () => {
  it('submits one command line on the owning Session, and nothing on a Session it cannot address', async () => {
    const b = await commandBench()
    expect(b.live).toBeDefined()
    const entry = b.runtime.slots.entries('conversation.input.left')[0]!
    const faceFor = (id: SessionId) => (entry.inject as unknown as (sessionId: SessionId) => {
      setModules: (line: string) => void
    })(id)

    faceFor(SESSION_ID).setModules('/modules gbd,geo')
    expect(b.command).toHaveBeenCalledExactlyOnceWith('/modules gbd,geo')

    // A Session the list has not addressed takes no command: the selection then
    // stays as the projection reports it rather than pretending to have moved.
    faceFor('session-2' as SessionId).setModules('/modules all')
    expect(b.command).toHaveBeenCalledExactlyOnceWith('/modules gbd,geo')

    await b.fiber.dispose()
  })
})
