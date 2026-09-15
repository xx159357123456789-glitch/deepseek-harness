// @vitest-environment jsdom
/**
 * The inject declaration versus what the plugin body actually reads.
 *
 * Everything else in this package's suites hands the plugin an assembled
 * context, so a service read that is missing from `inject` never runs a
 * dependency check there — the bench provides the service either way. A real
 * browser does check: a Cordis fiber reading an undeclared sibling-provided
 * service throws `cannot get property "<name>" without inject`, which is a client
 * that blocks the user forever. This suite derives the read side from the module
 * under test's own source and the declared side from its exported `inject`, so
 * dropping `'remote'` from that list turns it red.
 *
 * Why a live boot of the plugin is not the evidence used here: the real check
 * runs when a row is created through the Loader, and the roster this package's
 * suites can start is the web profile's, which carries no taolu row. Handing the
 * Loader a hand-built roster is a documented option (`ClientRoster.of`), but
 * nothing here has shown it boots these rows, so it is not claimed. The browser
 * half is verified on the real product by the architect; this suite is the
 * regression guard that fails at unit speed.
 *
 * Reading a service by property and by `ctx.get` are different contracts, and
 * only the first is a dependency:
 * - `ctx.<name>` goes through the fiber, which throws when the name is not in
 *   `inject` — so every property read this module makes must be declared.
 * - `ctx.get('<name>')` returns `undefined` when no provider is mounted
 *   (`vendor/cordis/src/reflect.ts`), which is why `packages/AGENTS.md` reserves
 *   it for optional services. It is not required to be declared, so this suite
 *   only reports it.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { inject } from '../src/client/index.ts'

/** The plugin body module whose reads must be covered by its own declaration. */
const SOURCE = resolve(process.cwd(), 'packages/client/ui-taolu-research/src/client/index.ts')

/** The module source, read once for every check below. */
const source = readFileSync(SOURCE, 'utf8')

/**
 * Members the framework mixes onto every context, plus the members a context
 * carries of its own. Cordis mixes the first group onto the services it composes
 * rather than onto the context object itself, so a fresh context does not
 * enumerate them; the second group (`logger`, `events`, `reflect`, `registry`,
 * `root`, `fiber`, `baseUrl`) are own members of `Context` and never throw on
 * read (`vendor/cordis/src/reflect.ts` returns a present own member before it
 * considers the inject scope). Listing both is what keeps this inventory from
 * turning a legal `ctx.logger` or `ctx.fiber` into a false red. A name is only
 * listed here when it is framework surface: service names must never appear,
 * because then a genuinely undeclared read would be silently skipped.
 */
const FRAMEWORK_MEMBERS: readonly string[] = [
  // reflect service (vendor/cordis/src/reflect.ts)
  'get', 'set', 'provide', 'accessor', 'mixin',
  // fiber service (same module)
  'runtime', 'effect',
  // registry service (same module)
  'inject', 'plugin',
  // events service (same module)
  'on', 'once', 'parallel', 'emit', 'serial', 'bail', 'waterfall',
  // timer service (vendor/timer/src/index.ts)
  'timeout', 'interval', 'throttle', 'debounce', 'setTimeout', 'setInterval',
  // Context's own members (vendor/cordis/src/context.ts)
  'logger', 'events', 'reflect', 'registry', 'root', 'fiber', 'baseUrl',
]

/** The framework member names, resolved once. */
const FRAMEWORK = new Set(FRAMEWORK_MEMBERS)

/**
 * Service names the module reads as a property (`ctx.<name>`), which the fiber
 * checks against `inject`.
 * @returns the distinct names, in first-appearance order.
 */
function propertyReads(): string[] {
  const names: string[] = []
  for (const match of source.matchAll(/\bctx\.([A-Za-z_$][\w$]*)/g)) {
    const name = match[1]
    if (name === undefined || FRAMEWORK.has(name) || names.includes(name)) continue
    names.push(name)
  }
  return names
}

/**
 * Service names the module reads explicitly (`ctx.get('<name>')`), which return
 * `undefined` when unmounted instead of throwing.
 * @returns the distinct names, in first-appearance order.
 */
function explicitReads(): string[] {
  const names: string[] = []
  for (const match of source.matchAll(/\bctx\.get\(\s*'([^']+)'/g)) {
    const name = match[1]
    if (name === undefined || names.includes(name)) continue
    names.push(name)
  }
  return names
}

describe('the inject declaration', () => {
  it('names every service the plugin body reads through ctx', () => {
    const reads = propertyReads()

    // The read this suite exists for, named explicitly rather than left to the
    // corpus: the browser blocked every entry until `'remote'` was declared, and
    // a scan that silently matched nothing would report the rest as satisfied.
    expect(reads).toContain('remote')
    expect(reads.filter(name => !inject.includes(name))).toEqual([])
  })

  it('declares no service the body does not read', () => {
    const reads = new Set([...propertyReads(), ...explicitReads()])

    // Sub-path faces (`remote.agentPresets`) are consumers of a declared
    // container service and have no `ctx.<name>` read of their own.
    expect(inject.filter(name => !reads.has(name) && !name.includes('.'))).toEqual([])
  })

  it('reports the optional services the body reads without requiring a declaration', () => {
    // Recorded rather than required. `ctx.get` returns `undefined` when no
    // provider is mounted (`vendor/cordis/src/reflect.ts`), which is why
    // `packages/AGENTS.md` reserves it for optional services — so demanding a
    // declaration for each of these would reject a legal composition.
    // The expected list moves in lockstep with the source, so it is a mirror
    // rather than an independent check: a newly added optional read turns this
    // red until the literal is updated. That is deliberate — it keeps a new
    // optional read a reviewed decision instead of an invisible one.
    expect(explicitReads()).toEqual(['sessions', 'workspaces', 'uiWorkspace'])
  })
})
