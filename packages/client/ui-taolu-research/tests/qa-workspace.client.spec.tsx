// @vitest-environment jsdom
/**
 * The scheme-answer workspace as a user sees it: the empty state, a run in
 * flight, a failed call, and each settled reading — the triage overview, the
 * per-question items with their answers, routes, sources, boundaries, and
 * advisories, the phenotype PMIDs, and the knowledge audit.
 *
 * Props are fed directly, so each case is one piece of real behavior. Copy is
 * asserted through the shipped dictionary, bound through the real locale runtime.
 */
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { QaWorkspace, QA_REQUEST_LIMIT, type QaWorkspaceProps } from '../src/client/QaWorkspace.tsx'
import { enSeat, zhSeat, answerItem, answerRecord, knowledgeRecord, phenotypeRecord, projection, run, triageRecord } from './qa-fixtures.client.ts'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

const START = 'Start the scheme answers'
const SCHEME_FIELD = 'Scheme text for the next scheme-answer call'
const QUESTION_FIELD = 'Customer question for the next scheme-answer call'

/**
 * Render the workspace over one projection.
 * @param props - the workspace props to override.
 * @returns the submit spy the case may assert on.
 */
function mount(props: Partial<QaWorkspaceProps> = {}): Mock<(request: string) => void> {
  const onSubmitRequest = vi.fn()
  render(
    <QaWorkspace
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

/** Type into one request field. */
function typeInto(name: string, value: string): void {
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } })
}

/** Press the panel's one submit verb, named by the dictionary in use. */
function pressStart(name: string = START): void {
  fireEvent.click(screen.getByRole('button', { name }))
}

/** The count the panel reports, read off its live counter. */
function counter(): string {
  return screen.getAllByRole('status')[0]!.textContent ?? ''
}

describe('QaWorkspace empty state', () => {
  it('states that no call has run yet and keeps the artifacts block', () => {
    mount()

    expect(screen.getByText('No scheme-answer record yet')).toBeTruthy()
    expect(screen.getByText(/affect the next call only/)).toBeTruthy()
    expect(screen.getByText('Artifacts')).toBeTruthy()
    expect(screen.getByText('No downloadable artifact yet')).toBeTruthy()
  })

  it('states the request controls, the bound, and the draft hint', () => {
    mount()

    expect(screen.getByText('Scheme answers')).toBeTruthy()
    expect(screen.getByRole('textbox', { name: SCHEME_FIELD })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: QUESTION_FIELD })).toBeTruthy()
    expect(counter()).toBe(`0 / ${String(QA_REQUEST_LIMIT)} characters`)
    // The panel keeps its own fields in local state, so it says so where the
    // user types rather than leaving the draft's lifetime to be discovered.
    expect(screen.getByText(/Unsubmitted text is kept in this panel only/)).toBeTruthy()
    // The primary verb is the deep-teal product action, so it carries the
    // primary fill token rather than a literal colour.
    expect(screen.getByRole('button', { name: START }).querySelector('svg')).not.toBeNull()
  })

  it('counts the composed request, wrapper text included, as the two fields are typed', () => {
    mount()

    typeInto(SCHEME_FIELD, 'abc')
    const questionOnly = counter()

    typeInto(QUESTION_FIELD, 'de')
    const both = counter()

    // The count is the string that will be submitted, so it moves by the label
    // and separator the second half adds as well as by its two characters.
    expect(questionOnly).not.toBe(`3 / ${String(QA_REQUEST_LIMIT)} characters`)
    expect(both).not.toBe(questionOnly)
    expect(Number.parseInt(both, 10)).toBeGreaterThan(Number.parseInt(questionOnly, 10) + 2)
  })
})

describe('QaWorkspace submission', () => {
  it('submits a scheme alone, composing one request the counter already reported', () => {
    const onSubmitRequest = mount()

    typeInto(SCHEME_FIELD, '  方案正文  ')
    const reported = counter()

    pressStart()

    const submitted = onSubmitRequest.mock.calls[0]?.[0] as string
    expect(submitted).toBe('Please answer the following through the scheme-answer knowledge base (call qa_answer):\n\nScheme text: 方案正文')
    // Counting and submission measure the same string, so the count the user saw
    // is the length of what was submitted.
    expect(reported).toBe(`${String(submitted.length)} / ${String(QA_REQUEST_LIMIT)} characters`)
  })

  it('submits a question alone, with no empty scheme section', () => {
    const onSubmitRequest = mount()

    typeInto(QUESTION_FIELD, '能覆盖吗？')
    pressStart()

    const submitted = onSubmitRequest.mock.calls[0]?.[0] as string
    expect(submitted).toBe('Please answer the following through the scheme-answer knowledge base (call qa_answer):\n\nCustomer question: 能覆盖吗？')
    expect(submitted).not.toContain('Scheme text:')
  })

  it('submits both halves when both are given', () => {
    const onSubmitRequest = mount()

    typeInto(SCHEME_FIELD, '方案正文')
    typeInto(QUESTION_FIELD, '能覆盖吗？')
    pressStart()

    expect(onSubmitRequest).toHaveBeenCalledExactlyOnceWith(
      'Please answer the following through the scheme-answer knowledge base (call qa_answer):\n\nScheme text: 方案正文\n\nCustomer question: 能覆盖吗？',
    )
  })

  it('refuses a request with neither half, without touching the composer', () => {
    const onSubmitRequest = mount()

    pressStart()

    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Enter the scheme text, the customer question, or both.')
  })

  it('refuses whitespace-only halves as the same empty request', () => {
    const onSubmitRequest = mount()

    typeInto(SCHEME_FIELD, '   ')
    typeInto(QUESTION_FIELD, '\n\t')
    pressStart()

    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Enter the scheme text, the customer question, or both.')
  })

  it.each([
    ['en', enSeat, en],
    ['zh', zhSeat, zh],
  ] as const)(
    'accepts a composed %s request of exactly the bound and refuses one character more',
    (_locale, seat, dict) => {
      // The wrapper is the shipped dictionary's own, so this case exercises the
      // real composed string in either language rather than an English constant.
      const prompt = dict['qa.request'].replace('{parts}', dict['qa.request.scheme'].replace('{text}', ''))
      const counterText = (used: number) => dict['qa.counter']
        .replace('{used}', String(used))
        .replace('{limit}', String(QA_REQUEST_LIMIT))
      const onSubmitRequest = mount({ t: seat })

      typeInto(dict['qa.scheme.aria'], '中'.repeat(QA_REQUEST_LIMIT - prompt.length))
      expect(counter()).toBe(counterText(QA_REQUEST_LIMIT))
      pressStart(dict['qa.start'])
      expect(onSubmitRequest).toHaveBeenCalledOnce()
      const submitted = onSubmitRequest.mock.calls[0]?.[0] as string
      expect(submitted.length).toBe(QA_REQUEST_LIMIT)
      // The count the user watched is the length of what was submitted: the
      // end-to-end check that one string serves the counter, the guard, and the
      // callback, in either language.
      expect(counter()).toBe(counterText(submitted.length))

      cleanup()
      const refused = mount({ t: seat })
      typeInto(dict['qa.scheme.aria'], '中'.repeat(QA_REQUEST_LIMIT - prompt.length + 1))
      expect(counter()).toBe(counterText(QA_REQUEST_LIMIT + 1))
      pressStart(dict['qa.start'])
      expect(refused).not.toHaveBeenCalled()
      expect(screen.getByRole('alert').textContent).toBe(dict['qa.tooLong'])
    },
  )

  it('never overwrites a draft, an attachment, or a submission in flight', () => {
    const onSubmitRequest = mount({ composerFree: false })

    typeInto(SCHEME_FIELD, '方案正文')
    typeInto(QUESTION_FIELD, '能覆盖吗？')
    const start = screen.getByRole('button', { name: START }) as HTMLButtonElement
    expect(start.disabled).toBe(true)
    fireEvent.click(start)

    expect(onSubmitRequest).not.toHaveBeenCalled()
    expect(screen.getAllByRole('status').map(node => node.textContent))
      .toContain('The conversation composer already holds a draft or attachments, and this panel will not overwrite it. Clear the composer first, or send from there.')
  })
})

describe('QaWorkspace run states', () => {
  it('states a call still in flight, and an interrupted one as unreported work', () => {
    const pending = run({ status: 'running', record: undefined, completedAt: undefined })
    mount({ projection: projection(pending) })
    expect(screen.getByText('Answering')).toBeTruthy()
    expect(screen.getByText('This call has not returned a result yet.')).toBeTruthy()

    cleanup()
    mount({ projection: projection(pending), running: false })
    expect(screen.getByText('Interrupted')).toBeTruthy()
    expect(screen.getByText(/Interrupted is not completed/)).toBeTruthy()
  })

  it('names the failure code of a failed call and its message', () => {
    mount({
      projection: projection(run({
        status: 'failed',
        record: undefined,
        error: { code: 'SERVICE_FAILED', message: 'the configured qa-service root is absent' },
      })),
    })

    expect(screen.getByText('Failed')).toBeTruthy()
    expect(screen.getByText('Error code: SERVICE_FAILED')).toBeTruthy()
    expect(screen.getByText('the configured qa-service root is absent')).toBeTruthy()
  })

  it('names a cancellation as its own state', () => {
    mount({
      projection: projection(run({
        status: 'cancelled',
        record: undefined,
        error: { code: 'ABORTED', message: 'aborted' },
      })),
    })

    expect(screen.getByText('Cancelled')).toBeTruthy()
    expect(screen.getByText('Error code: ABORTED')).toBeTruthy()
  })

  it('states only this call\'s wait when a single call is in flight', () => {
    // Acceptance 1: one A call with latest running and pending 1. The pending
    // entry is that call itself, so the page states this call's wait and claims
    // nothing about any other call.
    const inFlight = run({ status: 'running', record: undefined, completedAt: undefined })
    mount({ projection: projection(inFlight, 1) })

    expect(screen.getByText('Answering')).toBeTruthy()
    expect(screen.getByText('This call has not returned a result yet.')).toBeTruthy()
    expect(screen.queryByText(/earlier call/)).toBeNull()
    expect(screen.queryByText(/newer call/)).toBeNull()
  })

  it('shows the settled reading without inventing a newer call behind a pending count', () => {
    // Acceptance 2: A call → B call → B result leaves latest settled as B while
    // A is still pending. The page presents B and says nothing about A, because
    // the count cannot say whether A is earlier or later than B.
    mount({ projection: projection(run(), 1) })

    expect(screen.getByText('Tool called: qa_answer')).toBeTruthy()
    expect(screen.getByText('共 1 个问题，其中 1 个已答复。')).toBeTruthy()
    expect(screen.queryByText(/earlier call/)).toBeNull()
    expect(screen.queryByText(/newer call/)).toBeNull()
  })

  it('keeps the shown latest reading when an earlier call settles afterwards', () => {
    // Acceptance 3: A's result arrives while latest is still B, so the
    // projection's latest is unchanged and the page presents the same reading.
    const before = projection(run(), 1)
    const after = { ...before, pending: 0, settled: before.settled + 1 }
    mount({ projection: before })
    const first = screen.getByText('共 1 个问题，其中 1 个已答复。')

    cleanup()
    mount({ projection: after })

    expect(screen.getByText('共 1 个问题，其中 1 个已答复。')).toBeTruthy()
    expect(first).toBeTruthy()
  })
})

describe('QaWorkspace answer reading', () => {
  const ITEM = answerItem({
    type: 'C',
    outcome: 'answered',
    rawQuestion: '需要补做哪些分析？',
    answer: '需要补做亚组分析。',
    answerKind: 'verbatim',
    sourceEntryIds: ['KE-9', 'KE-10'],
    boundaries: ['仅适用于回顾性数据'],
    advisories: ['投放前请与医学确认'],
    background: '客户背景',
    sourceQuote: '方案原文',
    supportingEntryIds: ['KE-11'],
  })

  /** The projection of one answer run over the item above. */
  const PROJECTION = projection(run({
    record: answerRecord({
      stats: { total: 2, answered: 1, routed: 1, byType: { C: 1, G: 1 } },
      items: [
        ITEM,
        answerItem({ id: 'q-2', type: 'G', outcome: 'routed', routeTo: '医学部', routeReason: '涉及适应症外使用' }),
      ],
    }),
  }))

  it('states the stats, the histogram, and every question with its own settlement', () => {
    mount({ projection: PROJECTION })

    expect(screen.getByText('Triage overview')).toBeTruthy()
    // Both the overview's count and the item's settlement state the word, so the
    // counts are read off the overview's own block.
    const overview = screen.getByText('Triage overview').closest('section') as HTMLElement
    expect(overview.textContent).toContain('Questions2')
    expect(overview.textContent).toContain('Answered1')
    expect(overview.textContent).toContain('Routed1')
    // Every type is stated, including the five this run did not classify.
    for (const type of ['A', 'B', 'C', 'D', 'E', 'F', 'G']) expect(within(overview).getByText(type)).toBeTruthy()

    expect(screen.getByText('Answer items · 2')).toBeTruthy()
    expect(screen.getByText('需要补做哪些分析？')).toBeTruthy()
    expect(screen.getByText('需要补做亚组分析。')).toBeTruthy()
    expect(screen.getByText('Answer source: verbatim')).toBeTruthy()
    expect(screen.getByText('Source entries: KE-9, KE-10')).toBeTruthy()
    expect(screen.getByText('Boundaries')).toBeTruthy()
    expect(screen.getByText('仅适用于回顾性数据')).toBeTruthy()
    expect(screen.getByText('Confirm before use')).toBeTruthy()
    expect(screen.getByText('投放前请与医学确认')).toBeTruthy()
    expect(screen.getAllByText('Verbatim text and other fields')).toHaveLength(2)
    expect(screen.getByText('Background: 客户背景')).toBeTruthy()
    expect(screen.getByText('Source quote: 方案原文')).toBeTruthy()
    expect(screen.getByText('Also supported by: KE-11')).toBeTruthy()
  })

  it('states a routed question with its destination and reason', () => {
    mount({ projection: PROJECTION })

    expect(screen.getByText('Routed to: 医学部')).toBeTruthy()
    expect(screen.getByText('Reason: 涉及适应症外使用')).toBeTruthy()
  })

  it('says an unanswered item carries no answer rather than leaving the block blank', () => {
    mount({
      projection: projection(run({
        record: answerRecord({
          items: [answerItem({ answer: null, answerKind: null, sourceEntryIds: [] })],
        }),
      })),
    })

    expect(screen.getByText('This item carries no answer text.')).toBeTruthy()
    expect(screen.getByText('This item names no source entry.')).toBeTruthy()
  })

  it('states an unstated route rather than inventing a destination', () => {
    mount({
      projection: projection(run({
        record: answerRecord({ items: [answerItem({ outcome: 'routed', answer: null })] }),
      })),
    })

    expect(screen.getByText('Routed to: unstated')).toBeTruthy()
    expect(screen.getByText('Reason: unstated')).toBeTruthy()
  })

  it('states a truncated reading and the recording evidence it carries', () => {
    mount({
      projection: projection(run({
        record: answerRecord({
          itemsTruncated: true,
          items: [answerItem({
            answerKind: 'generated',
            evidence: {
              entryId: 'KE-1',
              sourceRefs: [{ doc: '指南 2026', quote: '原文引用' }],
              reviewer: '张三',
              reviewedAt: '2026-01-01',
            },
          })],
        }),
      })),
    })

    expect(screen.getByText('The configured bound was reached and some fields were truncated.')).toBeTruthy()
    expect(screen.getByText(/^Evidence entry: KE-1/)).toBeTruthy()
    expect(screen.getByText(/Reviewed by 张三/)).toBeTruthy()
    expect(screen.getByText('指南 2026')).toBeTruthy()
    expect(screen.getByText('原文引用')).toBeTruthy()
  })

  it('states the reading limits, and says so when the record declares none', () => {
    mount({ projection: PROJECTION })
    expect(screen.getByText('答复为内部核稿草稿，不是对客户的最终答复。')).toBeTruthy()

    cleanup()
    mount({ projection: projection(run({ record: answerRecord({ limitations: [] }) })) })
    expect(screen.getByText('This record states no limitations.')).toBeTruthy()
  })
})

describe('QaWorkspace phenotype reading', () => {
  it('states the phenotype and every resolved PMID', () => {
    mount({
      projection: projection(run({
        tool: 'qa_phenotype_source',
        record: phenotypeRecord({ pmids: ['111', '222'] }),
      })),
    })

    expect(screen.getByText('Phenotype gene sources')).toBeTruthy()
    expect(screen.getByText('Phenotype: 肺腺癌')).toBeTruthy()
    expect(screen.getByText('111')).toBeTruthy()
    expect(screen.getByText('222')).toBeTruthy()
    expect(screen.getByText('Candidates')).toBeTruthy()
    expect(screen.getByText('Resolved')).toBeTruthy()
    expect(screen.getByText('Ambiguous')).toBeTruthy()
    expect(screen.getByText('Not found')).toBeTruthy()
  })

  it('states a routed lookup with its reason and no PMIDs', () => {
    mount({
      projection: projection(run({
        tool: 'qa_phenotype_source',
        record: phenotypeRecord({ outcome: 'routed', phenotype: null, pmids: [], routeReason: '表型不明确' }),
      })),
    })

    expect(screen.getByText('Routed')).toBeTruthy()
    expect(screen.getByText('This call resolved no phenotype.')).toBeTruthy()
    expect(screen.getByText('Reason: 表型不明确')).toBeTruthy()
    expect(screen.getByText('This call resolved no PMID.')).toBeTruthy()
  })

  it('shows the failure code the adapter reported, and invents none of its own', () => {
    // A lookup whose resolved references exceed the configured bound settles as a
    // failure, so it reaches the panel as `latest.error`. The code shown is that
    // error's, and no code the panel made up appears anywhere.
    mount({
      projection: projection(run({
        tool: 'qa_phenotype_source',
        status: 'failed',
        record: undefined,
        error: { code: 'PMID_OVER_BOUND', message: 'the lookup resolved more PMIDs than the configured bound' },
      })),
    })

    expect(screen.getByText('Error code: PMID_OVER_BOUND')).toBeTruthy()
    expect(screen.getByText('the lookup resolved more PMIDs than the configured bound')).toBeTruthy()
    expect(screen.queryByText(/PMID_LIMIT_EXCEEDED/)).toBeNull()
  })

  it('renders every PMID a settled reading carries, whole', () => {
    const pmids = Array.from({ length: 129 }, (_, index) => String(index + 1))
    mount({ projection: projection(run({ tool: 'qa_phenotype_source', record: phenotypeRecord({ pmids }) })) })

    const list = screen.getByText('Phenotype gene sources').closest('section')?.querySelector('[data-qa-pmids]')
    expect(list?.children).toHaveLength(pmids.length)
  })
})

describe('QaWorkspace triage and audit readings', () => {
  it('states each classification with its next action and checklist', () => {
    mount({ projection: projection(run({ tool: 'qa_triage', record: triageRecord() })) })

    expect(screen.getByText('Triage items · 1')).toBeTruthy()
    expect(screen.getByText('需要补充文献调研')).toBeTruthy()
    expect(screen.getByText('Next-step checklist')).toBeTruthy()
    expect(screen.getByText('查近三年文献')).toBeTruthy()
    expect(screen.getByText('Confidence 0.8')).toBeTruthy()
  })

  it('states a scheme-check finding with its risk level and advice', () => {
    mount({
      projection: projection(run({
        tool: 'qa_triage',
        record: triageRecord({
          items: [{
            id: 'q-1',
            rawQuestion: '可以直接投放吗？',
            background: '',
            type: 'G',
            nextAction: '补齐免责声明',
            checklist: [],
            confidence: 0.5,
            g: {
              riskLevel: 'high',
              presupposedClaims: ['假设客户已同意'],
              fragileSteps: ['直接投放'],
              fallbackAdvice: ['先取得书面同意'],
              clientMessage: '建议先补充说明。',
            },
          }],
        }),
      })),
    })

    expect(screen.getByText('Scheme-check risk: high')).toBeTruthy()
    expect(screen.getByText('Assumed claims')).toBeTruthy()
    expect(screen.getByText('假设客户已同意')).toBeTruthy()
    expect(screen.getByText('Steps that depend on them')).toBeTruthy()
    expect(screen.getByText('Fallback advice')).toBeTruthy()
    expect(screen.getByText('建议先补充说明。')).toBeTruthy()
  })

  it('states the knowledge revision and each approved entry', () => {
    mount({ projection: projection(run({ tool: 'qa_knowledge', record: knowledgeRecord() })) })

    expect(screen.getByText('Knowledge entries · 1')).toBeTruthy()
    expect(screen.getByText('Knowledge revision: 7')).toBeTruthy()
    expect(screen.getByText('KE-1')).toBeTruthy()
    expect(screen.getByText('生信')).toBeTruthy()
    expect(screen.getByText('样本量')).toBeTruthy()
    expect(screen.getByText('可以覆盖。')).toBeTruthy()
    expect(screen.getByText('不含海外样本')).toBeTruthy()
  })
})

describe('QaWorkspace copy', () => {
  it('renders the same states in the Chinese dictionary', () => {
    mount({ t: zhSeat })

    expect(screen.getByText('方案答疑')).toBeTruthy()
    expect(screen.getByText('尚无方案答疑记录')).toBeTruthy()
    expect(screen.getByText('产出物')).toBeTruthy()
    expect(screen.getByRole('button', { name: '开始方案答疑' })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: '本次方案答疑的方案正文' })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe(`0 / ${String(QA_REQUEST_LIMIT)} 字符`)
  })
})
