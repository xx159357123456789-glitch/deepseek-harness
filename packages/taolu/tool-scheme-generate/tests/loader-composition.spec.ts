/**
 * REAL Loader composition: a package-owned `cordis.yml` names this package the
 * way a deployment row does, the vendored Loader mounts it, and the composed
 * tree carries the tool and the projection. Disposal removes it, which is what
 * an unloaded plugin must do.
 *
 * The template assets are fixtures written to a temp directory per test, so
 * this spec exercises composition, registration, and teardown — not filling.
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
import * as TaoluSchemeGenerate from '../src/index.ts'
import { TAOLU_SCHEME_TOOL_NAME } from '../src/constants.ts'
import { cleanupAssetRoots, writeAssets } from './fixtures/assets.ts'

const roots: string[] = []
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
  await cleanupAssetRoots()
})

/**
 * Mount one package-owned composition through the vendored Loader.
 * @param config - the fixture-asset configuration the plugin row names.
 * @returns the composed context with its Loader tree settled.
 */
async function loadComposition(config: { templatesDir: string; manifestPath: string; outputDir: string }): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-scheme-composition-'))
  roots.push(root)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-session'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-tool-scheme-generate'",
    '  config:',
    `    templatesDir: ${JSON.stringify(config.templatesDir)}`,
    `    manifestPath: ${JSON.stringify(config.manifestPath)}`,
    `    outputDir: ${JSON.stringify(config.outputDir)}`,
    '    maxValueChars: 2000',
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
    ['@deepseek-ai/dsh-tool-scheme-generate', TaoluSchemeGenerate],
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
  it('mounts the plugin row and activates the tool and the projection', async () => {
    const { config } = await writeAssets({ paragraphs: [['研究对象是{{研究对象}}。']] })
    const loaded = await loadComposition(config)
    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])
    expect(loaded.tools.get(TAOLU_SCHEME_TOOL_NAME)).toBeDefined()
    // The projection registers through the same row: a client reads the key the
    // composed Session carries, and it folds this tool's name.
    const session = loaded.sessions.create(SessionId('composed'))
    expect(loaded.sessionProjections.snapshot(session).values.taoluScheme?.tool).toBe(TAOLU_SCHEME_TOOL_NAME)
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in TaoluSchemeGenerate).toBe(false)
    expect(typeof TaoluSchemeGenerate.apply).toBe('function')
    expect(TaoluSchemeGenerate.name).toBe('taolu-scheme-generate')
    expect(TaoluSchemeGenerate.inject).toEqual(['tools', 'sessionProjections'])
  })

  it('fails activation when the manifest or a template file is missing', async () => {
    const missingManifest = await writeAssets({ paragraphs: [['x']] })
    await rm(missingManifest.config.manifestPath)
    await expect(loadComposition(missingManifest.config)).rejects.toThrow(/manifest/)

    const missingTemplate = await writeAssets({ paragraphs: [['x']] }, {}, { omitFile: true })
    await expect(loadComposition(missingTemplate.config)).rejects.toThrow(/示例方案\.docx/)
  })

  it('removes the tool when the tree is disposed', async () => {
    const { config } = await writeAssets({ paragraphs: [['研究对象是{{研究对象}}。']] })
    const loaded = await loadComposition(config)
    expect(loaded.tools.get(TAOLU_SCHEME_TOOL_NAME)).toBeDefined()
    const tools = loaded.tools
    await loaded.fiber.dispose()
    context = undefined
    expect(tools.get(TAOLU_SCHEME_TOOL_NAME)).toBeUndefined()
  })
})
