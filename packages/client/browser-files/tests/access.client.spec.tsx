// @vitest-environment jsdom
/** Local authorization entry points and exact one-use owner confirmation. */
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Context } from '@deepseek-ai/cordis'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { LocalFilesAccess, type LocalFilesAccessProps } from '../src/client/Access.tsx'
import type { LocalFilesView } from '../src/client/store.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)
function mount(view: Partial<LocalFilesView> = {}, supported = true) {
  const locale = new LocaleRuntime(new Context())
  locale.register('browserFiles', 'en', en)
  const snapshot: LocalFilesView = { connected: false, grants: [], reviews: [], errorCode: null, lastExport: null, ...view }
  const authorize = vi.fn(async () => undefined)
  const decide = vi.fn(async () => {})
  const revoke = vi.fn(async () => {})
  const setDraft = vi.fn()
  const props = {
    sessionId: 'session-local', supported, authorize, decide, revoke, leave: vi.fn(),
    useLocalFiles: (selector: (value: LocalFilesView) => unknown) => selector(snapshot),
    useInput: (selector: (value: unknown) => unknown) => selector({ draft: 'Existing question', phase: 'plain' }),
    inputActions: { setDraft }, t: locale.bind('browserFiles'),
  } as unknown as LocalFilesAccessProps
  render(<LocalFilesAccess {...props} />)
  return { authorize, decide, revoke, setDraft }
}

it('offers separate local read and write actions without submitting a message', async () => {
  const f = mount()
  expect(screen.getAllByRole('button').map(button => button.textContent)).toMatchInlineSnapshot(`
    [
      "Allow local reading",
      "Allow local writing",
      "Add local workspace",
      "Local access",
    ]
  `)
  fireEvent.click(screen.getByRole('button', { name: 'Allow local reading' }))
  expect(f.authorize).toHaveBeenCalledExactlyOnceWith('read')
  expect(f.setDraft).not.toHaveBeenCalled()
  await waitFor(() => { expect(screen.getByRole('button', { name: 'Allow local reading' })).toBeTruthy() })
})

it('explains unsupported browsers instead of falling back to server directories', () => {
  mount({}, false)
  expect((screen.getByRole('button', { name: 'Allow local reading' }) as HTMLButtonElement).disabled).toBe(true)
  expect((screen.getByRole('button', { name: 'Allow local writing' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Local access' }))
  expect(screen.getByRole('alert').textContent).toBe(en.unsupported)
})

it('shows full write text and requires a fresh acknowledgement for its exact request', async () => {
  const text = '# Report\n<not executable markup>\nAll content is shown.'
  const review = { request: { id: 'request-one', grant: { id: 'grant-write', sessionId: 'session-local', mode: 'write', label: 'Reports' }, operation: { kind: 'write', name: 'report.md', text }, limits: { maxReadBytes: 65536, maxWriteBytes: 1048576, maxEntries: 100, maxPathChars: 1024, requestTimeoutMs: 120000 } }, exportName: 'report-00000000-0000-4000-8000-000000000001.md', busy: false }
  const f = mount({ reviews: [review as unknown as LocalFilesView['reviews'][number]] })
  expect(document.querySelector('pre')?.textContent).toBe(text)
  const confirm = screen.getByRole('button', { name: 'Allow this operation' }) as HTMLButtonElement
  expect(confirm.disabled).toBe(true)
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(confirm)
  await waitFor(() => { expect(f.decide).toHaveBeenCalledExactlyOnceWith('request-one', true) })
  cleanup()
  const writing = mount({ reviews: [{ ...review, busy: true } as unknown as LocalFilesView['reviews'][number]] })
  const revoke = screen.getByRole('button', { name: 'Revoke' }) as HTMLButtonElement
  expect(revoke.disabled).toBe(false)
  fireEvent.click(revoke)
  expect(writing.revoke).toHaveBeenCalledExactlyOnceWith('grant-write')
})
