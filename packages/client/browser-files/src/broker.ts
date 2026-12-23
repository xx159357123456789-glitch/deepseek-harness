/** Private, memory-only browser channels; no filesystem access or broadcast events. */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { Agent, AgentRegistry } from '@deepseek-ai/dsh-agent'
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import { assertNever } from '@deepseek-ai/dsh-util-values'
import { browserPathParts, BrowserFileProtocolError, validateBrowserOperation } from './protocol.ts'
import type { Config } from './index.ts'
import type {
  BrowserFileAck, BrowserFileChannel, BrowserFileChannelId, BrowserFileChannelSecret, BrowserFileEntry,
  BrowserFileFrame, BrowserFileGrant, BrowserFileGrantId, BrowserFileLimits, BrowserFileMode,
  BrowserFileOperation, BrowserFileReply, BrowserFileRequestId, BrowserFileValue,
} from './types.ts'

interface GrantBinding {
  readonly grant: BrowserFileGrant
  readonly channel: Channel
  readonly agent: Agent
  readonly session: Session
}

interface Pending {
  readonly binding: GrantBinding
  readonly operation: BrowserFileOperation
  readonly signal: AbortSignal
  readonly resolve: (value: BrowserFileValue) => void
  readonly reject: (error: Error) => void
  readonly timer: ReturnType<typeof setTimeout>
  readonly deadline: number
  readonly abort: () => void
}

interface Channel {
  readonly id: BrowserFileChannelId
  readonly secret: BrowserFileChannelSecret
  readonly grants: Set<BrowserFileGrantId>
  readonly pending: Map<BrowserFileRequestId, Pending>
  readonly frames: BrowserFileFrame[]
  readonly openTimer: ReturnType<typeof setTimeout>
  watching: boolean
  detachWatch?: () => void
  wake?: () => void
}

function denied(): BrowserFileProtocolError {
  return new BrowserFileProtocolError('UNAVAILABLE', 'Browser folder authorization is unavailable. Ask its owner to authorize this session in an open browser.')
}

function cancelled(): BrowserFileProtocolError {
  return new BrowserFileProtocolError('CANCELLED', 'Browser file operation was cancelled, revoked, or disconnected.')
}

function timedOut(): BrowserFileProtocolError {
  return new BrowserFileProtocolError('TIMEOUT', 'Browser owner confirmation timed out. No operation is automatically retried.')
}

/** Internal broker owned and disposed by the BrowserFiles service. */
export class BrowserFileBroker {
  /** Immutable bounds returned to the browser and used by tool consumers. */
  readonly limits: BrowserFileLimits
  private readonly channels = new Map<BrowserFileChannelId, Channel>()
  private readonly grants = new Map<BrowserFileGrantId, GrantBinding>()
  private disposed = false

  /** @param agents - Live registry authority. @param config - Validated deployment bounds. */
  constructor(private readonly agents: Pick<AgentRegistry, 'get' | 'roots'>, private readonly config: Config) {
    this.limits = Object.freeze({
      maxReadBytes: config.maxReadBytes,
      maxWriteBytes: config.maxWriteBytes,
      maxEntries: config.maxEntries,
      maxPathChars: config.maxPathChars,
      requestTimeoutMs: config.requestTimeoutMs,
    })
  }

  /** @returns Fresh credentials, valid only until this channel ends. */
  open(): BrowserFileChannel {
    if (this.disposed || this.channels.size >= this.config.maxChannels) throw denied()
    const id = randomBytes(24).toString('base64url') as BrowserFileChannelId
    const secret = randomBytes(32).toString('base64url') as BrowserFileChannelSecret
    const openTimer = setTimeout(() => { this.disconnect(channel) }, this.config.channelOpenTimeoutMs)
    openTimer.unref()
    const channel: Channel = { id, secret, grants: new Set(), pending: new Map(), frames: [], openTimer, watching: false }
    this.channels.set(id, channel)
    return { id, secret, limits: this.limits }
  }

  /**
   * Watch once; abort or iterator completion destroys the channel and every grant.
   * @param id - Channel identity. @param secret - Browser-held bearer secret. @param signal - Stream lifetime.
   * @returns Private ready, request, and cancellation frames, with no replay.
   */
  watch(id: BrowserFileChannelId, secret: BrowserFileChannelSecret, signal: AbortSignal): AsyncGenerator<BrowserFileFrame> {
    const channel = this.authorize(id, secret)
    const stream = this.follow(channel, signal)
    const end = stream.return.bind(stream)
    const fail = stream.throw.bind(stream)
    // Async-generator return alone cannot interrupt an outstanding next() awaiting a frame.
    stream.return = (value) => { this.disconnect(channel); return end(value) }
    stream.throw = (error: unknown) => { this.disconnect(channel); return fail(error) }
    return stream
  }

  private async *follow(channel: Channel, signal: AbortSignal): AsyncGenerator<BrowserFileFrame> {
    if (this.channels.get(channel.id) !== channel || channel.watching) throw denied()
    if (signal.aborted) { this.disconnect(channel); return }
    channel.watching = true
    clearTimeout(channel.openTimer)
    const abort = (): void => { this.disconnect(channel) }
    signal.addEventListener('abort', abort, { once: true })
    channel.detachWatch = () => { signal.removeEventListener('abort', abort) }
    try {
      yield { kind: 'ready' }
      while (this.channels.get(channel.id) === channel) {
        const frame = channel.frames.shift()
        if (frame !== undefined) { yield frame; continue }
        await new Promise<void>((resolve) => { channel.wake = resolve })
      }
    } finally {
      this.disconnect(channel)
    }
  }

  /**
   * Bind a directory description to one exact live root Agent and Session.
   * @param id - Channel identity. @param secret - Browser-held bearer secret. @param sessionId - Live root Session.
   * @param mode - Separate read or write authority. @param label - Safe display label, never an absolute path.
   * @param workspaceUri - Exact browser workspace identity; absent for the composer's separate buttons.
   * @returns The only grant description the user may explicitly share with the model.
   */
  grant(id: BrowserFileChannelId, secret: BrowserFileChannelSecret, sessionId: SessionId, mode: BrowserFileMode, label: string, workspaceUri?: string): BrowserFileGrant {
    const channel = this.authorize(id, secret)
    const agent = this.agents.get(sessionId)
    if (!channel.watching || agent === undefined || !this.isLiveRoot(agent)
      || (mode !== 'read' && mode !== 'write') || typeof label !== 'string'
      || label.length === 0 || label.length > this.limits.maxPathChars || /[\\/\u0000-\u001f:]/u.test(label)
      || (workspaceUri !== undefined
        && (agent.session.header.cwd !== workspaceUri || !workspaceUri.startsWith('browser://workspace/')))) throw denied()
    const grant: BrowserFileGrant = Object.freeze(workspaceUri === undefined
      ? { id: randomBytes(24).toString('base64url') as BrowserFileGrantId, sessionId, mode, label }
      : { id: randomBytes(24).toString('base64url') as BrowserFileGrantId, sessionId, mode, label, workspaceUri })
    this.grants.set(grant.id, { grant, channel, agent, session: agent.session })
    channel.grants.add(grant.id)
    return grant
  }

  /**
   * Revoke only this channel's grant and cancel its pending operations.
   * @param id - Channel identity. @param secret - Browser-held bearer secret. @param grantId - Grant to revoke.
   * @returns Whether this channel still owned that grant.
   */
  revoke(id: BrowserFileChannelId, secret: BrowserFileChannelSecret, grantId: BrowserFileGrantId): BrowserFileAck {
    const channel = this.authorize(id, secret)
    const binding = this.grants.get(grantId)
    if (binding?.channel !== channel) return { accepted: false }
    this.revokeBinding(binding)
    return { accepted: true }
  }

  /**
   * Accept one bounded, operation-matching browser reply; foreign and stale replies never settle work.
   * @param id - Channel identity. @param secret - Browser-held bearer secret. @param requestId - Pending request.
   * @param reply - Untrusted browser result.
   * @returns Whether the pending operation accepted this reply.
   */
  reply(id: BrowserFileChannelId, secret: BrowserFileChannelSecret, requestId: BrowserFileRequestId, reply: BrowserFileReply): BrowserFileAck {
    const channel = this.authorize(id, secret)
    const pending = channel.pending.get(requestId)
    if (pending === undefined) return { accepted: false }
    if (!this.isBindingLive(pending.binding) || pending.signal.aborted) {
      this.cancel(channel, requestId, cancelled())
      return { accepted: false }
    }
    if (Date.now() >= pending.deadline) {
      this.cancel(channel, requestId, timedOut())
      return { accepted: false }
    }
    let parsed: BrowserFileReply
    try { parsed = parseReply(reply, pending.operation, this.limits) }
    catch { return { accepted: false } } // Invalid wire data cannot settle or expose a pending operation.
    if (channel.pending.get(requestId) !== pending || !this.isBindingLive(pending.binding)
      || pending.signal.aborted || Date.now() >= pending.deadline) {
      this.cancel(channel, requestId, Date.now() >= pending.deadline ? timedOut() : cancelled())
      return { accepted: false }
    }
    this.removePending(channel, requestId, pending)
    if (parsed.ok) pending.resolve(parsed.value)
    else pending.reject(new BrowserFileProtocolError('BROWSER_REJECTED', 'The browser owner declined the operation or the browser could not complete it.'))
    return { accepted: true }
  }

  /**
   * Close one channel without restoring it on reconnect.
   * @param id - Channel identity. @param secret - Browser-held bearer secret.
   * @returns Acknowledgement after grants and pending operations are removed.
   */
  close(id: BrowserFileChannelId, secret: BrowserFileChannelSecret): BrowserFileAck {
    this.disconnect(this.authorize(id, secret))
    return { accepted: true }
  }

  /**
   * Queue one operation for owner confirmation; writes are never retried.
   * @param agent - Exact live root Agent. @param grantId - Explicit user-shared grant.
   * @param operation - Bounded browser-relative operation. @param signal - Caller cancellation.
   * @returns Only the approved and validated browser result.
   */
  async request(agent: Agent, grantId: BrowserFileGrantId, operation: BrowserFileOperation, signal: AbortSignal): Promise<BrowserFileValue> {
    const binding = this.grants.get(grantId)
    if (binding === undefined || binding.agent !== agent || !this.isBindingLive(binding)) throw denied()
    if (binding.grant.mode !== (operation.kind === 'write' || operation.kind === 'workspaceWrite' ? 'write' : 'read')) throw denied()
    const snapshot = snapshotOperation(operation)
    validateBrowserOperation(snapshot, this.limits)
    if (snapshot.kind === 'read' && snapshot.encoding !== 'utf8' && snapshot.encoding !== 'base64') throw denied()
    if (signal.aborted) throw cancelled()
    const channel = binding.channel
    // Undelivered cancellations also reserve capacity so repeated aborts cannot grow an idle browser queue.
    const cancellations = channel.frames.filter(frame => frame.kind === 'cancel').length
    if (channel.pending.size + cancellations >= this.config.maxPendingPerChannel) {
      throw new BrowserFileProtocolError('BUSY', 'The authorizing browser already has pending operations. Wait for them to finish.')
    }
    const requestId = randomBytes(24).toString('base64url') as BrowserFileRequestId
    return new Promise<BrowserFileValue>((resolve, reject) => {
      const abort = (): void => { this.cancel(channel, requestId, cancelled()) }
      const timer = setTimeout(() => {
        this.cancel(channel, requestId, timedOut())
      }, this.limits.requestTimeoutMs)
      timer.unref()
      const pending: Pending = { binding, operation: snapshot, signal, resolve, reject, timer, abort,
        deadline: Date.now() + this.limits.requestTimeoutMs }
      channel.pending.set(requestId, pending)
      signal.addEventListener('abort', abort, { once: true })
      channel.frames.push({ kind: 'request', request: { id: requestId, grant: binding.grant, operation: snapshot, limits: this.limits } })
      this.wake(channel)
    })
  }

  /**
   * Find this Agent's live grant for one mode and exact workspace identity,
   * for session-routed filesystem consumers; never creates authority or
   * exposes other sessions. Same-name folders stay isolated and a renamed
   * workspace keeps its grants.
   * @param agent - Exact live root Agent.
   * @param mode - Read or write authority to find.
   * @param workspaceUri - Exact browser workspace URI the grant was registered for.
   * @returns The live grant id, or undefined when no live grant matches.
   */
  findGrant(agent: Agent, mode: BrowserFileMode, workspaceUri: string): BrowserFileGrantId | undefined {
    for (const binding of this.grants.values()) {
      if (binding.agent === agent && binding.grant.mode === mode && binding.grant.workspaceUri === workspaceUri
        && this.isBindingLive(binding)) {
        return binding.grant.id
      }
    }
    return undefined
  }

  /** @param agent - Disposed Agent whose exact grants must be revoked immediately. */
  forgetAgent(agent: Agent): void {
    for (const binding of this.grants.values()) if (binding.agent === agent) this.revokeBinding(binding)
  }

  /** Destroy all channels, timers, listeners, grants, and pending operations. */
  dispose(): void {
    this.disposed = true
    for (const channel of this.channels.values()) this.disconnect(channel)
  }

  private authorize(id: BrowserFileChannelId, secret: BrowserFileChannelSecret): Channel {
    const channel = this.channels.get(id)
    if (channel === undefined || typeof secret !== 'string' || secret.length !== channel.secret.length) throw denied()
    const supplied = Buffer.from(secret)
    const expected = Buffer.from(channel.secret)
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw denied()
    return channel
  }

  private isLiveRoot(agent: Agent): boolean {
    return agent.id === agent.session.id && this.agents.get(agent.id) === agent
      && this.agents.roots().includes(agent) && agent.session.header.origin !== 'subagent'
  }

  private isBindingLive(binding: GrantBinding): boolean {
    return this.grants.get(binding.grant.id) === binding && binding.agent.session === binding.session
      && this.isLiveRoot(binding.agent) && this.channels.get(binding.channel.id) === binding.channel && binding.channel.watching
  }

  private wake(channel: Channel): void {
    const wake = channel.wake
    delete channel.wake
    wake?.()
  }

  private removePending(channel: Channel, id: BrowserFileRequestId, pending: Pending): void {
    channel.pending.delete(id)
    clearTimeout(pending.timer)
    pending.signal.removeEventListener('abort', pending.abort)
    const queued = channel.frames.findIndex(frame => frame.kind === 'request' && frame.request.id === id)
    if (queued !== -1) channel.frames.splice(queued, 1)
  }

  private cancel(channel: Channel, id: BrowserFileRequestId, error: Error): void {
    const pending = channel.pending.get(id)
    if (pending === undefined) return
    const delivered = !channel.frames.some(frame => frame.kind === 'request' && frame.request.id === id)
    this.removePending(channel, id, pending)
    if (delivered && this.channels.get(channel.id) === channel) {
      channel.frames.push({ kind: 'cancel', requestId: id })
      this.wake(channel)
    }
    pending.reject(error)
  }

  private revokeBinding(binding: GrantBinding): void {
    this.grants.delete(binding.grant.id)
    binding.channel.grants.delete(binding.grant.id)
    for (const [id, pending] of binding.channel.pending) {
      if (pending.binding === binding) this.cancel(binding.channel, id, cancelled())
    }
  }

  private disconnect(channel: Channel): void {
    if (this.channels.get(channel.id) !== channel) return
    this.channels.delete(channel.id)
    clearTimeout(channel.openTimer)
    channel.detachWatch?.()
    delete channel.detachWatch
    for (const grantId of channel.grants) {
      const binding = this.grants.get(grantId)
      if (binding !== undefined) this.revokeBinding(binding)
    }
    channel.frames.length = 0
    this.wake(channel)
  }
}

function snapshotOperation(operation: BrowserFileOperation): BrowserFileOperation {
  switch (operation.kind) {
    case 'list': return Object.freeze({ kind: 'list', path: operation.path })
    case 'read': return Object.freeze({ kind: 'read', path: operation.path, offset: operation.offset, length: operation.length, encoding: operation.encoding })
    case 'write': return Object.freeze({ kind: 'write', name: operation.name, text: operation.text })
    case 'workspaceWrite': return Object.freeze({ kind: 'workspaceWrite', name: operation.name, text: operation.text })
  }
  return assertNever(operation)
}

function record(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) throw denied()
  return value as Record<string, unknown>
}

function natural(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** Validate before copying browser fields; errors never echo browser-provided paths or diagnostics. */
function parseReply(input: unknown, operation: BrowserFileOperation, limits: BrowserFileLimits): BrowserFileReply {
  if (input === null || typeof input !== 'object' || !('ok' in input)) throw denied()
  if (input.ok === false) {
    const error = record(input, ['ok', 'code', 'message'])
    if (typeof error.code !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/u.test(error.code)
      || typeof error.message !== 'string' || error.message.length > limits.maxPathChars) throw denied()
    return { ok: false, code: 'BROWSER_REJECTED', message: 'Browser operation failed.' }
  }
  const reply = record(input, ['ok', 'value'])
  if (reply.ok !== true) throw denied()
  const value = parseValue(reply.value, operation, limits)
  const bound = operation.kind === 'read' ? limits.maxReadBytes * 18 + limits.maxPathChars * 6 + 1024
    : operation.kind === 'list' ? limits.maxEntries * (limits.maxPathChars * 6 + 128) + limits.maxPathChars * 6 + 128
      : limits.maxPathChars * 6 + 128
  if (Buffer.byteLength(JSON.stringify(value)) > bound) throw denied()
  return { ok: true, value }
}

function parseValue(input: unknown, operation: BrowserFileOperation, limits: BrowserFileLimits): BrowserFileValue {
  switch (operation.kind) {
    case 'list': {
      const value = record(input, ['kind', 'path', 'entries', 'truncated'])
      if (value.kind !== 'list' || value.path !== operation.path || typeof value.truncated !== 'boolean'
        || !Array.isArray(value.entries) || value.entries.length > limits.maxEntries) throw denied()
      const names = new Set<string>()
      const entries = value.entries.map((input: unknown): BrowserFileEntry => {
        const entry = record(input, ['name', 'kind', 'size'])
        if (typeof entry.name !== 'string' || entry.name.length > limits.maxPathChars
          || browserPathParts(entry.name, limits.maxPathChars).length !== 1
          || names.has(entry.name) || (entry.kind !== 'file' && entry.kind !== 'directory')
          || (entry.size !== null && !natural(entry.size)) || (entry.kind === 'directory' && entry.size !== null)) throw denied()
        names.add(entry.name)
        return { name: entry.name, kind: entry.kind, size: entry.size }
      })
      return { kind: 'list', path: operation.path, entries, truncated: value.truncated }
    }
    case 'read': {
      const value = record(input, ['kind', 'path', 'size', 'modifiedAt', 'offset', 'bytes', 'nextOffset', 'eof', 'encoding', 'content'])
      if (value.kind !== 'read' || value.path !== operation.path || value.encoding !== operation.encoding
        || !natural(value.size) || !natural(value.modifiedAt) || value.offset !== operation.offset
        || !natural(value.bytes) || value.bytes !== Math.min(operation.length, Math.max(0, value.size - operation.offset))
        || value.nextOffset !== operation.offset + value.bytes || value.eof !== (operation.offset + value.bytes >= value.size)
        || typeof value.content !== 'string') throw denied()
      if (operation.encoding === 'base64') {
        if (value.content.length > Math.ceil(value.bytes / 3) * 4
          || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value.content)) throw denied()
        const bytes = Buffer.from(value.content, 'base64')
        if (bytes.length !== value.bytes || bytes.toString('base64') !== value.content) throw denied()
      } else if (value.content.length > value.bytes * 3 || Buffer.byteLength(value.content) > value.bytes * 3) throw denied()
      return { kind: 'read', path: operation.path, size: value.size, modifiedAt: value.modifiedAt, offset: operation.offset,
        bytes: value.bytes, nextOffset: operation.offset + value.bytes, eof: operation.offset + value.bytes >= value.size,
        encoding: operation.encoding, content: value.content }
    }
    case 'write':
    case 'workspaceWrite': {
      const value = record(input, ['kind', 'name', 'bytes'])
      if (value.kind !== 'write' || typeof value.name !== 'string' || value.name.length > limits.maxPathChars
        || value.bytes !== Buffer.byteLength(operation.text)) throw denied()
      if (operation.kind === 'workspaceWrite') {
        // The ordinary write must confirm the exact requested name; any rename is a host-side failure.
        if (value.name !== operation.name) throw denied()
      } else {
        // The legacy export confirms a fresh randomized sibling copy of the requested basename.
        if (value.name !== operation.name) {
          const dot = operation.name.lastIndexOf('.')
          const stem = `${operation.name.slice(0, dot)}-`
          const extension = operation.name.slice(dot)
          if (!value.name.startsWith(stem) || !value.name.endsWith(extension)
            || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value.name.slice(stem.length, -extension.length))) throw denied()
          validateBrowserOperation({ kind: 'write', name: value.name, text: '' }, limits)
        }
      }
      return { kind: 'write', name: value.name, bytes: Buffer.byteLength(operation.text) }
    }
  }
  return assertNever(operation)
}
