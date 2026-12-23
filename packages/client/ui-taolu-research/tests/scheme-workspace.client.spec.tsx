// @vitest-environment jsdom
/**
 * The scheme-design page as a user walks it: the requirements form that
 * filters the catalogue, the picker dialog that prices the matches and
 * renders the picked card's original `.docx` beside them, and the fill view
 * over the one picked template's variables.
 *
 * Props are fed directly — no render machinery — so each case is one piece of
 * real behavior. Copy is asserted through the shipped dictionary, bound
 * through the real locale runtime. docx-preview is mocked at the module
 * boundary: the stub records its arguments and plants a marker node, so the
 * cases assert the wiring (which bytes went into which container) rather than
 * the library's own layout. `fetch` is stubbed per case — the only requests
 * this page may issue are GETs of the static `/scheme-templates/` documents,
 * and the boundary case reads the stub's call log to prove exactly that.
 * jsdom has no layout engine and no ResizeObserver: the fit-to-width cases
 * stub the observer on globalThis and pin the measured page and column sizes
 * on the host div from inside the render stub, then assert the scale
 * arithmetic and its reset on the host's own inline style.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { renderAsync, type Options } from 'docx-preview'
import {
  SchemeResearchPanel, SchemeWorkspace, type SchemeResearchPanelProps, type SchemeWorkspaceProps,
} from '../src/client/SchemeWorkspace.tsx'
import { buildSchemeCatalog, matchSchemeEntries, type SchemeTemplateEntry } from '../src/client/scheme-catalog.ts'
import { SCHEME_MANIFEST } from '../src/client/scheme-manifest.generated.ts'
import type {
  TaoluSchemePresentedRun, TaoluSchemeProjection, TaoluSchemeResult,
} from '../src/client/scheme-view.ts'
import { en, zh } from '../src/client/locales.ts'

vi.mock('docx-preview', () => ({
  // The stub answers with a marker node carrying the bytes it was handed, so
  // the specs can tell which document a container renders.
  renderAsync: vi.fn(async (buffer: ArrayBuffer, container: HTMLElement) => {
    const marker = container.ownerDocument.createElement('div')
    marker.textContent = `docx-preview render: ${new TextDecoder().decode(buffer)}`
    container.append(marker)
  }),
}))

/**
 * The ResizeObserver stub planted on globalThis for every case: jsdom ships
 * none, while the preview's fit-to-width pass constructs one per render.
 * Instances record themselves so a case can drive the observed callback.
 */
class ResizeObserverStub {
  /** Every stub built since the last reset, in construction order. */
  static instances: ResizeObserverStub[] = []

  readonly callback: ResizeObserverCallback
  readonly observe = vi.fn()
  readonly unobserve = vi.fn()
  readonly disconnect = vi.fn()

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
    ResizeObserverStub.instances.push(this)
  }

  /** Drive the observed callback the way a real resize of the target would. */
  trigger(): void {
    this.callback([], this as unknown as ResizeObserver)
  }
}

/** The fetch stub installed for every case; reassigned per test. */
let fetchMock: ReturnType<typeof vi.fn>

/** A 200 answer whose body is the requested URL's own bytes. */
function okDocument(url: string): Response {
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () => new TextEncoder().encode(url).buffer as ArrayBuffer,
  } as Response
}

/** The marker text the renderAsync stub plants for one fetched URL. */
function renderMarker(url: string): string {
  return `docx-preview render: ${url}`
}

/**
 * The renderAsync mock's default behavior: plant the marker node the preview
 * cases assert on. Reinstalled per case, so a case that substitutes its own
 * implementation cannot leak it into the next one.
 * @param buffer - the document bytes, which the default stub's fetch answers make the requested URL.
 * @param container - the host div docx-preview would draw into.
 */
async function plantRenderMarker(buffer: ArrayBuffer, container: HTMLElement): Promise<void> {
  const marker = container.ownerDocument.createElement('div')
  marker.textContent = renderMarker(new TextDecoder().decode(buffer))
  container.append(marker)
}

beforeEach(() => {
  fetchMock = vi.fn((input: unknown) => {
    const url = String(input)
    if (!url.startsWith('/scheme-templates/')) throw new Error(`the page must not fetch ${url}`)
    return Promise.resolve(okDocument(url))
  })
  vi.stubGlobal('fetch', fetchMock)
  ResizeObserverStub.instances = []
  vi.stubGlobal('ResizeObserver', ResizeObserverStub)
  vi.mocked(renderAsync).mockReset()
  vi.mocked(renderAsync).mockImplementation(plantRenderMarker)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** The static asset URL the preview fetches for one manifest relative path. */
function assetUrl(relativePath: string): string {
  return `/scheme-templates/${relativePath.split('/').map(encodeURIComponent).join('/')}`
}

/**
 * The real locale runtime bound to this package's namespace, so the copy under
 * test is the shipped dictionary and its placeholder substitution.
 * @param dict - the dictionary to install as the active locale.
 * @returns the namespace-bound translate function.
 */
function seat(dict: Record<string, string>): SchemeWorkspaceProps['t'] {
  const ctx = new Context()
  const locale = new LocaleRuntime(ctx)
  locale.register('taoluResearch', 'en', dict)
  return locale.bind('taoluResearch')
}

const enSeat = seat(en)
const zhSeat = seat(zh)

/**
 * The four props the generation link adds, fed with the standing defaults:
 * Session halted, no `taoluScheme` projection, a free composer, and a
 * submission spy a case may replace.
 */
const baseProps = {
  running: false,
  projection: undefined,
  composerFree: true,
  onSubmitRequest: vi.fn(),
} as const

/** One settled run's result fixture, in the engine's wire shape; overridden per case. */
function schemeResult(over: Partial<TaoluSchemeResult> = {}): TaoluSchemeResult {
  return {
    status: 'generated',
    metaVersion: 1,
    tool: 'taolu_scheme_generate',
    generatedAt: '2026-10-14T08:00:00Z',
    templateId: '单细胞/肿瘤/2+单细胞方案',
    templateFile: '2+单细胞方案.docx',
    templateSha256: '0'.repeat(64),
    outputPath: 'D:\\taolu-out\\2+单细胞方案-草稿.docx',
    outputBytes: 12345,
    filledSlots: 3,
    pendingSlots: [],
    hasPending: false,
    report: {
      gates: [
        { id: 'structure', ok: true, detail: '结构完整' },
        { id: 'zero_residue', ok: true, detail: '正文零残留' },
        { id: 'slot_closure', ok: true, detail: '槽名封闭' },
        { id: 'count_alignment', ok: true, detail: '计数一致' },
      ],
      slots: [],
      pendingSlots: [],
      commentsResidue: [],
      paragraphsOriginal: 10,
      paragraphsOutput: 10,
    },
    conclusion: '草稿已生成',
    limitations: [],
    ...over,
  }
}

/** One `taoluScheme` run fixture, settled as generated with the result unless overridden. */
function schemeRun(over: Partial<TaoluSchemePresentedRun> = {}): TaoluSchemePresentedRun {
  return {
    callId: 'call-1',
    input: { templateId: '单细胞/肿瘤/2+单细胞方案' },
    status: 'generated',
    startedAt: 1000,
    completedAt: 2000,
    result: schemeResult(),
    ...over,
  }
}

/** The `taoluScheme` projection value wrapping one latest run. */
function schemeProjection(latest: TaoluSchemePresentedRun | null): TaoluSchemeProjection {
  return {
    tool: 'taolu_scheme_generate',
    metaVersion: 1,
    latest,
    pending: 0,
    settled: latest === null ? 0 : 1,
  }
}

/** Install the async browser clipboard and restore its prior host shape. */
function installClipboard(writeText: (text: string) => Promise<void>): () => void {
  const prior = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  return () => {
    if (prior === undefined) Reflect.deleteProperty(navigator, 'clipboard')
    else Object.defineProperty(navigator, 'clipboard', prior)
  }
}

/**
 * Walk the flow into the fill view of the 2+单细胞方案 template: disease
 * typed, single-cell chip picked, card chosen, picker confirmed.
 * @returns the manifest entry of the picked template.
 */
function walkToFillView(): SchemeTemplateEntry {
  fireEvent.change(screen.getByRole('textbox', { name: en['scheme.form.disease.aria'] }), {
    target: { value: '类风湿性关节炎' },
  })
  openPicker(en['scheme.module.singleCell'])
  fireEvent.click(card('2.8w'))
  fireEvent.click(screen.getByRole('button', { name: en['scheme.picker.confirm'] }))
  const picked = SCHEME_MANIFEST.find(template => template.id === '单细胞/肿瘤/2+单细胞方案')
  if (picked === undefined) throw new Error('the shipped manifest lost the single-cell template')
  return picked
}

/**
 * The human-readable manifest the generated data module is rendered from, read
 * at its own source: one run writes both projections of the same read, so this
 * is the record the page's data has to agree with.
 */
const SOURCE_MANIFEST = JSON.parse(
  readFileSync(resolve('assets/scheme/manifest.json'), 'utf8'),
) as readonly SchemeTemplateEntry[]

/** The match count line the form's bottom bar states. */
function matchCount(n: number): string {
  return en['scheme.match.count'].replace('{n}', String(n))
}

/** The open picker dialog. */
function picker(): HTMLElement {
  return screen.getByRole('dialog', { name: en['scheme.match.pick'] })
}

/** Every card the picker drew, in render order. */
function cards(): HTMLButtonElement[] {
  return within(picker()).getAllByRole('button')
    .filter(button => button.getAttribute('aria-pressed') !== null) as HTMLButtonElement[]
}

/**
 * The one picker card whose text carries the fragment.
 * @param fragment - text only this card states.
 * @returns the card element.
 */
function card(fragment: string): HTMLButtonElement {
  const found = cards().find(button => button.textContent?.includes(fragment))
  if (found === undefined) throw new Error(`the picker drew no card stating ${fragment}`)
  return found
}

/**
 * Walk the flow into the picker: pick a module chip and open the dialog.
 * @param chip - the chip's localized name.
 */
function openPicker(chip: string): void {
  fireEvent.click(screen.getByRole('button', { name: chip }))
  fireEvent.click(screen.getByRole('button', { name: en['scheme.match.pick'] }))
}

/**
 * Pick one campaign in the dropdown: open the trigger, then click the row.
 * @param name - the row's text: the default row's localized label, or a
 * campaign's verbatim Feishu name.
 * @param dict - the active dictionary, for the trigger's accessible name.
 */
function pickActivity(name: string, dict: Record<string, string> = en): void {
  fireEvent.click(screen.getByRole('button', { name: dict['scheme.form.activity.aria']! }))
  fireEvent.click(screen.getByRole('menuitem', { name }))
}

describe('the requirements form', () => {
  it('offers the seven module chips and holds the pick verb until a module is chosen', () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)

    const group = screen.getByRole('group', { name: en['scheme.form.modules.aria'] })
    expect(within(group).getAllByRole('button')).toHaveLength(7)
    // Nothing chosen yet: no combination preview, and the whole library
    // matches the empty combination.
    expect(screen.queryByText(/Current combination/)).toBeNull()
    expect(screen.getByText(matchCount(46))).toBeTruthy()
    expect(screen.getByRole('button', { name: en['scheme.match.pick'] })).toHaveProperty('disabled', true)
  })

  it('previews the chosen combination and recounts the matches as chips toggle', () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)

    fireEvent.click(screen.getByRole('button', { name: en['scheme.module.transcriptome'] }))
    expect(screen.getByText(en['scheme.form.combo'].replace('{combo}', en['scheme.module.transcriptome'])))
      .toBeTruthy()
    expect(screen.getByText(matchCount(23))).toBeTruthy()
    expect(screen.getByRole('button', { name: en['scheme.match.pick'] })).toHaveProperty('disabled', false)

    // No shipped template covers both 转录组 and 单细胞, so the count drops to
    // zero and the verb refuses again — the form states no separate empty page.
    fireEvent.click(screen.getByRole('button', { name: en['scheme.module.singleCell'] }))
    expect(screen.getByText(matchCount(0))).toBeTruthy()
    expect(screen.getByRole('button', { name: en['scheme.match.pick'] })).toHaveProperty('disabled', true)

    fireEvent.click(screen.getByRole('button', { name: en['scheme.module.singleCell'] }))
    expect(screen.getByText(matchCount(23))).toBeTruthy()
  })

  it('stacks the routine search on the module combination', () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)

    fireEvent.click(screen.getByRole('button', { name: en['scheme.module.transcriptome'] }))
    fireEvent.change(screen.getByRole('searchbox', { name: en['scheme.form.search.aria'] }), {
      target: { value: 'alphafold' },
    })
    expect(screen.getByText(matchCount(2))).toBeTruthy()

    fireEvent.change(screen.getByRole('searchbox', { name: en['scheme.form.search.aria'] }), {
      target: { value: 'nothing matches this' },
    })
    expect(screen.getByText(matchCount(0))).toBeTruthy()
    expect(screen.getByRole('button', { name: en['scheme.match.pick'] })).toHaveProperty('disabled', true)
  })

  it('defaults to 全部活动 and lists the 16 Feishu campaigns verbatim behind one trigger', () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)

    const trigger = screen.getByRole('button', { name: en['scheme.form.activity.aria'] })
    expect(trigger.textContent).toContain(en['scheme.form.activity.all'])
    expect(screen.getByText(matchCount(46))).toBeTruthy()

    fireEvent.click(trigger)
    const rows = screen.getAllByRole('menuitem')
    // The default row, then the 16 campaigns of the field-definition snapshot.
    expect(rows).toHaveLength(17)
    expect(rows.map(row => row.textContent)).toEqual([
      en['scheme.form.activity.all'],
      '极速交付-14DAY', '极速交付-10DAY', '极速交付-28DAY',
      '618', '25年国庆', '25年双十一', '25年开学季',
      '26年1月会员日', '26年2月会员日', '26年3月会员日', '26年4月会员日', '26年5月会员日',
      '26年7月会员日', '26年8月会员日', '26年9月会员日', '26年10月会员日',
    ])
  })

  it('closes the open menu on Escape through the Menu close contract', () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)

    const trigger = screen.getByRole('button', { name: en['scheme.form.activity.aria'] })
    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('menu')).toBeTruthy()

    // Escape closes through the Menu's own close contract — the same onClose
    // an outside click fires — so the trigger reads closed again.
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('keeps only the 14-day delivery group while 极速交付-14DAY is picked', () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)

    pickActivity('极速交付-14DAY')
    expect(screen.getByRole('button', { name: en['scheme.form.activity.aria'] }).textContent)
      .toContain('极速交付-14DAY')
    expect(screen.getByText(matchCount(13))).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: en['scheme.module.bibliometrics'] }))
    expect(screen.getByText(matchCount(2))).toBeTruthy()
  })

  it('states the empty notice for a campaign with no recorded template, and recovers on 全部活动', () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    fireEvent.click(screen.getByRole('button', { name: en['scheme.module.transcriptome'] }))
    expect(screen.getByText(matchCount(23))).toBeTruthy()

    pickActivity('618')
    // The honest mapping: 618 belongs to no archived template, so the count
    // reads zero, the notice states why, and the pick verb stays refused.
    expect(screen.getByText(en['scheme.form.activity.empty'])).toBeTruthy()
    expect(screen.getByText(matchCount(0))).toBeTruthy()
    expect(screen.getByRole('button', { name: en['scheme.match.pick'] })).toHaveProperty('disabled', true)

    pickActivity(en['scheme.form.activity.all'])
    expect(screen.queryByText(en['scheme.form.activity.empty'])).toBeNull()
    expect(screen.getByText(matchCount(23))).toBeTruthy()
    expect(screen.getByRole('button', { name: en['scheme.match.pick'] })).toHaveProperty('disabled', false)
  })
})

describe('the template picker', () => {
  it('prices every card and badges it against the budget', () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    fireEvent.change(screen.getByRole('textbox', { name: en['scheme.form.budget.aria'] }), {
      target: { value: '4.8' },
    })
    openPicker(en['scheme.module.transcriptome'])

    // Exact combinations first, tier ascending: the 2+ 肿瘤 template leads at
    // 1.8w, and the supersets follow the exact side.
    expect(cards()[0]?.textContent).toContain('1.8w')
    expect(card('1.8w').textContent).toContain(
      en['scheme.budget.extra'].replace('{rest}', '3.0'),
    )
    expect(card('肿瘤 方案3.8w').textContent).toContain(
      en['scheme.budget.extra'].replace('{rest}', '1.0'),
    )
    expect(card('肿瘤 方案4.8w').textContent).toContain(en['scheme.budget.exact'])
    const over = card('肿瘤 方案5.8w')
    expect(over.textContent).toContain(en['scheme.budget.over'].replace('{over}', '1.0'))
    // The superset card names the module it carries beyond the combination.
    expect(card('转录组MR').textContent)
      .toContain(en['scheme.card.extra'].replace('{modules}', en['scheme.module.mendelianRandomization']))
  })

  it('draws no budget badge when the budget field holds no number', () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    fireEvent.change(screen.getByRole('textbox', { name: en['scheme.form.budget.aria'] }), {
      target: { value: 'abc' },
    })
    openPicker(en['scheme.module.transcriptome'])

    expect(within(picker()).queryByText(/budget/i)).toBeNull()
  })

  it('refuses to confirm until a card is chosen, and closes on 返回修改需求', () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    openPicker(en['scheme.module.transcriptome'])

    expect(screen.getByRole('button', { name: en['scheme.picker.confirm'] })).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('button', { name: en['scheme.picker.back'] }))
    expect(screen.queryByRole('dialog')).toBeNull()
    // Closing changed nothing: the combination and its count stand.
    expect(screen.getByText(matchCount(23))).toBeTruthy()
  })
})

describe('the picker preview column', () => {
  /**
   * The first matches of the transcriptome combination, derived the same way
   * the page derives them.
   * @returns the ranked matches.
   */
  function transcriptomeMatches() {
    return matchSchemeEntries(buildSchemeCatalog(SCHEME_MANIFEST), {
      modules: ['转录组'],
      activity: undefined,
      query: '',
    })
  }

  /**
   * Swap the render stub for one that reports a fixed page geometry on the
   * host it draws into — jsdom has no layout engine, so the fit-to-width
   * cases pin the sizes a browser would measure.
   * @param pageWidth - the rendered document's unscaled scroll width.
   * @param pageHeight - the rendered document's unscaled scroll height.
   * @param columnWidth - the preview column's client width.
   * @returns the host divs the render passes drew into, in call order.
   */
  function plantMeasuredRender(pageWidth: number, pageHeight: number, columnWidth: number): HTMLElement[] {
    const hosts: HTMLElement[] = []
    vi.mocked(renderAsync).mockImplementation(async (
      buffer: ArrayBuffer,
      container: HTMLElement,
      _styleContainer?: HTMLElement,
      _options?: Partial<Options>,
    ) => {
      hosts.push(container)
      Object.defineProperty(container, 'scrollWidth', { value: pageWidth, configurable: true })
      Object.defineProperty(container, 'scrollHeight', { value: pageHeight, configurable: true })
      Object.defineProperty(container, 'clientWidth', { value: columnWidth, configurable: true })
      await plantRenderMarker(buffer, container)
    })
    return hosts
  }

  it('states its empty hint until a card is picked, and holds the confirm verb', () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    openPicker(en['scheme.module.transcriptome'])

    const column = screen.getByRole('complementary', { name: en['scheme.preview.aria'] })
    expect(within(column).getByText(en['scheme.preview.empty'])).toBeTruthy()
    expect(screen.getByRole('button', { name: en['scheme.picker.confirm'] })).toHaveProperty('disabled', true)
  })

  it('fetches the picked card\'s original docx from the static asset tree and renders it in place', async () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    openPicker(en['scheme.module.transcriptome'])

    fireEvent.click(cards()[0] as HTMLButtonElement)
    // The expected URL is read from the same catalog derivation the page runs,
    // and the archive's Chinese path segments ride the URL percent-encoded.
    const first = transcriptomeMatches()[0]
    if (first === undefined) throw new Error('the transcriptome combination matched nothing')
    const entry = first.entry
    const url = assetUrl(entry.template.relativePath)
    const column = screen.getByRole('complementary', { name: en['scheme.preview.aria'] })
    // The fetch is still in flight: the column states the loading copy.
    expect(within(column).getByText(en['scheme.preview.loading'])).toBeTruthy()

    await waitFor(() => {
      expect(within(column).getByText(renderMarker(url))).toBeTruthy()
    })
    expect(within(column).getByText(entry.title)).toBeTruthy()
    expect(within(column).queryByText(en['scheme.preview.loading'])).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(url)
    expect(vi.mocked(renderAsync)).toHaveBeenCalledTimes(1)
    const call = vi.mocked(renderAsync).mock.calls[0]
    if (call === undefined) throw new Error('renderAsync was not called')
    expect(new TextDecoder().decode(call[0] as ArrayBuffer)).toBe(url)
    expect(column.contains(call[1])).toBe(true)
    // None of the retired structure preview survives: no tier tag, no marker
    // group heading, no file metadata block.
    expect(within(column).queryByText(entry.tierLabel)).toBeNull()
    expect(within(column).queryByText(en['scheme.curly.title'])).toBeNull()
    expect(within(column).queryByText(`${en['scheme.template.path']}: ${entry.template.relativePath}`)).toBeNull()
    expect(screen.getByRole('button', { name: en['scheme.picker.confirm'] })).toHaveProperty('disabled', false)
  })

  it('scales the rendered document to the column width and recovers the scaled layout height', async () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    openPicker(en['scheme.module.transcriptome'])
    const hosts = plantMeasuredRender(800, 1200, 400)

    fireEvent.click(cards()[0] as HTMLButtonElement)
    // A page 800px wide in a 400px column draws at half size, and the host box
    // is set to the scaled height so no unscaled tail is left below it.
    await waitFor(() => {
      expect(hosts[0]?.style.transform).toBe('scale(0.5)')
    })
    expect(hosts[0]?.style.height).toBe('600px')
    // The render skips the library's gray desk wrapper: the pages measure
    // themselves, and no gray band is painted above them.
    expect(vi.mocked(renderAsync).mock.calls[0]?.[3]).toEqual({ inWrapper: false })
  })

  it('refits when the column resizes, and holds the enlargement at the 1.5 cap', async () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    openPicker(en['scheme.module.transcriptome'])
    const hosts = plantMeasuredRender(800, 1200, 400)
    fireEvent.click(cards()[0] as HTMLButtonElement)
    await waitFor(() => {
      expect(hosts[0]?.style.transform).toBe('scale(0.5)')
    })
    const observer = ResizeObserverStub.instances[0]
    if (observer === undefined) throw new Error('the preview never observed its host')

    // The column narrows: the same document refits to the new width.
    Object.defineProperty(hosts[0], 'clientWidth', { value: 200, configurable: true })
    act(() => { observer.trigger() })
    expect(hosts[0]?.style.transform).toBe('scale(0.25)')
    expect(hosts[0]?.style.height).toBe('300px')

    // A page narrower than the column enlarges, but never past the cap.
    Object.defineProperty(hosts[0], 'scrollWidth', { value: 200, configurable: true })
    Object.defineProperty(hosts[0], 'scrollHeight', { value: 300, configurable: true })
    Object.defineProperty(hosts[0], 'clientWidth', { value: 400, configurable: true })
    act(() => { observer.trigger() })
    expect(hosts[0]?.style.transform).toBe('scale(1.5)')
    expect(hosts[0]?.style.height).toBe('450px')
  })

  it('resets the fit the moment another card is picked, then refits the new document', async () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    openPicker(en['scheme.module.transcriptome'])
    const hosts = plantMeasuredRender(800, 1200, 400)
    fireEvent.click(cards()[0] as HTMLButtonElement)
    await waitFor(() => {
      expect(hosts[0]?.style.transform).toBe('scale(0.5)')
    })

    // The re-pick reuses the host div: the superseded fit is cleared at once,
    // before the new document's own render has settled.
    fireEvent.click(cards()[1] as HTMLButtonElement)
    expect(hosts[0]?.style.transform).toBe('')
    expect(hosts[0]?.style.height).toBe('')

    await waitFor(() => {
      expect(hosts[0]?.style.transform).toBe('scale(0.5)')
    })
  })

  it('leaves the document unscaled when the render or the column measures nothing', async () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    openPicker(en['scheme.module.transcriptome'])

    // The default render stub plants a marker without geometry (jsdom has no
    // layout): the unmeasured document fits nothing, and nothing breaks.
    fireEvent.click(cards()[0] as HTMLButtonElement)
    await waitFor(() => {
      expect(vi.mocked(renderAsync).mock.calls[0]?.[1]).toBeTruthy()
    })
    expect(vi.mocked(renderAsync).mock.calls[0]?.[1]?.style.transform).toBe('')

    // A measured page in a column with no width fits nothing either.
    const hosts = plantMeasuredRender(800, 1200, 0)
    fireEvent.click(cards()[1] as HTMLButtonElement)
    await waitFor(() => {
      expect(hosts[0]?.textContent).toContain(renderMarker(assetUrl(
        transcriptomeMatches()[1]?.entry.template.relativePath ?? 'missing',
      )))
    })
    expect(hosts[0]?.style.transform).toBe('')
  })

  it('switches the preview when another card is picked, and a late answer never overwrites it', async () => {
    // Both fetches are held at the gate, so the specs decides which one
    // settles first: the second card's answer lands before the first card's.
    const gate = new Map<string, () => void>()
    fetchMock.mockImplementation((input: unknown) => {
      const url = String(input)
      return new Promise<Response>((resolvePromise) => {
        gate.set(url, () => { resolvePromise(okDocument(url)) })
      })
    })
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    openPicker(en['scheme.module.transcriptome'])

    const first = transcriptomeMatches().find(match => match.entry.priceTenths === 48)
    const second = transcriptomeMatches().find(match => match.entry.priceTenths === 58)
    if (first === undefined || second === undefined) throw new Error('the priced 肿瘤 pair did not match')
    const firstUrl = assetUrl(first.entry.template.relativePath)
    const secondUrl = assetUrl(second.entry.template.relativePath)

    fireEvent.click(card('肿瘤 方案4.8w'))
    fireEvent.click(card('肿瘤 方案5.8w'))
    const column = screen.getByRole('complementary', { name: en['scheme.preview.aria'] })

    const settleSecond = gate.get(secondUrl)
    if (settleSecond === undefined) throw new Error('the second card\'s document was never requested')
    settleSecond()
    await waitFor(() => {
      expect(within(column).getByText(renderMarker(secondUrl))).toBeTruthy()
    })

    // The first card's answer settles only now; it must not overwrite the
    // second card's render, and it must not render at all.
    const settleFirst = gate.get(firstUrl)
    if (settleFirst === undefined) throw new Error('the first card\'s document was never requested')
    settleFirst()
    await new Promise((resolvePromise) => { setTimeout(resolvePromise, 0) })
    expect(vi.mocked(renderAsync)).toHaveBeenCalledTimes(1)
    expect(within(column).queryByText(renderMarker(firstUrl))).toBeNull()
    expect(within(column).getByText(renderMarker(secondUrl))).toBeTruthy()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('ignores a render that settles after its pass was superseded, success and failure alike', async () => {
    // Every renderAsync call is held at its own gate, so the spec settles the
    // superseded passes only after the current pass exists.
    const gates: Array<{ resolve: () => void; reject: (error: Error) => void }> = []
    vi.mocked(renderAsync).mockImplementation(() => new Promise((resolvePromise, rejectPromise) => {
      gates.push({ resolve: () => { resolvePromise(undefined) }, reject: (error: Error) => { rejectPromise(error) } })
    }))
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    openPicker(en['scheme.module.transcriptome'])

    fireEvent.click(card('肿瘤 方案4.8w'))
    await waitFor(() => { expect(vi.mocked(renderAsync)).toHaveBeenCalledTimes(1) })
    fireEvent.click(card('肿瘤 方案5.8w'))
    await waitFor(() => { expect(vi.mocked(renderAsync)).toHaveBeenCalledTimes(2) })
    fireEvent.click(card('肿瘤 方案4.8w'))
    await waitFor(() => { expect(vi.mocked(renderAsync)).toHaveBeenCalledTimes(3) })

    const column = screen.getByRole('complementary', { name: en['scheme.preview.aria'] })
    const [first, second, third] = gates
    if (first === undefined || second === undefined || third === undefined) {
      throw new Error('fewer renders were gated than cards were picked')
    }
    // A superseded render's success and failure alike must move nothing: no
    // status flip, no failure copy.
    first.resolve()
    second.reject(new Error('late failure'))
    await new Promise((resolvePromise) => { setTimeout(resolvePromise, 0) })
    expect(within(column).queryByRole('alert')).toBeNull()

    third.resolve()
    await waitFor(() => {
      expect(within(column).queryByText(en['scheme.preview.loading'])).toBeNull()
    })
    expect(within(column).queryByRole('alert')).toBeNull()
  })

  it('states the failure when the preview cannot load, and retries on demand', async () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    openPicker(en['scheme.module.transcriptome'])

    const first = transcriptomeMatches()[0]
    if (first === undefined) throw new Error('the transcriptome combination matched nothing')
    const url = assetUrl(first.entry.template.relativePath)
    // First attempt: the static tree answers 404.
    fetchMock.mockImplementationOnce(() => Promise.resolve({
      ok: false,
      status: 404,
      arrayBuffer: async () => new ArrayBuffer(0),
    } as Response))
    fireEvent.click(cards()[0] as HTMLButtonElement)
    const column = screen.getByRole('complementary', { name: en['scheme.preview.aria'] })
    await waitFor(() => {
      expect(within(column).getByRole('alert').textContent).toBe(en['scheme.preview.error'])
    })

    // Second attempt: the bytes arrive, but docx-preview cannot read them.
    vi.mocked(renderAsync).mockRejectedValueOnce(new Error('unreadable document'))
    fireEvent.click(within(column).getByRole('button', { name: en['scheme.preview.retry'] }))
    await waitFor(() => {
      expect(within(column).getByRole('alert').textContent).toBe(en['scheme.preview.error'])
    })

    // Third attempt: the whole pass succeeds.
    fireEvent.click(within(column).getByRole('button', { name: en['scheme.preview.retry'] }))
    await waitFor(() => {
      expect(within(column).getByText(renderMarker(url))).toBeTruthy()
    })
    expect(within(column).queryByRole('alert')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(fetchMock.mock.calls.every(call => String(call[0]) === url)).toBe(true)
  })

  it('renders whatever the picked template carries, and mounts no input control', async () => {
    const bare: SchemeTemplateEntry = {
      id: 'syn/3+空白方案',
      level1: '转录组',
      level2: null,
      relativePath: 'syn/3+空白方案.docx',
      fileName: '3+空白方案.docx',
      sha256: '0'.repeat(64),
      bytes: 1,
      curlyVars: [],
      userMarkers: [],
      aiMarkers: [],
    }
    render(<SchemeWorkspace {...baseProps} templates={[bare]} t={enSeat} />)
    openPicker(en['scheme.module.transcriptome'])
    fireEvent.click(card('空白方案'))

    const column = screen.getByRole('complementary', { name: en['scheme.preview.aria'] })
    const url = assetUrl('syn/3+空白方案.docx')
    await waitFor(() => {
      expect(within(column).getByText(renderMarker(url))).toBeTruthy()
    })
    // A preview holds no input control, whatever the template carries.
    expect(within(column).queryAllByRole('textbox')).toHaveLength(0)
    expect(within(column).queryAllByRole('switch')).toHaveLength(0)
  })

  it('previews in the Chinese dictionary: empty hint first, then the rendered document', async () => {
    render(<SchemeWorkspace {...baseProps} t={zhSeat} />)
    // The campaign names render verbatim in every locale: 极速交付-14DAY is
    // the same row text under the Chinese dictionary.
    pickActivity('极速交付-14DAY', zh)
    fireEvent.click(screen.getByRole('button', { name: '文献计量学' }))
    fireEvent.click(screen.getByRole('button', { name: zh['scheme.match.pick'] }))

    const column = screen.getByRole('complementary', { name: zh['scheme.preview.aria'] })
    expect(within(column).getByText(zh['scheme.preview.empty'])).toBeTruthy()

    const dialog = screen.getByRole('dialog', { name: zh['scheme.match.pick'] })
    const first = within(dialog).getAllByRole('button')
      .filter(button => button.getAttribute('aria-pressed') !== null)[0] as HTMLButtonElement
    fireEvent.click(first)

    const url = assetUrl('14DAY/14天文献计量学1档2.8w.docx')
    await waitFor(() => {
      expect(within(column).getByText(renderMarker(url))).toBeTruthy()
    })
    expect(within(column).getByText('14天文献计量学')).toBeTruthy()
  })
})

describe('the fill view', () => {
  it('presents the picked template: identity card, carried disease, three marker groups, folds', () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    fireEvent.change(screen.getByRole('textbox', { name: en['scheme.form.disease.aria'] }), {
      target: { value: '类风湿性关节炎' },
    })
    openPicker(en['scheme.module.singleCell'])
    fireEvent.click(card('2.8w'))
    fireEvent.click(screen.getByRole('button', { name: en['scheme.picker.confirm'] }))

    // The identity card: parsed title, tier, derived price, pending count, and
    // the raw file name — and no delivery tag outside the 14DAY group.
    const picked = SCHEME_MANIFEST.find(template => template.id === '单细胞/肿瘤/2+单细胞方案') as SchemeTemplateEntry
    expect(screen.getByText('单细胞方案')).toBeTruthy()
    expect(screen.getByText('2+')).toBeTruthy()
    expect(screen.getByText(en['scheme.card.price'].replace('{price}', '2.8'))).toBeTruthy()
    expect(screen.getByText(en['scheme.card.pending'].replace('{n}', '5'))).toBeTruthy()
    expect(screen.getByText(picked.fileName)).toBeTruthy()
    expect(screen.queryByText(en['scheme.card.delivery'])).toBeNull()

    // The disease the requirements form carried is editable but prefilled.
    const diseaseField = screen.getByRole('textbox', { name: '疾病' }) as HTMLInputElement
    expect(diseaseField.value).toBe('类风湿性关节炎')
    expect(screen.getByText(en['scheme.curly.carried'])).toBeTruthy()
    expect((screen.getByRole('textbox', { name: '表型' }) as HTMLInputElement).value).toBe('')
    for (const marker of picked.userMarkers) {
      expect(screen.getByRole('textbox', { name: marker })).toBeTruthy()
    }

    // The AI group folds behind its one-line summary, and the template's own
    // metadata folds behind another.
    expect(screen.getByText(en['scheme.ai.fold'].replace('{n}', '1'))).toBeTruthy()
    expect(screen.getByText('[英文名]')).toBeTruthy()
    expect(screen.getByText(en['scheme.detail.fold'])).toBeTruthy()
    expect(screen.getByText(new RegExp(picked.sha256))).toBeTruthy()
    expect(screen.getByText(`${en['scheme.template.path']}: ${picked.relativePath}`)).toBeTruthy()
  })

  it('marks the 14-day delivery on the identity card of an express template', () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    pickActivity('极速交付-14DAY')
    openPicker(en['scheme.module.bibliometrics'])
    fireEvent.click(card('2.8w'))
    fireEvent.click(screen.getByRole('button', { name: en['scheme.picker.confirm'] }))

    expect(screen.getByText('14天文献计量学')).toBeTruthy()
    expect(screen.getByText('1档')).toBeTruthy()
    expect(screen.getByText(en['scheme.card.delivery'])).toBeTruthy()
    // The explicit price wins over any derivation.
    expect(screen.getByText(en['scheme.card.price'].replace('{price}', '2.8'))).toBeTruthy()
    // No disease variable, so nothing claims a carried value even though the
    // form's disease field is empty here.
    expect(screen.queryByText(en['scheme.curly.carried'])).toBeNull()
    // This template carries no user marker.
    expect(screen.getByText(en['scheme.user.none'])).toBeTruthy()
  })

  it('returns to the picker on 重选模板 with every requirement kept', () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    fireEvent.change(screen.getByRole('textbox', { name: en['scheme.form.disease.aria'] }), {
      target: { value: '类风湿性关节炎' },
    })
    openPicker(en['scheme.module.singleCell'])
    fireEvent.click(card('2.8w'))
    fireEvent.click(screen.getByRole('button', { name: en['scheme.picker.confirm'] }))

    fireEvent.click(screen.getByRole('button', { name: en['scheme.fill.back'] }))
    expect(picker()).toBeTruthy()
    // The just-picked card is the picker's current candidate.
    expect(card('2.8w').getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: en['scheme.picker.back'] }))
    const diseaseField = screen.getByRole('textbox', { name: en['scheme.form.disease.aria'] }) as HTMLInputElement
    expect(diseaseField.value).toBe('类风湿性关节炎')
    expect(screen.getByRole('button', { name: en['scheme.module.singleCell'] }).getAttribute('aria-pressed'))
      .toBe('true')
    expect(screen.getByText(matchCount(8))).toBeTruthy()
  })

  it('states the empty groups of a template that carries no markers', () => {
    const bare: SchemeTemplateEntry = {
      id: 'syn/3+空白方案',
      level1: '转录组',
      level2: null,
      relativePath: 'syn/3+空白方案.docx',
      fileName: '3+空白方案.docx',
      sha256: '0'.repeat(64),
      bytes: 1,
      curlyVars: [],
      userMarkers: [],
      aiMarkers: [],
    }
    render(<SchemeWorkspace {...baseProps} templates={[bare]} t={enSeat} />)
    openPicker(en['scheme.module.transcriptome'])
    fireEvent.click(card('空白方案'))
    fireEvent.click(screen.getByRole('button', { name: en['scheme.picker.confirm'] }))

    expect(screen.getByText(en['scheme.curly.none'])).toBeTruthy()
    expect(screen.getByText(en['scheme.user.none'])).toBeTruthy()
    expect(screen.getByText(en['scheme.ai.fold'].replace('{n}', '0'))).toBeTruthy()
    expect(screen.getByText(en['scheme.ai.none'])).toBeTruthy()
    expect(screen.queryAllByRole('textbox')).toHaveLength(0)
    expect(screen.getByText(en['scheme.card.pending'].replace('{n}', '0'))).toBeTruthy()
  })

  it('keeps what the reader types until the generate verb composes one session message; the page itself fetches only static templates', async () => {
    const submit = vi.fn()
    render(<SchemeWorkspace {...baseProps} onSubmitRequest={submit} t={enSeat} />)
    const picked = walkToFillView()
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(assetUrl('单细胞/肿瘤/2+单细胞方案.docx'))
    })

    const field = screen.getByRole('textbox', { name: '表型' })
    fireEvent.change(field, { target: { value: '  未经校验的输入  ' } })

    // The typed value is kept as typed — the page trims nothing and validates
    // nothing. The walk's only requests are GETs of the static template
    // documents: every fetch carries the /scheme-templates/ prefix and no
    // method override, and nothing POSTs, reaches a business endpoint, or
    // submits through a form (DEC-008: the verb composes a session message;
    // the agent calls the tool).
    expect((field as HTMLInputElement).value).toBe('  未经校验的输入  ')
    expect(fetchMock.mock.calls.length).toBeGreaterThan(0)
    for (const call of fetchMock.mock.calls) {
      expect(String(call[0]).startsWith('/scheme-templates/')).toBe(true)
      expect((call[1] as RequestInit | undefined)?.method ?? 'GET').toBe('GET')
    }
    expect(document.querySelector('form')).toBeNull()

    // The verb is live once a template is picked, and its click composes the
    // one request: template id, every human value verbatim, the AI slot names,
    // and the tool the agent is asked to call.
    const verb = screen.getByRole('button', { name: en['scheme.generate'] })
    expect(verb).toHaveProperty('disabled', false)
    fireEvent.click(verb)
    expect(submit).toHaveBeenCalledTimes(1)
    const request = submit.mock.calls[0]?.[0] as string
    expect(request).toContain('taolu_scheme_generate')
    expect(request).toContain(picked.id)
    expect(request).toContain('- 疾病：类风湿性关节炎')
    expect(request).toContain('- 表型：  未经校验的输入  ')
    for (const marker of picked.userMarkers) expect(request).toContain(marker)
    for (const marker of picked.aiMarkers) expect(request).toContain(marker)
    // The submission is the composer message alone: no new fetch rides along.
    expect(fetchMock.mock.calls.every(call => String(call[0]).startsWith('/scheme-templates/'))).toBe(true)
  })

  it('walks the whole flow in the Chinese dictionary', () => {
    render(<SchemeWorkspace {...baseProps} t={zhSeat} />)
    fireEvent.change(screen.getByRole('textbox', { name: zh['scheme.form.disease.aria'] }), {
      target: { value: '类风湿性关节炎' },
    })
    fireEvent.click(screen.getByRole('button', { name: '单细胞' }))
    expect(screen.getByText('当前组合：单细胞')).toBeTruthy()
    expect(screen.getByText(zh['scheme.match.count'].replace('{n}', '8'))).toBeTruthy()
    fireEvent.change(screen.getByRole('textbox', { name: zh['scheme.form.budget.aria'] }), {
      target: { value: '4.8' },
    })
    fireEvent.click(screen.getByRole('button', { name: zh['scheme.match.pick'] }))

    const dialog = screen.getByRole('dialog', { name: zh['scheme.match.pick'] })
    const first = within(dialog).getAllByRole('button')
      .filter(button => button.getAttribute('aria-pressed') !== null)[0] as HTMLButtonElement
    expect(first.textContent).toContain(zh['scheme.budget.extra'].replace('{rest}', '2.0'))
    fireEvent.click(first)
    fireEvent.click(within(dialog).getByRole('button', { name: zh['scheme.picker.confirm'] }))

    expect(screen.getByText(zh['scheme.curly.carried'])).toBeTruthy()
    expect((screen.getByRole('textbox', { name: '疾病' }) as HTMLInputElement).value).toBe('类风湿性关节炎')
    // The verb is live under the Chinese dictionary as well, and the status
    // block states the honest empty state until a run lands.
    expect(screen.getByRole('button', { name: zh['scheme.generate'] })).toHaveProperty('disabled', false)
    expect(screen.getByText(zh['scheme.result.empty.title'])).toBeTruthy()
    expect(screen.getByText(zh['scheme.result.empty.detail'])).toBeTruthy()
  })
})

describe('the library the page reads', () => {
  it('matches the readable manifest it was generated from', () => {
    expect(SCHEME_MANIFEST).toHaveLength(SOURCE_MANIFEST.length)
    expect(SCHEME_MANIFEST.map(template => template.relativePath).sort())
      .toEqual(SOURCE_MANIFEST.map(template => template.relativePath).sort())
    for (const [index, template] of SCHEME_MANIFEST.entries()) {
      const source = SOURCE_MANIFEST[index] as SchemeTemplateEntry
      expect(template.id).toBe(source.id)
      expect(template.level1).toBe(source.level1)
      expect(template.level2).toBe(source.level2)
      expect(template.sha256).toBe(source.sha256)
      expect(template.bytes).toBe(source.bytes)
      expect(template.curlyVars).toEqual(source.curlyVars)
      expect(template.userMarkers).toEqual(source.userMarkers)
      expect(template.aiMarkers).toEqual(source.aiMarkers)
    }
  })

  it('derives a catalog facet for every shipped entry', () => {
    // The page's own derivation over the shipped data: every entry reads.
    expect(buildSchemeCatalog(SCHEME_MANIFEST)).toHaveLength(SOURCE_MANIFEST.length)
  })
})

describe('the generation verb', () => {
  it('is live once a template is picked and the composer is free', () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)
    walkToFillView()

    const verb = screen.getByRole('button', { name: en['scheme.generate'] }) as HTMLButtonElement
    expect(verb.disabled).toBe(false)
    expect(screen.getByText(en['scheme.generate.note'])).toBeTruthy()
  })

  it('refuses while the composer holds the user\'s own draft, and says so', () => {
    const submit = vi.fn()
    render(<SchemeWorkspace {...baseProps} composerFree={false} onSubmitRequest={submit} t={enSeat} />)
    walkToFillView()

    const verb = screen.getByRole('button', { name: en['scheme.generate'] }) as HTMLButtonElement
    expect(verb.disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toBe(en['scheme.composerBusy'])
    fireEvent.click(verb)
    expect(submit).not.toHaveBeenCalled()
  })

  it('is unreachable before a template is picked: the form view draws no generate verb', () => {
    render(<SchemeWorkspace {...baseProps} t={enSeat} />)

    expect(screen.queryByRole('button', { name: en['scheme.generate'] })).toBeNull()
  })
})

describe('the generation status block', () => {
  it('states the honest empty state while the session has no generation record', () => {
    render(<SchemeWorkspace {...baseProps} projection={undefined} t={enSeat} />)
    walkToFillView()

    expect(screen.getByText(en['scheme.result.empty.title'])).toBeTruthy()
    expect(screen.getByText(en['scheme.result.empty.detail'])).toBeTruthy()
    expect(screen.queryByText(en['scheme.result.path'])).toBeNull()
  })

  it('reads a null latest the same way: nothing generated yet', () => {
    render(<SchemeWorkspace {...baseProps} projection={schemeProjection(null)} t={enSeat} />)
    walkToFillView()

    expect(screen.getByText(en['scheme.result.empty.title'])).toBeTruthy()
  })

  it('presents an in-flight run as generating while the Session runs', () => {
    const projection = schemeProjection(schemeRun({ status: 'running', result: undefined, completedAt: undefined }))
    render(<SchemeWorkspace {...baseProps} running projection={projection} t={enSeat} />)
    walkToFillView()

    expect(screen.getByText(en['scheme.result.state.running'])).toBeTruthy()
    expect(screen.getByText(en['scheme.result.running.detail'])).toBeTruthy()
    expect(screen.queryByText(en['scheme.result.path'])).toBeNull()
  })

  it('presents the same in-flight run as interrupted once the Session has halted', () => {
    const projection = schemeProjection(schemeRun({ status: 'running', result: undefined, completedAt: undefined }))
    render(<SchemeWorkspace {...baseProps} running={false} projection={projection} t={enSeat} />)
    walkToFillView()

    expect(screen.getByText(en['scheme.result.state.interrupted'])).toBeTruthy()
    expect(screen.getByText(en['scheme.result.interrupted.detail'])).toBeTruthy()
  })

  it('presents a failed run with its durable code and message', () => {
    const projection = schemeProjection(schemeRun({
      status: 'failed',
      result: undefined,
      error: { code: 'TEMPLATE_DIGEST_MISMATCH', message: 'the archived file does not match the manifest' },
    }))
    render(<SchemeWorkspace {...baseProps} projection={projection} t={enSeat} />)
    walkToFillView()

    expect(screen.getByText(en['scheme.result.state.failed'])).toBeTruthy()
    expect(screen.getByRole('alert').textContent)
      .toBe(en['failed.code'].replace('{code}', 'TEMPLATE_DIGEST_MISMATCH'))
    expect(screen.getByText('the archived file does not match the manifest')).toBeTruthy()
  })

  it('omits the message line for a failure whose record carries none, and states a cancellation as such', () => {
    const projection = schemeProjection(schemeRun({
      status: 'failed',
      result: undefined,
      error: { code: 'RESULT_UNREADABLE', message: '' },
    }))
    const view = render(<SchemeWorkspace {...baseProps} projection={projection} t={enSeat} />)
    walkToFillView()
    expect(screen.getByRole('alert').textContent)
      .toBe(en['failed.code'].replace('{code}', 'RESULT_UNREADABLE'))

    // Same mounted page, a newer projection: the cancellation states itself
    // without the failure's alert chrome.
    const cancelled = schemeProjection(schemeRun({
      status: 'cancelled',
      result: undefined,
      error: { code: 'CANCELLED', message: 'the caller aborted the call' },
    }))
    view.rerender(<SchemeWorkspace {...baseProps} projection={cancelled} t={enSeat} />)
    expect(screen.getByText(en['scheme.result.state.cancelled'])).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('presents a generated run: artifact path, zero-residue line, filled count, no pending items', () => {
    render(<SchemeWorkspace {...baseProps} projection={schemeProjection(schemeRun())} t={enSeat} />)
    walkToFillView()

    expect(screen.getByText(en['scheme.result.state.generated'])).toBeTruthy()
    expect(screen.getByText(en['scheme.result.template'].replace('{id}', '单细胞/肿瘤/2+单细胞方案'))).toBeTruthy()
    expect(screen.getByText(en['scheme.result.path'])).toBeTruthy()
    expect(screen.getByText('D:\\taolu-out\\2+单细胞方案-草稿.docx')).toBeTruthy()
    expect(screen.getByText(en['scheme.result.residual.ok'])).toBeTruthy()
    expect(screen.getByText(en['scheme.result.filled'].replace('{n}', '3'))).toBeTruthy()
    expect(screen.getByText(en['scheme.result.pending.none'])).toBeTruthy()
    expect(screen.getByText(en['scheme.result.exportNote'])).toBeTruthy()
  })

  it('marks a draft with pending slots: its own badge, the pending names, the residue and comment-layer notes', () => {
    const projection = schemeProjection(schemeRun({
      status: 'generated_with_pending',
      result: schemeResult({
        status: 'generated_with_pending',
        filledSlots: 1,
        pendingSlots: ['[英文名]', '[证据链接]'],
        hasPending: true,
        report: {
          gates: [
            { id: 'structure', ok: true, detail: '结构完整' },
            { id: 'zero_residue', ok: false, detail: '正文残留 1 处' },
            { id: 'slot_closure', ok: true, detail: '槽名封闭' },
            { id: 'count_alignment', ok: true, detail: '计数一致' },
          ],
          slots: [],
          pendingSlots: ['[英文名]', '[证据链接]'],
          commentsResidue: ['[证据链接]'],
          paragraphsOriginal: 10,
          paragraphsOutput: 10,
        },
      }),
    }))
    render(<SchemeWorkspace {...baseProps} projection={projection} t={enSeat} />)
    walkToFillView()

    expect(screen.getByText(en['scheme.result.state.generatedWithPending'])).toBeTruthy()
    expect(screen.getByText(en['scheme.result.residual.left'])).toBeTruthy()
    expect(screen.getByText(en['scheme.result.filled'].replace('{n}', '1'))).toBeTruthy()
    expect(screen.getByText(en['scheme.result.pending.some'].replace('{names}', '[英文名], [证据链接]'))).toBeTruthy()
    expect(screen.getByText(en['scheme.result.comments'].replace('{n}', '1'))).toBeTruthy()
  })

  it('copies the artifact path to the clipboard on demand and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const restoreClipboard = installClipboard(writeText)
    try {
      render(<SchemeWorkspace {...baseProps} projection={schemeProjection(schemeRun())} t={enSeat} />)
      walkToFillView()
      fireEvent.click(screen.getByRole('button', { name: en['scheme.result.copy'] }))
      await waitFor(() => {
        expect(screen.getByRole('button', { name: en['scheme.result.copy'] }).textContent)
          .toBe(en['scheme.result.copied'])
      })
      expect(writeText).toHaveBeenCalledTimes(1)
      expect(writeText).toHaveBeenCalledWith('D:\\taolu-out\\2+单细胞方案-草稿.docx')
    } finally {
      restoreClipboard()
    }
  })

  it('states the failure when the host refuses the clipboard write', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    const restoreClipboard = installClipboard(writeText)
    try {
      render(<SchemeWorkspace {...baseProps} projection={schemeProjection(schemeRun())} t={enSeat} />)
      walkToFillView()
      fireEvent.click(screen.getByRole('button', { name: en['scheme.result.copy'] }))
      await waitFor(() => {
        expect(screen.getByRole('alert').textContent).toBe(en['scheme.result.copyFailed'])
      })
      // A refused write never claims success: the verb keeps its own label.
      expect(screen.getByRole('button', { name: en['scheme.result.copy'] }).textContent)
        .toBe(en['scheme.result.copy'])
    } finally {
      restoreClipboard()
    }
  })

  it('keys the copied feedback to the path it copied: a newer result reads uncopied', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const restoreClipboard = installClipboard(writeText)
    try {
      const view = render(
        <SchemeWorkspace {...baseProps} projection={schemeProjection(schemeRun())} t={enSeat} />,
      )
      walkToFillView()
      fireEvent.click(screen.getByRole('button', { name: en['scheme.result.copy'] }))
      await waitFor(() => {
        expect(screen.getByRole('button', { name: en['scheme.result.copy'] }).textContent)
          .toBe(en['scheme.result.copied'])
      })

      const newer = schemeProjection(schemeRun({
        callId: 'call-2',
        result: schemeResult({ outputPath: 'D:\\taolu-out\\第二稿.docx' }),
      }))
      view.rerender(<SchemeWorkspace {...baseProps} projection={newer} t={enSeat} />)
      expect(screen.getByText('D:\\taolu-out\\第二稿.docx')).toBeTruthy()
      expect(screen.getByRole('button', { name: en['scheme.result.copy'] }).textContent)
        .toBe(en['scheme.result.copy'])
      expect(screen.queryByRole('alert')).toBeNull()
    } finally {
      restoreClipboard()
    }
  })
})

function chooseUnifiedTemplate(): void {
  fireEvent.change(screen.getByRole('searchbox', { name: en['schemeDraft.search'] }), { target: { value: '2+单细胞方案' } })
  fireEvent.click(screen.getAllByRole('button', { name: /单细胞方案.*2\.8w/ })[0]!)
  fireEvent.change(screen.getByRole('textbox', { name: '疾病', exact: true }), { target: { value: '类风湿性关节炎' } })
}

describe('SchemeResearchPanel', () => {
  it('reads the taoluScheme projection and submits the composed request through the Session composer', async () => {
    const setDraft = vi.fn()
    const submit = vi.fn()
    const projection = schemeProjection(schemeRun())
    const props = {
      sessionId: 'session-1',
      useSession: ((selector: (value: { running: boolean }) => unknown) => selector({ running: false })),
      useProjection: ((key: string, selector?: (value: unknown) => unknown) => {
        const value = key === 'taoluScheme' ? projection : undefined
        return selector === undefined ? value : selector(value)
      }),
      useInput: ((selector: (value: unknown) => unknown) => selector({
        draft: '', attachmentIds: [], draftRev: 0, phase: 'plain', occurrences: [], queue: [],
      })),
      inputActions: { setDraft, submit },
      t: enSeat,
    } as unknown as SchemeResearchPanelProps

    render(<SchemeResearchPanel {...props} />)
    chooseUnifiedTemplate()

    // The panel read the projection: the completed run's artifact is on the page.

    expect(screen.getByText('D:\\taolu-out\\2+单细胞方案-草稿.docx')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: en['scheme.generate'] }))
    await waitFor(() => { expect(setDraft).toHaveBeenCalledTimes(1) })
    expect(submit).toHaveBeenCalledTimes(1)
    const draft = setDraft.mock.calls[0]?.[0] as string
    expect(draft).toContain('taolu_scheme_generate')
    expect(draft).toContain('单细胞/肿瘤/2+单细胞方案')
    expect(draft).toContain('- 疾病：类风湿性关节炎')
  })

  it('holds the verb while the composer holds the user\'s own draft', () => {
    const setDraft = vi.fn()
    const submit = vi.fn()
    const props = {
      sessionId: 'session-1',
      useSession: ((selector: (value: { running: boolean }) => unknown) => selector({ running: false })),
      useProjection: (() => undefined),
      useInput: ((selector: (value: unknown) => unknown) => selector({
        draft: '用户自己的草稿', attachmentIds: [], draftRev: 0, phase: 'plain', occurrences: [], queue: [],
      })),
      inputActions: { setDraft, submit },
      t: enSeat,
    } as unknown as SchemeResearchPanelProps

    render(<SchemeResearchPanel {...props} />)
    chooseUnifiedTemplate()

    const verb = screen.getByRole('button', { name: en['scheme.generate'] }) as HTMLButtonElement
    expect(verb.disabled).toBe(true)
    fireEvent.click(verb)
    expect(setDraft).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
  })
})
