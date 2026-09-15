// @vitest-environment jsdom
/**
 * The two workbench contributions as a user sees them: the sidebar-foot module
 * entry and the right panel's GBD page.
 *
 * Props are fed directly — no render machinery — so each case is one piece of
 * real behavior. The foot's own cases cover the entry card: what it names, what
 * it exposes to assistive technology, and the rail form. The palette it opens,
 * its grouping, search, empty state, and keyboard model are
 * `module-picker.client.spec.tsx`. The panel's cases cover the input surface and
 * the run block. Copy is asserted through the shipped dictionary, bound through
 * the real locale runtime.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SessionListState, SessionSnapshot } from '@deepseek-ai/dsh-api-session-controller/client'
import type { InputState } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { TaoluGbdPresentedRun, TaoluGbdProjection } from '@deepseek-ai/dsh-tool-gbd/types'
import { ModuleNavigator, type ModuleNavigatorProps } from '../src/client/ModuleNavigator.tsx'
import { TaoluResearchPanel, composerIsFree, type TaoluResearchPanelProps } from '../src/client/TaoluResearchPanel.tsx'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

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

const ZH_TRIGGER = triggerName(zh)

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
 * The `useSession` seat over one Session snapshot.
 * @param session - the snapshot to read.
 * @returns the selector hook the props share declares.
 */
function sessionHook(session: SessionSnapshot): TaoluResearchPanelProps['useSession'] {
  return ((selector: (value: SessionSnapshot) => unknown) => selector(session)) as unknown as TaoluResearchPanelProps['useSession']
}

/**
 * The `useInput` seat over one composer state.
 * @param input - the state to read.
 * @returns the selector hook the props share declares.
 */
function inputHook(input: InputState): TaoluResearchPanelProps['useInput'] {
  return ((selector: (value: InputState) => unknown) => selector(input)) as unknown as TaoluResearchPanelProps['useInput']
}

/** The `useProjection` seat over the `taoluGbd` key. */
function projectionHook(latest: TaoluGbdPresentedRun | null): TaoluResearchPanelProps['useProjection'] {
  return ((key: string, selector?: (value: unknown) => unknown) => {
    const value = key === 'taoluGbd' ? projection(latest) : undefined
    return selector === undefined ? value : selector(value)
  }) as unknown as TaoluResearchPanelProps['useProjection']
}

/**
 * The global seats other UI plugins merge into every slot component. Each fixture
 * carries them so a props object is the composed share the renderer hands over,
 * not a subset of it.
 */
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
const useConversation = ((selector: (value: unknown) => unknown) => selector({ views: { get: () => undefined }, activeTargets: new Set() })) as unknown as TaoluResearchPanelProps['useConversation']
const useChat = ((selector: (value: unknown) => unknown) => selector({ nodes: [], byId: {} })) as unknown as TaoluResearchPanelProps['useChat']
const useTrajectory = ((selector: (value: unknown) => unknown) => selector({ steps: [] })) as unknown as TaoluResearchPanelProps['useTrajectory']

/** The tab-information hook a tab body receives; this page no longer reads it. */
const useTabInfo = (() => ({})) as unknown as TaoluResearchPanelProps['useTabInfo']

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

/** The `disabled` state of one button, read off the element itself. */
function disabled(name: string): boolean {
  return (screen.getByRole('button', { name }) as HTMLButtonElement).disabled
}

/** The foot's one trigger. */
function trigger(dict: Record<string, string> = en): HTMLButtonElement {
  return screen.getByRole('button', { name: triggerName(dict) }) as HTMLButtonElement
}

describe('ModuleNavigator', () => {
  it('renders one card, not a button per registry module', () => {
    render(<ModuleNavigator {...navigatorProps()} />)

    // One control for nine modules: no grid, and no second control inside the
    // card — the palette opens from this button alone.
    expect(screen.getAllByRole('button')).toHaveLength(1)
    const entry = trigger()
    expect(entry.getAttribute('aria-haspopup')).toBe('dialog')
    expect(entry.getAttribute('aria-expanded')).toBe('false')
    expect(entry.querySelectorAll('button')).toHaveLength(0)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('names the default module with its availability and the module count', () => {
    render(<ModuleNavigator {...navigatorProps()} />)

    const entry = trigger()
    // The default module is a registry fact; the foot cannot read which page the
    // right column shows, so the entry never says "current".
    expect(entry.getAttribute('aria-label')).toBe('GBD feasibility (Connected). Change the research module')
    expect(entry.getAttribute('title')).toBe('Open GBD feasibility in the right panel')
    // The card states the label, the module, its state in a word, the count, and
    // the change affordance — all inside the one button.
    const text = entry.textContent ?? ''
    expect(text).toContain('Work page')
    expect(text).toContain('GBD feasibility')
    expect(text).toContain('Connected')
    expect(text).toContain('9 of 9 modules connected')
    expect(text).toContain('Change module')
  })

  it('opens the palette from the card and reports it as expanded', () => {
    render(<ModuleNavigator {...navigatorProps()} />)

    fireEvent.click(trigger())

    expect(trigger().getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('dialog')).toBeTruthy()
    // Clicking again closes it: the card is a toggle, not an opener only.
    fireEvent.click(trigger())
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger().getAttribute('aria-expanded')).toBe('false')
  })

  it('refuses every module while no Session is current', () => {
    const onOpenGbd = vi.fn()
    const onOpenQa = vi.fn()
    const onOpenLit = vi.fn()
    render(<ModuleNavigator {...navigatorProps({
      onOpenGbd,
      onOpenQa,
      onOpenLit,
      useSessions: sessionsHook(sessionList(undefined)),
    })} />)

    const entry = trigger()
    expect(entry.getAttribute('title')).toBe('Select a session before opening a research module')
    fireEvent.click(entry)
    // The palette still shows every module — it is the rows that refuse, so the
    // refusal is legible instead of silent.
    for (const name of ['GBD feasibility', 'Scheme answers', 'Bibliometrics', 'MIMIC feasibility']) {
      expect(screen.getByRole('option', { name: new RegExp(`^${name}`) }).getAttribute('aria-disabled')).toBe('true')
    }
    fireEvent.click(screen.getByRole('option', { name: /^GBD feasibility/ }))
    expect(onOpenGbd).not.toHaveBeenCalled()
    expect(onOpenQa).not.toHaveBeenCalled()
    expect(onOpenLit).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('draws the wide card with the default module name and state in full', () => {
    render(<ModuleNavigator {...navigatorProps({ t: zhSeat })} />)

    const entry = trigger(zh)
    // The 270px sidebar has room for the default module's name, its state, the
    // count, and the change affordance; the other eight names belong to the
    // palette behind it.
    expect(entry.textContent).toContain('GBD 可行性')
    expect(entry.textContent).toContain('已接入')
    expect(entry.textContent).toContain('工作页')
    expect(entry.textContent).toContain('更换模块')
    expect(entry.getAttribute('aria-label')).toBe(ZH_TRIGGER)
    expect(screen.queryByText('文献计量')).toBeNull()
  })

  it('draws the rail card as the glyph alone, with the same accessible name', () => {
    render(<ModuleNavigator {...navigatorProps({ wide: false, t: zhSeat })} />)

    const entry = trigger(zh)
    // The rail keeps the glyph and nothing else: no name, no state word, no
    // count, no change affordance, no dot.
    expect(entry.querySelectorAll('svg')).toHaveLength(1)
    expect(entry.textContent).toBe('')
    expect(entry.getAttribute('aria-label')).toBe(ZH_TRIGGER)
    fireEvent.click(entry)
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('states the default module as a default and offers no control over a run scope', () => {
    render(<ModuleNavigator {...navigatorProps({ t: zhSeat })} />)

    // The entry names the default module; it never labels itself as this run's
    // scope, and nothing here can change a run's scope.
    expect(screen.queryByText(/本轮/)).toBeNull()
    expect(screen.queryByRole('button', { name: '调整范围' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Adjust scope' })).toBeNull()
  })

  it('renders localized copy and states a connected availability in text', () => {
    render(<ModuleNavigator {...navigatorProps({ t: zhSeat })} />)

    // Every module is connected in this increment, and the card states it in a
    // word beside the dot rather than in colour alone.
    expect(screen.getByText('已接入')).toBeTruthy()
    expect(screen.queryByText('未接入')).toBeNull()
  })
})

/** A projected run at one durable status. */
function run(overrides: Partial<TaoluGbdPresentedRun> = {}): TaoluGbdPresentedRun {
  return {
    callId: 'call-1',
    input: { diseaseOrTopic: 'hypertension' },
    status: 'completed',
    startedAt: 1,
    readingScope: 'titles-abstracts',
    ...overrides,
  }
}

function projection(latest: TaoluGbdPresentedRun | null): TaoluGbdProjection {
  return {
    tool: 'taolu_gbd_feasibility',
    metaVersion: 1,
    latest,
    pending: latest?.status === 'running' ? 1 : 0,
    settled: latest === null ? 0 : 1,
  }
}

/** An idle, empty composer. */
const FREE_INPUT: InputState = {
  draft: '',
  attachmentIds: [],
  draftRev: 0,
  phase: 'plain',
  occurrences: [],
  queue: [],
}

/** One browser-owned attachment id, for the refusal cases. */
const ATTACHMENT = 'draft-1' as InputState['attachmentIds'][number]

/**
 * The `useSession` / `useInput` / `useProjection` standard seats over fixed values.
 * @param snapshot - Session lifecycle overrides.
 * @param input - the composer state the panel reads.
 * @param latest - the projected run, or `null` before any call.
 * @param overrides - remaining prop overrides.
 * @returns the composed page props.
 */
function panelProps(
  snapshot: Partial<SessionSnapshot> = {},
  input: InputState = FREE_INPUT,
  latest: TaoluGbdPresentedRun | null = null,
  overrides: Partial<TaoluResearchPanelProps> = {},
): TaoluResearchPanelProps {
  const session = {
    sessionId: SESSION_ID,
    queue: [],
    pendingSubmissions: [],
    running: true,
    subagent: null,
    removed: false,
    openState: 'open',
    openError: null,
    hasMore: false,
    loadingOlder: false,
    promptError: null,
    blank: false,
    lastAgentError: null,
    promptAttempted: false,
    awaitingFirstTurn: false,
    ...snapshot,
  } satisfies SessionSnapshot
  return {
    sessionId: SESSION_ID,
    useSession: sessionHook(session),
    useInput: inputHook(input),
    useProjection: projectionHook(latest),
    useSessions: sessionsHook(sessionList(SESSION_ID)),
    useTabInfo,
    usePanelInfo,
    useResource,
    useSessionPendingInteraction,
    useWorkspaces,
    useConversation,
    useChat,
    useTrajectory,
    inputActions: { setDraft: vi.fn(), submit: vi.fn() } as unknown as TaoluResearchPanelProps['inputActions'],
    t: enSeat,
    ...overrides,
  }
}

/** The composer actions of one bench, recorded for call assertions. */
function actions() {
  return {
    setDraft: vi.fn(),
    submit: vi.fn(),
  } as unknown as TaoluResearchPanelProps['inputActions']
}

const START = 'Use for the next check'
const TOPIC_FIELD = 'Disease or research topic for the next GBD check'

describe('TaoluResearchPanel', () => {
  it('opens on the input surface with the input-only modules absent', () => {
    render(<TaoluResearchPanel {...panelProps()} />)

    expect(screen.getByRole('region', { name: 'Research module workspace' })).toBeTruthy()
    expect(screen.getByText('GBD feasibility check')).toBeTruthy()
    // The module tag row is gone: which page the column shows is the
    // navigator's decision, and the tags were state that took no click.
    expect(screen.queryByRole('tablist')).toBeNull()
    expect(screen.queryByRole('tab')).toBeNull()
  })

  it('states every read-only control of the check with its configured value', () => {
    render(<TaoluResearchPanel {...panelProps()} />)

    expect(screen.getByText('GBD feasibility check')).toBeTruthy()
    expect(screen.getByText(/Check research feasibility quickly/)).toBeTruthy()
    // Search language: an inert control stating the deployment's detection.
    const language = screen.getByRole('combobox', { name: 'Search language' }) as HTMLSelectElement
    expect(language.disabled).toBe(true)
    expect(language.selectedOptions[0]?.textContent).toBe('Chinese and English detected automatically')
    // Check path: both routes, checked and read-only.
    const boxes = screen.getAllByRole('checkbox') as HTMLInputElement[]
    expect(boxes.map(box => box.checked)).toEqual([true, true])
    expect(boxes.map(box => box.getAttribute('aria-readonly'))).toEqual(['true', 'true'])
    expect(screen.getByText('GBD classification table')).toBeTruthy()
    expect(screen.getByText('PubMed literature check')).toBeTruthy()
    // Literature read: the configured bound, never a wider claim.
    expect(screen.getByText('Literature read')).toBeTruthy()
    expect(screen.getByText('Reads the first 2 abstracts')).toBeTruthy()
    expect(screen.queryByText(/first 5/)).toBeNull()
  })

  it('pairs the topic with the search language and states what each check path does', () => {
    render(<TaoluResearchPanel {...panelProps()} />)

    // The two submitted parameters share one row: the topic's own field and the
    // language field are siblings, in that order.
    const topic = screen.getByRole('textbox', { name: TOPIC_FIELD })
    const language = screen.getByRole('combobox', { name: 'Search language' })
    const row = topic.closest('label')?.parentElement
    expect(row).not.toBeNull()
    expect(row?.children).toHaveLength(2)
    expect(row?.children[0]?.contains(topic)).toBe(true)
    expect(row?.children[1]?.contains(language)).toBe(true)

    // Each route states the check it performs, not only its name.
    expect(screen.getByText('Confirms how GBD indexes the disease')).toBeTruthy()
    expect(screen.getByText('Searches the literature for the supporting evidence')).toBeTruthy()

    // The read range is a configured bound stated in a field, not prose.
    const scope = screen.getByRole('combobox', { name: 'Literature read' }) as HTMLSelectElement
    expect(scope.disabled).toBe(true)
    expect(scope.selectedOptions[0]?.textContent).toBe('Reads the first 2 abstracts')

    // The submit verb carries the search glyph beside its text.
    const start = screen.getByRole('button', { name: START })
    expect(start.querySelector('svg')).not.toBeNull()
  })

  it('keeps the multi-dimensional indicators on one locked row', () => {
    render(<TaoluResearchPanel {...panelProps()} />)

    expect(screen.getByText('Full indicator analysis (region/year/age/incidence/mortality/DALYs)')).toBeTruthy()
    expect(screen.getByText('Data source not connected')).toBeTruthy()
    const locked = screen.getByText('Full indicator analysis (region/year/age/incidence/mortality/DALYs)').closest('p') as HTMLElement
    expect(locked.getAttribute('aria-disabled')).toBe('true')
    expect(locked.querySelectorAll('input')).toHaveLength(0)
    expect(screen.queryByRole('spinbutton')).toBeNull()
  })

  it('submits the topic on Enter as the field promises', () => {
    const input = actions()
    render(<TaoluResearchPanel {...panelProps({}, FREE_INPUT, null, { inputActions: input })} />)

    const field = screen.getByRole('textbox', { name: TOPIC_FIELD })
    fireEvent.change(field, { target: { value: 'asthma' } })
    // Any other key is typing, not submitting.
    fireEvent.keyDown(field, { key: 'a' })
    expect(input.submit).not.toHaveBeenCalled()

    fireEvent.keyDown(field, { key: 'Enter' })
    expect(input.setDraft).toHaveBeenCalledExactlyOnceWith('asthma')
    expect(input.submit).toHaveBeenCalledOnce()
  })

  it('refuses the Enter path while the composer holds the user draft', () => {
    const input = actions()
    render(<TaoluResearchPanel {...panelProps({}, { ...FREE_INPUT, draft: 'half a thought' }, null, { inputActions: input })} />)

    fireEvent.change(screen.getByRole('textbox', { name: TOPIC_FIELD }), { target: { value: 'asthma' } })
    fireEvent.keyDown(screen.getByRole('textbox', { name: TOPIC_FIELD }), { key: 'Enter' })

    expect(input.setDraft).not.toHaveBeenCalled()
    expect(input.submit).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toBeTruthy()
  })

  it('submits the trimmed topic through the Session composer when the composer is free', () => {
    const input = actions()
    render(<TaoluResearchPanel {...panelProps({}, FREE_INPUT, null, { inputActions: input })} />)

    fireEvent.change(screen.getByRole('textbox', { name: TOPIC_FIELD }), {
      target: { value: '  type 2 diabetes  ' },
    })
    fireEvent.click(screen.getByRole('button', { name: START }))

    expect(input.setDraft).toHaveBeenCalledExactlyOnceWith('type 2 diabetes')
    expect(input.submit).toHaveBeenCalledOnce()
  })

  it('refuses an empty topic without touching the composer', () => {
    const input = actions()
    render(<TaoluResearchPanel {...panelProps({}, FREE_INPUT, null, { inputActions: input })} />)

    fireEvent.click(screen.getByRole('button', { name: START }))

    expect(input.setDraft).not.toHaveBeenCalled()
    expect(input.submit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Enter a disease or research topic first.')
  })

  it('never overwrites a draft the user is still writing', () => {
    const inputActions = actions()
    render(<TaoluResearchPanel {...panelProps({}, { ...FREE_INPUT, draft: 'half a thought' }, null, { inputActions })} />)

    fireEvent.change(screen.getByRole('textbox', { name: TOPIC_FIELD }), { target: { value: 'hypertension' } })
    fireEvent.click(screen.getByRole('button', { name: START }))

    expect(disabled(START)).toBe(true)
    expect(inputActions.setDraft).not.toHaveBeenCalled()
    expect(inputActions.submit).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent)
      .toBe('The conversation composer already holds a draft or attachments, and this panel will not overwrite it. Clear the composer first, or send from there.')
  })

  it('never overwrites pending attachments', () => {
    const inputActions = actions()
    render(<TaoluResearchPanel {...panelProps({}, { ...FREE_INPUT, attachmentIds: [ATTACHMENT] }, null, { inputActions })} />)

    fireEvent.click(screen.getByRole('button', { name: START }))

    expect(disabled(START)).toBe(true)
    expect(inputActions.setDraft).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toBeTruthy()
  })

  it('never interrupts a submission already in flight', () => {
    const inputActions = actions()
    render(<TaoluResearchPanel {...panelProps({}, { ...FREE_INPUT, phase: 'submitting' }, null, { inputActions })} />)

    fireEvent.click(screen.getByRole('button', { name: START }))

    expect(disabled(START)).toBe(true)
    expect(inputActions.setDraft).not.toHaveBeenCalled()
    expect(inputActions.submit).not.toHaveBeenCalled()
  })

  it('presents no run reading of its own: no conclusion, limits, evidence, or artifacts', () => {
    const row = run({
      status: 'completed',
      conclusion: 'The table holds this label.',
      limitations: ['Only one workbook was read.'],
      sources: [{
        workbook: 'gbd.xlsx',
        workbookModifiedAt: '2026-09-01T00:00:00.000Z',
        sheet: 'Sheet1',
        rowNumber: 42,
        label: 'Type 2 diabetes',
        matchedField: 'nameEn',
        matchType: 'exact',
        cells: [{ column: 'B', value: 'E11' }],
      }],
    })
    render(<TaoluResearchPanel {...panelProps({}, FREE_INPUT, row)} />)

    // The record lives in the conversation's result card, so the column states
    // the run and nothing the card owns.
    for (const text of ['Stage conclusion', 'Limitations', 'Evidence sources', 'Query record', 'Artifacts']) {
      expect(screen.queryByText(text)).toBeNull()
    }
    expect(screen.queryByText('The table holds this label.')).toBeNull()
    expect(screen.queryByText('Only one workbook was read.')).toBeNull()
    expect(screen.queryByText('E11')).toBeNull()
  })

  it('states that no run has happened yet before any call', () => {
    render(<TaoluResearchPanel {...panelProps()} />)

    expect(screen.getByRole('region', { name: 'Run status' })).toBeTruthy()
    expect(screen.getByText('Last run')).toBeTruthy()
    expect(screen.getByText('No GBD run yet')).toBeTruthy()
    expect(screen.getByText(/affect the next run only/)).toBeTruthy()
    expect(screen.getByText(/appears as a card in the conversation/)).toBeTruthy()
  })

  it('shows the in-flight run while a check is running', () => {
    render(<TaoluResearchPanel {...panelProps({ running: true }, FREE_INPUT, run({ status: 'running' }))} />)

    expect(screen.getByText('Run in progress')).toBeTruthy()
    expect(screen.getByText('Running')).toBeTruthy()
    expect(screen.getByText('Checked topic: hypertension')).toBeTruthy()
    expect(screen.getByText('This run has not returned a result yet.')).toBeTruthy()
  })

  it('reads a pending run as interrupted once the Session stopped', () => {
    render(<TaoluResearchPanel {...panelProps({ running: false }, FREE_INPUT, run({ status: 'running' }))} />)

    expect(screen.getByText('Last run')).toBeTruthy()
    expect(screen.getByText('Interrupted')).toBeTruthy()
    expect(screen.getByText(/Interrupted is not completed/)).toBeTruthy()
  })

  it('states the settled statuses with their own meaning and names no topic it cannot read', () => {
    render(<TaoluResearchPanel {...panelProps({}, FREE_INPUT, run({ status: 'cancelled' }))} />)
    expect(screen.getByText('Cancelled')).toBeTruthy()
    expect(screen.getByText(/The caller aborted this run/)).toBeTruthy()

    cleanup()
    render(<TaoluResearchPanel {...panelProps({}, FREE_INPUT, run({ status: 'completed' }))} />)
    expect(screen.getByText('Completed')).toBeTruthy()

    cleanup()
    render(<TaoluResearchPanel {...panelProps({}, FREE_INPUT, run({
      status: 'running',
      input: { diseaseOrTopic: '' },
    }))} />)
    expect(screen.getByText(/Topic unavailable/)).toBeTruthy()
  })

  it('offers no control that would jump to the record', () => {
    render(<TaoluResearchPanel {...panelProps({}, FREE_INPUT, run({ status: 'completed' }))} />)

    // The block states where the record lives; there is no seat for a jump, so
    // it renders no link and no extra button beside the submit verb.
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('renders the same states in the Chinese dictionary', () => {
    render(<TaoluResearchPanel {...panelProps({}, FREE_INPUT, null, { t: zhSeat })} />)

    expect(screen.getByText('尚无 GBD 运行')).toBeTruthy()
    expect(screen.getByText('最近一次运行')).toBeTruthy()
    expect(screen.getByText('完整指标分析（地区/年份/年龄/发病/死亡/DALYs）')).toBeTruthy()
    expect(screen.getByText('数据源尚未接入')).toBeTruthy()
    expect(screen.getByRole('button', { name: '用于下一次核验' })).toBeTruthy()
  })
})

describe('composerIsFree', () => {
  it('is free only for an empty, idle, attachment-free composer', () => {
    expect(composerIsFree(FREE_INPUT)).toBe(true)
    expect(composerIsFree(undefined)).toBe(false)
    expect(composerIsFree({ ...FREE_INPUT, draft: '   ' })).toBe(true)
    expect(composerIsFree({ ...FREE_INPUT, draft: 'x' })).toBe(false)
    expect(composerIsFree({ ...FREE_INPUT, phase: 'adjudicating' })).toBe(false)
    expect(composerIsFree({ ...FREE_INPUT, attachmentIds: [ATTACHMENT] })).toBe(false)
  })
})
