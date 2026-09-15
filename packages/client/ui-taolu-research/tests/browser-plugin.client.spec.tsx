// @vitest-environment jsdom
/**
 * The workbench's browser registration on the real slot registry: what `apply`
 * contributes, how the footer entry reaches the right column, and that disposal
 * leaves nothing behind.
 *
 * The bench mounts this package through the shared client test runtime, with the
 * right column's two services stubbed — this package owns no part of that column,
 * so stubbing its services is the only substitution.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { SidebarRightTabDefinition, SidebarRightTabInjected } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { apply, inject } from '../src/client/index.ts'
import { provideEntryDependencies } from './entry-dependencies.client.ts'
import { GBD_TOOL_NAME, GbdToolRow } from '../src/client/GbdToolRow.tsx'
import { LIT_TOOL_NAME, LitToolRow } from '../src/client/LitToolRow.tsx'
import { LitResearchPanel } from '../src/client/LitWorkspace.tsx'
import { QA_TOOL_NAMES, QaToolRow } from '../src/client/QaToolRow.tsx'
import { QaResearchPanel } from '../src/client/QaWorkspace.tsx'
import { TaoluResearchPanel } from '../src/client/TaoluResearchPanel.tsx'
import { TAOLU_LIT_KIND, TAOLU_QA_KIND, TAOLU_RESEARCH_KIND } from '../src/client/modules.ts'

const PACKAGE_ID = '@deepseek-ai/dsh-client-ui-taolu-research'
const QA_PACKAGE_ID = '@deepseek-ai/dsh-client-ui-taolu-research-qa'
const LIT_PACKAGE_ID = '@deepseek-ai/dsh-client-ui-taolu-research-lit'
const runtimes = new Set<SlotTestRuntime>()

/**
 * The tab seat's inject face needs the slot owner's tab-information hook factory,
 * which that package does not export. This suite never renders the body, so the
 * declaration carries a placeholder of the declared shape.
 */
const tabInfo = (() => () => ({})) as unknown as SidebarRightTabInjected['hooks']['tabInfo']

afterEach(async () => {
  try {
    for (const runtime of runtimes) await runtime.dispose()
  } finally {
    runtimes.clear()
    cleanup()
  }
})

/**
 * Boot this package's browser half on a real slot registry, with the right
 * column's registry and navigation face stubbed.
 * @returns the bench handles each assertion reads.
 */
async function bench() {
  const runtime = await SlotTestRuntime.create()
  runtimes.add(runtime)
  const locale = new LocaleRuntime(runtime.ctx)
  locale.setLocale('en')
  const definitions: SidebarRightTabDefinition[] = []
  const disposed: string[] = []
  const openTab = vi.fn()
  await runtime.mount({
    inject: ['slots'],
    apply(ctx) {
      ctx.provide('locale', locale)
      ctx.slots.installLocale(locale)
      ctx.provide('sidebarRightTabs', {
        register: (definition: SidebarRightTabDefinition) => {
          definitions.push(definition)
          return () => { disposed.push(definition.id) }
        },
      } as never)
      ctx.provide('sidebarRight', { openTab } as never)
      // The entry step's boundaries: the Workspace UI's navigation verbs and the
      // AgentPresets Remote namespace. This suite never drives them; the entry
      // step's own behavior is covered in `entry-step.client.spec.tsx`.
      provideEntryDependencies(ctx)
    },
  })
  // The sidebar shell's own declaration, reduced to the seats this package fills,
  // plus the Tool layer's keyed atomic-view slot the tool rows register into.
  await runtime.declare({
    'sidebar.settings': { kind: 'single', scope: 'root' },
    'sidebar.footer.action': { kind: 'list', scope: 'root' },
    'sidebar.right.pane.tab': {
      kind: 'keyed',
      scope: 'session',
      inject: { hooks: { tabInfo } } as never,
    },
    'tool.call.toolview': { kind: 'keyed', scope: 'session' },
  } as never)
  const fiber = await runtime.mount({ inject: [...inject], apply })
  return { runtime, definitions, disposed, openTab, fiber }
}

describe('apply', () => {
  it('declares only the services it binds', () => {
    // A mirror of the declaration, not evidence about it: this literal and the
    // one in `src/client/index.ts` are edited together, so it reads the same
    // whether or not a needed name is present — it was green through the whole
    // period in which the browser blocked every entry for want of `'remote'`.
    // What actually holds the declaration to the body's reads is
    // `inject-declaration.client.spec.ts`; this case only keeps the literal
    // honest about the declaration's shape.
    expect(inject).toEqual([
      'slots', 'locale', 'sidebarRightTabs', 'sidebarRight',
      'uiWorkspace', 'sessions', 'workspaces', 'remote', 'remote.agentPresets',
    ])
  })

  it('registers every page type as a builtin page without a guide entry, and only one default', async () => {
    const b = await bench()

    expect(b.definitions.map(definition => definition.id)).toEqual([PACKAGE_ID, QA_PACKAGE_ID, LIT_PACKAGE_ID])
    const [gbd, qa, lit] = b.definitions as [SidebarRightTabDefinition, SidebarRightTabDefinition, SidebarRightTabDefinition]
    expect(gbd.id).toBe(PACKAGE_ID)
    expect(gbd.kind).toBe(TAOLU_RESEARCH_KIND)
    expect(gbd.priority).toBe('builtin')
    // A page type claims no address and offers no guide box.
    expect(gbd.patterns).toBeUndefined()
    expect(gbd.guide).toBeUndefined()
    expect(gbd.defaultPage).toBe(true)
    expect(gbd.title('sidebar://page/taolu-research')).toBe('Research module workspace')

    expect(qa.id).toBe(QA_PACKAGE_ID)
    expect(qa.kind).toBe(TAOLU_QA_KIND)
    expect(qa.priority).toBe('builtin')
    expect(qa.patterns).toBeUndefined()
    expect(qa.guide).toBeUndefined()
    // Exactly one type declares the default page, so which page an emptied pane
    // falls back to is not a registration-order fact.
    expect(qa.defaultPage).toBe(false)
    expect(qa.title('sidebar://page/taolu-qa')).toBe('Scheme answers')

    expect(lit.id).toBe(LIT_PACKAGE_ID)
    expect(lit.kind).toBe(TAOLU_LIT_KIND)
    expect(lit.priority).toBe('builtin')
    expect(lit.patterns).toBeUndefined()
    expect(lit.guide).toBeUndefined()
    expect(lit.defaultPage).toBe(false)
    expect(lit.title('sidebar://page/taolu-lit')).toBe('Bibliometrics')

    await b.fiber.dispose()
    // Disposal unwinds the effects in reverse registration order.
    expect(b.disposed).toEqual([LIT_PACKAGE_ID, QA_PACKAGE_ID, PACKAGE_ID])
    b.definitions.length = 0
  })

  it('contributes the navigator, every page body, and every tool row', async () => {
    const b = await bench()

    const footer = b.runtime.slots.entries('sidebar.footer.action')
    expect(footer).toHaveLength(1)
    expect(footer[0]!.options.id).toBe(TAOLU_RESEARCH_KIND)
    expect(footer[0]!.locale).toBe('taoluResearch')

    const body = b.runtime.slots.entries('sidebar.right.pane.tab')
    expect(body).toHaveLength(3)
    const gbdBody = body.find(entry => entry.options.key === PACKAGE_ID)
    const qaBody = body.find(entry => entry.options.key === QA_PACKAGE_ID)
    const litBody = body.find(entry => entry.options.key === LIT_PACKAGE_ID)
    expect(gbdBody?.component).toBe(TaoluResearchPanel)
    expect(qaBody?.component).toBe(QaResearchPanel)
    expect(litBody?.component).toBe(LitResearchPanel)
    expect(body.map(entry => entry.locale)).toEqual(['taoluResearch', 'taoluResearch', 'taoluResearch'])

    await b.fiber.dispose()
    await b.runtime.flush()
    expect(b.runtime.slots.entries('sidebar.footer.action')).toHaveLength(0)
    expect(b.runtime.slots.entries('sidebar.right.pane.tab')).toHaveLength(0)
  })

  it('owns the GBD wire name, the literature wire name, and every scheme-answer wire name', async () => {
    const b = await bench()

    const rows = b.runtime.slots.entries('tool.call.toolview')
    expect(rows).toHaveLength(2 + QA_TOOL_NAMES.length)
    const gbd = rows.find(entry => entry.options.key === GBD_TOOL_NAME)
    expect(gbd?.component).toBe(GbdToolRow)
    const lit = rows.find(entry => entry.options.key === LIT_TOOL_NAME)
    expect(lit?.component).toBe(LitToolRow)
    expect(lit?.locale).toBe('taoluResearch')
    for (const name of QA_TOOL_NAMES) {
      const row = rows.find(entry => entry.options.key === name)
      expect(row?.component).toBe(QaToolRow)
      expect(row?.locale).toBe('taoluResearch')
    }

    await b.fiber.dispose()
    await b.runtime.flush()
    expect(b.runtime.slots.entries('tool.call.toolview')).toHaveLength(0)
  })

  it('opens the page kind each navigator verb names', async () => {
    const b = await bench()

    const factory = b.runtime.slots.entries('sidebar.footer.action')[0]!.inject as (
      () => { onOpenGbd: () => void; onOpenQa: () => void; onOpenLit: () => void }
    )
    const verbs = factory()
    verbs.onOpenGbd()
    expect(b.openTab).toHaveBeenCalledExactlyOnceWith(TAOLU_RESEARCH_KIND)
    verbs.onOpenQa()
    expect(b.openTab).toHaveBeenLastCalledWith(TAOLU_QA_KIND)
    verbs.onOpenLit()
    expect(b.openTab).toHaveBeenLastCalledWith(TAOLU_LIT_KIND)

    await b.fiber.dispose()
  })

  it('binds the dictionary it registered to the locale service', async () => {
    const b = await bench()

    expect(b.runtime.ctx.locale.bind('taoluResearch')('page.aria')).toBe('Research module workspace')
    expect(b.runtime.ctx.locale.bind('taoluResearch')('qa.title')).toBe('Scheme answers')
    expect(b.runtime.ctx.locale.bind('taoluResearch')('lit.title')).toBe('Bibliometrics')

    await b.fiber.dispose()
  })
})
