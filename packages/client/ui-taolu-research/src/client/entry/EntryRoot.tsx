/** Initialize the default research session without blocking the workbench with a mode picker. */

import { useEffect, useRef, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: the sidebar shell declares the `sidebar.settings` SlotMap entry.
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { EntryRootInjected } from './contract.ts'
import type { createEntryChoiceStore } from './store.ts'
import css from './EntryRoot.module.css'

/** Sidebar-owned state, initialization operations, the declared store, and localized copy. */
export type EntryRootProps =
  & PropsRuntime<'sidebar.settings'>
  & PropsStore<ReturnType<typeof createEntryChoiceStore>>
  & InjectFace<EntryRootInjected>
  & PropsLocale<'taoluResearch'>

/**
 * Initialize the presales preset and expose only workspace recovery or initialization errors.
 * @param props - Framework props and the injected workspace and preset operations.
 * @returns Non-blocking recovery controls, or nothing after initialization.
 */
export function EntryRoot(props: EntryRootProps) {
  const { useWorkspaces, useStore, enterEntry, chooseWorkspace, provisionWorkspace, t } = props
  const chosen = useStore(state => state.chosen)
  const workspaceCount = useWorkspaces(state => state.items.length)
  const workspaceReady = useWorkspaces(state => state.phase === 'ready')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const autoEntry = useRef(false)
  const autoProvision = useRef(false)

  useEffect(() => {
    if (!workspaceReady || chosen || autoEntry.current || workspaceCount === 0) return
    autoEntry.current = true
    setPending(true)
    setError(null)
    void enterEntry('shouqian').then((failure) => {
      if (failure !== undefined) setError(failure)
    }).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : String(reason))
    }).finally(() => { setPending(false) })
  }, [chosen, workspaceCount, workspaceReady])

  // An empty loading snapshot does not establish that the deployment has no workspace.
  useEffect(() => {
    if (!workspaceReady || chosen || autoProvision.current || workspaceCount !== 0) return
    autoProvision.current = true
    void provisionWorkspace().then((failure) => {
      if (failure !== undefined) setError(failure)
    }).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : String(reason))
    })
  }, [chosen, workspaceCount, workspaceReady])

  if (chosen || !workspaceReady) return null

  const addWorkspace = (): void => {
    if (pending) return
    setPending(true)
    setError(null)
    void chooseWorkspace()
      .catch((reason: unknown) => {
        setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => { setPending(false) })
  }

  return (
    <>
      {workspaceCount === 0 && (
        <div className={css.workspaceStep} data-entry-state="workspace">
          <p className={css.hint}>{t('entry.noWorkspace')}</p>
          <button
            type="button"
            className={css.entrySecondary}
            disabled={pending}
            onClick={addWorkspace}
          >
            {t('entry.chooseWorkspace')}
          </button>
        </div>
      )}
      {error !== null && <p className={css.error} role="alert">{error}</p>}
    </>
  )
}
