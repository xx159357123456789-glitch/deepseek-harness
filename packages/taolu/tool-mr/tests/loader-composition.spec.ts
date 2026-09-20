/**
 * REAL Loader composition: a package-owned `cordis.yml` names this package the
 * way a deployment row does, the vendored Loader mounts it, and the composed
 * tree carries the tool and the projection. Disposal removes it, which is what
 * an unloaded plugin must do.
 *
 * The catalogs are fixtures written to a temp directory per test, so this spec
 * exercises composition, registration, and teardown — not retrieval.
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
import * as TaoluMr from '../src/index.ts'
import { TAOLU_MR_TOOL_NAME } from '../src/constants.ts'
import { buildWorkbook, type SheetSpec } from './fixtures/xlsx-writer.ts'

const roots: string[] = []
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

const CATALOG: SheetSpec = {
  name: 'Sheet1',
  rows: [['Phenotype Code', 'Phenotype Description'], ['G6_PARKINSON', "Parkinson's disease"]],
}

/**
 * Write the three catalog files a configuration needs; every file must exist
 * at activation, so even the unused ones here are real.
 */
async function catalogDir(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-mr-loader-'))
  roots.push(root)
  await Promise.all([
    writeFile(join(root, 'UKB.xlsx'), buildWorkbook([CATALOG])),
    writeFile(join(root, 'EBI.xlsx'), buildWorkbook([CATALOG])),
    writeFile(join(root, 'Finngen-R12.xlsx'), buildWorkbook([CATALOG])),
  ])
  return root
}

/**
 * Mount one package-owned composition through the vendored Loader.
 * @param dir - the fixture catalog directory the plugin configuration names.
 * @returns the composed context with its Loader tree settled.
 */
async function loadComposition(dir: string): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-mr-composition-'))
  roots.push(root)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-session'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-tool-mr'",
    '  config:',
    `    catalogDir: ${JSON.stringify(dir)}`,
    '    maxFileBytes: 4194304',
    '    maxRows: 120000',
    '    maxQueryChars: 200',
    '    maxMatches: 8',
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
    ['@deepseek-ai/dsh-tool-mr', TaoluMr],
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
    const loaded = await loadComposition(await catalogDir())
    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])
    expect(loaded.tools.get(TAOLU_MR_TOOL_NAME)).toBeDefined()
    // The projection registers through the same row: a client reads the key the
    // composed Session carries, and it folds this tool's name.
    const session = loaded.sessions.create(SessionId('composed'))
    expect(loaded.sessionProjections.snapshot(session).values.taoluMr?.tool).toBe(TAOLU_MR_TOOL_NAME)
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in TaoluMr).toBe(false)
    expect(typeof TaoluMr.apply).toBe('function')
    expect(TaoluMr.name).toBe('taolu-mr')
  })

  it('fails activation when a configured catalog is missing', async () => {
    const dir = await catalogDir()
    const { rm: remove } = await import('node:fs/promises')
    await remove(join(dir, 'EBI.xlsx'))
    await expect(loadComposition(dir)).rejects.toThrow(/EBI\.xlsx/)
  })

  it('removes the tool when the tree is disposed', async () => {
    const loaded = await loadComposition(await catalogDir())
    expect(loaded.tools.get(TAOLU_MR_TOOL_NAME)).toBeDefined()
    const tools = loaded.tools
    await loaded.fiber.dispose()
    context = undefined
    expect(tools.get(TAOLU_MR_TOOL_NAME)).toBeUndefined()
  })
})
