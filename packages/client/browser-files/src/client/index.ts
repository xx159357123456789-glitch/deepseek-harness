/** Self-mount this feature's generated Remote contribution and session-scoped local-folder UI. */
import type { Context } from '@deepseek-ai/cordis'
import browserFilesRemote from '@deepseek-ai/dsh-client-browser-files/remote'
import type {} from '@deepseek-ai/dsh-api-gateway/client'
import type {} from '@deepseek-ai/dsh-api-workspace-controller/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { LocalFilesAccess, type LocalFilesInjected } from './Access.tsx'
import { LocalWorkspaceFlow, type LocalWorkspaceFlowInjected } from './WorkspaceFlow.tsx'
import { BrowserFilesRuntime } from './runtime.ts'
import type { LocalDirectoryPicker } from './filesystem.ts'
import { en, zh } from './locales.ts'

/** Framework services used by this browser contribution. */
export const inject = ['remote', 'sessions', 'workspaces', 'slots', 'locale']

/**
 * Register browser-only permissions; connection loss never restores directory handles.
 * @param ctx - Browser context with the typed Remote carrier and composer slots.
 * @returns Disposer that revokes local handles and waits for the private stream to finish.
 */
export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const disposeFilesRemote = await ctx.remote.$mount(browserFilesRemote)
  let runtime: BrowserFilesRuntime | undefined
  const ui = ctx.inject(['remote.browserFiles', 'remote.workspace', 'slots', 'locale', 'sessions', 'workspaces'], (scope) => {
    const browser = globalThis as unknown as { showDirectoryPicker?: LocalDirectoryPicker }
    const picker = globalThis.isSecureContext && typeof browser.showDirectoryPicker === 'function'
      ? browser.showDirectoryPicker.bind(globalThis)
      : undefined
    const worker = new BrowserFilesRuntime(scope.remote.browserFiles, () => scope.sessions.list.getSnapshot().current, picker)
    runtime = worker
    const createWorkspaceFolder = async (): Promise<string | null> => {
      // Pick first: the native chooser must keep the user gesture, and the
      // exact handle is what the grants authorize.
      if (picker === undefined) throw new Error('This browser cannot pick a local folder; use Chrome or Edge over HTTPS.')
      const handle = await picker({ mode: 'readwrite' })
      // The workspace identity comes from the Host registry, never a local string.
      const adopted = await scope.remote.workspace.create({ origin: 'browser', label: handle.name })
      if (!adopted.ok) throw new Error(`workspace adoption failed: ${adopted.error.message}`)
      const workspace = adopted.value.workspace
      try {
        // A target session is created for the workspace; a current session is
        // never treated as inheriting the authorization.
        const sessionId = await scope.sessions.create({ workspaceId: workspace.workspaceId })
        scope.sessions.open(sessionId)
        const label = await worker.authorizeWorkspace(sessionId, handle, workspace.path)
        if (label === undefined) throw new Error('The directory authorization did not complete.')
        return workspace.path
      } catch (error) {
        // A failed grant must not leave an orphaned empty workspace registration.
        await scope.workspaces.delete(workspace.workspaceId).catch(() => undefined)
        throw error
      }
    }
    scope.effect(() => scope.locale.register('browserFiles', { zh, en }), 'browser-files: dictionaries')
    scope.effect(() => scope.slots.inject('conversation.input.dock', () => scope.slots.register({
      name: 'conversation.input.dock',
      id: 'browser-local-files',
      order: 40,
      locale: 'browserFiles',
      inject: (sessionId): LocalFilesInjected => ({
        hooks: { localFiles: worker.view },
        supported: worker.supported,
        authorize: mode => worker.authorize(sessionId, mode),
        authorizeWorkspace: async () => {
          if (picker === undefined) return undefined
          const handle = await picker({ mode: 'readwrite' })
          const adopted = await scope.remote.workspace.create({ origin: 'browser', label: handle.name })
          if (!adopted.ok) return undefined
          const workspace = adopted.value.workspace
          try {
            const target = await scope.sessions.create({ workspaceId: workspace.workspaceId })
            scope.sessions.open(target)
            const label = await worker.authorizeWorkspace(target, handle, workspace.path)
            if (label === undefined) throw new Error('The directory authorization did not complete.')
            return workspace
          } catch (_authorizationFailed) {
            await scope.workspaces.delete(workspace.workspaceId).catch(() => undefined)
            return undefined
          }
        },
        revoke: id => worker.revoke(id),
        decide: (id, approved) => worker.decide(id, approved),
        leave: () => { worker.leaveSession(sessionId) },
      }),
    }, LocalFilesAccess)), 'browser-files: local folder actions')
    // Occupant of ui-workspace's two directory-flow holes: the "Add
    // workspace…" menu entry drives the browser-local folder flow. The
    // registrations are transactional (one generator) and ride slots.inject
    // because the ui-workspace entries may activate later.
    scope.effect(() => scope.slots.inject('conversation.hero.workspace.directoryFlow', () =>
      scope.slots.inject('sidebar.workspaces.directoryFlow', function* () {
        yield scope.slots.register({
          name: 'conversation.hero.workspace.directoryFlow', inject: (): LocalWorkspaceFlowInjected => ({ createWorkspaceFolder }),
        }, LocalWorkspaceFlow)
        yield scope.slots.register({
          name: 'sidebar.workspaces.directoryFlow', inject: (): LocalWorkspaceFlowInjected => ({ createWorkspaceFolder }),
        }, LocalWorkspaceFlow)
      })), 'browser-files: workspace directory flow')
  })
  try { await ui }
  catch (error) { await ui.dispose(); await runtime?.dispose(); await disposeFilesRemote(); throw error }
  return async () => {
    await ui.dispose()
    await runtime?.dispose()
    await disposeFilesRemote()
  }
}
