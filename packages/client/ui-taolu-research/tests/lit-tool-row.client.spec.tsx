// @vitest-environment jsdom
/**
 * The literature feasibility call's transcript row: the four states a reader
 * sees while a call runs and after it settles, and what the row does NOT repeat
 * — the volume, the coverage judgement, and the articles belong to the right
 * column's workspace, not to the transcript.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { TAOLU_LIT_TOOL_NAME } from '@deepseek-ai/dsh-tool-literature/src/constants.ts'
import type { ToolCallBlock } from '@deepseek-ai/dsh-client-ui-chat/client'
import { LIT_TOOL_NAME, LitToolRow, type LitToolRowProps } from '../src/client/LitToolRow.tsx'
import { enSeat, zhSeat } from './qa-fixtures.client.ts'

afterEach(cleanup)

/**
 * The owner share the slot supplies beyond the block: this row reads none of it,
 * so the framework seats the composed props also carry are stubbed here rather
 * than driven (the row subscribes to nothing).
 */
const OWNER = {
  callId: 'call-1',
  toolName: 'taolu_literature_feasibility',
  openFile: () => {},
  loadImage: async () => '',
} as unknown as Omit<LitToolRowProps, 'block' | 't'>

/** The running arm of the frozen call slice. */
function running(): ToolCallBlock {
  return {
    callId: 'call-1',
    name: 'taolu_literature_feasibility',
    argsRaw: '{"diseaseOrTopic":"acupuncture"}',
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
    call: { name: 'taolu_literature_feasibility', argsRaw: '{"diseaseOrTopic":"acupuncture"}' },
    callTime: 1,
    content: [{ type: 'text', text: '1078 matching records; clear bibliometric coverage' }],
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
function mount(block: ToolCallBlock, t: LitToolRowProps['t'] = enSeat): void {
  render(<LitToolRow {...OWNER} block={block} t={t} />)
}

describe('LitToolRow', () => {
  it('owns the tool name the Host package publishes', () => {
    // The name is restated because a client bundle may not carry the Host
    // package's runtime value; a rename there must fail here.
    expect(LIT_TOOL_NAME).toBe(TAOLU_LIT_TOOL_NAME)
  })

  it('states the running phase with a progress rail', () => {
    mount(running())

    const row = screen.getByRole('status')
    expect(row.dataset['litToolRow']).toBe('running')
    expect(row.textContent).toBe('Measuring the PubMed literature volume')
    expect(row.querySelector('[data-lit-progress-rail]')).not.toBeNull()
    // The request text never appears: the row states the phase only.
    expect(screen.queryByText(/acupuncture/)).toBeNull()
  })

  it('settles to one completed line without the rail', () => {
    mount(settled())

    const row = screen.getByRole('status')
    expect(row.dataset['litToolRow']).toBe('done')
    expect(row.textContent).toBe('Literature check complete')
    expect(row.querySelector('[data-lit-progress-rail]')).toBeNull()
    // The reading stays in the workspace panel.
    expect(screen.queryByText(/1078/)).toBeNull()
  })

  it('separates a stop by the caller from a failure', () => {
    mount(settled({ error: { name: 'ToolError', code: 'interrupted' }, isError: true }))
    expect(screen.getByRole('status').dataset['litToolRow']).toBe('stopped')
    expect(screen.getByRole('status').textContent).toBe('Literature check stopped')

    cleanup()
    mount(settled({ error: { name: 'ToolError', code: 'PUBMED_UNAVAILABLE' }, isError: true }))
    expect(screen.getByRole('status').dataset['litToolRow']).toBe('failed')
    expect(screen.getByRole('status').textContent).toBe('Literature check failed')
  })

  it('carries the same states in the Chinese dictionary', () => {
    mount(running(), zhSeat)
    expect(screen.getByRole('status').textContent).toBe('正在检索 PubMed 文献量')

    cleanup()
    mount(settled(), zhSeat)
    expect(screen.getByRole('status').textContent).toBe('文献调研已完成')
  })
})
