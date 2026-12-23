// @vitest-environment jsdom
/**
 * The scheme-design form's phenotype AI verb and its candidate dialog: the
 * gate that disables the verb until the form names a disease, the dialog over
 * the generated dedup snapshot (real candidates, the module's own exclusion
 * rules, the pre-screen statistics line, the per-candidate 查重核实 verb with
 * its in-flight and annotated states, the combine-mode selection, and the
 * three fill-back formats).
 *
 * The dialog cases mount `SchemePhenotypeDialog` directly over the generated
 * manifest and a synthetic fixture, so they state the dialog's own behavior
 * whatever the form does. The form-wiring cases at the bottom render the
 * whole `SchemeFormPage`; an unrelated uncommitted scheme-manifest
 * regeneration added MIMIC/多组学 template families that `scheme-catalog.ts`
 * cannot price yet — the same pre-existing failure that reddens
 * `scheme-form-page.client.spec.tsx` 13/13 without this change (verified on a
 * baseline with this change removed) — so those cases screen the two
 * unpriced families out of the in-memory manifest until the catalog learns
 * them; see the `beforeAll` beside them.
 * Copy is asserted through the shipped dictionaries, bound through the real
 * locale runtime.
 */
import { afterEach, beforeAll, describe, expect, it, vi, type Mock } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { SchemeFormPage, type SchemeFormPageProps } from '../src/client/SchemeFormPage.tsx'
import {
  SchemePhenotypeDialog, type SchemePhenotypeDialogProps,
} from '../src/client/SchemePhenotypeDialog.tsx'
import {
  composeSchemePhenotypeFill, isSchemePhenotypeMarker, screenSchemePhenotypeSheet,
} from '../src/client/scheme-phenotype-candidates.ts'
import { screenPhenotypes } from '../src/client/PhenotypeWorkspace.tsx'
import { PHENOTYPE_MANIFEST, type PhenotypeManifest } from '../src/client/phenotype-manifest.generated.ts'
import { SCHEME_MANIFEST } from '../src/client/scheme-manifest.generated.ts'
import { en, zh } from '../src/client/locales.ts'
import { enSeat, zhSeat } from './qa-fixtures.client.ts'

afterEach(() => { cleanup() })

/** Template substitution the locale runtime performs, for expected copy strings. */
function fill(template: string, values: Record<string, string>): string {
  let out = template
  for (const [key, value] of Object.entries(values)) out = out.replaceAll(`{${key}}`, value)
  return out
}

/**
 * The synthetic manifest the exact-count and edge cases screen. The single
 * sheet covers a tumor column (5), a non-tumor column (7), and rows hitting
 * each exclusion rule — including a tumor-only row that is also done, which
 * the done reason must win. The multi sheet carries no grades and never
 * tumor-only, mirroring the real one's trade-off.
 */
const fixture: PhenotypeManifest = {
  meta: { capturedAtUtc: '2026-01-02T03:04:05Z', singleCount: 5, multiCount: 2 },
  diseases: {
    single: {
      '5': { name: 'F-肺癌', aliases: ['F-肺癌'], tumor: true },
      '7': { name: 'A-阿兹海默症、阿尔茨海默病', aliases: ['A-阿兹海默症', '阿尔茨海默病'], tumor: false },
    },
    multi: {
      '2': { name: 'F-肺癌', aliases: ['F-肺癌'], tumor: true },
    },
  },
  single: [
    { name: '表型甲', grade: 'B', tumorOnly: false, doneAt: [] },
    { name: '表型乙', grade: 'A', tumorOnly: false, doneAt: [5] },
    { name: '表型丙', grade: null, tumorOnly: true, doneAt: [5] },
    { name: '表型丁', grade: 'C', tumorOnly: true, doneAt: [] },
    { name: '表型戊', grade: 'A', tumorOnly: false, doneAt: [7] },
  ],
  multi: [
    { name: '多表型·乙', grade: null, tumorOnly: false, doneAt: [] },
    { name: '多表型·甲', grade: null, tumorOnly: false, doneAt: [2] },
  ],
}

describe('isSchemePhenotypeMarker', () => {
  it('accepts exactly the phenotype slot names a template may carry', () => {
    expect(isSchemePhenotypeMarker('表型')).toBe(true)
    expect(isSchemePhenotypeMarker('表型/研究焦点')).toBe(true)
    expect(isSchemePhenotypeMarker('研究焦点')).toBe(true)
    expect(isSchemePhenotypeMarker('疾病')).toBe(false)
    expect(isSchemePhenotypeMarker('[数据集]')).toBe(false)
  })
})

describe('screenSchemePhenotypeSheet', () => {
  it('counts each exclusion reason and keeps the module\'s own candidate order', () => {
    const single = screenSchemePhenotypeSheet('肺癌', 'single', fixture)
    expect(single.matched).toBe(true)
    // 表型乙 and 表型丙 are done in the matched column — 表型丙 is also
    // tumor-only and the done reason wins; 表型丁 is tumor-only on a tumor
    // direction and stays; 表型戊's done mark sits in the unmatched 阿兹海默
    // column, so it stays too.
    expect(single.excludedDone).toBe(2)
    expect(single.excludedTumor).toBe(0)
    expect(single.candidates.map(entry => entry.name)).toEqual(['表型戊', '表型甲', '表型丁'])
    expect(single.candidates).toEqual(screenPhenotypes({ query: '肺癌', sheet: 'single', tumorOnly: false, manifest: fixture }))

    const multi = screenSchemePhenotypeSheet('肺癌', 'multi', fixture)
    expect(multi.matched).toBe(true)
    expect(multi.excludedDone).toBe(1)
    expect(multi.excludedTumor).toBe(0)
    expect(multi.candidates.map(entry => entry.name)).toEqual(['多表型·乙'])
  })

  it('counts tumor-only rows as excluded only on a non-tumor direction', () => {
    const single = screenSchemePhenotypeSheet('阿尔茨海默', 'single', fixture)
    expect(single.matched).toBe(true)
    // 表型戊 is done in the matched column; 表型丙 and 表型丁 are tumor-only
    // while the matched direction is not — 表型丙's done mark sits in the
    // unmatched 肺癌 column, so the tumor reason is what removes it here.
    expect(single.excludedDone).toBe(1)
    expect(single.excludedTumor).toBe(2)
    expect(single.candidates.map(entry => entry.name)).toEqual(['表型乙', '表型甲'])
  })

  it('screens nothing when no column matches or the keyword is blank', () => {
    for (const keyword of ['不存在这种病', '  ']) {
      const single = screenSchemePhenotypeSheet(keyword, 'single', fixture)
      expect(single.matched).toBe(false)
      expect(single.candidates).toEqual([])
      expect(single.excludedDone).toBe(0)
      expect(single.excludedTumor).toBe(0)
    }
  })

  it('reads the generated manifest with both sheets matching a common disease', () => {
    const single = screenSchemePhenotypeSheet('2型糖尿病', 'single', PHENOTYPE_MANIFEST)
    const multi = screenSchemePhenotypeSheet('2型糖尿病', 'multi', PHENOTYPE_MANIFEST)
    expect(single.matched).toBe(true)
    expect(multi.matched).toBe(true)
    expect(single.candidates.length).toBeGreaterThan(0)
    expect(multi.candidates.length).toBeGreaterThan(0)
    expect(single.excludedDone + single.excludedTumor).toBeGreaterThan(0)
    // The candidate list is the module's own screening, grade-first on the
    // single sheet.
    expect(single.candidates).toEqual(screenPhenotypes({ query: '2型糖尿病', sheet: 'single', tumorOnly: false, manifest: PHENOTYPE_MANIFEST }))
  })
})

describe('composeSchemePhenotypeFill', () => {
  it('pins the three fill-back formats in both dictionaries', () => {
    expect(composeSchemePhenotypeFill(['细胞焦亡'], 'intersection', zhSeat)).toBe('细胞焦亡')
    expect(composeSchemePhenotypeFill(['细胞焦亡', '铁死亡'], 'intersection', zhSeat)).toBe('细胞焦亡 合并 铁死亡（组合表型）')
    expect(composeSchemePhenotypeFill(['细胞焦亡', '铁死亡'], 'union', zhSeat)).toBe('细胞焦亡；铁死亡')
    expect(composeSchemePhenotypeFill(['A', 'B', 'C'], 'intersection', zhSeat)).toBe('A 合并 B 合并 C（组合表型）')
    expect(composeSchemePhenotypeFill(['A', 'B'], 'union', enSeat)).toBe('A; B')
    expect(composeSchemePhenotypeFill(['A', 'B'], 'intersection', enSeat)).toBe('A combined with B (combined phenotype)')
  })
})

/**
 * Mount the dialog itself over the generated manifest.
 * @param over - prop overrides; `onFill` is always a fresh spy.
 * @returns the fill spy the case may assert on.
 */
function mountDialog(over: Partial<SchemePhenotypeDialogProps> = {}): Mock<(value: string) => void> {
  const onFill = vi.fn()
  const props: SchemePhenotypeDialogProps = {
    open: true,
    disease: '2型糖尿病',
    onClose: vi.fn(),
    onFill,
    t: enSeat,
    ...over,
  }
  render(<SchemePhenotypeDialog {...props} />)
  return onFill
}

/** The open dialog element, named by the dictionary in use. */
function dialog(title: string = en['schemePheno.dialog.title']): HTMLElement {
  return screen.getByRole('dialog', { name: title })
}

describe('the phenotype-candidate dialog', () => {
  it('presents the generated snapshot: real candidates, both sheet groups, and the statistics line', () => {
    mountDialog()

    expect(within(dialog()).getByText(fill(en['schemePheno.dialog.subtitle'], { disease: '2型糖尿病' }))).toBeTruthy()

    // The statistics line states exactly what the pure screening counts over
    // the generated manifest, in the shipped copy.
    const single = screenSchemePhenotypeSheet('2型糖尿病', 'single', PHENOTYPE_MANIFEST)
    const multi = screenSchemePhenotypeSheet('2型糖尿病', 'multi', PHENOTYPE_MANIFEST)
    const expectedStats = fill(en['schemePheno.stats'], {
      excluded: String(single.excludedDone + single.excludedTumor + multi.excludedDone + multi.excludedTumor),
      done: String(single.excludedDone + multi.excludedDone),
      tumor: String(single.excludedTumor + multi.excludedTumor),
      kept: String(single.candidates.length + multi.candidates.length),
    })
    expect(within(dialog()).getByRole('status').textContent).toBe(expectedStats)

    // Real candidates, not a canned list: the row count is the screening's
    // own kept count, and the first single-sheet row is the snapshot's
    // grade-first candidate with its grade tag.
    expect(within(dialog()).getAllByRole('checkbox')).toHaveLength(single.candidates.length + multi.candidates.length)
    expect(within(dialog()).getByText(fill(en['schemePheno.group'], { sheet: en['phenotype.sheet.single'], n: String(single.candidates.length) }))).toBeTruthy()
    expect(within(dialog()).getByText(fill(en['schemePheno.group'], { sheet: en['phenotype.sheet.multi'], n: String(multi.candidates.length) }))).toBeTruthy()
    const firstName = single.candidates[0]!.name
    const firstGrade = single.candidates[0]!.grade
    // The real single sheet carries duplicated names, so count the matches
    // rather than requiring a unique row.
    expect(within(dialog()).getAllByRole('checkbox', { name: fill(en['phenotype.select.aria'], { name: firstName }) }).length).toBeGreaterThan(0)
    if (firstGrade !== null) {
      expect(within(dialog()).getAllByText(fill(en['schemePheno.grade'], { grade: firstGrade })).length).toBeGreaterThan(0)
    }
  })

  it('states the no-match line and the tumor-only tag over the synthetic fixture', () => {
    mountDialog({ disease: '阿尔茨海默', manifest: fixture, t: zhSeat })
    const zhDialog = dialog(zh['schemePheno.dialog.title'])

    const single = screenSchemePhenotypeSheet('阿尔茨海默', 'single', fixture)
    const multi = screenSchemePhenotypeSheet('阿尔茨海默', 'multi', fixture)
    expect(multi.matched).toBe(false)
    expect(within(zhDialog).getByText(fill(zh['schemePheno.stats.noMatch'], { disease: '阿尔茨海默', sheet: zh['phenotype.sheet.multi'] }))).toBeTruthy()
    // The single sheet matched a non-tumor direction, so its tumor-only rows
    // are excluded rather than listed.
    expect(within(zhDialog).queryByText(zh['schemePheno.tumorTag'])).toBeNull()
    expect(within(zhDialog).getAllByRole('checkbox')).toHaveLength(single.candidates.length)

    // A tumor direction keeps its tumor-only rows, tagged.
    cleanup()
    mountDialog({ disease: '肺癌', manifest: fixture, t: zhSeat })
    expect(within(dialog(zh['schemePheno.dialog.title'])).getAllByText(zh['schemePheno.tumorTag']).length).toBeGreaterThan(0)
  })

  it('runs one verify verb per row: disabled while in flight, then annotated pending with its reason', async () => {
    mountDialog({ disease: '肺癌', manifest: fixture })

    const first = within(dialog()).getByRole('button', { name: fill(en['schemePheno.verify.aria'], { name: '表型甲' }) }) as HTMLButtonElement
    const second = within(dialog()).getByRole('button', { name: fill(en['schemePheno.verify.aria'], { name: '表型丁' }) }) as HTMLButtonElement

    fireEvent.click(first)
    expect(first.disabled).toBe(true)
    expect(first.textContent).toBe(en['schemePheno.verifying'])
    // Only the pressed row is in flight.
    expect(second.disabled).toBe(false)
    expect(second.textContent).toBe(en['schemePheno.verify'])

    await waitFor(() => { expect(first.textContent).toBe(en['schemePheno.pending']) })
    expect(first.disabled).toBe(true)
    expect(within(dialog()).getByText(fill(en['schemePheno.reason.graded'], { disease: '肺癌', grade: 'B' }))).toBeTruthy()
    // The tumor-only row's annotation carries its note.
    fireEvent.click(second)
    await waitFor(() => { expect(within(dialog()).getByText(en['schemePheno.reason.tumorOnly'])).toBeTruthy() })
    // The first row keeps its settled annotation.
    expect(first.textContent).toBe(en['schemePheno.pending'])
  })

  it('verifies a multi-sheet candidate with the ungraded reason', async () => {
    mountDialog()

    const multi = screenSchemePhenotypeSheet('2型糖尿病', 'multi', PHENOTYPE_MANIFEST)
    const firstName = multi.candidates[0]!.name
    fireEvent.click(within(dialog()).getByRole('button', { name: fill(en['schemePheno.verify.aria'], { name: firstName }) }))
    await waitFor(() => {
      expect(within(dialog()).getByText(fill(en['schemePheno.reason.ungraded'], { disease: '2型糖尿病', grade: '' }))).toBeTruthy()
    })
  })

  it('composes the single name, the intersection, and the union into onFill', () => {
    const onFill = mountDialog({ disease: '肺癌', manifest: fixture, t: zhSeat })
    const zhDialog = dialog(zh['schemePheno.dialog.title'])

    // Nothing selected: the fill verb stays off and counts zero.
    expect(within(zhDialog).getByText(fill(zh['schemePheno.selected'], { n: '0' }))).toBeTruthy()
    expect((within(zhDialog).getByRole('button', { name: zh['schemePheno.fill'] }) as HTMLButtonElement).disabled).toBe(true)

    // A single selection fills the name verbatim and closes.
    fireEvent.click(within(zhDialog).getByRole('checkbox', { name: fill(zh['phenotype.select.aria'], { name: '表型甲' }) }))
    expect(within(zhDialog).getByText(fill(zh['schemePheno.selected'], { n: '1' }))).toBeTruthy()
    fireEvent.click(within(zhDialog).getByRole('button', { name: zh['schemePheno.fill'] }))
    expect(onFill).toHaveBeenCalledTimes(1)
    expect(onFill.mock.calls[0]?.[0]).toBe('表型甲')

    // Two selected names state the mode, intersection by default; selecting
    // and unselecting a third removes it again.
    fireEvent.click(within(zhDialog).getByRole('checkbox', { name: fill(zh['phenotype.select.aria'], { name: '表型丁' }) }))
    fireEvent.click(within(zhDialog).getByRole('checkbox', { name: fill(zh['phenotype.select.aria'], { name: '表型戊' }) }))
    expect(within(zhDialog).getByText(fill(zh['schemePheno.selected.withMode'], { n: '3', mode: zh['schemePheno.combo.short.intersection'] }))).toBeTruthy()
    fireEvent.click(within(zhDialog).getByRole('checkbox', { name: fill(zh['phenotype.select.aria'], { name: '表型甲' }) }))
    fireEvent.click(within(zhDialog).getByRole('radio', { name: zh['schemePheno.combo.intersection'] }))
    expect(within(zhDialog).getByText(fill(zh['schemePheno.selected.withMode'], { n: '2', mode: zh['schemePheno.combo.short.intersection'] }))).toBeTruthy()
    fireEvent.click(within(zhDialog).getByRole('button', { name: zh['schemePheno.fill'] }))
    expect(onFill.mock.calls[1]?.[0]).toBe('表型丁 合并 表型戊（组合表型）')

    // The union mode fills the names as independent candidates.
    fireEvent.click(within(zhDialog).getByRole('radio', { name: zh['schemePheno.combo.union'] }))
    expect(within(zhDialog).getByText(fill(zh['schemePheno.selected.withMode'], { n: '2', mode: zh['schemePheno.combo.short.union'] }))).toBeTruthy()
    fireEvent.click(within(zhDialog).getByRole('button', { name: zh['schemePheno.fill'] }))
    expect(onFill.mock.calls[2]?.[0]).toBe('表型丁；表型戊')
  })

  it('closes from the cancel verb without filling', () => {
    const onClose = vi.fn()
    const onFill = mountDialog({ manifest: fixture, onClose })

    fireEvent.click(within(dialog()).getByRole('button', { name: en['schemePheno.cancel'] }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onFill).not.toHaveBeenCalled()
  })

  it('starts each opening from an empty selection again', () => {
    const onFill = vi.fn()
    const props: SchemePhenotypeDialogProps = { open: false, disease: '肺癌', manifest: fixture, onClose: vi.fn(), onFill, t: enSeat }
    const instance = render(<SchemePhenotypeDialog {...props} />)

    // A first opening selects a row; closing and reopening resets the
    // selection, the combine mode, and the verify annotations.
    instance.rerender(<SchemePhenotypeDialog {...props} open />)
    fireEvent.click(within(dialog()).getByRole('checkbox', { name: fill(en['phenotype.select.aria'], { name: '表型甲' }) }))
    expect(within(dialog()).getByText(fill(en['schemePheno.selected'], { n: '1' }))).toBeTruthy()

    instance.rerender(<SchemePhenotypeDialog {...props} />)
    instance.rerender(<SchemePhenotypeDialog {...props} open />)
    expect(within(dialog()).getByText(fill(en['schemePheno.selected'], { n: '0' }))).toBeTruthy()
    expect((within(dialog()).getByRole('button', { name: en['schemePheno.fill'] }) as HTMLButtonElement).disabled).toBe(true)
    expect((within(dialog()).getByRole('radio', { name: en['schemePheno.combo.intersection'] }) as HTMLInputElement).checked).toBe(true)
    // Every verify verb is idle again — its accessible name names the row, so
    // count the settled verbs by their visible label.
    const idleVerbs = screenSchemePhenotypeSheet('肺癌', 'single', fixture).candidates.length
      + screenSchemePhenotypeSheet('肺癌', 'multi', fixture).candidates.length
    expect(within(dialog()).getAllByRole('button').filter(button => button.textContent === en['schemePheno.verify'])).toHaveLength(idleVerbs)
  })
})

/** The props every form case feeds the page: Session halted, no projections, a free composer. */
function formProps(over: Partial<SchemeFormPageProps> = {}): SchemeFormPageProps {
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

/** Pick the shipped single-cell template whose rows are 疾病 and 表型. */
function pickDiseaseTemplate(): void {
  fireEvent.change(screen.getByRole('searchbox', { name: en['schemeForm.search'] }), { target: { value: '2+单细胞方案' } })
  const card = cards()[0]
  if (card === undefined) throw new Error('the name search matched no template card')
  fireEvent.click(card)
}

/** Pick the shipped tumor template whose rows are 肿瘤 and 表型. */
function pickTumorTemplate(): void {
  fireEvent.change(screen.getByRole('searchbox', { name: en['schemeForm.search'] }), { target: { value: '肿瘤 3+方案' } })
  const card = cards()[0]
  if (card === undefined) throw new Error('the name search matched no tumor template card')
  fireEvent.click(card)
}

/** Type into a STEP 2 row, named by the dictionary in use. */
function typeRow(marker: string, value: string): void {
  fireEvent.change(screen.getByRole('textbox', { name: marker }), { target: { value } })
}

/** The form's ✦ AI 生成 verb next to the phenotype row. */
function aiVerb(): HTMLButtonElement {
  return screen.getByRole('button', { name: en['schemePheno.generate'] }) as HTMLButtonElement
}

// These cases pin the form wiring the acceptance names: the verb's gate on
// the disease row, the fill-back into the 表型 row, and the untouched draft
// verb. They screen the two manifest families the catalog cannot price yet
// out of the in-memory manifest, so the page renders while the unrelated
// uncommitted scheme-manifest regeneration (MIMIC/多组学) still owes
// `scheme-catalog.ts` its mappings — remove the `beforeAll` filter when that
// gap closes. The filter is a no-op once every family prices.
beforeAll(() => {
  const unpriced = (level1: string): boolean => level1 === 'MIMIC' || level1 === '多组学'
  if (SCHEME_MANIFEST.some(template => unpriced(template.level1))) {
    SCHEME_MANIFEST.splice(0, SCHEME_MANIFEST.length, ...SCHEME_MANIFEST.filter(template => !unpriced(template.level1)))
  }
})

describe('the phenotype AI verb on the scheme form', () => {
  it('stays disabled with the need-disease notice until the disease row is filled', () => {
    render(<SchemeFormPage {...formProps()} />)
    pickDiseaseTemplate()

    expect(aiVerb().disabled).toBe(true)
    expect(screen.getByText(en['schemePheno.needDisease'])).toBeTruthy()
    expect(screen.queryByText(en['schemePheno.hint'])).toBeNull()

    typeRow('疾病', '2型糖尿病')
    expect(aiVerb().disabled).toBe(false)
    expect(screen.queryByText(en['schemePheno.needDisease'])).toBeNull()
    expect(screen.getByText(en['schemePheno.hint'])).toBeTruthy()
  })

  it('reads the disease from the 肿瘤 row of a tumor template', () => {
    render(<SchemeFormPage {...formProps()} />)
    pickTumorTemplate()

    expect(aiVerb().disabled).toBe(true)
    typeRow('肿瘤', '肺癌')
    expect(aiVerb().disabled).toBe(false)
  })

  it('opens the dialog over the generated snapshot when pressed', () => {
    render(<SchemeFormPage {...formProps()} />)
    pickDiseaseTemplate()
    typeRow('疾病', '2型糖尿病')
    fireEvent.click(aiVerb())

    const single = screenSchemePhenotypeSheet('2型糖尿病', 'single', PHENOTYPE_MANIFEST)
    expect(within(dialog()).getAllByRole('checkbox')).toHaveLength(
      single.candidates.length + screenSchemePhenotypeSheet('2型糖尿病', 'multi', PHENOTYPE_MANIFEST).candidates.length,
    )
  })

  it('fills the composed selection straight into the 表型 row and closes the dialog', () => {
    render(<SchemeFormPage {...formProps({ t: zhSeat })} />)
    fireEvent.change(screen.getByRole('searchbox', { name: zh['schemeForm.search'] }), { target: { value: '2+单细胞方案' } })
    fireEvent.click(cards()[0]!)
    typeRow('疾病', '2型糖尿病')
    fireEvent.click(screen.getByRole('button', { name: zh['schemePheno.generate'] }))
    const zhDialog = (): HTMLElement => dialog(zh['schemePheno.dialog.title'])

    // The real single sheet carries duplicated names; take the first row's
    // selector explicitly rather than requiring a unique accessible name. The
    // three composed formats themselves are pinned above against the dialog's
    // own onFill; this case pins what the page adds — the write into the 表型
    // row and the close.
    const first = screenSchemePhenotypeSheet('2型糖尿病', 'single', PHENOTYPE_MANIFEST).candidates[0]!.name
    fireEvent.click(within(zhDialog()).getAllByRole('checkbox', { name: fill(zh['phenotype.select.aria'], { name: first }) })[0]!)
    fireEvent.click(within(zhDialog()).getByRole('button', { name: zh['schemePheno.fill'] }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect((screen.getByRole('textbox', { name: '表型' }) as HTMLInputElement).value).toBe(first)
  })

  it('keeps the row editor\'s own AI-draft verb untouched and submits nothing itself', () => {
    const submit = vi.fn()
    render(<SchemeFormPage {...formProps({ onSubmitRequest: submit })} />)
    pickDiseaseTemplate()
    typeRow('疾病', '2型糖尿病')

    expect(screen.getAllByRole('button', { name: en['schemeForm.assist'] }))
      .toHaveLength(['疾病', '表型', '[1个]', '[训练集 1个]', '[验证集 1个]'].length)

    fireEvent.click(aiVerb())
    expect(screen.getByRole('dialog', { name: en['schemePheno.dialog.title'] })).toBeTruthy()
    expect(submit).not.toHaveBeenCalled()

    const verbs = screen.getAllByRole('button', { name: en['schemeForm.assist'] })
    fireEvent.click(verbs[1] as HTMLElement)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(submit.mock.calls[0]?.[0] as string).toContain('单细胞/肿瘤/2+单细胞方案')
  })
})
