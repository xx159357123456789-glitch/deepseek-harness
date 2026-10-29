// @vitest-environment jsdom
/**
 * The right pane's module strip as a user sees it: a group bar over the module
 * labels, where the selected group's modules are the labels shown, the showing
 * page is marked current, and a click opens that module's page.
 *
 * Props are fed directly — no render machinery — so each case is one piece of
 * real behavior. Which modules appear is a property of the openers the seat
 * declares, so a module without an opener gets no label at all.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { ModuleStrip, type ModuleStripProps } from '../src/client/ModuleStrip.tsx'
import { en, zh } from '../src/client/locales.ts'
import type { TaoluModuleId } from '../src/client/modules.ts'

afterEach(cleanup)

/**
 * The real locale runtime bound to this package's namespace, so the copy under
 * test is the shipped dictionary.
 * @param dict - the dictionary to install as the active locale.
 * @returns the namespace-bound translate function.
 */
function seat(dict: Record<string, string>): ModuleStripProps['t'] {
  const ctx = new Context()
  const locale = new LocaleRuntime(ctx)
  locale.register('taoluResearch', 'en', dict)
  return locale.bind('taoluResearch') as ModuleStripProps['t']
}

const enSeat = seat(en)
const zhSeat = seat(zh)

/** Open verbs for every page-owning module, as the pane seat declares them. */
const allOpeners: ModuleStripProps['openers'] = {
  gbd: () => {},
  qa: () => {},
  phenotype: () => {},
  bibliometrics: () => {},
  'scheme-design': () => {},
  geo: () => {},
  mimic: () => {},
  faers: () => {},
  'cohort-dictionary': () => {},
  nhanes: () => {},
  mr: () => {},
  'network-pharmacology': () => {},
}

describe('ModuleStrip', () => {
  it('renders the four group buttons, the first group current by default', () => {
    render(<ModuleStrip activeId="gbd" openers={allOpeners} t={enSeat} />)

    const groups = ['Clinical', 'Omics', 'Scheme', 'Other']
    expect(screen.getByRole('button', { name: 'Clinical' }).getAttribute('aria-current')).toBe('true')
    for (const name of ['Omics', 'Scheme', 'Other']) {
      expect(screen.getByRole('button', { name }).getAttribute('aria-current')).toBeNull()
    }
    expect(groups).toHaveLength(4)
  })

  it('shows only the selected group\'s modules, the clinical five by default', () => {
    render(<ModuleStrip activeId="gbd" openers={allOpeners} t={enSeat} />)

    const labels = ['GBD Database', 'MIMIC feasibility', 'FAERS signals', 'Cohort dictionaries', 'NHANES dictionary']
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(4 + labels.length)
    for (const [index, label] of labels.entries()) {
      expect(buttons[4 + index]?.textContent).toBe(label)
    }
    for (const name of ['Scheme answers', 'Phenotype recommendation', 'Bibliometrics', 'Scheme design', 'GEO data']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
  })

  it('shows the scheme group\'s modules — answers, phenotype, design — when selected', () => {
    render(<ModuleStrip activeId="qa" openers={allOpeners} t={enSeat} />)

    fireEvent.click(screen.getByRole('button', { name: 'Scheme' }))
    const labels = ['Scheme answers', 'Phenotype recommendation', 'Scheme design']
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(4 + labels.length)
    for (const [index, label] of labels.entries()) {
      expect(buttons[4 + index]?.textContent).toBe(label)
    }
  })

  it('marks the showing page current and the others not', () => {
    render(<ModuleStrip activeId="bibliometrics" openers={allOpeners} t={zhSeat} />)
    fireEvent.click(screen.getByRole('button', { name: '其他' }))

    const current = screen.getByRole('button', { name: '文献计量' })
    expect(current.getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('button', { name: '临床' }).getAttribute('aria-current')).toBeNull()
  })

  it('opens the clicked module page through its own verb', () => {
    const openers: ModuleStripProps['openers'] = {
      gbd: vi.fn(),
      qa: vi.fn(),
      bibliometrics: vi.fn(),
      'scheme-design': vi.fn(),
      geo: vi.fn(),
      'cohort-dictionary': vi.fn(),
      nhanes: vi.fn(),
    }
    render(<ModuleStrip activeId="gbd" openers={openers} t={enSeat} />)
    fireEvent.click(screen.getByRole('button', { name: 'Other' }))

    fireEvent.click(screen.getByRole('button', { name: 'Bibliometrics' }))
    expect(openers.bibliometrics).toHaveBeenCalledExactlyOnceWith()
    expect(openers.gbd).not.toHaveBeenCalled()
  })

  it('gives no label to a module without an opener, in any group', () => {
    const openers: Partial<Record<TaoluModuleId, () => void>> = { gbd: () => {}, qa: () => {} }
    render(<ModuleStrip activeId="gbd" openers={openers} t={enSeat} />)

    expect(screen.getAllByRole('button')).toHaveLength(4 + 1)
    expect(screen.queryByRole('button', { name: 'Scheme answers' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Scheme' }))
    expect(screen.getAllByRole('button')).toHaveLength(4 + 1)
    expect(screen.queryByRole('button', { name: 'GBD Database' })).toBeNull()
  })

  it('follows the showing page\'s group instead of resetting to the first group', () => {
    // The MR page is showing: the group bar must light Omics, never snap back
    // to Clinical, and the module row shows that group's modules (user report
    // 2026-09-25: opening another group's module snapped the bar back).
    render(<ModuleStrip activeId="mr" openers={allOpeners} t={enSeat} />)

    expect(screen.getByRole('button', { name: 'Omics' }).getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('button', { name: 'Clinical' }).getAttribute('aria-current')).toBeNull()
    expect(screen.getByRole('button', { name: 'Mendelian randomization' })).toBeTruthy()
  })

  it('refollows the showing page after a manual browse to another group', () => {
    const { rerender } = render(<ModuleStrip activeId="gbd" openers={allOpeners} t={enSeat} />)

    // Browse Scheme without opening anything: the bar shows the browsed group.
    fireEvent.click(screen.getByRole('button', { name: 'Scheme' }))
    expect(screen.getByRole('button', { name: 'Scheme' }).getAttribute('aria-current')).toBe('true')

    // The showing page changes to MR (its pane mounted): the bar follows it.
    rerender(<ModuleStrip activeId="mr" openers={allOpeners} t={enSeat} />)
    expect(screen.getByRole('button', { name: 'Omics' }).getAttribute('aria-current')).toBe('true')
    expect(screen.getByRole('button', { name: 'Scheme' }).getAttribute('aria-current')).toBeNull()
  })

  it('names the strip and the group bar in both dictionaries', () => {
    expect(zh['strip.aria']).toBe('研究模块页面切换')
    expect(en['strip.aria']).toBe('Research module pages')
    expect(zh['strip.groups.aria']).toBe('研究方向')
    expect(en['strip.groups.aria']).toBe('Research directions')
  })
})
