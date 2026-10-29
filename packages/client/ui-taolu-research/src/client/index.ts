/**
 * Browser half: the Taolu research workbench.
 *
 * These registrations, and the reason each exists:
 * - the composer tool row's chip is the module navigator — it selects which
 *   module the right panel shows and never starts anything;
 * - each page type's body is the right column's module workspace. The types are
 *   pages, not viewers, so they claim no address and `openTab` is the only way
 *   in; the GBD type alone declares `defaultPage`, so the column keeps opening on
 *   the GBD workbench; * - the sidebar's brand mark and name, and the blank-session hero's mark, carry
 *   the product identity over the shell's fallbacks and the official occupants;
 * - the `theme` service, when one is mounted, carries the product palette as an
 *   alias-token override layer (see `theme.ts`).
 *
 * Each page is registered in two stages, the public path unmodified: the type
 * into `ctx.sidebarRightTabs`, the body into the keyed `sidebar.right.pane.tab`
 * seat under the type definition's own `id`. The GBD type declares `defaultPage`,
 * so an emptied pane falls back to the workbench; no guide entry is contributed
 * for any type, because the guide is the column's second route into a page
 * and the navigator is the first. The pages that run something submit through
 * the Session standard kit's composer input, so this plugin needs no Remote,
 * provider, or HTTP edge for them; the scheme-design page joined them when its
 * generation link landed — its 生成方案 verb composes one session message and
 * its status block reads the `taoluScheme` projection.
 *
 * The sidebar foot's `sidebar.settings` seat initializes the presales preset
 * and provisions a workspace when needed, without a blocking mode picker.
 *
 * Two more contributions carry one research round's result. Each page body is
 * wrapped so the session's research history sits at the column's bottom, and the
 * keyed `conversation.chat.node` seat renders the aggregate card one Turn's own
 * research calls and the report it filed add up to. The history is derived from
 * the Chat target's own nodes, so the card and its history row are one value.
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SidebarRightTabDefinition } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
// Type-only: pull the locale plugin's, the conversation service's, and the
// sidebar shell's Context and SlotMap merges into this program.
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-theme/client'
// Type-only: the Workspace UI navigation service, the Controller snapshots its
// target pick reads, and the Remote namespaces the entry step calls.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { IWorkspaces } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { UiWorkspace } from '@deepseek-ai/dsh-client-ui-workspace/client'
// Type-only: the atomic Tool view contract this package's tool rows register into.
import type {} from '@deepseek-ai/dsh-client-ui-tool/client'
// Type-only: pulls the `taoluModules` SessionProjectionMap merge the navigator's
// key-addressed projection read resolves against.
import type {} from '@deepseek-ai/dsh-taolu-module-selection'
import { BRAND_PRIORITY, TaoluBrandMark, TaoluBrandName } from './Brand.tsx'
import type { EntryRootInjected } from './entry/contract.ts'
import { EntryRoot } from './entry/EntryRoot.tsx'
import { createEntryChoiceStore } from './entry/store.ts'
import { resolveEntryWorkspace } from './entry/workspace.ts'
import type { TaoluNavigatorInjected } from './faces.ts'
import { GBD_TOOL_NAME, GbdToolRow } from './GbdToolRow.tsx'
import { CohortResearchPanel } from './CohortWorkspace.tsx'
import { FaersResearchPanel } from './FaersWorkspace.tsx'
import { GeoResearchPanel } from './GeoWorkspace.tsx'
import { LIT_TOOL_ROW_NAMES, LitToolRow } from './LitToolRow.tsx'
import { LitResearchPanel } from './LitWorkspace.tsx'
import { MimicResearchPanel } from './MimicWorkspace.tsx'
import { ModuleNavigator } from './ModuleNavigator.tsx'
import { stripPane } from './ModuleStrip.tsx'
import { MrResearchPanel } from './MrWorkspace.tsx'
import { NhanesResearchPanel } from './NhanesWorkspace.tsx'
import { NetworkPharmacologyResearchPanel } from './NetworkPharmacologyWorkspace.tsx'
import { PhenotypeResearchPanel } from './PhenotypeWorkspace.tsx'
import { QA_TOOL_NAMES, QaToolRow } from './QaToolRow.tsx'
import { QaResearchPanel } from './QaWorkspace.tsx'
import { RESEARCH_CARD_KIND, researchCardDefinition } from './research-card.ts'
import { ResearchCardNodeView } from './ResearchCardNodeView.tsx'
import { withResearchHistory } from './ResearchHistoryView.tsx'
import { SchemeResearchPanel } from './SchemeWorkspace.tsx'
import { TaoluResearchPanel } from './TaoluResearchPanel.tsx'
import {
  TAOLU_COHORT_KIND, TAOLU_FAERS_KIND, TAOLU_GEO_KIND, TAOLU_LIT_KIND, TAOLU_MIMIC_KIND, TAOLU_MR_KIND,
  TAOLU_NETWORK_PHARMACOLOGY_KIND, TAOLU_NHANES_KIND, TAOLU_PHENOTYPE_KIND, TAOLU_QA_KIND, TAOLU_RESEARCH_KIND,
  TAOLU_SCHEME_KIND,
} from './modules.ts'
import { TAOLU_THEME_TOKENS, THEME_SOURCE } from './theme.ts'
import { en, zh } from './locales.ts'
import type {} from './locales.ts'

export type { TaoluModule, TaoluModuleAvailability, TaoluModuleId } from './modules.ts'
export type { TaoluResearchKey } from './locales.ts'
export type { TaoluStatusDetailKey } from './gbd-view.ts'
export type { ResearchCardChatData, ResearchCardRow, TaoluResearchLibrary } from './research-card.ts'
export type { ResearchHistoryEntry } from './research-history.ts'
export type { ResearchCardNodeViewProps } from './ResearchCardNodeView.tsx'
export type { ResearchHistoryViewProps, TaoluPaneBodyProps } from './ResearchHistoryView.tsx'
export type { QaReading, QaRunStatus, QaTypeCount, QaView } from './qa-view.ts'
export type { TaoluBrandMarkProps, TaoluBrandNameProps } from './Brand.tsx'
export type { ModuleNavigatorProps } from './ModuleNavigator.tsx'
export type { TaoluResearchPanelProps } from './TaoluResearchPanel.tsx'
export type { QaWorkspaceProps } from './QaWorkspace.tsx'
export type { QaResearchPanelProps } from './QaWorkspace.tsx'
export type { LitView } from './lit-view.ts'
export type { LitWorkspaceProps, LitResearchPanelProps } from './LitWorkspace.tsx'
export type { SchemeResearchPanelProps, SchemeWorkspaceProps } from './SchemeWorkspace.tsx'
export type {
  SchemeGenerationView, SchemeRequestInput, TaoluSchemeProjection, TaoluSchemeReport, TaoluSchemeResult,
} from './scheme-view.ts'
export type { TaoluNavigatorInjected } from './faces.ts'

/** This package's copy namespace. */
const NS = 'taoluResearch'

/**
 * Required browser services: the slot registry, copy, the right column's tab
 * registry and navigation face, and the entry step's Workspace navigation,
 * Workspace registration, Session selection, preset selection, and
 * default-Workspace provisioning. `remote` is a separate declaration from the
 * `remote.agentPresets` and `remote.directoryPicker` consumer faces because the
 * entry step reads the namespace through `ctx.remote`; the pages' projections,
 * Session liveness, and composer input all arrive through framework standard
 * seats, so no service edge exists for them.
 */
export const inject = [
  'slots', 'locale', 'sidebarRightTabs', 'sidebarRight',
  'uiWorkspace', 'sessions', 'workspaces', 'remote', 'remote.directoryPicker', 'remote.agentPresets',
]

/**
 * Client plugin body: register the dictionaries, the twelve page types, the
 * navigator, the page bodies, the tool rows, the brand, the palette, and the
 * entry step.
 * @param ctx - client root context carrying the registries and copy.
 */
export function apply(ctx: ClientContext): void {
  const t = ctx.locale.bind(NS)
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-taolu-research: dictionaries')
  const sessions = ctx.get('sessions') as ISessions
  const workspaces = ctx.get('workspaces') as IWorkspaces
  const uiWorkspace = ctx.get('uiWorkspace') as UiWorkspace

  /**
   * The navigator's injected face for one owning Session: one opener per page
   * kind, plus the module-scope command path.
   * @param sessionId - the Session the seat renders under.
   * @returns the verbs the chip and the pane strip read.
   */
  const navigatorInject = (sessionId: SessionId): TaoluNavigatorInjected => ({
    onOpenGbd: () => {
      ctx.sidebarRight.openTab(TAOLU_RESEARCH_KIND)
    },
    onOpenQa: () => {
      ctx.sidebarRight.openTab(TAOLU_QA_KIND)
    },
    onOpenPhenotype: () => {
      ctx.sidebarRight.openTab(TAOLU_PHENOTYPE_KIND)
    },
    onOpenLit: () => {
      ctx.sidebarRight.openTab(TAOLU_LIT_KIND)
    },
    onOpenScheme: () => {
      ctx.sidebarRight.openTab(TAOLU_SCHEME_KIND)
    },
    onOpenGeo: () => {
      ctx.sidebarRight.openTab(TAOLU_GEO_KIND)
    },
    onOpenCohortDictionary: () => {
      ctx.sidebarRight.openTab(TAOLU_COHORT_KIND)
    },
    onOpenNhanes: () => {
      ctx.sidebarRight.openTab(TAOLU_NHANES_KIND)
    },
    onOpenMimic: () => {
      ctx.sidebarRight.openTab(TAOLU_MIMIC_KIND)
    },
    onOpenFaers: () => {
      ctx.sidebarRight.openTab(TAOLU_FAERS_KIND)
    },
    onOpenMr: () => {
      ctx.sidebarRight.openTab(TAOLU_MR_KIND)
    },
    onOpenNetworkPharmacology: () => {
      ctx.sidebarRight.openTab(TAOLU_NETWORK_PHARMACOLOGY_KIND)
    },
    // The command path is the only client channel into the selection, and the
    // owning Session is resolved per call rather than captured: a binding the
    // Session list has not addressed yet (or has dropped) takes no command, and
    // the projection then stays as it was, so a refused submission is visible as
    // an unchanged selection rather than as a silent local echo.
    setModules: (line) => {
      void sessions.binding(sessionId)?.session.command(line)
    },
  })

  // Six page types of one navigator: the GBD workbench, which is the column's
  // default page, and the scheme-answer, bibliometrics, scheme-design, GEO
  // data, and cohort-dictionary workbenches beside it, with the NHANES
  // dictionary workbench among them. Each id is both the
  // type's identity and the key of that type's body below.
  const definition: SidebarRightTabDefinition = {
    id: '@deepseek-ai/dsh-client-ui-taolu-research',
    kind: TAOLU_RESEARCH_KIND,
    priority: 'builtin',
    // The workbench IS the right column's workspace: a pane opens on this page
    // rather than on the guide, and falls back to it when it would stand empty.
    defaultPage: true,
    // A thunk, read again per use, so a language change needs no re-registration.
    title: () => t('page.aria'),
  }
  const qaDefinition: SidebarRightTabDefinition = {
    id: '@deepseek-ai/dsh-client-ui-taolu-research-qa',
    kind: TAOLU_QA_KIND,
    priority: 'builtin',
    // Reached through the navigator's `openTab` alone: a second type declaring
    // the default page would make which one opens a registration-order fact.
    defaultPage: false,
    title: () => t('qa.title'),
  }
  const phenotypeDefinition: SidebarRightTabDefinition = {
    id: '@deepseek-ai/dsh-client-ui-taolu-research-phenotype',
    kind: TAOLU_PHENOTYPE_KIND,
    priority: 'builtin',
    // A page this workbench registers itself, like the scheme-design page: it
    // needs no Host capability, so a reader reaches it through the navigator's
    // `openTab` alone, and it must not claim the default page.
    defaultPage: false,
    title: () => t('phenotype.title'),
  }
  const litDefinition: SidebarRightTabDefinition = {
    id: '@deepseek-ai/dsh-client-ui-taolu-research-lit',
    kind: TAOLU_LIT_KIND,
    priority: 'builtin',
    defaultPage: false,
    title: () => t('lit.title'),
  }
  const schemeDefinition: SidebarRightTabDefinition = {
    id: '@deepseek-ai/dsh-client-ui-taolu-research-scheme',
    kind: TAOLU_SCHEME_KIND,
    priority: 'builtin',
    // A page this workbench registers itself: it needs no Host capability, so a
    // reader reaches it through the navigator's `openTab` alone.
    defaultPage: false,
    title: () => t('scheme.title'),
  }
  const geoDefinition: SidebarRightTabDefinition = {
    id: '@deepseek-ai/dsh-client-ui-taolu-research-geo',
    kind: TAOLU_GEO_KIND,
    priority: 'builtin',
    defaultPage: false,
    title: () => t('geo.title'),
  }
  const cohortDefinition: SidebarRightTabDefinition = {
    id: '@deepseek-ai/dsh-client-ui-taolu-research-cohort-dictionary',
    kind: TAOLU_COHORT_KIND,
    priority: 'builtin',
    defaultPage: false,
    title: () => t('cohort.title'),
  }
  const nhanesDefinition: SidebarRightTabDefinition = {
    id: '@deepseek-ai/dsh-client-ui-taolu-research-nhanes-dictionary',
    kind: TAOLU_NHANES_KIND,
    priority: 'builtin',
    defaultPage: false,
    title: () => t('nhanes.title'),
  }
  const mimicDefinition: SidebarRightTabDefinition = {
    id: '@deepseek-ai/dsh-client-ui-taolu-research-mimic',
    kind: TAOLU_MIMIC_KIND,
    priority: 'builtin',
    defaultPage: false,
    title: () => t('mimic.title'),
  }
  const faersDefinition: SidebarRightTabDefinition = {
    id: '@deepseek-ai/dsh-client-ui-taolu-research-faers',
    kind: TAOLU_FAERS_KIND,
    priority: 'builtin',
    defaultPage: false,
    title: () => t('faers.title'),
  }
  const mrDefinition: SidebarRightTabDefinition = {
    id: '@deepseek-ai/dsh-client-ui-taolu-research-mr',
    kind: TAOLU_MR_KIND,
    priority: 'builtin',
    defaultPage: false,
    title: () => t('mr.title'),
  }
  const netpharmDefinition: SidebarRightTabDefinition = {
    id: '@deepseek-ai/dsh-client-ui-taolu-research-network-pharmacology',
    kind: TAOLU_NETWORK_PHARMACOLOGY_KIND,
    priority: 'builtin',
    defaultPage: false,
    title: () => t('netpharm.title'),
  }
  ctx.effect(() => ctx.sidebarRightTabs.register(definition), 'ui-taolu-research: page type')
  ctx.effect(() => ctx.sidebarRightTabs.register(qaDefinition), 'ui-taolu-research: qa page type')
  ctx.effect(() => ctx.sidebarRightTabs.register(phenotypeDefinition), 'ui-taolu-research: phenotype page type')
  ctx.effect(() => ctx.sidebarRightTabs.register(litDefinition), 'ui-taolu-research: lit page type')
  ctx.effect(() => ctx.sidebarRightTabs.register(schemeDefinition), 'ui-taolu-research: scheme page type')
  ctx.effect(() => ctx.sidebarRightTabs.register(geoDefinition), 'ui-taolu-research: geo page type')
  ctx.effect(() => ctx.sidebarRightTabs.register(cohortDefinition), 'ui-taolu-research: cohort page type')
  ctx.effect(() => ctx.sidebarRightTabs.register(nhanesDefinition), 'ui-taolu-research: nhanes page type')
  ctx.effect(() => ctx.sidebarRightTabs.register(mimicDefinition), 'ui-taolu-research: mimic page type')
  ctx.effect(() => ctx.sidebarRightTabs.register(faersDefinition), 'ui-taolu-research: faers page type')
  ctx.effect(() => ctx.sidebarRightTabs.register(mrDefinition), 'ui-taolu-research: mr page type')
  ctx.effect(() => ctx.sidebarRightTabs.register(netpharmDefinition), 'ui-taolu-research: network-pharmacology page type')

  ctx.effect(() => ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
    name: 'conversation.input.left',
    id: TAOLU_RESEARCH_KIND,
    order: 20,
    locale: NS,
    inject: navigatorInject,
  }, ModuleNavigator)), 'ui-taolu-research: module chip')

  // The Workspace an entry selection connects, ranked as the shell ranks its own
  // cold-start pick, so the entry step never lands somewhere else than the shell
  // would have opened. Read fresh at click time: the Workspace list is live.
  const entryWorkspace = () => {
    const state = sessions.list.getSnapshot()
    return resolveEntryWorkspace(
      workspaces.list.getSnapshot().items,
      state.byId,
      state.current,
    )?.workspaceId
  }
  ctx.effect(() => ctx.slots.inject('sidebar.settings', function* () {
    const choice = createEntryChoiceStore()
    yield ctx.slots.register({
      name: 'sidebar.settings',
      locale: NS,
      store: choice,
      inject: (storeActions): EntryRootInjected => ({
        enterEntry: async (id) => {
          const target = entryWorkspace()
          // No registered Workspace cannot be answered by connecting one: the
          // surface states that and offers the directory step instead, which is
          // why this refusal carries no message of its own.
          if (target === undefined) return undefined
          await uiWorkspace.openWorkspace(target)
          const sessionId = sessions.list.getSnapshot().current
          if (sessionId === undefined) return undefined
          const selected = await ctx.remote.agentPresets.select(sessionId, id)
          if (!selected.ok) {
            const { error } = selected
            return 'reason' in error.details && typeof error.details.reason === 'string'
              ? error.details.reason
              : error.message
          }
          storeActions.choose()
          return undefined
        },
        chooseWorkspace: async () => {
          const path = await uiWorkspace.pickDirectory()
          if (path === null) return undefined
          return (await workspaces.create({ path })).workspaceId
        },
        // Zero-Workspace provisioning, fired by the surface on mount: the home
        // listing roots the default directory, an existing one is the target
        // as much as a fresh one (the refusal carries its path), and Workspace
        // registration is idempotent. A native-only composition answers
        // `unavailable` — its pick verb is the working path there, so
        // provisioning bows out without a word and the manual step stays.
        provisionWorkspace: async () => {
          const listed = await ctx.remote.directoryPicker.list(undefined)
          if (!listed.ok) {
            if (listed.error.code === 'directory-picker/unavailable'
              && listed.error.details.capability === 'native') return undefined
            return t('entry.provisionFailed', { message: listed.error.message })
          }
          const created = await ctx.remote.directoryPicker.createDirectory(listed.value.home, 'taolu-workspace')
          let path: string
          if (created.ok) {
            path = created.value
          } else {
            if (created.error.code !== 'directory-picker/exists') {
              return t('entry.provisionFailed', { message: created.error.message })
            }
            path = created.error.details.path
          }
          try {
            await workspaces.create({ path })
          } catch (error: unknown) {
            return t('entry.provisionFailed', { message: error instanceof Error ? error.message : String(error) })
          }
          return undefined
        },
      }),
    }, EntryRoot)
  }), 'ui-taolu-research: entry surface')

  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', function* () {
    // The strip and the chip share one openTab face: the pane's strip is the
    // same persistent module entry, one verb per page, and the same module-scope
    // command path the chip's checkboxes submit through.
    const paneInject = navigatorInject
    yield ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: definition.id,
      locale: NS,
      inject: paneInject,
    }, stripPane('gbd', withResearchHistory(TaoluResearchPanel)))
    yield ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: qaDefinition.id,
      locale: NS,
      inject: paneInject,
    }, stripPane('qa', withResearchHistory(QaResearchPanel)))
    yield ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: phenotypeDefinition.id,
      locale: NS,
      inject: paneInject,
    }, stripPane('phenotype', withResearchHistory(PhenotypeResearchPanel)))
    yield ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: litDefinition.id,
      locale: NS,
      inject: paneInject,
    }, stripPane('bibliometrics', withResearchHistory(LitResearchPanel)))
    yield ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: schemeDefinition.id,
      locale: NS,
      inject: paneInject,
    }, stripPane('scheme-design', withResearchHistory(SchemeResearchPanel)))
    yield ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: geoDefinition.id,
      locale: NS,
      inject: paneInject,
    }, stripPane('geo', withResearchHistory(GeoResearchPanel)))
    yield ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: cohortDefinition.id,
      locale: NS,
      inject: paneInject,
    }, stripPane('cohort-dictionary', withResearchHistory(CohortResearchPanel)))
    yield ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: nhanesDefinition.id,
      locale: NS,
      inject: paneInject,
    }, stripPane('nhanes', withResearchHistory(NhanesResearchPanel)))
    yield ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: mimicDefinition.id,
      locale: NS,
      inject: paneInject,
    }, stripPane('mimic', withResearchHistory(MimicResearchPanel)))
    yield ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: faersDefinition.id,
      locale: NS,
      inject: paneInject,
    }, stripPane('faers', withResearchHistory(FaersResearchPanel)))
    yield ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: mrDefinition.id,
      locale: NS,
      inject: paneInject,
    }, stripPane('mr', withResearchHistory(MrResearchPanel)))
    yield ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: netpharmDefinition.id,
      locale: NS,
      inject: paneInject,
    }, stripPane('network-pharmacology', withResearchHistory(NetworkPharmacologyResearchPanel)))
  }), 'ui-taolu-research: page bodies')

  // Each call's own transcript row: the wire Tool names are this package's to
  // present, and the runs' detail lives in the right column, so each row is one
  // thin progress line rather than the generic card. The three literature names
  // are the three steps of one request, and each states its own step.
  ctx.effect(() => ctx.slots.inject('tool.call.toolview', function* () {
    yield ctx.slots.register({
      name: 'tool.call.toolview',
      key: GBD_TOOL_NAME,
      locale: NS,
    }, GbdToolRow)
    for (const name of LIT_TOOL_ROW_NAMES) {
      yield ctx.slots.register({
        name: 'tool.call.toolview',
        key: name,
        locale: NS,
      }, LitToolRow)
    }
    for (const name of QA_TOOL_NAMES) {
      yield ctx.slots.register({
        name: 'tool.call.toolview',
        key: name,
        locale: NS,
      }, QaToolRow)
    }
  }), 'ui-taolu-research: tool rows')

  // The aggregate research card: one node per Turn, derived from that Turn's own
  // research calls beside the report envelope it filed. The Conversation service
  // is a dependent contribution rather than a declared injection, for the same
  // reason the theme is: a composition without the Conversation shell loses the
  // card, not the workbench, and the plugin body's own reads stay exactly the
  // declared ones.
  ctx.inject(['uiConversation'], (conversationCtx) => {
    conversationCtx.effect(
      () => conversationCtx.uiConversation.events.register(researchCardDefinition),
      'ui-taolu-research: research card definition',
    )
    conversationCtx.effect(() => conversationCtx.slots.inject('conversation.chat.node', () => conversationCtx.slots.register({
      name: 'conversation.chat.node',
      key: RESEARCH_CARD_KIND,
      locale: NS,
    }, ResearchCardNodeView)), 'ui-taolu-research: research card row')
  })

  // The sidebar pair installs as one declaration-aware set: both seats are
  // declared by ui-sidebar, so nesting the waits keeps the mark and the name
  // from ever disagreeing about which product this is.
  ctx.effect(() => ctx.slots.inject('sidebar.brand.mark', () =>
    ctx.slots.inject('sidebar.brand.name', function* () {
      yield ctx.slots.register({ name: 'sidebar.brand.mark', priority: BRAND_PRIORITY }, TaoluBrandMark)
      yield ctx.slots.register({ name: 'sidebar.brand.name', priority: BRAND_PRIORITY, locale: NS }, TaoluBrandName)
    })), 'ui-taolu-research: sidebar brand')

  // The hero mark belongs to the blank-session Conversation, so it waits on its
  // own declarer: a deployment that drops that package keeps the sidebar brand.
  ctx.effect(() => ctx.slots.inject('conversation.hero.brand.mark', () => ctx.slots.register({
    name: 'conversation.hero.brand.mark',
    priority: BRAND_PRIORITY,
  }, TaoluBrandMark)), 'ui-taolu-research: hero brand')

  // The product palette layers over whatever theme is active instead of
  // registering a selectable one, so it holds for every preference the user
  // picks. The theme service is a dependent contribution rather than a
  // declared injection: a host without one loses the palette, not the page.
  ctx.inject(['theme'], (themeCtx) => {
    themeCtx.effect(
      () => themeCtx.theme.overrideTokens(THEME_SOURCE, TAOLU_THEME_TOKENS),
      'ui-taolu-research: product palette',
    )
  })
}
