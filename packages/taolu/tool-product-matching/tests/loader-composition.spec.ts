/**
 * REAL Loader composition: a package-owned `cordis.yml` names this package the
 * way a deployment row does — with no `config`, because the capability is
 * zero-configuration — the vendored Loader mounts it, and the composed tree
 * carries the tool and settles a call. Disposal removes it, which is what an
 * unloaded plugin must do.
 *
 * The product catalogue compiles into `@deepseek-ai/dsh-product-matching`, so
 * this spec exercises composition, registration, and teardown against the
 * real data with no fixture and no temp asset.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as TaoluProductMatching from '../src/index.ts'
import { TAOLU_PRODUCT_MATCH_TOOL_NAME } from '../src/constants.ts'

const roots: string[] = []
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/**
 * Mount one package-owned composition through the vendored Loader.
 * @returns the composed context with its Loader tree settled.
 */
async function loadComposition(): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-product-matching-composition-'))
  roots.push(root)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-tool-product-matching'",
    '',
  ].join('\n'))

  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-system-prompt', SystemPrompt],
    ['@deepseek-ai/dsh-tools', ToolRuntime],
    ['@deepseek-ai/dsh-tool-product-matching', TaoluProductMatching],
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
  it('mounts the zero-config plugin row and settles a call', async () => {
    const loaded = await loadComposition()
    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])
    expect(loaded.tools.get(TAOLU_PRODUCT_MATCH_TOOL_NAME)).toBeDefined()
    const result = await loaded.tools.execute({
      callId: 'composed-1' as never,
      name: TAOLU_PRODUCT_MATCH_TOOL_NAME,
      arguments: {
        profile: {
          role: '硕士在读',
          disease: '三阴性乳腺癌',
          goal: '毕业',
          data_situation: '有测序数据',
          budget: '10W内',
          timeline: '1年内',
          has_degree_delivery: '是',
        },
      },
      signal: new AbortController().signal,
    })
    expect(result.isError).toBe(false)
    expect((result.value as { status: string }).status).toBe('matched')
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in TaoluProductMatching).toBe(false)
    expect(typeof TaoluProductMatching.apply).toBe('function')
    expect(TaoluProductMatching.name).toBe('taolu-product-matching')
    expect(TaoluProductMatching.inject).toEqual(['tools'])
  })

  it('removes the tool when the tree is disposed', async () => {
    const loaded = await loadComposition()
    expect(loaded.tools.get(TAOLU_PRODUCT_MATCH_TOOL_NAME)).toBeDefined()
    const tools = loaded.tools
    await loaded.fiber.dispose()
    context = undefined
    expect(tools.get(TAOLU_PRODUCT_MATCH_TOOL_NAME)).toBeUndefined()
  })
})
