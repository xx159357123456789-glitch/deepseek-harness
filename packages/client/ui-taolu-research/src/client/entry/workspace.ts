/**
 * Which Workspace an entry selection connects.
 *
 * The pick follows the shell's own cold-start rule (the recent Workspace: the
 * one with the most recently active Session, falling back to the most recently
 * created). Reaching a different answer here would make the entry step land in
 * a different Workspace than the shell would have opened, which is the one thing
 * this step must not do.
 *
 * A pure function over values the caller already holds: it reads no service and
 * keeps no state.
 */

import type { EntrySessionSummary, EntryWorkspace } from './contract.ts'

/**
 * Resolve the Workspace an entry selection should connect.
 * @param workspaces - registered Workspaces in Host order.
 * @param sessions - Client Session summaries keyed by Session id.
 * @param currentSessionId - current Session whose own Workspace wins when it has one.
 * @returns the Workspace to connect, or undefined when none is registered.
 */
export function resolveEntryWorkspace(
  workspaces: readonly EntryWorkspace[],
  sessions: Readonly<Record<string, EntrySessionSummary | undefined>>,
  currentSessionId: string | undefined,
): EntryWorkspace | undefined {
  if (currentSessionId !== undefined) {
    const owner = workspaces.find(workspace => workspace.sessionIds.includes(currentSessionId))
    if (owner !== undefined) return owner
  }
  let selected: EntryWorkspace | undefined
  let selectedTime = Number.NEGATIVE_INFINITY
  for (const workspace of workspaces) {
    let latest = Number.NEGATIVE_INFINITY
    for (const sessionId of workspace.sessionIds) {
      const session = sessions[sessionId]
      if (session !== undefined) latest = Math.max(latest, session.updatedAt)
    }
    if (latest === Number.NEGATIVE_INFINITY) latest = Date.parse(workspace.createdAt)
    if (selected === undefined || latest > selectedTime) {
      selected = workspace
      selectedTime = latest
    }
  }
  return selected
}
