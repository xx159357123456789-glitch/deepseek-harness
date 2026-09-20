/**
 * REAL Loader composition: a package-owned composition row names this package
 * the way a deployment does, the vendored Loader mounts it, and the composed
 * tree carries the tool and the projection. Disposal removes it, which is what
 * an unloaded plugin must do.
 *
 * No database participates: the tool registers, but the specs never execute a
 * call against a live source.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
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
import * as TaoluMimic from '../src/index.ts'
import { TAOLU_MIMIC_TOOL_NAME } from '../src/constants.ts'

const roots: string[] = []
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/**
 * Mounts one composition row for this package over a fixture knowledge base.
 * @returns the composed context with its Loader tree settled.
 */
async function loadComposition(): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-mimic-composition-'))
  roots.push(root)
  const icdPath = join(root, 'icd_codes.json')
  await writeFile(icdPath, JSON.stringify([{ disease_name: '脓毒症 (Sepsis)', icd_codes: [{ code: 'A41.9' }] }]))
  const templateDir = join(root, 'sql')
  await mkdir(templateDir)
  await writeFile(join(templateDir, 'first_icu.sql'), 'SELECT 1;\n')
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-session'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-tool-mimic'",
    '  config:',
    '    connectionEnvPrefix: MIMIC_PG',
    '    sourceId: mimic-fixture',
    '    sourceLocator: mimic://fixture',
    '    sourceVersion: MIMIC-IV 3.0',
    `    icdCodesPath: ${JSON.stringify(icdPath)}`,
    `    sqlTemplateDir: ${JSON.stringify(templateDir)}`,
    '    sslMode: disable',
    '    connectTimeoutMs: 1000',
    '    statementTimeoutMs: 1000',
    '    maxConcurrentCalls: 1',
    '    maxIcdCodesBytes: 65536',
    '    maxIcdDiseaseNames: 16',
    '    maxSqlTemplateFiles: 8',
    '    maxSqlTemplateBytes: 65536',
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
    ['@deepseek-ai/dsh-tool-mimic', TaoluMimic],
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
    const loaded = await loadComposition()

    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])

    expect(loaded.tools.get(TAOLU_MIMIC_TOOL_NAME)).toBeDefined()
    // The projection registers through the same row: a client reads the key the
    // composed Session carries, and it folds this tool's name.
    const session = loaded.sessions.create(SessionId('composed'))
    expect(loaded.sessionProjections.snapshot(session).values.taoluMimic?.tool).toBe(TAOLU_MIMIC_TOOL_NAME)
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in TaoluMimic).toBe(false)
    expect(typeof TaoluMimic.apply).toBe('function')
    expect(TaoluMimic.name).toBe('taolu-mimic')
  })

  it('removes the tool when the tree is disposed', async () => {
    const loaded = await loadComposition()
    const tools = loaded.tools
    expect(tools.get(TAOLU_MIMIC_TOOL_NAME)).toBeDefined()
    await loaded.fiber.dispose()
    context = undefined
    // The registry service itself leaves with the tree; its map is what the
    // tool registration must have removed on the way out.
    expect(tools.get(TAOLU_MIMIC_TOOL_NAME)).toBeUndefined()
  })
})
