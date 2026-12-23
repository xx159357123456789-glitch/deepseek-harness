/** Private browser-channel lifetime, directory handles, and one-use human confirmations. */
import type { ClientRemote } from '@deepseek-ai/dsh-api-gateway/client'
import type {} from '@deepseek-ai/dsh-client-browser-files/remote'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { BrowserFileChannel, BrowserFileGrant, BrowserFileGrantId, BrowserFileMode, BrowserFileReply, BrowserFileRequestId } from '../types.ts'
import { BrowserFileProtocolError, validateBrowserOperation } from '../protocol.ts'
import { executeLocalOperation, freshExportName, type LocalDirectoryHandle, type LocalDirectoryPicker } from './filesystem.ts'
import { createLocalFilesView, type LocalFileReview } from './store.ts'

/** Own generated namespace; tests substitute this same structural face. */
export type BrowserFilesApi = ClientRemote['browserFiles']

/** An admitted handle belongs to one exact server grant and browser connection. */
interface LocalGrant { readonly grant: BrowserFileGrant; readonly handle: LocalDirectoryHandle }
/** One request's cancellation controller owns its complete local lifetime. */
interface LocalPending { readonly review: LocalFileReview; readonly lifetime: AbortController; busy: boolean }

/** Unwrap a generated RPC result without exposing wire diagnostics or bearer credentials in the UI. */
function value<T>(result: RemoteResult<T>): T {
  if (!result.ok) throw new BrowserFileProtocolError(result.error.code, 'The browser authorization operation was refused.')
  return result.value
}

/** A stable code rather than a potentially path-bearing native exception message. */
function code(error: unknown): string {
  if (error instanceof BrowserFileProtocolError) return error.code
  if (typeof error === 'object' && error !== null && 'name' in error && typeof error.name === 'string') return error.name
  return 'LOCAL_IO_FAILED'
}

/**
 * One browser tab's ephemeral local-folder worker. No handle, connection secret, or approval is persisted.
 * Every filesystem operation requires this browser's explicit one-use confirmation.
 */
export class BrowserFilesRuntime {
  readonly view = createLocalFilesView()
  private readonly grants = new Map<BrowserFileGrantId, LocalGrant>()
  private readonly pending = new Map<BrowserFileRequestId, LocalPending>()
  private channel: BrowserFileChannel | undefined
  private channelLifetime: AbortController | undefined
  private opening: Promise<BrowserFileChannel> | undefined
  private pump: Promise<void> | undefined
  private disposed = false
  private readonly operations = new Set<Promise<void>>()
  private errorCode: string | null = null

  /**
   * @param api - This feature's generated Remote namespace.
   * @param activeSession - Fresh owning-session lookup for operation admission and confirmation.
   * @param picker - Browser's native directory chooser, invoked directly on a user gesture.
   */
  constructor(
    private readonly api: BrowserFilesApi,
    private readonly activeSession: () => SessionId | undefined,
    private readonly picker: LocalDirectoryPicker | undefined,
  ) {}

  /** Whether the secure browser exposes the required native directory chooser. */
  get supported(): boolean { return this.picker !== undefined }

  /** Publish only JSON-compatible viewing facts. */
  private publish(): void {
    const previous = this.view.getSnapshot()
    this.view.set({ connected: this.channel !== undefined, grants: [...this.grants.values()].map(item => item.grant), reviews: [...this.pending.values()].map(item => ({ ...item.review, busy: item.busy })), errorCode: this.errorCode, lastExport: previous.lastExport })
  }

  /** Forget local authority before notifying the server or awaiting any cleanup. */
  private invalidate(reason: string): void {
    this.channel = undefined
    this.grants.clear()
    for (const pending of this.pending.values()) pending.lifetime.abort(new BrowserFileProtocolError(reason, 'The local operation was cancelled.'))
    this.pending.clear()
    this.channelLifetime?.abort()
    this.channelLifetime = undefined
    this.errorCode = reason
    this.publish()
  }

  /** Open one non-reconnecting private stream; a lost stream never restores grants. */
  private async connect(): Promise<BrowserFileChannel> {
    if (this.disposed) throw new BrowserFileProtocolError('CLOSED', 'The browser worker is closed.')
    if (this.channel !== undefined) return this.channel
    if (this.opening !== undefined) return this.opening
    const opening = this.openChannel()
    this.opening = opening
    try { return await opening }
    finally { if (this.opening === opening) this.opening = undefined }
  }

  private async openChannel(): Promise<BrowserFileChannel> {
    const channel = value(await this.api.open())
    if (this.disposed) { await this.api.close(channel.id, channel.secret); throw new BrowserFileProtocolError('CLOSED', 'The browser worker is closed.') }
    const lifetime = new AbortController()
    this.channelLifetime = lifetime
    const ready = Promise.withResolvers<void>()
    let stream: AsyncIterable<import('../types.ts').BrowserFileFrame>
    try { stream = await Promise.resolve(this.api.watch(channel.id, channel.secret, lifetime.signal)) }
    catch (error) {
      lifetime.abort()
      await this.api.close(channel.id, channel.secret)
      throw error
    }
    this.pump = (async () => {
      try {
        for await (const frame of stream) {
          if (lifetime.signal.aborted || this.disposed) break
          if (frame.kind === 'ready') {
            this.channel = channel
            this.errorCode = null
            this.publish()
            ready.resolve()
          } else if (frame.kind === 'cancel') {
            const pending = this.pending.get(frame.requestId)
            pending?.lifetime.abort(new BrowserFileProtocolError('CANCELLED', 'The Agent cancelled this operation.'))
            this.pending.delete(frame.requestId)
            this.publish()
          } else {
            const request = frame.request
            const grant = this.grants.get(request.grant.id)
            if (grant === undefined || grant.grant.sessionId !== request.grant.sessionId || grant.grant.mode !== request.grant.mode
              || this.activeSession() !== request.grant.sessionId) {
              await this.api.reply(channel.id, channel.secret, request.id, { ok: false, code: 'OWNER_NOT_ACTIVE', message: 'The authorizing browser must display the original session.' })
              continue
            }
            validateBrowserOperation(request.operation, channel.limits)
            const exportName = request.operation.kind === 'write'
              ? freshExportName(request.operation.name, crypto.randomUUID())
              : request.operation.kind === 'workspaceWrite'
                ? request.operation.name
                : null
            const review: LocalFileReview = { request, exportName, busy: false }
            this.pending.set(request.id, { review, lifetime: new AbortController(), busy: false })
            this.publish()
          }
        }
        ready.reject(new BrowserFileProtocolError('DISCONNECTED', 'The private browser stream ended.'))
      } catch (error) {
        ready.reject(error)
      } finally {
        if (this.channelLifetime === lifetime) this.invalidate(this.disposed ? 'CLOSED' : 'DISCONNECTED')
      }
    })()
    try { await ready.promise }
    catch (error) { lifetime.abort(); await this.api.close(channel.id, channel.secret); throw error }
    return channel
  }

  /**
   * Choose a local directory and register a separate read or write grant. Does not read content or submit a prompt.
   * @param sessionId - Session displayed when the user clicked the authorization button.
   * @param mode - Application read or write permission.
   * @returns Safe descriptor suitable for explicit inclusion in a user's composer draft.
   */
  async authorize(sessionId: SessionId, mode: BrowserFileMode): Promise<BrowserFileGrant | undefined> {
    try {
      if (this.picker === undefined) throw new BrowserFileProtocolError('UNSUPPORTED_BROWSER', 'Use Chrome or Edge over HTTPS.')
      // This call must precede every awaited RPC so the native picker retains the human's activation.
      const handle = await this.picker({ mode: mode === 'read' ? 'read' : 'readwrite' })
      if (this.activeSession() !== sessionId || this.disposed) throw new BrowserFileProtocolError('SESSION_CHANGED', 'Select the directory again in the original session.')
      const channel = await this.connect()
      if (this.activeSession() !== sessionId || this.channel !== channel) throw new BrowserFileProtocolError('SESSION_CHANGED', 'The browser session changed.')
      const grant = value(await this.api.grant(channel.id, channel.secret, sessionId, mode, handle.name))
      if (this.disposed || this.channel !== channel || this.activeSession() !== sessionId) {
        await this.api.revoke(channel.id, channel.secret, grant.id)
        return undefined
      }
      this.grants.set(grant.id, { grant, handle })
      this.errorCode = null
      this.publish()
      return grant
    } catch (error) {
      if (code(error) !== 'AbortError') { this.errorCode = code(error); this.publish() }
      return undefined
    }
  }

  /**
   * Authorize the picked folder as a browser workspace: one exact directory
   * handle registers both a read and a write grant over the same folder and
   * workspace identity, so the session's ordinary read/write tools route
   * through this browser channel. The pick itself stays with the caller (it
   * must ride a user gesture and precedes workspace creation); any failure
   * here revokes whatever was registered and reports nothing to the model.
   * @param sessionId - Exact live session the grants bind to.
   * @param handle - Directory handle from the caller's completed pick.
   * @param workspaceUri - Exact browser workspace URI created for this folder.
   * @returns the folder label on full success, or undefined.
   */
  async authorizeWorkspace(sessionId: SessionId, handle: LocalDirectoryHandle, workspaceUri: string): Promise<string | undefined> {
    const granted: { grant: BrowserFileGrant }[] = []
    const channel = this.channel
    try {
      if (this.disposed) throw new BrowserFileProtocolError('CLOSED', 'The browser worker is closed.')
      if (this.activeSession() !== sessionId || this.disposed) throw new BrowserFileProtocolError('SESSION_CHANGED', 'Select the directory again in the original session.')
      const current = await this.connect()
      if (this.activeSession() !== sessionId || this.channel !== current) throw new BrowserFileProtocolError('SESSION_CHANGED', 'The browser session changed.')
      for (const mode of ['read', 'write'] as const) {
        const grant = value(await this.api.grant(current.id, current.secret, sessionId, mode, handle.name, workspaceUri))
        if (this.disposed || this.channel !== current || this.activeSession() !== sessionId) {
          await this.api.revoke(current.id, current.secret, grant.id).catch(() => undefined)
          throw new BrowserFileProtocolError('SESSION_CHANGED', 'The browser session changed mid-authorization.')
        }
        this.grants.set(grant.id, { grant, handle })
        granted.push({ grant })
      }
      this.errorCode = null
      this.publish()
      return handle.name
    } catch (error) {
      // Any failure revokes every grant this call registered, so a half-authorized workspace never survives.
      if (channel !== undefined) {
        for (const item of granted) await this.api.revoke(channel.id, channel.secret, item.grant.id).catch(() => undefined)
        for (const item of granted) this.grants.delete(item.grant.id)
      }
      if (code(error) !== 'AbortError') { this.errorCode = code(error); this.publish() }
      return undefined
    }
  }

  /**
   * Drop a local handle immediately, then revoke its server-side grant and pending operations.
   * @param id - Grant shown by this browser's own UI.
   */
  async revoke(id: BrowserFileGrantId): Promise<void> {
    const channel = this.channel
    this.grants.delete(id)
    for (const [requestId, pending] of this.pending) {
      if (pending.review.request.grant.id !== id) continue
      pending.lifetime.abort(new BrowserFileProtocolError('REVOKED', 'The directory grant was revoked.'))
      this.pending.delete(requestId)
    }
    this.publish()
    if (channel !== undefined) {
      try { value(await this.api.revoke(channel.id, channel.secret, id)) }
      catch (error) { this.errorCode = code(error); this.publish() }
    }
  }

  /**
   * Consume one explicit review decision; approval is never remembered for another operation.
   * @param id - Exact displayed request.
   * @param approved - Human's one-use approval of the exact path and text/byte window.
   */
  decide(id: BrowserFileRequestId, approved: boolean): Promise<void> {
    const operation = this.runDecision(id, approved)
    this.operations.add(operation)
    void operation.then(() => { this.operations.delete(operation) }, () => { this.operations.delete(operation) })
    return operation
  }

  private async runDecision(id: BrowserFileRequestId, approved: boolean): Promise<void> {
    const pending = this.pending.get(id)
    const channel = this.channel
    if (pending === undefined || channel === undefined || pending.busy) return
    const request = pending.review.request
    const grant = this.grants.get(request.grant.id)
    pending.busy = true
    this.publish()
    let reply: BrowserFileReply
    if (!approved) reply = { ok: false, code: 'DENIED', message: 'The directory owner declined this operation.' }
    else {
      const check = (): void => {
        if (pending.lifetime.signal.aborted || this.channel !== channel || this.grants.get(request.grant.id) !== grant
          || this.pending.get(id) !== pending || this.activeSession() !== request.grant.sessionId || grant === undefined) {
          throw new BrowserFileProtocolError('REVOKED', 'The local directory operation is no longer authorized.')
        }
        if ((request.operation.kind === 'write' || request.operation.kind === 'workspaceWrite') !== (grant.grant.mode === 'write')) throw new BrowserFileProtocolError('WRONG_MODE', 'Use a separate read or write authorization.')
      }
      try {
        check()
        const result = await executeLocalOperation(grant!.handle, request.operation, channel.limits, check, pending.review.exportName ?? undefined)
        if (result.kind === 'write') {
          this.view.set({ ...this.view.getSnapshot(), lastExport: { sessionId: request.grant.sessionId, name: result.name, bytes: result.bytes } })
        }
        check()
        reply = { ok: true, value: result }
      } catch (error) {
        this.errorCode = code(error)
        reply = { ok: false, code: code(error), message: 'The local operation did not complete; inspect any new export file before retrying.' }
      }
    }
    try {
      const ack = value(await this.api.reply(channel.id, channel.secret, id, reply))
      if (!ack.accepted && request.operation.kind === 'write' && approved) this.errorCode = 'WRITE_RESULT_UNCONFIRMED'
    } catch (error) { this.errorCode = code(error) }
    finally { this.pending.delete(id); this.publish() }
  }

  /**
   * Stop requests when their confirmation UI leaves the displayed session; grants themselves stay ephemeral and revocable.
   * @param sessionId - Session whose UI unmounted.
   */
  leaveSession(sessionId: SessionId): void {
    for (const [id, pending] of this.pending) {
      if (pending.review.request.grant.sessionId !== sessionId) continue
      pending.lifetime.abort(new BrowserFileProtocolError('SESSION_CHANGED', 'The authorizing browser left this session.'))
      if (!pending.busy) void this.decide(id, false)
    }
  }

  /** Revoke authority before waiting for the private stream and pending RPC shutdown. */
  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    const channel = this.channel
    this.invalidate('CLOSED')
    if (channel !== undefined) {
      try { await this.api.close(channel.id, channel.secret) }
      catch (_connectionAlreadyUnavailable) { /* The aborted stream revokes the host lease when its disconnect is observed. */ }
    }
    await this.opening?.catch(() => undefined)
    await this.pump
    await Promise.allSettled([...this.operations])
  }
}
