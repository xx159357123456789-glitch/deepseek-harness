// @vitest-environment jsdom
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { apply, inject } from '../src/client/index.ts'
import { provideEntryDependencies } from './entry-dependencies.client.ts'
import { ModuleNavigator } from '../src/client/ModuleNavigator.tsx'
import { GeoResearchPanel } from '../src/client/GeoWorkspace.tsx'
import { ModuleWorkbench } from '../src/client/ModuleWorkbench.tsx'
import { TAOLU_MODULES } from '../src/client/modules.ts'
import { GBD_TOOL_NAME, GbdToolRow } from '../src/client/GbdToolRow.tsx'
import { LIT_TOOL_ROW_NAMES, LitToolRow } from '../src/client/LitToolRow.tsx'
import { QA_TOOL_NAMES, QaToolRow } from '../src/client/QaToolRow.tsx'

const runtimes = new Set<SlotTestRuntime>()
afterEach(async () => {
  for (const runtime of runtimes) await runtime.dispose()
  runtimes.clear()
  cleanup()
})

async function bench() {
  const runtime = await SlotTestRuntime.create()
  runtimes.add(runtime)
  const locale = new LocaleRuntime(runtime.ctx)
  runtime.ctx.provide('locale', locale)
  runtime.ctx.slots.installLocale(locale)
  const selectPanel = vi.fn()
  await runtime.mount({ inject: ['slots'], apply(ctx) {
    ctx.provide('layout', { selectPanel } as never)
    ctx.provide('sidebarRight', { openTab: vi.fn() } as never)
    ctx.provide('sidebarRightTabs', { register: vi.fn(() => () => {}) } as never)
    provideEntryDependencies(ctx)
    ctx.provide('remote.taoluLearning', { catalog: vi.fn(), lesson: vi.fn(), asset: vi.fn(), video: vi.fn() } as never)
  } })
  await runtime.declare({
    'sidebar.settings': { kind: 'single', scope: 'root' },
    'sidebar.footer.action': { kind: 'list', scope: 'root' },
    'sidebar.panellist': { kind: 'list', scope: 'root' },
    'main': { kind: 'keyed', scope: 'root' },
    'shell.overlay': { kind: 'list', scope: 'root' },
    'conversation.input.left': { kind: 'list', scope: 'session' },
    'tool.call.toolview': { kind: 'keyed', scope: 'session' },
    'sidebar.right.pane.tab': { kind: 'keyed', scope: 'session' },
  } as never)
  const fiber = await runtime.mount({ inject: [...inject], apply })
  return { runtime, selectPanel, fiber }
}

describe('research workbench composition', () => {
  it('registers the centered forms and the GEO results-only right-column page', async () => {
    const b = await bench()
    expect(b.runtime.slots.entries('shell.overlay')[0]?.component).toBe(ModuleWorkbench)
    expect(b.runtime.slots.entries('taolu.workbench.module').map(entry => entry.options.key).sort()).toEqual([...TAOLU_MODULES.map(module => module.id), 'scope'].sort())
    const rightTabs = b.runtime.slots.entries('sidebar.right.pane.tab')
    expect(rightTabs.map(entry => entry.options.key).sort()).toEqual(['taolu-geo', 'taolu-learning-video'])
    expect(rightTabs.find(entry => entry.options.key === 'taolu-geo')?.component).toBe(GeoResearchPanel)
    const injectResults = rightTabs.find(entry => entry.options.key === 'taolu-geo')?.inject as (id: SessionId) => unknown
    expect(injectResults(SessionId('session-1'))).toEqual({ results: true })
    expect(b.runtime.ctx.sidebarRightTabs.register).toHaveBeenCalledWith(expect.objectContaining({ kind: 'taolu-geo' }))
    expect(b.runtime.slots.entries('conversation.input.left')[0]?.component).toBe(ModuleNavigator)
    expect(b.runtime.slots.spec('taolu.history.session')).toEqual({ kind: 'keyed', scope: 'session' })
    await b.fiber.dispose()
    await b.runtime.flush()
    expect(b.runtime.slots.entries('shell.overlay')).toHaveLength(0)
    expect(b.runtime.slots.entries('taolu.workbench.module')).toHaveLength(0)
  })

  it('closes the GEO dialog before opening its results tab on submission', async () => {
    const b = await bench()
    const injectNavigator = b.runtime.slots.entries('conversation.input.left')[0]?.inject as (id: SessionId) => {
      onOpenGeo(): void
      hooks: { moduleWorkbench: { getSnapshot(): { active: string; open: boolean } } }
    }
    const face = injectNavigator(SessionId('session-1'))
    face.onOpenGeo()
    expect(face.hooks.moduleWorkbench.getSnapshot()).toEqual({ active: 'geo', open: true })
    expect(b.runtime.ctx.sidebarRight.openTab).not.toHaveBeenCalled()
    const geo = b.runtime.slots.entries('taolu.workbench.module').find(entry => entry.options.key === 'geo')
    const injectGeo = geo?.inject as (id: SessionId) => { onSubmitted(): void }
    const injected = injectGeo(SessionId('session-1'))
    const events: string[] = []
    b.runtime.ctx.sidebarRight.openTab = vi.fn(() => { events.push('openTab') })
    injected.onSubmitted()
    events.push(face.hooks.moduleWorkbench.getSnapshot().open ? 'open' : 'closed')
    expect(events).toEqual(['openTab', 'closed'])
    expect(b.runtime.ctx.sidebarRight.openTab).toHaveBeenCalledExactlyOnceWith('taolu-geo')
    await b.fiber.dispose()
  })

  it('retains the real research tool rows', async () => {
    const b = await bench()
    const rows = b.runtime.slots.entries('tool.call.toolview')
    expect(rows).toHaveLength(1 + LIT_TOOL_ROW_NAMES.length + QA_TOOL_NAMES.length)
    expect(rows.find(row => row.options.key === GBD_TOOL_NAME)?.component).toBe(GbdToolRow)
    for (const name of LIT_TOOL_ROW_NAMES) expect(rows.find(row => row.options.key === name)?.component).toBe(LitToolRow)
    for (const name of QA_TOOL_NAMES) expect(rows.find(row => row.options.key === name)?.component).toBe(QaToolRow)
    await b.fiber.dispose()
  })
})


describe('scheme task command injection', () => {
  it('mounts session-bound human commands when the namespace appears', async () => {
    const b = await bench()
    const startMatch = vi.fn(async () => ({ ok: true, value: { revision: 1, runId: 'r1' } }))
    const namespace = { startMatch, selectTemplate: vi.fn(), cancel: vi.fn() }
    Object.assign(b.runtime.ctx.remote, { taoluSchemeTask: namespace })
    b.runtime.ctx.provide('remote.taoluSchemeTask', namespace as never)
    await b.runtime.flush()
    const entry = b.runtime.slots.entries('taolu.workbench.module').find(item => item.options.key === 'scheme-design' && item.options.priority === -10)
    expect(entry).toBeDefined()
    const face = entry?.inject?.('task-session' as never) as { taskCommands: { startMatch(request: { requirement: string; expectedRevision: number }): Promise<unknown> } }
    await expect(face.taskCommands.startMatch({ requirement: '乳腺癌单细胞', expectedRevision: 0 })).resolves.toEqual({ kind: 'accepted' })
    expect(startMatch).toHaveBeenCalledWith({ sessionId: 'task-session', requirement: '乳腺癌单细胞', expectedRevision: 0 })
  })
})
