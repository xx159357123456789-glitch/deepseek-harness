/** Host Remote service for private, ephemeral browser folder authorization. */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import Schema from '@deepseek-ai/schemastery'
import { BrowserFileBroker } from './broker.ts'
import type {
  BrowserFileAck, BrowserFileChannel, BrowserFileChannelId, BrowserFileChannelSecret,
  BrowserFileFrame, BrowserFileGrant, BrowserFileGrantId, BrowserFileLimits, BrowserFileMode,
  BrowserFileOperation, BrowserFileReply, BrowserFileRequestId, BrowserFileValue,
} from './types.ts'

export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Private browser directory channels; never accesses host filesystem paths. */
    browserFiles: BrowserFiles
  }
}

/** Validated deployment limits for browser operations and private channel lifetimes. */
export interface Config extends BrowserFileLimits {
  /** Maximum simultaneously open channels. */
  readonly maxChannels: number
  /** Maximum pending requests plus undelivered cancellations per channel. */
  readonly maxPendingPerChannel: number
  /** Deadline for a freshly opened channel to begin watching. */
  readonly channelOpenTimeoutMs: number
}

/** Configuration defaults; all counts are positive safe integers and timers fit Node's timer range. */
export const Config: Schema<Config> = Schema.object({
  maxReadBytes: Schema.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(65536),
  maxWriteBytes: Schema.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(1048576),
  maxEntries: Schema.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(100),
  maxPathChars: Schema.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(1024),
  requestTimeoutMs: Schema.natural().min(1).max(2147483647).default(120000),
  maxChannels: Schema.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(64),
  maxPendingPerChannel: Schema.natural().min(1).max(Number.MAX_SAFE_INTEGER).default(4),
  channelOpenTimeoutMs: Schema.natural().min(1).max(2147483647).default(30000),
})

/** Remote channel owner. Bearer credentials are never Session events or tool results. */
export default class BrowserFiles extends TypertRemoteService {
  static inject = ['agents', 'typert']
  static Config = Config
  /** Immutable effective operation bounds available to preset-scoped tools. */
  readonly limits: BrowserFileLimits
  private readonly broker: BrowserFileBroker

  /** @param ctx - Host context with agents and Typert. @param config - Untrusted deployment configuration. */
  constructor(ctx: Context, config: Config) {
    const resolved = Config(config)
    // Derived complete-result bounds must remain exact integers as well as individual tunables.
    if (![resolved.maxReadBytes * 18 + resolved.maxPathChars * 6 + 1024,
      resolved.maxEntries * (resolved.maxPathChars * 6 + 128) + resolved.maxPathChars * 6 + 128]
      .every(Number.isSafeInteger)) throw new Error('browser-files: configured result bounds exceed safe integer arithmetic')
    super(ctx, 'browserFiles')
    this.broker = new BrowserFileBroker(ctx.agents, Object.freeze({ ...resolved }))
    this.limits = this.broker.limits
    ctx.on('agent/disposed', ({ agent }) => { this.broker.forgetAgent(agent) })
    ctx.effect(() => () => { this.broker.dispose() }, 'browser-files: private channels')
  }

  /** @returns Fresh memory-only channel credentials; never log or share these with the model. */
  @Remote
  open(): BrowserFileChannel { return this.broker.open() }

  /**
   * Subscribe once to a private stream; termination revokes all channel grants.
   * @param id - Channel identity. @param secret - Browser-held secret. @param signal - Connection lifetime.
   * @returns Ready, operation, and cancellation frames, never replayed after disconnect.
   */
  @Remote({ mode: 'stream' })
  watch(id: BrowserFileChannelId, secret: BrowserFileChannelSecret, signal: AbortSignal): AsyncIterable<BrowserFileFrame> {
    return this.broker.watch(id, secret, signal)
  }

  /**
   * Grant one mode to one exact live root Agent; owner confirmation is still required per operation.
   * @param id - Channel identity. @param secret - Browser-held secret. @param sessionId - Live root Session.
   * @param mode - Read or write, without implied authority for the other mode. @param label - Safe folder label.
 * @param workspaceUri - Exact browser workspace identity; absent for the composer's separate buttons.
   * @returns Description the user may explicitly add to the composer draft.
   */
  @Remote
  grant(id: BrowserFileChannelId, secret: BrowserFileChannelSecret, sessionId: SessionId, mode: BrowserFileMode, label: string, workspaceUri?: string): BrowserFileGrant {
    return this.broker.grant(id, secret, sessionId, mode, label, workspaceUri)
  }

  /**
   * Revoke a grant and cancel its pending operations.
   * @param id - Channel identity. @param secret - Browser-held secret. @param grantId - This channel's grant.
   * @returns Whether an active grant was revoked.
   */
  @Remote
  revoke(id: BrowserFileChannelId, secret: BrowserFileChannelSecret, grantId: BrowserFileGrantId): BrowserFileAck {
    return this.broker.revoke(id, secret, grantId)
  }

  /**
   * Settle a pending operation only after its authorizing browser confirms it.
   * @param id - Channel identity. @param secret - Browser-held secret. @param requestId - This channel's request.
   * @param reply - Bounded, operation-matching result or browser failure.
   * @returns False for foreign, stale, duplicate, or invalid replies.
   */
  @Remote
  reply(id: BrowserFileChannelId, secret: BrowserFileChannelSecret, requestId: BrowserFileRequestId, reply: BrowserFileReply): BrowserFileAck {
    return this.broker.reply(id, secret, requestId, reply)
  }

  /**
   * Destroy a channel, its grants, and its pending operations.
   * @param id - Channel identity. @param secret - Browser-held secret.
   * @returns Acknowledgement after all private state is removed.
   */
  @Remote
  close(id: BrowserFileChannelId, secret: BrowserFileChannelSecret): BrowserFileAck { return this.broker.close(id, secret) }

  /**
   * Request owner confirmation for one browser-relative operation; never retries writes.
   * @param agent - Exact live root Agent. @param grantId - Grant explicitly shared by its owner.
   * @param operation - Bounded operation. @param signal - Caller cancellation.
   * @returns Validated browser result; rejects on denial, revoke, disconnect, cancellation, or timeout.
   */
  request(agent: Agent, grantId: BrowserFileGrantId, operation: BrowserFileOperation, signal: AbortSignal): Promise<BrowserFileValue> {
    return this.broker.request(agent, grantId, operation, signal)
  }

  /**
   * Find this Agent's live grant for one mode and exact workspace identity, for session-routed
   * filesystem consumers; never creates authority or exposes other sessions.
   * @param agent - Exact live root Agent.
   * @param mode - Read or write authority to find.
   * @param workspaceUri - Exact browser workspace URI the grant was registered for.
   * @returns The live grant id, or undefined when no live grant matches.
   */
  findGrant(agent: Agent, mode: BrowserFileMode, workspaceUri: string): BrowserFileGrantId | undefined {
    return this.broker.findGrant(agent, mode, workspaceUri)
  }
}
