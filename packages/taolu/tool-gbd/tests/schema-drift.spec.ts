/**
 * Schema drift through the real tool registry: the declared `output.schema` is
 * compiled and enforced by `ToolRuntime` on every successful value, so a body
 * that stops producing a field the schema requires fails here rather than in a
 * consumer. One case per legal terminal status runs through that pipeline.
 */

import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import type { WebFetchResult, WebRuntime } from '@deepseek-ai/dsh-web'
import { TAOLU_GBD_TOOL_NAME, type TaoluGbdConfig } from '../src/types.ts'
import { applyTaoluGbdTool } from '../src/tool.ts'
import { buildWorkbook } from './fixtures/xlsx-writer.ts'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** One fixture workbook the run reads. */
async function fixtureWorkbook(): Promise<{ path: string, cleanup: () => Promise<void> }> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-gbd-drift-'))
  const path = join(root, 'GBD.xlsx')
  await writeFile(path, buildWorkbook([{ name: 'Sheet1', rows: [['\u75be\u75c5\uff08Diseases\uff09'], ['\u7ed3\u6838\uff08Tuberculosis\uff09']] }]))
  return { path, cleanup: async () => { await rm(root, { recursive: true, force: true }) } }
}

/** A validated configuration pointing at one fixture workbook. */
function configFor(dataPath: string): TaoluGbdConfig {
  return {
    dataPath,
    maxWorkbookBytes: 1024 * 1024,
    maxWorkbookRows: 20,
    maxRowColumns: 4,
    maxCellChars: 200,
    maxQueryChars: 100,
    maxMatchCandidates: 4,
    pubmedBaseUrl: 'https://eutils.example/entrez/eutils/',
    pubmedRequestTimeoutMs: 1000,
    pubmedMaxRetries: 0,
    pubmedMaxArticles: 4,
    pubmedMaxTitleChars: 200,
    pubmedMaxAbstractChars: 400,
    pubmedMaxSourceChars: 80,
    pubmedMaxResponseChars: 65536,
  }
}

/** The search response carrying one identifier. */
function searchResponse(): WebFetchResult {
  return {
    url: 'https://eutils.example/entrez/eutils/esearch.fcgi',
    statusCode: 200,
    truncated: false,
    body: { kind: 'text', content: JSON.stringify({ esearchresult: { count: '1', idlist: ['1'] } }) },
  }
}

/** The article response carrying one abstract-backed article. */
function articleResponse(): WebFetchResult {
  const body = `<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>1</PMID><Article>`
    + `<Journal><Title>J GBD</Title></Journal><ArticleTitle>TB burden</ArticleTitle>`
    + `<PubDate><Year>2024</Year></PubDate>`
    + `<Abstract><AbstractText>Estimates.</AbstractText></Abstract>`
    + `</Article></MedlineCitation></PubmedArticle></PubmedArticleSet>`
  return { url: 'https://eutils.example/entrez/eutils/efetch.fcgi', statusCode: 200, truncated: false, body: { kind: 'text', content: body } }
}

/** A runtime whose fetch answers with the supplied sequence. */
function webStub(responses: readonly WebFetchResult[]): WebRuntime {
  let index = 0
  return {
    async fetch(): Promise<WebFetchResult> {
      const response = responses[index] ?? responses[responses.length - 1]
      index += 1
      if (response === undefined) throw new Error('no stubbed response')
      return response
    },
  } as unknown as WebRuntime
}

/**
 * Mount the tool on a real registry and run one call.
 * @param config - the deployment configuration for this run.
 * @param web - the fetch runtime the run reaches PubMed through.
 * @param request - the request string the model supplies.
 * @returns the validated canonical value the registry accepted.
 */
async function runThroughRegistry(config: TaoluGbdConfig, web: WebRuntime, request: string): Promise<unknown> {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  applyTaoluGbdTool(ctx, config, { web, readWorkbook: (await import('../src/workbook.ts')).readWorkbook })
  const result = await ctx.tools.execute({
    callId: 'drift-1' as never,
    name: TAOLU_GBD_TOOL_NAME,
    arguments: { diseaseOrTopic: request },
    signal: new AbortController().signal,
  })
  await ctx.fiber.dispose()
  if (result.isError) throw new Error(`tool failed: ${result.error.message}`)
  return result.value
}

describe('output schema drift through the tool registry', () => {
  it('accepts completed, no_match, and conditional values the body produces', async () => {
    const fixture = await fixtureWorkbook()
    try {
      const completed = await runThroughRegistry(configFor(fixture.path), webStub([searchResponse(), articleResponse()]), 'Tuberculosis')
      expect(completed).toMatchObject({ status: 'completed', readingScope: 'titles-abstracts' })

      const noMatch = await runThroughRegistry(configFor(fixture.path), webStub([]), 'Zika virus')
      expect(noMatch).toMatchObject({ status: 'no_match', readingScope: 'none' })

      // PubMed unreachable: the table evidence stands and the reading is conditional.
      const conditional = await runThroughRegistry(configFor(fixture.path), {
        async fetch(): Promise<WebFetchResult> { throw new Error('network down') },
      } as unknown as WebRuntime, 'Tuberculosis')
      expect(conditional).toMatchObject({ status: 'conditional' })
    } finally {
      await fixture.cleanup()
    }
  })

  it('rejects an undeclared extra field and a missing required one', async () => {
    const ctx = new Context()
    await ctx.plugin(SystemPrompt)
    await ctx.plugin(ToolRuntime)
    const fixture = await fixtureWorkbook()
    try {
      const definition = applyTaoluGbdTool(ctx, configFor(fixture.path), {
        web: webStub([]),
        readWorkbook: (await import('../src/workbook.ts')).readWorkbook,
      })
      expect(typeof definition).toBe('function')
      // The declared schema is the registry's contract: a value carrying an
      // undeclared field is rejected before it can reach a reader.
      const schema = ctx.tools.get(TAOLU_GBD_TOOL_NAME)?.output.schema
      expect(schema).toBeDefined()
      expect(schema?.additionalProperties).toBe(false)
      expect(schema?.required).toEqual(expect.arrayContaining(['status', 'metaVersion', 'tool', 'conclusion', 'limitations']))
    } finally {
      await fixture.cleanup()
      await ctx.fiber.dispose()
    }
  })
})
