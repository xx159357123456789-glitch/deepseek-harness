/** Self-mount this feature's generated Remote contribution and session-scoped local-folder UI. */
import type { Context } from '@deepseek-ai/cordis'
import browserFilesRemote from '@deepseek-ai/dsh-client-browser-files/remote'
import type {} from '@deepseek-ai/dsh-api-gateway/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import { LocalFilesAccess, type LocalFilesInjected } from './Access.tsx'
import { BrowserFilesRuntime } from './runtime.ts'
import type { LocalDirectoryPicker } from './filesystem.ts'
import { en, zh } from './locales.ts'

/** Framework services used by this browser contribution. */
export const inject = ['remote', 'sessions', 'slots', 'locale']

/**
 * Register browser-only permissions; connection loss never restores directory handles.
 * @param ctx - Browser context with the typed Remote carrier and composer slots.
 * @returns Disposer that revokes local handles and waits for the private stream to finish.
 */
export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const disposeRemote = await ctx.remote.$mount(browserFilesRemote)
  let runtime: BrowserFilesRuntime | undefined
  const ui = ctx.inject(['remote.browserFiles', 'slots', 'locale', 'sessions'], (scope) => {
    const browser = globalThis as unknown as { showDirectoryPicker?: LocalDirectoryPicker }
    const picker = globalThis.isSecureContext && typeof browser.showDirectoryPicker === 'function'
      ? browser.showDirectoryPicker.bind(globalThis)
      : undefined
    const worker = new BrowserFilesRuntime(scope.remote.browserFiles, () => scope.sessions.list.getSnapshot().current, picker)
    runtime = worker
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
        revoke: id => worker.revoke(id),
        decide: (id, approved) => worker.decide(id, approved),
        leave: () => { worker.leaveSession(sessionId) },
      }),
    }, LocalFilesAccess)), 'browser-files: local folder actions')
  })
  try { await ui }
  catch (error) { await ui.dispose(); await runtime?.dispose(); await disposeRemote(); throw error }
  return async () => {
    await ui.dispose()
    await runtime?.dispose()
    await disposeRemote()
  }
}
