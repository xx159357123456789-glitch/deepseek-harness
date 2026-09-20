// @vitest-environment jsdom
/**
 * The cohort-dictionary workspace as a user sees it: the empty state, a run in
 * flight, each settled status including `no_match`, the failure code, the full
 * reading with its hits and sources, the request bound, and the composer guard.
 *
 * Props are fed directly, so each case is one piece of real behavior. Copy is
 * asserted through the shipped dictionary, bound through the real locale runtime.
 */
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  CohortWorkspace, CohortResearchPanel, composeCohortRequest,
  type CohortWorkspaceProps, type CohortResearchPanelProps,
} from '../src/client/CohortWorkspace.tsx'
import { COHORT_KEYWORD_LIMIT } from '../src/client/cohort-view.ts'
import { enSeat, zhSeat } from './qa-fixtures.client.ts'
import { cohortHit, cohortProjection, cohortRun } from './cohort-fixtures.client.ts'

afterEach(cleanup)

const START = 'Start the dictionary search'
const KEYWORD_FIELD = 'Search keyword for the next dictionary search'

/**
 * Render the workspace over one projection.
 * @param props - the workspace props to override.
 * @returns the submit spy the case may assert on.
 */
function mount(props: Partial<CohortWorkspaceProps> = {}): Mock<(request: string) => void> {
  const onSubmitRequest = vi.fn()
  render(
    <CohortWorkspace
      running
      projection={undefined}
      composerFree
      onSubmitRequest={onSubmitRequest}
      t={enSeat}
      {...props}
    />,
  )
  return onSubmitRequest
}

/** Type into the keyword field, named by the dictionary in use. */
function typeKeyword(value: string, name: string = KEYWORD_FIELD): void {
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } })
}

/** Press the panel's one submit verb. */
function pressStart(name: string = START): void {
  fireEvent.click(screen.getByRole('button', { name }))
}

/** The count the panel reports, read off its live counter. */
function counter(): string {
  return screen.getAllByRole('status')[0]!.textContent ?? ''
}

describe('CohortWorkspace empty state', () => {
  it('states that no search has run yet', () => {
    mount()

    expect(screen.getByText('No dictionary search yet')).toBeTruthy()
    expect(screen.getByText(/affects the next search only/)).toBeTruthy()
  })

  it('states the keyword control, the bound, and the draft hint', () => {
    mount()

    expect(screen.getByText('Cohort dictionaries')).toBeTruthy()
    expect(screen.getByText(/Searches the CHARLS and CLHLS cohort dictionaries/)).toBeTruthy()
    expect(screen.getByRole('textbox', { name: KEYWORD_FIELD })).toBeTruthy()
    expect(counter()).toBe(`0 / ${String(COHORT_KEYWORD_LIMIT)} characters`)
    expect(screen.getByText(/kept in this panel only/)).toBeTruthy()
    expect(screen.getByRole('button', { name: START }).querySelector('svg')).not.toBeNull()
  })
})

describe('CohortWorkspace submission', () => {
  it('counts the keyword against the bound, and submits the same keyword it counted', () => {
    const onSubmitRequest = mount()
    // The composed message is the one the panel hands to the composer: it names
    // the tool and carries the trimmed keyword.
    expect(composeCohortRequest(' bmi ', enSeat)).toContain('taolu_cohort_variable_search')

    typeKeyword('  bmi  ')
    expect(counter()).toBe(`3 / ${String(COHORT_KEYWORD_LIMIT)} characters`)
    pressStart()

    const submitted = onSubmitRequest.mock.calls[0]?.[0] as string
    expect(submitted).toBe(composeCohortRequest(' bmi ', enSeat))
    expect(submitted).toContain('bmi')
    expect(submitted).not.toContain('  bmi  ')
  })

  it('refuses a blank keyword without touching the composer', () => {
    const onSubmitRequest = mount()

    typeKeyword('   ')
    fireEvent.keyDown(screen.getByRole('textbox', { name: KEYWORD_FIELD }), { key: 'Enter' })
    pressStart()

    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Enter a search keyword first.')

    // Any other key is typing, not submitting.
    typeKeyword('bmi')
    fireEvent.keyDown(screen.getByRole('textbox', { name: KEYWORD_FIELD }), { key: 'a' })
    expect(onSubmitRequest).not.toHaveBeenCalled()
    pressStart()
    expect(onSubmitRequest).toHaveBeenCalledOnce()
  })

  it('accepts a keyword of exactly the bound and refuses one character more', () => {
    const onSubmitRequest = mount()

    typeKeyword('中'.repeat(COHORT_KEYWORD_LIMIT))
    expect(counter()).toBe(`${String(COHORT_KEYWORD_LIMIT)} / ${String(COHORT_KEYWORD_LIMIT)} characters`)
    pressStart()
    expect(onSubmitRequest).toHaveBeenCalledOnce()
    expect(onSubmitRequest.mock.calls[0]?.[0] as string).toContain('中'.repeat(COHORT_KEYWORD_LIMIT))

    cleanup()
    const refused = mount()
    typeKeyword('中'.repeat(COHORT_KEYWORD_LIMIT + 1))
    expect(counter()).toBe(`${String(COHORT_KEYWORD_LIMIT + 1)} / ${String(COHORT_KEYWORD_LIMIT)} characters`)
    pressStart()
    expect(refused).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/exceeds the character bound/)
  })

  it('never overwrites a draft, an attachment, or a submission in flight', () => {
    const onSubmitRequest = mount({ composerFree: false })

    typeKeyword('bmi')
    const start = screen.getByRole('button', { name: START }) as HTMLButtonElement
    expect(start.disabled).toBe(true)
    fireEvent.click(start)
    // The Enter path runs the same guard: the composer is not free, so the
    // submit verb refuses before it touches anything.
    fireEvent.keyDown(screen.getByRole('textbox', { name: KEYWORD_FIELD }), { key: 'Enter' })

    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getAllByRole('status').map(node => node.textContent))
      .toContain('The conversation composer already holds a draft or attachments, and this panel will not overwrite it. Clear the composer first, or send from there.')
  })
})

describe('CohortWorkspace run states', () => {
  it('states a call in flight, and an interrupted one as unreported work', () => {
    const pending = cohortRun({ status: 'running', conclusion: undefined, limitations: undefined })
    mount({ projection: cohortProjection(pending) })
    expect(screen.getByText('Running')).toBeTruthy()
    expect(screen.getByText('This run has not returned a result yet.')).toBeTruthy()

    cleanup()
    mount({ projection: cohortProjection(pending), running: false })
    expect(screen.getByText('Interrupted')).toBeTruthy()
    expect(screen.getByText(/Interrupted is not completed/)).toBeTruthy()
  })

  it('presents no_match as a bounded fact about the two dictionaries, not as a failure', () => {
    mount({
      projection: cohortProjection(cohortRun({
        status: 'no_match',
        conclusion: '两份字典中没有命中该关键词的条目。',
        limitations: ['字典检索只覆盖 CHARLS 与 CLHLS 两份字典。'],
        hits: undefined,
        totalMatches: 0,
        truncated: false,
      })),
    })

    expect(screen.getByText('No match in these dictionaries')).toBeTruthy()
    expect(screen.getByText(/not a claim that no such variable exists/)).toBeTruthy()
    expect(screen.getByText('0 matches')).toBeTruthy()
    expect(screen.queryByText(/Error code/)).toBeNull()
  })

  it('names the failure code the Host reported and invents none of its own', () => {
    mount({
      projection: cohortProjection(cohortRun({
        status: 'failed',
        conclusion: undefined,
        limitations: undefined,
        hits: undefined,
        sources: undefined,
        totalMatches: undefined,
        truncated: undefined,
        error: { name: 'TaoluCohortError', code: 'RESULT_UNREADABLE', message: 'the tool result carries no readable cohort dictionary projection metadata' },
      })),
    })

    expect(screen.getByText('Failed')).toBeTruthy()
    expect(screen.getByText('Error code: RESULT_UNREADABLE')).toBeTruthy()
    expect(screen.getByText('the tool result carries no readable cohort dictionary projection metadata')).toBeTruthy()
  })

  it('states a cancellation as its own state', () => {
    mount({
      projection: cohortProjection(cohortRun({
        status: 'cancelled',
        conclusion: undefined,
        limitations: undefined,
        hits: undefined,
        sources: undefined,
        totalMatches: undefined,
        truncated: undefined,
        error: { code: 'ABORTED', message: 'the caller aborted the call' },
      })),
    })

    expect(screen.getByText('Cancelled')).toBeTruthy()
    expect(screen.getByText('Error code: ABORTED')).toBeTruthy()
  })
})

describe('CohortWorkspace reading', () => {
  it('presents the hits, their provenance, the dictionary sources, the conclusion, and the limits', () => {
    mount({ projection: cohortProjection(cohortRun()) })

    expect(screen.getByText('Hit entries · 1')).toBeTruthy()
    expect(screen.getByText('1 matches')).toBeTruthy()
    expect(screen.getByText('CHARLS bmi: 体质量指数')).toBeTruthy()
    expect(screen.getByText('CHARLS.csv, row 42')).toBeTruthy()

    expect(screen.getByText('Dictionary sources')).toBeTruthy()
    expect(screen.getByText('CHARLS · CHARLS.csv · 2 entries')).toBeTruthy()
    expect(screen.getByText('CLHLS · CLHLS.xlsx · 3 entries')).toBeTruthy()

    expect(screen.getByText('在 CHARLS 字典中命中 1 个变量条目。')).toBeTruthy()
    expect(screen.getByText('Limits of this search')).toBeTruthy()
    expect(screen.getByText('字典检索只覆盖 CHARLS 与 CLHLS 两份字典。')).toBeTruthy()
    expect(screen.getByText('Keyword: bmi')).toBeTruthy()
  })

  it('flags a truncated result instead of presenting the cut as the whole answer', () => {
    mount({
      projection: cohortProjection(cohortRun({
        hits: [cohortHit(), cohortHit({ queue: 'CLHLS', variable: 'height', meaning: '身高', file: 'CLHLS.xlsx' })],
        totalMatches: 80,
        truncated: true,
      })),
    })

    expect(screen.getByText('Hit entries · 2')).toBeTruthy()
    expect(screen.getByText('80 matches')).toBeTruthy()
    expect(screen.getByText('The configured bound was reached and some matches were truncated.')).toBeTruthy()
    expect(screen.getByText('CLHLS height: 身高')).toBeTruthy()
  })

  it('says each absent field is absent, without inventing a reading', () => {
    mount({
      projection: cohortProjection(cohortRun({
        input: { keyword: '' },
        status: 'failed',
        conclusion: undefined,
        limitations: undefined,
        hits: undefined,
        sources: undefined,
        totalMatches: undefined,
        truncated: undefined,
        error: { code: 'TOOL_FAILED', message: 'the call failed' },
      })),
    })

    expect(screen.getByText('The arguments of this call are no longer readable.')).toBeTruthy()
    expect(screen.getByText('This run carries no conclusion text.')).toBeTruthy()
    expect(screen.getByText('This run matched no entry.')).toBeTruthy()
    expect(screen.getByText('This run carries no dictionary source record.')).toBeTruthy()
    expect(screen.getByText('This record states no limitations.')).toBeTruthy()
    expect(screen.queryByText(/matches$/)).toBeNull()
  })

  it('renders the same reading in the Chinese dictionary', () => {
    mount({ projection: cohortProjection(cohortRun()), t: zhSeat })

    expect(screen.getByText('队列变量字典')).toBeTruthy()
    expect(screen.queryByText('尚无字典检索记录')).toBeNull()
    expect(screen.getByText('CHARLS bmi：体质量指数')).toBeTruthy()
    expect(screen.getByText('CHARLS.csv 第 42 行')).toBeTruthy()

    cleanup()
    mount({ t: zhSeat })
    expect(screen.getByText('尚无字典检索记录')).toBeTruthy()
  })
})

describe('CohortResearchPanel', () => {
  it('reads the taoluCohortDictionary projection and submits through the Session composer', () => {
    const setDraft = vi.fn()
    const submit = vi.fn()
    const projection = cohortProjection(cohortRun())
    const props = {
      sessionId: 'session-1',
      useSession: ((selector: (value: { running: boolean }) => unknown) => selector({ running: true })),
      useProjection: ((key: string, selector?: (value: unknown) => unknown) => {
        const value = key === 'taoluCohortDictionary' ? projection : undefined
        return selector === undefined ? value : selector(value)
      }),
      useInput: ((selector: (value: unknown) => unknown) => selector({
        draft: '', attachmentIds: [], draftRev: 0, phase: 'plain', occurrences: [], queue: [],
      })),
      inputActions: { setDraft, submit },
      t: enSeat,
    } as unknown as CohortResearchPanelProps

    render(<CohortResearchPanel {...props} />)

    expect(screen.getByRole('region', { name: 'Cohort dictionaries' })).toBeTruthy()
    typeKeyword('bmi')
    pressStart()
    expect(setDraft).toHaveBeenCalledOnce()
    expect(submit).toHaveBeenCalledOnce()
    expect((setDraft.mock.calls[0]?.[0] as string)).toContain('taolu_cohort_variable_search')
  })
})
