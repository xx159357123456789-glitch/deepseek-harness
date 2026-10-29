/**
 * REAL Loader composition: a package-owned `cordis.yml` names this package the
 * way a deployment row does, the vendored Loader mounts it, and the composed
 * tree answers a screening call through the real tool registry. Disposal
 * removes the tool, which is what an unloaded plugin must do.
 *
 * The `web` service the tool declares is a stub provided before the Loader
 * mounts — the only mocked seam, standing in for the external PubMed service.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { WebFetchResult, WebRuntime } from '@deepseek-ai/dsh-web'
import * as TaoluRouteScreening from '../src/index.ts'
import { TAOLU_ROUTE_SCREENING_TOOL_NAME } from '../src/constants.ts'
import type { TaoluRouteScreeningResult } from '../src/types.ts'

const roots: string[] = []
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** A `ctx.web` stub answering the breast-cancer GBD search and article requests. */
function webStub(): WebRuntime {
  return {
    async fetch(request: { url: string }): Promise<WebFetchResult> {
      if (request.url.includes('esearch.fcgi')) {
        return {
          url: request.url,
          statusCode: 200,
          truncated: false,
          body: { kind: 'text', content: JSON.stringify({ esearchresult: { count: '3', idlist: ['38000001', '38000002', '38000003'] } }) },
        }
      }
      const article = (pmid: string): string => `<PubmedArticle><MedlineCitation><PMID>${pmid}</PMID><Article>`
        + `<ArticleTitle>GBD breast cancer study ${pmid}</ArticleTitle>`
        + '<Abstract><AbstractText>We used GBD data for breast cancer.</AbstractText></Abstract>'
        + '</Article></MedlineCitation></PubmedArticle>'
      return {
        url: request.url,
        statusCode: 200,
        truncated: false,
        body: { kind: 'text', content: `<?xml version="1.0" ?><PubmedArticleSet>${article('38000001')}${article('38000002')}${article('38000003')}</PubmedArticleSet>` },
      }
    },
  } as unknown as WebRuntime
}

/**
 * Mount one package-owned composition through the vendored Loader.
 * @returns the composed context with its Loader tree settled.
 */
async function loadComposition(): Promise<Context> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-tool-route-screening-composition-'))
  roots.push(root)
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-tool-route-screening'",
    '  config:',
    '    maxQueryChars: 200',
    '    maxDraftChars: 4000',
    '    pubmedRequestTimeoutMs: 1000',
    '    pubmedMaxArticles: 5',
    '    pubmedMaxTitleChars: 200',
    '    pubmedMaxAbstractChars: 400',
    '    pubmedMaxResponseChars: 65536',
    '',
  ].join('\n'))

  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-system-prompt', SystemPrompt],
    ['@deepseek-ai/dsh-tools', ToolRuntime],
    ['@deepseek-ai/dsh-tool-route-screening', TaoluRouteScreening],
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
  it('mounts the plugin row and answers a breast-cancer gbd screening through the registry', async () => {
    const loaded = await loadComposition()
    const unloaded = [...loaded.loader.entries()]
      .filter(entry => entry.fiber === undefined && !entry.disabled)
      .map(entry => entry.options.name)
    expect(unloaded).toEqual([])

    const executed = await loaded.tools.execute({
      callId: ToolCallId('screen-1'),
      name: TAOLU_ROUTE_SCREENING_TOOL_NAME,
      arguments: { diseaseQuery: 'breast cancer', routeIds: ['gbd'] },
      signal: new AbortController().signal,
    })
    expect(executed.isError).toBe(false)
    // The registry validated the value against the declared output schema.
    const value = executed.value as unknown as TaoluRouteScreeningResult
    expect(value.tool).toBe(TAOLU_ROUTE_SCREENING_TOOL_NAME)
    expect(value.routes).toHaveLength(1)
    const entry = value.routes[0]
    if (entry?.status !== 'green') throw new Error('expected a green verdict')
    expect(entry.evidencePmids).toEqual(['38000001', '38000002', '38000003'])
    expect(entry.reason).toContain('检索到直接相关文献')
  })

  it('refuses an untraceable draft through the composed registry with the stable error identity', async () => {
    const loaded = await loadComposition()
    const executed = await loaded.tools.execute({
      callId: ToolCallId('screen-2'),
      name: TAOLU_ROUTE_SCREENING_TOOL_NAME,
      arguments: { diseaseQuery: 'breast cancer', routeIds: ['gbd'], draftText: '该方向已有 88 篇 GBD 研究。' },
      signal: new AbortController().signal,
    })
    expect(executed.isError).toBe(true)
    expect(executed.error?.info).toMatchObject({ name: 'TaoluRouteScreeningError', code: 'REDLINE_VIOLATION' })
  })

  it('keeps the function-plugin namespace free of a default export', () => {
    // A default export beside the named form makes the Loader discard the
    // namespace (postmortem 0001) — pin its absence.
    expect('default' in TaoluRouteScreening).toBe(false)
    expect(typeof TaoluRouteScreening.apply).toBe('function')
    expect(TaoluRouteScreening.name).toBe('taolu-route-screening')
    expect(TaoluRouteScreening.inject).toEqual(['tools', 'web'])
  })

  it('removes the tool when the tree is disposed', async () => {
    const loaded = await loadComposition()
    expect(loaded.tools.get(TAOLU_ROUTE_SCREENING_TOOL_NAME)).toBeDefined()
    const tools = loaded.tools
    await loaded.fiber.dispose()
    context = undefined
    expect(tools.get(TAOLU_ROUTE_SCREENING_TOOL_NAME)).toBeUndefined()
  })
})
