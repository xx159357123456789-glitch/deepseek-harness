/**
 * Remaining branch behavior of the GBD capability: the paths a run reaches only
 * through a malformed source, a malformed response, or a rejected configuration.
 * Each case asserts the observable outcome — a stable code, a status, or a
 * rendered line — rather than a line number, so it stays meaningful when the
 * implementation moves.
 */

import { provenance } from './fixtures/provenance.ts'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { WebFetchRequest, WebFetchResult, WebRuntime } from '@deepseek-ai/dsh-web'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { assertConfigBounds } from '../src/config.ts'
import { TaoluGbdError } from '../src/errors.ts'
import { matchRows, normalizeLabel } from '../src/match.ts'
import { readArticleFields, readSearchFields, quoteTopic, verifyWithPubmed } from '../src/pubmed.ts'
import { gbdMetaFromResult, gbdMetaFromValue, gbdStatusFromFailure } from '../src/result.ts'
import { renderResult, runFeasibility } from '../src/tool.ts'
import { firstWorksheet, readWorkbook, splitRowLabel } from '../src/workbook.ts'
import type { TaoluGbdConfig, TaoluGbdResult } from '../src/types.ts'
import { buildWorkbook } from './fixtures/xlsx-writer.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** One fixture workbook path owned by this spec. */
async function fixture(sheets = [{ name: 'Sheet1', rows: [['\u75be\u75c5\uff08Diseases\uff09'], ['\u7ed3\u6838\uff08Tuberculosis\uff09']] }]): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-gbd-branches-'))
  roots.push(root)
  const path = join(root, 'GBD.xlsx')
  await writeFile(path, buildWorkbook(sheets))
  return path
}

/** A validated configuration pointing at one fixture workbook. */
function configFor(dataPath: string, overrides: Partial<TaoluGbdConfig> = {}): TaoluGbdConfig {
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
    ...overrides,
  }
}

/**
 * The lossless JSON view of one envelope, as a durable `tool/result.meta` carries it.
 *
 * The enveloping step drops every field the run left absent, so the value that
 * reaches the durable result is the one a session log holds, and the reader's
 * own lossless-JSON check confirms it.
 * @param value - the settled envelope.
 * @returns the metadata payload, verified as lossless JSON.
 */
function losslessMeta(value: TaoluGbdResult): JsonValue {
  const payload = Object.fromEntries(Object.entries(gbdMetaFromValue(value)).filter(([, field]) => field !== undefined))
  if (!isJsonValue(payload)) throw new Error('the GBD metadata payload is not lossless JSON')
  return payload as JsonValue
}

/** A runtime whose fetch answers with one body and never fails. */
function webStub(body: string, statusCode = 200): WebRuntime {
  return {
    async fetch(): Promise<WebFetchResult> {
      return { url: 'stub', statusCode, truncated: false, body: { kind: 'text', content: body } }
    },
  } as unknown as WebRuntime
}

describe('workbook branch behavior', () => {
  it('keeps a cell whose reader produced a number, a boolean, and a date', async () => {
    // `firstWorksheet` accepts the reader's typed values, so each arm of its
    // cell renderer is reachable from a workbook a deployment may point at.
    const bounded = firstWorksheet([{
      sheet: 'S',
      data: [
        [1, true, new Date('2024-01-02T03:04:05.000Z'), null],
        ['only'],
        [BigInt(7)],
      ],
    } as never], 10, 8, 40)
    expect(bounded.rows[0]?.cells).toEqual(['1', 'true', '2024-01-02T03:04:05.000Z'])
    expect(bounded.rows[1]?.cells).toEqual(['only'])
    expect(bounded.rows[2]?.cells).toEqual(['7'])
  })

  it('drops an entirely empty row and reports the sheet names in order', () => {
    const bounded = firstWorksheet([
      { sheet: 'First', data: [[], ['kept']] },
      { sheet: 'Second', data: [['other']] },
    ], 10, 4, 20)
    expect(bounded.sheet).toBe('First')
    expect(bounded.sheetNames).toEqual(['First', 'Second'])
    expect(bounded.rows).toEqual([{ rowNumber: 2, cells: ['kept'] }])
    expect(bounded.rowsTruncated).toBe(false)
  })

  it('treats a label without parentheses as complete and ignores an unusable Latin part', () => {
    expect(splitRowLabel('Tuberculosis')).toEqual({ label: 'Tuberculosis' })
    // A trailing parenthesis with no Latin text inside is not a bilingual label.
    expect(splitRowLabel('\u7ed3\u6838\uff08\uff09')).toEqual({ label: '\u7ed3\u6838\uff08\uff09' })
    expect(splitRowLabel('\u7ed3\u6838 (123)')).toEqual({ label: '\u7ed3\u6838 (123)' })
  })

  it('reports an unreadable file as an invalid workbook and an oversized one as over bound', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-gbd-branches-'))
    roots.push(root)
    const broken = join(root, 'broken.xlsx')
    await writeFile(broken, Buffer.from('not a zip'))
    await expect(readWorkbook(configFor(broken))).rejects.toMatchObject({ code: 'INVALID_WORKBOOK' })
    const path = await fixture()
    await expect(readWorkbook(configFor(path, { maxWorkbookBytes: 1 }))).rejects.toMatchObject({ code: 'SOURCE_OVER_BOUND' })
    await expect(readWorkbook(configFor(join(root, 'gone.xlsx')))).rejects.toMatchObject({ code: 'SOURCE_MISSING' })
    await expect(readWorkbook(configFor(root))).rejects.toMatchObject({ code: 'SOURCE_MISSING' })
  })
})

describe('matching branch behavior', () => {
  it('returns no match for a request with no comparable characters', () => {
    const rows = [{ rowNumber: 1, label: 'Tuberculosis', nameEn: 'Tuberculosis', cells: [] }]
    expect(normalizeLabel('!!!')).toBe('')
    expect(matchRows('!!!', { workbook: 'w', modifiedAt: 't', sheet: 's' }, rows, 4)).toEqual([])
  })

  it('reports an overflow as its stable code when more rows match than allowed', () => {
    const rows = [
      { rowNumber: 1, label: 'Tuberculosis', nameEn: 'Tuberculosis', cells: [] },
      { rowNumber: 2, label: 'Tuberculosis', nameEn: 'Tuberculosis', cells: [] },
    ]
    expect(() => matchRows('Tuberculosis', { workbook: 'w', modifiedAt: 't', sheet: 's' }, rows, 1))
      .toThrow(TaoluGbdError)
    expect(() => matchRows('Tuberculosis', { workbook: 'w', modifiedAt: 't', sheet: 's' }, rows, 1))
      .toThrow(/more than 1 workbook rows/u)
  })
})

describe('PubMed branch behavior', () => {
  it('quotes a topic that reduces to nothing', () => {
    expect(quoteTopic('  ""  ')).toBe('')
  })

  it('reads a response whose count is unusable and whose identifier list is absent', () => {
    expect(readSearchFields(JSON.stringify({ esearchresult: { count: 'many', idlist: 'nope' } }), configFor('x')))
      .toEqual({ pmids: [], pmidsTruncated: false })
    expect(readSearchFields(JSON.stringify({ esearchresult: { count: -1, idlist: [] } }), configFor('x')))
      .toEqual({ pmids: [], pmidsTruncated: false })
    expect(readSearchFields(JSON.stringify({ esearchresult: { idlist: [] } }), configFor('x')))
      .toEqual({ pmids: [], pmidsTruncated: false })
  })

  it('drops an article element that carries no citation or no identifier', () => {
    const body = '<PubmedArticleSet>'
      + '<PubmedArticle>not-an-object</PubmedArticle>'
      + '<PubmedArticle><MedlineCitation>no-article</MedlineCitation></PubmedArticle>'
      + '<PubmedArticle><MedlineCitation><Article><ArticleTitle>No PMID</ArticleTitle></Article></MedlineCitation></PubmedArticle>'
      + '<PubmedArticle><MedlineCitation><PMID>3</PMID><Article><ArticleTitle></ArticleTitle></Article></MedlineCitation></PubmedArticle>'
      + '</PubmedArticleSet>'
    expect(readArticleFields(body, configFor('x')).articles).toEqual([])
  })

  it('treats an XML body that is not an article set as an invalid response', () => {
    expect(() => readArticleFields('<html/>', configFor('x'))).toThrow(/PubmedArticleSet/u)
    expect(() => readArticleFields('just text', configFor('x'))).toThrow(/holds no PubmedArticleSet/u)
    expect(() => readArticleFields('42', configFor('x'))).toThrow(/holds no PubmedArticleSet/u)
  })

  it('reports a deadline as an unavailable source rather than a cancellation', async () => {
    const stalled: WebRuntime = {
      async fetch(_request: WebFetchRequest, signal?: AbortSignal): Promise<WebFetchResult> {
        return await new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => { reject(new Error('aborted by deadline')) }, { once: true })
        })
      },
    } as unknown as WebRuntime
    const outcome = await verifyWithPubmed(stalled, 'Tuberculosis', configFor('x', { pubmedRequestTimeoutMs: 5 }), new AbortController().signal)
    expect(outcome.kind).toBe('unavailable')
    if (outcome.kind !== 'unavailable') throw new Error('expected an unavailable outcome')
    expect(outcome.reason.code).toBe('PUBMED_UNAVAILABLE')
    expect(outcome.reason.message).toMatch(/did not answer within/u)
  })

  it('reports a rejected PubMed request with its status code', async () => {
    const outcome = await verifyWithPubmed(webStub('', 503), 'Tuberculosis', configFor('x'), new AbortController().signal)
    expect(outcome.kind).toBe('unavailable')
    if (outcome.kind !== 'unavailable') throw new Error('expected an unavailable outcome')
    expect(outcome.reason.code).toBe('PUBMED_SERVER_ERROR')
  })
})

describe('result and rendering branch behavior', () => {
  it('maps an absent durable error identity to a plain failure', () => {
    expect(gbdStatusFromFailure(undefined)).toEqual({ status: 'failed', code: 'TOOL_FAILED' })
    expect(gbdStatusFromFailure({ name: 'TaoluGbdError', code: 'SOURCE_MISSING' }).status).toBe('failed')
  })

  it('refuses a meta payload from another version and one that is not an object', () => {
    const settled: TaoluGbdResult = {
      status: 'no_match',
      metaVersion: 1,
      tool: 'taolu_gbd_feasibility',
      provenance,
      conclusion: 'c',
      limitations: ['l'],
      readingScope: 'none',
    }
    expect(gbdMetaFromResult({ content: [], isError: false, meta: losslessMeta(settled) })).toBeDefined()
    expect(gbdMetaFromResult({ content: [], isError: true, meta: losslessMeta(settled) })).toBeUndefined()
    expect(gbdMetaFromResult({ content: [], isError: false, meta: 'not-an-object' })).toBeUndefined()
    // A payload written by another build: the version is a literal the reader
    // does not know, which it reports as unreadable rather than misreading.
    const otherVersion = {
      tool: 'taolu_gbd_feasibility',
      metaVersion: 99,
      status: 'no_match',
      conclusion: 'c',
      limitations: ['l'],
      readingScope: 'none',
    }
    expect(gbdMetaFromResult({ content: [], isError: false, meta: otherVersion })).toBeUndefined()
  })

  it('renders the reading, its limits, and an unavailable article step', () => {
    const text = renderResult({
      status: 'conditional',
      metaVersion: 1,
      tool: 'taolu_gbd_feasibility',
      provenance,
      conclusion: 'table evidence stands',
      limitations: ['no abstract'],
      matches: [{
        workbook: 'GBD.xlsx',
        workbookModifiedAt: '2024-01-01T00:00:00.000Z',
        sheet: 'Sheet1',
        rowNumber: 2,
        label: 'Tuberculosis',
        matchedField: 'nameEn',
        matchType: 'exact',
        cells: [{ column: 'A', value: 'Tuberculosis' }],
      }],
      queries: [{
        database: 'pubmed',
        term: '"Tuberculosis"[Title/Abstract] AND (GBD[Title/Abstract] OR "Global Burden of Disease"[Title/Abstract])',
        requestUrl: 'https://eutils.example/esearch',
        articlesRequestUrl: null,
        searchAttempts: 1,
        articleAttempts: 1,
        totalCount: 12,
        pmidsTruncated: false,
        statusCode: 200,
        retrievedAt: '2024-01-01T00:00:00.000Z',
        articles: [{ pmid: '1', title: 'TB burden', abstract: null, journal: null, publishedAt: null, abstractRead: false }],
        articlesTruncated: false,
        readingScope: 'titles-only',
        unavailableReason: { code: 'PUBMED_UNAVAILABLE', message: 'down' },
      }],
      readingScope: 'titles-only',
    })
    expect(text).toContain('table evidence stands')
    expect(text).toContain('Tuberculosis')
    expect(text).toContain('(title only)')
    expect(text).toContain('article request unavailable: PUBMED_UNAVAILABLE')
    // The step that did not settle is the fact this query has; the search count
    // is not printed beside it as if the reading had reached it.
    expect(text).not.toContain('matching records reported')
    expect(text).toContain('Limitations:')
  })

  it('renders a result that carries neither matches nor a query', () => {
    const text = renderResult({
      status: 'no_match',
      metaVersion: 1,
      tool: 'taolu_gbd_feasibility',
      provenance,
      conclusion: 'nothing matched',
      limitations: [],
      readingScope: 'none',
    })
    expect(text).toBe('nothing matched')
  })
})

describe('run branch behavior', () => {
  it('reports a crashed workbook reader as an invalid workbook failure', async () => {
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub('{}'),
      readWorkbook: async () => { throw new Error('reader exploded') },
      config: configFor('x'),
    }, new AbortController().signal)
    expect(outcome).toMatchObject({ kind: 'failure', code: 'INVALID_WORKBOOK' })
    if (outcome.kind !== 'failure') throw new Error('expected a failure outcome')
    expect(outcome.message).toBe('reader exploded')
  })

  it('refuses a configuration whose response bound is above its ceiling', () => {
    expect(() => assertConfigBounds(configFor('x', { pubmedMaxResponseChars: 1024 * 1024 * 1024 })))
      .toThrow(/pubmedMaxResponseChars must not exceed/u)
    expect(() => assertConfigBounds(configFor('x', { maxWorkbookRows: 0 }))).toThrow(/maxWorkbookRows must be a positive integer/u)
  })
})
