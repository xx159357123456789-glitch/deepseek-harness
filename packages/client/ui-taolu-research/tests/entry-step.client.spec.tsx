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
import { cleanup, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import type { RenderOpts } from '@deepseek-ai/dsh-client-ui-slots'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { WorkspaceId, WorkspaceView } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { apply, inject } from '../src/client/index.ts'

const SESSION = 'session-1' as SessionId
const WORKSPACE = 'ws-1' as WorkspaceId
/** The home directory the picker doubles root the default Workspace under. */
const HOME = '/home/user'
/** The default Workspace directory provisioning creates or reuses. */
const PROVISIONED_PATH = `${HOME}/taolu-workspace`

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

/** The directory-picker Remote namespace, as a test double. */
interface DirectoryPickerDouble {
  list: (path?: string | undefined) => Promise<unknown>
  createDirectory: (path: string, name: string) => Promise<unknown>
  pick: () => Promise<unknown>
}

/**
 * A directory-picker double that accepts everything: the home listing, the
 * default directory creation, and a cancelled pick.
 * @returns the namespace double.
 */
function directoryPickerDouble(): DirectoryPickerDouble {
  return {
    list: vi.fn(async () => ({
      ok: true,
      value: { path: HOME, home: HOME, crumbs: [], entries: [], truncated: false },
    })),
    createDirectory: vi.fn(async () => ({ ok: true, value: PROVISIONED_PATH })),
    pick: vi.fn(async () => ({ ok: true, value: null })),
  }
}

/**
 * A directory-picker double recording the provisioning sequence and answering
 * each verb with the scenario's outcome.
 * @param outcomes - per-verb result overrides; unset verbs accept.
 * @param sequence - receives one marker per call, in call order.
 * @returns the namespace double.
 */
function recordingPicker(
  outcomes: {
    list?: () => Promise<unknown>
    createDirectory?: () => Promise<unknown>
  },
  sequence: string[],
): DirectoryPickerDouble {
  const accepting = directoryPickerDouble()
  return {
    list: vi.fn(async (path: string | undefined) => {
      sequence.push(`list:${String(path)}`)
      return outcomes.list === undefined ? accepting.list() : outcomes.list()
    }),
    createDirectory: vi.fn(async (path: string, name: string) => {
      sequence.push(`createDirectory:${path}/${name}`)
      return outcomes.createDirectory === undefined ? accepting.createDirectory(path, name) : outcomes.createDirectory()
    }),
    pick: accepting.pick,
  }
}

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
 * Workspace UI's navigation verbs and the Remote namespaces the entry step
 * reads stubbed — the boundaries this package does not own.
 * @param selectCalls - receives every preset selection the plugin issues.
 * @param options - provisioning scenario: a zero-Workspace boot, the picker
 *   double, and how Workspace registration behaves.
 * @returns the bench handles each assertion reads.
 */
async function bench(selectCalls: SelectCall[], options: {
  /** Boot with no registered Workspace (the default seeds one). */
  zeroWorkspace?: boolean
  /** Directory-picker Remote double; the default accepts and is never asserted on. */
  picker?: DirectoryPickerDouble
  /**
   * Couple Workspace registration to the list as the Host's follow would — the
   * created row appears, so the surface reacts to it — and run this marker.
   */
  followCreate?: (input: { path: string }) => void
  /** Make Workspace registration throw this reason (wins over followCreate). */
  rejectCreate?: unknown
} = {}) {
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
  if (options.zeroWorkspace !== true) {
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
  }
  if (options.followCreate !== undefined || options.rejectCreate !== undefined) {
    const follow = options.followCreate
    const rejection = options.rejectCreate
    runtime.workspaces.stub('create', async (input: { path: string }) => {
      if (rejection !== undefined) throw rejection
      follow?.(input)
      const view = {
        workspaceId: `ws-${input.path}`,
        title: input.path,
        path: input.path,
        sessionIds: [],
        createdAt: '2026-01-02T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
      } as unknown as WorkspaceView
      await runtime.workspaces.update((draft) => { draft.items = [view] })
      return view
    })
  }
  const openWorkspace = vi.fn(async () => { runtime.sessions.open(SESSION) })
  runtime.ctx.provide('uiWorkspace', {
    // Connecting a Workspace reuses its blank Session and opens it, exactly as
    // the production navigation does.
    openWorkspace,
    startSession: vi.fn(() => { runtime.sessions.clear() }),
    pickDirectory: vi.fn(async () => '/proj'),
  } as never)
  runtime.ctx.provide('sidebarRightTabs', { register: () => () => {} } as never)
  runtime.ctx.provide('layout', { selectPanel: vi.fn() } as never)
  runtime.ctx.provide('sidebarRight', { openTab: vi.fn() } as never)
  const agentPresets = {
    select: vi.fn(async (sessionId: SessionId, presetId: string) => {
      selectCalls.push({ sessionId, presetId })
      return { ok: true, value: presetId }
    }),
  }
  const picker = options.picker ?? directoryPickerDouble()
  runtime.ctx.provide('remote', { agentPresets, directoryPicker: picker } as never)
  runtime.ctx.provide('remote.agentPresets', agentPresets as never)
  runtime.ctx.provide('remote.directoryPicker', picker as never)
  await runtime.root.declare({ 'sidebar.settings': { kind: 'single', scope: 'root' } } as never, frame as never)
  const fiber = await runtime.mount({ inject: [...inject], apply })
  const view = runtime.renderRoot()
  return { runtime, fiber, view, openWorkspace }
}

describe('the entry step over the real registration', () => {
  it('registers the initialization seat and enters presales without showing mode controls', async () => {
    const calls: SelectCall[] = []
    const { runtime, view } = await bench(calls)

    expect(runtime.slots.entries('sidebar.settings')).toHaveLength(1)
    expect(view.queryByRole('group', { name: 'Available modes' })).toBeNull()
    expect(view.queryByRole('button', { name: 'Change mode' })).toBeNull()
    await waitFor(() => {
      expect(calls).toEqual([{ sessionId: SESSION, presetId: 'shouqian' }])
      expect(runtime.storeOf('sidebar.settings').getSnapshot()).toEqual({ chosen: true })
    })
  })

  it('puts the chosen entry on the Session the connection produced, reload after reload', async () => {
    // First pass: one blank Session is already current and already carries
    // another entry's preset, as a reused Session does. Choosing 售前 must
    // connect the resolved Workspace and select onto that Session.
    const first: SelectCall[] = []
    const benchOne = await bench(first)
    await waitFor(() => { expect(first).toEqual([{ sessionId: SESSION, presetId: 'shouqian' }]) })
    expect(benchOne.openWorkspace).toHaveBeenCalledExactlyOnceWith(WORKSPACE)
    expect(benchOne.runtime.storeOf('sidebar.settings').getSnapshot()).toEqual({ chosen: true })
    await benchOne.runtime.dispose()
    runtimes.delete(benchOne.runtime)

    // A fresh plugin initializes the reused blank Session with the same default preset.
    const second: SelectCall[] = []
    const benchTwo = await bench(second)
    await waitFor(() => {
      expect(second).toEqual([{ sessionId: SESSION, presetId: 'shouqian' }])
      expect(benchTwo.view.queryByRole('group', { name: 'Available modes' })).toBeNull()
    })
    expect(benchTwo.openWorkspace).toHaveBeenCalledExactlyOnceWith(WORKSPACE)
    expect(benchTwo.runtime.storeOf('sidebar.settings').getSnapshot()).toEqual({ chosen: true })
  })

  it('keeps the application reachable when another conversation becomes current', async () => {
    const calls: SelectCall[] = []
    const { runtime, view } = await bench(calls)
    await waitFor(() => { expect(runtime.storeOf('sidebar.settings').getSnapshot()).toEqual({ chosen: true }) })

    // History navigation after the entry step: the other Session becomes
    // current, and the product must not take the application away again.
    await runtime.sessions.add({ id: 'session-from-history' as SessionId, summary: { blank: false } })
    await runtime.flush()

    expect(runtime.sessions.list.getSnapshot().current).toBe('session-from-history')
    expect(view.queryByRole('group', { name: 'Available modes' })).toBeNull()
    expect(view.queryByRole('button', { name: 'Change mode' })).toBeNull()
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
    runtime.ctx.provide('layout', { selectPanel: vi.fn() } as never)
  runtime.ctx.provide('sidebarRight', { openTab: vi.fn() } as never)
    const agentPresets = {
      select: vi.fn(async () => ({
        ok: false,
        error: { code: 'agent-preset/invalid', message: 'preset refused', details: { reason: 'preset "fangan" is not in this deployment' } },
      })),
    }
    const directoryPicker = directoryPickerDouble()
    runtime.ctx.provide('remote', { agentPresets, directoryPicker } as never)
    runtime.ctx.provide('remote.agentPresets', agentPresets as never)
    runtime.ctx.provide('remote.directoryPicker', directoryPicker as never)
    await runtime.root.declare({ 'sidebar.settings': { kind: 'single', scope: 'root' } } as never, frame as never)
    await runtime.mount({ inject: [...inject], apply })
    const view = runtime.renderRoot()

    await waitFor(() => {
      expect(view.getByRole('alert').textContent).toBe('preset "fangan" is not in this deployment')
    })
    expect(runtime.storeOf('sidebar.settings').getSnapshot()).toEqual({ chosen: false })
  })
})

describe('the zero-workspace provisioning over the real registration', () => {
  it('provisions the default workspace on mount — list, createDirectory, registration — and the auto-entry lands', async () => {
    const sequence: string[] = []
    const calls: SelectCall[] = []
    const b = await bench(calls, {
      zeroWorkspace: true,
      picker: recordingPicker({}, sequence),
      followCreate: (input) => { sequence.push(`create:${input.path}`) },
    })

    await waitFor(() => {
      expect(sequence).toEqual([
        'list:undefined',
        `createDirectory:${HOME}/taolu-workspace`,
        `create:${PROVISIONED_PATH}`,
      ])
    })
    // The registered row appears through the same list follow the Host would
    // push, so the auto-entry connects that Workspace and puts the default
    // entry on its Session: the zero-click path ends in a conversation.
    await waitFor(() => { expect(calls).toEqual([{ sessionId: SESSION, presetId: 'shouqian' }]) })
    await waitFor(() => { expect(b.view.queryByRole('group', { name: 'Available modes' })).toBeNull() })
  })

  it('continues past an existing default directory: the refusal carries the target path', async () => {
    const sequence: string[] = []
    const b = await bench([], {
      zeroWorkspace: true,
      picker: recordingPicker({
        createDirectory: async () => ({
          ok: false,
          error: {
            code: 'directory-picker/exists',
            message: `${PROVISIONED_PATH} already exists`,
            details: { path: PROVISIONED_PATH },
          },
        }),
      }, sequence),
    })

    await waitFor(() => {
      expect(b.runtime.workspaces.calls).toEqual([{ method: 'create', args: [{ path: PROVISIONED_PATH }] }])
    })
    expect(sequence).toEqual(['list:undefined', `createDirectory:${HOME}/taolu-workspace`])
    expect(b.view.queryByRole('alert')).toBeNull()
  })

  it('stays silent for a native-only composition: no error, no provisioning, the manual step stays', async () => {
    // The native composition's pick verb is the working path there, so the
    // unavailable answer bows out without a word and the directory step keeps
    // its role.
    const sequence: string[] = []
    const picker = recordingPicker({
      list: async () => ({
        ok: false,
        error: {
          code: 'directory-picker/unavailable',
          message: 'directoryPicker.list needs the browse capability; the composed picker serves "native"',
          details: { capability: 'native' },
        },
      }),
    }, sequence)
    const b = await bench([], { zeroWorkspace: true, picker })

    await waitFor(() => { expect(picker.list).toHaveBeenCalledOnce() })
    await b.runtime.flush()

    expect(sequence).toEqual(['list:undefined'])
    expect(b.runtime.workspaces.calls).toEqual([])
    expect(b.view.queryByRole('alert')).toBeNull()
    expect(b.view.getByText('No workspace is registered yet. Choose a directory to start.')).toBeTruthy()
    expect(b.view.getByRole('button', { name: 'Choose a directory' })).toBeTruthy()
  })

  it('states a listing failure that is not the native-only answer', async () => {
    const sequence: string[] = []
    const b = await bench([], {
      zeroWorkspace: true,
      picker: recordingPicker({
        list: async () => ({
          ok: false,
          error: {
            code: 'directory-picker/unreadable',
            message: 'cannot list /home/user: permission denied',
            details: { path: HOME },
          },
        }),
      }, sequence),
    })

    await waitFor(() => {
      expect(b.view.getByRole('alert').textContent)
        .toBe('Could not register a workspace automatically: cannot list /home/user: permission denied')
    })
    expect(sequence).toEqual(['list:undefined'])
    expect(b.runtime.workspaces.calls).toEqual([])
    expect(b.view.getByRole('button', { name: 'Choose a directory' })).toBeTruthy()
  })

  it('states an unavailable answer that names no native capability', async () => {
    // Only the native composition bows out silently; any other capability
    // claim behind an unavailable answer is a failure the surface states.
    const b = await bench([], {
      zeroWorkspace: true,
      picker: recordingPicker({
        list: async () => ({
          ok: false,
          error: {
            code: 'directory-picker/unavailable',
            message: 'the composed picker serves "browse" without a listing backend',
            details: { capability: 'browse' },
          },
        }),
      }, []),
    })

    await waitFor(() => {
      expect(b.view.getByRole('alert').textContent)
        .toBe('Could not register a workspace automatically: the composed picker serves "browse" without a listing backend')
    })
  })

  it('states a directory-creation failure and registers nothing', async () => {
    const sequence: string[] = []
    const b = await bench([], {
      zeroWorkspace: true,
      picker: recordingPicker({
        createDirectory: async () => ({
          ok: false,
          error: {
            code: 'directory-picker/create-failed',
            message: 'read-only file system',
            details: { path: PROVISIONED_PATH },
          },
        }),
      }, sequence),
    })

    await waitFor(() => {
      expect(b.view.getByRole('alert').textContent)
        .toBe('Could not register a workspace automatically: read-only file system')
    })
    expect(sequence).toEqual(['list:undefined', `createDirectory:${HOME}/taolu-workspace`])
    expect(b.runtime.workspaces.calls).toEqual([])
  })

  it('states a Workspace-registration failure', async () => {
    const b = await bench([], {
      zeroWorkspace: true,
      picker: recordingPicker({}, []),
      rejectCreate: new Error('workspace registry is unavailable'),
    })

    await waitFor(() => {
      expect(b.view.getByRole('alert').textContent)
        .toBe('Could not register a workspace automatically: workspace registry is unavailable')
    })
    expect(b.view.getByRole('button', { name: 'Choose a directory' })).toBeTruthy()
  })

  it('states a non-Error Workspace-registration rejection as text', async () => {
    const b = await bench([], {
      zeroWorkspace: true,
      picker: recordingPicker({}, []),
      rejectCreate: 'Host is unreachable',
    })

    await waitFor(() => {
      expect(b.view.getByRole('alert').textContent)
        .toBe('Could not register a workspace automatically: Host is unreachable')
    })
  })
})
