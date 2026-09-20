/**
 * REAL Loader composition: a package-owned `cordis.yml` names this package the
 * way a deployment row does, the vendored Loader mounts it, and the composed
 * tree carries all four tools and the projection. Disposal removes them, which
 * is what an unloaded plugin must do.
 *
 * The checkout is the checked-in fixture; the spec exercises composition,
 * registration, and teardown — not retrieval.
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
import * as TaoluQa from '../src/index.ts'
import { TAOLU_QA_TOOL_NAMES } from '../src/constants.ts'
import { CONFIG_CEILINGS } from '../src/wire.ts'
import { SERVICE_ROOT } from './fixtures/service.ts'

const roots: string[] = []
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/**
 * Mount one package-owned composition through the vendored Loader.
 * @param qaServiceRoot - the checkout the plugin configuration names.
 * @returns the composed context with its Loader tree settled.
 */
async function loadComposition(qaServiceRoot: string): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-qa-composition-'))
  roots.push(root)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-session'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-tool-qa'",
    '  config:',
    `    qaServiceRoot: ${JSON.stringify(qaServiceRoot)}`,
    `    maxTextChars: ${String(CONFIG_CEILINGS.maxTextChars)}`,
    `    maxAnswerItems: ${String(CONFIG_CEILINGS.maxAnswerItems)}`,
    `    maxKnowledgeEntries: ${String(CONFIG_CEILINGS.maxKnowledgeEntries)}`,
    `    maxPmids: ${String(CONFIG_CEILINGS.maxPmids)}`,
    `    maxFieldChars: ${String(CONFIG_CEILINGS.maxFieldChars)}`,
    `    maxAnswerFileBytes: ${String(CONFIG_CEILINGS.maxAnswerFileBytes)}`,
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
    ['@deepseek-ai/dsh-tool-qa', TaoluQa],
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
  it('mounts the plugin row and activates all four tools and the projection', async () => {
    const loaded = await loadComposition(SERVICE_ROOT)

    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])

    for (const tool of TAOLU_QA_TOOL_NAMES) expect(loaded.tools.get(tool)).toBeDefined()
    const session = loaded.sessions.create(SessionId('composed'))
    expect(loaded.sessionProjections.snapshot(session).values.taoluQa).toMatchObject({
      metaVersion: 1,
      latest: null,
      pending: 0,
      settled: 0,
    })
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in TaoluQa).toBe(false)
    expect(typeof TaoluQa.apply).toBe('function')
    expect(TaoluQa.name).toBe('taolu-qa')
  })

  it('fails the row when the configured checkout cannot be used', async () => {
    // The row is applied during composition, so an unusable checkout fails the
    // whole load rather than exposing tools that would fail on their first call.
    await expect(loadComposition(join(SERVICE_ROOT, 'absent'))).rejects.toThrow(/src\/answer\.ts is not a readable file/u)
  })

  it('removes the tools and the projection when the tree is disposed', async () => {
    const loaded = await loadComposition(SERVICE_ROOT)
    expect(loaded.tools.get('qa_answer')).toBeDefined()
    const session = loaded.sessions.create(SessionId('disposed'))
    const projections = loaded.sessionProjections
    const tools = loaded.tools
    await loaded.fiber.dispose()
    context = undefined
    // The registry service itself leaves with the tree; its key is what the
    // projection registration must have removed on the way out.
    expect(projections.snapshot(session).values.taoluQa).toBeUndefined()
    for (const tool of TAOLU_QA_TOOL_NAMES) expect(tools.get(tool)).toBeUndefined()
  })
})
