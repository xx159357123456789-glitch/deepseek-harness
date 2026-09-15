// @vitest-environment jsdom
/**
 * The GBD call's transcript row: the phase it states while a check runs and
 * after it settles, the result card the settled run adds, and the record that
 * card opens.
 *
 * The accessibility contract this suite pins is structural: the row keeps
 * exactly one live region — the progress line — and the card is its sibling, so
 * a screen reader announces the phase rather than the whole record.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { ToolCallBlock } from '@deepseek-ai/dsh-client-ui-chat/client'
import { GbdToolRow, type GbdToolRowProps } from '../src/client/GbdToolRow.tsx'
import { META_VERSION, TOOL_NAME } from '../src/client/gbd-result.ts'
import { en, zh, type TaoluResearchT } from '../src/client/locales.ts'

afterEach(cleanup)

/**
 * The owner share the slot supplies beyond the block: this row reads none of
 * it, so the framework seats the composed props also carry are stubbed here
 * rather than driven (the row subscribes to nothing).
 */
const OWNER = {
  callId: 'call-1',
  toolName: TOOL_NAME,
  openFile: () => {},
  loadImage: async () => '',
} as unknown as Omit<GbdToolRowProps, 'block' | 't'>

/**
 * The real locale runtime bound to this package's namespace.
 * @param dict - the dictionary to install as the active locale.
 * @returns the namespace-bound translate function.
 */
function seat(dict: Record<string, string>): TaoluResearchT {
  const ctx = new Context()
  const locale = new LocaleRuntime(ctx)
  locale.register('taoluResearch', 'en', dict)
  return locale.bind('taoluResearch') as TaoluResearchT
}

/** The running arm of the frozen call slice. */
function running(): ToolCallBlock {
  return {
    callId: 'call-1',
    name: TOOL_NAME,
    argsRaw: '{"diseaseOrTopic":"breast cancer"}',
    turn: 1,
    step: 1,
    time: 1,
    subCalls: [],
  }
}

/** One durable GBD envelope carrying a conclusion and the detail a card shows. */
function meta(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    tool: TOOL_NAME,
    metaVersion: META_VERSION,
    status: 'completed',
    conclusion: 'The table holds this label.',
    limitations: ['Only one workbook was read.'],
    sources: [{
      workbook: 'gbd.xlsx',
      workbookModifiedAt: '2026-09-01T00:00:00.000Z',
      sheet: 'Sheet1',
      rowNumber: 42,
      label: 'Type 2 diabetes',
      matchedField: 'nameEn',
      matchType: 'exact',
      cells: [{ column: 'B', value: 'E11' }],
    }],
    readingScope: 'titles-abstracts',
    ...overrides,
  }
}

/** A settled result carrying the record the card presents. */
function settled(overrides: Partial<Extract<ToolCallBlock, { kind: 'tool-result' }>> = {}): ToolCallBlock {
  return {
    kind: 'tool-result',
    seq: 4,
    time: 1,
    callId: 'call-1',
    call: { name: TOOL_NAME, argsRaw: '{"diseaseOrTopic":"breast cancer"}' },
    callTime: 1,
    content: [{ type: 'text', text: 'conclusion: breast cancer is indexed in the GBD table' }],
    isError: false,
    meta: meta(),
    subCalls: [],
    ...overrides,
  } as ToolCallBlock
}

/**
 * Render the row over one frozen block.
 * @param block - the running call or settled result.
 * @param dict - the dictionary to bind.
 * @returns nothing; assertions read the rendered document.
 */
function mount(block: ToolCallBlock, dict: Record<string, string> = en): void {
  render(<GbdToolRow {...OWNER} block={block} t={seat(dict)} />)
}

/** The result card element, or `null` when the row rendered none. */
function card(): HTMLElement | null {
  return document.querySelector('[data-gbd-result-card]')
}

describe('GbdToolRow', () => {
  it('states the running phase with a progress rail and renders no card', () => {
    mount(running())

    const row = screen.getByRole('status')
    expect(row.dataset['gbdToolRow']).toBe('running')
    expect(row.textContent).toBe('Checking the disease table and the PubMed evidence')
    expect(row.querySelector('[data-gbd-progress-rail]')).not.toBeNull()
    // The run's own parameters never appear: the row states the phase only.
    expect(screen.queryByText(/breast cancer/)).toBeNull()
    expect(card()).toBeNull()
  })

  it('settles to one completed line and the run card beside it', () => {
    mount(settled())

    const row = screen.getByRole('status')
    expect(row.dataset['gbdToolRow']).toBe('done')
    expect(row.textContent).toBe('Check complete')
    expect(row.querySelector('[data-gbd-progress-rail]')).toBeNull()

    // The card is the live region's sibling, never inside it: a screen reader
    // announces the phase, not the whole record.
    const result = card()
    expect(result).not.toBeNull()
    expect(row.contains(result)).toBe(false)
    expect(result?.parentElement?.contains(row)).toBe(true)
    expect(card()?.querySelectorAll('[role="status"], [role="alert"]')).toHaveLength(0)
    // The record's own text reaches the card; nothing else repeats the phase.
    expect(result?.textContent).toContain('Completed')
    expect(result?.textContent).toContain('The table holds this label.')
    expect(result?.textContent).toContain('Evidence sources · 1')
    expect(result?.textContent).toContain('View the full result')
  })

  it('counts the PubMed record as one more evidence source when the run issued one', () => {
    mount(settled({
      meta: meta({
        query: {
          database: 'pubmed',
          term: 'breast cancer',
          requestUrl: 'https://example.test/esearch',
          articlesRequestUrl: null,
          searchAttempts: 1,
          articleAttempts: 1,
          totalCount: 1,
          pmidsTruncated: false,
          statusCode: 200,
          retrievedAt: '2026-09-11T00:00:00.000Z',
          articles: [],
          articlesTruncated: false,
          readingScope: 'titles-abstracts',
          unavailableReason: null,
        },
      }),
    }))

    // The matched workbook row plus the query record itself.
    expect(card()?.textContent).toContain('Evidence sources · 2')
  })

  it('separates a stop by the caller from a failure, and cards both', () => {
    mount(settled({ error: { name: 'ToolError', code: 'interrupted' }, isError: true, meta: undefined }))
    expect(screen.getByRole('status').dataset['gbdToolRow']).toBe('stopped')
    expect(screen.getByRole('status').textContent).toBe('Check stopped')
    expect(card()?.textContent).toContain('Interrupted')

    cleanup()
    mount(settled({ error: { name: 'ToolError', code: 'workbook-unreadable' }, isError: true, meta: undefined }))
    expect(screen.getByRole('status').dataset['gbdToolRow']).toBe('failed')
    expect(screen.getByRole('status').textContent).toBe('Check failed')
    expect(card()?.textContent).toContain('Error code: workbook-unreadable')
  })

  it('cards a failure that carries no error identity by the code the fold reports', () => {
    mount(settled({ isError: true, meta: undefined }))

    expect(screen.getByRole('status').dataset['gbdToolRow']).toBe('failed')
    expect(card()?.textContent).toContain('Error code: TOOL_FAILED')
  })

  it('opens the record from the card and closes it again', () => {
    mount(settled())

    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /View the full result/ }))
    expect(screen.getByRole('dialog', { name: en['card.dialogTitle'] })).toBeTruthy()
    expect(screen.getByText('Only one workbook was read.')).toBeTruthy()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    // The row and its card survive the dialog closing.
    expect(screen.getByRole('status')).toBeTruthy()
    expect(card()).not.toBeNull()
  })

  it('copies the conclusion without opening the record', async () => {
    const writeText = vi.fn(async () => {})
    const prior = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    try {
      mount(settled())

      fireEvent.click(screen.getByRole('button', { name: en['card.copy'] }))

      await waitFor(() => { expect(writeText).toHaveBeenCalledWith('The table holds this label.') })
      expect(screen.queryByRole('dialog')).toBeNull()
    } finally {
      if (prior === undefined) Reflect.deleteProperty(navigator, 'clipboard')
      else Object.defineProperty(navigator, 'clipboard', prior)
    }
  })

  it('offers no copy control for a record that states no conclusion text', () => {
    mount(settled({ meta: meta({ status: 'no_match', conclusion: 'no match', sources: [] }) }))

    expect(screen.queryByRole('button', { name: en['card.copy'] })).toBeNull()
    expect(card()?.textContent).toContain('No match in this table')
  })

  it('carries the same row states in the Chinese dictionary', () => {
    mount(running(), zh)
    expect(screen.getByRole('status').textContent).toBe('正在核对疾病表与 PubMed 证据')

    cleanup()
    mount(settled(), zh)
    expect(screen.getByRole('status').textContent).toBe('已完成核验')
    expect(card()?.textContent).toContain('查看完整结果')
  })
})
