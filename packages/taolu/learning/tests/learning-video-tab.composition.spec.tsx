// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { SidebarRightTabRegistry } from '../../../client/ui-sidebar-right/src/client/tab-registry.ts'
import { apply, inject } from '../../../client/ui-taolu-research/src/client/index.ts'
import { LearningVideo } from '../../../client/ui-taolu-research/src/client/LearningVideo.tsx'

/**
 * The full-plugin composition on a real registry: after the product apply
 * settles, the video tab type is in force (openTab cannot hit 'no tab type
 * registered') and the body seat sits under the type's id.
 */
describe('the learning video tab registration', () => {
  it('puts the type in force and the body seat in place after apply settles', async () => {
    const ctx = new Context()
    const tabs = new SidebarRightTabRegistry(ctx)
    const registered: Array<{ name: string; key: string; component: unknown }> = []
    ctx.provide('sidebarRightTabs', tabs as never)
    const openTabCalls: Array<{ kind: string; options: unknown }> = []
    ctx.provide('sidebarRight', { openTab: vi.fn((kind: string, options: unknown) => { openTabCalls.push({ kind, options }) }) } as never)
    ctx.provide('slots', {
      inject: vi.fn((_name: string, register: () => () => void) => register()),
      register: vi.fn((options: { name: string; key: string }, component: unknown) => {
        registered.push({ ...options, component })
        return () => { registered.splice(registered.indexOf(options as never), 1) }
      }),
    } as never)
    ctx.provide('locale', { bind: () => (key: string) => key, register: vi.fn() } as never)
    ctx.provide('remote', { taoluLearning: {
      catalog: vi.fn(async () => ({ ok: true, value: { chapters: [], lessons: [] } })),
      lesson: vi.fn(async () => ({ ok: true, value: { lessonId: 'x', title: 'x', markdown: 'm', todo: [] } })),
      video: vi.fn(async () => ({ ok: true, value: { lessonId: 'x', embedUrl: 'https://player.bilibili.com/player.html?bvid=BV1' } })),
    } } as never)
    ctx.provide('remote.taoluLearning', ctx.provide as never)
    // The services the plugin's own apply reads directly besides the declared
    // Remote namespaces: the layout select verb and the settings scope.
    ctx.provide('layout', { selectPanel: vi.fn() } as never)
    ctx.provide('settingsScope', { describe: () => ({ getSnapshot: () => ({ status: 'ready', view: { namespaces: [], writable: true }, error: null }), subscribe: () => () => {}, ensure: async () => {}, acceptView: () => {} }) } as never)
    ctx.provide('uiWorkspace', { openWorkspace: vi.fn(async () => {}), startSession: vi.fn(), pickDirectory: vi.fn(async () => null) } as never)
    const sessionsProvide = { list: { getSnapshot: () => ({ current: undefined, byId: {} }) }, binding: () => undefined }
    ctx.provide('sessions', sessionsProvide as never)
    ctx.provide('workspaces', { list: { getSnapshot: () => ({ items: [] }) }, create: vi.fn() } as never)
    ctx.provide('remote.directoryPicker', { list: vi.fn(async () => ({ ok: true, value: { path: '/h', home: '/h', crumbs: [], entries: [], truncated: false } })), createDirectory: vi.fn() } as never)
    ctx.provide('remote.agentPresets', { select: vi.fn(async () => ({ ok: true, value: '' })) } as never)
    ctx.provide('remote.settings', { describe: vi.fn() } as never)
    ctx.provide('remote.skills', { list: vi.fn(async () => ({ ok: true, value: [] })) } as never)
    ctx.provide('theme', { overrideTokens: vi.fn() } as never)
    ctx.provide('uiConversation', { events: { register: vi.fn() }, slots: { inject: vi.fn() } } as never)
    const fiber = ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    const definition = tabs.get('taolu-learning-video')
    expect({ inForce: definition !== undefined, seats: registered.map(entry => entry.name) }).toEqual({
      inForce: true,
      seats: expect.arrayContaining(['sidebar.right.pane.tab']),
    })
    // The provided locale double returns the key itself; the important fact is
    // that the title answers the registry address without throwing and without
    // parsing a payload.
    expect(definition?.title('sidebar://taolu-learning-video')).toBe('learning.video.title')
    const body = registered.find(entry => entry.name === 'sidebar.right.pane.tab')
    expect(body?.key).toBe('taolu-learning-video')
    expect(body?.component).toBe(LearningVideo)
    // The learning page's injected face is what the browser click runs: it
    // must reach the provided openTab with the resolved params (the workbench
    // store close runs against this test's recording double as well).
    const workbenchRegistration = registered.find(entry => entry.name === 'shell.overlay')
    expect(workbenchRegistration).toBeDefined()
    const workbenchInject = (workbenchRegistration as unknown as { inject: () => { openModule: (id: string) => void; closeModule: () => void } }).inject()
    workbenchInject.openModule('learning')
    const learningRegistration = registered.find(entry => entry.key === 'learning')
    expect(learningRegistration).toBeDefined()
    const face = (learningRegistration as unknown as { inject: () => {
      openVideoTab: (lessonId: string, title: string, embedUrl: string) => void
    } }).inject()
    face.openVideoTab('dsh-intro', 'DSH 入门', 'https://player.bilibili.com/player.html?bvid=BV1y6b16CE1d&autoplay=0')
    expect(openTabCalls).toHaveLength(1)
    expect(openTabCalls[0]?.kind).toBe('taolu-learning-video')
    await fiber.dispose()
  })
})