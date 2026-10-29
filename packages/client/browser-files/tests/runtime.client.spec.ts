/** Browser ownership and one-use confirmation around the private request stream. */
import { describe, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { BrowserFilesRuntime, type BrowserFilesApi } from '../src/client/runtime.ts'
import type { LocalDirectoryHandle } from '../src/client/filesystem.ts'
import type { BrowserFileChannel, BrowserFileFrame, BrowserFileGrant, BrowserFileReply, BrowserFileRequest } from '../src/types.ts'
import type { LocalFilesView } from '../src/client/store.ts'

/** Resolve on a real viewing-source transition, not on a fixed sleep. */
async function state(runtime: BrowserFilesRuntime, predicate: (view: LocalFilesView) => boolean): Promise<void> {
  if (predicate(runtime.view.getSnapshot())) return
  await new Promise<void>((resolve) => { const release = runtime.view.subscribe(() => { if (predicate(runtime.view.getSnapshot())) { release(); resolve() } }) })
}
function fixture() {
  const sessionId = 'session-local' as SessionId
  const frames: BrowserFileFrame[] = []
  let wake = (): void => {}
  let ended = false
  let serial = 0
  const replies: BrowserFileReply[] = []
  const channel = { id: 'channel', secret: 'private-only', limits: { maxReadBytes: 65536, maxWriteBytes: 1048576, maxEntries: 100, maxPathChars: 1024, requestTimeoutMs: 120000 } } as BrowserFileChannel
  const getFileHandle = vi.fn(async () => ({ kind: 'file', name: 'input.txt', getFile: async () => ({ size: 4, lastModified: 1, slice: () => new Blob(['data']) }) }))
  const handle = { kind: 'directory', name: 'chosen', queryPermission: async () => 'granted', getFileHandle } as unknown as LocalDirectoryHandle
  const api = {
    open: async () => ({ ok: true, value: channel }),
    async *watch(_id: unknown, _secret: unknown, signal: AbortSignal) {
      const stop = (): void => { ended = true; wake() }
      signal.addEventListener('abort', stop, { once: true })
      try {
        yield { kind: 'ready' }
        while (!ended) {
          const frame = frames.shift()
          if (frame !== undefined) { yield frame; continue }
          await new Promise<void>((resolve) => { wake = resolve })
        }
      } finally { signal.removeEventListener('abort', stop) }
    },
    grant: async (_id: unknown, _secret: unknown, owner: SessionId, mode: 'read' | 'write', label: string) => ({ ok: true, value: { id: `grant-${++serial}`, sessionId: owner, mode, label } }),
    revoke: vi.fn(async () => ({ ok: true, value: { accepted: true } })),
    reply: vi.fn(async (_id: unknown, _secret: unknown, _request: unknown, reply: BrowserFileReply) => { replies.push(reply); return { ok: true, value: { accepted: true } } }),
    close: async () => { ended = true; wake(); return { ok: true, value: { accepted: true } } },
  } as unknown as BrowserFilesApi
  const runtime = new BrowserFilesRuntime(api, () => sessionId, async () => handle)
  const emit = (frame: BrowserFileFrame): void => { frames.push(frame); wake() }
  const request = (grant: BrowserFileGrant): BrowserFileRequest => ({ id: `request-${serial}` as BrowserFileRequest['id'], grant, operation: { kind: 'read', path: 'input.txt', offset: 0, length: 4, encoding: 'utf8' }, limits: channel.limits })
  return { runtime, api, sessionId, getFileHandle, replies, emit, request, disconnect: () => { ended = true; wake() } }
}

describe('authorizing browser runtime', () => {
  it('keeps read and write grants separate and reads nothing before explicit confirmation', async () => {
    const f = fixture()
    try {
      const read = (await f.runtime.authorize(f.sessionId, 'read'))!
      const write = (await f.runtime.authorize(f.sessionId, 'write'))!
      expect([read.mode, write.mode]).toEqual(['read', 'write'])
      const request = f.request(read)
      f.emit({ kind: 'request', request })
      await state(f.runtime, view => view.reviews.length === 1)
      expect(f.getFileHandle).not.toHaveBeenCalled()
      await f.runtime.decide(request.id, true)
      expect(f.replies).toEqual([{ ok: true, value: { kind: 'read', path: 'input.txt', size: 4, modifiedAt: 1, offset: 0, bytes: 4, nextOffset: 4, eof: true, encoding: 'utf8', content: 'data' } }])
    } finally { await f.runtime.dispose() }
  })

  it('denies without touching files and drops revoked pending authority immediately', async () => {
    const f = fixture()
    try {
      const grant = (await f.runtime.authorize(f.sessionId, 'read'))!
      const first = f.request(grant)
      f.emit({ kind: 'request', request: first })
      await state(f.runtime, view => view.reviews.length === 1)
      await f.runtime.decide(first.id, false)
      expect(f.replies[0]).toMatchObject({ ok: false, code: 'DENIED' })
      const second = { ...first, id: 'second' as BrowserFileRequest['id'] }
      f.emit({ kind: 'request', request: second })
      await state(f.runtime, view => view.reviews.length === 1)
      await f.runtime.revoke(grant.id)
      await f.runtime.decide(second.id, true)
      expect(f.runtime.view.getSnapshot().grants).toHaveLength(0)
      expect(f.getFileHandle).not.toHaveBeenCalled()
    } finally { await f.runtime.dispose() }
  })

  it('forgets all handles on disconnect and never restores them from stream history', async () => {
    const f = fixture()
    try {
      await f.runtime.authorize(f.sessionId, 'read')
      f.disconnect()
      await state(f.runtime, view => !view.connected)
      expect(f.runtime.view.getSnapshot()).toMatchObject({ grants: [], reviews: [], errorCode: 'DISCONNECTED' })
      expect(f.getFileHandle).not.toHaveBeenCalled()
    } finally { await f.runtime.dispose() }
  })
})
