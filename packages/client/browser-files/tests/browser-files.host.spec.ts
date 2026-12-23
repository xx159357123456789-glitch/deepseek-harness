/** Private broker authority, bounded results, and deterministic cancellation lifecycle. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import Schema from '@deepseek-ai/schemastery'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { BrowserFileBroker } from '../src/broker.ts'
import { Config } from '../src/index.ts'
import type { BrowserFileChannel, BrowserFileFrame, BrowserFileOperation, BrowserFileReply } from '../src/types.ts'

const owned: BrowserFileBroker[] = []
afterEach(() => {
  for (const broker of owned.splice(0)) broker.dispose()
  vi.useRealTimers()
})

function root(id: string): Agent {
  return { id: id as SessionId, session: { id: id as SessionId, header: {} } } as unknown as Agent
}

function fixture(overrides: Partial<Config> = {}) {
  const a = root('a')
  const b = root('b')
  const live = new Map([[a.id, a], [b.id, b]])
  const roots = new Set([a, b])
  const config = Config(Object.assign(Config(), overrides))
  const broker = new BrowserFileBroker({ get: id => live.get(id), roots: () => [...roots] }, config)
  owned.push(broker)
  return { broker, a, b, live, roots, config }
}

async function watch(broker: BrowserFileBroker) {
  const channel = broker.open()
  const controller = new AbortController()
  const stream = broker.watch(channel.id, channel.secret, controller.signal)
  expect(await stream.next()).toEqual({ done: false, value: { kind: 'ready' } })
  return { channel, controller, stream }
}

async function nextRequest(stream: AsyncGenerator<BrowserFileFrame>) {
  const frame = await stream.next()
  if (frame.done || frame.value.kind !== 'request') throw new Error('Expected private operation frame')
  return frame.value.request
}

const list: BrowserFileOperation = { kind: 'list', path: '' }
const listed: BrowserFileReply = { ok: true, value: { kind: 'list', path: '', entries: [], truncated: false } }
function answer(broker: BrowserFileBroker, channel: BrowserFileChannel, id: string, reply = listed) {
  return broker.reply(channel.id, channel.secret, id as never, reply)
}

describe('browser-local private broker', () => {
  it('keeps channels, grants, and replies separate and requires the channel secret', async () => {
    const { broker, a, b } = fixture()
    const first = await watch(broker)
    const second = await watch(broker)
    const grant = broker.grant(first.channel.id, first.channel.secret, a.id, 'read', 'Folder')
    expect(() => broker.grant(first.channel.id, second.channel.secret, a.id, 'read', 'Folder')).toThrow('unavailable')
    expect(() => broker.close(first.channel.id, second.channel.secret)).toThrow('unavailable')
    expect(() => broker.watch(first.channel.id, second.channel.secret, new AbortController().signal)).toThrow('unavailable')
    await expect(broker.watch(first.channel.id, first.channel.secret, new AbortController().signal).next()).rejects.toThrow('unavailable')
    expect(broker.revoke(second.channel.id, second.channel.secret, grant.id)).toEqual({ accepted: false })
    await expect(broker.request(b, grant.id, list, new AbortController().signal)).rejects.toThrow('unavailable')
    const pending = broker.request(a, grant.id, list, new AbortController().signal)
    const request = await nextRequest(first.stream)
    expect(answer(broker, second.channel, request.id)).toEqual({ accepted: false })
    expect(answer(broker, first.channel, request.id)).toEqual({ accepted: true })
    expect(answer(broker, first.channel, request.id)).toEqual({ accepted: false })
    await expect(pending).resolves.toEqual(listed.ok ? listed.value : undefined)
    first.controller.abort()
    second.controller.abort()
    expect(await first.stream.next()).toEqual({ done: true, value: undefined })
    expect(await second.stream.next()).toEqual({ done: true, value: undefined })
  })

  it('separates modes and binds the exact live root Agent and Session, not an id or fork', async () => {
    const { broker, a, b, live, roots } = fixture()
    const { channel, controller, stream } = await watch(broker)
    const read = broker.grant(channel.id, channel.secret, a.id, 'read', 'Source')
    const write = broker.grant(channel.id, channel.secret, a.id, 'write', 'Exports')
    await expect(broker.request(a, read.id, { kind: 'write', name: 'a.txt', text: '' }, new AbortController().signal)).rejects.toThrow('unavailable')
    await expect(broker.request(a, write.id, list, new AbortController().signal)).rejects.toThrow('unavailable')
    await expect(broker.request(a, write.id, { kind: 'read', path: 'a.txt', offset: 0, length: 1, encoding: 'utf8' }, new AbortController().signal)).rejects.toThrow('unavailable')
    await expect(broker.request(root('a'), read.id, list, new AbortController().signal)).rejects.toThrow('unavailable')
    await expect(broker.request(b, read.id, list, new AbortController().signal)).rejects.toThrow('unavailable')
    roots.delete(b)
    expect(() => broker.grant(channel.id, channel.secret, b.id, 'read', 'Child')).toThrow('unavailable')
    live.set(a.id, root('a'))
    await expect(broker.request(a, read.id, list, new AbortController().signal)).rejects.toThrow('unavailable')
    live.set(a.id, a)
    const originalSession = a.session
    Object.assign(a, { session: { ...originalSession } })
    await expect(broker.request(a, read.id, list, new AbortController().signal)).rejects.toThrow('unavailable')
    Object.assign(a, { session: originalSession })
    const pending = broker.request(a, read.id, list, new AbortController().signal)
    const request = await nextRequest(stream)
    live.delete(a.id)
    const rejected = expect(pending).rejects.toThrow('cancelled')
    expect(answer(broker, channel, request.id)).toEqual({ accepted: false })
    await rejected
    controller.abort()
    await stream.next()
  })

  it.each(['abort', 'timeout', 'revoke', 'disconnect'] as const)('%s rejects pending work and refuses stale replies', async (reason) => {
    vi.useFakeTimers()
    const { broker, a } = fixture({ requestTimeoutMs: 25 })
    const { channel, stream, controller } = await watch(broker)
    const grant = broker.grant(channel.id, channel.secret, a.id, 'read', 'Folder')
    const requestController = new AbortController()
    const pending = broker.request(a, grant.id, list, requestController.signal)
    const rejected = expect(pending).rejects.toThrow(reason === 'timeout' ? 'timed out' : 'cancelled')
    const request = await nextRequest(stream)
    if (reason === 'abort') requestController.abort()
    else if (reason === 'timeout') await vi.advanceTimersByTimeAsync(25)
    else if (reason === 'revoke') broker.revoke(channel.id, channel.secret, grant.id)
    else controller.abort()
    await rejected
    if (reason === 'disconnect') {
      expect(() => answer(broker, channel, request.id)).toThrow('unavailable')
      expect(await stream.next()).toEqual({ done: true, value: undefined })
    } else {
      expect(answer(broker, channel, request.id)).toEqual({ accepted: false })
      expect((await stream.next()).value).toEqual({ kind: 'cancel', requestId: request.id })
      controller.abort()
      await stream.next()
    }
    expect(vi.getTimerCount()).toBe(0)
  })

  it('expires unopened channels and bounds pending work including undelivered cancellations', async () => {
    vi.useFakeTimers()
    const { broker, a } = fixture({ maxChannels: 1, maxPendingPerChannel: 1, channelOpenTimeoutMs: 10 })
    const unopened = broker.open()
    expect(() => broker.grant(unopened.id, unopened.secret, a.id, 'read', 'Folder')).toThrow('unavailable')
    expect(() => broker.open()).toThrow('unavailable')
    await vi.advanceTimersByTimeAsync(10)
    expect(() => broker.close(unopened.id, unopened.secret)).toThrow('unavailable')
    const { channel, stream, controller } = await watch(broker)
    const grant = broker.grant(channel.id, channel.secret, a.id, 'read', 'Folder')
    const abort = new AbortController()
    const pending = broker.request(a, grant.id, list, abort.signal)
    const rejected = expect(pending).rejects.toThrow('cancelled')
    const request = await nextRequest(stream)
    await expect(broker.request(a, grant.id, list, controller.signal)).rejects.toThrow('pending operations')
    abort.abort()
    await rejected
    await expect(broker.request(a, grant.id, list, controller.signal)).rejects.toThrow('pending operations')
    expect((await stream.next()).value).toEqual({ kind: 'cancel', requestId: request.id })
    const next = broker.request(a, grant.id, list, controller.signal)
    const nextRejected = expect(next).rejects.toThrow('cancelled')
    broker.close(channel.id, channel.secret)
    await nextRejected
    await stream.next()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('validates complete browser results before accepting and snapshots queued operations', async () => {
    const { broker, a } = fixture({ maxReadBytes: 4, maxWriteBytes: 4, maxEntries: 1 })
    const { channel, stream, controller } = await watch(broker)
    const grant = broker.grant(channel.id, channel.secret, a.id, 'read', 'Folder')
    const operation = { kind: 'read' as const, path: 'a.txt', offset: 0, length: 4, encoding: 'utf8' as const }
    const pending = broker.request(a, grant.id, operation, controller.signal)
    operation.path = 'changed.txt'
    const request = await nextRequest(stream)
    expect(request.operation).toMatchObject({ path: 'a.txt' })
    const valid: BrowserFileReply = { ok: true, value: { kind: 'read', path: 'a.txt', size: 4, modifiedAt: 0,
      offset: 0, bytes: 4, nextOffset: 4, eof: true, encoding: 'utf8', content: 'text' } }
    expect(answer(broker, channel, request.id, listed)).toEqual({ accepted: false })
    if (!valid.ok || valid.value.kind !== 'read') throw new Error('Invalid fixture')
    expect(answer(broker, channel, request.id, { ok: true, value: { ...valid.value, content: 'x'.repeat(13) } })).toEqual({ accepted: false })
    expect(answer(broker, channel, request.id, { ok: true, value: { ...valid.value, nextOffset: 100 } })).toEqual({ accepted: false })
    expect(answer(broker, channel, request.id, { ok: true, value: { ...valid.value, encoding: 'base64' } })).toEqual({ accepted: false })
    expect(answer(broker, channel, request.id, valid)).toEqual({ accepted: true })
    await expect(pending).resolves.toEqual(valid.value)
    await expect(broker.request(a, grant.id, { kind: 'read', path: 'a', offset: Number.MAX_SAFE_INTEGER, length: 1, encoding: 'utf8' }, controller.signal)).rejects.toThrow('byte offset')
    await expect(broker.request(a, grant.id, { kind: 'read', path: 'a', offset: 0, length: 5, encoding: 'utf8' }, controller.signal)).rejects.toThrow('byte offset')
    const write = broker.grant(channel.id, channel.secret, a.id, 'write', 'Exports')
    await expect(broker.request(a, write.id, { kind: 'write', name: 'a.txt', text: '你好' }, controller.signal)).rejects.toThrow('byte cap')
    await expect(broker.request(a, write.id, { kind: 'write', name: '../a.txt', text: '' }, controller.signal)).rejects.toThrow('relative path')
    controller.abort()
    await stream.next()
  })

  it('rejects oversized listings, noncanonical base64, and inconsistent write receipts', async () => {
    const { broker, a } = fixture({ maxEntries: 1, maxReadBytes: 4 })
    const { channel, stream, controller } = await watch(broker)
    const read = broker.grant(channel.id, channel.secret, a.id, 'read', 'Source')
    const listing = broker.request(a, read.id, list, controller.signal)
    const listingRequest = await nextRequest(stream)
    const entry = { name: 'a.txt', kind: 'file' as const, size: null }
    expect(answer(broker, channel, listingRequest.id, { ok: true, value: { kind: 'list', path: '', entries: [entry, entry], truncated: false } })).toEqual({ accepted: false })
    expect(answer(broker, channel, listingRequest.id, listed)).toEqual({ accepted: true })
    await listing
    const binary = broker.request(a, read.id, { kind: 'read', path: 'a.txt', offset: 0, length: 4, encoding: 'base64' }, controller.signal)
    const binaryRequest = await nextRequest(stream)
    const binaryValue = { kind: 'read' as const, path: 'a.txt', size: 4, modifiedAt: 0, offset: 0, bytes: 4,
      nextOffset: 4, eof: true, encoding: 'base64' as const, content: 'dGV4dB==' }
    expect(answer(broker, channel, binaryRequest.id, { ok: true, value: binaryValue })).toEqual({ accepted: false })
    expect(answer(broker, channel, binaryRequest.id, { ok: true, value: { ...binaryValue, content: 'dGV4dA==' } })).toEqual({ accepted: true })
    await binary
    const write = broker.grant(channel.id, channel.secret, a.id, 'write', 'Export')
    const exported = broker.request(a, write.id, { kind: 'workspaceWrite', name: 'a.txt', text: 'hi' }, controller.signal)
    const writeRequest = await nextRequest(stream)
    expect(answer(broker, channel, writeRequest.id, { ok: true, value: { kind: 'write', name: 'a.txt', bytes: 3 } })).toEqual({ accepted: false })
    expect(answer(broker, channel, writeRequest.id, { ok: true, value: { kind: 'write', name: 'foreign.txt', bytes: 2 } })).toEqual({ accepted: false })
    expect(answer(broker, channel, writeRequest.id, { ok: true, value: { kind: 'write', name: 'a-not-a-uuid.txt', bytes: 2 } })).toEqual({ accepted: false })
    expect(answer(broker, channel, writeRequest.id, { ok: true, value: { kind: 'write', name: 'a-00000000-0000-4000-8000-000000000001.txt', bytes: 2 } })).toEqual({ accepted: false })
    expect(answer(broker, channel, writeRequest.id, { ok: true, value: { kind: 'write', name: 'a.txt', bytes: 2 } })).toEqual({ accepted: true })
    await exported
    controller.abort()
    await stream.next()
  })

  it('iterator return interrupts an idle next and revokes authority without an AbortSignal', async () => {
    const { broker, a } = fixture()
    const { channel, stream } = await watch(broker)
    const grant = broker.grant(channel.id, channel.secret, a.id, 'read', 'Folder')
    const pending = broker.request(a, grant.id, list, new AbortController().signal)
    const rejected = expect(pending).rejects.toThrow('cancelled')
    const request = await nextRequest(stream)
    const waiting = stream.next()
    const ended = stream.return(undefined)
    await rejected
    await expect(broker.request(a, grant.id, list, new AbortController().signal)).rejects.toThrow('unavailable')
    expect(() => answer(broker, channel, request.id)).toThrow('unavailable')
    expect(await waiting).toEqual({ done: true, value: undefined })
    expect(await ended).toEqual({ done: true, value: undefined })
  })

  it('revokes Agent-owned grants and sanitizes browser failures', async () => {
    const { broker, a } = fixture()
    const { channel, stream, controller } = await watch(broker)
    const grant = broker.grant(channel.id, channel.secret, a.id, 'read', 'Folder')
    const first = broker.request(a, grant.id, list, controller.signal)
    const firstRejected = expect(first).rejects.toThrow('browser owner declined')
    const request = await nextRequest(stream)
    expect(answer(broker, channel, request.id, { ok: false, code: 'NotFoundError', message: 'C:\\private\\secret.txt' })).toEqual({ accepted: true })
    await firstRejected
    const pending = broker.request(a, grant.id, list, controller.signal)
    const rejected = expect(pending).rejects.toThrow('cancelled')
    await nextRequest(stream)
    broker.forgetAgent(a)
    await rejected
    await expect(broker.request(a, grant.id, list, controller.signal)).rejects.toThrow('unavailable')
    controller.abort()
    await stream.next()
    broker.dispose()
    expect(() => broker.open()).toThrow('unavailable')
  })
})

describe('browser file deployment configuration', () => {
  it('defaults every tunable and rejects unsafe untrusted values', () => {
    expect(Config()).toEqual({ maxReadBytes: 65536, maxWriteBytes: 1048576, maxEntries: 100, maxPathChars: 1024,
      requestTimeoutMs: 120000, maxChannels: 64, maxPendingPerChannel: 4, channelOpenTimeoutMs: 30000 })
    for (const invalid of [{ maxReadBytes: 0 }, { maxEntries: 1.5 }, { maxChannels: NaN }, { maxPendingPerChannel: Infinity },
      { maxWriteBytes: '100' }, { channelOpenTimeoutMs: 2147483648 }]) expect(() => Schema.resolve(invalid, Config, {})).toThrow()
  })
})
