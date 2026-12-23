// @vitest-environment jsdom
/**
 * The NHANES Step 1 dialog over the fetched availability payload: the three
 * fetch states (the need-keyword hint without a fetch, loading, the error with
 * its retry), the matched render of both tables with response data verbatim
 * (availability matrix, literature logic and coverage, the provenance line),
 * the no_research body, an incomplete matched body, and the caller-owned copy.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  NhanesDictDialog, type NhanesAvailabilityResponse, type NhanesDictDialogLabels, type NhanesDictDialogProps,
} from '../src/client/nhanes-dict/index.ts'

const CYCLES = ['99-00', '01-02', '03-04', '05-06', '07-08', '09-10', '11-12', '13-14', '15-16', '17-18']
const SEVEN = ['05-06', '07-08', '09-10', '11-12', '13-14', '15-16', '17-18']
const SIX = ['05-06', '07-08', '09-10', '11-12', '13-14', '15-16']
const ENCODED_Q = encodeURIComponent('糖尿病')

/** The copy a caller hands the dialog, the state and table chrome included. */
const LABELS: NhanesDictDialogLabels = {
  title: '变量字典弹窗',
  subtitle: '调研依据说明',
  close: '关闭',
  footnote: '调研结论脚注',
  exportLabel: '导出调研工单',
  confirmLabel: '确认选中文献',
  needKeyword: '请先在上方输入检索关键词',
  loading: '调研数据加载中',
  error: '调研数据加载失败，请重试',
  retry: '重试',
  availabilityTitle: '指标可得性 × 周期样本量',
  literatureTitle: '文献依据对照',
  totalLabel: '合计',
  chooseColumnLabel: '选择',
  literatureColumnLabel: '文献',
  definitionsColumnLabel: '定义配置',
  cyclesColumnLabel: '可评估周期',
  recommendLabel: '推荐',
}

/** One indicator with all ten cycle cells, as the asset schema fixes. */
function indicator(nn: (number | null)[], weight: (number | null)[] = CYCLES.map(() => null)) {
  const cycles: Record<string, { exists: boolean; nn: number | null; weight_pos: number | null }> = {}
  CYCLES.forEach((cycle, index) => {
    cycles[cycle] = { exists: nn[index] != null, nn: nn[index] ?? null, weight_pos: weight[index] ?? null }
  })
  const nnTotal = nn.reduce<number>((total, value) => total + (value ?? 0), 0)
  const wpTotal = weight.reduce<number | null>((total, value) => value === null ? total : (total ?? 0) + value, null)
  return { cycles, totals: { nn: nnTotal, weight_pos: wpTotal } }
}

/** One matched availability body, in the endpoint's wire shape. */
function matchedBody(overrides: Partial<NhanesAvailabilityResponse> = {}): NhanesAvailabilityResponse {
  return {
    query: '糖尿病',
    status: 'matched',
    totalMatches: 1,
    cycles: CYCLES,
    availability: {
      indicators: {
        DIQ010: { label: '自报糖尿病', table_range: 'DIQ_*', weight_col: 'WTMEC2YR', ...indicator([9488, 10468, 9645, 9822, 9666, 10109, 9363, 9769, 9575, 8897]) },
        LBXGLU: { label: '空腹血糖 (mg/dL)', table_range: 'GLU_*', weight_col: 'WTSAF2YR', ...indicator([null, null, null, 3128, 3110, 3386, 3033, 3172, 2972, 2891], [null, null, null, 2870, 2800, 3185, 2842, 2927, 2743, 2711]) },
      },
    },
    literature: [
      {
        id: 'menke-2015',
        citation: 'Menke A, Casagrande S, Geiss L, Cowie CC. JAMA. 2015;314(10):1021-9',
        journal: 'JAMA',
        year: 2015,
        pmid: '26348752',
        if_note: 'IF 未核验',
        quote: null,
        recommend: true,
        definitions: [
          { name: '自报糖尿病', logic: { type: 'AND', conditions: [{ 'var': 'DIQ010', expr: '= 1', cycle_cover: 'all' }] }, note: '' },
          {
            name: '未诊断·口径一（不含 2hPG）',
            logic: {
              type: 'AND',
              conditions: [{ 'var': 'DIQ010', expr: 'IN (2, 3)', cycle_cover: 'all' }],
              groups: [{ type: 'OR', conditions: [
                { 'var': 'LBXGH', expr: '>= 6.5', cycle_cover: SEVEN },
                { 'var': 'LBXGLU', expr: '>= 126', cycle_cover: SEVEN },
              ] }],
            },
            note: '',
          },
        ],
      },
      {
        id: 'ada-standards',
        citation: 'American Diabetes Association. Standards of Medical Care in Diabetes',
        journal: 'Diabetes Care',
        year: null,
        pmid: null,
        if_note: 'IF 未核验',
        quote: { text: 'FPG 100–125 mg/dL or HbA1c 5.7–6.4%.', loc: 'Classification, p.S17' },
        recommend: false,
        definitions: [
          { name: '糖尿病前期', logic: { type: 'OR', conditions: [{ 'var': 'LBXGH', expr: 'BETWEEN 5.7 AND 6.4', cycle_cover: SIX }] }, note: '' },
        ],
      },
    ],
    provenance: { generatedAt: '2026-11-07T00:00:00.000Z', source: '云端 DuckDB v2.0.0 实查快照' },
    limitations: ['数字为云端 DuckDB v2.0.0 实查快照，非实时查询', '收录范围为 1999–2018 十个周期'],
    ...overrides,
  }
}

let fetchMock: Mock

/** Answer every fetch with one JSON body. */
function respondOk(body: unknown): void {
  fetchMock.mockImplementation(() => Promise.resolve({ ok: true, status: 200, json: async () => body } as Response))
}

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** Mount the dialog open with the injected copy and any prop overrides. */
function mount(overrides: Partial<NhanesDictDialogProps> = {}): void {
  render(<NhanesDictDialog open onClose={() => {}} labels={LABELS} {...overrides} />)
}

describe('the matched payload render', () => {
  it('fetches the endpoint with the encoded keyword and renders the provenance line first', async () => {
    respondOk(matchedBody())
    mount({ q: '糖尿病' })

    await screen.findByText('云端 DuckDB v2.0.0 实查快照 · 2026-11-07T00:00:00.000Z')
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(fetchMock.mock.calls[0]?.[0]).toBe(`/api/nhanes/availability?q=${ENCODED_Q}`)
  })

  it('renders the availability matrix with data verbatim: cycle headers, counts, totals, and the weight sub-row', async () => {
    respondOk(matchedBody())
    mount({ q: '糖尿病' })
    await screen.findByText('指标可得性 × 周期样本量')

    for (const cycle of CYCLES) expect(screen.getByText(cycle)).toBeTruthy()
    expect(screen.getByText('● 9,488')).toBeTruthy()
    expect(screen.getByText('96,802')).toBeTruthy()
    expect(screen.getAllByText('○').length).toBe(3)
    expect(screen.getByText('WTSAF2YR')).toBeTruthy()
    expect(screen.getByText('2,870')).toBeTruthy()
    expect(screen.getByText('20,078')).toBeTruthy()
  })

  it('renders the literature comparison with the definition logic and the IN (2, 3) condition', async () => {
    respondOk(matchedBody())
    mount({ q: '糖尿病' })
    await screen.findByText('文献依据对照')

    expect(screen.getByText(/Menke A, Casagrande S/)).toBeTruthy()
    expect(screen.getByText(/DIQ010 IN \(2, 3\)/)).toBeTruthy()
    expect(screen.getAllByText('⚠️ 7/10').length).toBeGreaterThan(0)
    expect(screen.getAllByText('✅ 10/10').length).toBe(2)
    expect(screen.getByText('2005–2018')).toBeTruthy()
    expect(screen.getByText('2005–2016')).toBeTruthy()
    expect(screen.getByText('⚠️ 6/10')).toBeTruthy()
    expect(screen.getByText('🏆')).toBeTruthy()
    expect(screen.getByText('FPG 100–125 mg/dL or HbA1c 5.7–6.4%.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '26348752' })).toBeTruthy()
    expect(screen.getByText('PMID')).toBeTruthy()
  })

  it('renders the endpoint limitations as the closing legend', async () => {
    respondOk(matchedBody())
    mount({ q: '糖尿病' })
    await screen.findByText('文献依据对照')
    expect(screen.getByText('数字为云端 DuckDB v2.0.0 实查快照，非实时查询；收录范围为 1999–2018 十个周期')).toBeTruthy()
  })

  it('renders both tables without the optional chrome labels', async () => {
    respondOk(matchedBody())
    const bare = {
      title: '变量字典弹窗', subtitle: '调研依据说明', close: '关闭', footnote: '调研结论脚注',
      exportLabel: '导出调研工单', confirmLabel: '确认选中文献',
    }
    render(<NhanesDictDialog open onClose={() => {}} labels={bare} q="糖尿病" />)
    await screen.findByText('云端 DuckDB v2.0.0 实查快照 · 2026-11-07T00:00:00.000Z')
    expect(screen.getByText('99-00')).toBeTruthy()
    expect(screen.queryByText('指标可得性 × 周期样本量')).toBeNull()
    expect(screen.queryByText('文献依据对照')).toBeNull()
  })
})

describe('the three fetch states', () => {
  it('fetches nothing on an empty keyword and shows the need-keyword hint', () => {
    mount({ q: '  ' })
    expect(screen.getByText('请先在上方输入检索关键词')).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('shows the loading line while the fetch is in flight', async () => {
    fetchMock.mockImplementation(() => new Promise<Response>(() => {}))
    mount({ q: '糖尿病' })
    const loading = await screen.findByRole('status')
    expect(loading.textContent).toBe('调研数据加载中')
    expect(loading.getAttribute('aria-busy')).toBe('true')
  })

  it('shows the error state with its retry, and retry refetches', async () => {
    fetchMock.mockImplementation(() => Promise.reject(new Error('transport down')))
    mount({ q: '糖尿病' })
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('调研数据加载失败，请重试')
    expect(screen.getByText('调研数据加载失败，请重试')).toBeTruthy()

    respondOk(matchedBody())
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await screen.findByText('云端 DuckDB v2.0.0 实查快照 · 2026-11-07T00:00:00.000Z')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('renders the no_research body as its limitations without any table', async () => {
    respondOk({ query: 'cancer', status: 'no_research', totalMatches: 0, limitations: ['尚无 cancer 的调研资产'] })
    mount({ q: 'cancer' })
    await screen.findByText('尚无 cancer 的调研资产')
    expect(screen.queryByText('99-00')).toBeNull()
    expect(screen.queryByText('Menke A, Casagrande S')).toBeNull()
  })

  it('renders an incomplete matched body without crashing', async () => {
    respondOk({ query: '糖尿病', status: 'matched', totalMatches: 1, limitations: [] })
    mount({ q: '糖尿病' })
    await screen.findByText('调研依据说明')
    expect(screen.queryByText('99-00')).toBeNull()
    expect(screen.queryByText('文献依据对照')).toBeNull()
  })

  it('ignores a fetch that settles after unmount', async () => {
    let resolve!: (response: Response) => void
    fetchMock.mockImplementation(() => new Promise<Response>((resolvePromise) => { resolve = resolvePromise }))
    const view = render(<NhanesDictDialog open onClose={() => {}} labels={LABELS} q="糖尿病" />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
    view.unmount()
    resolve({ ok: true, status: 200, json: async () => matchedBody() } as Response)
    await new Promise((resolveTick) => { setTimeout(resolveTick, 0) })
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('ignores a fetch that rejects after unmount', async () => {
    let reject!: (error: Error) => void
    fetchMock.mockImplementation(() => new Promise<Response>((_resolve, rejectPromise) => { reject = rejectPromise }))
    const view = render(<NhanesDictDialog open onClose={() => {}} labels={LABELS} q="糖尿病" />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce())
    view.unmount()
    reject(new Error('transport down'))
    await new Promise((resolveTick) => { setTimeout(resolveTick, 0) })
    expect(fetchMock).toHaveBeenCalledOnce()
  })
})

describe('the caller-owned copy and the dialog verbs', () => {
  it('renders every string through the labels prop', async () => {
    respondOk(matchedBody())
    mount({ q: '糖尿病' })
    await screen.findByText('云端 DuckDB v2.0.0 实查快照 · 2026-11-07T00:00:00.000Z')

    expect(screen.getByRole('dialog', { name: LABELS.title })).toBeTruthy()
    expect(screen.getByText(LABELS.subtitle)).toBeTruthy()
    expect(screen.getByRole('button', { name: LABELS.close })).toBeTruthy()
    expect(screen.getByText(LABELS.footnote)).toBeTruthy()
    expect(screen.getByRole('button', { name: LABELS.exportLabel })).toBeTruthy()
    expect(screen.getByRole('button', { name: LABELS.confirmLabel })).toBeTruthy()
  })

  it('closes through the close control and reports both actions', () => {
    const onClose = vi.fn()
    const onExport = vi.fn()
    const onConfirm = vi.fn()
    render(<NhanesDictDialog open q="" onClose={onClose} onExport={onExport} onConfirm={onConfirm} labels={LABELS} />)

    fireEvent.click(screen.getByRole('button', { name: LABELS.close }))
    fireEvent.click(screen.getByRole('button', { name: LABELS.exportLabel }))
    fireEvent.click(screen.getByRole('button', { name: LABELS.confirmLabel }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onExport).toHaveBeenCalledTimes(1)
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
})
