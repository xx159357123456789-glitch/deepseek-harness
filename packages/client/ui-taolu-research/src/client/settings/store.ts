/** Host-backed preferences and current-Session capability discovery. */
import type { Context } from '@deepseek-ai/cordis'
import type { SkillEntry } from '@deepseek-ai/dsh-api-remotes/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SettingsDescribeFace } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

/** Editable settings namespaces supported by this product. */
export type ProductSettingsNamespace = 'connector-bridge' | 'session-log-deepseek'

/** View state; absent Host namespaces never masquerade as enabled capabilities. */
export interface ProductSettingsState {
  status: 'loading' | 'ready' | 'saving' | 'error'
  writable: boolean
  connectorAvailable: boolean
  officialAvailable: boolean
  enabled: readonly string[]
  officialLogUpload: boolean
  message: string | null
  saved: boolean
}

/**
 * Derive preferences from the settings mirror and revision-fence each save.
 * @param ctx - Owning Client plugin declaring remote.settings.
 * @param describe - Shared, redacted Host configuration mirror.
 * @returns Observable view state, draft actions, and lifecycle operations.
 */
export function createProductSettings(ctx: Context, describe: SettingsDescribeFace) {
  const store = createSnapshotStore<ProductSettingsState>({
    status: 'loading', writable: false, connectorAvailable: false, officialAvailable: false,
    enabled: [], officialLogUpload: false, message: null, saved: false,
  })
  let draft: readonly string[] | undefined
  let disposed = false
  let saving = false
  const derive = (): void => {
    if (disposed || saving) return
    const snapshot = describe.getSnapshot()
    if (snapshot.view === undefined) {
      store.update(state => {
        state.writable = false
        state.status = snapshot.error === null ? 'loading' : 'error'
        state.message = snapshot.error
      })
      return
    }
    const connector = snapshot.view.namespaces.find(row => row.ns === 'connector-bridge')
    const official = snapshot.view.namespaces.find(row => row.ns === 'session-log-deepseek')
    const enabled = (connector?.value as { enabledConnectors: string[] } | undefined)?.enabledConnectors ?? []
    store.set({
      status: 'ready', writable: snapshot.view.writable,
      connectorAvailable: connector !== undefined, officialAvailable: official !== undefined,
      enabled: draft ?? enabled,
      officialLogUpload: (official?.value as { enabled?: boolean } | undefined)?.enabled === true,
      message: null, saved: store.getSnapshot().saved,
    })
  }
  const unsubscribe = describe.subscribe(derive)
  derive()
  const save = async (namespace: ProductSettingsNamespace, value: readonly string[] | boolean): Promise<void> => {
    const descriptor = describe.getSnapshot().view?.namespaces.find(row => row.ns === namespace)
    if (disposed || saving || !store.getSnapshot().writable || descriptor === undefined) return
    saving = true
    store.update(state => { state.status = 'saving'; state.message = null; state.saved = false })
    try {
      const operations = namespace === 'connector-bridge'
        ? [{ op: 'set' as const, path: ['enabledConnectors'], value: [...value as readonly string[]] }]
        : [{ op: 'set' as const, path: ['enabled'], value: value as boolean }]
      const response = await ctx.remote.settings.mutate(namespace, operations, descriptor.revision)
      if (disposed) return
      if (!response.ok) throw new Error(response.error.message)
      describe.acceptView(response.value)
      if (namespace === 'connector-bridge') draft = undefined
      saving = false
      derive()
      store.update(state => { state.saved = true })
    } catch (reason: unknown) {
      if (!disposed) store.update(state => { state.status = 'error'; state.message = reason instanceof Error ? reason.message : String(reason) })
    } finally {
      saving = false
    }
  }
  return {
    ...store,
    load: async () => { await describe.ensure(); derive() },
    setEnabled: (enabled: readonly string[]) => {
      if (saving) return
      draft = [...enabled]
      store.update(state => { state.saved = false })
      derive()
    },
    save,
    dispose: () => { disposed = true; unsubscribe() },
  }
}

/**
 * Load the addressed Session's human-invocable skills without a static fallback.
 * @param ctx - Client plugin declaring remote.skills.
 * @param sessionId - Selected Session, absent before a Conversation exists.
 * @returns Skills exposed by that Session's preset and scope.
 */
export async function loadSessionSkills(ctx: Context, sessionId: string | undefined): Promise<readonly SkillEntry[]> {
  if (sessionId === undefined) return []
  const response = await ctx.remote.skills.list({ sessionId: sessionId as SessionId })
  if (!response.ok) throw new Error(response.error.message)
  return response.value.skills
}
