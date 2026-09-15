/**
 * Browser half: the Taolu research workbench.
 *
 * These registrations, and the reason each exists:
 * - the footer entry is the module navigator — it selects which module the right
 *   panel shows and never starts anything;
 * - each page type's body is the right column's module workspace. The types are
 *   pages, not viewers, so they claim no address and `openTab` is the only way
 *   in; the GBD type alone declares `defaultPage`, so the column keeps opening on
 *   the GBD workbench;
 * - the sidebar's brand mark and name, and the blank-session hero's mark, carry
 *   the product identity over the shell's fallbacks and the official occupants;
 * - the `theme` service, when one is mounted, carries the product palette as an
 *   alias-token override layer (see `theme.ts`).
 *
 * Each page is registered in two stages, the public path unmodified: the type
 * into `ctx.sidebarRightTabs`, the body into the keyed `sidebar.right.pane.tab`
 * seat under the type definition's own `id`. The GBD type declares `defaultPage`,
 * so an emptied pane falls back to the workbench; no guide entry is contributed
 * for either type, because the guide is the column's second route into a page
 * and the navigator is the first. The submit paths are not wired here at all:
 * both pages use the Session standard kit's composer input, so this plugin needs
 * no Remote, provider, or HTTP edge.
 *
 * The sidebar foot's `sidebar.settings` seat carries the product's entry step:
 * the blocking four-entry surface until this application lifetime has been
 * through it, and the 更换模式 trigger afterwards.
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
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
import { BRAND_PRIORITY, TaoluBrandMark, TaoluBrandName } from './Brand.tsx'
import type { EntryRootInjected } from './entry/contract.ts'
import { EntryRoot } from './entry/EntryRoot.tsx'
import { createEntryChoiceStore } from './entry/store.ts'
import { resolveEntryWorkspace } from './entry/workspace.ts'
import type { TaoluNavigatorInjected } from './faces.ts'
import { GBD_TOOL_NAME, GbdToolRow } from './GbdToolRow.tsx'
import { LIT_TOOL_NAME, LitToolRow } from './LitToolRow.tsx'
import { LitResearchPanel } from './LitWorkspace.tsx'
import { ModuleNavigator } from './ModuleNavigator.tsx'
import { QA_TOOL_NAMES, QaToolRow } from './QaToolRow.tsx'
import { QaResearchPanel } from './QaWorkspace.tsx'
import { TaoluResearchPanel } from './TaoluResearchPanel.tsx'
import { TAOLU_LIT_KIND, TAOLU_QA_KIND, TAOLU_RESEARCH_KIND } from './modules.ts'
import { TAOLU_THEME_TOKENS, THEME_SOURCE } from './theme.ts'
import { en, zh } from './locales.ts'
import type {} from './locales.ts'

export type { TaoluModule, TaoluModuleAvailability, TaoluModuleId } from './modules.ts'
export type { TaoluResearchKey } from './locales.ts'
export type { TaoluStatusDetailKey } from './gbd-view.ts'
export type { QaReading, QaRunStatus, QaTypeCount, QaView } from './qa-view.ts'
export type { TaoluBrandMarkProps, TaoluBrandNameProps } from './Brand.tsx'
export type { ModuleNavigatorProps } from './ModuleNavigator.tsx'
export type { TaoluResearchPanelProps } from './TaoluResearchPanel.tsx'
export type { QaWorkspaceProps } from './QaWorkspace.tsx'
export type { QaResearchPanelProps } from './QaWorkspace.tsx'
export type { LitView } from './lit-view.ts'
export type { LitWorkspaceProps, LitResearchPanelProps } from './LitWorkspace.tsx'
export type { TaoluNavigatorInjected } from './faces.ts'

/** This package's copy namespace. */
const NS = 'taoluResearch'

/**
 * Required browser services: the slot registry, copy, the right column's tab
 * registry and navigation face, and the entry step's Workspace navigation,
 * Workspace registration, Session selection, and preset selection. `remote` is a
 * separate declaration from the `remote.agentPresets` consumer face because the
 * entry step reads the namespace through `ctx.remote`; the pages' projections,
 * Session liveness, and composer input all arrive through framework standard
 * seats, so no service edge exists for them.
 */
export const inject = [
  'slots', 'locale', 'sidebarRightTabs', 'sidebarRight',
  'uiWorkspace', 'sessions', 'workspaces', 'remote', 'remote.agentPresets',
]

/**
 * Client plugin body: register the dictionaries, the two page types, the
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

  // Three page types of one navigator: the GBD workbench, which is the column's
  // default page, and the scheme-answer and bibliometrics workbenches beside it.
  // Each id is both the type's identity and the key of that type's body below.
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
  const litDefinition: SidebarRightTabDefinition = {
    id: '@deepseek-ai/dsh-client-ui-taolu-research-lit',
    kind: TAOLU_LIT_KIND,
    priority: 'builtin',
    defaultPage: false,
    title: () => t('lit.title'),
  }
  ctx.effect(() => ctx.sidebarRightTabs.register(definition), 'ui-taolu-research: page type')
  ctx.effect(() => ctx.sidebarRightTabs.register(qaDefinition), 'ui-taolu-research: qa page type')
  ctx.effect(() => ctx.sidebarRightTabs.register(litDefinition), 'ui-taolu-research: lit page type')

  ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action',
    id: TAOLU_RESEARCH_KIND,
    order: 20,
    locale: NS,
    inject: (): TaoluNavigatorInjected => ({
      onOpenGbd: () => {
        ctx.sidebarRight.openTab(TAOLU_RESEARCH_KIND)
      },
      onOpenQa: () => {
        ctx.sidebarRight.openTab(TAOLU_QA_KIND)
      },
      onOpenLit: () => {
        ctx.sidebarRight.openTab(TAOLU_LIT_KIND)
      },
    }),
  }, ModuleNavigator)), 'ui-taolu-research: module navigator')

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
        // 更换模式 returns to the front door and nothing else: it forgets that
        // this lifetime completed the entry step and drops the current
        // selection. Starting a Session here would race the Workspace connect
        // and reopen a Session behind the surface — starting one is the entry
        // step's job, and it does it when the user picks an entry.
        changeMode: async () => {
          storeActions.reset()
          sessions.clear()
        },
      }),
    }, EntryRoot)
  }), 'ui-taolu-research: entry surface')

  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', function* () {
    yield ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: definition.id,
      locale: NS,
    }, TaoluResearchPanel)
    yield ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: qaDefinition.id,
      locale: NS,
    }, QaResearchPanel)
    yield ctx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: litDefinition.id,
      locale: NS,
    }, LitResearchPanel)
  }), 'ui-taolu-research: page bodies')

  // Each call's own transcript row: the wire Tool names are this package's to
  // present, and the runs' detail lives in the right column, so each row is one
  // thin progress line rather than the generic card.
  ctx.effect(() => ctx.slots.inject('tool.call.toolview', function* () {
    yield ctx.slots.register({
      name: 'tool.call.toolview',
      key: GBD_TOOL_NAME,
      locale: NS,
    }, GbdToolRow)
    yield ctx.slots.register({
      name: 'tool.call.toolview',
      key: LIT_TOOL_NAME,
      locale: NS,
    }, LitToolRow)
    for (const name of QA_TOOL_NAMES) {
      yield ctx.slots.register({
        name: 'tool.call.toolview',
        key: name,
        locale: NS,
      }, QaToolRow)
    }
  }), 'ui-taolu-research: tool rows')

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
