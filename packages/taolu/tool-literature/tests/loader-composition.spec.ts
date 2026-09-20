/**
 * REAL Loader composition: a package-owned `cordis.yml` names this package the
 * way a deployment row does, the vendored Loader mounts it, and the composed
 * tree carries the three tools and the projection. One request then runs
 * through the composed registry against a fixture `ctx.web` service, and
 * disposal removes every contribution.
 *
 * The second composition omits the `web` service: the plugin declares it as an
 * injection, so the row stays pending and neither the tools nor the projection
 * key exists — activation fails loud instead of degrading silently.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { createToolResultMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import SessionStore, { SessionId } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { WebRuntime } from '@deepseek-ai/dsh-web'
import * as TaoluLiterature from '../src/index.ts'
import {
  TAOLU_LIT_DECOMPOSE_TOOL_NAME,
  TAOLU_LIT_EXECUTE_TOOL_NAME,
  TAOLU_LIT_EXPAND_TOOL_NAME,
  TAOLU_LIT_TOOL_NAME,
} from '../src/constants.ts'
import { esearchResponse, esummaryResponse, stubWeb } from './fixtures/stub.ts'

const roots: string[] = []
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** The fixture PubMed answers one composed call reads. */
function fixtureWeb(): WebRuntime {
  return stubWeb((request) => {
    const term = request.url.searchParams.get('term') ?? ''
    if (request.url.pathname.endsWith('esummary.fcgi')) {
      return esummaryResponse(request.url, { 1: { title: 'Breast cancer bibliometrics', source: 'J Biblio', pubdate: '2021' } })
    }
    if (term.includes('"bibliometrics"')) return esearchResponse(request.url, 400, ['1'])
    return esearchResponse(request.url, 500)
  }).web
}

/**
 * Mount one package-owned composition through the vendored Loader.
 * @param withWeb - whether this composition supplies the `web` service.
 * @returns the composed context with its Loader tree settled.
 */
async function loadComposition(withWeb: boolean): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-literature-composition-'))
  roots.push(root)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-session'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-tool-literature'",
    '  config:',
    '    pubmedBaseUrl: https://eutils.example/entrez/eutils/',
    '    pubmedRequestTimeoutMs: 1000',
    '    pubmedMaxTopArticles: 2',
    '    pubmedMaxSimilarTopics: 2',
    '    pubmedMaxTitleChars: 200',
    '    pubmedMaxSourceChars: 80',
    '    pubmedMaxResponseChars: 65536',
    '    maxQueryChars: 100',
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
    ['@deepseek-ai/dsh-tool-literature', TaoluLiterature],
  ])
  context.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as unknown as NonNullable<typeof context.loader.internal>
  if (withWeb) {
    // The plugin declares `web` as an injected service; this composition
    // supplies a fixture provider before the row mounts, exactly as a
    // deployment supplies one.
    context.provide('web', fixtureWeb())
  }
  await context.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(configPath).href },
  })
  await context.loader.await()
  return context
}

describe('real Loader composition', () => {
  it('mounts the plugin row and activates the three tools and the projection', async () => {
    const loaded = await loadComposition(true)

    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])

    expect(loaded.tools.get(TAOLU_LIT_DECOMPOSE_TOOL_NAME)).toBeDefined()
    expect(loaded.tools.get(TAOLU_LIT_EXPAND_TOOL_NAME)).toBeDefined()
    expect(loaded.tools.get(TAOLU_LIT_EXECUTE_TOOL_NAME)).toBeDefined()
    // The historical single-tool name is no longer offered; the projection
    // still folds the sessions that carry it.
    expect(loaded.tools.get(TAOLU_LIT_TOOL_NAME)).toBeUndefined()
    const session = loaded.sessions.create(SessionId('composed'))
    expect(loaded.sessionProjections.snapshot(session).values.taoluLit).toMatchObject({
      metaVersion: 1,
      draft: null,
      plan: null,
      run: null,
      pending: 0,
      settled: 0,
    })
  })

  it('runs the three steps in order and serves the record through the projection', async () => {
    const loaded = await loadComposition(true)
    const callId = ToolCallId('composed-call')
    const executed = await loaded.tools.execute({
      callId,
      name: TAOLU_LIT_EXECUTE_TOOL_NAME,
      arguments: { topic: 'breast cancer', query: '(breast cancer)', primaryTerm: 'breast cancer' },
      signal: new AbortController().signal,
    })
    expect(executed.isError).toBe(false)

    // What the model reads.
    const text = executed.content.map(block => block.type === 'text' ? block.text : '').join('')
    expect(text).toContain('检索式：(breast cancer)')
    expect(text).toContain('文献量：500 篇')
    expect(text).toContain('限制：')
    expect(executed.value).toMatchObject({ outcome: 'completed', tool: TAOLU_LIT_EXECUTE_TOOL_NAME })

    // What a client reads: the same call and result, folded from the durable
    // events the loop writes.
    const session = loaded.sessions.create(SessionId('literature-call'))
    const call = session.append('tool/call', {
      turn: 1,
      step: 1,
      callId,
      name: TAOLU_LIT_EXECUTE_TOOL_NAME,
      arguments: '{"topic":"breast cancer","query":"(breast cancer)","primaryTerm":"breast cancer"}',
    })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId, content: executed.content, isError: false }),
      ...executed.error?.info ? { error: executed.error.info } : {},
      ...executed.meta !== undefined ? { meta: executed.meta } : {},
    }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })

    const projected = loaded.sessionProjections.snapshot(session).values.taoluLit
    expect(projected?.run).toMatchObject({
      callId: 'composed-call',
      tool: TAOLU_LIT_EXECUTE_TOOL_NAME,
      status: 'completed',
      input: { topic: 'breast cancer', query: '(breast cancer)', primaryTerm: 'breast cancer' },
      outcome: 'completed',
      topic: 'breast cancer',
    })
    expect(projected?.run?.volume?.totalResults).toBe(500)
    expect(projected?.settled).toBe(1)
    expect(projected?.pending).toBe(0)
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in TaoluLiterature).toBe(false)
    expect(typeof TaoluLiterature.apply).toBe('function')
    expect(TaoluLiterature.name).toBe('taolu-literature')
    expect(TaoluLiterature.inject).toEqual(['tools', 'web', 'sessionProjections'])
  })

  it('registers nothing when the composition carries no web service', async () => {
    const loaded = await loadComposition(false)
    // The row stays pending on its injection: no tool reaches the registry and
    // no projection key exists, so the model is never offered a tool that
    // cannot run.
    expect(loaded.tools.get(TAOLU_LIT_DECOMPOSE_TOOL_NAME)).toBeUndefined()
    expect(loaded.tools.get(TAOLU_LIT_EXPAND_TOOL_NAME)).toBeUndefined()
    expect(loaded.tools.get(TAOLU_LIT_EXECUTE_TOOL_NAME)).toBeUndefined()
    const session = loaded.sessions.create(SessionId('unwired'))
    expect(loaded.sessionProjections.snapshot(session).values.taoluLit).toBeUndefined()
  })

  it('removes every tool and the projection when the tree is disposed', async () => {
    const loaded = await loadComposition(true)
    expect(loaded.tools.get(TAOLU_LIT_EXECUTE_TOOL_NAME)).toBeDefined()
    const session = loaded.sessions.create(SessionId('disposed'))
    const projections = loaded.sessionProjections
    const tools = loaded.tools
    await loaded.fiber.dispose()
    context = undefined
    // The registry service itself leaves with the tree; its key is what the
    // projection registration must have removed on the way out.
    expect(projections.snapshot(session).values.taoluLit).toBeUndefined()
    expect(tools.get(TAOLU_LIT_DECOMPOSE_TOOL_NAME)).toBeUndefined()
    expect(tools.get(TAOLU_LIT_EXPAND_TOOL_NAME)).toBeUndefined()
    expect(tools.get(TAOLU_LIT_EXECUTE_TOOL_NAME)).toBeUndefined()
  })
})
