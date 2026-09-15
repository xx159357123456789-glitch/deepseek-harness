/**
 * REAL Loader composition: a package-owned `cordis.yml` names this package the
 * way a deployment row does, the vendored Loader mounts it, and the composed
 * tree carries the tool and the projection. Disposal removes both, which is what
 * an unloaded plugin must do.
 *
 * The dictionaries are fixture files written to a temp directory per test; the
 * tool needs no service beyond `tools` and `sessionProjections`, because the
 * capability is local and offline.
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
import * as TaoluCohortDictionary from '../src/index.ts'
import { TAOLU_COHORT_TOOL_NAME } from '../src/constants.ts'
import { charlsCsvGbk } from './fixtures/charls-csv.ts'
import { buildWorkbook } from './fixtures/xlsx-writer.ts'

const roots: string[] = []
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** One fixture dictionary directory this spec owns. */
async function dictionaryDir(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-cohort-composition-'))
  roots.push(root)
  await writeFile(join(root, 'CHARLS.csv'), charlsCsvGbk())
  await writeFile(join(root, 'CLHLS.xlsx'), buildWorkbook([{
    name: 'Sheet1',
    rows: [['Variable', 'Label'], ['trueage_18', 'validated age']],
  }]))
  return root
}

/**
 * Mount one package-owned composition through the vendored Loader.
 * @param dataDir - the fixture dictionary directory the plugin configuration names.
 * @returns the composed context with its Loader tree settled.
 */
async function loadComposition(dataDir: string): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-cohort-loader-'))
  roots.push(root)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-session'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-tool-cohort-dictionary'",
    '  config:',
    `    dataDir: ${JSON.stringify(dataDir)}`,
    '    maxFileBytes: 4194304',
    '    maxRecords: 10000',
    '    maxQueryChars: 100',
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
    ['@deepseek-ai/dsh-tool-cohort-dictionary', TaoluCohortDictionary],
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
    const loaded = await loadComposition(await dictionaryDir())

    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])

    expect(loaded.tools.get(TAOLU_COHORT_TOOL_NAME)).toBeDefined()
    const session = loaded.sessions.create(SessionId('composed'))
    expect(loaded.sessionProjections.snapshot(session).values.taoluCohortDictionary).toMatchObject({
      tool: TAOLU_COHORT_TOOL_NAME,
      latest: null,
      pending: 0,
      settled: 0,
    })
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in TaoluCohortDictionary).toBe(false)
    expect(typeof TaoluCohortDictionary.apply).toBe('function')
    expect(TaoluCohortDictionary.name).toBe('taolu-cohort-dictionary')
  })

  it('fails the tree when a configured dictionary is missing', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-cohort-composition-'))
    roots.push(root)
    // inspectSources checks the CHARLS dictionary first, so its name is what
    // the activation failure reports through the Loader's entry wrapper.
    await expect(loadComposition(root)).rejects.toThrow(/CHARLS\.csv dictionary does not exist/u)
    context = undefined
  })

  it('removes the tool and the projection when the tree is disposed', async () => {
    const loaded = await loadComposition(await dictionaryDir())
    expect(loaded.tools.get(TAOLU_COHORT_TOOL_NAME)).toBeDefined()
    const session = loaded.sessions.create(SessionId('disposed'))
    const projections = loaded.sessionProjections
    const tools = loaded.tools
    await loaded.fiber.dispose()
    context = undefined
    // The registry service itself leaves with the tree; its key is what the
    // projection registration must have removed on the way out.
    expect(projections.snapshot(session).values.taoluCohortDictionary).toBeUndefined()
    expect(tools.get(TAOLU_COHORT_TOOL_NAME)).toBeUndefined()
  })
})
