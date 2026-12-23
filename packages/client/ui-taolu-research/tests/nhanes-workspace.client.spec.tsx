// @vitest-environment jsdom
/**
 * The NHANES dictionary workspace as a user sees it: the empty state, a run in
 * flight, each settled status including `no_match`, the failure code, the full
 * reading with its matches and measured dictionary, the request bound, and the
 * composer guard.
 *
 * Props are fed directly, so each case is one piece of real behavior. Copy is
 * asserted through the shipped dictionary, bound through the real locale runtime.
 */
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type {
  TaoluNhanesMatchRow, TaoluNhanesPresentedRun, TaoluNhanesProjection,
} from '@deepseek-ai/dsh-tool-nhanes-dictionary/types'
import {
  NhanesWorkspace, NhanesResearchPanel, composeNhanesRequest,
  type NhanesWorkspaceProps, type NhanesResearchPanelProps,
} from '../src/client/NhanesWorkspace.tsx'
import { NHANES_KEYWORD_LIMIT } from '../src/client/nhanes-view.ts'
import { WIRE_BOUNDS } from '@deepseek-ai/dsh-tool-nhanes-dictionary/src/wire.ts'
import { enSeat, zhSeat } from './qa-fixtures.client.ts'

afterEach(cleanup)

const START = 'Start the dictionary search'
const KEYWORD_FIELD = 'Search keyword for the next NHANES dictionary search'

/** One matched row, in BMX_J unless the case overrides it. */
function nhanesMatch(overrides: Partial<TaoluNhanesMatchRow> = {}): TaoluNhanesMatchRow {
  return {
    variableName: 'bmxbmi',
    category: 'Examination',
    module: 'BMX_J',
    summaryEn: 'Body Mass Index (kg/m**2)',
    descriptionZh: '体质指数（千克/平方米）',
    descriptionEn: 'Body Mass Index (kg/m**2)',
    population: 'Both males and females 2 YEARS - 150 YEARS',
    truncatedFields: [],
    ...overrides,
  }
}

/** One measured dictionary, as the upstream reader reports it. */
function nhanesDictionary() {
  return {
    fields: ['所属 Category', '数据模块', '变量名称', '变量简介-英文', '变量详情-中文', '变量详情-英文', '变量针对的调查人群'],
    recordCount: 10,
    distinctVariableNames: 9,
    moduleCount: 8,
    source: { fileName: 'dictionary.json', sha256: 'aabbccdd', bytes: 2048, readMs: 1 },
  }
}

/** One projected run: a settled completed call unless the case overrides it. */
function nhanesRun(overrides: Partial<TaoluNhanesPresentedRun> = {}): TaoluNhanesPresentedRun {
  return {
    callId: 'call-1',
    input: { keyword: 'bmxbmi' },
    status: 'completed',
    startedAt: 1,
    completedAt: 2,
    conclusion: '已在 NHANES 变量字典中命中 1 个变量。',
    limitations: ['本结果仅描述变量字典。'],
    matches: [nhanesMatch()],
    matchCount: 1,
    matchesTruncated: false,
    dictionaryFields: nhanesDictionary().fields,
    dictionary: nhanesDictionary(),
    ...overrides,
  }
}

/** One `taoluNhanesDictionary` projection value over a latest run. */
function nhanesProjection(latest: TaoluNhanesPresentedRun | null, pending = 0): TaoluNhanesProjection {
  return {
    tool: 'taolu_nhanes_dictionary_lookup',
    metaVersion: 1,
    latest,
    pending,
    settled: latest === null ? 0 : 1,
  }
}

/**
 * Render the workspace over one projection.
 * @param props - the workspace props to override.
 * @returns the submit spy the case may assert on.
 */
function mount(props: Partial<NhanesWorkspaceProps> = {}): Mock<(request: string) => void> {
  const onSubmitRequest = vi.fn()
  render(
    <NhanesWorkspace
      dialogOpen="none"
      onDialogChange={vi.fn()}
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

describe('NhanesWorkspace bounds', () => {
  it('pins the panel copy of the request bound to the Host protocol bound', () => {
    expect(NHANES_KEYWORD_LIMIT).toBe(WIRE_BOUNDS.requestField)
  })
})

describe('NhanesWorkspace empty state', () => {
  it('states that no search has run yet', () => {
    mount()

    expect(screen.getByText('No dictionary search yet')).toBeTruthy()
    expect(screen.getByText(/affects the next search only/)).toBeTruthy()
  })

  it('states the keyword control, the bound, and the draft hint', () => {
    mount()

    expect(screen.getByText('NHANES dictionary')).toBeTruthy()
    expect(screen.getByText(/Searches the deployed NHANES variable dictionary/)).toBeTruthy()
    expect(screen.getByRole('textbox', { name: KEYWORD_FIELD })).toBeTruthy()
    expect(counter()).toBe(`0 / ${String(NHANES_KEYWORD_LIMIT)} characters`)
    expect(screen.getByText(/kept in this panel only/)).toBeTruthy()
    expect(screen.getByRole('button', { name: START }).querySelector('svg')).not.toBeNull()
  })
})

describe('NhanesWorkspace submission', () => {
  it('counts the keyword against the bound, and submits the same keyword it counted', () => {
    const onSubmitRequest = mount()
    // The composed message is the one the panel hands to the composer: it names
    // the tool and carries the trimmed keyword.
    expect(composeNhanesRequest(' bmxbmi ', enSeat)).toContain('taolu_nhanes_dictionary_lookup')

    typeKeyword('  bmxbmi  ')
    expect(counter()).toBe(`6 / ${String(NHANES_KEYWORD_LIMIT)} characters`)
    pressStart()

    const submitted = onSubmitRequest.mock.calls[0]?.[0] as string
    expect(submitted).toBe(composeNhanesRequest(' bmxbmi ', enSeat))
    expect(submitted).toContain('bmxbmi')
    expect(submitted).not.toContain('  bmxbmi  ')
  })

  it('refuses a blank keyword without touching the composer', () => {
    const onSubmitRequest = mount()

    typeKeyword('   ')
    fireEvent.keyDown(screen.getByRole('textbox', { name: KEYWORD_FIELD }), { key: 'Enter' })
    pressStart()

    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Enter a search keyword first.')

    // Any other key is typing, not submitting.
    typeKeyword('bmxbmi')
    fireEvent.keyDown(screen.getByRole('textbox', { name: KEYWORD_FIELD }), { key: 'a' })
    expect(onSubmitRequest).not.toHaveBeenCalled()
    pressStart()
    expect(onSubmitRequest).toHaveBeenCalledOnce()
  })

  it('accepts a keyword of exactly the bound and refuses one character more', () => {
    const onSubmitRequest = mount()

    typeKeyword('中'.repeat(NHANES_KEYWORD_LIMIT))
    expect(counter()).toBe(`${String(NHANES_KEYWORD_LIMIT)} / ${String(NHANES_KEYWORD_LIMIT)} characters`)
    pressStart()
    expect(onSubmitRequest).toHaveBeenCalledOnce()

    cleanup()
    const refused = mount()
    typeKeyword('中'.repeat(NHANES_KEYWORD_LIMIT + 1))
    expect(counter()).toBe(`${String(NHANES_KEYWORD_LIMIT + 1)} / ${String(NHANES_KEYWORD_LIMIT)} characters`)
    pressStart()
    expect(refused).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toMatch(/exceeds the character bound/)
  })

  it('never overwrites a draft, an attachment, or a submission in flight', () => {
    const onSubmitRequest = mount({ composerFree: false })

    typeKeyword('bmxbmi')
    const start = screen.getByRole('button', { name: START }) as HTMLButtonElement
    expect(start.disabled).toBe(true)
    fireEvent.click(start)
    fireEvent.keyDown(screen.getByRole('textbox', { name: KEYWORD_FIELD }), { key: 'Enter' })

    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getAllByRole('status').map(node => node.textContent))
      .toContain('The conversation composer already holds a draft or attachments, and this panel will not overwrite it. Clear the composer first, or send from there.')
  })
})

describe('NhanesWorkspace run states', () => {
  it('states a call in flight, and an interrupted one as unreported work', () => {
    const pending = nhanesRun({ status: 'running', conclusion: undefined, limitations: undefined })
    mount({ projection: nhanesProjection(pending) })
    expect(screen.getByText('Running')).toBeTruthy()
    expect(screen.getByText('This run has not returned a result yet.')).toBeTruthy()

    cleanup()
    mount({ projection: nhanesProjection(pending), running: false })
    expect(screen.getByText('Interrupted')).toBeTruthy()
    expect(screen.getByText(/Interrupted is not completed/)).toBeTruthy()
  })

  it('presents no_match as a bounded fact about the dictionary, not as a failure', () => {
    mount({
      projection: nhanesProjection(nhanesRun({
        status: 'no_match',
        conclusion: '该字典中没有命中该关键词的条目。',
        limitations: ['本结果仅描述变量字典。'],
        matches: undefined,
        matchCount: 0,
        matchesTruncated: false,
      })),
    })

    expect(screen.getByText('No match in this dictionary')).toBeTruthy()
    expect(screen.getByText(/not a claim that no such variable exists/)).toBeTruthy()
    expect(screen.getByText('0 matches')).toBeTruthy()
    expect(screen.queryByText(/Error code/)).toBeNull()
  })

  it('names the failure code the Host reported and invents none of its own', () => {
    mount({
      projection: nhanesProjection(nhanesRun({
        status: 'failed',
        conclusion: undefined,
        limitations: undefined,
        matches: undefined,
        matchCount: undefined,
        matchesTruncated: undefined,
        dictionaryFields: undefined,
        dictionary: undefined,
        error: { name: 'TaoluNhanesToolError', code: 'RESULT_UNREADABLE', message: 'the tool result carries no readable NHANES dictionary projection metadata' },
      })),
    })

    expect(screen.getByText('Failed')).toBeTruthy()
    expect(screen.getByText('Error code: RESULT_UNREADABLE')).toBeTruthy()
    expect(screen.getByText('the tool result carries no readable NHANES dictionary projection metadata')).toBeTruthy()
  })

  it('states a cancellation as its own state', () => {
    mount({
      projection: nhanesProjection(nhanesRun({
        status: 'cancelled',
        conclusion: undefined,
        limitations: undefined,
        matches: undefined,
        matchCount: undefined,
        matchesTruncated: undefined,
        dictionaryFields: undefined,
        dictionary: undefined,
        error: { code: 'ABORTED', message: 'the caller aborted the call' },
      })),
    })

    expect(screen.getByText('Cancelled')).toBeTruthy()
    expect(screen.getByText('Error code: ABORTED')).toBeTruthy()
  })
})

describe('NhanesWorkspace reading', () => {
  it('presents the matches, their provenance, the measured dictionary, the conclusion, and the limits', () => {
    mount({ projection: nhanesProjection(nhanesRun()) })

    expect(screen.getByText('Hit entries · 1')).toBeTruthy()
    expect(screen.getByText('1 matches')).toBeTruthy()
    expect(screen.getByText('BMX_J bmxbmi')).toBeTruthy()
    expect(screen.getByText('Examination · Body Mass Index (kg/m**2)')).toBeTruthy()
    expect(screen.getByText('Surveyed population: Both males and females 2 YEARS - 150 YEARS')).toBeTruthy()

    expect(screen.getByText('Measured dictionary')).toBeTruthy()
    expect(screen.getByText('dictionary.json · 10 records · 8 data modules')).toBeTruthy()
    expect(screen.getByText('sha256: aabbccdd')).toBeTruthy()
    expect(screen.getByText('Fields: 所属 Category, 数据模块, 变量名称, 变量简介-英文, 变量详情-中文, 变量详情-英文, 变量针对的调查人群')).toBeTruthy()

    expect(screen.getByText('已在 NHANES 变量字典中命中 1 个变量。')).toBeTruthy()
    expect(screen.getByText('Limits of this search')).toBeTruthy()
    expect(screen.getByText('本结果仅描述变量字典。')).toBeTruthy()
    expect(screen.getByText('Keyword: bmxbmi')).toBeTruthy()
  })

  it('flags a truncated result instead of presenting the cut as the whole answer', () => {
    mount({
      projection: nhanesProjection(nhanesRun({
        matches: [nhanesMatch(), nhanesMatch({ module: 'BPX_J', variableName: 'bpxdiast' })],
        matchCount: 80,
        matchesTruncated: true,
      })),
    })

    expect(screen.getByText('Hit entries · 2')).toBeTruthy()
    expect(screen.getByText('80 matches')).toBeTruthy()
    expect(screen.getByText('The configured bound was reached and some matches were truncated.')).toBeTruthy()
    expect(screen.getByText('BPX_J bpxdiast')).toBeTruthy()
  })

  it('says each absent field is absent, without inventing a reading', () => {
    mount({
      projection: nhanesProjection(nhanesRun({
        input: { keyword: '' },
        status: 'failed',
        conclusion: undefined,
        limitations: undefined,
        matches: undefined,
        matchCount: undefined,
        matchesTruncated: undefined,
        dictionaryFields: undefined,
        dictionary: undefined,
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
    mount({ projection: nhanesProjection(nhanesRun()), t: zhSeat })

    expect(screen.getByText('NHANES 变量字典')).toBeTruthy()
    expect(screen.queryByText('尚无字典检索记录')).toBeNull()
    expect(screen.getByText('调查人群：Both males and females 2 YEARS - 150 YEARS')).toBeTruthy()

    cleanup()
    mount({ t: zhSeat })
    expect(screen.getByText('尚无字典检索记录')).toBeTruthy()
  })
})

describe('NhanesResearchPanel', () => {
  it('reads the taoluNhanesDictionary projection and submits through the Session composer', () => {
    const setDraft = vi.fn()
    const submit = vi.fn()
    const projection = nhanesProjection(nhanesRun())
    const props = {
      sessionId: 'session-1',
      useSession: ((selector: (value: { running: boolean }) => unknown) => selector({ running: true })),
      useProjection: ((key: string, selector?: (value: unknown) => unknown) => {
        const value = key === 'taoluNhanesDictionary' ? projection : undefined
        return selector === undefined ? value : selector(value)
      }),
      useInput: ((selector: (value: unknown) => unknown) => selector({
        draft: '', attachmentIds: [], draftRev: 0, phase: 'plain', occurrences: [], queue: [],
      })),
      inputActions: { setDraft, submit },
      t: enSeat,
    } as unknown as NhanesResearchPanelProps

    render(<NhanesResearchPanel {...props} />)

    expect(screen.getByRole('region', { name: 'NHANES dictionary' })).toBeTruthy()
    typeKeyword('bmxbmi')
    pressStart()
    expect(setDraft).toHaveBeenCalledOnce()
    expect(submit).toHaveBeenCalledOnce()
    expect((setDraft.mock.calls[0]?.[0] as string)).toContain('taolu_nhanes_dictionary_lookup')
  })

  it('opens the Step 1 dialog in its fetch-based mode: no embedded snapshot and no fetch until a keyword is wired', () => {
    const fetchMock = vi.fn(() => {
      throw new Error('the dialog must not fetch before a keyword reaches its q prop')
    })
    vi.stubGlobal('fetch', fetchMock)
    const props = {
      sessionId: 'session-1',
      useSession: ((selector: (value: { running: boolean }) => unknown) => selector({ running: true })),
      useProjection: (() => undefined),
      useInput: ((selector: (value: unknown) => unknown) => selector({
        draft: '', attachmentIds: [], draftRev: 0, phase: 'plain', occurrences: [], queue: [],
      })),
      inputActions: { setDraft: vi.fn(), submit: vi.fn() },
      t: enSeat,
    } as unknown as NhanesResearchPanelProps

    render(<NhanesResearchPanel {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open variable dictionary' }))

    expect(screen.getByRole('dialog', { name: 'NHANES variable-dictionary research' })).toBeTruthy()
    // The static artifact is gone: nothing renders until a keyword reaches the fetch.
    expect(screen.queryByText('99-00')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
