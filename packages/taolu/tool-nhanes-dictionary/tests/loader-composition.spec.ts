/**
 * REAL Loader composition: a package-owned `cordis.yml` names this package the
 * way a deployment row does, the vendored Loader mounts it, and the composed
 * tree carries the tool and the projection. Disposal removes both, which is
 * what an unloaded plugin must do.
 *
 * The dictionary is the shared NHANES fixture; the tool needs no service
 * beyond `tools` and `sessionProjections`, because the capability is local and
 * offline.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as TaoluNhanesDictionary from '../src/index.ts'
import { TAOLU_NHANES_TOOL_NAME } from '../src/constants.ts'

/** The shared fixture dictionary this spec mounts the plugin against. */
const FIXTURE = fileURLToPath(new URL('../../nhanes-dictionary/tests/fixtures/dictionary.json', import.meta.url))

const roots: string[] = []
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/**
 * Mount one package-owned composition through the vendored Loader.
 * @param dataPath - the dictionary file the plugin configuration names.
 * @returns the composed context with its Loader tree settled.
 */
async function loadComposition(dataPath: string): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-nhanes-loader-'))
  roots.push(root)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-session'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-tool-nhanes-dictionary'",
    '  config:',
    `    dataPath: ${JSON.stringify(dataPath)}`,
    '    maxFileBytes: 1048576',
    '    maxRecords: 20000',
    '    maxQueryChars: 200',
    '    maxMatches: 500',
    '    maxFieldChars: 4096',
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
    ['@deepseek-ai/dsh-tool-nhanes-dictionary', TaoluNhanesDictionary],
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

/**
 * Every `code` on a refused mount's failure chain.
 *
 * The Loader wraps a row's own typed error, so the plugin's stable code is the
 * innermost one and the message alone does not carry it.
 */
function failureCodes(error: unknown): string[] {
  const codes: string[] = []
  const visited = new Set<unknown>()
  const visit = (current: unknown): void => {
    if (!(current instanceof Error) || visited.has(current)) return
    visited.add(current)
    const code = (current as { code?: unknown }).code
    if (typeof code === 'string') codes.push(code)
    if (current instanceof AggregateError) for (const member of current.errors) visit(member)
    visit(current.cause)
  }
  visit(error)
  return codes
}

describe('real Loader composition', () => {
  it('mounts the plugin row and activates the tool and the projection', async () => {
    const loaded = await loadComposition(FIXTURE)

    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])

    expect(loaded.tools.get(TAOLU_NHANES_TOOL_NAME)).toBeDefined()
    const session = loaded.sessions.create(SessionId('composed'))
    expect(loaded.sessionProjections.snapshot(session).values.taoluNhanesDictionary).toMatchObject({
      tool: TAOLU_NHANES_TOOL_NAME,
      latest: null,
      pending: 0,
      settled: 0,
    })
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in TaoluNhanesDictionary).toBe(false)
    expect(typeof TaoluNhanesDictionary.apply).toBe('function')
    expect(TaoluNhanesDictionary.name).toBe('taolu-nhanes-dictionary')
  })

  it('fails the tree when the configured dictionary is missing', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-nhanes-composition-'))
    roots.push(root)
    const failure = await loadComposition(join(root, 'absent-nhanes.json')).then(
      () => { throw new Error('the mount succeeded from a dictionary that cannot be read') },
      (error: unknown) => error as Error,
    )
    expect(failureCodes(failure)).toContain('SOURCE_MISSING')
    context = undefined
  })

  it('removes the tool and the projection when the tree is disposed', async () => {
    const loaded = await loadComposition(FIXTURE)
    expect(loaded.tools.get(TAOLU_NHANES_TOOL_NAME)).toBeDefined()
    const session = loaded.sessions.create(SessionId('disposed'))
    const projections = loaded.sessionProjections
    const tools = loaded.tools
    await loaded.fiber.dispose()
    context = undefined
    expect(projections.snapshot(session).values.taoluNhanesDictionary).toBeUndefined()
    expect(tools.get(TAOLU_NHANES_TOOL_NAME)).toBeUndefined()
  })
})
