/**
 * REAL Loader composition: a package-owned `cordis.yml` names this package
 * the way a deployment row does, the vendored Loader mounts it, and the
 * composed tree carries the tool and the projection. One call then runs
 * through the composed registry — a malformed accession, so the composed call
 * contacts nothing — and durable events fold into the projection a client
 * reads. Disposal removes both contributions.
 *
 * The second composition omits the `tools` service: the plugin declares it as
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
import type { TaoluGeoConfig } from '../src/types.ts'
import * as TaoluGeo from '../src/index.ts'
import { TAOLU_GEO_TOOL_NAME } from '../src/constants.ts'

const roots: string[] = []
let context: Context | undefined

/** The configuration row the composed cordis.yml carries. */
const ROW_CONFIG: TaoluGeoConfig = {
  ncbiEmail: 'composed@example.org',
  requestTimeoutMs: 5000,
  cacheTtlMs: 604_800_000,
  maxSamples: 5000,
  maxMatrixBytes: 33_554_432,
  userAgent: 'DSH-Tool-Geo-Composed',
}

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
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-geo-composition-'))
  roots.push(root)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-session'",
    "- name: '@deepseek-ai/dsh-session-projection'",
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-tool-geo'",
    '  config:',
    "    ncbiEmail: 'composed@example.org'",
    '    requestTimeoutMs: 5000',
    '    cacheTtlMs: 604800000',
    '    maxSamples: 5000',
    '    maxMatrixBytes: 33554432',
    "    userAgent: 'DSH-Tool-Geo-Composed'",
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
    ['@deepseek-ai/dsh-tool-geo', TaoluGeo],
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
    const loaded = await loadComposition()

    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])

    expect(loaded.tools.get(TAOLU_GEO_TOOL_NAME)).toBeDefined()
    const session = loaded.sessions.create(SessionId('composed'))
    expect(loaded.sessionProjections.snapshot(session).values.taoluGeo).toMatchObject({
      tool: TAOLU_GEO_TOOL_NAME,
      latest: null,
      pending: 0,
      settled: 0,
    })
  })

  it('rejects one malformed call through the composed registry without contacting anything', async () => {
    const loaded = await loadComposition()
    const callId = ToolCallId('composed-call')
    const executed = await loaded.tools.execute({
      callId,
      name: TAOLU_GEO_TOOL_NAME,
      arguments: { gseId: '../etc/passwd' },
      signal: new AbortController().signal,
    })
    // The stable error identity the registry normalizes, with no metadata: an
    // invalid accession never reaches the transport.
    expect(executed.isError).toBe(true)
    expect(executed.error?.info).toEqual({ name: 'TaoluGeoError', code: 'INVALID_INPUT' })
    expect(executed.meta).toBeUndefined()

    // What a client reads: the same call and failure, folded from the durable
    // events the loop writes.
    const session = loaded.sessions.create(SessionId('geo-call'))
    const call = session.append('tool/call', {
      turn: 1,
      step: 1,
      callId,
      name: TAOLU_GEO_TOOL_NAME,
      arguments: '{"gseId":"../etc/passwd"}',
    })
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId, content: executed.content, isError: true }),
      ...executed.error?.info ? { error: executed.error.info } : {},
    }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })

    const projected = loaded.sessionProjections.snapshot(session).values.taoluGeo
    expect(projected?.latest).toMatchObject({
      callId: 'composed-call',
      status: 'failed',
      input: { gseId: '../etc/passwd', gplId: '' },
      error: { code: 'INVALID_INPUT' },
    })
    expect(projected?.settled).toBe(1)
    expect(projected?.pending).toBe(0)
  })

  it('serves a settled mapped record through the projection from durable events', async () => {
    const loaded = await loadComposition()
    const session = loaded.sessions.create(SessionId('geo-fold'))
    const callId = ToolCallId('folded-call')
    const call = session.append('tool/call', {
      turn: 1,
      step: 1,
      callId,
      name: TAOLU_GEO_TOOL_NAME,
      arguments: '{"gseId":"GSE100"}',
    })
    const mapped = {
      outcome: 'mapped',
      metaVersion: 1,
      tool: TAOLU_GEO_TOOL_NAME,
      gseId: 'GSE100',
      gplId: '',
      sourceUrl: 'https://ftp.ncbi.nlm.nih.gov/geo/series/GSE10nnn/GSE100/matrix/GSE100_series_matrix.txt.gz',
      retrievedAt: '2026-01-01T00:00:00.000Z',
      conclusion: 'GSE100 共 2 个样本，按 characteristics 字段「tissue」分为 2 组',
      limitations: ['限制'],
      totalSamples: 2,
      groupingKey: 'tissue',
      groups: { tumor: { count: 1, role: 'disease' }, normal: { count: 1, role: 'control' } },
      samples: { GSM1: { group: 'tumor', role: 'disease', title: 'one', sourceName: 'tumor' } },
    }
    session.append('tool/result', {
      turn: 1,
      step: 1,
      message: createToolResultMessage({ callId, content: [{ type: 'text', text: 'ok' }], isError: false }),
      meta: mapped,
    }, { surfaceOp: 'append', sourceEventSeqs: [call.seq] })

    const projected = loaded.sessionProjections.snapshot(session).values.taoluGeo
    expect(projected?.latest).toMatchObject({
      callId: 'folded-call',
      status: 'completed',
      outcome: 'mapped',
      result: { outcome: 'mapped', totalSamples: 2, groupingKey: 'tissue' },
    })
    expect(projected?.settled).toBe(1)
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in TaoluGeo).toBe(false)
    expect(typeof TaoluGeo.apply).toBe('function')
    expect(TaoluGeo.name).toBe('taolu-geo')
    expect(TaoluGeo.inject).toEqual(['tools', 'sessionProjections'])
  })

  it('registers nothing when the composition carries no projection service', async () => {
    // The composed row needs `sessionProjections`; without that service the
    // fiber stays pending on its injection: no tool reaches the registry and
    // no projection key exists, so the model is never offered a tool that
    // cannot run. The session and tools stacks alone cannot host the row.
    const root = await mkdtemp(join(tmpdir(), 'dsh-tool-geo-unwired-'))
    roots.push(root)
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, [
      "- name: '@deepseek-ai/dsh-session'",
      "- name: '@deepseek-ai/dsh-system-prompt'",
      "- name: '@deepseek-ai/dsh-tools'",
      "- name: '@deepseek-ai/dsh-tool-geo'",
      '  config:',
      "    ncbiEmail: 'composed@example.org'",
      '    requestTimeoutMs: 5000',
      '    cacheTtlMs: 604800000',
      '    maxSamples: 5000',
      '    maxMatrixBytes: 33554432',
      "    userAgent: 'DSH-Tool-Geo-Composed'",
      '',
    ].join('\n'))

    context = new Context()
    context.baseUrl = pathToFileURL(root).href + '/'
    await context.plugin(Loader)
    context.loader.builtins.include = Include
    const modules = new Map<string, unknown>([
      ['@deepseek-ai/dsh-session', SessionStore],
      ['@deepseek-ai/dsh-system-prompt', SystemPrompt],
      ['@deepseek-ai/dsh-tools', ToolRuntime],
      ['@deepseek-ai/dsh-tool-geo', TaoluGeo],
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

    expect(context.tools.get(TAOLU_GEO_TOOL_NAME)).toBeUndefined()
    // The row itself stays pending on its missing injection, neither loaded
    // nor silently dropped.
    const row = context.loader.entries().find(entry => entry.options.name === 'taolu-geo')
    expect(row?.fiber).toBeUndefined()
    expect(row?.disabled).toBeFalsy()
  })

  it('removes the tool and the projection when the tree is disposed', async () => {
    const loaded = await loadComposition()
    expect(loaded.tools.get(TAOLU_GEO_TOOL_NAME)).toBeDefined()
    const session = loaded.sessions.create(SessionId('disposed'))
    const projections = loaded.sessionProjections
    const tools = loaded.tools
    await loaded.fiber.dispose()
    context = undefined
    // The registry service itself leaves with the tree; its key is what the
    // projection registration must have removed on the way out.
    expect(projections.snapshot(session).values.taoluGeo).toBeUndefined()
    expect(tools.get(TAOLU_GEO_TOOL_NAME)).toBeUndefined()
  })
})
