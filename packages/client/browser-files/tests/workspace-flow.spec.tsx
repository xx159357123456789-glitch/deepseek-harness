// @vitest-environment jsdom
/**
 * Behavior tests for the directory-flow occupant in the browser-files client
 * half: each rising `open` edge drives exactly one pick-and-create and
 * reports exactly one owner outcome (picked URI, cancellation, or error).
 * The end-to-end menu adopt chain (owner `createWorkspace({ path })` over a
 * browser URI resolving to its record) additionally depends on
 * TASK-LOCALWS-004 and stays covered by the workspace package's tests.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { LocalWorkspaceFlow } from '../src/client/WorkspaceFlow.tsx'
import type { LocalWorkspaceFlowInjected } from '../src/client/WorkspaceFlow.tsx'

type Owner = Omit<Parameters<typeof LocalWorkspaceFlow>[0], keyof LocalWorkspaceFlowInjected>

function owner(overrides?: Partial<Owner>): { props: Owner; state: { picked: string[]; cancelled: number; errors: string[] } } {
  const state = { picked: [] as string[], cancelled: 0, errors: [] as string[] }
  const props: Owner = {
    open: false,
    busy: false,
    onPicked: (path) => { state.picked.push(path) },
    onCancel: () => { state.cancelled += 1 },
    onError: (message) => { state.errors.push(message) },
    ...overrides,
  }
  return { props, state }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('the browser-files directory-flow occupant', () => {
  it('reports the created workspace URI on one rising open edge', async () => {
    const flow: LocalWorkspaceFlowInjected = { createWorkspaceFolder: async () => 'browser://workspace/uuid-1' }
    const o = owner()
    const view = render(<LocalWorkspaceFlow {...o.props} {...flow} />)
    await act(async () => { view.rerender(<LocalWorkspaceFlow {...o.props} {...flow} open />) })
    expect(o.state.picked).toEqual(['browser://workspace/uuid-1'])
    expect(o.state.cancelled).toBe(0)
    expect(o.state.errors).toEqual([])
  })

  it('reports cancellation when the user dismisses the chooser', async () => {
    const flow: LocalWorkspaceFlowInjected = { createWorkspaceFolder: async () => null }
    const o = owner()
    const view = render(<LocalWorkspaceFlow {...o.props} {...flow} />)
    await act(async () => { view.rerender(<LocalWorkspaceFlow {...o.props} {...flow} open />) })
    expect(o.state.cancelled).toBe(1)
    expect(o.state.picked).toEqual([])
  })

  it('reports the message of a failed flow and never adopts', async () => {
    const flow: LocalWorkspaceFlowInjected = { createWorkspaceFolder: async () => { throw new Error('HTTPS required') } }
    const o = owner()
    const view = render(<LocalWorkspaceFlow {...o.props} {...flow} />)
    await act(async () => { view.rerender(<LocalWorkspaceFlow {...o.props} {...flow} open />) })
    expect(o.state.errors).toEqual(['HTTPS required'])
    expect(o.state.picked).toEqual([])
    expect(o.state.cancelled).toBe(0)
  })

  it('runs exactly one pick per open even across re-renders, and re-arms after the owner closes', async () => {
    const createWorkspaceFolder = vi.fn(async () => 'browser://workspace/uuid-2')
    const o = owner()
    const view = render(<LocalWorkspaceFlow {...o.props} createWorkspaceFolder={createWorkspaceFolder} />)
    await act(async () => { view.rerender(<LocalWorkspaceFlow {...o.props} open createWorkspaceFolder={createWorkspaceFolder} />) })
    await act(async () => { view.rerender(<LocalWorkspaceFlow {...o.props} open busy createWorkspaceFolder={createWorkspaceFolder} />) })
    expect(createWorkspaceFolder).toHaveBeenCalledTimes(1)
    await act(async () => { view.rerender(<LocalWorkspaceFlow {...o.props} createWorkspaceFolder={createWorkspaceFolder} />) })
    await act(async () => { view.rerender(<LocalWorkspaceFlow {...o.props} open createWorkspaceFolder={createWorkspaceFolder} />) })
    expect(createWorkspaceFolder).toHaveBeenCalledTimes(2)
  })
})
