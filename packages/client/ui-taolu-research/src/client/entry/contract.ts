/**
 * The entry surface's contract: the four entries, and the two operations the
 * presentation may ask of the plugin.
 *
 * Every data fact the surface renders arrives through a framework share — copy
 * through the locale seat, workspaces and the current Session through the global
 * standard hooks, "has an entry been chosen" through the declared store. This
 * module therefore carries only what no share can derive: the entry roster
 * itself, and the two product operations behind its controls.
 */

import type { WorkspaceId } from '@deepseek-ai/dsh-api-workspace-controller/client'

/** One entry the product offers, paired with the preset id its session runs. */
export interface EntryOption {
  /** Agent-preset id, which is the entry's whole identity (see DEC-023). */
  readonly id: string
  /** Localized dictionary key naming the entry. */
  readonly labelKey: 'entry.yunying' | 'entry.shouqian' | 'entry.fangan' | 'entry.shouhou'
}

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

/**
 * The four entries, in the order the roster ships them. The ids are the preset
 * ids `packages/bundle/taolu-web/presets/` defines; the labels are dictionary
 * keys, so no user-visible text lives here.
 */
export const ENTRY_OPTIONS: readonly EntryOption[] = [
  { id: 'yunying', labelKey: 'entry.yunying' },
  { id: 'shouqian', labelKey: 'entry.shouqian' },
  { id: 'fangan', labelKey: 'entry.fangan' },
  { id: 'shouhou', labelKey: 'entry.shouhou' },
]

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
   * Return to the entry surface: forget that this lifetime completed the entry
   * step and drop the current Session selection. The conversation stays in
   * history, where it is still reachable and keeps its own preset label.
   * @returns completion.
   */
  changeMode(): Promise<void>
}
