// @vitest-environment jsdom
/**
 * The workbench's browser registration on the real slot registry: what `apply`
 * contributes, how the composer's module chip reaches the right column, and that
 * disposal leaves nothing behind.
 *
 * The bench mounts this package through the shared client test runtime, with the
 * right column's two services stubbed — this package owns no part of that column,
 * so stubbing its services is the only substitution.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { TAOLU_LIT_TOOL_NAME } from '@deepseek-ai/dsh-tool-literature/src/constants.ts'
import type { SidebarRightTabDefinition, SidebarRightTabInjected } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { apply, inject } from '../src/client/index.ts'
import { provideEntryDependencies } from './entry-dependencies.client.ts'
import { GBD_TOOL_NAME, GbdToolRow } from '../src/client/GbdToolRow.tsx'
import { GEO_DATASET_TOOL_NAME } from '../src/client/geo-view.ts'
import { LIT_TOOL_ROW_NAMES, LitToolRow } from '../src/client/LitToolRow.tsx'
import { ModuleNavigator } from '../src/client/ModuleNavigator.tsx'
import { QA_TOOL_NAMES, QaToolRow } from '../src/client/QaToolRow.tsx'
import {
  TAOLU_COHORT_KIND, TAOLU_FAERS_KIND, TAOLU_GEO_KIND, TAOLU_LIT_KIND, TAOLU_MIMIC_KIND, TAOLU_MR_KIND,
  TAOLU_NETWORK_PHARMACOLOGY_KIND, TAOLU_NHANES_KIND, TAOLU_PHENOTYPE_KIND, TAOLU_QA_KIND, TAOLU_RESEARCH_KIND,
  TAOLU_SCHEME_KIND,
} from '../src/client/modules.ts'

const PACKAGE_ID = '@deepseek-ai/dsh-client-ui-taolu-research'
const QA_PACKAGE_ID = '@deepseek-ai/dsh-client-ui-taolu-research-qa'
const PHENOTYPE_PACKAGE_ID = '@deepseek-ai/dsh-client-ui-taolu-research-phenotype'
const LIT_PACKAGE_ID = '@deepseek-ai/dsh-client-ui-taolu-research-lit'
const SCHEME_PACKAGE_ID = '@deepseek-ai/dsh-client-ui-taolu-research-scheme'
const GEO_PACKAGE_ID = '@deepseek-ai/dsh-client-ui-taolu-research-geo'
const COHORT_PACKAGE_ID = '@deepseek-ai/dsh-client-ui-taolu-research-cohort-dictionary'
const NHANES_PACKAGE_ID = '@deepseek-ai/dsh-client-ui-taolu-research-nhanes-dictionary'
const MIMIC_PACKAGE_ID = '@deepseek-ai/dsh-client-ui-taolu-research-mimic'
const FAERS_PACKAGE_ID = '@deepseek-ai/dsh-client-ui-taolu-research-faers'
const MR_PACKAGE_ID = '@deepseek-ai/dsh-client-ui-taolu-research-mr'
const NETPHARM_PACKAGE_ID = '@deepseek-ai/dsh-client-ui-taolu-research-network-pharmacology'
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
    // The Conversation shell's composer tool row, where the module chip lives.
    'conversation.input.left': { kind: 'list', scope: 'session' },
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
      'uiWorkspace', 'sessions', 'workspaces', 'remote', 'remote.directoryPicker', 'remote.agentPresets',
    ])
  })

  it('registers every page type as a builtin page without a guide entry, and only one default', async () => {
    const b = await bench()

    expect(b.definitions.map(definition => definition.id))
      .toEqual([
        PACKAGE_ID, QA_PACKAGE_ID, PHENOTYPE_PACKAGE_ID, LIT_PACKAGE_ID, SCHEME_PACKAGE_ID, GEO_PACKAGE_ID,
        COHORT_PACKAGE_ID, NHANES_PACKAGE_ID, MIMIC_PACKAGE_ID, FAERS_PACKAGE_ID, MR_PACKAGE_ID, NETPHARM_PACKAGE_ID,
      ])
    const [gbd, qa, phenotype, lit, scheme, geo, cohort, nhanes, mimic, faers, mr, netpharm] = b.definitions as [
      SidebarRightTabDefinition, SidebarRightTabDefinition, SidebarRightTabDefinition, SidebarRightTabDefinition,
      SidebarRightTabDefinition, SidebarRightTabDefinition, SidebarRightTabDefinition, SidebarRightTabDefinition,
      SidebarRightTabDefinition, SidebarRightTabDefinition, SidebarRightTabDefinition, SidebarRightTabDefinition,
    ]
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

    expect(phenotype.id).toBe(PHENOTYPE_PACKAGE_ID)
    expect(phenotype.kind).toBe(TAOLU_PHENOTYPE_KIND)
    expect(phenotype.priority).toBe('builtin')
    expect(phenotype.patterns).toBeUndefined()
    expect(phenotype.guide).toBeUndefined()
    expect(phenotype.defaultPage).toBe(false)
    expect(phenotype.title('sidebar://page/taolu-phenotype')).toBe('Phenotype recommendation')

    expect(lit.id).toBe(LIT_PACKAGE_ID)
    expect(lit.kind).toBe(TAOLU_LIT_KIND)
    expect(lit.priority).toBe('builtin')
    expect(lit.patterns).toBeUndefined()
    expect(lit.guide).toBeUndefined()
    expect(lit.defaultPage).toBe(false)
    expect(lit.title('sidebar://page/taolu-lit')).toBe('Bibliometrics')

    expect(scheme.id).toBe(SCHEME_PACKAGE_ID)
    expect(scheme.kind).toBe(TAOLU_SCHEME_KIND)
    expect(scheme.priority).toBe('builtin')
    expect(scheme.patterns).toBeUndefined()
    expect(scheme.guide).toBeUndefined()
    expect(scheme.defaultPage).toBe(false)
    expect(scheme.title('sidebar://page/taolu-scheme')).toBe('Scheme design')

    expect(geo.id).toBe(GEO_PACKAGE_ID)
    expect(geo.kind).toBe(TAOLU_GEO_KIND)
    expect(geo.priority).toBe('builtin')
    expect(geo.patterns).toBeUndefined()
    expect(geo.guide).toBeUndefined()
    expect(geo.defaultPage).toBe(false)
    expect(geo.title('sidebar://page/taolu-geo')).toBe('GEO data check')

    expect(cohort.id).toBe(COHORT_PACKAGE_ID)
    expect(cohort.kind).toBe(TAOLU_COHORT_KIND)
    expect(cohort.priority).toBe('builtin')
    expect(cohort.patterns).toBeUndefined()
    expect(cohort.guide).toBeUndefined()
    expect(cohort.defaultPage).toBe(false)
    expect(cohort.title('sidebar://page/taolu-cohort')).toBe('Cohort dictionaries')

    expect(nhanes.id).toBe(NHANES_PACKAGE_ID)
    expect(nhanes.kind).toBe(TAOLU_NHANES_KIND)
    expect(nhanes.priority).toBe('builtin')
    expect(nhanes.patterns).toBeUndefined()
    expect(nhanes.guide).toBeUndefined()
    expect(nhanes.defaultPage).toBe(false)
    expect(nhanes.title('sidebar://page/taolu-nhanes')).toBe('NHANES dictionary')

    expect(mimic.id).toBe(MIMIC_PACKAGE_ID)
    expect(mimic.kind).toBe(TAOLU_MIMIC_KIND)
    expect(mimic.priority).toBe('builtin')
    expect(mimic.patterns).toBeUndefined()
    expect(mimic.guide).toBeUndefined()
    expect(mimic.defaultPage).toBe(false)
    expect(mimic.title('sidebar://page/taolu-mimic')).toBe('MIMIC feasibility')

    expect(faers.id).toBe(FAERS_PACKAGE_ID)
    expect(faers.kind).toBe(TAOLU_FAERS_KIND)
    expect(faers.priority).toBe('builtin')
    expect(faers.patterns).toBeUndefined()
    expect(faers.guide).toBeUndefined()
    expect(faers.defaultPage).toBe(false)
    expect(faers.title('sidebar://page/taolu-faers')).toBe('FAERS signal precheck')

    expect(mr.id).toBe(MR_PACKAGE_ID)
    expect(mr.kind).toBe(TAOLU_MR_KIND)
    expect(mr.priority).toBe('builtin')
    expect(mr.patterns).toBeUndefined()
    expect(mr.guide).toBeUndefined()
    expect(mr.defaultPage).toBe(false)
    expect(mr.title('sidebar://page/taolu-mr')).toBe('Mendelian randomization')

    expect(netpharm.id).toBe(NETPHARM_PACKAGE_ID)
    expect(netpharm.kind).toBe(TAOLU_NETWORK_PHARMACOLOGY_KIND)
    expect(netpharm.priority).toBe('builtin')
    expect(netpharm.patterns).toBeUndefined()
    expect(netpharm.guide).toBeUndefined()
    expect(netpharm.defaultPage).toBe(false)
    expect(netpharm.title('sidebar://page/taolu-network-pharmacology')).toBe('Network-pharmacology precheck')

    await b.fiber.dispose()
    // Disposal unwinds the effects in reverse registration order.
    expect(b.disposed)
      .toEqual([
        NETPHARM_PACKAGE_ID, MR_PACKAGE_ID, FAERS_PACKAGE_ID, MIMIC_PACKAGE_ID, NHANES_PACKAGE_ID, COHORT_PACKAGE_ID,
        GEO_PACKAGE_ID, SCHEME_PACKAGE_ID, LIT_PACKAGE_ID, PHENOTYPE_PACKAGE_ID, QA_PACKAGE_ID, PACKAGE_ID,
      ])
    b.definitions.length = 0
  })

  it('contributes the module chip, every page body, and every tool row', async () => {
    const b = await bench()

    const body = b.runtime.slots.entries('sidebar.right.pane.tab')
    expect(body).toHaveLength(12)
    // Each body is the strip wrapper around that page's own workspace: the
    // strip is the pane's persistent module entry, and the wrapped component
    // names the page it presents in its registration order. The slot stores the
    // component opaquely, so the function's own name is read through a narrow
    // local view rather than the slot's structural type.
    for (const entry of body) {
      const component = entry.component as { name?: string } | undefined
      expect(component?.name).toBe('StripPane')
    }
    expect(body.map(entry => entry.options.key)).toEqual([
      PACKAGE_ID, QA_PACKAGE_ID, PHENOTYPE_PACKAGE_ID, LIT_PACKAGE_ID, SCHEME_PACKAGE_ID, GEO_PACKAGE_ID,
      COHORT_PACKAGE_ID, NHANES_PACKAGE_ID, MIMIC_PACKAGE_ID, FAERS_PACKAGE_ID, MR_PACKAGE_ID, NETPHARM_PACKAGE_ID,
    ])
    expect(body.map(entry => entry.locale)).toEqual([
      'taoluResearch', 'taoluResearch', 'taoluResearch', 'taoluResearch', 'taoluResearch', 'taoluResearch',
      'taoluResearch', 'taoluResearch', 'taoluResearch', 'taoluResearch', 'taoluResearch', 'taoluResearch',
    ])

    await b.fiber.dispose()
    await b.runtime.flush()
    expect(b.runtime.slots.entries('sidebar.footer.action')).toHaveLength(0)
    expect(b.runtime.slots.entries('conversation.input.left')).toHaveLength(0)
    expect(b.runtime.slots.entries('sidebar.right.pane.tab')).toHaveLength(0)
  })

  it('occupies the composer tool row, not the sidebar foot', async () => {
    const b = await bench()

    // The sidebar foot keeps no module entry: the seat this package fills is the
    // compact control row at the left of the composer.
    expect(b.runtime.slots.entries('sidebar.footer.action')).toHaveLength(0)
    const chip = b.runtime.slots.entries('conversation.input.left')
    expect(chip).toHaveLength(1)
    expect(chip[0]!.component).toBe(ModuleNavigator)
    expect(chip[0]!.locale).toBe('taoluResearch')

    await b.fiber.dispose()
  })

  it('owns the GBD wire name, the three literature wire names, and every scheme-answer wire name', async () => {
    const b = await bench()

    const rows = b.runtime.slots.entries('tool.call.toolview')
    expect(rows).toHaveLength(1 + LIT_TOOL_ROW_NAMES.length + QA_TOOL_NAMES.length)
    const gbd = rows.find(entry => entry.options.key === GBD_TOOL_NAME)
    expect(gbd?.component).toBe(GbdToolRow)
    for (const name of LIT_TOOL_ROW_NAMES) {
      const lit = rows.find(entry => entry.options.key === name)
      expect(lit?.component).toBe(LitToolRow)
      expect(lit?.locale).toBe('taoluResearch')
    }
    // The single-tool name this package registered before the three-step flow
    // occupies no row: its calls render as the generic card.
    expect(rows.find(entry => entry.options.key === TAOLU_LIT_TOOL_NAME)).toBeUndefined()
    for (const name of QA_TOOL_NAMES) {
      const row = rows.find(entry => entry.options.key === name)
      expect(row?.component).toBe(QaToolRow)
      expect(row?.locale).toBe('taoluResearch')
    }

    await b.fiber.dispose()
    await b.runtime.flush()
    expect(b.runtime.slots.entries('tool.call.toolview')).toHaveLength(0)
  })

  it('registers no page and no row for the GEO dataset search', async () => {
    // The dataset search lives inside the existing GEO page: its tool row is
    // drawn by no seat, and the page and body tallies above are the whole
    // registration. This case is the place a second GEO page would fail.
    const b = await bench()

    expect(b.definitions.map(definition => definition.id)).toHaveLength(12)
    expect(b.definitions.filter(definition => definition.id === GEO_PACKAGE_ID)).toHaveLength(1)
    expect(b.definitions.some(definition => definition.id.includes('geo-dataset'))).toBe(false)
    expect(b.runtime.slots.entries('sidebar.right.pane.tab')).toHaveLength(12)
    expect(
      b.runtime.slots.entries('tool.call.toolview')
        .some(entry => entry.options.key === GEO_DATASET_TOOL_NAME),
    ).toBe(false)

    await b.fiber.dispose()
  })

  it('opens the page kind each navigator verb names', async () => {
    const b = await bench()

    const factory = b.runtime.slots.entries('conversation.input.left')[0]!.inject as (
      () => {
        onOpenGbd: () => void
        onOpenQa: () => void
        onOpenPhenotype: () => void
        onOpenLit: () => void
        onOpenScheme: () => void
        onOpenGeo: () => void
        onOpenCohortDictionary: () => void
        onOpenNhanes: () => void
        onOpenMimic: () => void
        onOpenFaers: () => void
        onOpenMr: () => void
        onOpenNetworkPharmacology: () => void
      }
    )
    const verbs = factory()
    verbs.onOpenGbd()
    expect(b.openTab).toHaveBeenCalledExactlyOnceWith(TAOLU_RESEARCH_KIND)
    verbs.onOpenQa()
    expect(b.openTab).toHaveBeenLastCalledWith(TAOLU_QA_KIND)
    verbs.onOpenPhenotype()
    expect(b.openTab).toHaveBeenLastCalledWith(TAOLU_PHENOTYPE_KIND)
    verbs.onOpenLit()
    expect(b.openTab).toHaveBeenLastCalledWith(TAOLU_LIT_KIND)
    verbs.onOpenScheme()
    expect(b.openTab).toHaveBeenLastCalledWith(TAOLU_SCHEME_KIND)
    verbs.onOpenGeo()
    expect(b.openTab).toHaveBeenLastCalledWith(TAOLU_GEO_KIND)
    verbs.onOpenCohortDictionary()
    expect(b.openTab).toHaveBeenLastCalledWith(TAOLU_COHORT_KIND)
    verbs.onOpenNhanes()
    expect(b.openTab).toHaveBeenLastCalledWith(TAOLU_NHANES_KIND)
    verbs.onOpenMimic()
    expect(b.openTab).toHaveBeenLastCalledWith(TAOLU_MIMIC_KIND)
    verbs.onOpenFaers()
    expect(b.openTab).toHaveBeenLastCalledWith(TAOLU_FAERS_KIND)
    verbs.onOpenMr()
    expect(b.openTab).toHaveBeenLastCalledWith(TAOLU_MR_KIND)
    verbs.onOpenNetworkPharmacology()
    expect(b.openTab).toHaveBeenLastCalledWith(TAOLU_NETWORK_PHARMACOLOGY_KIND)

    await b.fiber.dispose()
  })

  it('binds the dictionary it registered to the locale service', async () => {
    const b = await bench()

    expect(b.runtime.ctx.locale.bind('taoluResearch')('page.aria')).toBe('Research module workspace')
    expect(b.runtime.ctx.locale.bind('taoluResearch')('qa.title')).toBe('Scheme answers')
    expect(b.runtime.ctx.locale.bind('taoluResearch')('lit.title')).toBe('Bibliometrics')
    expect(b.runtime.ctx.locale.bind('taoluResearch')('scheme.title')).toBe('Scheme design')
    expect(b.runtime.ctx.locale.bind('taoluResearch')('geo.title')).toBe('GEO data check')
    expect(b.runtime.ctx.locale.bind('taoluResearch')('cohort.title')).toBe('Cohort dictionaries')
    expect(b.runtime.ctx.locale.bind('taoluResearch')('mimic.title')).toBe('MIMIC feasibility')
    expect(b.runtime.ctx.locale.bind('taoluResearch')('faers.title')).toBe('FAERS signal precheck')
    expect(b.runtime.ctx.locale.bind('taoluResearch')('mr.title')).toBe('Mendelian randomization')
    expect(b.runtime.ctx.locale.bind('taoluResearch')('netpharm.title')).toBe('Network-pharmacology precheck')

    await b.fiber.dispose()
  })
})
