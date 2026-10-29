/** Workspace selection facts and operations for automatic research-session initialization. */

import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'

/**
 * The Workspace facts an entry selection needs, read from the Workspace
 * Controller snapshot a framework hook already publishes. Only these fields
 * cross into this module: the pick needs a target, and a Workspace ranks by the
 * activity of its Sessions exactly as the shell's own cold-start pick ranks it.
 */
export interface EntryWorkspace {
  /** Workspace identity to connect. */
  readonly workspaceId: WorkspaceId
  /** Sessions this Workspace accounts for, in manual order. */
  readonly sessionIds: readonly string[]
  /** ISO-8601 creation instant, the fallback rank for a Workspace with no known Session. */
  readonly createdAt: string
}

/** What one Session's Client summary offers the target pick. */
export interface EntrySessionSummary {
  /** Last-mutation instant used to rank its Workspace. */
  readonly updatedAt: number
}

/** What the entry surface receives from the plugin that registers it. */
export interface EntryRootInjected {
  /**
   * Select an entry: resolve the target Workspace, connect it (which may reuse
   * that Workspace's existing blank Session), put the entry's preset on the
   * resulting Session, and record that this lifetime completed the entry step.
   * @param id - agent-preset id of the chosen entry.
   * @returns the refusal text when the selection did not settle, otherwise undefined.
   */
  enterEntry(id: string): Promise<string | undefined>
  /**
   * Adopt a host directory as the Workspace the next entry selection needs.
   * @returns the created Workspace, or undefined when the pick was cancelled.
   */
  chooseWorkspace(): Promise<WorkspaceId | undefined>
  /**
   * Provision the default Workspace of a zero-Workspace deployment: list the
   * host home, create `taolu-workspace` under it (an existing directory is the
   * target as much as a fresh one), and register it. A native-only composition
   * serves the pick verb instead of browse, so provisioning bows out silently
   * and the manual directory step stays the path there.
   * @returns the failure text the surface shows, or undefined when the
   *   Workspace settled or the composition keeps the manual step.
   */
  provisionWorkspace(): Promise<string | undefined>
}
