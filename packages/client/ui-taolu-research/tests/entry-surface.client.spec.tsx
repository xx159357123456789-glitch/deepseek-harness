// @vitest-environment jsdom
/**
 * The entry surface as a user sees it, and the one interaction fact it turns on.
 *
 * Props are fed directly — no render machinery — so each case is one piece of
 * real behavior: what the blocking surface offers, what it does while an
 * operation is in flight, what it says when the operation refuses, and how it
 * gives way to the 更换模式 trigger. The store is the shipped factory's own
 * instance, so the facts that decide gate-versus-trigger are the shipped ones.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots'
import { EntryRoot, type EntryRootProps } from '../src/client/entry/EntryRoot.tsx'
import { createEntryChoiceStore } from '../src/client/entry/store.ts'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

const SESSION_ID = 'session-1' as SessionId

/**
 * A Session list state with the given current Session.
 * @param current - current Session, or undefined for none.
 * @returns the list state the standard hook reads.
 */
function sessionList(current: SessionId | undefined): SessionListState {
  return {
    ids: current === undefined ? [] : [current],
    byId: current === undefined
      ? {}
      : { [current]: { id: current, displayTitle: current, running: false, blank: true, updatedAt: 1 } },
    current,
    phase: 'ready',
    subagentsByParent: {},
    jobsBySession: {},
    currentAddress: undefined,
  } as unknown as SessionListState
}

/**
 * A Workspace list snapshot with the given number of registered Workspaces.
 * @param count - Workspaces to register.
 * @returns the snapshot the standard hook reads.
 */
function workspaceList(count: number): WorkspaceSnapshot {
  return {
    items: Array.from({ length: count }, (_, index) => ({
      workspaceId: `ws-${String(index)}`,
      path: `/proj-${String(index)}`,
      title: `proj-${String(index)}`,
      sessionIds: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })),
    archivedSessionIds: [],
    state: 'idle',
    phase: 'ready',
    error: null,
  } as unknown as WorkspaceSnapshot
}

/**
 * The namespace-bound `t` seat over one shipped dictionary.
 * @param dict - the dictionary to install as the active locale.
 * @returns the translate function the props share declares.
 */
function seat(dict: Record<string, string>): EntryRootProps['t'] {
  const ctx = new Context()
  const locale = new LocaleRuntime(ctx)
  locale.register('taoluResearch', 'en', dict)
  return locale.bind('taoluResearch') as EntryRootProps['t']
}

/** Composed props for one render, with the real store instance behind the store share. */
function mount({
  wide = true,
  current = undefined,
  workspaces = 1,
  dictionary = en,
  chosen = false,
  enterEntry = async () => undefined,
  chooseWorkspace = async () => undefined,
  changeMode = async () => {},
}: {
  wide?: boolean
  current?: SessionId | undefined
  workspaces?: number
  dictionary?: Record<string, string>
  /** Whether this lifetime has already completed the entry step. */
  chosen?: boolean
  enterEntry?: EntryRootProps['enterEntry']
  chooseWorkspace?: EntryRootProps['chooseWorkspace']
  changeMode?: EntryRootProps['changeMode']
} = {}) {
  const handle = createEntryChoiceStore()
  const instance = handle.create()
  if (chosen) instance.actions.choose()
  const useSessions = ((selector: (state: SessionListState) => unknown) =>
    selector(sessionList(current))) as unknown as GlobalStandardProps['useSessions']
  const useWorkspaces = ((selector: (state: WorkspaceSnapshot) => unknown) =>
    selector(workspaceList(workspaces))) as unknown as GlobalStandardProps['useWorkspaces']
  const useStore = ((selector: (state: unknown) => unknown) =>
    selector(instance.store.getSnapshot())) as unknown as EntryRootProps['useStore']
  const props = {
    wide,
    useSessions,
    useWorkspaces,
    useStore,
    usePanelInfo: (() => { throw new Error('unused by EntryRoot') }) as never,
    useResource: (() => { throw new Error('unused by EntryRoot') }) as never,
    enterEntry,
    chooseWorkspace,
    changeMode,
    t: seat(dictionary),
  } as unknown as EntryRootProps
  const view = render(<EntryRoot {...props} />)
  return { view, instance, props }
}

describe('the blocking entry surface', () => {
  it('offers the four entries and nothing that could reach past them', () => {
    document.body.innerHTML = '<div id="root"><div data-app-surface="" /></div>'
    mount()

    const group = screen.getByRole('group', { name: 'Available modes' })
    expect(group.querySelectorAll('button')).toHaveLength(4)
    expect(Array.from(group.querySelectorAll('button')).map(button => button.textContent))
      .toEqual(['Operations', 'Presales', 'Proposal', 'After-sales'])
    expect(screen.getByText('Choose the mode for this session')).toBeTruthy()
    // The blocking mechanism is the shipped onboarding stage, not a second one:
    // the application root is inert for as long as the surface is mounted.
    expect((document.getElementById('root') as HTMLElement).inert).toBe(true)
  })

  it('names the four entries in Chinese when that is the active locale', () => {
    mount({ dictionary: zh })

    expect(Array.from(screen.getByRole('group', { name: '可选的模式' }).querySelectorAll('button'))
      .map(button => button.textContent)).toEqual(['运营', '售前', '方案', '售后'])
  })

  it('selects the entry a click names', () => {
    const enterEntry = vi.fn(async () => undefined)
    mount({ enterEntry })

    fireEvent.click(screen.getByRole('button', { name: 'Presales' }))

    expect(enterEntry).toHaveBeenCalledExactlyOnceWith('shouqian')
  })

  it('states what a refusal was and stays on the surface', async () => {
    mount({ enterEntry: async () => 'preset "fangan" is not in this deployment' })

    fireEvent.click(screen.getByRole('button', { name: 'Proposal' }))

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe('preset "fangan" is not in this deployment')
    })
    expect(screen.getByRole('group', { name: 'Available modes' })).toBeTruthy()
  })

  it('ignores a second click while the first selection is still settling', async () => {
    let release = (): void => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    const enterEntry = vi.fn(async () => { await held; return undefined })
    mount({ enterEntry })

    fireEvent.click(screen.getByRole('button', { name: 'Presales' }))
    fireEvent.click(screen.getByRole('button', { name: 'Proposal' }))

    expect(enterEntry).toHaveBeenCalledExactlyOnceWith('shouqian')
    release()
    await waitFor(() => { expect(enterEntry).toHaveBeenCalledTimes(1) })
  })

  it('gives a zero-workspace deployment the step that supplies one, and creates it', async () => {
    const chooseWorkspace = vi.fn(async () => undefined)
    mount({ workspaces: 0, chooseWorkspace })

    expect(screen.getByText('No workspace is registered yet. Choose a directory, then choose a mode.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Choose a directory' }))

    await waitFor(() => { expect(chooseWorkspace).toHaveBeenCalledOnce() })
  })

  it('refuses silently for a zero-workspace deployment only because the surface already said why', () => {
    // The refusal carries no message of its own: with no Workspace registered the
    // surface has already stated the missing input, and a second wording for the
    // same fact would be the same claim twice.
    const enterEntry = vi.fn(async () => undefined)
    mount({ workspaces: 0, enterEntry })

    fireEvent.click(screen.getByRole('button', { name: 'Operations' }))

    expect(enterEntry).toHaveBeenCalledExactlyOnceWith('yunying')
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('the 更换模式 trigger', () => {
  it('replaces the surface once this lifetime has completed the entry step', () => {
    document.body.innerHTML = '<div id="root"></div>'
    const { instance } = mount({ current: SESSION_ID, chosen: true })

    expect(screen.queryByRole('group', { name: 'Available modes' })).toBeNull()
    const trigger = screen.getByRole('button', { name: 'Change mode' })
    expect(trigger.textContent).toBe('Change mode')
    // The fact is a property of the application lifetime, not of any Session:
    // it records that the step was taken, and nothing about which conversation
    // is on screen.
    expect(instance.store.getSnapshot()).toEqual({ chosen: true })
    expect(document.querySelector('[data-entry-state="gate"]')).toBeNull()
  })

  it('does not raise the surface again when another conversation becomes current', () => {
    // What this case proves is the RENDER rule: with the entry step already
    // completed, the seat paints no surface, whatever the current Session is.
    // The fact this harness feeds is its own (`mount()` writes `chosen`), so the
    // case cannot distinguish which mechanism produced it; that the mechanism
    // really is lifetime-scoped rather than Session-keyed is pinned by
    // `entry-step.client.spec.tsx`, which drives the production plugin, the
    // declared store, and a real Session list.
    mount({ current: 'session-from-history' as SessionId, chosen: true })

    expect(screen.queryByRole('group', { name: 'Available modes' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Change mode' })).toBeTruthy()
  })

  it('renders as a rail control when the sidebar is collapsed', () => {
    mount({ current: SESSION_ID, chosen: true, wide: false })

    const trigger = screen.getByRole('button', { name: 'Change mode' })
    // The rail keeps the accessible name and drops the visible label; the shell
    // owns the 56px geometry the control sits in.
    expect(trigger.textContent).toBe('')
  })

  it('asks the plugin to go back to the entry step', async () => {
    const changeMode = vi.fn(async () => {})
    mount({ current: SESSION_ID, chosen: true, changeMode })

    fireEvent.click(screen.getByRole('button', { name: 'Change mode' }))

    await waitFor(() => { expect(changeMode).toHaveBeenCalledOnce() })
  })
})
