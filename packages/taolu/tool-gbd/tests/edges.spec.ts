/**
 * Remaining edge behavior: the exact-string paths of the workbook re-read, the
 * projection's unpresentable-result case, the PubMed parsers' non-string and
 * absent fields, and the model-facing render lines for a query and an error.
 *
 * Each case asserts an observable outcome — a stable message, a status, or a
 * rendered line — rather than a line number.
 */

import { provenance } from './fixtures/provenance.ts'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { TAOLU_GBD_META_VERSION, TAOLU_GBD_TOOL_NAME, type TaoluGbdResult } from '../src/types.ts'
import { taoluGbdProjectionDefinition } from '../src/projection.ts'
import { readArticleFields, readSearchFields } from '../src/pubmed.ts'
import { renderResult } from '../src/tool.ts'
import { inspectSource, readWorkbook } from '../src/workbook.ts'
import { buildWorkbook } from './fixtures/xlsx-writer.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** One fixture workbook path owned by this spec. */
async function fixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-gbd-edges-'))
  roots.push(root)
  const path = join(root, 'GBD.xlsx')
  await writeFile(path, buildWorkbook([{ name: 'Sheet1', rows: [['\u7ed3\u6838\uff08Tuberculosis\uff09']] }]))
  return path
}

describe('workbook re-read edge behavior', () => {
  it('reports a path that disappears between inspection and read', async () => {
    const path = await fixture()
    const policy = {
      dataPath: path,
      maxWorkbookBytes: 8 * 1024,
      maxWorkbookRows: 4,
      maxRowColumns: 4,
      maxCellChars: 40,
    }
    expect(inspectSource(policy).byteSize).toBeGreaterThan(0)
    await rm(path, { force: true })
    await expect(readWorkbook(policy)).rejects.toMatchObject({ code: 'SOURCE_MISSING' })
  })
})

describe('projection edge behavior', () => {
  it('reports a successful result whose payload this build cannot read', () => {
    let state = taoluGbdProjectionDefinition.init()
    state = taoluGbdProjectionDefinition.apply(state, {
      type: 'tool/call',
      seq: 0,
      time: 1,
      data: { turn: 1, step: 1, callId: 'c1', name: TAOLU_GBD_TOOL_NAME, arguments: '{"diseaseOrTopic":"x"}' },
    } as never)
    // A result with no meta: a build that wrote no envelope, or one from a
    // version whose payload this reader cannot narrow. It is not evidence.
    const settled = taoluGbdProjectionDefinition.apply(state, {
      type: 'tool/result',
      seq: 1,
      time: 2,
      data: { turn: 1, step: 1, message: { content: [{ toolCallId: 'c1', isError: false }] } },
    } as never)
    expect(settled.latest?.status).toBe('failed')
    expect(settled.latest?.error?.code).toBe('RESULT_UNREADABLE')
    expect(settled.settled).toBe(1)
  })
})

describe('PubMed parser edge behavior', () => {
  it('keeps a valid count and drops unpresentable article fields', () => {
    // A decimal-string count is the shape PubMed documents; an absent idlist is
    // an empty list rather than a failure.
    expect(readSearchFields('{"esearchresult":{"count":"3"}}', {
      pubmedBaseUrl: 'x',
      pubmedRequestTimeoutMs: 1,
      pubmedMaxRetries: 0,
      pubmedMaxArticles: 2,
      pubmedMaxTitleChars: 100,
      pubmedMaxAbstractChars: 100,
      pubmedMaxSourceChars: 100,
      pubmedMaxResponseChars: 1000,
    })).toEqual({ totalCount: 3, pmids: [], pmidsTruncated: false })

    // A numeric PMID element, a boolean title, a non-object journal, and an
    // empty abstract section each exercise one arm of the element readers.
    const body = '<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>7</PMID><Article>'
      + '<Journal><Title>J</Title></Journal><ArticleTitle>Named</ArticleTitle>'
      + '<Abstract><AbstractText Label="A"></AbstractText><AbstractText>Kept.</AbstractText><AbstractText/></Abstract>'
      + '</Article></MedlineCitation></PubmedArticle>'
      + '<PubmedArticle><MedlineCitation><PMID>8</PMID><Article>'
      + '<ArticleTitle>By number and boolean</ArticleTitle><Journal>not-an-object</Journal>'
      + '<PubDate><Year>2024</Year><MedlineDate>ignored</MedlineDate></PubDate>'
      + '</Article></MedlineCitation></PubmedArticle></PubmedArticleSet>'
    const fields = readArticleFields(body, {
      pubmedBaseUrl: 'x',
      pubmedRequestTimeoutMs: 1,
      pubmedMaxRetries: 0,
      pubmedMaxArticles: 4,
      pubmedMaxTitleChars: 100,
      pubmedMaxAbstractChars: 100,
      pubmedMaxSourceChars: 100,
      pubmedMaxResponseChars: 10_000,
    })
    expect(fields.articles[0]).toMatchObject({ pmid: '7', abstract: 'Kept.', journal: 'J', abstractRead: true })
    expect(fields.articles[1]).toMatchObject({ pmid: '8', journal: null, publishedAt: '2024', abstractRead: false })
  })
})

describe('render edge behavior', () => {
  /** One settled envelope with the fields the renderer walks. */
  function envelope(overrides: Partial<TaoluGbdResult> = {}): TaoluGbdResult {
    return {
      status: 'conditional',
      metaVersion: TAOLU_GBD_META_VERSION,
      tool: TAOLU_GBD_TOOL_NAME,
      provenance,
      conclusion: 'table evidence stands',
      limitations: ['no abstract'],
      readingScope: 'titles-only',
      ...overrides,
    }
  }

  it('renders a query that reported a count and a reading scope', () => {
    const text = renderResult(envelope({
      queries: [{
        database: 'pubmed',
        term: 'q',
        requestUrl: 'u',
        articlesRequestUrl: null,
        searchAttempts: 1,
        articleAttempts: null,
        totalCount: 5,
        pmidsTruncated: true,
        statusCode: 200,
        retrievedAt: '2024-01-01T00:00:00.000Z',
        articles: [],
        articlesTruncated: false,
        readingScope: 'search-result-count',
        unavailableReason: null,
      }],
    }))
    expect(text).toContain('matching records reported: 5')
    expect(text).toContain('reading scope: search-result-count')
  })

  it('renders the reading a result carries rather than a status line', () => {
    const text = renderResult(envelope({ conclusion: 'the workbook reading stands' }))
    // The renderer prints the reading the result carries, never a status name.
    expect(text).toContain('the workbook reading stands')
    expect(text).not.toContain('failed')
  })
})
