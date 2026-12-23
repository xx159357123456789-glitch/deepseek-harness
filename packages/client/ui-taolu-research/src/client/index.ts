/** Browser composition for the presales research workbench. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-theme/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { IWorkspaces } from '@deepseek-ai/dsh-api-workspace-controller/client'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { UiWorkspace } from '@deepseek-ai/dsh-client-ui-workspace/client'
import type {} from '@deepseek-ai/dsh-client-ui-tool/client'
import type {} from '@deepseek-ai/dsh-taolu-module-selection'
import { HistoryPanelIcon, PresalesPanelIcon } from './PanelIcons.tsx'
import { BRAND_PRIORITY, TaoluBrandMark, TaoluBrandName } from './Brand.tsx'
import type { EntryRootInjected } from './entry/contract.ts'
import { EntryRoot } from './entry/EntryRoot.tsx'
import { createEntryChoiceStore } from './entry/store.ts'
import { resolveEntryWorkspace } from './entry/workspace.ts'
import type { SchemeTaskCommands, TaoluNavigatorInjected } from './faces.ts'
import { schemeTaskOutcomeOf } from './scheme-task-view.ts'
import { GBD_TOOL_NAME, GbdToolRow } from './GbdToolRow.tsx'
import { CohortResearchPanel } from './CohortWorkspace.tsx'
import { FaersResearchPanel } from './FaersWorkspace.tsx'
import { GeoResearchPanel } from './GeoWorkspace.tsx'
import { LIT_TOOL_ROW_NAMES, LitToolRow } from './LitToolRow.tsx'
import { LitResearchPanel } from './LitWorkspace.tsx'
import { MimicResearchPanel } from './MimicWorkspace.tsx'
import { ModuleNavigator } from './ModuleNavigator.tsx'
import { ModuleWorkbench } from './ModuleWorkbench.tsx'
import type { ModuleWorkbenchInjected } from './ModuleWorkbench.tsx'
import { ModuleScopeSettings } from './ModuleScopeSettings.tsx'
import { MrResearchPanel } from './MrWorkspace.tsx'
import { NhanesResearchPanel } from './NhanesWorkspace.tsx'
import { NetworkPharmacologyResearchPanel } from './NetworkPharmacologyWorkspace.tsx'
import { PhenotypeResearchPanel } from './PhenotypeWorkspace.tsx'
import { QA_TOOL_NAMES, QaToolRow } from './QaToolRow.tsx'
import { QaResearchPanel } from './QaWorkspace.tsx'
import { RESEARCH_CARD_KIND, researchCardDefinition } from './research-card.ts'
import { ResearchCardNodeView } from './ResearchCardNodeView.tsx'
import { ResearchHistoryPanel } from './ResearchHistoryPanel.tsx'
import { ResearchHistoryView } from './ResearchHistoryView.tsx'
import { SchemeResearchPanel } from './SchemeWorkspace.tsx'
import { TaoluResearchPanel } from './TaoluResearchPanel.tsx'
import { WorkspaceNavigation } from './WorkspaceNavigation.tsx'
import { TAOLU_HISTORY_PANEL } from './history-panel.ts'
import { LearningWorkspace } from './LearningWorkspace.tsx'
import { LearningVideo, learningVideoTabTitle } from './LearningVideo.tsx'
import { TAOLU_LEARNING_VIDEO_KIND } from './modules.ts'
import type { LearningVideoValue } from '@deepseek-ai/dsh-taolu-learning/types'
import type { SidebarRightTabDefinition } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { createModuleWorkbenchStore } from './workbench-store.ts'
import { ConnectorSettings } from './settings/ConnectorSettings.tsx'
import { SkillsSettings } from './settings/SkillsSettings.tsx'
import { UploadSettings } from './settings/UploadSettings.tsx'
import { createProductSettings, loadSessionSkills } from './settings/store.ts'
import type { ProductSettingsInjected } from './settings/props.ts'
import { TAOLU_THEME_TOKENS, THEME_SOURCE } from './theme.ts'
import { en, zh } from './locales.ts'
import type {} from './locales.ts'

export type { TaoluModule, TaoluModuleAvailability, TaoluModuleId } from './modules.ts'
export type { TaoluResearchKey } from './locales.ts'
export type { TaoluStatusDetailKey } from './gbd-view.ts'
export type { ResearchCardChatData, ResearchCardRow, TaoluResearchLibrary } from './research-card.ts'
export type { ResearchHistoryEntry } from './research-history.ts'
export type { ResearchCardNodeViewProps } from './ResearchCardNodeView.tsx'
export type { ResearchHistoryViewProps } from './ResearchHistoryView.tsx'
export type { QaReading, QaRunStatus, QaTypeCount, QaView } from './qa-view.ts'
export type { TaoluBrandMarkProps, TaoluBrandNameProps } from './Brand.tsx'
export type { ModuleNavigatorProps } from './ModuleNavigator.tsx'
export type { TaoluResearchPanelProps } from './TaoluResearchPanel.tsx'
export type { QaWorkspaceProps, QaResearchPanelProps } from './QaWorkspace.tsx'
export type { LitView } from './lit-view.ts'
export type { LitWorkspaceProps, LitResearchPanelProps } from './LitWorkspace.tsx'
export type { SchemeResearchPanelProps, SchemeWorkspaceProps } from './SchemeWorkspace.tsx'
export type { SchemeGenerationView, SchemeRequestInput, TaoluSchemeProjection, TaoluSchemeReport, TaoluSchemeResult } from './scheme-view.ts'
export type { TaoluNavigatorInjected } from './faces.ts'

const NS = 'taoluResearch'

declare module '@deepseek-ai/dsh-client-ui-sidebar-right/client' {
  interface SidebarRightTabParamsMap {
    /** The controlled video tab carries the lesson id, title, and the Host-resolved URL. */
    'taolu-learning-video': { lessonId: string; title: string; embedUrl: string }
  }
}



export const inject = [
  'slots', 'locale', 'layout', 'settingsScope', 'sidebarRightTabs', 'sidebarRight',
  'uiWorkspace', 'sessions', 'workspaces', 'remote', 'remote.directoryPicker', 'remote.agentPresets', 'remote.settings', 'remote.skills',
]

/** Register the product UI without taking ownership of Session, document, or Workspace state. */
export function apply(ctx: ClientContext): void {
  const t = ctx.locale.bind(NS)
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-taolu-research: dictionaries')
  const sessions = ctx.get('sessions') as ISessions
  const workspaces = ctx.get('workspaces') as IWorkspaces
  const uiWorkspace = ctx.get('uiWorkspace') as UiWorkspace
  const workbench = createModuleWorkbenchStore()
  const openWorkspace = (): void => { ctx.layout.selectPanel(null) }
  const showHistory = (): void => { ctx.layout.selectPanel(TAOLU_HISTORY_PANEL) }
  const navigatorInject = (sessionId: SessionId): TaoluNavigatorInjected => ({
    onOpenGbd: () => { workbench.actions.open('gbd') },
    onOpenQa: () => { workbench.actions.open('qa') },
    onOpenPhenotype: () => { workbench.actions.open('phenotype') },
    onOpenLit: () => { workbench.actions.open('bibliometrics') },
    onOpenScheme: () => { workbench.actions.open('scheme-design') },
    onOpenGeo: () => { workbench.actions.open('geo') },
    onOpenCohortDictionary: () => { workbench.actions.open('cohort-dictionary') },
    onOpenNhanes: () => { workbench.actions.open('nhanes') },
    onOpenMimic: () => { workbench.actions.open('mimic') },
    onOpenFaers: () => { workbench.actions.open('faers') },
    onOpenMr: () => { workbench.actions.open('mr') },
    onOpenNetworkPharmacology: () => { workbench.actions.open('network-pharmacology') },
    onOpenLearning: () => { workbench.actions.open('learning') },
    setModules: (line) => { void sessions.binding(sessionId)?.session.command(line) },
  })

  ctx.effect(() => ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
    name: 'conversation.input.left', id: 'taolu-research', order: 20, locale: NS,
    inject: (sessionId) => ({ ...navigatorInject(sessionId), hooks: { moduleWorkbench: workbench.source } }),
  }, ModuleNavigator)), 'ui-taolu-research: module entry')

  ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'taolu-research-workbench', locale: NS,
    children: { 'taolu.workbench.module': { kind: 'keyed', scope: 'session' } },
    inject: (): ModuleWorkbenchInjected => ({
      showHistory: () => { workbench.actions.close(); showHistory() },
      openModule: workbench.actions.open,
      closeModule: workbench.actions.close,
      setModules: (line) => {
        const current = sessions.list.getSnapshot().current
        if (current !== undefined) void sessions.binding(current)?.session.command(line)
      },
      hooks: { moduleWorkbench: workbench.source },
    }),
  }, ModuleWorkbench)), 'ui-taolu-research: workbench')

  ctx.effect(() => ctx.slots.inject('taolu.workbench.module', function* () {
    const pages = [
      ['gbd', TaoluResearchPanel], ['qa', QaResearchPanel], ['phenotype', PhenotypeResearchPanel],
      ['bibliometrics', LitResearchPanel], ['scheme-design', SchemeResearchPanel],
      ['cohort-dictionary', CohortResearchPanel], ['nhanes', NhanesResearchPanel], ['mimic', MimicResearchPanel],
      ['faers', FaersResearchPanel], ['mr', MrResearchPanel], ['network-pharmacology', NetworkPharmacologyResearchPanel],
    ] as const
    for (const [id, component] of pages) {
      yield ctx.slots.register({ name: 'taolu.workbench.module', key: id, locale: NS }, component)
    }
    yield ctx.slots.register({
      name: 'taolu.workbench.module', key: 'geo', locale: NS,
      inject: () => ({
        onSubmitted: () => {
          workbench.actions.close()
          ctx.sidebarRight.openTab('taolu-geo')
        },
      }),
    }, GeoResearchPanel)
  }), 'ui-taolu-research: module workspaces')

  ctx.effect(() => {
    const fiber = ctx.inject(['remote.taoluSchemeTask'], scope =>
    scope.slots.inject('taolu.workbench.module', () => scope.slots.register({
      name: 'taolu.workbench.module', key: 'scheme-design', priority: -10, locale: NS,
      inject: sessionId => {
        const remote = scope.remote.taoluSchemeTask
        const taskCommands: SchemeTaskCommands = {
          startMatch: async request => schemeTaskOutcomeOf(await remote.startMatch({ ...request, sessionId })),
          selectTemplate: async request => schemeTaskOutcomeOf(await remote.selectTemplate({ ...request, sessionId })),
          cancel: async request => schemeTaskOutcomeOf(await remote.cancel({ ...request, sessionId })),
        }
        return { taskCommands }
      },
    }, SchemeResearchPanel)),
    )
    return () => fiber.dispose()
  }, 'ui-taolu-research: scheme task commands')

  ctx.effect(() => ctx.slots.inject('taolu.workbench.module', () => ctx.slots.register({
    name: 'taolu.workbench.module', key: 'scope', locale: NS,
    inject: (sessionId) => navigatorInject(sessionId),
  }, ModuleScopeSettings)), 'ui-taolu-research: module scope')

  // The learning center is global read-only content: the page loads its own
  // catalog through the loader below (so a cold start shows the loading state
  // and a failure offers retry, never a silent empty list), and the video tab
  // opens only after the Host resolved an https player.bilibili.com embed URL.
  // No Session state, no model tool.
  ctx.effect(() => {
    const fiber = ctx.inject(['remote.taoluLearning', 'sidebarRight'], scope => {
      const remote = scope.remote.taoluLearning
      const videoCache = new Map<string, Promise<LearningVideoValue>>()
      // Learning is its own registration rather than a research-pages entry:
      // its page reads the global Remote, so its inject face shares nothing
      // with the Session standard kit the research pages compose.
      return scope.slots.inject('taolu.workbench.module', () => scope.slots.register({
        name: 'taolu.workbench.module', key: 'learning', priority: -10, locale: NS,
        inject: () => ({
          loadCatalog: async () => {
            const result = await remote.catalog({})
            if (!result.ok) throw new Error(result.error.message)
            return result.value
          },
          loadLesson: async (lessonId: string) => {
            const result = await remote.lesson({ lessonId })
            if (!result.ok) throw new Error(result.error.message)
            return result.value
          },
          loadAsset: async (lessonId: string, assetId: string) => {
            const result = await remote.asset({ lessonId, assetId })
            if (!result.ok) throw new Error(result.error.message)
            return result.value
          },
          loadVideo: (lessonId: string) => {
            const cached = videoCache.get(lessonId)
            if (cached !== undefined) return cached
            const pending = remote.video({ lessonId }).then(result => {
              if (!result.ok) throw new Error(result.error.message)
              return result.value
            })
            videoCache.set(lessonId, pending)
            // A failed resolution must not stay cached: the retry click would
            // otherwise re-read the same rejection forever.
            pending.catch(() => { videoCache.delete(lessonId) })
            return pending
          },
          openVideoTab: (lessonId: string, title: string, embedUrl: string) => {
            // The workbench modal would keep covering the right column, so
            // opening the video closes it first: one click is one transition.
            workbench.actions.close()
            scope.sidebarRight.openTab(TAOLU_LEARNING_VIDEO_KIND, { params: { lessonId, title, embedUrl } })
          },
        }),
      }, LearningWorkspace))
    })
    return () => fiber.dispose()
  }, 'ui-taolu-research: learning workspace')

  // The type registration runs at apply's top level, never inside an effect:
  // ui-sidebar-right's own registry warns that registering into it from
  // another plugin's effect scope stalls the boot with no error at all, which
  // is exactly the silent openTab failure the browser saw. The registry is the
  // plugin's declared service, so ctx.get reads it synchronously here, and the
  // disposer rides an effect so unloading takes the type back.
  const sidebarRightTabs = ctx.get('sidebarRightTabs') as NonNullable<ClientContext['sidebarRightTabs']>
  const disposeGeoTabType = sidebarRightTabs.register({
    id: 'taolu-geo',
    kind: 'taolu-geo',
    priority: 'extension',
    title: () => t('geo.title'),
  })
  ctx.effect(() => () => { disposeGeoTabType() }, 'ui-taolu-research: GEO tab type')

  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab', key: 'taolu-geo', locale: NS,
    inject: () => ({ results: true }),
  }, GeoResearchPanel)), 'ui-taolu-research: GEO results tab')

  const disposeVideoTabType = sidebarRightTabs.register({
    id: 'taolu-learning-video',
    kind: TAOLU_LEARNING_VIDEO_KIND,
    priority: 'extension',
    // The address is the registry's own page address, not a payload: the
    // chip's captured title is the fixed video copy, and the lesson name
    // reaches the body through useTabInfo's navigation params.
    title: (address: string) => learningVideoTabTitle(address, t),
  })
  ctx.effect(() => () => { disposeVideoTabType() }, 'ui-taolu-research: learning video tab type')

  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab', key: 'taolu-learning-video', locale: NS,
  }, LearningVideo)), 'ui-taolu-research: learning video tab body')

  ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
    name: 'sidebar.footer.action', id: 'taolu-workspace-navigation', order: -100, locale: NS,
    inject: () => ({ openWorkspace, openHistory: showHistory }),
  }, WorkspaceNavigation)), 'ui-taolu-research: workspace navigation')

  ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main', key: TAOLU_HISTORY_PANEL, locale: NS,
    children: { 'taolu.history.session': { kind: 'keyed', scope: 'session' } },
    inject: () => ({ openWorkspace }),
  }, ResearchHistoryPanel)), 'ui-taolu-research: history panel')

  ctx.effect(() => ctx.slots.inject('taolu.history.session', () => ctx.slots.register({
    name: 'taolu.history.session', key: 'research', locale: NS,
  }, ResearchHistoryView)), 'ui-taolu-research: history reader')

  const productSettings = createProductSettings(ctx, ctx.settingsScope.describe())
  void productSettings.load()
  ctx.effect(() => productSettings.dispose, 'ui-taolu-research: settings mirror')
  const settingsInjected = (): ProductSettingsInjected => ({
    setEnabled: productSettings.setEnabled,
    save: productSettings.save,
    hooks: { productSettings },
  })
  ctx.effect(() => ctx.slots.inject('settings.section', function* () {
    yield ctx.slots.register({
      name: 'settings.section', id: 'openscience', order: 30, label: () => t('settings.connector.title'), locale: NS,
      inject: settingsInjected,
    }, ConnectorSettings)
    yield ctx.slots.register({
      name: 'settings.section', id: 'skills', order: 40, label: () => t('settings.skills.title'), locale: NS,
      inject: () => ({ loadSkills: (sessionId: string | undefined) => loadSessionSkills(ctx, sessionId) }),
    }, SkillsSettings)
  }), 'ui-taolu-research: product settings')
  ctx.effect(() => ctx.slots.inject('settings.general.item', () => ctx.slots.register({
    name: 'settings.general.item', id: 'taolu-session-privacy', order: 100, locale: NS,
    inject: settingsInjected,
  }, UploadSettings)), 'ui-taolu-research: upload settings')

  ctx.effect(() => ctx.slots.inject('sidebar.panellist', function* () {    yield ctx.slots.register({
      name: 'sidebar.panellist', id: 'conversation', order: -100, label: () => t('workspace.presales'),
    }, PresalesPanelIcon)
    yield ctx.slots.register({
      name: 'sidebar.panellist', id: TAOLU_HISTORY_PANEL, order: -90, label: () => t('workspace.history'),
    }, HistoryPanelIcon)
  }), 'ui-taolu-research: global navigation')

  const entryWorkspace = () => {
    const state = sessions.list.getSnapshot()
    return resolveEntryWorkspace(workspaces.list.getSnapshot().items, state.byId, state.current)?.workspaceId
  }
  ctx.effect(() => ctx.slots.inject('sidebar.footer.action', function* () {
    const choice = createEntryChoiceStore()
    yield ctx.slots.register({
      name: 'sidebar.footer.action', id: 'taolu-entry-initialization', order: 90, locale: NS, store: choice,
      inject: (storeActions): EntryRootInjected => ({
        enterEntry: async (id) => {
          const target = entryWorkspace()
          if (target === undefined) return undefined
          await uiWorkspace.openWorkspace(target)
          const sessionId = sessions.list.getSnapshot().current
          if (sessionId === undefined) return undefined
          const selected = await ctx.remote.agentPresets.select(sessionId, id)
          if (!selected.ok) {
            const { error } = selected
            return 'reason' in error.details && typeof error.details.reason === 'string' ? error.details.reason : error.message
          }
          storeActions.choose()
          return undefined
        },
        chooseWorkspace: async () => {
          const path = await uiWorkspace.pickDirectory()
          if (path === null) return undefined
          return (await workspaces.create({ path })).workspaceId
        },
        provisionWorkspace: async () => {
          const listed = await ctx.remote.directoryPicker.list(undefined)
          if (!listed.ok) {
            if (listed.error.code === 'directory-picker/unavailable' && listed.error.details.capability === 'native') return undefined
            return t('entry.provisionFailed', { message: listed.error.message })
          }
          const created = await ctx.remote.directoryPicker.createDirectory(listed.value.home, 'taolu-workspace')
          let path: string
          if (created.ok) path = created.value
          else {
            if (created.error.code !== 'directory-picker/exists') return t('entry.provisionFailed', { message: created.error.message })
            path = created.error.details.path
          }
          try { await workspaces.create({ path }) } catch (error: unknown) {
            return t('entry.provisionFailed', { message: error instanceof Error ? error.message : String(error) })
          }
          return undefined
        },
      }),
    }, EntryRoot)
  }), 'ui-taolu-research: entry surface')

  ctx.effect(() => ctx.slots.inject('tool.call.toolview', function* () {
    yield ctx.slots.register({ name: 'tool.call.toolview', key: GBD_TOOL_NAME, locale: NS }, GbdToolRow)
    for (const name of LIT_TOOL_ROW_NAMES) yield ctx.slots.register({ name: 'tool.call.toolview', key: name, locale: NS }, LitToolRow)
    for (const name of QA_TOOL_NAMES) yield ctx.slots.register({ name: 'tool.call.toolview', key: name, locale: NS }, QaToolRow)
  }), 'ui-taolu-research: tool rows')

  ctx.inject(['uiConversation'], (conversationCtx) => {
    conversationCtx.effect(() => conversationCtx.uiConversation.events.register(researchCardDefinition), 'ui-taolu-research: research card definition')
    conversationCtx.effect(() => conversationCtx.slots.inject('conversation.chat.node', () => conversationCtx.slots.register({
      name: 'conversation.chat.node', key: RESEARCH_CARD_KIND, locale: NS,
    }, ResearchCardNodeView)), 'ui-taolu-research: research card row')
  })

  ctx.effect(() => ctx.slots.inject('sidebar.brand.mark', () => ctx.slots.inject('sidebar.brand.name', function* () {
    yield ctx.slots.register({ name: 'sidebar.brand.mark', priority: BRAND_PRIORITY }, TaoluBrandMark)
    yield ctx.slots.register({ name: 'sidebar.brand.name', priority: BRAND_PRIORITY, locale: NS }, TaoluBrandName)
  })), 'ui-taolu-research: sidebar brand')

  ctx.effect(() => ctx.slots.inject('conversation.hero.brand.mark', () => ctx.slots.register({
    name: 'conversation.hero.brand.mark', priority: BRAND_PRIORITY,
  }, TaoluBrandMark)), 'ui-taolu-research: hero brand')

  ctx.inject(['theme'], (themeCtx) => {
    themeCtx.effect(() => themeCtx.theme.overrideTokens(THEME_SOURCE, TAOLU_THEME_TOKENS), 'ui-taolu-research: product palette')
  })
}
