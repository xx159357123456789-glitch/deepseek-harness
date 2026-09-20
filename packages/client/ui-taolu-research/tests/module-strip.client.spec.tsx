// @vitest-environment jsdom
/**
 * The right pane's module strip as a user sees it: one label per module the
 * composition can open, in registry order, with the showing page marked
 * current and a click opening that module's page.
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
  bibliometrics: () => {},
  'scheme-design': () => {},
  geo: () => {},
  'cohort-dictionary': () => {},
}

describe('ModuleStrip', () => {
  it('renders one label per module with an opener, in registry order', () => {
    render(<ModuleStrip activeId="gbd" openers={allOpeners} t={enSeat} />)

    const labels = ['GBD Database', 'Scheme answers', 'Bibliometrics', 'Scheme design', 'GEO data', 'Cohort dictionaries']
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(labels.length)
    for (const [index, label] of labels.entries()) {
      expect(buttons[index]?.textContent).toBe(label)
    }
  })

  it('marks the showing page current and the others not', () => {
    render(<ModuleStrip activeId="bibliometrics" openers={allOpeners} t={zhSeat} />)

    const current = screen.getByRole('button', { name: '文献计量' })
    expect(current.getAttribute('aria-current')).toBe('true')
    for (const name of ['GBD 数据库', '方案答疑', '方案设计', 'GEO 数据', '队列变量字典']) {
      expect(screen.getByRole('button', { name }).getAttribute('aria-current')).toBeNull()
    }
  })

  it('opens the clicked module page through its own verb', () => {
    const openers: ModuleStripProps['openers'] = {
      gbd: vi.fn(),
      qa: vi.fn(),
      bibliometrics: vi.fn(),
      'scheme-design': vi.fn(),
      geo: vi.fn(),
      'cohort-dictionary': vi.fn(),
    }
    render(<ModuleStrip activeId="gbd" openers={openers} t={enSeat} />)

    fireEvent.click(screen.getByRole('button', { name: 'Bibliometrics' }))
    expect(openers.bibliometrics).toHaveBeenCalledExactlyOnceWith()
    expect(openers.gbd).not.toHaveBeenCalled()
  })

  it('gives no label to a module without an opener', () => {
    const openers: Partial<Record<TaoluModuleId, () => void>> = { gbd: () => {}, qa: () => {} }
    render(<ModuleStrip activeId="gbd" openers={openers} t={enSeat} />)

    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Bibliometrics' })).toBeNull()
  })

  it('names the strip in both dictionaries', () => {
    expect(zh['strip.aria']).toBe('研究模块页面切换')
    expect(en['strip.aria']).toBe('Research module pages')
  })
})
