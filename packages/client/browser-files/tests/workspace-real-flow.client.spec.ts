import { describe, expect, it, vi } from 'vitest'
import type {} from '@deepseek-ai/dsh-client-browser-files/remote'
import { SessionId } from '@deepseek-ai/dsh-session/types'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { BrowserFileBroker } from '../src/broker.ts'
import { Config } from '../src/index.ts'
import { BrowserFilesRuntime, type BrowserFilesApi } from '../src/client/runtime.ts'
import type { LocalDirectoryHandle } from '../src/client/filesystem.ts'

const URI = 'browser://workspace/33333333-2222-4333-8444-555555555555'
const OWNER = SessionId('session-a')

/** In-memory directory handle standing in for the browser's File System Access handle. */
function memoryHandle() {
  const files = new Map<string, string>()
  const handle: LocalDirectoryHandle = {
    kind: 'directory',
    name: 'chosen',
    queryPermission: async () => 'granted',
    getDirectoryHandle: async () => handle,
    getFileHandle: async (name: string, options?: { create: boolean }) => {
      if (!files.has(name)) {
        if (options?.create !== true) throw Object.assign(new Error('not found'), { name: 'NotFoundError' })
        files.set(name, '')
      }
      return {
        kind: 'file', name,
        getFile: async () => { const text = files.get(name) ?? ''; const bytes = new TextEncoder().encode(text).byteLength; return { size: bytes, lastModified: 1, slice: () => new Blob([text]) } },
        createWritable: async () => ({
          write: async (bytes: Uint8Array) => { files.set(name, new TextDecoder().decode(bytes)) },
          close: async () => {},
          abort: async () => {},
        }),
      }
    },
    entries: async function* () { for (const [name] of files) yield [name, handle] as const },
  }
  return { files, handle }
}

describe('the real browser-files write and read-back chain', () => {
  it('lands the exact requested name and reads back identical content through the real runtime', { timeout: 15000 }, async () => {
    const { files, handle } = memoryHandle()
    const a = { id: OWNER, session: { id: OWNER, header: { cwd: URI } } } as unknown as Agent
    const broker = new BrowserFileBroker({
      get: id => id === OWNER ? a : undefined,
      roots: () => [a],
    }, { ...Config(), requestTimeoutMs: 15000 })
    const api: BrowserFilesApi = {
      open: async () => ({ ok: true, value: broker.open() }),
      watch: (id, secret, signal) => broker.watch(id, secret, signal ?? new AbortController().signal),
      grant: async (...args) => ({ ok: true, value: broker.grant(...args) }),
      revoke: async (...args) => ({ ok: true, value: broker.revoke(...args) }),
      reply: async (...args) => ({ ok: true, value: broker.reply(...args) }),
      close: async (...args) => ({ ok: true, value: broker.close(...args) }),
    }
    const runtime = new BrowserFilesRuntime(api, () => OWNER, undefined)

    try {
      const label = await runtime.authorizeWorkspace(OWNER, handle, URI)
      expect(label).toBe('chosen')
      expect(broker.findGrant(a, 'write', URI)).toBeDefined()
      expect(broker.findGrant(a, 'write', 'browser://workspace/44444444-2222-4333-8444-555555555555')).toBeUndefined()

      const grantId = broker.findGrant(a, 'write', URI)!
      const pending = broker.request(a, grantId, { kind: 'workspaceWrite', name: 'report.md', text: '真实内容' }, new AbortController().signal)
      await vi.waitFor(() => expect(runtime.view.getSnapshot().reviews.length).toBe(1))
      const review = runtime.view.getSnapshot().reviews[0]!
      expect(review.request.operation).toMatchObject({ kind: 'workspaceWrite', name: 'report.md' })
      expect(review.exportName).toBe('report.md')
      await runtime.decide(review.request.id, true)
      const writeValue = await pending
      expect(writeValue).toMatchObject({ kind: 'write', name: 'report.md' })

      expect(files.get('report.md')).toBe('真实内容')

      const readPending = broker.request(a, broker.findGrant(a, 'read', URI)!, { kind: 'read', path: 'report.md', offset: 0, length: 65536, encoding: 'utf8' }, new AbortController().signal)
      await vi.waitFor(() => expect(runtime.view.getSnapshot().reviews.length).toBe(1))
      const readReview = runtime.view.getSnapshot().reviews[0]!
      await runtime.decide(readReview.request.id, true)
      const read = await readPending
      if (read.kind !== 'read') throw new Error(`expected a read value, got ${read.kind}`)
      expect(read.content).toBe('真实内容')
      expect(read.eof).toBe(true)
    } finally {
      await runtime.dispose()
      broker.dispose()
    }
  })
})
