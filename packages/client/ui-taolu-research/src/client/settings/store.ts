import type { Context } from '@deepseek-ai/cordis'
import type { SkillEntry } from '@deepseek-ai/dsh-api-remotes/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SettingsDescribeFace } from '@deepseek-ai/dsh-client-ui-settings/client'
import { CONNECTOR_IDS } from './catalog.ts'

/** Runtime facts shared by the connector and upload settings sections. */
export interface ProductSettingsState {
  status: 'loading' | 'ready' | 'saving' | 'error'
  writable: boolean
  enabled: readonly string[]
  officialLogUpload: boolean
  telemetryUpload: boolean
  message: string | null
}

/** Create a Host-backed settings source without duplicating configuration in the browser. */
export function createProductSettings(ctx: Context, describe: SettingsDescribeFace) {
  const store = createSnapshotStore<ProductSettingsState>({ status: 'loading', writable: false, enabled: [], officialLogUpload: false, telemetryUpload: false, message: null })
  let draft: readonly string[] | undefined
  const derive = (): void => {
    const snapshot = describe.getSnapshot()
    if (snapshot.view === undefined) return
    const connector = snapshot.view.namespaces.find(row => row.ns === 'connector-bridge')
    const enabled = (connector?.value as { enabledConnectors?: unknown } | null)?.enabledConnectors
    const current = draft ?? (Array.isArray(enabled) && enabled.every(id => typeof id === 'string') ? enabled : [...CONNECTOR_IDS])
    const official = snapshot.view.namespaces.find(row => row.ns === 'session-log-deepseek')
    const telemetry = snapshot.view.namespaces.find(row => row.ns === 'session-telemetry-otel')
    store.set({
      status: 'ready', writable: snapshot.view.writable, enabled: current,
      officialLogUpload: (official?.value as { enabled?: unknown } | null)?.enabled === true,
      telemetryUpload: (telemetry?.value as { mode?: unknown } | null)?.mode === 'FEEDBACK_ONLY',
      message: null,
    })
  }
  const save = async (namespace: string, value: readonly string[] | boolean): Promise<void> => {
    if (!store.getSnapshot().writable) return
    store.update(state => { state.status = 'saving'; state.message = null })
    const operations = namespace === 'connector-bridge'
      ? [{ op: 'set' as const, path: ['enabledConnectors'], value: [...value as string[]] }]
      : namespace === 'session-log-deepseek'
        ? [{ op: 'set' as const, path: ['enabled'], value: value as boolean }]
        : [{ op: 'set' as const, path: ['mode'], value: value === true ? 'FEEDBACK_ONLY' : 'DISABLED' }]
    const response = await ctx.remote.settings.mutate(namespace, operations, undefined)
    if (!response.ok) {
      store.update(state => { state.status = 'error'; state.message = response.error.message })
      return
    }
    describe.acceptView(response.value)
    if (namespace === 'connector-bridge') draft = undefined
    derive()
  }
  const source = {
    ...store,
    load: async () => { await describe.ensure(); derive() },
    setEnabled: (enabled: readonly string[]) => { draft = enabled; derive() },
    save,
    dispose: describe.subscribe(derive),
  }
  return source
}

/** Load the current Session's actual human-invocable skills. */
export async function loadSessionSkills(ctx: Context, sessionId: string | undefined): Promise<readonly SkillEntry[]> {
  if (sessionId === undefined) return []
  const response = await ctx.remote.skills.list({ sessionId: sessionId as never })
  if (!response.ok) throw new Error(response.error.message)
  return response.value.skills
}
