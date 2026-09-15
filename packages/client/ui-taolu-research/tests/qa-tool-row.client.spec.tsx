// @vitest-environment jsdom
/**
 * A scheme-answer call's transcript row: the four states a reader sees while a
 * call runs and after it settles, and what the row does NOT repeat — the counts,
 * the answers, the routes, and the PMIDs belong to the right column's workspace,
 * not to the transcript.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { ToolCallBlock } from '@deepseek-ai/dsh-client-ui-chat/client'
import { QA_TOOL_NAMES, QaToolRow, type QaToolRowProps } from '../src/client/QaToolRow.tsx'
import { enSeat, zhSeat } from './qa-fixtures.client.ts'

afterEach(cleanup)

/**
 * The owner share the slot supplies beyond the block: this row reads none of it,
 * so the framework seats the composed props also carry are stubbed here rather
 * than driven (the row subscribes to nothing).
 */
const OWNER = {
  callId: 'call-1',
  toolName: 'qa_answer',
  openFile: () => {},
  loadImage: async () => '',
} as unknown as Omit<QaToolRowProps, 'block' | 't'>

/** The running arm of the frozen call slice. */
function running(): ToolCallBlock {
  return {
    callId: 'call-1',
    name: 'qa_answer',
    argsRaw: '{"text":"scheme text"}',
    turn: 1,
    step: 1,
    time: 1,
    subCalls: [],
  }
}

/** A settled result carrying the reading the row must not render. */
function settled(overrides: Partial<Extract<ToolCallBlock, { kind: 'tool-result' }>> = {}): ToolCallBlock {
  return {
    kind: 'tool-result',
    seq: 4,
    time: 1,
    callId: 'call-1',
    call: { name: 'qa_answer', argsRaw: '{"text":"scheme text"}' },
    callTime: 1,
    content: [{ type: 'text', text: '共 1 个问题，其中 1 个已答复。' }],
    isError: false,
    subCalls: [],
    ...overrides,
  } as ToolCallBlock
}

/**
 * Render the row over one frozen block.
 * @param block - the running call or settled result.
 * @param t - the locale seat to bind.
 */
function mount(block: ToolCallBlock, t: QaToolRowProps['t'] = enSeat): void {
  render(<QaToolRow {...OWNER} block={block} t={t} />)
}

describe('QaToolRow', () => {
  it('owns every wire name of the scheme-answer pipeline', () => {
    expect(QA_TOOL_NAMES).toEqual(['qa_answer', 'qa_triage', 'qa_phenotype_source', 'qa_knowledge'])
  })

  it('states the running phase with a progress rail', () => {
    mount(running())

    const row = screen.getByRole('status')
    expect(row.dataset['qaToolRow']).toBe('running')
    expect(row.textContent).toBe('Searching the answer knowledge base')
    expect(row.querySelector('[data-qa-progress-rail]')).not.toBeNull()
    // The request text never appears: the row states the phase only.
    expect(screen.queryByText(/scheme text/)).toBeNull()
  })

  it('settles to one completed line without the rail', () => {
    mount(settled())

    const row = screen.getByRole('status')
    expect(row.dataset['qaToolRow']).toBe('done')
    expect(row.textContent).toBe('Answers complete')
    expect(row.querySelector('[data-qa-progress-rail]')).toBeNull()
    // The reading stays in the workspace panel.
    expect(screen.queryByText(/1 个已答复/)).toBeNull()
  })

  it('separates a stop by the caller from a failure', () => {
    mount(settled({ error: { name: 'ToolError', code: 'interrupted' }, isError: true }))
    expect(screen.getByRole('status').dataset['qaToolRow']).toBe('stopped')
    expect(screen.getByRole('status').textContent).toBe('Answers stopped')

    cleanup()
    mount(settled({ error: { name: 'ToolError', code: 'SERVICE_FAILED' }, isError: true }))
    expect(screen.getByRole('status').dataset['qaToolRow']).toBe('failed')
    expect(screen.getByRole('status').textContent).toBe('Answers failed')
  })

  it('carries the same states in the Chinese dictionary', () => {
    mount(running(), zhSeat)
    expect(screen.getByRole('status').textContent).toBe('正在检索答疑知识库')

    cleanup()
    mount(settled(), zhSeat)
    expect(screen.getByRole('status').textContent).toBe('答疑已完成')
  })
})
