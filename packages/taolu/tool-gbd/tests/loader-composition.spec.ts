/**
 * REAL Loader composition: a package-owned `cordis.yml` names this package the
 * way a deployment row does, the vendored Loader mounts it, and the composed
 * tree carries the tool and the projection. Disposal removes both, which is what
 * an unloaded plugin must do.
 *
 * The workbook is a fixture written to a temp directory per test; the `web`
 * service the tool declares is a stub registered before the Loader mounts, so
 * this spec exercises composition, registration, and teardown — not retrieval.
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
import type { WebFetchResult, WebRuntime } from '@deepseek-ai/dsh-web'
import * as TaoluGbd from '../src/index.ts'
import { TAOLU_GBD_TOOL_NAME } from '../src/constants.ts'
import { buildWorkbook } from './fixtures/xlsx-writer.ts'

const roots: string[] = []
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** One fixture workbook path in a directory this spec owns. */
async function workbookPath(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-gbd-loader-'))
  roots.push(root)
  const path = join(root, 'GBD.xlsx')
  await writeFile(path, buildWorkbook([{ name: 'Sheet1', rows: [['\u75be\u75c5\uff08Diseases\uff09'], ['\u7ed3\u6838\uff08Tuberculosis\uff09']] }]))
  return path
}

/** A `ctx.web` stub; this spec asserts composition, never retrieval. */
function webStub(): WebRuntime {
  return {
    async fetch(): Promise<WebFetchResult> {
      return { url: 'stub', statusCode: 200, truncated: false, body: { kind: 'text', content: '{}' } }
    },
  } as unknown as WebRuntime
}

/**
 * Mount one package-owned composition through the vendored Loader.
 * @param dataPath - the fixture workbook the plugin configuration names.
 * @returns the composed context with its Loader tree settled.
 */
async function loadComposition(dataPath: string): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-gbd-composition-'))
  roots.push(root)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-session'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-tool-gbd'",
    '  config:',
    `    dataPath: ${JSON.stringify(dataPath)}`,
    '    maxWorkbookBytes: 4194304',
    '    maxWorkbookRows: 50',
    '    maxRowColumns: 8',
    '    maxCellChars: 200',
    '    maxQueryChars: 100',
    '    maxMatchCandidates: 8',
    '    pubmedRequestTimeoutMs: 1000',
    '    pubmedMaxArticles: 4',
    '    pubmedMaxTitleChars: 200',
    '    pubmedMaxAbstractChars: 400',
    '    pubmedMaxSourceChars: 80',
    '    pubmedMaxResponseChars: 65536',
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
    ['@deepseek-ai/dsh-tool-gbd', TaoluGbd],
  ])
  context.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as unknown as NonNullable<typeof context.loader.internal>
  // The tool declares `web` as an injected service; this composition supplies a
  // stub before the row mounts, exactly as a deployment supplies a provider.
  context.provide('web', webStub())
  await context.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(configPath).href },
  })
  await context.loader.await()
  return context
}

describe('real Loader composition', () => {
  it('mounts the plugin row and activates the tool and the projection', async () => {
    const loaded = await loadComposition(await workbookPath())

    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])

    expect(loaded.tools.get(TAOLU_GBD_TOOL_NAME)).toBeDefined()
    const session = loaded.sessions.create(SessionId('composed'))
    expect(loaded.sessionProjections.snapshot(session).values.taoluGbd).toMatchObject({
      tool: TAOLU_GBD_TOOL_NAME,
      latest: null,
      pending: 0,
      settled: 0,
    })
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in TaoluGbd).toBe(false)
    expect(typeof TaoluGbd.apply).toBe('function')
    expect(TaoluGbd.name).toBe('taolu-gbd')
  })

  it('removes the tool and the projection when the tree is disposed', async () => {
    const loaded = await loadComposition(await workbookPath())
    expect(loaded.tools.get(TAOLU_GBD_TOOL_NAME)).toBeDefined()
    const session = loaded.sessions.create(SessionId('disposed'))
    const projections = loaded.sessionProjections
    const tools = loaded.tools
    await loaded.fiber.dispose()
    context = undefined
    // The registry service itself leaves with the tree; its key is what the
    // projection registration must have removed on the way out.
    expect(projections.snapshot(session).values.taoluGbd).toBeUndefined()
    expect(tools.get(TAOLU_GBD_TOOL_NAME)).toBeUndefined()
  })
})
