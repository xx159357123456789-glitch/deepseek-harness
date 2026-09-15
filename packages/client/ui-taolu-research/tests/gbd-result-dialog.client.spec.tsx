// @vitest-environment jsdom
/**
 * The GBD result dialog: every conclusion branch, the limits, the two evidence
 * groups, the query record with its warnings, the artifact state, and the three
 * ways the shipped primitive dismisses it.
 *
 * Each case derives its reading from a durable payload through the real
 * derivation, so a branch that stops being reachable fails here rather than
 * only in the derivation's own spec.
 */
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { TaoluGbdArticle, TaoluGbdEvidenceRow, TaoluGbdQueryRecord } from '@deepseek-ai/dsh-tool-gbd/types'
import { GbdResultDialog } from '../src/client/GbdResultDialog.tsx'
import {
  META_VERSION, RESULT_UNREADABLE, TOOL_NAME, gbdResultOf, type GbdResultReading,
} from '../src/client/gbd-result.ts'
import { en, zh, type TaoluResearchT } from '../src/client/locales.ts'

afterEach(cleanup)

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

/**
 * The real locale runtime bound to this package's namespace, so the copy under
 * test is the shipped dictionary and its placeholder substitution.
 * @param dict - the dictionary to install as the active locale.
 * @returns the namespace-bound translate function.
 */
function seat(dict: Record<string, string>): TaoluResearchT {
  const ctx = new Context()
  const locale = new LocaleRuntime(ctx)
  locale.register('taoluResearch', 'en', dict)
  return locale.bind('taoluResearch') as TaoluResearchT
}

const enSeat = seat(en)
const zhSeat = seat(zh)

/** One durable envelope carrying every field the dialog renders. */
function meta(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    tool: TOOL_NAME,
    metaVersion: META_VERSION,
    status: 'completed',
    conclusion: 'The table holds this label.',
    limitations: ['Only one workbook was read.'],
    sources: [ROW],
    query: QUERY,
    readingScope: 'titles-abstracts',
    ...overrides,
  }
}

/**
 * The reading one durable payload produces.
 * @param payload - the durable result metadata.
 * @param argsRaw - the paired call's raw arguments; `null` stands for a call the window dropped.
 * @returns the derived reading.
 */
function readingOf(payload: unknown, argsRaw: string | null = '{"diseaseOrTopic":"type 2 diabetes"}'): GbdResultReading {
  return gbdResultOf({
    isError: false,
    meta: payload,
    call: argsRaw === null ? null : { name: TOOL_NAME, argsRaw },
  })
}

/** The reading of a block that settled with an error identity. */
function failureOf(code: string): GbdResultReading {
  return gbdResultOf({
    isError: true,
    error: { name: 'TaoluGbdError', code },
    call: { name: TOOL_NAME, argsRaw: '{"diseaseOrTopic":"type 2 diabetes"}' },
  })
}

/**
 * Render the dialog inside a harness that can reopen it, so a dismissal and the
 * open state that follows it are both real.
 * @param reading - the reading to present.
 * @param t - the copy seat.
 * @returns nothing; assertions read the rendered document.
 */
function mount(reading: GbdResultReading, t: TaoluResearchT = enSeat): void {
  render(<Harness reading={reading} t={t} />)
}

function Harness({ reading, t }: { reading: GbdResultReading; t: TaoluResearchT }) {
  const [open, setOpen] = useState(true)
  return (
    <>
      <button type="button" onClick={() => { setOpen(true) }}>reopen</button>
      <GbdResultDialog open={open} onClose={() => { setOpen(false) }} reading={reading} t={t} />
    </>
  )
}

/** The dialog element the primitive portals to the document body. */
function dialog(): HTMLElement {
  return screen.getByRole('dialog', { name: en['card.dialogTitle'] })
}

/** The mask the primitive paints behind the dialog. */
function mask(): HTMLElement {
  const found = document.querySelector('[role="presentation"] > [aria-hidden="true"]')
  if (found === null) throw new Error('the dialog rendered no mask')
  return found as HTMLElement
}

describe('the full record', () => {
  it('presents the conclusion, the limits, both evidence groups, the query record, and the artifact state', () => {
    mount(readingOf(meta()))

    expect(dialog()).toBeTruthy()
    expect(screen.getByText('Completed')).toBeTruthy()
    expect(screen.getByText('Checked topic: type 2 diabetes')).toBeTruthy()
    expect(screen.getByText('The table holds this label.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Limitations' })).toBeTruthy()
    expect(screen.getByText('Limits of this check')).toBeTruthy()
    expect(screen.getByText('Only one workbook was read.')).toBeTruthy()

    // Two evidence sources: the matched row and the PubMed record.
    expect(screen.getByText('Evidence sources · 2')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'GBD classification table' })).toBeTruthy()
    expect(screen.getByText('Type 2 diabetes')).toBeTruthy()
    expect(screen.getByText('Matched field: English name')).toBeTruthy()
    expect(screen.getByText('Sheet1, row 42')).toBeTruthy()
    expect(screen.getByText('gbd.xlsx (2026-09-01T00:00:00.000Z)')).toBeTruthy()
    expect(screen.getByText('E11')).toBeTruthy()

    expect(screen.getByRole('heading', { name: 'PubMed check' })).toBeTruthy()
    expect(screen.getByText('A study')).toBeTruthy()
    expect(screen.getByText('PMID 12345678')).toBeTruthy()

    expect(screen.getByRole('heading', { name: 'Query record' })).toBeTruthy()
    expect(screen.getByText('pubmed')).toBeTruthy()
    expect(screen.getByText('type 2 diabetes')).toBeTruthy()
    expect(screen.getByText('https://example.test/esearch')).toBeTruthy()
    expect(screen.getByText('https://example.test/efetch')).toBeTruthy()
    expect(screen.getByText('200')).toBeTruthy()
    expect(screen.getByText('2026-09-11T00:00:00.000Z')).toBeTruthy()
    expect(screen.getByText('1 search attempts, 1 article attempts')).toBeTruthy()
    expect(screen.getByText('Titles and abstracts read')).toBeTruthy()

    expect(screen.getByRole('heading', { name: 'Artifacts' })).toBeTruthy()
    expect(screen.getByText('No downloadable artifact yet')).toBeTruthy()
  })

  it('states every warning a bounded query carries', () => {
    mount(readingOf(meta({
      query: {
        ...QUERY,
        pmidsTruncated: true,
        articlesTruncated: true,
        unavailableReason: { code: 'PUBMED_UNAVAILABLE', message: 'closed' },
      },
    })))

    expect(screen.getByText('The search returned more identifiers than the configured bound and was truncated.')).toBeTruthy()
    expect(screen.getByText('The article count reached the configured bound and was truncated.')).toBeTruthy()
    expect(screen.getByText(/That query was unavailable: PUBMED_UNAVAILABLE/)).toBeTruthy()
  })

  it('omits the request URL, total count, and article row of a null field rather than inventing them', () => {
    mount(readingOf(meta({
      sources: [],
      query: { ...QUERY, articlesRequestUrl: null, totalCount: null, articleAttempts: null, articles: [] },
    })))

    expect(screen.queryByText('Article request URL')).toBeNull()
    expect(screen.queryByText('Total matches')).toBeNull()
    expect(screen.getByText('1 search attempts, 0 article attempts')).toBeTruthy()
    // Both empty groups state that they are empty instead of disappearing.
    expect(screen.getAllByText('This run produced no record here.')).toHaveLength(2)
  })

  it('states an unread abstract and an empty evidence group', () => {
    mount(readingOf(meta({
      sources: [{ ...ROW, cells: [], matchedField: 'label' }],
      query: { ...QUERY, articles: [{ ...ARTICLE, abstractRead: false }] },
    })))

    expect(screen.getByText('Matched field: Label')).toBeTruthy()
    expect(screen.getByText('This row has no retained cells.')).toBeTruthy()
    expect(screen.getByText(/No abstract returned/)).toBeTruthy()
  })

  it('states that a record declares no limitations and issued no query', () => {
    const payload = meta()
    delete payload['limitations']
    delete payload['query']
    mount(readingOf(payload))

    expect(screen.getByText('This record states no limitations.')).toBeTruthy()
    expect(screen.getByText('This run issued no query.')).toBeTruthy()
    expect(screen.getByText('Evidence sources · 1')).toBeTruthy()
  })

  it('names no topic for a call the window no longer holds', () => {
    mount(readingOf(meta(), null))

    expect(screen.getByText('Topic unavailable (the conversation window no longer holds this call)')).toBeTruthy()
  })
})

describe('every conclusion branch', () => {
  it('states the bounded no-match fact', () => {
    mount(readingOf(meta({ status: 'no_match', conclusion: 'no match', sources: [] })))

    expect(screen.getByText('No match in this table')).toBeTruthy()
    expect(screen.getByText(/holds no exact match for that label/)).toBeTruthy()
  })

  it('states a conditional settlement with its own conclusion and limits', () => {
    mount(readingOf(meta({ status: 'conditional', conclusion: 'Table evidence only.' })))

    expect(screen.getByText('Completed with limits')).toBeTruthy()
    expect(screen.getByText('Table evidence only.')).toBeTruthy()
  })

  it('names the failure code and message a readable envelope reports', () => {
    mount(readingOf(meta({
      status: 'failed',
      error: { code: 'WORKBOOK_UNREADABLE', message: 'the workbook could not be read' },
    })))

    expect(screen.getByText('Error code: WORKBOOK_UNREADABLE')).toBeTruthy()
    expect(screen.getByText('the workbook could not be read')).toBeTruthy()
  })

  it('states that a settlement the record does not explain carries no conclusion', () => {
    mount(readingOf(meta({ conclusion: '' })))

    expect(screen.getByText('This status carries no conclusion.')).toBeTruthy()
  })

  it('states the failure code of a call that settled with an error', () => {
    mount(failureOf('PUBMED_UNAVAILABLE'))

    expect(screen.getByText('Failed')).toBeTruthy()
    expect(screen.getByText('Error code: PUBMED_UNAVAILABLE')).toBeTruthy()
    // A failed call carries no record: no evidence group and no query are claimed.
    expect(screen.queryByRole('heading', { name: 'Query record' })).toBeNull()
  })

  it('states a cancelled call as cancelled', () => {
    mount(failureOf('ABORTED_BEFORE_DISPATCH'))

    expect(screen.getByText('Cancelled')).toBeTruthy()
    expect(screen.getByText(/The caller aborted this run/)).toBeTruthy()
  })

  it('states a call its Session stopped as interrupted, never as completed', () => {
    mount(gbdResultOf({
      isError: true,
      error: { name: 'Interrupted', code: 'interrupted' },
      call: null,
    }))

    expect(screen.getByText('Interrupted')).toBeTruthy()
    expect(screen.getByText(/Interrupted is not completed/)).toBeTruthy()
  })

  it('states an unreadable record by the code the fold reported and invents none of its own', () => {
    mount(readingOf({ status: 'completed' }))

    expect(screen.getByText(`Error code: ${RESULT_UNREADABLE}`)).toBeTruthy()
    expect(screen.getByText(/carries a payload this build cannot read/)).toBeTruthy()
    expect(screen.getByText('Failed')).toBeTruthy()
  })
})

describe('the dialog chrome', () => {
  it('takes its title and close label from the dictionary', () => {
    mount(readingOf(meta()), zhSeat)

    expect(screen.getByRole('dialog', { name: zh['card.dialogTitle'] })).toBeTruthy()
    expect(screen.getByRole('button', { name: zh['card.dialogClose'] })).toBeTruthy()
  })

  it('dismisses on Escape, on a mask click, and on its close control', () => {
    const onClose = vi.fn()
    render(<GbdResultDialog open onClose={onClose} reading={readingOf(meta())} t={enSeat} />)

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    fireEvent.click(mask())
    expect(onClose).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: en['card.dialogClose'] }))
    expect(onClose).toHaveBeenCalledTimes(3)
  })

  it('leaves the document with nothing mounted once it closes, and reopens', () => {
    mount(readingOf(meta()))

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'reopen' }))
    expect(screen.getByRole('dialog', { name: en['card.dialogTitle'] })).toBeTruthy()
  })
})
