/** Real runtime chain: exact-identity grants, a confirmed workspaceWrite landing exactly `name`, and a read back of the same bytes. Only the picker and its handle are doubled. */
import { describe, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { Agent, AgentRegistry } from '@deepseek-ai/dsh-agent'
import { BrowserFileBroker } from '../src/broker.ts'
import { Config } from '../src/index.ts'
import { BrowserFilesRuntime, type BrowserFilesApi } from '../src/client/runtime.ts'
import type { LocalDirectoryHandle } from '../src/client/filesystem.ts'
import type { BrowserFileFrame, BrowserFileGrant, BrowserFileReply } from '../src/types.ts'

const URI = `browser://workspace/33333333-2222-4333-8444-555555555555`
const OWNER = 'session-a' as SessionId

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
    const live = new Map([[a.id, a]])
    const roots = new Set([a])
    const broker = new BrowserFileBroker({ get: id => live.get(id as never), roots: () => [...roots] }, Config({ requestTimeoutMs: 15000 }))
    const channel = broker.open()

    // The browser side is the REAL runtime: real grant RPCs, real stream pump,
    // real reviews, and real executeLocalOperation against the handle double.
    const api = {
      open: async () => ({ ok: true as const, value: channel }),
      // Transparently serve the REAL broker stream: the channel only becomes
      // watching (grantable) through broker.watch, exactly as on the wire.
      watch: (_id: unknown, _secret: unknown, signal: AbortSignal): AsyncGenerator<BrowserFileFrame> =>
        broker.watch(channel.id, channel.secret as never, signal),
      // The grant RPC really registers on the host side and returns the
      // server-minted grant, exactly as the wire round-trip does.
      grant: async (_id: unknown, _secret: unknown, owner: SessionId, mode: 'read' | 'write', label: string, workspaceUri?: string) =>
        ({ ok: true as const, value: broker.grant(channel.id, channel.secret as never, owner, mode, label, workspaceUri) }),
      revoke: vi.fn(async () => ({ ok: true as const, value: { accepted: true } })),
      reply: (_id: unknown, _secret: unknown, requestId: unknown, reply: BrowserFileReply) => {
        try {
          const accepted = broker.reply(channel.id, channel.secret, requestId as never, reply).accepted
          return Promise.resolve({ ok: accepted, value: { accepted: true } })
        } catch {
          // A refused reply settles the operation through the broker's own failure path.
          return Promise.resolve({ ok: false, value: { accepted: false } })
        }
      },
      close: async () => ({ ok: true as const, value: { accepted: true } }),
    } as unknown as BrowserFilesApi
    const runtime = new BrowserFilesRuntime(api, () => OWNER, undefined)

    try {
      // Grants bind the exact live session and workspace identity.
      const label = await runtime.authorizeWorkspace(OWNER, handle, URI)
      expect(label).toBe('chosen')
      broker.grant(channel.id, channel.secret as never, a.id, 'read', 'chosen', URI)
      broker.grant(channel.id, channel.secret as never, a.id, 'write', 'chosen', URI)
      expect(broker.findGrant(a, 'write', URI)).toBeDefined()
      expect(broker.findGrant(a, 'write', `browser://workspace/44444444-2222-4333-8444-555555555555`)).toBeUndefined()

      // The session's ordinary tools route through the broker with a workspaceWrite.
      const grantId = broker.findGrant(a, 'write', URI)!
      const pending = broker.request(a, grantId, { kind: 'workspaceWrite', name: 'report.md', text: '真实内容' }, new AbortController().signal)
      // Surface the review exactly as the pump would, then approve it once.
      await vi.waitFor(() => expect(runtime.view.getSnapshot().reviews.length).toBe(1))
      const review = runtime.view.getSnapshot().reviews[0]!
      expect(review.request.operation).toMatchObject({ kind: 'workspaceWrite', name: 'report.md' })
      expect(review.exportName).toBe('report.md')
      await runtime.decide(review.request.id, true)
      const writeValue = await pending
      expect(writeValue).toMatchObject({ kind: 'write', name: 'report.md' })

      // The bytes really landed under the requested name with the exact text.
      expect(files.get('report.md')).toBe('真实内容')

      // Reading the same target through the same grant returns the same content.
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
