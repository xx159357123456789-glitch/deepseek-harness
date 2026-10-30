// @vitest-environment jsdom
/**
 * The product brand occupants on the real slot registry: which cell each fills,
 * the rank that places them over the official occupants, the rendered product
 * name, and that disposal leaves nothing behind.
 *
 * The bench mounts this package through the shared client test runtime and
 * declares the three brand cells ui-sidebar and ui-conversation own. The
 * official-ranked occupant is a plain span, because the rank is what this suite
 * is about: no part of this package's rendering depends on who else is in the
 * cell.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup } from '@testing-library/react'
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { SidebarRightTabDefinition } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import { apply, inject } from '../src/client/index.ts'
import { BRAND_PRIORITY } from '../src/client/Brand.tsx'
import { provideEntryDependencies } from './entry-dependencies.client.ts'

const HERO_SEAT = 'conversation.hero.brand.mark'
const PRODUCT_NAME = 'SQTL'

/**
 * Every brand cell's entry list, in seat order.
 * @param runtime - the live bench runtime.
 * @returns one entry list per cell.
 */
function brandCells(runtime: SlotTestRuntime): readonly (readonly { options: { priority?: number } }[])[] {
  return [
    runtime.slots.entries('sidebar.brand.mark'),
    runtime.slots.entries('sidebar.brand.name'),
    runtime.slots.entries(HERO_SEAT),
  ]
}

/** The rank dsh-client-ui-brand-official installs its occupants at (the cell default). */
const OFFICIAL_PRIORITY = 0

const runtimes = new Set<SlotTestRuntime>()

afterEach(async () => {
  try {
    for (const runtime of runtimes) await runtime.dispose()
  } finally {
    runtimes.clear()
    cleanup()
  }
})

/**
 * Boot this package's browser half with the two right-column services stubbed
 * (this suite never renders that column), the three brand cells declared, and an
 * official-ranked occupant in each unless the caller opts out.
 * @param options - locale to serve, whether the incumbent occupants mount, and
 * whether the cells are declared only after this package has applied.
 * @returns the bench handles each assertion reads.
 */
async function bench(options: { locale?: 'zh' | 'en'; incumbent?: boolean; late?: boolean } = {}) {
  const runtime = await SlotTestRuntime.create()
  runtimes.add(runtime)
  const locale = new LocaleRuntime(runtime.ctx)
  locale.setLocale(options.locale ?? 'zh')
  await runtime.mount({
    inject: ['slots'],
    apply(ctx) {
      ctx.provide('locale', locale)
      ctx.slots.installLocale(locale)
      ctx.provide('sidebarRightTabs', { register: (_definition: SidebarRightTabDefinition) => () => {} } as never)
      ctx.provide('sidebarRight', { openTab: () => {} } as never)
      ctx.provide('layout', { selectPanel: () => {} } as never)
      provideEntryDependencies(ctx)
    },
  })
  const declareCells = () => runtime.declare({
    'sidebar.brand.mark': { kind: 'single', scope: 'root' },
    'sidebar.brand.name': { kind: 'single', scope: 'root' },
    'conversation.hero.brand.mark': { kind: 'single', scope: 'root' },
  } as never)
  if (options.late !== true) await declareCells()
  if (options.incumbent ?? true) {
    await runtime.mount({
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('sidebar.brand.mark', () => ctx.slots.register(
          { name: 'sidebar.brand.mark', priority: OFFICIAL_PRIORITY },
          () => <span data-incumbent="mark">incumbent mark</span>,
        ))
        ctx.slots.inject('sidebar.brand.name', () => ctx.slots.register(
          { name: 'sidebar.brand.name', priority: OFFICIAL_PRIORITY },
          () => <span data-incumbent="name">DeepSeek Harness</span>,
        ))
        ctx.slots.inject(HERO_SEAT, () => ctx.slots.register(
          { name: HERO_SEAT, priority: OFFICIAL_PRIORITY },
          () => <span data-incumbent="hero">incumbent hero mark</span>,
        ))
      },
    })
  }
  const fiber = await runtime.mount({ inject: [...inject], apply })
  if (options.late === true) await declareCells()
  await runtime.flush()
  return { runtime, fiber, locale }
}

describe('product brand occupants', () => {
  it('ranks the product below the official occupants, which is what wins a single cell', async () => {
    // Direction, not taste: a single cell renders its lowest rank, so a rank at
    // or above the official 0 loses the cell outright.
    expect(BRAND_PRIORITY).toBe(-1)

    const b = await bench()
    for (const entries of brandCells(b.runtime)) {
      expect(entries.map(entry => entry.options.priority)).toContain(BRAND_PRIORITY)
    }

    await b.fiber.dispose()
  })

  it('renders the product name and mark in both sidebar cells ahead of an incumbent', async () => {
    const b = await bench()

    const name = b.runtime.renderSlot('sidebar.brand.name', {})
    expect(name.view.getByText(PRODUCT_NAME)).toBeDefined()
    expect(name.container.querySelector('[data-incumbent]')).toBeNull()

    const mark = b.runtime.renderSlot('sidebar.brand.mark', { size: 24 })
    expect(mark.container.querySelector('svg')?.getAttribute('width')).toBe('24')
    expect(mark.container.querySelector('[data-incumbent]')).toBeNull()

    await b.fiber.dispose()
  })

  it('renders the hero mark at the hero size and forwards the host class', async () => {
    const b = await bench()

    const hero = b.runtime.renderSlot(HERO_SEAT, { size: 34, className: 'host-mark' })
    const mark = hero.container.querySelector('svg')
    expect(mark?.getAttribute('width')).toBe('34')
    expect(mark?.classList.contains('host-mark')).toBe(true)

    await b.fiber.dispose()
  })

  it('carries the product name unchanged in the English dictionary', async () => {
    const b = await bench({ locale: 'en', incumbent: false })

    expect(b.runtime.ctx.locale.bind('taoluResearch')('brand.name')).toBe(PRODUCT_NAME)
    expect(b.runtime.renderSlot('sidebar.brand.name', {}).view.getByText(PRODUCT_NAME)).toBeDefined()

    await b.fiber.dispose()
  })

  it('fills cells declared after apply and removes every occupant on teardown', async () => {
    const b = await bench({ incumbent: false, late: true })

    for (const entries of brandCells(b.runtime)) expect(entries).toHaveLength(1)

    await b.fiber.dispose()
    await b.runtime.flush()
    for (const entries of brandCells(b.runtime)) expect(entries).toHaveLength(0)
  })
})
