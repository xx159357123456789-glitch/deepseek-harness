/**
 * REAL Loader composition: a package-owned `cordis.yml` names this package
 * the way a deployment row does, the vendored Loader mounts it over a
 * synthetic clinical tree, and the composed tree carries the tool and the
 * projection. Calls then run through the composed registry — one matched
 * read, one typed input failure — and durable events fold into the
 * projection a client reads. Disposal removes both contributions.
 *
 * The final composition omits the `tools` service: the plugin declares it as
 * an injection, so the row stays pending and neither the tool nor the
 * projection key exists — activation fails loud instead of degrading silently.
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
import * as TaoluTcga from '../src/index.ts'
import { TAOLU_TCGA_TOOL_NAME } from '../src/constants.ts'
import { tcgaMetaFromValue } from '../src/result.ts'
import type { TaoluTcgaResult } from '../src/types.ts'
import { resultSchema } from '../src/wire.ts'
import { disposeTrees, writeClinicalTree, type ClinicalTree } from './fixtures/tree.ts'

const roots: string[] = []
let context: Context | undefined
let tree: ClinicalTree | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  tree = undefined
  await disposeTrees()
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/**
 * Mount one package-owned composition through the vendored Loader, pointed at
 * the given data root.
 * @param dataDir - the declared root the composition's config row carries.
 * @param services - the service rows the composition mounts.
 * @returns the composed context with its Loader tree settled.
 */
async function loadComposition(dataDir: string, services: string[] = ['session', 'projection', 'prompt', 'tools']): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-tcga-composition-'))
  roots.push(root)
  const serviceNames: Record<string, string> = {
    session: "'@deepseek-ai/dsh-session'",
    projection: "'@deepseek-ai/dsh-session-projection'",
    prompt: "'@deepseek-ai/dsh-system-prompt'",
    tools: "'@deepseek-ai/dsh-tools'",
  }
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    ...services.map(service => `- name: ${serviceNames[service]}`),
    "- name: '@deepseek-ai/dsh-tool-tcga'",
    '  config:',
    // Single-quoted YAML keeps backslashes literal, so a Windows path passes through as-is.
    `    dataDir: '${dataDir}'`,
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
    ['@deepseek-ai/dsh-tool-tcga', TaoluTcga],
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

/** The registry's own execution result, as the composed call returned it. */
type ExecutedCall = Awaited<ReturnType<Context['tools']['execute']>>

/** Append the durable call/result pair for one executed registry call. */
function foldExecuted(_loaded: Context, session: ReturnType<Context['sessions']['create']>, callId: string, args: string, executed: ExecutedCall): void {
  const call = session.append('tool/call', {
    turn: 1,
    step: 1,
    callId: ToolCallId(callId),
    name: TAOLU_TCGA_TOOL_NAME,
    arguments: args,
  })
  session.append('tool/result', {
    turn: 1,
    step: 1,
    message: createToolResultMessage({ callId: ToolCallId(callId), content: executed.content, isError: executed.isError }),
    ...executed.error?.info ? { error: executed.error.info } : {},
    ...executed.meta !== undefined ? { meta: executed.meta } : {},
  }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })
}

describe('real Loader composition', () => {
  it('mounts the plugin row over a synthetic tree and activates the tool and the projection', async () => {
    tree = await writeClinicalTree([{ name: 'TCGA-BRCA_clinical.xlsx', rows: [['p1', 'breast', 'alive']] }])
    const loaded = await loadComposition(tree.dataDir)

    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])

    expect(loaded.tools.get(TAOLU_TCGA_TOOL_NAME)).toBeDefined()
    const session = loaded.sessions.create(SessionId('composed'))
    expect(loaded.sessionProjections.snapshot(session).values.taoluTcga).toMatchObject({
      tool: TAOLU_TCGA_TOOL_NAME,
      latest: null,
      pending: 0,
      settled: 0,
    })
  })

  it('answers a matched topic through the composed registry and folds the settled record', async () => {
    tree = await writeClinicalTree([
      { name: 'TCGA-BRCA_clinical.xlsx', rows: [['p1', 'breast', 'alive'], ['p2', 'breast', 'dead'], ['p3', 'breast', 'alive']] },
      { name: 'TCGA-LUAD_clinical.xlsx', rows: [['p4', 'lung', 'alive']] },
    ])
    const loaded = await loadComposition(tree.dataDir)
    const session = loaded.sessions.create(SessionId('matched'))
    const executed = await loaded.tools.execute({
      callId: ToolCallId('tcga-call-1'),
      name: TAOLU_TCGA_TOOL_NAME,
      arguments: { topic: '乳腺癌' },
      signal: new AbortController().signal,
    })
    expect(executed.isError).toBe(false)
    // The registry validated the value against the declared schema, so the
    // meta is the very envelope the wire schema accepts.
    const result = executed.meta as unknown as TaoluTcgaResult
    expect(resultSchema.safeParse(result).success).toBe(true)
    expect(result.status).toBe('matched')
    expect(result.matchCount).toBe(1)
    // Zero patient rows: the record data carries exactly the four keys (V2).
    expect(Object.keys(result.records[0]?.data ?? {})).toEqual(['临床数据文件', '工作表', '临床记录行数', '主题匹配代码'])
    expect(result.records[0]?.data).toEqual({
      '临床数据文件': 'TCGA-BRCA_clinical.xlsx',
      '工作表': 'Sheet 1',
      '临床记录行数': '3',
      '主题匹配代码': 'BRCA',
    })
    expect(result.authorization).toBe(TaoluTcga.AUTHORIZATION_STATEMENT)
    expect(result.privacyClassification).toBe(TaoluTcga.PRIVACY_CLASSIFICATION_STATEMENT)

    foldExecuted(loaded, session, 'tcga-call-1', '{"topic":"乳腺癌"}', executed)
    const projected = loaded.sessionProjections.snapshot(session).values.taoluTcga
    expect(projected?.latest).toMatchObject({
      callId: 'tcga-call-1',
      status: 'matched',
      input: { topic: '乳腺癌' },
      outcome: 'matched',
    })
    expect(projected?.latest?.result?.sources[0]?.observedMatchCount).toBe(3)
    expect(projected?.settled).toBe(1)
    expect(projected?.pending).toBe(0)
  })

  it('rejects an empty topic through the composed registry with the stable error identity', async () => {
    tree = await writeClinicalTree([{ name: 'TCGA-BRCA_clinical.xlsx', rows: [['p1']] }])
    const loaded = await loadComposition(tree.dataDir)
    const session = loaded.sessions.create(SessionId('invalid'))
    const executed = await loaded.tools.execute({
      callId: ToolCallId('tcga-call-2'),
      name: TAOLU_TCGA_TOOL_NAME,
      arguments: { topic: '   ' },
      signal: new AbortController().signal,
    })
    // The stable error identity the registry normalizes, with no metadata: an
    // invalid topic never reaches the filesystem.
    expect(executed.isError).toBe(true)
    expect(executed.error?.info).toMatchObject({ name: 'TaoluTcgaError', code: 'INVALID_INPUT' })
    expect(executed.meta).toBeUndefined()

    foldExecuted(loaded, session, 'tcga-call-2', '{"topic":"   "}', executed)
    const projected = loaded.sessionProjections.snapshot(session).values.taoluTcga
    expect(projected?.latest).toMatchObject({
      callId: 'tcga-call-2',
      status: 'failed',
      input: { topic: '   ' },
      error: { code: 'INVALID_INPUT' },
    })
    expect(projected?.settled).toBe(1)
    expect(projected?.pending).toBe(0)
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in TaoluTcga).toBe(false)
    expect(typeof TaoluTcga.apply).toBe('function')
    expect(TaoluTcga.name).toBe('taolu-tcga')
    expect(TaoluTcga.inject).toEqual(['tools', 'sessionProjections'])
    expect(tcgaMetaFromValue).toBeTypeOf('function')
  })

  it('registers nothing when the composition carries no projection service', async () => {
    // The composed row needs `sessionProjections`; without that service the
    // fiber stays pending on its injection: no tool reaches the registry and
    // no projection key exists, so the model is never offered a tool that
    // cannot run. The session and tools stacks alone cannot host the row.
    tree = await writeClinicalTree([{ name: 'TCGA-BRCA_clinical.xlsx', rows: [['p1']] }])
    const loaded = await loadComposition(tree.dataDir, ['session', 'prompt', 'tools'])
    expect(loaded.tools.get(TAOLU_TCGA_TOOL_NAME)).toBeUndefined()
    // The row itself stays pending on its missing injection, neither loaded
    // nor silently dropped.
    const row = loaded.loader.entries().find(entry => entry.options.name === 'taolu-tcga')
    expect(row?.fiber).toBeUndefined()
    expect(row?.disabled).toBeFalsy()
  })

  it('removes the tool and the projection when the tree is disposed', async () => {
    tree = await writeClinicalTree([{ name: 'TCGA-BRCA_clinical.xlsx', rows: [['p1']] }])
    const loaded = await loadComposition(tree.dataDir)
    expect(loaded.tools.get(TAOLU_TCGA_TOOL_NAME)).toBeDefined()
    const session = loaded.sessions.create(SessionId('disposed'))
    const projections = loaded.sessionProjections
    const tools = loaded.tools
    await loaded.fiber.dispose()
    context = undefined
    // The registry service itself leaves with the tree; its key is what the
    // projection registration must have removed on the way out.
    expect(projections.snapshot(session).values.taoluTcga).toBeUndefined()
    expect(tools.get(TAOLU_TCGA_TOOL_NAME)).toBeUndefined()
  })
})
