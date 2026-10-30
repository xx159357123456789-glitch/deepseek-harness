/**
 * Focused specs for the DOI verifier. Only the external service is a stub
 * here; the verifier under test is the shipped one.
 */

import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DOI_VERIFY_CONFIG,
  crossrefLookup,
  encodeDoiPath,
  verifyDois,
} from '../src/doi-verify.ts'
import { stubWeb, textResponse } from './fixtures/stub.ts'
import type { WebFetchResult } from '@deepseek-ai/dsh-web'

const CROSSREF_WORK = {
  status: 'ok',
  message: {
    title: ['A landmark trial'],
    'container-title': ['Journal of Evidence'],
    author: [{ family: 'Chen' }, { family: 'Park' }, { family: 'Lee' }, { name: 'Webb' }],
    published: { 'date-parts': [[2019, 3]] },
    'updated-by': [{ type: 'retraction' }],
    DOI: '10.1000/landmark',
  },
}

const json = (url: URL, body: unknown, statusCode = 200): WebFetchResult =>
  textResponse(url, JSON.stringify(body), statusCode)

describe('encodeDoiPath', () => {
  it('single-encodes a pre-encoded segment and encodes parentheses', () => {
    expect(encodeDoiPath('10.1000/a%28b')).toBe('10.1000/a%28b')
    expect(encodeDoiPath('10.1000/a(b')).toBe('10.1000/a%28b')
  })
})

describe('verifyDois', () => {
  it('reads a CrossRef hit with note-form authors, year, journal, and retraction flag', async () => {
    const stub = stubWeb(request => {
      expect(request.url.origin + request.url.pathname).toBe('https://api.crossref.org/works/10.1000/landmark')
      return json(request.url, CROSSREF_WORK)
    })
    expect(await verifyDois(stub.web, ['10.1000/landmark'])).toEqual([{
      ok: true,
      title: 'A landmark trial',
      authors: 'Chen; Park; Lee et al.',
      year: 2019,
      journal: 'Journal of Evidence',
      retracted: true,
      registry: 'crossref',
    }])
  })

  it('reports a non-retracted CrossRef hit as retracted: false', async () => {
    const stub = stubWeb(request => json(request.url, { message: { title: ['Clean'], DOI: '10.1000/clean' } }))
    expect((await verifyDois(stub.web, ['10.1000/clean']))[0]).toMatchObject({ ok: true, retracted: false })
  })

  it('rejects a dot-segment DOI without issuing any request', async () => {
    const stub = stubWeb(request => json(request.url, CROSSREF_WORK))
    expect(await verifyDois(stub.web, ['10.1000/a/../b', '10.1000//x'])).toEqual([
      { ok: false, error: 'dot-segment in DOI' },
      { ok: false, error: 'dot-segment in DOI' },
    ])
    expect(stub.requests).toHaveLength(0)
  })

  it('falls back to doi.org when CrossRef misses, and 2xx/3xx means registered', async () => {
    const stub = stubWeb(request => {
      if (request.url.host === 'api.crossref.org') return textResponse(request.url, 'nope', 404)
      expect(request.url.origin + request.url.pathname).toBe('https://doi.org/10.5555/datacite')
      return textResponse(request.url, '', 302)
    })
    expect(await verifyDois(stub.web, ['10.5555/datacite'])).toEqual([
      { ok: true, registry: 'non-crossref', retracted: null },
    ])
  })

  it('decides ok: false from a doi.org 404', async () => {
    const stub = stubWeb(request => request.url.host === 'api.crossref.org'
      ? textResponse(request.url, 'nope', 404)
      : textResponse(request.url, '', 404))
    expect(await verifyDois(stub.web, ['10.9999/fabricated'])).toEqual([{ ok: false }])
  })

  it('answers ok: null rather than fabricated when neither source is reachable', async () => {
    const down = stubWeb(() => { throw new Error('socket closed') })
    expect(await verifyDois(down.web, ['10.9999/down'])).toEqual([
      { ok: null, error: 'unverified (network)', retracted: null },
    ])
    expect(down.requests).toHaveLength(2)

    const serverError = stubWeb(request => request.url.host === 'api.crossref.org'
      ? textResponse(request.url, 'oops', 500)
      : textResponse(request.url, '', 503))
    expect((await verifyDois(serverError.web, ['10.9999/5xx']))[0]).toMatchObject({ ok: null })
  })

  it('answers one result per input, in input order', async () => {
    const stub = stubWeb(request => request.url.pathname.endsWith('landmark')
      ? json(request.url, CROSSREF_WORK)
      : textResponse(request.url, '', 404))
    const [hit, miss] = await verifyDois(stub.web, ['10.1000/landmark', '10.9999/missing'])
    expect(hit?.ok).toBe(true)
    expect(miss?.ok).toBe(false)
  })
})

describe('crossrefLookup', () => {
  it('returns the top match with doi, title, authors, year, and score', async () => {
    const stub = stubWeb(request => {
      expect(request.url.searchParams.get('query.bibliographic')).toBe('Chen 2019 landmark trial')
      expect(request.url.searchParams.get('rows')).toBe('1')
      return json(request.url, { message: { items: [{ ...CROSSREF_WORK.message, score: 42.5 }] } })
    })
    expect(await crossrefLookup(stub.web, 'Chen 2019 landmark trial')).toEqual({
      doi: '10.1000/landmark',
      title: 'A landmark trial',
      authors: 'Chen; Park; Lee et al.',
      year: 2019,
      score: 42.5,
    })
  })

  it('returns null for an empty hit list, a malformed body, or a failed request', async () => {
    const empty = stubWeb(request => json(request.url, { message: { items: [] } }))
    expect(await crossrefLookup(empty.web, 'nothing')).toBeNull()

    const bad = stubWeb(request => textResponse(request.url, '<html>'))
    expect(await crossrefLookup(bad.web, 'nothing')).toBeNull()

    const down = stubWeb(() => { throw new Error('down') })
    expect(await crossrefLookup(down.web, 'nothing')).toBeNull()
  })

  it('honours the configured response bound', async () => {
    const stub = stubWeb(request => textResponse(request.url, `{"message":{"items":[${'x'.repeat(64)}]}}`))
    expect(await crossrefLookup(stub.web, 'x', { ...DEFAULT_DOI_VERIFY_CONFIG, maxResponseChars: 32 })).toBeNull()
  })
})
