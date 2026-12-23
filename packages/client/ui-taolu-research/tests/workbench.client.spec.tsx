// @vitest-environment jsdom
import { SessionId } from '@deepseek-ai/dsh-session/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { ModuleWorkbench, type ModuleWorkbenchProps } from '../src/client/ModuleWorkbench.tsx'
import { createModuleWorkbenchStore } from '../src/client/workbench-store.ts'
import { en, zh } from '../src/client/locales.ts'
import { MODULE_LABEL_KEYS, TAOLU_MODULES } from '../src/client/modules.ts'

afterEach(cleanup)

function seat(): ModuleWorkbenchProps['t'] {
  const ctx = new Context()
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('zh')
  locale.register('taoluResearch', { zh, en })
  return locale.bind('taoluResearch') as ModuleWorkbenchProps['t']
}

function props(overrides: Partial<ModuleWorkbenchProps> = {}): ModuleWorkbenchProps {
  const view = createModuleWorkbenchStore()
  return {
    useModuleWorkbench: bindSnapshotSelector(view.source),
    openModule: view.actions.open,
    closeModule: view.actions.close,
    showHistory: vi.fn(),
    useSessions: selector => selector({
      current: SessionId('s1'), byId: {}, ids: [], phase: 'ready', subagentsByParent: {}, jobsBySession: {}, currentAddress: undefined,
    }),
    usePanelInfo: selector => selector({ activePanelId: null }),
    useSessionPendingInteraction: (() => new Map()) as ModuleWorkbenchProps['useSessionPendingInteraction'],
    useWorkspaces: selector => selector({ items: [], archivedSessionIds: [], state: 'idle', phase: 'ready', error: null }),
    renderSlot: (_key, _owner, options) => <label>模块草稿<input defaultValue={String(options?.entryKey)} aria-label="模块草稿" /></label>,
    SessionProvider: ({ children }) => <>{children}</>,
    t: seat(),
    ...overrides,
  } as ModuleWorkbenchProps
}

describe('ModuleWorkbench', () => {
  it('opens all twelve workspaces and preserves their local drafts while switching modules', () => {
    const view = createModuleWorkbenchStore()
    view.actions.open('gbd')
    render(<ModuleWorkbench {...props({
      useModuleWorkbench: bindSnapshotSelector(view.source), openModule: view.actions.open, closeModule: view.actions.close,
    })} />)
    expect(document.querySelectorAll('[data-module-workbench]')).toHaveLength(1)
    expect(screen.getAllByLabelText('模块草稿')).toHaveLength(TAOLU_MODULES.length)
    for (const module of TAOLU_MODULES) expect(screen.getAllByText(zh[MODULE_LABEL_KEYS[module.id]]).length).toBeGreaterThan(0)
    const input = screen.getAllByLabelText('模块草稿')[0] as HTMLInputElement
    fireEvent.change(input, { target: { value: '尚未提交的研究主题' } })
    fireEvent.click(screen.getByRole('button', { name: 'GEO 数据' }))
    fireEvent.click(screen.getByRole('button', { name: 'GBD 数据库' }))
    expect((screen.getAllByLabelText('模块草稿')[0] as HTMLInputElement).value).toBe('尚未提交的研究主题')
    fireEvent.click(screen.getByRole('button', { name: zh['workbench.close'] }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('leaves module selection and history to the shared view controller', () => {
    const showHistory = vi.fn()
    const view = createModuleWorkbenchStore()
    view.actions.open('gbd')
    render(<ModuleWorkbench {...props({
      showHistory, useModuleWorkbench: bindSnapshotSelector(view.source), openModule: view.actions.open, closeModule: view.actions.close,
    })} />)
    fireEvent.click(screen.getByRole('button', { name: zh['history.title'] }))
    expect(showHistory).toHaveBeenCalledOnce()
  })
})

