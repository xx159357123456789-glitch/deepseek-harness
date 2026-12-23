/**
 * The structural face `SandboxedFileSystem` consumes of the optional
 * `browserFiles` service. Declared here (not imported from the browser-files
 * package) so this backend adds no package edge; the mounted service is
 * structurally compatible and read through `ctx.get('browserFiles')`.
 * @module @deepseek-ai/dsh-fs-sandbox/channel
 */

import type { Agent } from '@deepseek-ai/dsh-agent'

/** Deployment bounds the channel enforces on both sides. */
export interface BrowserFilesLimits { readonly maxReadBytes: number }

/** Bounded browser-relative operation, as the broker validates it. */
export type BrowserFilesOperation =
  | { readonly kind: 'list'; readonly path: string }
  | { readonly kind: 'read'; readonly path: string; readonly offset: number; readonly length: number; readonly encoding: 'utf8' | 'base64' }
  | { readonly kind: 'write'; readonly name: string; readonly text: string }
  | { readonly kind: 'workspaceWrite'; readonly name: string; readonly text: string }

/** Validated browser-side results. */
export type BrowserFilesValue =
  | { readonly kind: 'list'; readonly entries: readonly { readonly name: string; readonly kind: 'file' | 'directory'; readonly size: number | null }[] }
  | { readonly kind: 'read'; readonly content: string; readonly eof: boolean; readonly nextOffset: number }
  | { readonly kind: 'write'; readonly name: string; readonly bytes: number }

/**
 * The routing face of the `browserFiles` service: one bounded operation
 * round-trip plus live-grant lookup for one exact Agent.
 */
export interface BrowserFilesChannel {
  readonly limits: BrowserFilesLimits
  request(agent: Agent, grantId: string, operation: BrowserFilesOperation, signal: AbortSignal): Promise<BrowserFilesValue>
  findGrant(agent: Agent, mode: 'read' | 'write', workspaceUri: string): string | undefined
}
