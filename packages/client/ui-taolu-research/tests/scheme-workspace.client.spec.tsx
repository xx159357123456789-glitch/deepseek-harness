// @vitest-environment jsdom
/**
 * The scheme-design page as a user sees it: the archived template library
 * grouped by its top-level directories, the variables one picked template
 * still needs, and the one verb this increment draws disabled with its reason.
 *
 * Props are fed directly — no render machinery — so each case is one piece of
 * real behavior. Copy is asserted through the shipped dictionary, bound through
 * the real locale runtime. The one behavior that is not a render is asserted as
 * a call count: this page submits nothing, so the composer's actions, the
 * Remote, and `fetch` are all counted rather than the DOM alone being read.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import {
  SchemeWorkspace, emptyMarkerValues, filterTemplates, level2Label, schemeGroups,
  type SchemeTemplateEntry, type SchemeWorkspaceProps,
} from '../src/client/SchemeWorkspace.tsx'
import { SCHEME_MANIFEST } from '../src/client/scheme-manifest.generated.ts'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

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
 * The human-readable manifest the generated data module is rendered from, read
 * at its own source: one run writes both projections of the same read, so this
 * is the record the page's data has to agree with.
 */
const SOURCE_MANIFEST = JSON.parse(
  readFileSync(resolve('assets/scheme/manifest.json'), 'utf8'),
) as readonly SchemeTemplateEntry[]

/** The template whose three marker groups a case compares: the first with all three non-empty. */
const FULLY_MARKED = SCHEME_MANIFEST.find(template =>
  template.curlyVars.length > 0 && template.userMarkers.length > 0 && template.aiMarkers.length > 0)

if (FULLY_MARKED === undefined) {
  throw new Error('the shipped scheme manifest holds no template with all three marker groups')
}

/**
 * One drawn library row, by the file name it states.
 * @param fileName - the template's file name, as the manifest records it.
 * @returns the row element.
 */
function templateRow(fileName: string): HTMLButtonElement {
  const row = drawnRows().find(button => (button.textContent ?? '').startsWith(fileName))
  if (row === undefined) throw new Error(`the library drew no row for ${fileName}`)
  return row
}

/** Every library row the page drew, in render order: the pickable templates. */
function drawnRows(): HTMLButtonElement[] {
  return screen.queryAllByRole('button')
    .filter(button => button.getAttribute('aria-pressed') !== null) as HTMLButtonElement[]
}

/** The one heading of each top-level directory the library holds. */
function headings(): HTMLElement[] {
  return screen.getAllByRole('paragraph').filter(paragraph => paragraph.getAttribute('aria-label') === en['scheme.list.aria'])
}

describe('the template library', () => {
  it('lists every template the manifest holds, under one heading per top-level directory', () => {
    render(<SchemeWorkspace templates={SCHEME_MANIFEST} t={enSeat} />)

    // One heading per top-level directory of the library, in manifest order.
    const level1 = [...new Set(SCHEME_MANIFEST.map(template => template.level1))]
    expect(headings().map(heading => heading.textContent)).toEqual(level1.map((directory) => {
      const count = SCHEME_MANIFEST.filter(template => template.level1 === directory).length
      return `${directory}${en['scheme.group.templateCount'].replace('{n}', String(count))}`
    }))
    // One row per template, each listed exactly once.
    expect(drawnRows()).toHaveLength(SCHEME_MANIFEST.length)
    for (const template of SCHEME_MANIFEST) {
      expect(templateRow(template.fileName)).toBeTruthy()
    }
    expect(screen.getByRole('list', { name: en['scheme.list.aria'] })).toBeTruthy()
  })

  it('groups the whole library the way the readable manifest does', () => {
    const groups = schemeGroups(SCHEME_MANIFEST)
    const counts = new Map<string, number>()
    for (const template of SOURCE_MANIFEST) {
      counts.set(template.level1, (counts.get(template.level1) ?? 0) + 1)
    }

    // The generated data module and `assets/scheme/manifest.json` are two
    // projections of one read, so a drift between them is a regeneration owed.
    expect(SCHEME_MANIFEST).toHaveLength(SOURCE_MANIFEST.length)
    expect(groups.map(group => group.level1)).toEqual([...counts.keys()])
    expect(groups.map(group => group.templates.length)).toEqual([...counts.values()])
    expect(groups.flatMap(group => group.templates.map(template => template.id)).sort())
      .toEqual(SOURCE_MANIFEST.map(template => template.id).sort())
  })

  it('states the sub-group of a template that carries one', () => {
    const deeper = SCHEME_MANIFEST.find(template => template.level2 !== null) as SchemeTemplateEntry
    render(<SchemeWorkspace templates={[FULLY_MARKED, deeper]} t={enSeat} />)

    // The shipped manifest files 肿瘤 and 非肿瘤 templates one level deeper; a
    // template without a sub-group states none.
    expect(templateRow(deeper.fileName).textContent).toContain(level2Label(deeper.level2 as string, enSeat))
    expect(templateRow(FULLY_MARKED.fileName).textContent)
      .toBe(FULLY_MARKED.fileName + (FULLY_MARKED.level2 === null ? '' : level2Label(FULLY_MARKED.level2, enSeat)))
  })

  it('filters by file name and states when nothing matches', () => {
    render(<SchemeWorkspace templates={SCHEME_MANIFEST} t={enSeat} />)

    const search = screen.getByRole('searchbox', { name: en['scheme.search.aria'] })
    fireEvent.change(search, { target: { value: FULLY_MARKED.fileName.toLowerCase() } })

    expect(drawnRows()).toHaveLength(1)
    expect(templateRow(FULLY_MARKED.fileName)).toBeTruthy()

    fireEvent.change(search, { target: { value: 'nothing matches this' } })
    expect(drawnRows()).toHaveLength(0)
    expect(screen.getByRole('status').textContent)
      .toBe(`${en['scheme.list.none']}${en['scheme.list.noneDetail']}`)
  })
})

describe('the picked template', () => {
  it('states the marker groups of the shipped record item by item', () => {
    render(<SchemeWorkspace templates={[FULLY_MARKED]} t={enSeat} />)
    fireEvent.click(templateRow(FULLY_MARKED.fileName))

    // Every editable marker of the record is drawn, one input each.
    for (const marker of [...FULLY_MARKED.curlyVars, ...FULLY_MARKED.userMarkers]) {
      const field = screen.getByRole('textbox', { name: marker }) as HTMLInputElement
      expect(field.value).toBe('')
    }
    // The AI group is one row per record marker, read-only.
    for (const marker of FULLY_MARKED.aiMarkers) {
      expect(screen.getByText(marker)).toBeTruthy()
    }
    expect(screen.queryAllByRole('textbox')).toHaveLength(
      FULLY_MARKED.curlyVars.length + FULLY_MARKED.userMarkers.length,
    )
    // The record's own identifiers are stated beside the variables.
    expect(screen.getByText(`${en['scheme.template.path']}: ${FULLY_MARKED.relativePath}`)).toBeTruthy()
    expect(screen.getByText(new RegExp(FULLY_MARKED.sha256))).toBeTruthy()
  })

  it('keeps what the reader types in this page alone: no validation, no save, no submission', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    render(<SchemeWorkspace templates={[FULLY_MARKED]} t={enSeat} />)
    fireEvent.click(templateRow(FULLY_MARKED.fileName))

    const marker = FULLY_MARKED.curlyVars[0] as string
    const field = screen.getByRole('textbox', { name: marker })
    fireEvent.change(field, { target: { value: '  未经校验的输入  ' } })

    // The typed value is kept as typed — the page trims nothing and validates
    // nothing — and the page as a whole issues no request and holds no submit
    // control: the verb it draws is disabled, and no form wraps the page.
    expect((field as HTMLInputElement).value).toBe('  未经校验的输入  ')
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(document.querySelector('form')).toBeNull()
    expect(screen.getByRole('button', { name: en['scheme.generate'] })).toHaveProperty('disabled', true)
    fetchSpy.mockRestore()
  })

  it('draws the generation verb disabled, with the reason stated', () => {
    render(<SchemeWorkspace templates={[FULLY_MARKED]} t={enSeat} />)
    fireEvent.click(templateRow(FULLY_MARKED.fileName))

    const generate = screen.getByRole('button', { name: en['scheme.generate'] }) as HTMLButtonElement
    expect(generate.disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toBe(en['scheme.generate.disabled'])
    // No form wraps the page, so Enter in a variable field submits nothing.
    expect(document.querySelector('form')).toBeNull()
  })

  it('states that a marker group the template does not carry is empty', () => {
    const withoutAi = SCHEME_MANIFEST.find(template =>
      template.curlyVars.length > 0 && template.aiMarkers.length === 0)

    if (withoutAi === undefined) {
      throw new Error('the shipped scheme manifest holds no template with variables and no AI marker')
    }
    render(<SchemeWorkspace templates={[withoutAi]} t={enSeat} />)
    fireEvent.click(templateRow(withoutAi.fileName))

    // The group keeps its heading and its supporting line, and states the
    // absence rather than rendering an empty box: the one fieldset named by the
    // AI heading holds that sentence and no control at all.
    const group = screen.getByText(en['scheme.ai.title']).closest('fieldset') as HTMLElement
    expect(group.textContent).toContain(en['scheme.ai.none'])
    expect(group.querySelectorAll('input')).toHaveLength(0)
    expect(screen.getAllByRole('textbox')).toHaveLength(withoutAi.curlyVars.length + withoutAi.userMarkers.length)
  })

  it('states that no template is picked yet before the first pick', () => {
    render(<SchemeWorkspace templates={[FULLY_MARKED]} t={enSeat} />)

    expect(screen.getByText(en['scheme.empty.title'])).toBeTruthy()
    expect(screen.getByText(en['scheme.empty.detail'])).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('renders the library and the variables in the Chinese dictionary', () => {
    render(<SchemeWorkspace templates={[FULLY_MARKED]} t={zhSeat} />)

    expect(screen.getByText(zh['scheme.intro'])).toBeTruthy()
    expect(screen.getByRole('searchbox', { name: '按模板文件名筛选方案模板' })).toBeTruthy()
    fireEvent.click(templateRow(FULLY_MARKED.fileName))
    expect(screen.getByText('待填变量')).toBeTruthy()
    expect(screen.getByText('AI 生成，本轮未接入。')).toBeTruthy()
    expect(screen.getByRole('button', { name: '生成方案' })).toHaveProperty('disabled', true)
    expect(screen.getByRole('status').textContent).toBe(zh['scheme.generate.disabled'])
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
})

describe('the page helpers', () => {
  /** A template the shipped library does not hold, for the states one entry cannot reach. */
  const SYNTHETIC: SchemeTemplateEntry = {
    id: 'synthetic/one',
    level1: 'synthetic',
    level2: '新分组',
    relativePath: 'synthetic/one.docx',
    fileName: 'one.docx',
    sha256: '0'.repeat(64),
    bytes: 1,
    curlyVars: [],
    userMarkers: [],
    aiMarkers: [],
  }

  it('groups a library in first-occurrence order of its top-level directories', () => {
    const second: SchemeTemplateEntry = { ...SYNTHETIC, id: 'other/two', level1: 'other', level2: null }

    expect(schemeGroups([SYNTHETIC, second, { ...SYNTHETIC, id: 'synthetic/two' }]).map(group => [
      group.level1,
      group.templates.map(template => template.id),
    ])).toEqual([
      ['synthetic', ['synthetic/one', 'synthetic/two']],
      ['other', ['other/two']],
    ])
    expect(schemeGroups([])).toEqual([])
  })

  it('filters on the relative path as well as the file name', () => {
    const library = [SYNTHETIC, { ...SYNTHETIC, id: 'other/two', relativePath: 'other/two.docx', fileName: 'two.docx' }]

    expect(filterTemplates(library, '')).toHaveLength(2)
    expect(filterTemplates(library, '  ONE.docx  ').map(template => template.id)).toEqual(['synthetic/one'])
    expect(filterTemplates(library, 'OTHER/').map(template => template.id)).toEqual(['other/two'])
    expect(filterTemplates(library, 'nothing matches this')).toEqual([])
  })

  it('starts every editable marker of a template empty, and holds none without one', () => {
    expect(emptyMarkerValues(FULLY_MARKED)).toEqual(Object.fromEntries([
      ...FULLY_MARKED.curlyVars, ...FULLY_MARKED.userMarkers,
    ].map(marker => [marker, ''])))
    expect(emptyMarkerValues({ ...FULLY_MARKED, curlyVars: [], userMarkers: [] })).toEqual({})
    expect(emptyMarkerValues(undefined)).toEqual({})
  })

  it('names a sub-group it knows and states the raw directory otherwise', () => {
    expect(level2Label('肿瘤', enSeat)).toBe('Tumour')
    expect(level2Label('非肿瘤', zhSeat)).toBe('非肿瘤')
    // A library an author filed under a new sub-directory stays readable.
    expect(level2Label(SYNTHETIC.level2 as string, enSeat)).toBe('新分组')
  })
})
