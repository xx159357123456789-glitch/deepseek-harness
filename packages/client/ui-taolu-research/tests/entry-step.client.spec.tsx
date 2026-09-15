// @vitest-environment jsdom
/**
 * The entry step end to end inside the browser: one mounted plugin, the real
 * `sidebar.settings` registration, the real declared store, and the real
 * Services the plugin calls.
 *
 * The scenario this file exists for is the one the shell makes easy to get
 * wrong: connecting a Workspace REUSES that Workspace's existing blank Session,
 * so a Session that already carries some entry's preset can still be the one a
 * later selection lands on. The selection must therefore put the chosen entry's
 * preset on whatever Session results, rather than assume a Session arrives with
 * it — and after a reload, which rebuilds the plugin and with it the store, the
 * entry step is owed again.
 *
 * Evidence level: the AgentPresets Remote is a double here, so these cases prove
 * the plugin ISSUES the right selection (which Workspace, which Session, which
 * preset) and that the entry step is owed or settled at the right moments. They
 * do not prove the Session's composition changed: that is covered at the
 * executor by `packages/bundle/taolu-web/tests/entry-composition.spec.ts`, which
 * mounts the real presets and reads the resolved tool set.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import type { RenderOpts } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { apply, inject } from '../src/client/index.ts'

const SESSION = 'session-1' as SessionId
const WORKSPACE = 'ws-1' as WorkspaceId

/** Every runtime this file created, disposed after each case. */
const runtimes = new Set<SlotTestRuntime>()

afterEach(async () => {
  try {
    for (const runtime of runtimes) await runtime.dispose()
  } finally {
    runtimes.clear()
    cleanup()
  }
})

/** The `select` surface of the AgentPresets Remote namespace. */
type SelectCall = { sessionId: SessionId; presetId: string }

/**
 * The frame that stands in for the sidebar shell: it hands the entry seat the
 * column state the shell owns and renders the one hole under test.
 * @param props - the root's child-render share.
 * @returns the entry seat's mount point.
 */
function frame(props: { renderSlot: (key: string, owner: object, opts?: RenderOpts) => ReactNode }) {
  return <>{props.renderSlot('sidebar.settings', { wide: true })}</>
}

/**
 * Boot this package's real browser half over a real slot registry, with the
 * Workspace UI's navigation verbs and the AgentPresets Remote stubbed — the two
 * boundaries this package does not own.
 * @param selectCalls - receives every preset selection the plugin issues.
 * @returns the bench handles each assertion reads.
 */
async function bench(selectCalls: SelectCall[]) {
  const runtime = await SlotTestRuntime.create()
  runtimes.add(runtime)
  const locale = new LocaleRuntime(runtime.ctx)
  locale.setLocale('en')
  runtime.ctx.provide('locale', locale)
  runtime.slots.installLocale(locale)
  // The one blank Session the shell's cold start would have auto-opened and the
  // Workspace accounting for it; connecting that Workspace reuses it. It already
  // carries an entry's preset — a third one, so neither click below can be
  // satisfied by what the Session arrived with.
  await runtime.sessions.add({
    id: SESSION,
    summary: { blank: true, cwd: '/proj', projectionValues: { agentPreset: 'yunying' } },
  })
  await runtime.workspaces.update((draft) => {
    draft.items = [{
      workspaceId: WORKSPACE,
      path: '/proj',
      title: 'proj',
      sessionIds: [SESSION],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }] as never
  })
  const openWorkspace = vi.fn(async () => { runtime.sessions.open(SESSION) })
  runtime.ctx.provide('uiWorkspace', {
    // Connecting a Workspace reuses its blank Session and opens it, exactly as
    // the production navigation does.
    openWorkspace,
    startSession: vi.fn(() => { runtime.sessions.clear() }),
    pickDirectory: vi.fn(async () => '/proj'),
  } as never)
  runtime.ctx.provide('sidebarRightTabs', { register: () => () => {} } as never)
  runtime.ctx.provide('sidebarRight', { openTab: vi.fn() } as never)
  const agentPresets = {
    select: vi.fn(async (sessionId: SessionId, presetId: string) => {
      selectCalls.push({ sessionId, presetId })
      return { ok: true, value: presetId }
    }),
  }
  runtime.ctx.provide('remote', { agentPresets } as never)
  runtime.ctx.provide('remote.agentPresets', agentPresets as never)
  await runtime.root.declare({ 'sidebar.settings': { kind: 'single', scope: 'root' } } as never, frame as never)
  const fiber = await runtime.mount({ inject: [...inject], apply })
  const view = runtime.renderRoot()
  return { runtime, fiber, view, openWorkspace }
}

/** The entry surface's live registration, as the ledger holds it. */
function entryInject(runtime: SlotTestRuntime) {
  const entry = runtime.slots.entries('sidebar.settings')[0]
  if (entry === undefined) throw new Error('the entry seat registered nothing')
  const factory = entry.inject as unknown as (
    actions: unknown,
  ) => { enterEntry(id: string): Promise<string | undefined>; changeMode(): Promise<void> }
  const store = runtime.storeOf('sidebar.settings')
  return { call: factory(store.actions), store }
}

describe('the entry step over the real registration', () => {
  it('registers the one seat, declares the store, and blocks until an entry is chosen', async () => {
    const calls: SelectCall[] = []
    const { runtime, view } = await bench(calls)

    expect(runtime.slots.entries('sidebar.settings')).toHaveLength(1)
    expect(view.getByRole('group', { name: 'Available modes' })).toBeTruthy()
    expect(runtime.storeOf('sidebar.settings').getSnapshot()).toEqual({ chosen: false })
  })

  it('puts the chosen entry on the Session the connection produced, reload after reload', async () => {
    // First pass: one blank Session is already current and already carries
    // another entry's preset, as a reused Session does. Choosing 售前 must
    // connect the resolved Workspace and select onto that Session.
    const first: SelectCall[] = []
    const benchOne = await bench(first)
    fireEvent.click(benchOne.view.getByRole('button', { name: 'Presales' }))
    await waitFor(() => { expect(first).toEqual([{ sessionId: SESSION, presetId: 'shouqian' }]) })
    expect(benchOne.openWorkspace).toHaveBeenCalledExactlyOnceWith(WORKSPACE)
    expect(benchOne.runtime.storeOf('sidebar.settings').getSnapshot()).toEqual({ chosen: true })
    await benchOne.runtime.dispose()
    runtimes.delete(benchOne.runtime)

    // Reload: a fresh plugin and therefore a fresh store, over the same Host, so
    // the selection is owed again. The Session the connection reuses still holds
    // the previous entry's preset, and the plugin still has to select explicitly
    // — 方案 is neither what the Session arrived with nor what the last entry was.
    const second: SelectCall[] = []
    const benchTwo = await bench(second)
    expect(benchTwo.view.getByRole('group', { name: 'Available modes' })).toBeTruthy()
    fireEvent.click(benchTwo.view.getByRole('button', { name: 'Proposal' }))
    await waitFor(() => { expect(second).toEqual([{ sessionId: SESSION, presetId: 'fangan' }]) })
    expect(benchTwo.openWorkspace).toHaveBeenCalledExactlyOnceWith(WORKSPACE)
    expect(benchTwo.runtime.storeOf('sidebar.settings').getSnapshot()).toEqual({ chosen: true })
  })

  it('gives way to 更换模式, and owes the entry step again once the selection is cleared', async () => {
    const calls: SelectCall[] = []
    const { runtime, view } = await bench(calls)
    const { call } = entryInject(runtime)
    await call.enterEntry('shouqian')
    await waitFor(() => {
      expect(view.getByRole('button', { name: 'Change mode' })).toBeTruthy()
    })

    await call.changeMode()

    // Both halves of the real sequence, with no synchronous stub in the way:
    // the entry step is forgotten and the current selection is dropped, so the
    // surface is owed again.
    expect(runtime.storeOf('sidebar.settings').getSnapshot()).toEqual({ chosen: false })
    expect(runtime.sessions.list.getSnapshot().current).toBeUndefined()
    await waitFor(() => { expect(view.getByRole('group', { name: 'Available modes' })).toBeTruthy() })
  })

  it('keeps the application reachable when another conversation becomes current', async () => {
    const calls: SelectCall[] = []
    const { runtime, view } = await bench(calls)
    const { call } = entryInject(runtime)
    await call.enterEntry('shouqian')
    await waitFor(() => { expect(view.getByRole('button', { name: 'Change mode' })).toBeTruthy() })

    // History navigation after the entry step: the other Session becomes
    // current, and the product must not take the application away again.
    await runtime.sessions.add({ id: 'session-from-history' as SessionId, summary: { blank: false } })
    await runtime.flush()

    expect(runtime.sessions.list.getSnapshot().current).toBe('session-from-history')
    expect(view.queryByRole('group', { name: 'Available modes' })).toBeNull()
    expect(view.getByRole('button', { name: 'Change mode' })).toBeTruthy()
  })

  it('reports a refused selection instead of claiming the entry', async () => {
    const runtime = await SlotTestRuntime.create()
    runtimes.add(runtime)
    const locale = new LocaleRuntime(runtime.ctx)
    locale.setLocale('en')
    runtime.ctx.provide('locale', locale)
    runtime.slots.installLocale(locale)
    await runtime.sessions.add({ id: SESSION, summary: { blank: true, cwd: '/proj' } })
    await runtime.workspaces.update((draft) => {
      draft.items = [{
        workspaceId: WORKSPACE, path: '/proj', title: 'proj', sessionIds: [SESSION],
        createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
      }] as never
    })
    runtime.ctx.provide('uiWorkspace', {
      openWorkspace: vi.fn(async () => { runtime.sessions.open(SESSION) }),
      startSession: vi.fn(),
      pickDirectory: vi.fn(async () => null),
    } as never)
    runtime.ctx.provide('sidebarRightTabs', { register: () => () => {} } as never)
    runtime.ctx.provide('sidebarRight', { openTab: vi.fn() } as never)
    const agentPresets = {
      select: vi.fn(async () => ({
        ok: false,
        error: { code: 'agent-preset/invalid', message: 'preset refused', details: { reason: 'preset "fangan" is not in this deployment' } },
      })),
    }
    runtime.ctx.provide('remote', { agentPresets } as never)
    runtime.ctx.provide('remote.agentPresets', agentPresets as never)
    await runtime.root.declare({ 'sidebar.settings': { kind: 'single', scope: 'root' } } as never, frame as never)
    await runtime.mount({ inject: [...inject], apply })
    const view = runtime.renderRoot()

    fireEvent.click(view.getByRole('button', { name: 'Proposal' }))

    await waitFor(() => {
      expect(view.getByRole('alert').textContent).toBe('preset "fangan" is not in this deployment')
    })
    expect(runtime.storeOf('sidebar.settings').getSnapshot()).toEqual({ chosen: false })
  })
})
