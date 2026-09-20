/**
 * The `taoluModules` fold: what the client reads after a `/modules`
 * invocation, an applied selection, and a log that carries neither.
 *
 * The fixtures are real events appended to a real `Session`, so the spec also
 * pins that the new event type is appendable as log-only state — no surface
 * operation, no envelope marker — and that the fold reads the envelopes the
 * session actually produces.
 */

import { describe, expect, it } from 'vitest'
import { CommandId } from '@deepseek-ai/dsh-commands'
import { Session, SessionId, type SessionEvent } from '@deepseek-ai/dsh-session'
import { TAOLU_MODULE_IDS } from '../src/modules.ts'
import { taoluModulesProjectionDefinition } from '../src/projection.ts'
import type { TaoluModulesProjection, TaoluModulesUnitState } from '../src/projection.ts'

/** Fold a committed event list through the unit under test. */
function fold(events: readonly SessionEvent[]): TaoluModulesUnitState {
  let state: TaoluModulesUnitState = taoluModulesProjectionDefinition.init()
  for (const event of events) state = taoluModulesProjectionDefinition.apply(state, event)
  return state
}

/** The wire value of one folded state, validated as a client receives it. */
function view(state: TaoluModulesUnitState): TaoluModulesProjection {
  return taoluModulesProjectionDefinition.wire.viewSchema.parse(
    taoluModulesProjectionDefinition.wire.view(state),
  )
}

/** A session carrying the given events, appended through the real log. */
function logOf(
  append: (session: Session) => void,
): { events: readonly SessionEvent[]; session: Session } {
  const session = Session.create(SessionId('taolu-modules-fold'))
  append(session)
  return { events: session.snapshotEvents(), session }
}

/** One `/modules` invocation's `command/run` record. */
function run(session: Session, commandId: string, args: string | undefined): void {
  session.append('command/run', {
    commandId: CommandId(commandId),
    name: 'modules',
    ...args === undefined ? {} : { args },
    source: { kind: 'user' },
  })
}

/** One `/modules` invocation's paired settlement. */
function done(session: Session, commandId: string, kind: 'success' | 'error'): void {
  session.append('command/done', { commandId: CommandId(commandId), kind })
}

describe('the taoluModules projection', () => {
  it('starts with every module selected and nothing pending', () => {
    const state = fold([])

    expect(state).toEqual({ modules: [...TAOLU_MODULE_IDS], wanted: null, running: null })
    expect(view(state)).toEqual({ modules: [...TAOLU_MODULE_IDS], pending: false })
  })

  it('reports a selection submitted during an open turn as pending until it is logged', () => {
    const { events } = logOf((session) => {
      run(session, 'cmd-1', ' gbd')
      done(session, 'cmd-1', 'success')
    })

    // The command settled, but nothing has recorded the scope change yet.
    expect(view(fold(events))).toEqual({ modules: [...TAOLU_MODULE_IDS], pending: true })
  })

  it('clears pending when the selection reaches the log', () => {
    const { events } = logOf((session) => {
      run(session, 'cmd-1', 'gbd')
      done(session, 'cmd-1', 'success')
      session.append('taolu/modules', { modules: ['gbd'] })
    })

    expect(view(fold(events))).toEqual({ modules: ['gbd'], pending: false })
  })

  it('reports an immediately committed selection as settled, not pending', () => {
    // Between turns the plugin appends the selection inside the handler, so its
    // `taolu/modules` lands between `command/run` and `command/done`.
    const { events } = logOf((session) => {
      run(session, 'cmd-1', 'gbd,mr')
      session.append('taolu/modules', { modules: ['gbd', 'mr'] })
      done(session, 'cmd-1', 'success')
    })

    expect(view(fold(events))).toEqual({ modules: ['gbd', 'mr'], pending: false })
  })

  it('drops a failed invocation rather than leaving it pending forever', () => {
    const { events } = logOf((session) => {
      run(session, 'cmd-1', 'gbd')
      done(session, 'cmd-1', 'error')
    })

    expect(view(fold(events))).toEqual({ modules: [...TAOLU_MODULE_IDS], pending: false })
  })

  it('ignores an invocation the grammar refuses, and its settlement', () => {
    const { events } = logOf((session) => {
      run(session, 'cmd-1', 'nhanes')
      done(session, 'cmd-1', 'success')
    })

    expect(view(fold(events))).toEqual({ modules: [...TAOLU_MODULE_IDS], pending: false })
  })

  it('ignores an invocation that records no input', () => {
    const { events } = logOf((session) => {
      run(session, 'cmd-1', undefined)
      done(session, 'cmd-1', 'success')
    })

    expect(view(fold(events))).toEqual({ modules: [...TAOLU_MODULE_IDS], pending: false })
  })

  it('takes the last logged selection, whatever earlier ones said', () => {
    const { events } = logOf((session) => {
      session.append('taolu/modules', { modules: ['gbd'] })
      session.append('taolu/modules', { modules: ['literature', 'mr'] })
      run(session, 'cmd-1', 'all')
      done(session, 'cmd-1', 'success')
      session.append('taolu/modules', { modules: [...TAOLU_MODULE_IDS] })
    })

    expect(view(fold(events))).toEqual({ modules: [...TAOLU_MODULE_IDS], pending: false })
  })

  it('pairs a settlement with its own invocation only', () => {
    const { events } = logOf((session) => {
      run(session, 'cmd-1', 'gbd')
      run(session, 'cmd-2', 'mr')
      done(session, 'cmd-1', 'success')
    })

    // The latest invocation is still outstanding, so the scope stays pending.
    expect(view(fold(events))).toEqual({ modules: [...TAOLU_MODULE_IDS], pending: true })
  })

  it('leaves unrelated events at the same state reference', () => {
    const session = Session.create(SessionId('taolu-modules-unrelated'))
    session.append('turn/start', { turn: 1 })
    session.append('command/run', { commandId: CommandId('cmd-9'), name: 'plan', args: 'on', source: { kind: 'user' } })
    session.append('command/done', { commandId: CommandId('cmd-9'), kind: 'success' })
    const state = taoluModulesProjectionDefinition.init()

    for (const event of session.snapshotEvents()) {
      expect(taoluModulesProjectionDefinition.apply(state, event)).toBe(state)
    }
  })

  it('validates both schemas strictly', () => {
    const state = fold([])

    expect(taoluModulesProjectionDefinition.stateSchema.safeParse(state).success).toBe(true)
    expect(taoluModulesProjectionDefinition.stateSchema.safeParse({ ...state, extra: 1 }).success).toBe(false)
    expect(taoluModulesProjectionDefinition.wire.viewSchema.safeParse(view(state)).success).toBe(true)
    expect(taoluModulesProjectionDefinition.wire.viewSchema.safeParse({ modules: [], pending: false, extra: 1 }).success).toBe(false)
    expect(taoluModulesProjectionDefinition.key).toBe('taoluModules')
    expect(taoluModulesProjectionDefinition.stateVersion).toBe(1)
  })
})
