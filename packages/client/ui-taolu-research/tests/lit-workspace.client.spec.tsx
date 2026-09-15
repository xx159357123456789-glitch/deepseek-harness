// @vitest-environment jsdom
/**
 * The bibliometrics workspace as a user sees it: the empty state, a run in
 * flight, each settled status including `no_results` and `conditional`, the
 * failure code, the full reading, the request bound, and the composer guard.
 *
 * Props are fed directly, so each case is one piece of real behavior. Copy is
 * asserted through the shipped dictionary, bound through the real locale runtime.
 */
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { LitWorkspace, LitResearchPanel, composeLitRequest, type LitWorkspaceProps, type LitResearchPanelProps } from '../src/client/LitWorkspace.tsx'
import { LIT_QUERY_LIMIT } from '../src/client/lit-view.ts'
import { enSeat, zhSeat } from './qa-fixtures.client.ts'
import { litArticle, litProjection, litRun } from './lit-fixtures.client.ts'

afterEach(cleanup)

const START = 'Start the literature check'
const TOPIC_FIELD = 'Research topic for the next literature check'

/**
 * Render the workspace over one projection.
 * @param props - the workspace props to override.
 * @returns the submit spy the case may assert on.
 */
function mount(props: Partial<LitWorkspaceProps> = {}): Mock<(request: string) => void> {
  const onSubmitRequest = vi.fn()
  render(
    <LitWorkspace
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

/** Type into the topic field, named by the dictionary in use. */
function typeTopic(value: string, name: string = TOPIC_FIELD): void {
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

describe('LitWorkspace empty state', () => {
  it('states that no check has run yet', () => {
    mount()

    expect(screen.getByText('No literature check yet')).toBeTruthy()
    expect(screen.getByText(/affects the next check only/)).toBeTruthy()
  })

  it('states the topic control, the bound, and the draft hint', () => {
    mount()

    expect(screen.getByText('Bibliometrics')).toBeTruthy()
    expect(screen.getByText(/Searches PubMed for the topic/)).toBeTruthy()
    expect(screen.getByRole('textbox', { name: TOPIC_FIELD })).toBeTruthy()
    expect(counter()).toBe(`0 / ${String(LIT_QUERY_LIMIT)} characters`)
    expect(screen.getByText(/kept in this panel only/)).toBeTruthy()
    expect(screen.getByRole('button', { name: START }).querySelector('svg')).not.toBeNull()
  })
})

describe('LitWorkspace submission', () => {
  it('counts the topic against the bound, and submits the same topic it counted', () => {
    const onSubmitRequest = mount()
    // The composed message is the one the panel hands to the composer: it names
    // the tool and carries the trimmed topic.
    expect(composeLitRequest(' acupuncture ', enSeat)).toContain('taolu_literature_feasibility')

    typeTopic('  acupuncture  ')
    // The count is the topic's own characters, which is what the Host's
    // `maxQueryChars` bounds; the message submitted names the tool beside it.
    expect(counter()).toBe(`11 / ${String(LIT_QUERY_LIMIT)} characters`)
    pressStart()

    const submitted = onSubmitRequest.mock.calls[0]?.[0] as string
    expect(submitted).toBe(composeLitRequest(' acupuncture ', enSeat))
    expect(submitted).toContain('acupuncture')
    expect(submitted).not.toContain('  acupuncture  ')
  })

  it('refuses a blank topic without touching the composer', () => {
    const onSubmitRequest = mount()

    typeTopic('   ')
    pressStart()

    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Enter a research topic first.')
  })

  it('accepts a topic of exactly the bound and refuses one character more', () => {
    const onSubmitRequest = mount()

    typeTopic('中'.repeat(LIT_QUERY_LIMIT))
    expect(counter()).toBe(`${String(LIT_QUERY_LIMIT)} / ${String(LIT_QUERY_LIMIT)} characters`)
    pressStart()
    expect(onSubmitRequest).toHaveBeenCalledOnce()
    expect(onSubmitRequest.mock.calls[0]?.[0] as string).toContain('中'.repeat(LIT_QUERY_LIMIT))

    cleanup()
    const refused = mount()
    typeTopic('中'.repeat(LIT_QUERY_LIMIT + 1))
    expect(counter()).toBe(`${String(LIT_QUERY_LIMIT + 1)} / ${String(LIT_QUERY_LIMIT)} characters`)
    pressStart()
    expect(refused).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/exceeds the character bound/)
  })

  it('never overwrites a draft, an attachment, or a submission in flight', () => {
    const onSubmitRequest = mount({ composerFree: false })

    typeTopic('acupuncture')
    const start = screen.getByRole('button', { name: START }) as HTMLButtonElement
    expect(start.disabled).toBe(true)
    fireEvent.click(start)

    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getAllByRole('status').map(node => node.textContent))
      .toContain('The conversation composer already holds a draft or attachments, and this panel will not overwrite it. Clear the composer first, or send from there.')
  })
})

describe('LitWorkspace run states', () => {
  it('states a call in flight, and an interrupted one as unreported work', () => {
    mount({ projection: litProjection(litRun({ status: 'running' })) })
    expect(screen.getByText('Measuring')).toBeTruthy()
    expect(screen.getByText('This check has not returned a result yet.')).toBeTruthy()

    cleanup()
    mount({ projection: litProjection(litRun({ status: 'running' })), running: false })
    expect(screen.getByText('Interrupted')).toBeTruthy()
    expect(screen.getByText(/Interrupted is not completed/)).toBeTruthy()
  })

  it('presents no_results as a bounded fact about the source, not as a failure', () => {
    mount({
      projection: litProjection(litRun({
        status: 'no_results',
        outcome: 'no_results',
        volume: { totalResults: 0, source: 'pubmed', retrievedAt: '2026-09-12T00:00:00.000Z' },
        duplicateCheck: undefined,
        topArticles: [],
        similarTopics: [],
      })),
    })

    expect(screen.getByText('No result for this query')).toBeTruthy()
    expect(screen.getByText(/not a claim that no related research exists/)).toBeTruthy()
    expect(screen.getByText('0 matching records')).toBeTruthy()
    expect(screen.queryByText(/Error code/)).toBeNull()
  })

  it('presents conditional with its own state and the volume that stands', () => {
    mount({
      projection: litProjection(litRun({
        status: 'conditional',
        outcome: 'conditional',
        duplicateCheck: undefined,
      })),
    })

    expect(screen.getByText('Completed with limits')).toBeTruthy()
    expect(screen.getByText(/with no coverage judgement backing it/)).toBeTruthy()
    expect(screen.getByText('1078 matching records')).toBeTruthy()
    expect(screen.queryByText('Coverage judgement: Clear bibliometric coverage')).toBeNull()
  })

  it('names the failure code the Host reported and invents none of its own', () => {
    mount({
      projection: litProjection(litRun({
        status: 'failed',
        outcome: undefined,
        volume: undefined,
        duplicateCheck: undefined,
        topArticles: undefined,
        similarTopics: undefined,
        conclusion: undefined,
        error: { name: 'TaoluLitError', code: 'PUBMED_UNAVAILABLE', message: 'the source did not answer' },
      })),
    })

    expect(screen.getByText('Failed')).toBeTruthy()
    expect(screen.getByText('Error code: PUBMED_UNAVAILABLE')).toBeTruthy()
    expect(screen.getByText('the source did not answer')).toBeTruthy()
  })

  it('states a cancellation as its own state', () => {
    mount({
      projection: litProjection(litRun({
        status: 'cancelled',
        error: { code: 'ABORTED', message: 'the caller aborted the call' },
      })),
    })

    expect(screen.getByText('Cancelled')).toBeTruthy()
    expect(screen.getByText('Error code: ABORTED')).toBeTruthy()
  })
})

describe('LitWorkspace reading', () => {
  it('presents the volume, its source, the coverage judgement, the articles, the similar topics, the conclusion, and the limits', () => {
    mount({ projection: litProjection(litRun()) })

    // Volume, with the locator and retrieval time the record carries.
    expect(screen.getByText('Literature volume')).toBeTruthy()
    expect(screen.getByText('1078 matching records')).toBeTruthy()
    expect(screen.getByText('Source: pubmed')).toBeTruthy()
    expect(screen.getByText('Retrieved at: 2026-09-12T00:00:00.000Z')).toBeTruthy()
    expect(screen.getByText('Expression: acupuncture[Title/Abstract]')).toBeTruthy()

    // Coverage judgement: the Chinese word for the level, and the caveat.
    expect(screen.getByText('Coverage judgement')).toBeTruthy()
    expect(screen.getByText('Coverage judgement: Clear bibliometric coverage')).toBeTruthy()
    expect(screen.getByText('That judgement flags a repetition risk; it does not confirm a repetition.')).toBeTruthy()

    // Candidate articles with the fields the record carries.
    expect(screen.getByText('Candidate articles · 1')).toBeTruthy()
    expect(screen.getByText('A bibliometric study of acupuncture')).toBeTruthy()
    expect(screen.getByText('PMID 12345678')).toBeTruthy()
    expect(screen.getByText('Journal: Journal of Ethnopharmacology')).toBeTruthy()
    expect(screen.getByText('Year: 2021')).toBeTruthy()

    // Similar topics with their count and ratio.
    expect(screen.getByText('Similar topics · 1')).toBeTruthy()
    expect(screen.getByText('acupuncture therapy')).toBeTruthy()
    expect(screen.getByText('120 matches · ratio 0.75')).toBeTruthy()

    // The Host's conclusion text verbatim, then the record's limits.
    expect(screen.getByText('该主题在 PubMed 有文献量读数，且文献计量覆盖明确。')).toBeTruthy()
    expect(screen.getByText('Limits of this check')).toBeTruthy()
    expect(screen.getByText('文献量或数量接近不构成重复的充分证据。')).toBeTruthy()
  })

  it('states the source locator and descriptor version the record carries, verbatim', () => {
    // The locator is the evidence of where the reading came from. The assertion
    // reads the value out of the fixture record rather than a hardcoded string,
    // so the case fails if the panel prints anything else.
    const run = litRun({
      source: {
        id: 'pubmed',
        locator: 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=acupuncture&datetype=pdat&mindate=2020&maxdate=2026',
        version: 3,
      },
    })
    const locator = run.source?.locator as string
    mount({ projection: litProjection(run) })

    const shown = screen.getByText(locator)
    expect(shown.textContent).toBe(locator)
    expect(shown.textContent).toContain('esearch.fcgi')
    expect(screen.getByText('Source pubmed · descriptor version 3')).toBeTruthy()
  })

  it('leaves the locator out when the record carries no source, rather than inventing one', () => {
    mount({ projection: litProjection(litRun({ source: undefined })) })

    expect(screen.queryByText(/https?:\/\//)).toBeNull()
    expect(screen.queryByText(/descriptor version/)).toBeNull()
  })

  it('leaves an absent article field out rather than printing a placeholder', () => {
    mount({
      projection: litProjection(litRun({
        topArticles: [litArticle({ journal: null, year: null })],
      })),
    })

    expect(screen.getByText('A bibliometric study of acupuncture')).toBeTruthy()
    expect(screen.queryByText(/^Journal:/)).toBeNull()
    expect(screen.queryByText(/^Year:/)).toBeNull()
  })

  it('says each absent field is absent, without inventing a reading', () => {
    mount({
      projection: litProjection(litRun({
        volume: undefined,
        duplicateCheck: undefined,
        topArticles: [],
        similarTopics: [],
        conclusion: undefined,
        limitations: [],
      })),
    })

    expect(screen.getByText('This run reached no volume reading.')).toBeTruthy()
    expect(screen.getByText('This run reached no coverage judgement.')).toBeTruthy()
    expect(screen.getByText('This run returned no candidate article.')).toBeTruthy()
    expect(screen.getByText('This run measured no similar topic.')).toBeTruthy()
    expect(screen.getByText('This run carries no conclusion text.')).toBeTruthy()
    expect(screen.getByText('This record states no limitations.')).toBeTruthy()
  })

  it('states each of the four coverage levels in its own words', () => {
    const cases = [
      ['no_coverage_found', 'Coverage judgement: No bibliometric coverage found'],
      ['possible_coverage', 'Coverage judgement: Possible bibliometric coverage'],
      ['clear_coverage', 'Coverage judgement: Clear bibliometric coverage'],
      ['indeterminate', 'Coverage judgement: Indeterminate'],
    ] as const

    for (const [level, expected] of cases) {
      cleanup()
      mount({
        projection: litProjection(litRun({
          duplicateCheck: { query: 'q', totalResults: 1, evidenceLevel: level },
        })),
      })
      expect(screen.getByText(expected)).toBeTruthy()
    }
  })

  it('renders the same reading in the Chinese dictionary', () => {
    mount({ projection: litProjection(litRun()), t: zhSeat })

    expect(screen.getByText('文献计量学')).toBeTruthy()
    expect(screen.queryByText('尚无文献调研记录')).toBeNull()
    expect(screen.getByText('覆盖判定：文献计量覆盖明确')).toBeTruthy()
    expect(screen.getByText('该判定只是重复风险的提示，不是重复确认。')).toBeTruthy()
    expect(screen.getByText('PMID 12345678')).toBeTruthy()

    cleanup()
    mount({ t: zhSeat })
    expect(screen.getByText('尚无文献调研记录')).toBeTruthy()
  })
})

describe('LitResearchPanel', () => {
  it('reads the taoluLit projection and submits through the Session composer', () => {
    const setDraft = vi.fn()
    const submit = vi.fn()
    const projection = litProjection(litRun())
    const props = {
      sessionId: 'session-1',
      useSession: ((selector: (value: { running: boolean }) => unknown) => selector({ running: true })),
      useProjection: ((key: string, selector?: (value: unknown) => unknown) => {
        const value = key === 'taoluLit' ? projection : undefined
        return selector === undefined ? value : selector(value)
      }),
      useInput: ((selector: (value: unknown) => unknown) => selector({
        draft: '', attachmentIds: [], draftRev: 0, phase: 'plain', occurrences: [], queue: [],
      })),
      inputActions: { setDraft, submit },
      t: enSeat,
    } as unknown as LitResearchPanelProps

    render(<LitResearchPanel {...props} />)

    expect(screen.getByText('1078 matching records')).toBeTruthy()
    typeTopic('acupuncture')
    pressStart()
    expect(setDraft).toHaveBeenCalledOnce()
    expect(submit).toHaveBeenCalledOnce()
    expect((setDraft.mock.calls[0]?.[0] as string)).toContain('taolu_literature_feasibility')
  })
})
