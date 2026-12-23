#!/usr/bin/env node
import assert from 'node:assert/strict'
import { TAOLU_MODULE_IDS as all } from '../../../packages/taolu/module-selection/src/modules.ts'
import { taoluModulesProjectionDefinition as fold } from '../../../packages/taolu/module-selection/src/projection.ts'

const scopes = [all, ['gbd'], ['geo'], ['gbd', 'geo']]
const inputs = new Map([
  ['all', all], ['gbd', scopes[1]], ['geo', scopes[2]], [' geo,gbd,geo ', scopes[3]],
  ['gbd,', null], ['unknown', null], [undefined, null],
])
const history = []
let checked = 0

function expected() {
  const commit = history.findLastIndex(e => e.type === 'taolu/modules')
  const modules = history[commit]?.data.modules ?? all
  const latest = history.findLast(e => e.type === 'command/run' && inputs.get(e.data.args))
  const done = latest && history.findLastIndex(e =>
    e.type === 'command/done' && e.data.commandId === latest.data.commandId)
  const outstanding = latest && (done === -1 || (done > commit && history[done].data.kind === 'success'))
  return { modules, pending: Boolean(outstanding && inputs.get(latest.data.args).join() !== modules.join()) }
}

function explore(state, remaining, started, open) {
  assert.deepEqual(fold.wire.view(state), expected())
  checked++
  if (!remaining) return

  function step(type, data, count = started, active = open) {
    const event = { type, data }
    history.push(event)
    explore(fold.apply(structuredClone(state), event), remaining - 1, count, active)
    history.pop()
  }

  for (const modules of scopes) step('taolu/modules', { modules })
  if (started < 2) {
    const commandId = String(started + 1)
    for (const args of inputs.keys()) {
      step('command/run', { name: 'modules', commandId, args }, started + 1, [...open, commandId])
    }
  }
  for (const commandId of open) {
    const run = history.find(e => e.type === 'command/run' && e.data.commandId === commandId)
    for (const kind of inputs.get(run.data.args) ? ['success', 'error'] : ['error']) {
      step('command/done', { commandId, kind }, started, open.filter(id => id !== commandId))
    }
  }
}

try {
  explore(fold.init(), 5, 0, [])
  console.log('PASS taoluModules:', checked, 'prefixes through depth 5')
} catch (error) {
  console.error('Counterexample:', JSON.stringify(history))
  throw error
}
