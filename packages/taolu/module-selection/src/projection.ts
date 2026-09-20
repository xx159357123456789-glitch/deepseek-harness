/**
 * The `taoluModules` projection unit: a pure fold of the durable
 * `taolu/modules` events and the `/modules` command lifecycle into the value a
 * client reads.
 *
 * The wire value carries the committed selection plus a `pending` flag, and
 * nothing else: a command that has been submitted but not yet settled is one
 * bit of state, and the selection a client displays optimistically is the
 * client's own echo of the user's gesture rather than a second server-side
 * value. `modules` is the committed set, so a reader never mistakes a
 * submitted-but-unapplied scope for the scope in force.
 *
 * Three events feed the fold. `command/run` names the selection a `/modules`
 * invocation asked for; `command/done` pairs with it by command id and settles
 * whether that selection is still outstanding; `taolu/modules` records the
 * selection in force. The fold is latest-wins: the last `taolu/modules` event
 * decides `modules`, an earlier one is superseded history, and a log with none
 * folds to `init` — every module selected, which is the product's default and
 * the state of every session written before this capability existed.
 *
 * The unit adds no Session event and changes no session format; it folds
 * events the command registry already writes.
 *
 * @module @deepseek-ai/dsh-taolu-module-selection/projection
 */

import { z as zod } from 'zod'
import type { ZodType } from 'zod'
import type { CommandId } from '@deepseek-ai/dsh-commands'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import { TAOLU_MODULE_IDS, parseModuleSelection, sameModuleSelection } from './modules.ts'

/**
 * The `taoluModules` projection's wire value: the selection in force and
 * whether a submitted selection has not reached the log yet. Capability
 * absence (module-selection not composed) is the key's absence, never a value.
 */
export interface TaoluModulesProjection {
  /** Module ids in force, in navigator order. */
  modules: string[]
  /** Whether a `/modules` selection has been submitted and not yet recorded. */
  pending: boolean
}

/** Host state used to derive {@link TaoluModulesProjection}. */
export interface TaoluModulesUnitState {
  /** Logged selection: the last `taolu/modules` event, or `init`'s full set. */
  modules: string[]
  /** A settled selection awaiting the next accepted in-turn pre-step, or null. */
  wanted: string[] | null
  /** The latest `/modules` invocation awaiting its paired settlement. */
  running: { commandId: CommandId; modules: string[] } | null
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionStateMap {
    /** Host fold of the logged module selection and the `/modules` lifecycle. */
    taoluModules: TaoluModulesUnitState
  }
  interface SessionProjectionMap {
    /** Session-scoped research module selection a client reads. */
    taoluModules: TaoluModulesProjection
  }
}

const taoluModulesUnitStateSchema: ZodType<TaoluModulesUnitState> = zod.object({
  modules: zod.array(zod.string()),
  wanted: zod.array(zod.string()).nullable(),
  running: zod.object({
    commandId: zod.string() as unknown as ZodType<CommandId>,
    modules: zod.array(zod.string()),
  }).strict().nullable(),
}).strict()

/** Wire payload schema of the `taoluModules` projection. */
const taoluModulesProjectionSchema: ZodType<TaoluModulesProjection> = zod.object({
  modules: zod.array(zod.string()),
  pending: zod.boolean(),
}).strict()

/** Projection of the logged module selection and the `/modules` lifecycle. */
export const taoluModulesProjectionDefinition = {
  key: 'taoluModules',
  stateVersion: 1,
  stateSchema: taoluModulesUnitStateSchema,
  init: () => ({ modules: [...TAOLU_MODULE_IDS], wanted: null, running: null }),
  apply: (state, event) => {
    if (event.type === 'command/run' && event.data.name === 'modules') {
      const args = event.data.args
      if (args === undefined) return state
      const parsed = parseModuleSelection(args)
      // An invocation the grammar refuses logs its `command/run` and settles as
      // an error without ever reaching a selection, so it contributes no
      // pending state.
      return parsed.kind === 'error'
        ? state
        : { ...state, running: { commandId: event.data.commandId, modules: [...parsed.modules] } }
    }
    if (event.type === 'command/done') {
      const running = state.running
      if (running === null || running.commandId !== event.data.commandId) return state
      const wanted = event.data.kind === 'success' && !sameModuleSelection(running.modules, state.modules)
        ? running.modules
        : null
      return { ...state, wanted, running: null }
    }
    if (event.type === 'taolu/modules') {
      return { ...state, modules: [...event.data.modules], wanted: null }
    }
    return state
  },
  wire: {
    viewSchema: taoluModulesProjectionSchema,
    view: (state) => {
      const wanted = state.running?.modules ?? state.wanted
      return {
        modules: [...state.modules],
        pending: wanted !== null && !sameModuleSelection(wanted, state.modules),
      }
    },
  },
} satisfies ProjectionDefinition<'taoluModules', TaoluModulesUnitState>
