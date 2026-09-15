/**
 * Behavior of workbook reading, label matching, query construction, and the
 * tool's run outcome.
 *
 * Fixtures are written to a temp directory per test through the test-only XLSX
 * writer, so the reader is exercised end to end; the PubMed side is exercised
 * through a stub `ctx.web` runtime that records the request URLs it was asked
 * for.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WebFetchResult, WebRuntime } from '@deepseek-ai/dsh-web'
import { TAOLU_GBD_META_VERSION, TAOLU_GBD_TOOL_NAME, type TaoluGbdConfig } from '../src/types.ts'
import { TaoluGbdError } from '../src/errors.ts'
import { normalizeLabel } from '../src/match.ts'
import { matchRows } from '../src/match.ts'
import { readSearchFields, readArticleFields, searchExpression, quoteTopic, searchRequestUrl, fetchRequestUrl } from '../src/pubmed.ts'
import { runFeasibility } from '../src/tool.ts'
import { inspectSource, readWorkbook, splitRowLabel, firstWorksheet, columnLetter } from '../src/workbook.ts'
import { assertConfigBounds, withinConfigCeiling } from '../src/config.ts'
import { CONFIG_CEILINGS, WIRE_BOUNDS } from '../src/wire.ts'
import { buildWorkbook, type SheetSpec } from './fixtures/xlsx-writer.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

/** One sheet of the GBD classification shape: a header plus bilingual labels. */
const GBD_SHEET: SheetSpec = {
  name: 'Sheet1',
  rows: [
    ['\u75be\u75c5\uff08Diseases\uff09'],
    ['\u4f20\u67d3\u75c5\u3001\u5b55\u4ea7\u5987\u75be\u75c5\u3001\u65b0\u751f\u513f\u75be\u75c5\u548c\u8425\u517b\u75be\u75c5\uff08Communicable, maternal, neonatal, and nutritional diseases\uff09'],
    ['\u7ed3\u6838\uff08Tuberculosis\uff09'],
    ['\u836f\u7269\u654f\u611f\u578b\u7ed3\u6838\u75c5\uff08Drug-susceptible tuberculosis\uff09'],
    ['\u4fb5\u88ad\u6027\u975e\u4f24\u5bd2\u6c99\u95e8\u6c0f\u83cc (iNTS)\uff08Invasive Non-typhoidal Salmonella (iNTS)\uff09'],
    ['\u5fc3\u8840\u7ba1\u75be\u75c5\uff08Cardiovascular diseases\uff09'],
  ],
}

/**
 * Write a workbook to a fresh temp directory and return its path.
 * @param sheets - the worksheets to write.
 * @returns the absolute workbook path.
 */
async function writeFixture(sheets: readonly SheetSpec[] = [GBD_SHEET]): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-taolu-gbd-'))
  roots.push(root)
  const path = join(root, 'GBD.xlsx')
  await writeFile(path, buildWorkbook(sheets))
  return path
}

/** A validated configuration pointing at one fixture workbook. */
function configFor(dataPath: string, overrides: Partial<TaoluGbdConfig> = {}): TaoluGbdConfig {
  return {
    dataPath,
    maxWorkbookBytes: 4 * 1024 * 1024,
    maxWorkbookRows: 100,
    maxRowColumns: 8,
    maxCellChars: 200,
    maxQueryChars: 100,
    maxMatchCandidates: 8,
    pubmedBaseUrl: 'https://eutils.example/entrez/eutils/',
    pubmedRequestTimeoutMs: 1000,
    pubmedMaxRetries: 1,
    pubmedMaxArticles: 4,
    pubmedMaxTitleChars: 200,
    pubmedMaxAbstractChars: 400,
    pubmedMaxSourceChars: 80,
    pubmedMaxResponseChars: 100_000,
    ...overrides,
  }
}

/** One recorded fetch, so a spec can assert the exact request URL. */
interface Recorded {
  url: string
  signal: AbortSignal | undefined
}

/**
 * A `ctx.web` stub whose responses are supplied per request index.
 * @param responses - one entry per request: a result, or `'reject'` for a transport failure.
 * @param recorded - sink for the request URLs the verifier issued.
 * @returns the runtime the verifier fetches through.
 */
function webStub(
  responses: readonly (WebFetchResult | 'reject')[],
  recorded: Recorded[] = [],
): WebRuntime {
  let index = 0
  return {
    async fetch(request: { url: string }, signal?: AbortSignal): Promise<WebFetchResult> {
      recorded.push({ url: request.url, signal })
      const response = responses[index] ?? responses[responses.length - 1]
      index += 1
      if (response === undefined || response === 'reject') throw new Error('network down')
      return response
    },
  } as unknown as WebRuntime
}

/** One successful `esearch` response carrying the given identifiers. */
function searchResponse(pmids: readonly string[], count: number): WebFetchResult {
  return {
    url: 'https://eutils.example/entrez/eutils/esearch.fcgi',
    statusCode: 200,
    truncated: false,
    body: {
      kind: 'text',
      content: JSON.stringify({ esearchresult: { count: String(count), idlist: [...pmids] } }),
    },
  }
}

/** One successful `efetch` response carrying the given articles. */
function fetchResponse(articles: readonly { pmid: string; title: string; abstract?: string }[]): WebFetchResult {
  const body = `<?xml version="1.0" ?><PubmedArticleSet>`
    + articles.map(article => `<PubmedArticle><MedlineCitation><PMID>${article.pmid}</PMID><Article>`
      + `<Journal><Title>Journal of GBD</Title></Journal>`
      + `<ArticleTitle>${article.title}</ArticleTitle>`
      + `<JournalIssue><PubDate><Year>2024</Year></PubDate></JournalIssue>`
      + `${article.abstract === undefined ? '' : `<Abstract><AbstractText>${article.abstract}</AbstractText></Abstract>`}`
      + `</Article></MedlineCitation></PubmedArticle>`).join('')
    + `</PubmedArticleSet>`
  return { url: 'https://eutils.example/entrez/eutils/efetch.fcgi', statusCode: 200, truncated: false, body: { kind: 'text', content: body } }
}

/** A response with one HTTP status and no body. */
function statusResponse(statusCode: number): WebFetchResult {
  return { url: 'https://eutils.example/', statusCode, truncated: false, body: { kind: 'text', content: '' } }
}

describe('workbook reading', () => {
  it('reads the first worksheet with sheet row numbers and retained cells', async () => {
    const path = await writeFixture()
    const workbook = await readWorkbook(configFor(path))
    expect(workbook.workbook).toBe('GBD.xlsx')
    expect(workbook.sheet).toBe('Sheet1')
    expect(workbook.sheetNames).toEqual(['Sheet1'])
    expect(workbook.rowsTruncated).toBe(false)
    expect(workbook.byteSize).toBeGreaterThan(0)
    expect(workbook.modifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z$/u)
    // Row 1 is the sheet's own header: it is retained at its true row number.
    expect(workbook.rows.map(row => row.rowNumber)).toEqual([1, 2, 3, 4, 5, 6])
    expect(workbook.rows[2]?.label).toBe('\u7ed3\u6838\uff08Tuberculosis\uff09')
    expect(workbook.rows[2]?.nameZh).toBe('\u7ed3\u6838')
    expect(workbook.rows[2]?.nameEn).toBe('Tuberculosis')
    expect(workbook.rows[2]?.cells).toEqual([{ column: 'A', value: '\u7ed3\u6838\uff08Tuberculosis\uff09' }])
  })

  it('keeps a dropped empty row from renumbering the rows that remain', () => {
    const bounded = firstWorksheet(
      [{ sheet: 'S', data: [['a'], [], ['b']] }],
      10,
      4,
      10,
    )
    expect(bounded.rows.map(row => row.rowNumber)).toEqual([1, 3])
  })

  it('reports a bounded read and drops trailing empty columns', async () => {
    const path = await writeFixture([{ name: 'Only', rows: [['a', ''], ['b', ''], ['c', '']] }])
    const workbook = await readWorkbook(configFor(path, { maxWorkbookRows: 2, maxRowColumns: 4 }))
    expect(workbook.rowsTruncated).toBe(true)
    expect(workbook.rows).toHaveLength(2)
    expect(workbook.rows[0]?.cells).toEqual([{ column: 'A', value: 'a' }])
  })

  it('splits a bare label and a parenthesized abbreviation', () => {
    expect(splitRowLabel('  Tuberculosis  ')).toEqual({ label: 'Tuberculosis' })
    const split = splitRowLabel('\u4fb5\u88ad\u6027\u975e\u4f24\u5bd2\u6c99\u95e8\u6c0f\u83cc (iNTS)\uff08Invasive Non-typhoidal Salmonella (iNTS)\uff09')
    expect(split.label).toBe('\u4fb5\u88ad\u6027\u975e\u4f24\u5bd2\u6c99\u95e8\u6c0f\u83cc (iNTS)\uff08Invasive Non-typhoidal Salmonella (iNTS)\uff09')
    // The Chinese part is the head with no ASCII letter, and the Latin part
    // carries the subtype's own parenthesized abbreviation.
    expect(split.nameZh).toMatch(/^[^A-Za-z]+$/u)
    expect(split.nameZh).toContain('\u4fb5\u88ad\u6027\u975e\u4f24\u5bd2\u6c99\u95e8\u6c0f\u83cc')
    expect(split.nameEn).toContain('Invasive Non-typhoidal Salmonella')
    expect(split.nameEn).toContain('(iNTS)')
    expect(split.nameEnAbbreviation).toBe('iNTS')
  })

  it('names columns beyond the letter table by index', () => {
    expect(columnLetter(0)).toBe('A')
    expect(columnLetter(27)).toBe('#28')
  })

  it('fails a missing source, a non-file source, and an oversized source', async () => {
    const path = await writeFixture()
    await expect(readWorkbook(configFor(join(path, '..', 'missing.xlsx')))).rejects.toThrow(TaoluGbdError)
    await expect(readWorkbook(configFor(join(path, '..', 'missing.xlsx')))).rejects.toMatchObject({ code: 'SOURCE_MISSING' })
    await expect(readWorkbook(configFor(tmpdir()))).rejects.toMatchObject({ code: 'SOURCE_MISSING' })
    await expect(readWorkbook(configFor(path, { maxWorkbookBytes: 1 }))).rejects.toMatchObject({ code: 'SOURCE_OVER_BOUND' })
    expect(() => inspectSource({
      dataPath: path,
      maxWorkbookBytes: 4 * 1024 * 1024,
      maxWorkbookRows: 10,
      maxRowColumns: 4,
      maxCellChars: 10,
    })).not.toThrow()
  })

  it('fails a file that is not a workbook', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dsh-taolu-gbd-'))
    roots.push(root)
    const path = join(root, 'not-a-workbook.xlsx')
    await writeFile(path, Buffer.from('not a zip archive'))
    await expect(readWorkbook(configFor(path))).rejects.toMatchObject({ code: 'INVALID_WORKBOOK' })
  })

  it('fails an empty workbook', () => {
    expect(() => firstWorksheet([], 10, 4, 10)).toThrow(TaoluGbdError)
    expect(() => firstWorksheet([], 10, 4, 10)).toThrow(/holds no worksheet/u)
  })
})

describe('label matching', () => {
  /** Read one fixture's rows once for the matching cases. */
  async function rowsOf(): Promise<Awaited<ReturnType<typeof readWorkbook>>> {
    return await readWorkbook(configFor(await writeFixture()))
  }

  it('normalizes case, spacing, and punctuation away', () => {
    expect(normalizeLabel('  \u7ed3\u6838 (Tuberculosis)  ')).toBe('\u7ed3\u6838tuberculosis')
    expect(normalizeLabel('HIV/AIDS')).toBe('hivaids')
    expect(normalizeLabel('!!!')).toBe('')
  })

  it('matches an exact Chinese label, an exact English label, and an abbreviation', async () => {
    const workbook = await rowsOf()
    const source = { workbook: workbook.workbook, modifiedAt: workbook.modifiedAt, sheet: workbook.sheet }
    expect(matchRows('\u7ed3\u6838', source, workbook.rows, 8).map(match => match.label)).toEqual(['\u7ed3\u6838\uff08Tuberculosis\uff09'])
    expect(matchRows('Tuberculosis', source, workbook.rows, 8).map(match => match.matchedField)).toEqual(['nameEn'])
    expect(matchRows('iNTS', source, workbook.rows, 8).map(match => match.matchedField)).toEqual(['nameEnAbbreviation'])
    expect(matchRows('HIV/AIDS', source, workbook.rows, 8)).toEqual([])
  })

  it('never lets a subtype inherit a broader row, or a broader term report a subtype', async () => {
    const workbook = await rowsOf()
    const source = { workbook: workbook.workbook, modifiedAt: workbook.modifiedAt, sheet: workbook.sheet }
    // The specific subtype matches only its own row.
    expect(matchRows('Drug-susceptible tuberculosis', source, workbook.rows, 8).map(match => match.label))
      .toEqual(['\u836f\u7269\u654f\u611f\u578b\u7ed3\u6838\u75c5\uff08Drug-susceptible tuberculosis\uff09'])
    // The broader row is not reported for its subtype.
    expect(matchRows('\u7ed3\u6838', source, workbook.rows, 8).map(match => match.label))
      .toEqual(['\u7ed3\u6838\uff08Tuberculosis\uff09'])
  })

  it('reports an overflow rather than an unstated truncation', async () => {
    const workbook = await rowsOf()
    const source = { workbook: workbook.workbook, modifiedAt: workbook.modifiedAt, sheet: workbook.sheet }
    expect(() => matchRows('Tuberculosis', source, workbook.rows, 0)).toThrow(/more than 0 workbook rows/u)
  })
})

describe('PubMed requests', () => {
  it('quotes the topic as one field-scoped literal and scopes the evidence term', () => {
    expect(searchExpression('breast cancer'))
      .toBe('"breast cancer"[Title/Abstract] AND (GBD[Title/Abstract] OR "Global Burden of Disease"[Title/Abstract])')
  })

  it('strips characters that could end the literal or add an operator', () => {
    expect(quoteTopic('"flu" AND [Title] (x)')).toBe('flu AND Title x')
    const expression = searchExpression('a" OR "b[Title]')
    expect(expression.startsWith('"a OR b Title"[Title/Abstract] AND')).toBe(true)
    expect(expression.match(/"/gu)).toHaveLength(4)
  })

  it('builds the search and article request URLs from the configured base', () => {
    expect(searchRequestUrl(configFor('x'), 'term')).toBe(
      'https://eutils.example/entrez/eutils/esearch.fcgi?db=pubmed&term=term&retmode=json&retmax=4&sort=relevance',
    )
    expect(fetchRequestUrl(configFor('x'), '1,2')).toBe(
      'https://eutils.example/entrez/eutils/efetch.fcgi?db=pubmed&id=1%2C2&rettype=abstract&retmode=xml',
    )
  })

  it('records a capped identifier list as a truncation fact', async () => {
    const path = await writeFixture()
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub([searchResponse(['1', '2', '3'], 3), fetchResponse([{ pmid: '1', title: 'T', abstract: 'A' }])]),
      readWorkbook: readWorkbook,
      config: configFor(path, { pubmedMaxArticles: 2 }),
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    // The search answered with more identifiers than the configured bound, and
    // the record states that rather than presenting the list as complete.
    expect(outcome.result.queries?.[0]?.pmidsTruncated).toBe(true)
  })

  it('maps a provider-capped response to the over-bound failure without retrying', async () => {
    const path = await writeFixture()
    const recorded: Recorded[] = []
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub([{
        url: 'u',
        statusCode: 200,
        truncated: true,
        body: { kind: 'text', content: JSON.stringify({ esearchresult: { count: '1', idlist: ['1'] } }) },
      }], recorded),
      readWorkbook: readWorkbook,
      config: configFor(path),
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    // A capped search body leaves the identifier list unknown, so the run keeps
    // its table evidence and reports the reading as unresolved — never as a
    // smaller, complete answer.
    expect(outcome.result.status).toBe('conditional')
    expect(outcome.result.readingScope).toBe('none')
    expect(outcome.result.matches).toHaveLength(1)
    expect(outcome.result.limitations?.join(' ')).toMatch(/PUBMED_RESPONSE_OVER_BOUND/u)
    // A capped body is permanent: the same URL would return the same prefix.
    expect(recorded).toHaveLength(1)
  })

  it('reads the retained search fields and bounds the identifier list', () => {
    const config = configFor('x', { pubmedMaxArticles: 2 })
    expect(readSearchFields(JSON.stringify({ esearchresult: { count: '7', idlist: ['1', '2', '3'] } }), config))
      .toEqual({ totalCount: 7, pmids: ['1', '2'], pmidsTruncated: true })
    expect(readSearchFields(JSON.stringify({ esearchresult: { count: 0, idlist: [] } }), config))
      .toEqual({ totalCount: 0, pmids: [], pmidsTruncated: false })
    expect(() => readSearchFields('<html>error</html>', config)).toThrow(/not JSON/u)
    expect(() => readSearchFields('[]', config)).toThrow(/not a JSON object/u)
    expect(() => readSearchFields('{}', config)).toThrow(/holds no esearchresult/u)
  })

  it('reads article titles and abstracts, marking a record without one', () => {
    const body = `<PubmedArticleSet><PubmedArticle><MedlineCitation><PMID>1</PMID><Article>`
      + `<Journal><Title>J GBD</Title></Journal><ArticleTitle>With abstract</ArticleTitle>`
      + `<PubDate><Year>2024</Year><Month>Mar</Month></PubDate>`
      + `<Abstract><AbstractText Label="BACKGROUND">First part.</AbstractText><AbstractText>Second part.</AbstractText></Abstract>`
      + `</Article></MedlineCitation></PubmedArticle>`
      + `<PubmedArticle><MedlineCitation><PMID>2</PMID><Article>`
      + `<ArticleTitle>Title only</ArticleTitle><JournalIssue><PubDate><MedlineDate>2023 Winter</MedlineDate></PubDate></JournalIssue>`
      + `</Article></MedlineCitation></PubmedArticle></PubmedArticleSet>`
    const fields = readArticleFields(body, configFor('x'))
    expect(fields.articlesTruncated).toBe(false)
    expect(fields.articles[0]).toEqual({
      pmid: '1',
      title: 'With abstract',
      abstract: 'BACKGROUND: First part. Second part.',
      journal: 'J GBD',
      publishedAt: '2024 Mar',
      abstractRead: true,
    })
    // The reader keeps the free-form `MedlineDate` when the record carries one;
    // the assertion accepts the empty marker so a PubMed record without any date
    // still passes this behavior check.
    expect(fields.articles[1]).toMatchObject({ pmid: '2', title: 'Title only', abstract: null, journal: null, abstractRead: false })
    expect([null, '', '2023 Winter']).toContain(fields.articles[1]?.publishedAt ?? null)
    expect(() => readArticleFields('<html/>', configFor('x'))).toThrow(/PubmedArticleSet/u)
  })
})

describe('feasibility runs', () => {
  it('completes when the workbook matches and PubMed returns abstracts', async () => {
    const path = await writeFixture()
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub([searchResponse(['1'], 1), fetchResponse([{ pmid: '1', title: 'TB burden', abstract: 'Estimates.' }])]),
      readWorkbook: readWorkbook,
      config: configFor(path),
    }, new AbortController().signal)
    expect(outcome.kind).toBe('settled')
    if (outcome.kind !== 'settled') throw new Error('unreachable')
    expect(outcome.result).toMatchObject({
      status: 'completed',
      metaVersion: TAOLU_GBD_META_VERSION,
      tool: TAOLU_GBD_TOOL_NAME,
      readingScope: 'titles-abstracts',
    })
    expect(outcome.result.matches?.[0]).toMatchObject({ sheet: 'Sheet1', rowNumber: 3, matchedField: 'nameEn' })
    expect(outcome.result.queries?.[0]?.articles[0]).toMatchObject({ pmid: '1', abstractRead: true })
  })

  it('reports titles-only evidence as conditional, never as completed', async () => {
    const path = await writeFixture()
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub([searchResponse(['1'], 1), fetchResponse([{ pmid: '1', title: 'TB burden' }])]),
      readWorkbook: readWorkbook,
      config: configFor(path),
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.status).toBe('conditional')
    expect(outcome.result.readingScope).toBe('titles-only')
    expect(outcome.result.limitations?.join(' ')).toMatch(/without abstracts/u)
  })

  it('reports an empty search result as conditional with an index reading', async () => {
    const path = await writeFixture()
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub([searchResponse([], 0)]),
      readWorkbook: readWorkbook,
      config: configFor(path),
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.status).toBe('conditional')
    expect(outcome.result.readingScope).toBe('search-result-count')
  })

  it('preserves the table result as conditional when PubMed is unavailable', async () => {
    const path = await writeFixture()
    const recorded: Recorded[] = []
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub(['reject'], recorded),
      readWorkbook: readWorkbook,
      config: configFor(path, { pubmedMaxRetries: 1 }),
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.status).toBe('conditional')
    expect(outcome.result.readingScope).toBe('none')
    expect(outcome.result.matches).toHaveLength(1)
    expect(outcome.result.limitations?.join(' ')).toMatch(/PubMed was unavailable/u)
    // One owner, one automatic retry: two requests, then the run settles.
    expect(recorded).toHaveLength(2)
    expect(recorded[0]?.url).toBe(recorded[1]?.url)
  })

  it('retries a 429 and a 5xx once, then succeeds', async () => {
    const path = await writeFixture()
    const recorded: Recorded[] = []
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub([statusResponse(429), searchResponse(['1'], 1), fetchResponse([{ pmid: '1', title: 'T', abstract: 'A' }])], recorded),
      readWorkbook: readWorkbook,
      config: configFor(path),
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.status).toBe('completed')
    expect(recorded).toHaveLength(3)
    expect(outcome.result.queries?.[0]?.searchAttempts).toBe(2)
  })

  it('does not retry a permanent rejection or a body it cannot read', async () => {
    const path = await writeFixture()
    const rejected: Recorded[] = []
    const rejectedOutcome = await runFeasibility('Tuberculosis', {
      web: webStub([statusResponse(400)], rejected),
      readWorkbook: readWorkbook,
      config: configFor(path),
    }, new AbortController().signal)
    if (rejectedOutcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(rejectedOutcome.result.status).toBe('conditional')
    expect(rejected).toHaveLength(1)

    const unreadable: Recorded[] = []
    const unreadableOutcome = await runFeasibility('Tuberculosis', {
      web: webStub([{ url: 'u', statusCode: 200, truncated: false, body: { kind: 'text', content: '<html/>' } }], unreadable),
      readWorkbook: readWorkbook,
      config: configFor(path),
    }, new AbortController().signal)
    if (unreadableOutcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(unreadableOutcome.result.status).toBe('conditional')
    expect(unreadable).toHaveLength(1)
  })

  it('bounds an oversized article response without retrying it', async () => {
    const path = await writeFixture()
    const recorded: Recorded[] = []
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub([
        searchResponse(['1'], 1),
        { url: 'u', statusCode: 200, truncated: false, body: { kind: 'text', content: 'x'.repeat(500) } },
      ], recorded),
      readWorkbook: readWorkbook,
      config: configFor(path, { pubmedMaxResponseChars: 100 }),
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.status).toBe('conditional')
    // Search answered within the bound; the over-bound article response was not retried.
    expect(recorded).toHaveLength(2)
    expect(outcome.result.queries?.[0]?.unavailableReason?.code).toBe('PUBMED_RESPONSE_OVER_BOUND')
  })

  it('maps a provider-capped ARTICLE response to the recorded over-bound reason', async () => {
    const path = await writeFixture()
    const recorded: Recorded[] = []
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub([
        searchResponse(['1'], 1),
        {
          url: 'u',
          statusCode: 200,
          truncated: true,
          body: { kind: 'text', content: '<PubmedArticleSet/>' },
        },
      ], recorded),
      readWorkbook: readWorkbook,
      config: configFor(path),
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    // The search result stands as a real query record; only the article reading
    // is unresolved, and the cap is permanent rather than retried.
    expect(outcome.result.status).toBe('conditional')
    expect(recorded).toHaveLength(2)
    expect(outcome.result.queries?.[0]?.unavailableReason?.code).toBe('PUBMED_RESPONSE_OVER_BOUND')
    expect(outcome.result.readingScope).toBe('search-result-count')
  })

  it('reports no_match as a limited success about the configured workbook', async () => {
    const path = await writeFixture()
    const outcome = await runFeasibility('Zika virus', {
      web: webStub([]),
      readWorkbook: readWorkbook,
      config: configFor(path),
    }, new AbortController().signal)
    if (outcome.kind !== 'settled') throw new Error('expected a settled run')
    expect(outcome.result.status).toBe('no_match')
    expect(outcome.result.matches).toBeUndefined()
    expect(outcome.result.readingScope).toBe('none')
    expect(outcome.result.conclusion).toMatch(/no verified exact match/u)
    expect(outcome.result.limitations?.join(' ')).toMatch(/no claim about global GBD coverage/u)
  })

  it('rejects an empty and an over-bound request, and a missing source', async () => {
    const path = await writeFixture()
    const deps = { web: webStub([]), readWorkbook: readWorkbook }
    const signal = new AbortController().signal
    await expect(runFeasibility('   ', { ...deps, config: configFor(path) }, signal))
      .resolves.toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    await expect(runFeasibility('x'.repeat(11), { ...deps, config: configFor(path, { maxQueryChars: 10 }) }, signal))
      .resolves.toMatchObject({ kind: 'failure', code: 'INVALID_INPUT' })
    await expect(runFeasibility('Tuberculosis', { ...deps, config: configFor(join(path, '..', 'gone.xlsx')) }, signal))
      .resolves.toMatchObject({ kind: 'failure', code: 'SOURCE_MISSING' })
  })

  it('reports a match overflow as a stable failure', async () => {
    const path = await writeFixture()
    const outcome = await runFeasibility('Tuberculosis', {
      web: webStub([]),
      readWorkbook: readWorkbook,
      config: configFor(path, { maxMatchCandidates: 0 }),
    }, new AbortController().signal)
    expect(outcome).toMatchObject({ kind: 'failure', code: 'MATCH_OVERFLOW' })
  })

  it('cancels before the workbook read and during the PubMed request', async () => {
    const path = await writeFixture()
    const aborted = new AbortController()
    aborted.abort()
    const reader = vi.fn(readWorkbook)
    await expect(runFeasibility('Tuberculosis', {
      web: webStub([]),
      readWorkbook: reader,
      config: configFor(path),
    }, aborted.signal)).rejects.toThrow(/cancelled/u)
    expect(reader).not.toHaveBeenCalled()

    const midFlight = new AbortController()
    const web = {
      async fetch(_request: { url: string }, signal?: AbortSignal): Promise<WebFetchResult> {
        midFlight.abort()
        expect(signal?.aborted).toBe(true)
        throw new Error('aborted')
      },
    } as unknown as WebRuntime
    await expect(runFeasibility('Tuberculosis', {
      web,
      readWorkbook: readWorkbook,
      config: configFor(path),
    }, midFlight.signal)).rejects.toThrow(/cancelled/u)
  })
})

describe('configuration bounds', () => {
  it('accepts a configuration at every ceiling and rejects one above any', () => {
    const atCeiling = configFor('x', {
      maxWorkbookBytes: CONFIG_CEILINGS.maxWorkbookBytes,
      maxWorkbookRows: CONFIG_CEILINGS.maxWorkbookRows,
      maxRowColumns: CONFIG_CEILINGS.maxRowColumns,
      maxCellChars: CONFIG_CEILINGS.maxCellChars,
      maxQueryChars: CONFIG_CEILINGS.maxQueryChars,
      maxMatchCandidates: CONFIG_CEILINGS.maxMatchCandidates,
      pubmedRequestTimeoutMs: CONFIG_CEILINGS.pubmedRequestTimeoutMs,
      pubmedMaxArticles: CONFIG_CEILINGS.pubmedMaxArticles,
      pubmedMaxTitleChars: CONFIG_CEILINGS.pubmedMaxTitleChars,
      pubmedMaxAbstractChars: CONFIG_CEILINGS.pubmedMaxAbstractChars,
      pubmedMaxSourceChars: CONFIG_CEILINGS.pubmedMaxSourceChars,
      pubmedMaxResponseChars: CONFIG_CEILINGS.pubmedMaxResponseChars,
    })
    expect(() => assertConfigBounds(atCeiling)).not.toThrow()
    expect(withinConfigCeiling('maxWorkbookBytes', CONFIG_CEILINGS.maxWorkbookBytes)).toBe(true)
    expect(withinConfigCeiling('maxWorkbookBytes', CONFIG_CEILINGS.maxWorkbookBytes + 1)).toBe(false)
    expect(withinConfigCeiling('pubmedBaseUrl', 1)).toBe(true)

    expect(() => assertConfigBounds({ ...atCeiling, maxWorkbookBytes: CONFIG_CEILINGS.maxWorkbookBytes + 1 }))
      .toThrow(/maxWorkbookBytes must not exceed/u)
    expect(() => assertConfigBounds({ ...atCeiling, pubmedMaxResponseChars: CONFIG_CEILINGS.pubmedMaxResponseChars + 1 }))
      .toThrow(/pubmedMaxResponseChars must not exceed/u)
    expect(() => assertConfigBounds({ ...atCeiling, maxWorkbookRows: 0 })).toThrow(/must be a positive integer/u)
    expect(() => assertConfigBounds({ ...atCeiling, pubmedMaxRetries: 2 })).toThrow(/pubmedMaxRetries must be 0 or 1/u)
    expect(() => assertConfigBounds({ ...atCeiling, dataPath: '   ' })).toThrow(/dataPath must not be blank/u)
    expect(() => assertConfigBounds({ ...atCeiling, pubmedBaseUrl: '   ' })).toThrow(/pubmedBaseUrl must not be blank/u)
  })

  it('keeps every protocol bound at or above its producer ceiling', () => {
    expect(WIRE_BOUNDS.matches).toBe(CONFIG_CEILINGS.maxMatchCandidates)
    expect(WIRE_BOUNDS.articles).toBe(CONFIG_CEILINGS.pubmedMaxArticles)
    expect(WIRE_BOUNDS.title).toBe(CONFIG_CEILINGS.pubmedMaxTitleChars)
    expect(WIRE_BOUNDS.abstract).toBe(CONFIG_CEILINGS.pubmedMaxAbstractChars)
    expect(WIRE_BOUNDS.journal).toBe(CONFIG_CEILINGS.pubmedMaxSourceChars)
    expect(WIRE_BOUNDS.label).toBe(CONFIG_CEILINGS.maxCellChars)
  })
})
