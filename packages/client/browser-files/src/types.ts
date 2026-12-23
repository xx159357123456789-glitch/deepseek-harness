/** JSON protocol for connection-scoped browser directory authorization; never carries filesystem handles. */
import type { Branded } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

/** Opaque browser connection identity. */
export type BrowserFileChannelId = Branded<'BrowserFileChannelId'>
/** Nonlogged bearer secret held only by the authorizing browser runtime. */
export type BrowserFileChannelSecret = Branded<'BrowserFileChannelSecret'>
/** Ephemeral directory grant; historical ids never restore authority. */
export type BrowserFileGrantId = Branded<'BrowserFileGrantId'>
/** One independently confirmed filesystem operation. */
export type BrowserFileRequestId = Branded<'BrowserFileRequestId'>
/** Application permissions remain separate even when browser readwrite permission implies read. */
export type BrowserFileMode = 'read' | 'write'

/** Deployment bounds enforced by both host and browser. */
export interface BrowserFileLimits {
  readonly maxReadBytes: number
  readonly maxWriteBytes: number
  readonly maxEntries: number
  readonly maxPathChars: number
  readonly requestTimeoutMs: number
}
/** Fresh connection credentials; never append these to Session messages or tool output. */
export interface BrowserFileChannel {
  readonly id: BrowserFileChannelId
  readonly secret: BrowserFileChannelSecret
  readonly limits: BrowserFileLimits
}
/** Safe grant description that a user may explicitly add to the composer draft. */
export interface BrowserFileGrant {
  readonly id: BrowserFileGrantId
  readonly sessionId: SessionId
  readonly mode: BrowserFileMode
  readonly label: string
  /** Owning browser workspace URI; absent for the composer's separate read/write buttons. */
  readonly workspaceUri?: string
}
/** A single bounded operation; paths are browser-relative, never host filesystem paths. */
export type BrowserFileOperation =
  | { readonly kind: 'list'; readonly path: string }
  | { readonly kind: 'read'; readonly path: string; readonly offset: number; readonly length: number; readonly encoding: 'utf8' | 'base64' }
  /** Legacy explicit-export tool: the browser writes a fresh randomized sibling copy. */
  | { readonly kind: 'write'; readonly name: string; readonly text: string }
  /** Ordinary workspace write from the session's file tools: the confirmed file is exactly `name`. */
  | { readonly kind: 'workspaceWrite'; readonly name: string; readonly text: string }
/** Request delivered only over its granting browser's private stream. */
export interface BrowserFileRequest {
  readonly id: BrowserFileRequestId
  readonly grant: BrowserFileGrant
  readonly operation: BrowserFileOperation
  readonly limits: BrowserFileLimits
}
/** Connection-ready, operation, and cancellation frames; requests are never replayed on reconnect. */
export type BrowserFileFrame =
  | { readonly kind: 'ready' }
  | { readonly kind: 'request'; readonly request: BrowserFileRequest }
  | { readonly kind: 'cancel'; readonly requestId: BrowserFileRequestId }
/** Bounded listing metadata, not a server-addressable path. */
export interface BrowserFileEntry {
  readonly name: string
  readonly kind: 'file' | 'directory'
  readonly size: number | null
}
/** Actual browser filesystem results returned after explicit owner confirmation. */
export type BrowserFileValue =
  | { readonly kind: 'list'; readonly path: string; readonly entries: BrowserFileEntry[]; readonly truncated: boolean }
  | { readonly kind: 'read'; readonly path: string; readonly size: number; readonly modifiedAt: number; readonly offset: number; readonly bytes: number; readonly nextOffset: number; readonly eof: boolean; readonly encoding: 'utf8' | 'base64'; readonly content: string }
  | { readonly kind: 'write'; readonly name: string; readonly bytes: number }
/** Browser response; errors contain no local absolute path or connection secret. */
export type BrowserFileReply =
  | { readonly ok: true; readonly value: BrowserFileValue }
  | { readonly ok: false; readonly code: string; readonly message: string }
/** Explicit acknowledgement of a reply or revocation. */
export interface BrowserFileAck {
  readonly accepted: boolean
}
