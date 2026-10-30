import { createSnapshotStore, type SnapshotSelectorHook } from '@deepseek-ai/dsh-client-store'
import type { TaoluModuleId } from './modules.ts'

/** View state shared by the composer entry and the Session-bound module dialog. */
export interface ModuleWorkbenchState {
  readonly active: TaoluModuleId | 'scope'
  readonly open: boolean
}

type ModuleWorkbenchActions = {
  open: (id: TaoluModuleId | 'scope') => void
  close: () => void
}

/** Framework-bound selector for the root-owned view state. */
export type UseModuleWorkbench = SnapshotSelectorHook<ModuleWorkbenchState>

/** One observable source plus its imperative commands, shared without crossing slot scopes. */
export function createModuleWorkbenchStore() {
  const source = createSnapshotStore<ModuleWorkbenchState>({ active: 'gbd', open: false })
  const actions: ModuleWorkbenchActions = {
    open: (id) => { source.set({ active: id, open: true }) },
    close: () => { source.set({ ...source.getSnapshot(), open: false }) },
  }
  return { source, actions }
}
