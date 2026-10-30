// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { SlotTestRuntime } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { apply, inject } from '../src/client/index.ts'
import { provideEntryDependencies } from './entry-dependencies.client.ts'
import { ModuleNavigator } from '../src/client/ModuleNavigator.tsx'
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
    provideEntryDependencies(ctx)
  } })
  await runtime.declare({
    'sidebar.settings': { kind: 'single', scope: 'root' },
    'sidebar.footer.action': { kind: 'list', scope: 'root' },
    'sidebar.panellist': { kind: 'list', scope: 'root' },
    'main': { kind: 'keyed', scope: 'root' },
    'shell.overlay': { kind: 'list', scope: 'root' },
    'conversation.input.left': { kind: 'list', scope: 'session' },
    'tool.call.toolview': { kind: 'keyed', scope: 'session' },
  } as never)
  const fiber = await runtime.mount({ inject: [...inject], apply })
  return { runtime, selectPanel, fiber }
}

describe('research workbench composition', () => {
  it('registers one centered host with every module, no module right-column page', async () => {
    const b = await bench()
    expect(b.runtime.slots.entries('shell.overlay')[0]?.component).toBe(ModuleWorkbench)
    expect(b.runtime.slots.entries('taolu.workbench.module').map(entry => entry.options.key).sort()).toEqual([...TAOLU_MODULES.map(module => module.id), 'scope'].sort())
    expect(b.runtime.slots.entries('sidebar.right.pane.tab')).toHaveLength(0)
    expect(b.runtime.slots.entries('conversation.input.left')[0]?.component).toBe(ModuleNavigator)
    expect(b.runtime.slots.spec('taolu.history.session')).toEqual({ kind: 'keyed', scope: 'session' })
    await b.fiber.dispose()
    await b.runtime.flush()
    expect(b.runtime.slots.entries('shell.overlay')).toHaveLength(0)
    expect(b.runtime.slots.entries('taolu.workbench.module')).toHaveLength(0)
  })

  it('opens and closes the shared workbench without opening a document tab', async () => {
    const b = await bench()
    const face = b.runtime.slots.entries('conversation.input.left')[0]?.inject?.('session-1') as { onOpenGeo(): void; hooks: { moduleWorkbench: { getSnapshot(): { active: string; open: boolean } } } }
    face.onOpenGeo()
    expect(face.hooks.moduleWorkbench.getSnapshot()).toEqual({ active: 'geo', open: true })
    expect(b.runtime.ctx.sidebarRight.openTab).not.toHaveBeenCalled()
    const overlay = b.runtime.slots.entries('shell.overlay')[0]?.inject?.() as { closeModule(): void; showHistory(): void }
    overlay.closeModule()
    expect(face.hooks.moduleWorkbench.getSnapshot().open).toBe(false)
    overlay.showHistory()
    expect(b.selectPanel).toHaveBeenCalledWith('taolu-research-history')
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
