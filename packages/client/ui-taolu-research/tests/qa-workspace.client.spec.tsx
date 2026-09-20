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
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { DraftFileUploads } from '@deepseek-ai/dsh-client-ui-conversation/client'
import {
  QaWorkspace, QA_REQUEST_LIMIT, type QaFileAdmission, type QaWorkspaceProps,
} from '../src/client/QaWorkspace.tsx'
import { enSeat, zhSeat, answerItem, answerRecord, knowledgeRecord, phenotypeRecord, projection, run, triageRecord } from './qa-fixtures.client.ts'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

const START = 'Start the scheme answers'
const MATERIAL_FIELD = 'Pasted scheme text for the next scheme-answer call'
const PICK_FILES = 'Choose files'

/** One staged file as the composer reports it: ready unless the case says otherwise. */
function uploadsFor(entries: readonly (readonly [string, 'uploading' | 'ready' | 'error'])[]): DraftFileUploads {
  return Object.fromEntries(entries.map(([id, status]) => [id, status === 'ready'
    ? { status, receiptId: `receipt-${id}`, file: { attachmentId: `att-${id}`, name: `${id}.docx`, bytes: 1 } }
    : { status }])) as DraftFileUploads
}

/**
 * Render the workspace over one projection.
 * @param props - the workspace props to override.
 * @returns the submit spy, the staging spy, and the rendered container.
 */
function mount(props: Partial<QaWorkspaceProps> = {}) {
  // Every callback is a wrapper spy: an override in props decides the value,
  // the default decides it otherwise, and callers above may always read `.mock`.
  const onSubmitRequest = vi.fn<(request: string) => void>(request => props.onSubmitRequest?.(request))
  const onAddFiles = vi.fn<(files: readonly File[]) => QaFileAdmission>(
    files => props.onAddFiles?.(files) ?? { status: 'added', ids: ['staged-1'] },
  )
  const onRemoveAttachment = vi.fn<(id: string) => void>(id => props.onRemoveAttachment?.(id))
  const view = render(
    <QaWorkspace
      running
      projection={undefined}
      draftEmpty
      attachments={[]}
      uploads={{}}
      t={enSeat}
      {...props}
      onAddFiles={onAddFiles}
      onRemoveAttachment={onRemoveAttachment}
      onSubmitRequest={onSubmitRequest}
    />,
  )
  return { submit: onSubmitRequest, addFiles: onAddFiles, remove: onRemoveAttachment, container: view.container }
}

/** One picked file, named as the user named it. */
function pickedFile(name: string): File {
  return new File([Uint8Array.of(1)], name, { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
}

/** Type into the pasted-text field. */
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

  it('states one input region: a drop target, a file picker, and the pasted text', () => {
    const b = mount()

    expect(screen.getByText('Scheme answers')).toBeTruthy()
    expect(b.container.querySelector('[data-qa-dropzone]')).not.toBeNull()
    expect(screen.getByRole('button', { name: PICK_FILES })).toBeTruthy()
    expect(b.container.querySelector('input[type="file"]')?.getAttribute('accept')).toBe('.docx,.txt,.md')
    expect(b.container.querySelector('input[type="file"]')?.hasAttribute('multiple')).toBe(true)
    expect(screen.getByRole('textbox', { name: MATERIAL_FIELD })).toBeTruthy()
    // The customer-question field is gone: the material is the only input.
    expect(screen.queryByRole('textbox', { name: /Customer question/ })).toBeNull()
    expect(counter()).toBe(`0 / ${String(QA_REQUEST_LIMIT)} characters (the pasted text; text read out of the files is bounded at the Host)`)
    // The panel keeps its own text in local state, so it says so where the user types.
    expect(screen.getByText(/Unsubmitted text is kept in this panel only/)).toBeTruthy()
    expect(screen.getByRole('button', { name: START }).querySelector('svg')).not.toBeNull()
  })

  it('counts the composed request, wrapper text included, as text and files are added', () => {
    const b = mount()

    typeInto(MATERIAL_FIELD, 'abc')
    const textOnly = counter()

    fireEvent.drop(b.container.querySelector('[data-qa-dropzone]')!, { dataTransfer: { files: [pickedFile('方案.docx')] } })

    // The count is the string that will be submitted, so naming a file moves it
    // by the label, the separator, and the instruction as well.
    expect(counter()).not.toBe(textOnly)
    expect(Number.parseInt(counter(), 10)).toBeGreaterThan(Number.parseInt(textOnly, 10))
  })
})

describe('QaWorkspace staging files', () => {
  it('stages a dropped batch through the composer intake and shows one row per file', () => {
    const b = mount({
      onAddFiles: vi.fn(() => ({ status: 'added' as const, ids: ['staged-1', 'staged-2'] })),
      uploads: uploadsFor([['staged-1', 'ready'], ['staged-2', 'uploading']]),
      attachments: ['staged-1', 'staged-2'],
    })

    fireEvent.drop(b.container.querySelector('[data-qa-dropzone]')!, {
      dataTransfer: { files: [pickedFile('方案A.docx'), pickedFile('方案B.docx')] },
    })

    expect(b.addFiles).toHaveBeenCalledOnce()
    expect(b.addFiles.mock.calls[0]?.[0].map(file => file.name)).toEqual(['方案A.docx', '方案B.docx'])
    const rows = within(b.container.querySelector('[data-qa-files]') as HTMLElement)
    expect(rows.getByText('方案A.docx')).toBeTruthy()
    expect(rows.getByText('方案B.docx')).toBeTruthy()
    expect(rows.getByText('Ready')).toBeTruthy()
    expect(rows.getByText('Uploading')).toBeTruthy()
  })

  it('stages a picked batch through the file input', () => {
    const b = mount({ onAddFiles: vi.fn(() => ({ status: 'added' as const, ids: ['staged-1'] })) })

    fireEvent.change(b.container.querySelector('input[type="file"]')!, {
      target: { files: [pickedFile('方案.docx')] },
    })

    expect(b.addFiles).toHaveBeenCalledOnce()
    expect(within(b.container.querySelector('[data-qa-files]') as HTMLElement).getByText('方案.docx')).toBeTruthy()
  })

  it('drops one staged file from the draft when its row is removed', () => {
    const b = mount({
      onAddFiles: vi.fn(() => ({ status: 'added' as const, ids: ['staged-1'] })),
      uploads: uploadsFor([['staged-1', 'ready']]),
      attachments: ['staged-1'],
    })
    fireEvent.change(b.container.querySelector('input[type="file"]')!, {
      target: { files: [pickedFile('方案.docx')] },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Remove 方案.docx' }))

    expect(b.remove).toHaveBeenCalledExactlyOnceWith('staged-1')
    expect(b.container.querySelector('[data-qa-files]')).toBeNull()
  })

  it('holds the submission while a staged file is not ready, and releases it once it is', () => {
    const staged = { onAddFiles: vi.fn(() => ({ status: 'added' as const, ids: ['staged-1'] })) }
    const b = mount({
      ...staged,
      uploads: uploadsFor([['staged-1', 'uploading']]),
      attachments: ['staged-1'],
    })
    fireEvent.change(b.container.querySelector('input[type="file"]')!, {
      target: { files: [pickedFile('方案.docx')] },
    })

    const start = screen.getByRole('button', { name: START }) as HTMLButtonElement
    expect(start.disabled).toBe(true)
    expect(screen.getAllByRole('status').map(node => node.textContent))
      .toContain('Files are still uploading; every one must be ready before you submit.')

    cleanup()
    const ready = mount({ ...staged, uploads: uploadsFor([['staged-1', 'ready']]), attachments: ['staged-1'] })
    fireEvent.change(ready.container.querySelector('input[type="file"]')!, {
      target: { files: [pickedFile('方案.docx')] },
    })
    fireEvent.click(screen.getByRole('button', { name: START }))
    expect(ready.submit).toHaveBeenCalledOnce()
  })

  it('reports a refused staging rather than leaving the user to guess', () => {
    const b = mount({ onAddFiles: vi.fn(() => ({ status: 'refused' as const })) })

    fireEvent.drop(b.container.querySelector('[data-qa-dropzone]')!, {
      dataTransfer: { files: [pickedFile('方案.pdf')] },
    })

    expect(screen.getByRole('alert').textContent)
      .toBe('These files did not join this submission; use .docx, .txt, or .md.')
    expect(b.container.querySelector('[data-qa-files]')).toBeNull()
  })

  it('reports a composer that cannot take files yet', () => {
    const b = mount({ onAddFiles: vi.fn(() => ({ status: 'busy' as const })) })

    fireEvent.drop(b.container.querySelector('[data-qa-dropzone]')!, {
      dataTransfer: { files: [pickedFile('方案.docx')] },
    })

    expect(screen.getByRole('alert').textContent)
      .toBe('The conversation composer is submitting; add files once that settles.')
  })
})

describe('QaWorkspace submission', () => {
  it('submits pasted text alone, composing one request the counter already reported', () => {
    const b = mount()

    typeInto(MATERIAL_FIELD, '  方案正文  ')
    const reported = counter()

    pressStart()

    const submitted = b.submit.mock.calls[0]?.[0] as string
    expect(submitted).toBe('Please answer the following through the scheme-answer knowledge base (call qa_answer, extracting the customer questions from the material):\n\nScheme text: 方案正文')
    // Counting and submission measure the same string, so the count the user saw
    // is the length of what was submitted.
    expect(reported).toBe(en['qa.counter'].replace('{used}', String(submitted.length)).replace('{limit}', String(QA_REQUEST_LIMIT)))
  })

  it('submits files alone, naming them and the parameter that reads them', () => {
    const b = mount({
      onAddFiles: vi.fn(() => ({ status: 'added' as const, ids: ['staged-1'] })),
      uploads: uploadsFor([['staged-1', 'ready']]),
      attachments: ['staged-1'],
    })
    fireEvent.change(b.container.querySelector('input[type="file"]')!, {
      target: { files: [pickedFile('方案.docx')] },
    })

    pressStart()

    const submitted = b.submit.mock.calls[0]?.[0] as string
    expect(submitted).toContain('Scheme files: 方案.docx')
    expect(submitted).toContain('qa_answer')
    expect(submitted).toContain('files')
    // No pasted half means no empty label for it.
    expect(submitted).not.toContain('Scheme text:')
  })

  it('submits both the pasted text and the staged files as one request', () => {
    const b = mount({
      onAddFiles: vi.fn(() => ({ status: 'added' as const, ids: ['staged-1'] })),
      uploads: uploadsFor([['staged-1', 'ready']]),
      attachments: ['staged-1'],
    })
    fireEvent.change(b.container.querySelector('input[type="file"]')!, {
      target: { files: [pickedFile('方案.docx')] },
    })
    typeInto(MATERIAL_FIELD, '方案正文')

    pressStart()

    expect(b.submit).toHaveBeenCalledOnce()
    const submitted = b.submit.mock.calls[0]?.[0] as string
    expect(submitted).toContain('Scheme files: 方案.docx')
    expect(submitted).toContain('Scheme text: 方案正文')
  })

  it('refuses an input region with neither text nor files, without touching the composer', () => {
    const b = mount()

    pressStart()

    expect(b.submit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Upload scheme files, or paste the scheme text.')
  })

  it('refuses whitespace-only text as the same empty request', () => {
    const b = mount()

    typeInto(MATERIAL_FIELD, '   ')
    pressStart()

    expect(b.submit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Upload scheme files, or paste the scheme text.')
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
      const b = mount({ t: seat })

      typeInto(dict['qa.material.aria'], '中'.repeat(QA_REQUEST_LIMIT - prompt.length))
      expect(counter()).toBe(counterText(QA_REQUEST_LIMIT))
      pressStart(dict['qa.start'])
      expect(b.submit).toHaveBeenCalledOnce()
      const submitted = b.submit.mock.calls[0]?.[0] as string
      expect(submitted.length).toBe(QA_REQUEST_LIMIT)
      // The count the user watched is the length of what was submitted: the
      // end-to-end check that one string serves the counter, the guard, and the
      // callback, in either language.
      expect(counter()).toBe(counterText(submitted.length))

      cleanup()
      const refused = mount({ t: seat })
      typeInto(dict['qa.material.aria'], '中'.repeat(QA_REQUEST_LIMIT - prompt.length + 1))
      expect(counter()).toBe(counterText(QA_REQUEST_LIMIT + 1))
      pressStart(dict['qa.start'])
      expect(refused.submit).not.toHaveBeenCalled()
      expect(screen.getByRole('alert').textContent).toBe(dict['qa.tooLong'])
    },
  )

  it('never overwrites the user\'s own draft', () => {
    const b = mount({ draftEmpty: false })

    typeInto(MATERIAL_FIELD, '方案正文')
    const start = screen.getByRole('button', { name: START }) as HTMLButtonElement
    expect(start.disabled).toBe(true)
    fireEvent.click(start)

    expect(b.submit).not.toHaveBeenCalled()
    expect(screen.getAllByRole('status').map(node => node.textContent))
      .toContain('The conversation composer already holds a draft or attachments, and this panel will not overwrite it. Clear the composer first, or send from there.')
  })

  it('refuses while the composer holds an attachment this panel did not stage', () => {
    const b = mount({ attachments: ['someone-elses-file'] })

    typeInto(MATERIAL_FIELD, '方案正文')
    const start = screen.getByRole('button', { name: START }) as HTMLButtonElement
    expect(start.disabled).toBe(true)
    fireEvent.click(start)

    expect(b.submit).not.toHaveBeenCalled()
  })

  it('submits while the only attachment is the one this panel staged', () => {
    const b = mount({
      onAddFiles: vi.fn(() => ({ status: 'added' as const, ids: ['staged-1'] })),
      uploads: uploadsFor([['staged-1', 'ready']]),
      attachments: ['staged-1'],
    })
    fireEvent.change(b.container.querySelector('input[type="file"]')!, {
      target: { files: [pickedFile('方案.docx')] },
    })

    const start = screen.getByRole('button', { name: START }) as HTMLButtonElement
    expect(start.disabled).toBe(false)
    fireEvent.click(start)
    expect(b.submit).toHaveBeenCalledOnce()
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
    expect(screen.getByText('方案文件')).toBeTruthy()
    expect(screen.getByRole('button', { name: '开始方案答疑' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '选择文件' })).toBeTruthy()
    expect(screen.getByRole('textbox', { name: '本次方案答疑粘贴的方案正文' })).toBeTruthy()
    // The customer-question field no longer exists in either dictionary.
    expect(screen.queryByRole('textbox', { name: '本次方案答疑的客户提问' })).toBeNull()
    expect(screen.getByRole('status').textContent).toBe(`0 / ${String(QA_REQUEST_LIMIT)} 字符（粘贴文字部分；文件解析出的文本由 Host 侧按同一上限校验）`)
  })
})
