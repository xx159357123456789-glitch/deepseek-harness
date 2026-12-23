// @vitest-environment jsdom
/**
 * The NHANES Step 2 analysis dialog and the workspace wiring that reaches it:
 * the workspace's new open verb, the two-level flow (dictionary dialog →
 * confirm → analysis dialog), the analysis dialog's injected copy and its
 * static SQL draft, and the flow's back verb.
 *
 * Props are fed directly; copy is asserted through the shipped dictionary,
 * bound through the real locale runtime.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import {
  NhanesAnalysisDialog, type NhanesAnalysisDialogLabels, type NhanesAnalysisDialogProps,
} from '../src/client/nhanes-dict/index.ts'
import { NHANES_STEP2_EXTRACT_SQL } from '../src/client/nhanes-dict/previewAnalysisContent.ts'
import { analysisLabels, NhanesResearchPanel } from '../src/client/NhanesWorkspace.tsx'
import type { NhanesResearchPanelProps } from '../src/client/NhanesWorkspace.tsx'
import { enSeat, zhSeat } from './qa-fixtures.client.ts'

afterEach(cleanup)

/** The copy a caller hands the dialog; none of it lives in the component. */
const LABELS: NhanesAnalysisDialogLabels = {
  title: 'NHANES 分析配置预览',
  subtitle: '静态预览阶段',
  close: '关闭分析弹窗',
  configRows: [
    { label: '研究人群', value: '成人 20 岁及以上' },
    { label: '周期范围', value: '十个周期' },
    { label: '抽样设计', value: 'WTMEC2YR 权重' },
    { label: '输出指标', value: '患病率与 95% CI' },
  ],
  sqlTitle: '取数 SQL 草稿',
  sqlNote: '静态预览，非实时生成',
  confirmLabel: '确认分析配置',
  backLabel: '返回字典调研',
}

/** Mount the analysis dialog open with the injected copy and any overrides. */
function mountDialog(overrides: Partial<NhanesAnalysisDialogProps> = {}): void {
  render(<NhanesAnalysisDialog open onClose={() => {}} labels={LABELS} {...overrides} />)
}

describe('the analysis dialog', () => {
  it('renders the four config rows through the labels prop', () => {
    mountDialog()
    for (const row of LABELS.configRows) {
      expect(screen.getByText(row.label)).toBeTruthy()
      expect(screen.getByText(row.value)).toBeTruthy()
    }
    expect(screen.getByRole('dialog', { name: LABELS.title })).toBeTruthy()
    expect(screen.getByText(LABELS.subtitle)).toBeTruthy()
  })

  it('renders the embedded extract-SQL draft with its generator fingerprints', () => {
    mountDialog()
    expect(screen.getByText(LABELS.sqlTitle)).toBeTruthy()
    expect(screen.getByText(LABELS.sqlNote)).toBeTruthy()
    const pre = screen.getByText((_, element) => element?.tagName === 'CODE') ?? null
    const sql = pre?.textContent ?? ''
    expect(sql).toContain('DIQ010')
    expect(sql).toContain('IN (2, 3)')
    expect(sql).toContain('UNION ALL')
    expect(sql).toContain('RIDAGEYR >= 20')
  })

  it('reports confirm and back and closes through the close control', () => {
    const onClose = vi.fn()
    const onConfirm = vi.fn()
    const onBack = vi.fn()
    render(<NhanesAnalysisDialog open onClose={onClose} onConfirm={onConfirm} onBack={onBack} labels={LABELS} />)
    fireEvent.click(screen.getByRole('button', { name: LABELS.close }))
    fireEvent.click(screen.getByRole('button', { name: LABELS.confirmLabel }))
    fireEvent.click(screen.getByRole('button', { name: LABELS.backLabel }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('renders a caller-supplied SQL body instead of the embedded draft', () => {
    mountDialog({ sqlDraft: 'SELECT 1' })
    expect(screen.getByText('SELECT 1')).toBeTruthy()
    expect(screen.queryByText((_, element) => element?.tagName === 'CODE' && (element.textContent ?? '').includes('DIQ010'))).toBeNull()
  })
})

describe('the embedded SQL artifact', () => {
  it('carries the Menke 2015 ten-cycle extract draft', () => {
    expect(NHANES_STEP2_EXTRACT_SQL).toContain('DIQ010')
    expect((NHANES_STEP2_EXTRACT_SQL.match(/^UNION ALL$/gm) ?? []).length).toBe(9)
    expect(NHANES_STEP2_EXTRACT_SQL.trimEnd().endsWith(';')).toBe(true)
  })
})

describe('analysisLabels', () => {
  it('builds the four config rows and both action labels from the locale seat', () => {
    const labels = analysisLabels(enSeat)
    expect(labels.configRows).toHaveLength(4)
    expect(labels.configRows[0]?.label).toBe('Study population')
    expect(labels.sqlNote).toContain('sql_gen.py')
    const zh = analysisLabels(zhSeat)
    expect(zh.configRows[3]?.label).toBe('输出指标')
    expect(zh.backLabel).toBe('返回字典调研')
  })
})

/** The panel props a flow case mounts with, over the real locale runtime. */
function panelProps(): NhanesResearchPanelProps {
  return {
    sessionId: 'session-1',
    useSession: ((selector: (value: { running: boolean }) => unknown) => selector({ running: true })),
    useProjection: ((key: string, selector?: (value: unknown) => unknown) => {
      const value = key === 'taoluNhanesDictionary' ? undefined : undefined
      return selector === undefined ? value : selector(value)
    }),
    useInput: ((selector: (value: unknown) => unknown) => selector({
      draft: '', attachmentIds: [], draftRev: 0, phase: 'plain', occurrences: [], queue: [],
    })),
    inputActions: { setDraft: vi.fn(), submit: vi.fn() },
    t: enSeat,
  } as unknown as NhanesResearchPanelProps
}

describe('the two-level wiring flow', () => {
  it('opens the dictionary dialog from the workspace button, then the analysis dialog on confirm', () => {
    render(<NhanesResearchPanel {...panelProps()} />)

    const openButton = screen.getByRole('button', { name: 'Open variable dictionary' })
    fireEvent.click(openButton)

    const dictDialog = screen.getByRole('dialog', { name: 'NHANES variable-dictionary research' })
    expect(dictDialog).toBeTruthy()
    // The static artifact is gone: the dialog now renders from the availability fetch.
    expect(within(dictDialog).queryByText('99-00')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Confirm the picked literature and open the analysis' }))
    expect(screen.queryByRole('dialog', { name: 'NHANES variable-dictionary research' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'NHANES analysis configuration preview' })).toBeTruthy()
    expect(screen.getByText('Study population')).toBeTruthy()
    expect(screen.getByText((_, element) => element?.tagName === 'CODE' && (element.textContent ?? '').includes('DIQ010'))).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Back to the dictionary research' }))
    expect(screen.queryByRole('dialog', { name: 'NHANES analysis configuration preview' })).toBeNull()
    expect(screen.getByRole('dialog', { name: 'NHANES variable-dictionary research' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Close the research dialog' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
