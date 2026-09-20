// @vitest-environment jsdom
/**
 * The literature calls' transcript rows: each of the three steps in each of the
 * four states a reader sees while a call runs and after it settles, and what the
 * row does NOT repeat — the term slots, the expansion, the volume, and the
 * coverage judgement belong to the right column's workspace, not to the transcript.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import {
  TAOLU_LIT_DECOMPOSE_TOOL_NAME, TAOLU_LIT_EXECUTE_TOOL_NAME, TAOLU_LIT_EXPAND_TOOL_NAME, TAOLU_LIT_TOOL_NAME,
} from '@deepseek-ai/dsh-tool-literature/src/constants.ts'
import type { ToolCallBlock } from '@deepseek-ai/dsh-client-ui-chat/client'
import { LIT_TOOL_ROW_NAMES, LitToolRow, type LitToolRowProps } from '../src/client/LitToolRow.tsx'
import { enSeat, zhSeat } from './qa-fixtures.client.ts'

afterEach(cleanup)

/**
 * The owner share the slot supplies beyond the block: this row reads none of it,
 * so the framework seats the composed props also carry are stubbed here rather
 * than driven (the row subscribes to nothing).
 */
const OWNER = {
  callId: 'call-1',
  toolName: 'taolu_literature_decompose_topic',
  openFile: () => {},
  loadImage: async () => '',
} as unknown as Omit<LitToolRowProps, 'block' | 't'>

/** The running arm of the frozen call slice. */
function running(name: string): ToolCallBlock {
  return {
    callId: 'call-1',
    name,
    argsRaw: '{"topic":"乳腺癌 肝癌和中医"}',
    turn: 1,
    step: 1,
    time: 1,
    subCalls: [],
  }
}

/** A settled result carrying the reading the row must not render. */
function settled(
  name: string | null,
  overrides: Partial<Extract<ToolCallBlock, { kind: 'tool-result' }>> = {},
): ToolCallBlock {
  return {
    kind: 'tool-result',
    seq: 4,
    time: 1,
    callId: 'call-1',
    call: name === null ? null : { name, argsRaw: '{"topic":"乳腺癌 肝癌和中医"}' },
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
  it('owns exactly the three wire names the Host package publishes for this flow', () => {
    // The names are restated because a client bundle may not carry the Host
    // package's runtime values; a rename there must fail here.
    expect(LIT_TOOL_ROW_NAMES).toEqual([
      TAOLU_LIT_DECOMPOSE_TOOL_NAME,
      TAOLU_LIT_EXPAND_TOOL_NAME,
      TAOLU_LIT_EXECUTE_TOOL_NAME,
    ])
  })

  it('states the drafting step in all four states', () => {
    const cases = [
      ['running', running(TAOLU_LIT_DECOMPOSE_TOOL_NAME), 'Decomposing the topic'],
      ['done', settled(TAOLU_LIT_DECOMPOSE_TOOL_NAME), 'Topic decomposed'],
      ['stopped', settled(TAOLU_LIT_DECOMPOSE_TOOL_NAME, { error: { name: 'ToolError', code: 'interrupted' }, isError: true }), 'Topic decomposition stopped'],
      ['failed', settled(TAOLU_LIT_DECOMPOSE_TOOL_NAME, { error: { name: 'ToolError', code: 'EMPTY_TERM_GROUP' }, isError: true }), 'Topic decomposition failed'],
    ] as const

    for (const [state, block, label] of cases) {
      cleanup()
      mount(block)
      const row = screen.getByRole('status')
      expect(row.dataset['litToolRow']).toBe(state)
      expect(row.textContent).toBe(label)
      expect(row.querySelector('[data-lit-progress-rail]') === null).toBe(state !== 'running')
      // The relayed structure never appears: the row states the step and phase.
      expect(screen.queryByText(/乳腺癌/)).toBeNull()
    }
  })

  it('states the expansion step in all four states', () => {
    const cases = [
      ['running', running(TAOLU_LIT_EXPAND_TOOL_NAME), 'Expanding the term slots'],
      ['done', settled(TAOLU_LIT_EXPAND_TOOL_NAME), 'Term slots expanded'],
      ['stopped', settled(TAOLU_LIT_EXPAND_TOOL_NAME, { error: { name: 'ToolError', code: 'interrupted' }, isError: true }), 'Expansion stopped'],
      ['failed', settled(TAOLU_LIT_EXPAND_TOOL_NAME, { error: { name: 'ToolError', code: 'RELATIONS_LENGTH_MISMATCH' }, isError: true }), 'Expansion failed'],
    ] as const

    for (const [state, block, label] of cases) {
      cleanup()
      mount(block)
      const row = screen.getByRole('status')
      expect(row.dataset['litToolRow']).toBe(state)
      expect(row.textContent).toBe(label)
      expect(row.querySelector('[data-lit-progress-rail]') === null).toBe(state !== 'running')
    }
  })

  it('states the execution step in all four states', () => {
    const cases = [
      ['running', running(TAOLU_LIT_EXECUTE_TOOL_NAME), 'Measuring the PubMed literature volume'],
      ['done', settled(TAOLU_LIT_EXECUTE_TOOL_NAME), 'Literature check complete'],
      ['stopped', settled(TAOLU_LIT_EXECUTE_TOOL_NAME, { error: { name: 'ToolError', code: 'interrupted' }, isError: true }), 'Literature check stopped'],
      ['failed', settled(TAOLU_LIT_EXECUTE_TOOL_NAME, { error: { name: 'TaoluLitError', code: 'PUBMED_UNAVAILABLE' }, isError: true }), 'Literature check failed'],
    ] as const

    for (const [state, block, label] of cases) {
      cleanup()
      mount(block)
      const row = screen.getByRole('status')
      expect(row.dataset['litToolRow']).toBe(state)
      expect(row.textContent).toBe(label)
      expect(row.querySelector('[data-lit-progress-rail]') === null).toBe(state !== 'running')
      // The reading stays in the workspace panel.
      expect(screen.queryByText(/1078/)).toBeNull()
    }
  })

  it('states a phase for a block this build owns no step for', () => {
    // A call from an earlier build of this capability, and a settled result whose
    // call head a window cut left outside, both still state their phase.
    cleanup()
    mount(running(TAOLU_LIT_TOOL_NAME))
    expect(screen.getByRole('status').textContent).toBe('Running a literature tool')

    cleanup()
    mount(settled(null))
    expect(screen.getByRole('status').dataset['litToolRow']).toBe('done')
    expect(screen.getByRole('status').textContent).toBe('Literature tool complete')

    cleanup()
    mount(settled(TAOLU_LIT_TOOL_NAME, { error: { name: 'ToolError', code: 'interrupted' }, isError: true }))
    expect(screen.getByRole('status').textContent).toBe('Literature tool stopped')

    cleanup()
    mount(settled(null, { error: { name: 'TaoluLitError', code: 'PUBMED_UNAVAILABLE' }, isError: true }))
    expect(screen.getByRole('status').textContent).toBe('Literature tool failed')
  })

  it('carries the same states in the Chinese dictionary', () => {
    mount(running(TAOLU_LIT_DECOMPOSE_TOOL_NAME), zhSeat)
    expect(screen.getByRole('status').textContent).toBe('正在拆解主题词')

    cleanup()
    mount(settled(TAOLU_LIT_EXPAND_TOOL_NAME), zhSeat)
    expect(screen.getByRole('status').textContent).toBe('主题词扩展完成')

    cleanup()
    mount(settled(TAOLU_LIT_EXECUTE_TOOL_NAME), zhSeat)
    expect(screen.getByRole('status').textContent).toBe('文献调研已完成')
  })
})
