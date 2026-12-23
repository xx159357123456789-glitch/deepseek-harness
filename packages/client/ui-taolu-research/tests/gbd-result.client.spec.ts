/**
 * The GBD result card's derivation: what one settled tool call presents.
 *
 * Two things are pinned here beyond the branches. The first is the pair of
 * literals this browser half mirrors from the Host — the failure code a
 * result with no error identity folds to, the code an unreadable envelope folds
 * to, and the envelope version — which are observed by driving the Host fold and
 * the Host producer rather than restated. The second is the reason the card
 * reads the block's own metadata: the `taoluGbd` projection keeps one `latest`
 * run, so a card built from it would present a later run's conclusion for an
 * earlier run, and this spec folds a superseding run to show exactly that.
 */
import { describe, expect, it } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session/types'
import type {
  TaoluGbdArticle, TaoluGbdEvidenceRow, TaoluGbdQueryRecord, TaoluGbdResult,
} from '@deepseek-ai/dsh-tool-gbd/types'
import { taoluGbdProjectionDefinition } from '@deepseek-ai/dsh-tool-gbd/src/projection.ts'
import { gbdMetaFromValue } from '@deepseek-ai/dsh-tool-gbd/src/result.ts'
import {
  META_VERSION, RESULT_UNREADABLE, TOOL_FAILED, gbdResultOf, readingStatusOf, type GbdResultSource,
} from '../src/client/gbd-result.ts'

const DEFINITION = taoluGbdProjectionDefinition

/** One workbook evidence row, as the durable envelope carries it. */
const ROW: TaoluGbdEvidenceRow = {
  workbook: 'gbd.xlsx',
  workbookModifiedAt: '2026-09-01T00:00:00.000Z',
  sheet: 'Sheet1',
  rowNumber: 42,
  label: 'Type 2 diabetes',
  matchedField: 'nameEn',
  matchType: 'exact',
  cells: [{ column: 'B', value: 'E11' }],
}

/** One article row, as the durable envelope carries it. */
const ARTICLE: TaoluGbdArticle = {
  pmid: '12345678',
  title: 'A study',
  abstract: 'text',
  journal: 'Lancet',
  publishedAt: '2020',
  abstractRead: true,
}

/** One PubMed record, as the durable envelope carries it. */
const QUERY: TaoluGbdQueryRecord = {
  database: 'pubmed',
  term: 'type 2 diabetes',
  requestUrl: 'https://example.test/esearch',
  articlesRequestUrl: 'https://example.test/efetch',
  searchAttempts: 1,
  articleAttempts: 1,
  totalCount: 1,
  pmidsTruncated: false,
  statusCode: 200,
  retrievedAt: '2026-09-11T00:00:00.000Z',
  articles: [ARTICLE],
  articlesTruncated: false,
  readingScope: 'titles-abstracts',
  unavailableReason: null,
}

/** The canonical Host value one settled run produced. */
function envelope(overrides: Partial<TaoluGbdResult> = {}): TaoluGbdResult {
  return {
    status: 'completed',
    metaVersion: META_VERSION,
    tool: 'taolu_gbd_feasibility',
    provenance: {
      sourceId: ROW.workbook, query: QUERY.term, queriedAt: QUERY.retrievedAt,
      dataVersion: ROW.workbookModifiedAt, toolName: 'taolu_gbd_feasibility',
    },
    conclusion: 'The table holds this label.',
    limitations: ['Only one workbook was read.'],
    matches: [ROW],
    queries: [QUERY],
    readingScope: 'titles-abstracts',
    ...overrides,
  }
}

/**
 * The durable metadata payload the Host produces for one envelope.
 * @param value - the canonical settled value.
 * @returns the payload the tool persists, with `undefined` fields removed.
 */
function metaOf(value: TaoluGbdResult): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(gbdMetaFromValue(value)).filter(([, field]) => field !== undefined),
  )
}

/** One durable metadata payload carrying every field the card renders. */
function fullMeta(): Record<string, unknown> {
  return metaOf(envelope())
}

/** One payload with a key removed, which is how an absent field reaches a reader. */
function without(meta: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(meta).filter(([name]) => name !== key))
}

/** One `tool/call` event for the GBD tool. */
function callEvent(seq: number, callId: string, args = '{"diseaseOrTopic":"type 2 diabetes"}') {
  return { type: 'tool/call', seq, time: 1000 + seq, data: { turn: 1, step: 1, callId, name: 'taolu_gbd_feasibility', arguments: args } }
}

/** One `tool/result` event for a call this fold tracks. */
function resultEvent(seq: number, callId: string, settled: {
  isError: boolean
  error?: { name: string; code: string }
  meta?: unknown
}) {
  return {
    type: 'tool/result',
    seq,
    time: 2000 + seq,
    data: {
      turn: 1,
      step: 1,
      message: {
        role: 'tool',
        content: [{
          type: 'tool-result',
          toolCallId: callId,
          content: [{ type: 'text', text: 'the model-facing result text' }],
          isError: settled.isError,
        }],
      },
      ...settled.error === undefined ? {} : { error: settled.error },
      ...settled.meta === undefined ? {} : { meta: settled.meta },
    },
  }
}

/** Every scripted event shape this spec folds. */
type ScriptedEvent = ReturnType<typeof callEvent> | ReturnType<typeof resultEvent>

/** One event shaped well enough for the unit's fold, as the fold spec builds them. */
function asEvent(event: ScriptedEvent): SessionEvent {
  return event as unknown as SessionEvent
}

/** Fold a scripted event list through the Host unit as the registry would. */
function fold(events: readonly ScriptedEvent[]) {
  let state = DEFINITION.init()
  for (const event of events) state = DEFINITION.apply(state, asEvent(event))
  return state
}

/** The settled block one result event produces, as the conversation fold freezes it. */
function settledBlock(
  settled: { isError: boolean; error?: { name: string; code: string }; meta?: unknown },
  args = '{"diseaseOrTopic":"type 2 diabetes"}',
): GbdResultSource {
  return {
    isError: settled.isError,
    ...settled.error === undefined ? {} : { error: settled.error },
    ...settled.meta === undefined ? {} : { meta: settled.meta },
    call: { name: 'taolu_gbd_feasibility', argsRaw: args },
  }
}

describe('the literals this reader mirrors from the Host', () => {
  it('folds a failure with no error identity to the code this reader presents', () => {
    // The dominant GBD failure path: `TaoluGbdError extends Error`, so the
    // registry attaches no `errorInfo` and the loop writes the result event with
    // no `error` field at all.
    const state = fold([callEvent(0, 'c1'), resultEvent(1, 'c1', { isError: true })])
    const reading = gbdResultOf(settledBlock({ isError: true }))

    expect(state.latest?.error?.code).toBe(TOOL_FAILED)
    expect(reading).toEqual({ kind: 'failed', topic: 'type 2 diabetes', code: TOOL_FAILED })
    // The Host fold and this reader agree on what such a run is.
    expect(state.latest?.status).toBe(readingStatusOf(reading))
  })

  it('folds an unreadable envelope to the code this reader presents', () => {
    const state = fold([callEvent(0, 'c1'), resultEvent(1, 'c1', { isError: false, meta: {} })])
    const reading = gbdResultOf(settledBlock({ isError: false, meta: {} }))

    expect(state.latest?.error?.code).toBe(RESULT_UNREADABLE)
    expect(reading).toEqual({ kind: 'unreadable', topic: 'type 2 diabetes' })
    expect(state.latest?.status).toBe(readingStatusOf(reading))
  })

  it('accepts the envelope version and the tool name the Host produces', () => {
    const payload = fullMeta()

    expect(payload['metaVersion']).toBe(META_VERSION)
    expect(gbdResultOf(settledBlock({ isError: false, meta: payload })).kind).toBe('result')
  })

  it('agrees with the Host fold about the abort codes and the synthesized interruption', () => {
    for (const code of ['ABORTED', 'ABORTED_BEFORE_DISPATCH', 'CANCELLED']) {
      const state = fold([callEvent(0, 'c1'), resultEvent(1, 'c1', { isError: true, error: { name: 'TaoluGbdError', code } })])
      const reading = gbdResultOf(settledBlock({ isError: true, error: { name: 'TaoluGbdError', code } }))

      expect(reading.kind).toBe('cancelled')
      expect(readingStatusOf(reading)).toBe(state.latest?.status)
    }

    const stopped = gbdResultOf(settledBlock({
      isError: true,
      error: { name: 'Interrupted', code: 'interrupted' },
    }))
    expect(stopped.kind).toBe('stopped')
    expect(readingStatusOf(stopped)).toBe('interrupted')
  })
})

describe('gbdResultOf reading a settled block', () => {
  it('reads the record the envelope carries', () => {
    const reading = gbdResultOf(settledBlock({ isError: false, meta: fullMeta() }))

    expect(reading.kind).toBe('result')
    if (reading.kind !== 'result') return
    expect(reading.topic).toBe('type 2 diabetes')
    expect(reading.record).toEqual({
      status: 'completed',
      conclusion: { kind: 'text', text: 'The table holds this label.' },
      limitations: ['Only one workbook was read.'],
      sources: [ROW],
      query: QUERY,
      readingScope: 'titles-abstracts',
    })
    expect(readingStatusOf(reading)).toBe('completed')
  })

  it('states the bounded no-match fact rather than a conclusion', () => {
    const meta = metaOf(envelope({ status: 'no_match', conclusion: 'no match', matches: [] }))

    const reading = gbdResultOf(settledBlock({ isError: false, meta }))
    expect(reading.kind === 'result' && reading.record.conclusion).toEqual({ kind: 'no_match' })
    expect(reading.kind === 'result' && reading.record.sources).toEqual([])
  })

  it('states the failure a readable envelope reports, with its code and message', () => {
    const meta = { ...fullMeta(), status: 'failed', error: { code: 'PUBMED_UNAVAILABLE', message: 'PubMed down' } }

    const reading = gbdResultOf(settledBlock({ isError: false, meta }))
    expect(reading.kind === 'result' && reading.record.conclusion).toEqual({
      kind: 'failed',
      code: 'PUBMED_UNAVAILABLE',
      message: 'PubMed down',
    })
  })

  it('falls back to an unknown code for a failure that carries none', () => {
    const meta = { ...fullMeta(), status: 'failed' }

    const reading = gbdResultOf(settledBlock({ isError: false, meta }))
    expect(reading.kind === 'result' && reading.record.conclusion).toEqual({
      kind: 'failed',
      code: 'UNKNOWN',
      message: '',
    })
  })

  it('concludes nothing for an envelope that carries no text, and nothing for an empty one', () => {
    const absent = gbdResultOf(settledBlock({ isError: false, meta: without(fullMeta(), 'conclusion') }))
    const empty = gbdResultOf(settledBlock({ isError: false, meta: { ...fullMeta(), conclusion: '' } }))

    expect(absent.kind === 'result' && absent.record.conclusion).toEqual({ kind: 'none' })
    expect(empty.kind === 'result' && empty.record.conclusion).toEqual({ kind: 'none' })
    // A record that states no limits still states that much.
    expect(absent.kind === 'result' && absent.record.limitations).toEqual(['Only one workbook was read.'])
  })

  it('reads a record that states no limitations and issued no query', () => {
    const meta = without(without(fullMeta(), 'limitations'), 'query')

    const reading = gbdResultOf(settledBlock({ isError: false, meta }))
    expect(reading.kind === 'result' && reading.record.limitations).toEqual([])
    expect(reading.kind === 'result' && reading.record.query).toBeUndefined()
  })

  it('names no topic when the window no longer holds the call, and none when the arguments name none', () => {
    const truncated = gbdResultOf({
      isError: false,
      meta: fullMeta(),
      call: null,
    })
    const unparsable = gbdResultOf(settledBlock({ isError: false, meta: fullMeta() }, '{"diseaseOrTopic"'))
    const notAnObject = gbdResultOf(settledBlock({ isError: false, meta: fullMeta() }, 'null'))
    const wrongType = gbdResultOf(settledBlock({ isError: false, meta: fullMeta() }, '{"diseaseOrTopic":42}'))
    const emptyTopic = gbdResultOf(settledBlock({ isError: false, meta: fullMeta() }, '{"diseaseOrTopic":""}'))

    for (const reading of [truncated, unparsable, notAnObject, wrongType, emptyTopic]) {
      expect(reading.topic).toBeUndefined()
    }
  })
})

describe('gbdResultOf refusing a payload it cannot read', () => {
  const malformed: readonly (readonly [string, unknown])[] = [
    ['a payload that is not an object', 'meta'],
    ['a null payload', null],
    ['an array payload', []],
    ['a foreign tool', { ...fullMeta(), tool: 'another_tool' }],
    ['a version this reader does not know', { ...fullMeta(), metaVersion: META_VERSION + 1 }],
    ['a status that is not a settlement', { ...fullMeta(), status: 'running' }],
    ['a status that is not text', { ...fullMeta(), status: 1 }],
    ['a conclusion that is not text', { ...fullMeta(), conclusion: 7 }],
    ['a reading scope this reader does not know', { ...fullMeta(), readingScope: 'everything' }],
    ['limitations that are not a list', { ...fullMeta(), limitations: 'none' }],
    ['a limitation that is not text', { ...fullMeta(), limitations: [7] }],
    ['sources that are not a list', { ...fullMeta(), sources: {} }],
    ['an evidence row that is not an object', { ...fullMeta(), sources: [7] }],
    ['an evidence row without a workbook name', { ...fullMeta(), sources: [{ ...ROW, workbook: 7 }] }],
    ['an evidence row with a fractional row number', { ...fullMeta(), sources: [{ ...ROW, rowNumber: 1.5 }] }],
    ['an evidence row with a row number below one', { ...fullMeta(), sources: [{ ...ROW, rowNumber: 0 }] }],
    ['an evidence row whose row number is not a number', { ...fullMeta(), sources: [{ ...ROW, rowNumber: '42' }] }],
    ['an evidence row without a label', { ...fullMeta(), sources: [{ ...ROW, label: 7 }] }],
    ['an evidence row that claims another match kind', { ...fullMeta(), sources: [{ ...ROW, matchType: 'fuzzy' }] }],
    ['an evidence row matched on an unknown field', { ...fullMeta(), sources: [{ ...ROW, matchedField: 'other' }] }],
    ['an evidence row matched on a field that is not text', { ...fullMeta(), sources: [{ ...ROW, matchedField: 7 }] }],
    ['cells that are not a list', { ...fullMeta(), sources: [{ ...ROW, cells: 'B' }] }],
    ['a cell that is not an object', { ...fullMeta(), sources: [{ ...ROW, cells: [7] }] }],
    ['a cell without a column', { ...fullMeta(), sources: [{ ...ROW, cells: [{ value: 'E11' }] }] }],
    ['a query that is not an object', { ...fullMeta(), query: 'pubmed' }],
    ['a query without a database', { ...fullMeta(), query: { ...QUERY, database: 7 } }],
    ['a search attempt count that is not a number', { ...fullMeta(), query: { ...QUERY, searchAttempts: '1' } }],
    ['a search attempt count that is fractional', { ...fullMeta(), query: { ...QUERY, searchAttempts: 1.5 } }],
    ['a status code that is not a number', { ...fullMeta(), query: { ...QUERY, statusCode: '200' } }],
    ['a status code that is fractional', { ...fullMeta(), query: { ...QUERY, statusCode: 200.5 } }],
    ['a truncation flag that is not a boolean', { ...fullMeta(), query: { ...QUERY, pmidsTruncated: 'no' } }],
    ['an article truncation flag that is not a boolean', { ...fullMeta(), query: { ...QUERY, articlesTruncated: 'no' } }],
    ['a retrieval time that is not text', { ...fullMeta(), query: { ...QUERY, retrievedAt: 7 } }],
    ['an article request URL that is neither text nor null', { ...fullMeta(), query: { ...QUERY, articlesRequestUrl: 7 } }],
    ['an article attempt count that is neither a number nor null', { ...fullMeta(), query: { ...QUERY, articleAttempts: '1' } }],
    ['an article attempt count that is fractional', { ...fullMeta(), query: { ...QUERY, articleAttempts: 1.5 } }],
    ['a total count that is neither a number nor null', { ...fullMeta(), query: { ...QUERY, totalCount: '1' } }],
    ['a total count that is fractional', { ...fullMeta(), query: { ...QUERY, totalCount: 1.5 } }],
    ['a query reading scope this reader does not know', { ...fullMeta(), query: { ...QUERY, readingScope: 'none' } }],
    ['an unavailable reason that is not an object', { ...fullMeta(), query: { ...QUERY, unavailableReason: 'closed' } }],
    ['an unavailable reason without a code', { ...fullMeta(), query: { ...QUERY, unavailableReason: { message: 'closed' } } }],
    ['articles that are not a list', { ...fullMeta(), query: { ...QUERY, articles: 'A study' } }],
    ['an article that is not an object', { ...fullMeta(), query: { ...QUERY, articles: [7] } }],
    ['an article without a title', { ...fullMeta(), query: { ...QUERY, articles: [{ ...ARTICLE, title: 7 }] } }],
    ['an article whose abstract flag is not a boolean', { ...fullMeta(), query: { ...QUERY, articles: [{ ...ARTICLE, abstractRead: 'yes' }] } }],
    ['an article whose nullable fields are neither text nor null', {
      ...fullMeta(),
      query: { ...QUERY, articles: [{ ...ARTICLE, abstract: 7, journal: 7, publishedAt: 7 }] },
    }],
    ['an article whose journal is neither text nor null', { ...fullMeta(), query: { ...QUERY, articles: [{ ...ARTICLE, journal: 7 }] } }],
    ['an article whose publication date is neither text nor null', { ...fullMeta(), query: { ...QUERY, articles: [{ ...ARTICLE, publishedAt: 7 }] } }],
    ['a failure identity that is not an object', { ...fullMeta(), error: 'failed' }],
    ['a failure identity without a message', { ...fullMeta(), error: { code: 'PUBMED_UNAVAILABLE' } }],
  ]

  it.each(malformed)('refuses %s', (_label, meta) => {
    const reading = gbdResultOf(settledBlock({ isError: false, meta }))

    expect(reading).toEqual({ kind: 'unreadable', topic: 'type 2 diabetes' })
    // An unreadable record is a failed run, never a completed one.
    expect(readingStatusOf(reading)).toBe('failed')
  })

  it('accepts a payload that carries the fields it does not render as absent', () => {
    // Absence is not malformation: a record that states no evidence is a record.
    const minimal = metaOf(envelope({ status: 'conditional', matches: [], queries: [] }))

    const reading = gbdResultOf(settledBlock({ isError: false, meta: minimal }))
    expect(reading.kind).toBe('result')
    expect(reading.kind === 'result' && reading.record.sources).toEqual([])
    expect(reading.kind === 'result' && reading.record.query).toBeUndefined()
  })
})

describe('readingStatusOf', () => {
  it('presents the record status of a readable result and one status per outcome', () => {
    const readable = gbdResultOf(settledBlock({ isError: false, meta: fullMeta() }))
    expect(readingStatusOf(readable)).toBe('completed')

    const unreadable = gbdResultOf(settledBlock({ isError: false, meta: {} }))
    expect(readingStatusOf(unreadable)).toBe('failed')

    const failed = gbdResultOf(settledBlock({ isError: true, error: { name: 'TaoluGbdError', code: 'WHO_KNOWS' } }))
    expect(readingStatusOf(failed)).toBe('failed')

    const cancelled = gbdResultOf(settledBlock({ isError: true, error: { name: 'TaoluGbdError', code: 'CANCELLED' } }))
    expect(readingStatusOf(cancelled)).toBe('cancelled')

    const stopped = gbdResultOf(settledBlock({ isError: true, error: { name: 'Interrupted', code: 'interrupted' } }))
    expect(readingStatusOf(stopped)).toBe('interrupted')
  })
})

describe('a card whose run a later run superseded', () => {
  it('still reads its own record while the projection serves the later run', () => {
    const first = metaOf(envelope({ conclusion: 'The first run concluded this.' }))
    const second = metaOf(envelope({ conclusion: 'The second run concluded that.' }))
    const state = fold([
      callEvent(0, 'first'),
      callEvent(1, 'second'),
      resultEvent(2, 'first', { isError: false, meta: first }),
      resultEvent(3, 'second', { isError: false, meta: second }),
    ])

    // The projection keeps the latest run alone; a card built from it would show
    // the second run's conclusion under the first call's identity.
    expect(state.latest?.callId).toBe('second')
    expect(state.latest?.conclusion).toBe('The second run concluded that.')

    const reading = gbdResultOf(settledBlock({ isError: false, meta: first }))
    expect(reading.kind === 'result' && reading.record.conclusion).toEqual({
      kind: 'text',
      text: 'The first run concluded this.',
    })
  })
})
