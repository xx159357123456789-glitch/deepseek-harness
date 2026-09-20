/**
 * REAL Loader composition: a package-owned `cordis.yml` names this package the
 * way a deployment row does, the vendored Loader mounts it, and the composed
 * tree carries the tool and the projection. Disposal removes it, which is what
 * an unloaded plugin must do.
 *
 * The data root is a fixture directory written per test, so this spec
 * exercises composition, activation checks, registration, and teardown — not
 * the scan.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as TaoluNetworkPharmacology from '../src/index.ts'
import { TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME } from '../src/constants.ts'
import { writeDataRoot, type FixtureDataRoot } from './fixtures/data-root.ts'

const roots: string[] = []
const fixtures: FixtureDataRoot[] = []
let context: Context | undefined

/** The messages of one error and its cause chain, for assertions a wrapper survives. */
function errorChain(error: unknown): string {
  const parts: string[] = []
  for (let current: unknown = error; current !== undefined && current !== null; current = (current as { cause?: unknown }).cause) {
    parts.push(current instanceof Error ? current.message : String(current))
  }
  return parts.join(' <- ')
}

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
  await Promise.all(fixtures.splice(0).map(fixture => fixture.cleanup()))
})

/**
 * Mount one package-owned composition through the vendored Loader.
 * @param dataRoot - the fixture directory the plugin configuration names.
 * @returns the composed context with its Loader tree settled.
 */
async function loadComposition(dataRoot: string): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-netpharm-composition-'))
  roots.push(root)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-session'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-tool-network-pharmacology'",
    '  config:',
    `    dataRoot: ${JSON.stringify(dataRoot)}`,
    '    maxFileBytes: 8388608',
    '    maxRows: 20000',
    '    maxQueryChars: 200',
    '    maxMatches: 50',
    '    requestTimeoutMs: 5000',
    '',
  ].join('\n'))

  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-session', SessionStore],
    ['@deepseek-ai/dsh-session-projection', SessionProjectionRegistry],
    ['@deepseek-ai/dsh-system-prompt', SystemPrompt],
    ['@deepseek-ai/dsh-tools', ToolRuntime],
    ['@deepseek-ai/dsh-tool-network-pharmacology', TaoluNetworkPharmacology],
  ])
  context.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as unknown as NonNullable<typeof context.loader.internal>
  await context.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(configPath).href },
  })
  await context.loader.await()
  return context
}

describe('real Loader composition', () => {
  it('mounts the plugin row and activates the tool', async () => {
    const fixture = await writeDataRoot()
    fixtures.push(fixture)
    const loaded = await loadComposition(fixture.root)

    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])
    expect(loaded.tools.get(TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME)).toBeDefined()
    // The projection registers through the same row: a client reads the key the
    // composed Session carries, and it folds this tool's name.
    const session = loaded.sessions.create(SessionId('composed'))
    expect(loaded.sessionProjections.snapshot(session).values.taoluNetworkPharmacology?.tool)
      .toBe(TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME)
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in TaoluNetworkPharmacology).toBe(false)
    expect(typeof TaoluNetworkPharmacology.apply).toBe('function')
    expect(TaoluNetworkPharmacology.name).toBe('taolu-network-pharmacology')
  })

  it('fails the load when a required source is absent from the data root', async () => {
    const fixture = await writeDataRoot({ omit: ['BATMAN-TCM'] })
    fixtures.push(fixture)
    const failure = await loadComposition(fixture.root).then(() => undefined, (error: unknown) => error)
    expect(failure).toBeDefined()
    // The Loader may wrap the plugin error, so the assertion walks the cause
    // chain to the activation check's own message.
    expect(errorChain(failure)).toContain('no workbook named for BATMAN')
  })

  it('removes the tool when the tree is disposed', async () => {
    const fixture = await writeDataRoot()
    fixtures.push(fixture)
    const loaded = await loadComposition(fixture.root)
    expect(loaded.tools.get(TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME)).toBeDefined()
    const tools = loaded.tools
    await loaded.fiber.dispose()
    context = undefined
    // The service leaves with the tree; its registry key is what the tool's
    // registration must have removed on the way out.
    expect(tools.get(TAOLU_NETWORK_PHARMACOLOGY_TOOL_NAME)).toBeUndefined()
  })
})
