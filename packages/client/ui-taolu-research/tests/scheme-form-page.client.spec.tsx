// @vitest-environment jsdom
/**
 * The stepped scheme-design form: STEP 1 picks one routine out of the shipped
 * templates, STEP 2 lists every human variable of the picked template with its
 * own AI-draft verb, and the footer counts the filled rows while still letting
 * the reader generate with blanks left.
 *
 * Props are fed directly, and copy is asserted through the shipped dictionary
 * bound through the real locale runtime. The AI-draft verbs are asserted to be
 * pure submissions: they call the one `onSubmitRequest` seat and write nothing
 * back into the page state.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { SchemeFormPage, type SchemeFormPageProps } from '../src/client/SchemeFormPage.tsx'
import {
  SchemeUnifiedWorkspace, type SchemeUnifiedWorkspaceProps,
} from '../src/client/SchemeUnifiedWorkspace.tsx'
import { buildSchemeCatalog, matchSchemeEntries, type SchemeTemplateEntry } from '../src/client/scheme-catalog.ts'
import { SCHEME_MANIFEST } from '../src/client/scheme-manifest.generated.ts'
import { en } from '../src/client/locales.ts'

afterEach(() => { cleanup() })

/**
 * The real locale runtime bound to this package's namespace, so the copy under
 * test is the shipped dictionary and its placeholder substitution.
 * @param dict - the dictionary to install as the active locale.
 * @returns the namespace-bound translate function.
 */
function seat(dict: Record<string, string>): SchemeFormPageProps['t'] {
  const ctx = new Context()
  const locale = new LocaleRuntime(ctx)
  locale.register('taoluResearch', 'en', dict)
  return locale.bind('taoluResearch')
}

const enSeat = seat(en)

/** The shipped single-cell template STEP 1 selects in these cases. */
const PICKED_ID = '单细胞/肿瘤/2+单细胞方案'

/** The picked template's manifest entry. */
function pickedTemplate(): SchemeTemplateEntry {
  const picked = SCHEME_MANIFEST.find(template => template.id === PICKED_ID)
  if (picked === undefined) throw new Error('the shipped manifest lost the single-cell template')
  return picked
}

/** Every editable marker of the picked template, in manifest order. */
function pickedMarkers(): readonly string[] {
  const picked = pickedTemplate()
  return [...picked.curlyVars, ...picked.userMarkers]
}

/** The props every case feeds the page: Session halted, no projections, a free composer. */
function props(over: Partial<SchemeFormPageProps> = {}): SchemeFormPageProps {
  return {
    running: false,
    projection: undefined,
    draftProjection: undefined,
    composerFree: true,
    commands: undefined,
    onSubmitRequest: vi.fn(),
    t: enSeat,
    ...over,
  }
}

/** Every template card drawn in STEP 1, in render order. */
function cards(): HTMLElement[] {
  return screen.getAllByRole('button').filter(button => button.getAttribute('aria-pressed') !== null)
}

/** Type a keyword into STEP 1's name search. */
function search(keyword: string): void {
  fireEvent.change(screen.getByRole('searchbox', { name: en['schemeForm.search'] }), {
    target: { value: keyword },
  })
}

/** Walk STEP 1 into the picked single-cell template. */
function choosePickedTemplate(): void {
  search('2+单细胞方案')
  const card = cards()[0]
  if (card === undefined) throw new Error('the name search matched no template card')
  fireEvent.click(card)
}

/** The footer counter line for a filled/total pair, through the shipped copy. */
function countLine(filled: number, total: number): string {
  return en['schemeForm.count']
    .replace('{filled}', String(filled))
    .replace('{total}', String(total))
}

describe('the stepped scheme form', () => {
  it('renders STEP 1 before STEP 2, with STEP 2 present before a template is picked', () => {
    render(<SchemeFormPage {...props()} />)

    const step1 = screen.getByRole('heading', { name: en['schemeForm.step1'] })
    const step2 = screen.getByRole('heading', { name: en['schemeForm.step2'] })
    expect(step1.compareDocumentPosition(step2) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText(en['schemeForm.empty'])).toBeTruthy()
  })

  it('counts the cards the catalog matches for the typed keyword', () => {
    render(<SchemeFormPage {...props()} />)

    search('单细胞')
    const expected = matchSchemeEntries(buildSchemeCatalog(SCHEME_MANIFEST), {
      modules: [],
      activity: undefined,
      query: '单细胞',
    })
    expect(cards()).toHaveLength(expected.length)
    expect(cards().length).toBeGreaterThan(0)

    search('nothing matches this')
    expect(cards()).toHaveLength(0)
  })

  it('lists every variable of the picked template with one AI-draft verb each', () => {
    render(<SchemeFormPage {...props()} />)
    choosePickedTemplate()

    for (const marker of pickedMarkers()) {
      expect(screen.getByRole('textbox', { name: marker })).toBeTruthy()
    }
    expect(screen.getAllByRole('button', { name: en['schemeForm.assist'] }))
      .toHaveLength(pickedMarkers().length)
  })

  it('submits one draft request per AI-draft verb and never writes the input', () => {
    const submit = vi.fn()
    render(<SchemeFormPage {...props({ onSubmitRequest: submit })} />)
    choosePickedTemplate()

    const marker = '表型'
    const field = screen.getByRole('textbox', { name: marker })
    fireEvent.change(field, { target: { value: '外周血单个核细胞' } })

    const verbs = screen.getAllByRole('button', { name: en['schemeForm.assist'] })
    fireEvent.click(verbs[pickedMarkers().indexOf(marker)] as HTMLElement)

    expect(submit).toHaveBeenCalledTimes(1)
    expect(submit.mock.calls[0]?.[0] as string).toContain(PICKED_ID)
    expect((field as HTMLInputElement).value).toBe('外周血单个核细胞')
  })

  it('counts the filled rows against the template total as the reader types', () => {
    render(<SchemeFormPage {...props()} />)
    choosePickedTemplate()

    const total = pickedMarkers().length
    expect(screen.getByText(countLine(0, total))).toBeTruthy()

    fireEvent.change(screen.getByRole('textbox', { name: '疾病' }), {
      target: { value: '类风湿性关节炎' },
    })
    expect(screen.getByText(countLine(1, total))).toBeTruthy()

    fireEvent.change(screen.getByRole('textbox', { name: '表型' }), {
      target: { value: '外周血' },
    })
    expect(screen.getByText(countLine(2, total))).toBeTruthy()
  })

  it('submits nothing before the generate verb, then composes one request with blanks left', async () => {
    const submit = vi.fn()
    render(<SchemeFormPage {...props({ onSubmitRequest: submit })} />)
    choosePickedTemplate()
    fireEvent.change(screen.getByRole('textbox', { name: '疾病' }), {
      target: { value: '类风湿性关节炎' },
    })
    fireEvent.change(screen.getByRole('textbox', { name: '表型' }), {
      target: { value: '外周血' },
    })

    expect(submit).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: en['schemeForm.generate'] }))
    await waitFor(() => { expect(submit).toHaveBeenCalledTimes(1) })

    const request = submit.mock.calls[0]?.[0] as string
    expect(request).toContain(PICKED_ID)
    expect(request).toContain('- 疾病：类风湿性关节炎')
    expect(request).toContain('- 表型：外周血')
  })

  it('leaves the old page untouched and still renders its search and cards', () => {
    const legacy: SchemeUnifiedWorkspaceProps = props()
    render(<SchemeUnifiedWorkspace {...legacy} />)

    expect(screen.getByRole('searchbox', { name: en['schemeDraft.search'] })).toBeTruthy()
    expect(cards().length).toBeGreaterThan(0)
  })

  it('renders the form as a left column followed by a right preview column', () => {
    render(<SchemeFormPage {...props()} />)

    const left = screen.getByTestId('scheme-form-left')
    const right = screen.getByTestId('scheme-form-right')
    expect(left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('keeps STEP 1 before STEP 2 inside the left column', () => {
    render(<SchemeFormPage {...props()} />)

    const left = screen.getByTestId('scheme-form-left')
    const step1 = screen.getByRole('heading', { name: en['schemeForm.step1'] })
    const step2 = screen.getByRole('heading', { name: en['schemeForm.step2'] })
    expect(left.contains(step1)).toBe(true)
    expect(left.contains(step2)).toBe(true)
    expect(step1.compareDocumentPosition(step2) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('stacks the scheme preview above the research preview inside the right column', () => {
    render(<SchemeFormPage {...props()} />)

    const right = screen.getByTestId('scheme-form-right')
    const preview = screen.getByRole('heading', { name: en['schemeForm.preview.title'] })
    const research = screen.getByRole('heading', { name: en['schemeForm.research.title'] })
    expect(right.contains(preview)).toBe(true)
    expect(right.contains(research)).toBe(true)
    expect(preview.compareDocumentPosition(research) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows edit and download disabled, with a stated reason and no submission on click', () => {
    const submit = vi.fn()
    render(<SchemeFormPage {...props({ onSubmitRequest: submit })} />)

    const edit = screen.getByRole('button', { name: en['schemeForm.preview.edit'] }) as HTMLButtonElement
    const download = screen.getByRole('button', { name: en['schemeForm.preview.download'] }) as HTMLButtonElement
    expect(edit.disabled).toBe(true)
    expect(download.disabled).toBe(true)
    expect(screen.getByText(en['schemeForm.preview.offline'])).toBeTruthy()

    fireEvent.click(edit)
    fireEvent.click(download)
    expect(submit).not.toHaveBeenCalled()
  })

  it('still submits one draft request per AI-draft verb without rewriting the row', () => {
    const submit = vi.fn()
    render(<SchemeFormPage {...props({ onSubmitRequest: submit })} />)
    choosePickedTemplate()

    const marker = '表型'
    const field = screen.getByRole('textbox', { name: marker })
    fireEvent.change(field, { target: { value: '外周血单个核细胞' } })
    const total = pickedMarkers().length

    const verbs = screen.getAllByRole('button', { name: en['schemeForm.assist'] })
    fireEvent.click(verbs[pickedMarkers().indexOf(marker)] as HTMLElement)

    expect(submit).toHaveBeenCalledTimes(1)
    expect((field as HTMLInputElement).value).toBe('外周血单个核细胞')
    expect(screen.getByText(countLine(1, total))).toBeTruthy()
  })

  it('counts only non-blank rows and follows every edit', () => {
    render(<SchemeFormPage {...props()} />)
    choosePickedTemplate()
    const total = pickedMarkers().length

    expect(screen.getByText(countLine(0, total))).toBeTruthy()

    fireEvent.change(screen.getByRole('textbox', { name: '疾病' }), {
      target: { value: '类风湿性关节炎' },
    })
    expect(screen.getByText(countLine(1, total))).toBeTruthy()

    const phenotype = screen.getByRole('textbox', { name: '表型' })
    fireEvent.change(phenotype, { target: { value: '外周血' } })
    expect(screen.getByText(countLine(2, total))).toBeTruthy()

    fireEvent.change(phenotype, { target: { value: '   ' } })
    expect(screen.getByText(countLine(1, total))).toBeTruthy()
  })
})
