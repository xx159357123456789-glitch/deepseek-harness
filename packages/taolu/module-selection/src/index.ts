/**
 * `@deepseek-ai/dsh-taolu-module-selection`: which of the taolu workbench's
 * twelve research modules a session covers.
 *
 * The selection is logged state, not process state. `/modules <all|id,id,…>`
 * replaces the whole selection, the `taolu/modules` event records it, and the
 * `taoluModules` projection folds it back on resume and fork. A selection
 * submitted during an open turn stays pending until the next accepted in-turn
 * pre-step, so one step's request assembly and its tool calls never run under a
 * scope that changed halfway through; between turns the change is committed
 * immediately, because no further pre-step will run until another prompt starts
 * a turn. The open-turn fold of the `turnBoundary` projection is that idle
 * signal.
 *
 * Three surfaces read the selection and none of them re-derives it:
 *
 * - the `taolu:modules` prompt section states the scope in force, and renders
 *   nothing at all while every module is selected;
 * - the skill visibility contribution refuses a skill whose module is not
 *   selected, which is what narrows the model-facing catalog and the `skill`
 *   loader together. It is registered with the `skills` registry rather than
 *   enforced by the section, so the section's prose and the catalog cannot
 *   disagree: the same set decides both;
 * - the `taoluModules` projection serves the browser workbench.
 *
 * The tool catalog is deliberately untouched. Trimming it would churn the
 * request prefix on every selection change, and the visibility seam already
 * carries the load-bearing half of the restriction.
 *
 * Agent Note:
 * - .agents/notes/implemented/feature/2026-09-16-module-selection-chat-scope.md
 *
 * @module @deepseek-ai/dsh-taolu-module-selection
 */

import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import type { CommandDefinitionId } from '@deepseek-ai/dsh-commands'
import type {} from '@deepseek-ai/dsh-session-projection'
import type {} from '@deepseek-ai/dsh-skill'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type { Session } from '@deepseek-ai/dsh-session'
import { parseModuleSelection, renderModuleSection, sameModuleSelection, TAOLU_SKILL_MODULES, everyModuleSelected } from './modules.ts'
import { taoluModulesProjectionDefinition } from './projection.ts'

// The public surface is the plugin protocol plus the module vocabulary it
// decides on: a reader that has to name a module, list the twelve, or type the
// `taoluModules` wire value reads it here, because this package publishes no
// separate types-only outlet.
export {
  everyModuleSelected,
  parseModuleSelection,
  renderModuleSection,
  sameModuleSelection,
  taoluModule,
  TAOLU_MODULE_GROUPS,
  TAOLU_MODULE_IDS,
  TAOLU_MODULES,
  TAOLU_SKILL_MODULES,
} from './modules.ts'
export type { ModuleSelection, TaoluModule, TaoluModuleGroup, TaoluModuleId } from './modules.ts'
export {
  taoluModulesProjectionDefinition,
} from './projection.ts'
export type { TaoluModulesProjection, TaoluModulesUnitState } from './projection.ts'

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * The whole selected module set from this point on: log-only, non-surface,
     * whole-value replace. The last `taolu/modules` wins, and a log with none
     * folds to every module selected through the projection unit's `init`.
     *
     * Adding this member is a vocabulary addition rather than a structural
     * format change, so `SESSION_FORMAT_VERSION` does not move. The event
     * carries no `ignorable` marker: a build that does not know this type
     * refuses the log instead of reconstructing a session under the wrong
     * scope, which is the correct failure for a fact that decides what the
     * model may answer from.
     */
    'taolu/modules': { modules: string[] }
  }
}

/** Stable Cordis plugin name. */
export const name = 'taolu-module-selection'

/** Services this plugin contributes to. */
export const inject = ['systemPrompt', 'sessionProjections', 'skills']

/** The `/modules` definition identity, which is what a client keys its behavior on. */
const DEFINITION_ID = brandString<CommandDefinitionId>('@deepseek-ai/dsh-taolu-module-selection')

/** What one selection attempt did to the logged state. */
type SelectionOutcome = 'committed' | 'queued' | 'cancelled' | 'noop'

/** The module list as a result text names it. */
function describeSelection(modules: readonly string[]): string {
  return everyModuleSelected(modules) ? 'every module' : modules.join(', ')
}

/**
 * Register the module scope: the `taolu/modules` event vocabulary, the
 * `taoluModules` projection, the `/modules` command, the `taolu:modules` prompt
 * section, and the skill visibility contribution.
 * @param ctx - context carrying `systemPrompt`, `sessionProjections`, and `skills`.
 */
export function apply(ctx: Context): void {
  /** Latest selection per session awaiting the next accepted in-turn pre-step. */
  const pendingIntents = new WeakMap<Session, { modules: readonly string[] }>()

  /** Read the logged selection or fail at the first service access. */
  const loggedModules = (session: Session): readonly string[] => {
    const state = ctx.sessionProjections.stateOf(session, 'taoluModules')
    if (state === undefined) throw new Error('taolu-module-selection requires the taoluModules session projection')
    return state.modules
  }

  /** The selection this session is governed by right now: a pending one already wins over the log. */
  const selectionOf = (session: Session): readonly string[] =>
    pendingIntents.get(session)?.modules ?? loggedModules(session)

  /**
   * Whether a turn is open. The fold is the idle signal rather than agent
   * status, which stays `running` through post-turn checkpointing, when no
   * further in-turn pre-step runs.
   */
  const hasOpenTurn = (session: Session): boolean => {
    const state = ctx.sessionProjections.stateOf(session, 'turnBoundary')
    if (state === undefined) throw new Error('taolu-module-selection requires the turnBoundary session projection')
    return state.openTurnStartSeq !== null
  }

  /**
   * Select the modules this session covers, at the same boundary the plan-mode
   * service uses for its own logged switch.
   * @param agent - the agent whose session to scope.
   * @param modules - the replacement selection, in navigator order.
   * @returns what happened: `committed` (logged now), `queued` (awaiting the
   * next accepted in-turn pre-step), `cancelled` (a pending opposite selection
   * was cleared and the logged set already matches), or `noop` (the selection
   * in force or already pending is this one).
   */
  const set = (agent: Agent, modules: readonly string[]): SelectionOutcome => {
    const session = agent.session
    const pending = pendingIntents.get(session)
    const target = pending?.modules ?? loggedModules(session)
    if (sameModuleSelection(target, modules)) return 'noop'
    if (hasOpenTurn(session)) {
      pendingIntents.set(session, { modules })
      return sameModuleSelection(loggedModules(session), modules) ? 'cancelled' : 'queued'
    }
    // No open turn: commit now. Delete only after the append succeeds, so a
    // failed durable write leaves the selection retryable rather than dropped.
    if (sameModuleSelection(loggedModules(session), modules)) {
      pendingIntents.delete(session)
      return 'cancelled'
    }
    session.append('taolu/modules', { modules: [...modules] })
    pendingIntents.delete(session)
    return 'committed'
  }

  /** Append one pending selection before the next request assembly. */
  const onBoundary = (session: Session): void => {
    const pending = pendingIntents.get(session)
    if (pending === undefined) return
    if (sameModuleSelection(loggedModules(session), pending.modules)) {
      pendingIntents.delete(session)
      return
    }
    session.append('taolu/modules', { modules: [...pending.modules] })
    pendingIntents.delete(session)
  }

  ctx.sessionProjections.register(taoluModulesProjectionDefinition)

  // The section states the scope; it never trims the catalog. `TEAM_POLICY` is
  // the deployment-composition policy position: it sits after the persona and
  // before every per-tool section, so the scope is read before the tool
  // guidance it restricts. `PLAN_POLICY` would fold a scope ban into plan
  // mode's own block, and the remaining positions in that band name unrelated
  // features. Equal orders sort by section name, so sharing a position cannot
  // reorder anything unpredictably.
  ctx.systemPrompt.section({
    name: 'taolu:modules',
    order: ctx.systemPrompt.getSectionOrder('TEAM_POLICY'),
    text: (context) => {
      const agent = context.agent
      return agent === undefined ? '' : renderModuleSection(selectionOf(agent.session))
    },
  })

  // The visibility seam is what makes the scope load-bearing: a skill whose
  // module is not selected disappears from the model-facing catalog and from
  // the `skill` tool in the same read. It reads the same selection the section
  // reads, so the prose and the catalog cannot disagree while a selection is
  // still awaiting its append. A skill in no module is never gated, a caller
  // without an agent (a cold-session catalog read) sees the full catalog, and
  // the read is per call rather than cached, so a selection change takes effect
  // on the next read without invalidating any catalog.
  ctx.skills.registerVisibility(() => ({
    name: 'taolu-modules',
    visible: (skill, view) => {
      const agent = view.agent
      if (agent === undefined) return true
      const owner = TAOLU_SKILL_MODULES[skill.name]
      return owner === undefined || selectionOf(agent.session).includes(owner)
    },
  }))

  // Pre-step is outside `Session.append` publication, so it can append the
  // log-only scope event inside an open turn without re-entering the session. A
  // failed append remains pending for a later accepted in-turn pre-step, and
  // the section above already reads the pending selection, so the step that
  // could not be recorded still runs under the scope the user chose.
  ctx.on('agent/pre-step', async ({ agent, signal }, next): Promise<PreStepDecision> => {
    const decision = await next()
    const pending = pendingIntents.get(agent.session)
    if (decision.kind === 'reject' || signal.aborted || pending === undefined) return decision
    try {
      onBoundary(agent.session)
    } catch (error) {
      ctx.logger.warn('dsh-taolu-module-selection: failed to append the selected modules at step start: %o', error)
    }
    return decision
  })

  // The command child activates only when a command registry is composed.
  ctx.inject(['commands'], (commandCtx) => {
    commandCtx.commands.register({
      definitionId: DEFINITION_ID,
      name: 'modules',
      description: 'Choose which research modules this session covers',
      input: { hint: '<all|id,id,…>' },
      handler: ({ agent, rawInput }) => {
        const parsed = parseModuleSelection(rawInput)
        if (parsed.kind === 'error') return { kind: 'error', text: parsed.text }
        const described = describeSelection(parsed.modules)
        switch (set(agent, parsed.modules)) {
          case 'committed':
            return { kind: 'success', text: `Scoped this session to ${described}.` }
          case 'queued':
            return { kind: 'success', text: `Scoping this session to ${described} (applies from the next step).` }
          case 'cancelled':
          case 'noop':
            return { kind: 'success', text: `Already scoped to ${described}.` }
        }
      },
    })
  })
}
