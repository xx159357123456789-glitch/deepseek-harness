/** Internal directory-flow occupant: each rising open edge drives exactly one pick-and-create. */
import { useEffect, useRef } from 'react'
import type { ReactElement } from 'react'
import type { DirectoryFlowOwnerProps } from '@deepseek-ai/dsh-client-ui-workspace/client'

/** Injected face: the pick-and-create flow (bound in apply's closure). */
export interface LocalWorkspaceFlowInjected {
  /**
   * Pick one local folder (browser-native chooser), authorize it, and create
   * its browser Workspace.
   * @returns the created workspace URI, or null when the user dismissed the
   *   chooser or authorization failed.
   */
  createWorkspaceFolder: () => Promise<string | null>
}

/**
 * Renderless occupant for ui-workspace's two directory-flow holes: each
 * rising `open` edge runs exactly one pick-and-create and reports one
 * outcome; the ref arms once per open so re-renders never launch a second
 * chooser. The reported path is the new workspace's
 * `browser://workspace/<uuid>` URI; the owner adopts it through its own
 * idempotent `createWorkspace({ path })` (the registry resolves an existing
 * browser URI to its record — TASK-LOCALWS-004).
 * @param props - owner conversation plus the injected flow call.
 * @returns nothing — the chooser renders by the browser itself.
 */
export function LocalWorkspaceFlow(props: DirectoryFlowOwnerProps & LocalWorkspaceFlowInjected): ReactElement | null {
  const { open, createWorkspaceFolder } = props
  const armed = useRef(false)
  // Callbacks ride a ref so the settled flow reports through the owner's
  // latest handlers, not the ones captured when the chooser opened.
  const outcome = useRef(props)
  outcome.current = props
  // Unmount (HMR replacing the occupant) discards settlements wholesale: a
  // dead instance must neither adopt a folder nor drive the error surface.
  const alive = useRef(true)
  useEffect(() => {
    // StrictMode's development replay runs the cleanup once before the real
    // lifetime: re-arm on setup or every outcome would be discarded.
    alive.current = true
    return () => { alive.current = false }
  }, [])
  useEffect(() => {
    if (!open) {
      armed.current = false
      return
    }
    if (armed.current) return
    armed.current = true
    createWorkspaceFolder().then(
      (uri) => {
        if (!alive.current) return
        if (uri === null) outcome.current.onCancel(); else outcome.current.onPicked(uri)
      },
      (reason: unknown) => {
        if (!alive.current) return
        outcome.current.onError(reason instanceof Error ? reason.message : String(reason))
      },
    )
  }, [open, createWorkspaceFolder])
  return null
}
