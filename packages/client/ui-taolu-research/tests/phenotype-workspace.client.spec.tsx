// @vitest-environment jsdom
/**
 * The phenotype-recommendation screening workbench as a user sees it: the
 * exclusion rules (a dedup hit or a forbidden 0 — both already folded into
 * `doneAt` by the generator — excludes; a tumor-only phenotype is excluded on
 * a non-tumor direction), the tumor-only toggle and its multi-sheet empty
 * state, the two sort orders, the row selectors (single-choice on the single
 * sheet, accumulating on the multi sheet, cleared by a sheet switch), the
 * batch 核对 verb with its combine mode, the pinned submission texts of all
 * four request forms and of 一键调研, the composer guard, and the Panel layer
 * over the generated manifest.
 *
 * Behavior cases screen a small synthetic fixture manifest; the real
 * snapshot's consistency is the generator spec's job, not this suite's. Copy
 * is asserted through the shipped dictionaries, bound through the real locale
 * runtime.
 */
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  composeCheckRequest, composeMultiCheckRequest, composeMultiCombineRequest, composeResearchAllRequest,
  PhenotypeResearchPanel, PhenotypeWorkspace, screenPhenotypes,
  type PhenotypeResearchPanelProps, type PhenotypeWorkspaceProps,
} from '../src/client/PhenotypeWorkspace.tsx'
import type { PhenotypeManifest } from '../src/client/phenotype-manifest.generated.ts'
import { enSeat, zhSeat } from './qa-fixtures.client.ts'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

/**
 * The synthetic manifest every behavior case screens. The single sheet covers
 * two tumor columns (5, 6), a non-tumor column (7), and an English-aliased
 * column (8); the rows cover every grade, an empty grade, a tumor-only row,
 * the duplicated names the real sheet carries, and hits under each exclusion
 * rule. The multi sheet mirrors the real one's trade-off: no grade, never
 * tumor-only.
 */
const fixture: PhenotypeManifest = {
  meta: { capturedAtUtc: '2026-01-02T03:04:05Z', singleCount: 8, multiCount: 3 },
  diseases: {
    single: {
      '5': { name: 'F-肺癌', aliases: ['F-肺癌'], tumor: true },
      '6': { name: '肺癌转移', aliases: ['肺癌转移'], tumor: true },
      '7': { name: 'A-阿兹海默症、阿尔茨海默病', aliases: ['A-阿兹海默症', '阿尔茨海默病'], tumor: false },
      '8': { name: 'S-声带/Vocal Cord', aliases: ['S-声带', 'Vocal Cord'], tumor: false },
    },
    multi: {
      '2': { name: 'F-肺癌', aliases: ['F-肺癌'], tumor: true },
      '3': { name: '高血压', aliases: ['高血压'], tumor: false },
    },
  },
  single: [
    { name: '表型甲', grade: 'B', tumorOnly: false, doneAt: [] },
    { name: '表型己', grade: 'B', tumorOnly: false, doneAt: [] },
    { name: '重复表型', grade: 'B', tumorOnly: false, doneAt: [] },
    { name: '重复表型', grade: 'B', tumorOnly: false, doneAt: [7] },
    { name: '表型乙', grade: 'A', tumorOnly: false, doneAt: [5] },
    { name: '表型戊', grade: 'A', tumorOnly: false, doneAt: [6] },
    { name: '表型丙', grade: 'C', tumorOnly: false, doneAt: [8] },
    { name: '表型丁', grade: null, tumorOnly: true, doneAt: [] },
  ],
  multi: [
    { name: '多表型·甲', grade: null, tumorOnly: false, doneAt: [] },
    { name: '多表型·乙', grade: null, tumorOnly: false, doneAt: [] },
    { name: '多表型·丙', grade: null, tumorOnly: false, doneAt: [2] },
  ],
}

/** The 肺癌 screening of the fixture: every surviving single row, in grade order. */
const LUNG_CANCER_HITS = ['表型己', '表型甲', '重复表型', '重复表型', '表型丙', '表型丁']

/**
 * Render the workspace over the fixture.
 * @param props - the workspace props to override.
 * @returns the submit spy the case may assert on.
 */
function mount(props: Partial<PhenotypeWorkspaceProps> = {}): Mock<(request: string) => void> {
  const onSubmitRequest = vi.fn()
  render(
    <PhenotypeWorkspace
      manifest={fixture}
      composerFree
      onSubmitRequest={onSubmitRequest}
      t={zhSeat}
      {...props}
    />,
  )
  return onSubmitRequest
}

/** Type into the disease-keyword field, named by the dictionary in use. */
function typeQuery(value: string, name: string = zh['phenotype.search.aria']): void {
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } })
}

describe('screenPhenotypes', () => {
  it('excludes a phenotype the target direction already did, whatever the mark was', () => {
    // 表型乙 carries a √-style hit in the 肺癌 column and 表型戊 a forbidden 0
    // in the 肺癌转移 column; the generator folds both into doneAt and the
    // screening excludes both alike.
    const hits = screenPhenotypes({ query: '肺癌', sheet: 'single', tumorOnly: false, manifest: fixture })

    expect(hits.map(hit => hit.name)).toEqual(LUNG_CANCER_HITS)
  })

  it('excludes tumor-only phenotypes when every matched column is a non-tumor direction', () => {
    const hits = screenPhenotypes({ query: '阿兹海默', sheet: 'single', tumorOnly: false, manifest: fixture })

    // 表型丁 is tumor-only and the direction is not; the second 重复表型 is
    // done in this direction.
    expect(hits.map(hit => hit.name)).toEqual(['表型乙', '表型戊', '表型己', '表型甲', '重复表型', '表型丙'])
  })

  it('keeps tumor-only phenotypes on a tumor direction and lists them alone under the toggle', () => {
    const all = screenPhenotypes({ query: '肺癌', sheet: 'single', tumorOnly: false, manifest: fixture })
    const only = screenPhenotypes({ query: '肺癌', sheet: 'single', tumorOnly: true, manifest: fixture })

    expect(all.map(hit => hit.name)).toContain('表型丁')
    expect(only.map(hit => hit.name)).toEqual(['表型丁'])
  })

  it('matches case- and whitespace-insensitively against an alias', () => {
    const hits = screenPhenotypes({ query: 'vocal  CORD', sheet: 'single', tumorOnly: false, manifest: fixture })

    // Column 8 matched through its English alias; 表型丙 is done there.
    expect(hits.map(hit => hit.name)).not.toContain('表型丙')
    expect(hits.map(hit => hit.name)).not.toContain('表型丁')
    expect(hits).toHaveLength(6)
  })

  it('sorts the multi sheet by name and screens it against its own column namespace', () => {
    const hits = screenPhenotypes({ query: '肺癌', sheet: 'multi', tumorOnly: false, manifest: fixture })

    // 多表型·丙 is done in the multi sheet's own 肺癌 column 2; the other two
    // come back in code-unit name order, not fixture order.
    expect(hits.map(hit => hit.name)).toEqual(['多表型·乙', '多表型·甲'])
  })

  it('returns nothing for a blank query or a query no disease column matches', () => {
    expect(screenPhenotypes({ query: '   ', sheet: 'single', tumorOnly: false, manifest: fixture })).toEqual([])
    expect(screenPhenotypes({ query: '不存在这种病', sheet: 'single', tumorOnly: false, manifest: fixture })).toEqual([])
  })

  it('lists nothing under the tumor-only toggle on the multi sheet', () => {
    expect(screenPhenotypes({ query: '肺癌', sheet: 'multi', tumorOnly: true, manifest: fixture })).toEqual([])
  })
})

describe('PhenotypeWorkspace', () => {
  it('states the header, the filter bar, and the need-query empty state', () => {
    mount()

    expect(screen.getByRole('region', { name: zh['phenotype.title'] })).toBeTruthy()
    expect(screen.getByText(/单表型 8 条 · 多表型 3 条 · 2026-01-02 抓取/)).toBeTruthy()
    expect(screen.getByRole('textbox', { name: zh['phenotype.search.aria'] })).toBeTruthy()
    expect(screen.getByRole('button', { name: zh['phenotype.sheet.single'] })).toBeTruthy()
    expect(screen.getByRole('button', { name: zh['phenotype.sheet.multi'] })).toBeTruthy()
    expect(screen.getByRole('button', { name: zh['phenotype.tumorOnly'] })).toBeTruthy()
    expect(screen.getByText(zh['phenotype.empty.needQuery'])).toBeTruthy()
    // No direction means no candidates, so the research-all verb stays off.
    const researchAll = screen.getByRole('button', { name: zh['phenotype.researchAll'] }) as HTMLButtonElement
    expect(researchAll.disabled).toBe(true)
    // Nothing selected, so the batch check verb counts zero and stays off.
    const checkAll = screen.getByRole('button', { name: '核对 (0)' }) as HTMLButtonElement
    expect(checkAll.disabled).toBe(true)
  })

  it('lists the candidates as minimal rows: a name and its selector, nothing else', () => {
    mount()
    typeQuery('肺癌')

    expect(screen.getByText(zh['phenotype.stats'].replace('{query}', '肺癌').replace('{n}', '6'))).toBeTruthy()
    const rows = screen.getAllByRole('listitem')
    expect(rows.map(row => row.textContent)).toEqual(LUNG_CANCER_HITS)
    // The single sheet's selectors are radios (single choice), named per row.
    const selectors = screen.getAllByRole('radio')
    expect(selectors).toHaveLength(6)
    expect(selectors[0]!.getAttribute('aria-label'))
      .toBe(zh['phenotype.select.aria'].replace('{name}', '表型己'))
  })

  it('switches sheets through the chips and clears the selection on each switch', () => {
    mount()
    typeQuery('肺癌')
    fireEvent.click(screen.getByRole('radio', { name: zh['phenotype.select.aria'].replace('{name}', '表型甲') }))
    expect(screen.getByRole('button', { name: '核对 (1)' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: zh['phenotype.sheet.multi'] }))

    expect(screen.getAllByRole('listitem').map(row => row.textContent))
      .toEqual(['多表型·乙', '多表型·甲'])
    expect(screen.getByRole('button', { name: zh['phenotype.sheet.multi'] }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: zh['phenotype.sheet.single'] }).getAttribute('aria-pressed')).toBe('false')
    // The single-sheet selection does not carry over.
    const checkAll = screen.getByRole('button', { name: '核对 (0)' }) as HTMLButtonElement
    expect(checkAll.disabled).toBe(true)

    fireEvent.click(screen.getByRole('checkbox', { name: zh['phenotype.select.aria'].replace('{name}', '多表型·甲') }))
    fireEvent.click(screen.getByRole('button', { name: zh['phenotype.sheet.single'] }))
    expect(screen.getAllByRole('listitem')).toHaveLength(6)
    // Nor does the multi-sheet selection.
    expect((screen.getByRole('button', { name: '核对 (0)' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('narrows to tumor-only candidates under the toggle', () => {
    mount()
    typeQuery('肺癌')
    fireEvent.click(screen.getByRole('button', { name: zh['phenotype.tumorOnly'] }))

    expect(screen.getAllByRole('listitem').map(row => row.textContent)).toEqual(['表型丁'])
    expect(screen.getByRole('button', { name: zh['phenotype.tumorOnly'] }).getAttribute('aria-pressed')).toBe('true')
  })

  it('states the multi sheet’s tumor-only empty state in its own words', () => {
    mount()
    typeQuery('肺癌')
    fireEvent.click(screen.getByRole('button', { name: zh['phenotype.sheet.multi'] }))
    fireEvent.click(screen.getByRole('button', { name: zh['phenotype.tumorOnly'] }))

    expect(screen.queryByRole('listitem')).toBeNull()
    expect(screen.getByText(zh['phenotype.empty.tumorOnly'])).toBeTruthy()
  })

  it('states the no-match empty state and keeps the research-all verb off', () => {
    mount()
    typeQuery('不存在这种病')

    expect(screen.getByText(zh['phenotype.empty.noMatch'].replace('{query}', '不存在这种病'))).toBeTruthy()
    const researchAll = screen.getByRole('button', { name: zh['phenotype.researchAll'] }) as HTMLButtonElement
    expect(researchAll.disabled).toBe(true)
  })

  it('replaces the single-sheet selection when another row is picked', () => {
    const onSubmitRequest = mount()
    typeQuery('肺癌')
    fireEvent.click(screen.getByRole('radio', { name: zh['phenotype.select.aria'].replace('{name}', '表型甲') }))
    fireEvent.click(screen.getByRole('radio', { name: zh['phenotype.select.aria'].replace('{name}', '表型己') }))

    // The new pick replaces the old one: the count stays one.
    expect((screen.getByRole('radio', { name: zh['phenotype.select.aria'].replace('{name}', '表型甲') }) as HTMLInputElement).checked).toBe(false)
    expect((screen.getByRole('radio', { name: zh['phenotype.select.aria'].replace('{name}', '表型己') }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '核对 (1)' }))
    expect(onSubmitRequest.mock.calls[0]?.[0]).toBe('请核对表型「表型己」在「肺癌」方向的可推荐性（查重核实），并给出推荐理由。')
  })

  it('accumulates the multi-sheet selection and unchecks a repeated pick', () => {
    mount()
    typeQuery('肺癌')
    fireEvent.click(screen.getByRole('button', { name: zh['phenotype.sheet.multi'] }))
    fireEvent.click(screen.getByRole('checkbox', { name: zh['phenotype.select.aria'].replace('{name}', '多表型·甲') }))
    expect(screen.getByRole('button', { name: '核对 (1)' })).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: zh['phenotype.select.aria'].replace('{name}', '多表型·乙') }))
    expect(screen.getByRole('button', { name: '核对 (2)' })).toBeTruthy()

    fireEvent.click(screen.getByRole('checkbox', { name: zh['phenotype.select.aria'].replace('{name}', '多表型·甲') }))
    expect(screen.getByRole('button', { name: '核对 (1)' })).toBeTruthy()
  })

  it('keeps the check verb disabled and counted while nothing is selected', () => {
    mount()
    typeQuery('肺癌')

    const checkAll = screen.getByRole('button', { name: '核对 (0)' }) as HTMLButtonElement
    expect(checkAll.disabled).toBe(true)

    fireEvent.click(screen.getByRole('radio', { name: zh['phenotype.select.aria'].replace('{name}', '表型甲') }))
    const armed = screen.getByRole('button', { name: '核对 (1)' }) as HTMLButtonElement
    expect(armed.disabled).toBe(false)
  })

  it('shows the selection bar only at two or more multi-sheet selections', () => {
    mount()
    typeQuery('肺癌')
    // The single sheet holds at most one selection, so the bar never shows.
    fireEvent.click(screen.getByRole('radio', { name: zh['phenotype.select.aria'].replace('{name}', '表型甲') }))
    expect(screen.queryByText(/已选 \d+ 个表型/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: zh['phenotype.sheet.multi'] }))
    fireEvent.click(screen.getByRole('checkbox', { name: zh['phenotype.select.aria'].replace('{name}', '多表型·甲') }))
    // One multi-sheet selection is still below the bar's threshold.
    expect(screen.queryByText(/已选 \d+ 个表型/)).toBeNull()

    fireEvent.click(screen.getByRole('checkbox', { name: zh['phenotype.select.aria'].replace('{name}', '多表型·乙') }))
    expect(screen.getByText('已选 2 个表型')).toBeTruthy()

    fireEvent.click(screen.getByRole('checkbox', { name: zh['phenotype.select.aria'].replace('{name}', '多表型·甲') }))
    expect(screen.queryByText(/已选 \d+ 个表型/)).toBeNull()
  })

  it('defaults the combine mode to intersection and submits the intersection text', () => {
    const onSubmitRequest = mount()
    typeQuery('肺癌')
    fireEvent.click(screen.getByRole('button', { name: zh['phenotype.sheet.multi'] }))
    fireEvent.click(screen.getByRole('checkbox', { name: zh['phenotype.select.aria'].replace('{name}', '多表型·甲') }))
    fireEvent.click(screen.getByRole('checkbox', { name: zh['phenotype.select.aria'].replace('{name}', '多表型·乙') }))

    expect(screen.getByRole('button', { name: zh['phenotype.combine.intersection'] }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: zh['phenotype.combine.union'] }).getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(screen.getByRole('button', { name: '核对 (2)' }))
    expect(onSubmitRequest).toHaveBeenCalledOnce()
    expect(onSubmitRequest.mock.calls[0]?.[0]).toBe(
      '请核对多表型组合「多表型·甲、多表型·乙」在「肺癌」方向的可推荐性（按多表型查重库核实）。组合方式：交集——作为组合表型联合用于方案，请给出推荐理由（含组合段）。',
    )
  })

  it('switches the submitted request when the combine mode changes to union', () => {
    const onSubmitRequest = mount()
    typeQuery('肺癌')
    fireEvent.click(screen.getByRole('button', { name: zh['phenotype.sheet.multi'] }))
    fireEvent.click(screen.getByRole('checkbox', { name: zh['phenotype.select.aria'].replace('{name}', '多表型·甲') }))
    fireEvent.click(screen.getByRole('checkbox', { name: zh['phenotype.select.aria'].replace('{name}', '多表型·乙') }))
    fireEvent.click(screen.getByRole('button', { name: zh['phenotype.combine.union'] }))

    expect(screen.getByRole('button', { name: zh['phenotype.combine.union'] }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '核对 (2)' }))
    expect(onSubmitRequest.mock.calls[0]?.[0]).toBe(
      '请核对多表型「多表型·甲、多表型·乙」在「肺癌」方向的可推荐性（按多表型查重库核实）。组合方式：并集——各自独立候选，请逐一给出推荐理由并排序。',
    )
  })

  it('submits the multi-sheet single-selection check text', () => {
    const onSubmitRequest = mount()
    typeQuery('肺癌')
    fireEvent.click(screen.getByRole('button', { name: zh['phenotype.sheet.multi'] }))
    fireEvent.click(screen.getByRole('checkbox', { name: zh['phenotype.select.aria'].replace('{name}', '多表型·甲') }))
    fireEvent.click(screen.getByRole('button', { name: '核对 (1)' }))

    expect(onSubmitRequest).toHaveBeenCalledOnce()
    expect(onSubmitRequest.mock.calls[0]?.[0])
      .toBe('请核对多表型「多表型·甲」在「肺癌」方向的可推荐性（按多表型查重库核实），并给出推荐理由。')
  })

  it('composes the three pinned multi-sheet request texts exactly', () => {
    expect(composeMultiCheckRequest('多表型·甲', '肺癌', zhSeat))
      .toBe('请核对多表型「多表型·甲」在「肺癌」方向的可推荐性（按多表型查重库核实），并给出推荐理由。')
    expect(composeMultiCombineRequest(['多表型·甲', '多表型·乙'], '肺癌', 'intersection', zhSeat))
      .toBe('请核对多表型组合「多表型·甲、多表型·乙」在「肺癌」方向的可推荐性（按多表型查重库核实）。组合方式：交集——作为组合表型联合用于方案，请给出推荐理由（含组合段）。')
    expect(composeMultiCombineRequest(['多表型·甲', '多表型·乙'], '肺癌', 'union', zhSeat))
      .toBe('请核对多表型「多表型·甲、多表型·乙」在「肺癌」方向的可推荐性（按多表型查重库核实）。组合方式：并集——各自独立候选，请逐一给出推荐理由并排序。')
  })

  it('submits the pinned 核对 text with the selected row’s name', () => {
    const onSubmitRequest = mount()
    typeQuery(' 肺癌 ')
    fireEvent.click(screen.getByRole('radio', { name: zh['phenotype.select.aria'].replace('{name}', '表型甲') }))
    fireEvent.click(screen.getByRole('button', { name: '核对 (1)' }))

    expect(onSubmitRequest).toHaveBeenCalledOnce()
    expect(onSubmitRequest.mock.calls[0]?.[0]).toBe('请核对表型「表型甲」在「肺癌」方向的可推荐性（查重核实），并给出推荐理由。')
    expect(composeCheckRequest('表型甲', '肺癌', zhSeat))
      .toBe('请核对表型「表型甲」在「肺癌」方向的可推荐性（查重核实），并给出推荐理由。')
  })

  it('submits the pinned 一键调研 text with the whole candidate list', () => {
    const onSubmitRequest = mount()
    typeQuery('肺癌')
    fireEvent.click(screen.getByRole('button', { name: zh['phenotype.researchAll'] }))

    const expected = '请对「肺癌」方向当前可推荐的全部表型做一键调研：逐一核对查重并给出推荐理由。候选清单（共 6 条）：'
      + LUNG_CANCER_HITS.join('、')
    expect(onSubmitRequest).toHaveBeenCalledOnce()
    expect(onSubmitRequest.mock.calls[0]?.[0]).toBe(expected)
    expect(composeResearchAllRequest('肺癌', LUNG_CANCER_HITS, zhSeat)).toBe(expected)
  })

  it('never overwrites an occupied composer: both verbs stay disabled while the selectors still work', () => {
    const onSubmitRequest = mount({ composerFree: false })
    typeQuery('肺癌')

    expect(screen.getAllByRole('status').map(node => node.textContent)).toContain(zh['phenotype.composerBusy'])
    const researchAll = screen.getByRole('button', { name: zh['phenotype.researchAll'] }) as HTMLButtonElement
    expect(researchAll.disabled).toBe(true)
    fireEvent.click(researchAll)
    // Selecting is local state and stays operable; only the submit verb refuses.
    fireEvent.click(screen.getByRole('radio', { name: zh['phenotype.select.aria'].replace('{name}', '表型甲') }))
    expect((screen.getByRole('radio', { name: zh['phenotype.select.aria'].replace('{name}', '表型甲') }) as HTMLInputElement).checked).toBe(true)
    const checkAll = screen.getByRole('button', { name: '核对 (1)' }) as HTMLButtonElement
    expect(checkAll.disabled).toBe(true)
    fireEvent.click(checkAll)
    expect(onSubmitRequest).not.toHaveBeenCalled()
  })

  it('renders the same workbench in the English dictionary', () => {
    mount({ t: enSeat })
    typeQuery('肺癌', en['phenotype.search.aria'])

    expect(screen.getByRole('region', { name: en['phenotype.title'] })).toBeTruthy()
    expect(screen.getByText(/8 single, 3 multi, captured 2026-01-02/)).toBeTruthy()
    expect(screen.getByText('6 recommendable for 肺癌 (none done yet)')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Check (0)' })).toBeTruthy()
    // The request texts themselves stay the pinned Chinese in both dictionaries.
    expect(composeCheckRequest('表型甲', '肺癌', enSeat))
      .toBe('请核对表型「表型甲」在「肺癌」方向的可推荐性（查重核实），并给出推荐理由。')
    expect(composeMultiCombineRequest(['多表型·甲'], '肺癌', 'intersection', enSeat))
      .toBe('请核对多表型组合「多表型·甲」在「肺癌」方向的可推荐性（按多表型查重库核实）。组合方式：交集——作为组合表型联合用于方案，请给出推荐理由（含组合段）。')
  })
})

describe('PhenotypeResearchPanel', () => {
  it('screens the generated manifest and submits through the Session composer', () => {
    const setDraft = vi.fn()
    const submit = vi.fn()
    const props = {
      sessionId: 'session-1',
      useInput: ((selector: (value: unknown) => unknown) => selector({
        draft: '', attachmentIds: [], draftRev: 0, phase: 'plain', occurrences: [], queue: [],
      })),
      inputActions: { setDraft, submit },
      t: zhSeat,
    } as unknown as PhenotypeResearchPanelProps

    render(<PhenotypeResearchPanel {...props} />)

    expect(screen.getByRole('region', { name: zh['phenotype.title'] })).toBeTruthy()
    typeQuery('肝癌')
    const rows = screen.getAllByRole('listitem')
    expect(rows.length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByRole('radio')[0]!)
    fireEvent.click(screen.getByRole('button', { name: '核对 (1)' }))

    expect(setDraft).toHaveBeenCalledOnce()
    expect(submit).toHaveBeenCalledOnce()
    expect(setDraft.mock.calls[0]?.[0] as string).toMatch(/^请核对表型「.+」在「肝癌」方向的可推荐性（查重核实），并给出推荐理由。$/)
  })

  it('refuses to submit while the composer is occupied', () => {
    const setDraft = vi.fn()
    const submit = vi.fn()
    const props = {
      sessionId: 'session-1',
      useInput: ((selector: (value: unknown) => unknown) => selector({
        draft: 'a draft in progress', attachmentIds: [], draftRev: 1, phase: 'plain', occurrences: [], queue: [],
      })),
      inputActions: { setDraft, submit },
      t: zhSeat,
    } as unknown as PhenotypeResearchPanelProps

    render(<PhenotypeResearchPanel {...props} />)
    typeQuery('肝癌')

    expect(screen.getAllByRole('status').map(node => node.textContent)).toContain(zh['phenotype.composerBusy'])
    const researchAll = screen.getByRole('button', { name: zh['phenotype.researchAll'] }) as HTMLButtonElement
    expect(researchAll.disabled).toBe(true)
    expect(setDraft).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
  })
})
