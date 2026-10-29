// @vitest-environment jsdom
/** Non-blocking default-entry initialization and workspace recovery. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { EntryRoot, type EntryRootProps } from '../src/client/entry/EntryRoot.tsx'
import { createEntryChoiceStore } from '../src/client/entry/store.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

/** Render the shipped component with its real store and a workspace snapshot. */
function mount({
  workspaces = 1,
  chosen = false,
  enterEntry = async () => undefined,
  chooseWorkspace = async () => undefined,
  provisionWorkspace = async () => undefined,
}: {
  workspaces?: number
  chosen?: boolean
  enterEntry?: EntryRootProps['enterEntry']
  chooseWorkspace?: EntryRootProps['chooseWorkspace']
  provisionWorkspace?: EntryRootProps['provisionWorkspace']
} = {}) {
  const instance = createEntryChoiceStore().create()
  if (chosen) instance.actions.choose()
  const locale = new LocaleRuntime(new Context())
  locale.register('taoluResearch', 'en', en)
  const props = {
    wide: true,
    useWorkspaces: (selector: (state: { items: object[] }) => unknown) =>
      selector({ items: Array.from({ length: workspaces }, () => ({})) }),
    useStore: (selector: (state: unknown) => unknown) => selector(instance.store.getSnapshot()),
    enterEntry,
    chooseWorkspace,
    provisionWorkspace,
    t: locale.bind('taoluResearch'),
  } as unknown as EntryRootProps
  return { view: render(<EntryRoot {...props} />), instance, props }
}

describe('automatic research entry', () => {
  it('initializes presales without a mode picker, a change-mode control, or an inert application', async () => {
    document.body.innerHTML = '<div id="root"><div data-app-surface="" /></div>'
    const enterEntry = vi.fn(async () => undefined)
    const { view } = mount({ enterEntry })

    await waitFor(() => { expect(enterEntry).toHaveBeenCalledExactlyOnceWith('shouqian') })
    expect(view.container.innerHTML).toMatchInlineSnapshot('""')
    expect(screen.queryByRole('group', { name: 'Available modes' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Change mode' })).toBeNull()
    expect((document.getElementById('root') as HTMLElement).inert).not.toBe(true)
  })

  it('does not reinitialize a completed entry', () => {
    const enterEntry = vi.fn(async () => undefined)
    const { view } = mount({ chosen: true, enterEntry })

    expect(view.container.innerHTML).toBe('')
    expect(enterEntry).not.toHaveBeenCalled()
  })

  it('initializes only once while a preset selection settles', async () => {
    let release = (): void => {}
    const held = new Promise<void>((resolve) => { release = resolve })
    const enterEntry = vi.fn(async () => { await held; return undefined })
    const { view, props } = mount({ enterEntry })
    view.rerender(<EntryRoot {...props} />)
    expect(enterEntry).toHaveBeenCalledExactlyOnceWith('shouqian')
    release()
    await waitFor(() => { expect(enterEntry).toHaveBeenCalledTimes(1) })
  })

  it('shows a refused preset without covering the workbench', async () => {
    mount({ enterEntry: async () => 'preset refused' })
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe('preset refused') })
    expect(screen.queryByRole('group', { name: 'Available modes' })).toBeNull()
  })

  it.each([new Error('connection dropped'), 'carrier lost'])('shows a rejected preset operation: %s', async (reason) => {
    mount({ enterEntry: () => Promise.reject(reason) })
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe(reason instanceof Error ? reason.message : reason)
    })
  })
})

describe('workspace recovery', () => {
  it('provisions once and keeps manual directory selection available', async () => {
    const provisionWorkspace = vi.fn(async () => undefined)
    const chooseWorkspace = vi.fn(async () => undefined)
    const enterEntry = vi.fn(async () => undefined)
    const { view, props } = mount({ workspaces: 0, provisionWorkspace, chooseWorkspace, enterEntry })

    await waitFor(() => { expect(provisionWorkspace).toHaveBeenCalledOnce() })
    expect(screen.getByText('No workspace is registered yet. Choose a directory to start.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Choose a directory' }))
    await waitFor(() => { expect(chooseWorkspace).toHaveBeenCalledOnce() })
    view.rerender(<EntryRoot {...props} />)
    expect(provisionWorkspace).toHaveBeenCalledOnce()
    expect(enterEntry).not.toHaveBeenCalled()
  })

  it('shows a provisioning refusal with the recovery control', async () => {
    mount({ workspaces: 0, provisionWorkspace: async () => 'read-only home' })
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe('read-only home') })
    expect(screen.getByRole('button', { name: 'Choose a directory' })).toBeTruthy()
  })

  it.each([new Error('connection dropped'), 'carrier lost'])('shows a provisioning rejection: %s', async (reason) => {
    mount({ workspaces: 0, provisionWorkspace: () => Promise.reject(reason) })
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toBe(reason instanceof Error ? reason.message : reason)
    })
  })

  it('shows a failed manual directory selection', async () => {
    mount({ workspaces: 0, chooseWorkspace: async () => { throw new Error('directory unavailable') } })
    fireEvent.click(screen.getByRole('button', { name: 'Choose a directory' }))
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe('directory unavailable') })
  })
})
