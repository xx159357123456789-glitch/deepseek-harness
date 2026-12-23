// @vitest-environment jsdom
/** Cold-start entry waits for authoritative Workspace discovery before creating or selecting anything. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'
import type { WorkspaceSnapshot } from '@deepseek-ai/dsh-api-workspace-controller/client'
import { EntryRoot, type EntryRootProps } from '../src/client/entry/EntryRoot.tsx'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

function fixture() {
  let snapshot: WorkspaceSnapshot = { phase: 'pending', state: 'loading', items: [], archivedSessionIds: [], error: null }
  const enterEntry = vi.fn(async () => undefined)
  const provisionWorkspace = vi.fn(async () => undefined)
  // Unused framework seats are omitted; the component consumes only these shares.
  const props = {
    useWorkspaces: (select: (value: WorkspaceSnapshot) => unknown) => select(snapshot),
    useStore: (select: (value: { chosen: boolean }) => unknown) => select({ chosen: false }),
    enterEntry, provisionWorkspace, chooseWorkspace: vi.fn(async () => undefined),
    t: (key: keyof typeof en) => en[key],
  } as EntryRootProps
  return { props, enterEntry, provisionWorkspace, publish: (value: WorkspaceSnapshot) => { snapshot = value } }
}

describe('presales entry readiness', () => {
  it('does not provision an empty pending snapshot and enters presales after existing workspaces arrive', async () => {
    const f = fixture()
    const view = render(<EntryRoot {...f.props} />)
    expect(f.enterEntry).not.toHaveBeenCalled()
    expect(f.provisionWorkspace).not.toHaveBeenCalled()
    expect(view.queryByRole('button')).toBeNull()
    f.publish({ phase: 'ready', state: 'idle', archivedSessionIds: [], error: null, items: [{
      origin: 'host', workspaceId: 'existing' as WorkspaceSnapshot['items'][number]['workspaceId'],
      path: '/workspace', title: 'Workspace', sessionIds: [],
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    }] })
    view.rerender(<EntryRoot {...f.props} />)
    await waitFor(() => { expect(f.enterEntry).toHaveBeenCalledExactlyOnceWith('shouqian') })
    expect(f.provisionWorkspace).not.toHaveBeenCalled()
  })

  it('offers recovery and provisions only when a ready snapshot confirms no workspace', async () => {
    const f = fixture()
    const view = render(<EntryRoot {...f.props} />)
    expect(f.provisionWorkspace).not.toHaveBeenCalled()
    f.publish({ phase: 'ready', state: 'idle', items: [], archivedSessionIds: [], error: null })
    view.rerender(<EntryRoot {...f.props} />)
    await waitFor(() => { expect(f.provisionWorkspace).toHaveBeenCalledOnce() })
    expect(view.getByRole('button', { name: 'Choose a directory' })).toBeTruthy()
    expect(f.enterEntry).not.toHaveBeenCalled()
  })
})
