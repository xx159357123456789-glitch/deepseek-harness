/**
 * The PubMed reader: request construction, the one retry owner, the response
 * bounds, cancellation, and the field reads each step performs. Only the
 * external service is a stub here; the reader under test is the shipped one.
 */

import { describe, expect, it } from 'vitest'
import {
  readArticleSummaries,
  readSearchFields,
  readSummaryFields,
  searchPubmed,
  searchRequestUrl,
  summaryRequestUrl,
} from '../src/pubmed.ts'
import { esearchResponse, esummaryResponse, litConfig, stubWeb, textResponse } from './fixtures/stub.ts'

const BASE = 'https://eutils.example/entrez/eutils/'

describe('request construction', () => {
  it('builds a JSON search request bounded at the source', () => {
    const url = new URL(searchRequestUrl(litConfig(), '(breast cancer)', 10))
    expect(url.origin + url.pathname).toBe(`${BASE}esearch.fcgi`)
    expect(url.searchParams.get('db')).toBe('pubmed')
    expect(url.searchParams.get('term')).toBe('(breast cancer)')
    expect(url.searchParams.get('retmode')).toBe('json')
    expect(url.searchParams.get('retmax')).toBe('10')
    expect(url.searchParams.get('sort')).toBe('relevance')
    expect(url.searchParams.has('api_key')).toBe(false)
  })

  it('adds the configured base URL slash and the optional API key', () => {
    const config = litConfig({ pubmedBaseUrl: 'https://eutils.example/entrez/eutils', pubmedApiKey: 'secret-key' })
    const url = new URL(searchRequestUrl(config, '(x)', 0))
    expect(url.origin + url.pathname).toBe(`${BASE}esearch.fcgi`)
    expect(url.searchParams.get('api_key')).toBe('secret-key')
    expect(url.searchParams.get('retmax')).toBe('0')
  })

  it('builds a summary request over the identifier list', () => {
    const url = new URL(summaryRequestUrl(litConfig(), ['1', '2']))
    expect(url.origin + url.pathname).toBe(`${BASE}esummary.fcgi`)
    expect(url.searchParams.get('id')).toBe('1,2')
    expect(url.searchParams.get('retmode')).toBe('json')
  })

  it('returns a request URL without the API key it sent, so no caller has to redact it', async () => {
    const authenticated = stubWeb(request => esearchResponse(request.url, 1))
    const answer = await searchPubmed(authenticated.web, '(x)', 0, litConfig({ pubmedApiKey: 'secret-key' }), new AbortController().signal)
    // The key reaches the source...
    expect(authenticated.requests[0]?.url.searchParams.get('api_key')).toBe('secret-key')
    // ...and no value this reader returns carries it.
    const returned = answer.kind === 'answer' ? answer.requestUrl : ''
    expect(returned).not.toContain('secret-key')
    expect(returned).toContain('term=%28x%29')

    const unauthenticated = stubWeb(request => esearchResponse(request.url, 1))
    const plain = await searchPubmed(unauthenticated.web, '(x)', 0, litConfig(), new AbortController().signal)
    expect(plain.kind === 'answer' ? plain.requestUrl : '').toBe(searchRequestUrl(litConfig(), '(x)', 0))
  })
})

describe('search response fields', () => {
  it('reads a decimal-string count and the identifier list', () => {
    expect(readSearchFields(JSON.stringify({ esearchresult: { count: '42', idlist: ['1', '2'] } }), 10))
      .toEqual({ totalCount: 42, pmids: ['1', '2'] })
    expect(readSearchFields(JSON.stringify({ esearchresult: { count: 7 } }), 10))
      .toEqual({ totalCount: 7, pmids: [] })
    expect(readSearchFields(JSON.stringify({ esearchresult: { count: '42', idlist: ['1', 2, '', '3'] } }), 2))
      .toEqual({ totalCount: 42, pmids: ['1', '3'] })
  })

  it('rejects a body that carries no usable count', () => {
    expect(() => readSearchFields('not json', 10)).toThrow(/not JSON/)
    expect(() => readSearchFields('[]', 10)).toThrow(/not a JSON object/)
    expect(() => readSearchFields('{}', 10)).toThrow(/no esearchresult object/)
    expect(() => readSearchFields('{"esearchresult":{}}', 10)).toThrow(/count is missing or malformed/)
    expect(() => readSearchFields('{"esearchresult":{"count":"many"}}', 10)).toThrow(/count is missing or malformed/)
    expect(() => readSearchFields('{"esearchresult":{"count":-1}}', 10)).toThrow(/count is missing or malformed/)
  })
})

describe('summary response fields', () => {
  it('reads one bounded article per requested identifier', () => {
    const body = JSON.stringify({
      result: {
        1: { title: '  Breast cancer bibliometrics  ', source: ' J Biblio ', pubdate: '2023 Jan 15' },
        2: {},
      },
    })
    expect(readSummaryFields(body, ['1', '2'], litConfig())).toEqual([
      { pmid: '1', title: 'Breast cancer bibliometrics', journal: 'J Biblio', year: '2023' },
      { pmid: '2', title: 'PubMed article 2', journal: null, year: null },
    ])
  })

  it('keeps a null journal and year when the source reports none, and bounds what it retains', () => {
    const body = JSON.stringify({
      result: {
        1: { title: 7, source: '', pubdate: 2020 },
        2: { title: 'x'.repeat(40), source: 'y'.repeat(20) },
      },
    })
    expect(readSummaryFields(body, ['1', '2'], litConfig({ pubmedMaxTitleChars: 5, pubmedMaxSourceChars: 3 })))
      .toEqual([
        { pmid: '1', title: 'PubMe', journal: null, year: null },
        { pmid: '2', title: 'xxxxx', journal: 'yyy', year: null },
      ])
  })

  it('reports a placeholder title for an identifier the source did not describe', () => {
    const body = JSON.stringify({ result: { 1: { title: 'A' } } })
    expect(readSummaryFields(body, ['1', '9'], litConfig()))
      .toEqual([
        { pmid: '1', title: 'A', journal: null, year: null },
        { pmid: '9', title: 'PubMed article 9', journal: null, year: null },
      ])
  })

  it('rejects a body that carries no summary result object', () => {
    expect(() => readSummaryFields('{}', ['1'], litConfig())).toThrow(/no result object/)
    expect(() => readSummaryFields('"text"', ['1'], litConfig())).toThrow(/not a JSON object/)
  })
})

describe('one retry owner', () => {
  it('answers a settled search and records its attempt count and status', async () => {
    const stub = stubWeb(request => esearchResponse(request.url, 12, ['1']))
    const answer = await searchPubmed(stub.web, '(x)', 0, litConfig(), new AbortController().signal)
    expect(answer).toEqual({
      kind: 'answer',
      // retmax is 0 for a count-only step, so the identifier list is cut away.
      value: { totalCount: 12, pmids: [] },
      requestUrl: stub.requests[0]?.href,
      attempts: 1,
      statusCode: 200,
    })
  })

  it('retries a rate limit and a server error once, then settles', async () => {
    const flaky = stubWeb((request, call) => call === 1
      ? textResponse(request.url, 'slow down', 429)
      : esearchResponse(request.url, 5))
    expect(await searchPubmed(flaky.web, '(x)', 0, litConfig(), new AbortController().signal))
      .toMatchObject({ kind: 'answer', value: { totalCount: 5 }, attempts: 2 })
    expect(flaky.requests).toHaveLength(2)

    const down = stubWeb(request => textResponse(request.url, 'oops', 503))
    expect(await searchPubmed(down.web, '(x)', 0, litConfig(), new AbortController().signal))
      .toEqual({ kind: 'unavailable', reason: { code: 'PUBMED_SERVER_ERROR', message: 'PubMed answered HTTP 503' } })
    expect(down.requests).toHaveLength(2)
  })

  it('issues no second request when the deployment disables the retry', async () => {
    const stub = stubWeb(request => textResponse(request.url, 'slow down', 429))
    expect(await searchPubmed(stub.web, '(x)', 0, litConfig({ pubmedMaxRetries: 0 }), new AbortController().signal))
      .toEqual({ kind: 'unavailable', reason: { code: 'PUBMED_RATE_LIMITED', message: 'PubMed answered HTTP 429' } })
    expect(stub.requests).toHaveLength(1)
  })

  it('retries a transport failure once and reports the second one', async () => {
    const flaky = stubWeb((request, call) => {
      if (call === 1) throw new Error('socket closed')
      return esearchResponse(request.url, 3)
    })
    expect(await searchPubmed(flaky.web, '(x)', 0, litConfig(), new AbortController().signal))
      .toMatchObject({ kind: 'answer', value: { totalCount: 3 }, attempts: 2 })

    const unreachable = stubWeb(() => { throw new Error('socket closed') })
    expect(await searchPubmed(unreachable.web, '(x)', 0, litConfig(), new AbortController().signal))
      .toEqual({
        kind: 'unavailable',
        reason: { code: 'PUBMED_UNAVAILABLE', message: 'PubMed could not be reached: socket closed' },
      })
    expect(unreachable.requests).toHaveLength(2)

    const thrown = stubWeb(() => { throw 'not an error' })
    expect(await searchPubmed(thrown.web, '(x)', 0, litConfig(), new AbortController().signal))
      .toMatchObject({ reason: { message: 'PubMed could not be reached: not an error' } })
  })

  it('reports a deadline as a timeout and still bounds the attempts', async () => {
    const hanging = stubWeb(request => new Promise((_resolve, reject) => {
      request.signal?.addEventListener('abort', () => { reject(new Error('aborted')) }, { once: true })
    }))
    const answer = await searchPubmed(hanging.web, '(x)', 0, litConfig({ pubmedRequestTimeoutMs: 5 }), new AbortController().signal)
    expect(answer).toMatchObject({ kind: 'unavailable' })
    expect(answer.kind === 'unavailable' ? answer.reason.message : '').toMatch(/did not answer within 5ms/)
    expect(hanging.requests).toHaveLength(2)
  })

  it('never retries a rejection, an unreadable body, or a capped response', async () => {
    const rejected = stubWeb(request => textResponse(request.url, 'nope', 404))
    expect(await searchPubmed(rejected.web, '(x)', 0, litConfig(), new AbortController().signal))
      .toEqual({ kind: 'unavailable', reason: { code: 'PUBMED_INVALID_RESPONSE', message: 'PubMed answered HTTP 404' } })
    expect(rejected.requests).toHaveLength(1)

    const unreadable = stubWeb(request => textResponse(request.url, '<html>'))
    expect(await searchPubmed(unreadable.web, '(x)', 0, litConfig(), new AbortController().signal))
      .toMatchObject({ reason: { code: 'PUBMED_INVALID_RESPONSE' } })
    expect(unreadable.requests).toHaveLength(1)

    const capped = stubWeb(request => textResponse(request.url, '{}', 200, true))
    expect(await searchPubmed(capped.web, '(x)', 0, litConfig(), new AbortController().signal))
      .toMatchObject({ reason: { code: 'PUBMED_RESPONSE_OVER_BOUND' } })
    expect(capped.requests).toHaveLength(1)

    const oversized = stubWeb(request => textResponse(request.url, `{"esearchresult":{"count":"1","pad":"${'x'.repeat(64)}"}}`))
    const answer = await searchPubmed(oversized.web, '(x)', 0, litConfig({ pubmedMaxResponseChars: 32 }), new AbortController().signal)
    expect(answer).toMatchObject({
      reason: { code: 'PUBMED_RESPONSE_OVER_BOUND', message: 'the PubMed response exceeded 32 characters' },
    })
    expect(oversized.requests).toHaveLength(1)
  })

  it('classifies a non-Error rejection from the transport', async () => {
    const stub = stubWeb(() => Promise.reject('plain text failure'))
    expect(await searchPubmed(stub.web, '(x)', 0, litConfig(), new AbortController().signal))
      .toMatchObject({ reason: { message: 'PubMed could not be reached: plain text failure' } })
  })
})

describe('cancellation', () => {
  it('refuses to issue a request for an already-aborted call', async () => {
    const stub = stubWeb(request => esearchResponse(request.url, 1))
    const controller = new AbortController()
    controller.abort()
    await expect(searchPubmed(stub.web, '(x)', 0, litConfig(), controller.signal)).rejects.toThrow('cancelled')
    expect(stub.requests).toHaveLength(0)
  })

  it('settles as cancelled when the caller aborts a request in flight', async () => {
    let started = (): void => {}
    const began = new Promise<void>((resolve) => { started = resolve })
    const stub = stubWeb((request) => {
      started()
      return new Promise((_resolve, reject) => {
        request.signal?.addEventListener('abort', () => { reject(new Error('aborted')) }, { once: true })
      })
    })
    const controller = new AbortController()
    const pending = searchPubmed(stub.web, '(x)', 0, litConfig(), controller.signal)
    await began
    controller.abort()
    await expect(pending).rejects.toThrow('literature feasibility call was cancelled')
  })

  it('settles as cancelled when the caller aborts while a response arrives', async () => {
    const controller = new AbortController()
    const stub = stubWeb((request) => {
      controller.abort()
      return esearchResponse(request.url, 1)
    })
    await expect(searchPubmed(stub.web, '(x)', 0, litConfig(), controller.signal)).rejects.toThrow('cancelled')
  })
})

describe('summary step', () => {
  it('answers one bounded article per identifier', async () => {
    const stub = stubWeb(request => esummaryResponse(request.url, { 1: { title: 'A', source: 'J', pubdate: '2019' } }))
    expect(await readArticleSummaries(stub.web, ['1'], litConfig(), new AbortController().signal))
      .toMatchObject({ kind: 'answer', value: [{ pmid: '1', title: 'A', journal: 'J', year: '2019' }] })
  })

  it('reports an unavailable summary step rather than throwing', async () => {
    const stub = stubWeb(request => textResponse(request.url, 'nope', 503))
    expect(await readArticleSummaries(stub.web, ['1'], litConfig(), new AbortController().signal))
      .toMatchObject({ kind: 'unavailable', reason: { code: 'PUBMED_SERVER_ERROR' } })
    expect(stub.requests).toHaveLength(2)
  })
})
