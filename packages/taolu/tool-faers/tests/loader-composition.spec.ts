/**
 * REAL Loader composition: a package-owned `cordis.yml` names this package the
 * way a deployment row does, the vendored Loader mounts it, and the composed
 * tree carries the precheck tool and the projection. Disposal removes it,
 * which is what an unloaded plugin must do. A row whose configuration cannot
 * produce a valid reading fails the whole load.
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
import * as TaoluFaers from '../src/index.ts'
import { FAERS_TOOL_NAME } from '../src/constants.ts'
import { CONFIG_CEILINGS } from '../src/wire.ts'

const roots: string[] = []
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/**
 * Mount one package-owned composition through the vendored Loader.
 * @param config - the tool row's config block in YAML.
 * @returns the composed context with its Loader tree settled.
 */
async function loadComposition(config: string): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-faers-composition-'))
  roots.push(root)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-session'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-tool-faers'",
    '  config:',
    config,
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
    ['@deepseek-ai/dsh-tool-faers', TaoluFaers],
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

/** The shipped-bounds configuration block. */
function configBlock(): string {
  return [
    '    connectionEnvPrefix: FAERS_PG',
    `    maxRows: ${String(CONFIG_CEILINGS.maxRows)}`,
    `    maxQueryChars: ${String(CONFIG_CEILINGS.maxQueryChars)}`,
    `    requestTimeoutMs: ${String(CONFIG_CEILINGS.requestTimeoutMs)}`,
  ].join('\n')
}

describe('real Loader composition', () => {
  it('mounts the plugin row and activates the precheck tool', async () => {
    const loaded = await loadComposition(configBlock())
    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])
    expect(loaded.tools.get(FAERS_TOOL_NAME)).toBeDefined()
    // The projection registers through the same row: a client reads the key the
    // composed Session carries, and it folds this tool's name.
    const session = loaded.sessions.create(SessionId('composed'))
    expect(loaded.sessionProjections.snapshot(session).values.taoluFaers?.tool).toBe(FAERS_TOOL_NAME)
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in TaoluFaers).toBe(false)
    expect(typeof TaoluFaers.apply).toBe('function')
    expect(TaoluFaers.name).toBe('taolu-faers')
  })

  it('fails the row when the configuration cannot produce a valid reading', async () => {
    await expect(loadComposition([
      '    connectionEnvPrefix: FAERS_PG',
      '    maxRows: 0',
      `    maxQueryChars: ${String(CONFIG_CEILINGS.maxQueryChars)}`,
      `    requestTimeoutMs: ${String(CONFIG_CEILINGS.requestTimeoutMs)}`,
    ].join('\n'))).rejects.toThrow(/maxRows must be a positive integer/)
  })

  it('removes the tool when the tree is disposed', async () => {
    const loaded = await loadComposition(configBlock())
    expect(loaded.tools.get(FAERS_TOOL_NAME)).toBeDefined()
    const tools = loaded.tools
    await loaded.fiber.dispose()
    context = undefined
    expect(tools.get(FAERS_TOOL_NAME)).toBeUndefined()
  })
})
