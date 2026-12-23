/**
 * Browser-workspace routing for `SandboxedFileSystem`: when the calling
 * session's cwd is a `browser://workspace/<uuid>` URI, ordinary read/write
 * filesystem operations travel the browser-files channel (each operation
 * individually confirmed by the authorizing browser) instead of the host
 * filesystem. A routing failure fails loud with structured `FsError` codes
 * and NEVER falls back to host paths.
 * @module @deepseek-ai/dsh-fs-sandbox/browser
 */

import type { Agent } from '@deepseek-ai/dsh-agent'
import { FsError, FsTargetKey, FsVersion } from '@deepseek-ai/dsh-fs'
import type { FsDirEntry, FsInfo, FsTarget, FsWriteOutcome } from '@deepseek-ai/dsh-fs'
import type { BrowserFilesChannel } from './channel.ts'

/** Prefix of an opaque browser-workspace cwd URI (`browser://workspace/<uuid>`). */
export const BROWSER_WORKSPACE_PREFIX = 'browser://workspace/'

/** The mode-independent channel face the routing functions consume. */
export type BrowserRoute = BrowserFilesChannel

/**
 * Whether a session cwd names a browser-authorized workspace.
 * @param cwd - Session header cwd.
 * @returns true when the cwd is a browser-workspace URI.
 */
export function isBrowserWorkspaceCwd(cwd: string): boolean {
  return cwd.startsWith(BROWSER_WORKSPACE_PREFIX)
}

/**
 * Reject browser-relative paths carrying absolute spellings or parent
 * traversal before they reach the wire (mirror of the channel's own check).
 */
function checkRelative(relativePath: string, allowRoot = false): void {
  if (allowRoot && relativePath === '') return
  if (relativePath.length === 0
    || /[\\\u0000-\u001f<>:"|?*]/u.test(relativePath)
    || relativePath.split('/').some(part => part === '' || part === '.' || part === '..')) {
    throw new FsError(`"${relativePath}" is not a relative path inside the browser workspace`, 'FS_NOT_FOUND')
  }
}

/**
 * Compose the stable target of one path inside a browser workspace.
 * @param uri - Browser-workspace URI (the session cwd).
 * @param path - Model-supplied path; made workspace-relative.
 * @returns the target and its browser-relative path.
 */
export function browserTarget(uri: string, path: string): { target: FsTarget; relativePath: string } {
  const relativePath = path.replace(/^[\\/]+/u, '')
  checkRelative(relativePath, true)
  const displayPath = `${uri}/${relativePath}`
  return { target: { targetKey: FsTargetKey(displayPath), displayPath }, relativePath }
}

/** The workspace URI a browser target's key belongs to. */
function uriOf(target: FsTarget): string {
  const key = String(target.targetKey)
  const rest = key.slice(BROWSER_WORKSPACE_PREFIX.length)
  const uuid = rest.split('/')[0] ?? ''
  if (uuid === '') throw unauthorized()
  return `${BROWSER_WORKSPACE_PREFIX}${uuid}`
}

/**
 * The workspace-relative path recorded in one resolved browser target's key.
 * @param target - Target produced by a browser-workspace resolve.
 * @returns the slash-relative path; root resolves to the empty string.
 */
export function browserRelativePath(target: FsTarget): string {
  const key = String(target.targetKey)
  if (!key.startsWith(BROWSER_WORKSPACE_PREFIX)) {
    throw new FsError(`"${target.displayPath}" is not a browser-workspace target`, 'FS_PERMISSION_DENIED')
  }
  return key.slice(BROWSER_WORKSPACE_PREFIX.length).split('/').slice(1).join('/')
}

/** Denial of the browser channel: no service, no grant, or the stream ended. */
function unauthorized(): FsError {
  return new FsError('browser workspace access was not authorized by an open browser', 'FS_PERMISSION_DENIED')
}

/** Map a channel protocol failure to a structured filesystem error. */
function channelError(error: unknown): FsError {
  const code = error instanceof Error && error.name === 'BrowserFileProtocolError'
    ? ((error as { code?: string }).code ?? '')
    : ''
  if (/^(?:INVALID_PATH|READ_BOUND|WRITE_NAME|WRITE_BOUND)$/u.test(code)) {
    return new FsError(`browser workspace operation failed: ${error instanceof Error ? error.message : String(error)}`, 'FS_NOT_FOUND', { cause: error })
  }
  if (code === 'TARGET_EXISTS') {
    return new FsError(`browser workspace operation failed: ${error instanceof Error ? error.message : String(error)}`, 'FS_NOT_OBSERVED', { cause: error })
  }
  return new FsError(`browser workspace operation failed: ${error instanceof Error ? error.message : String(error)}`, 'FS_PERMISSION_DENIED', { cause: error })
}

/** One routing call's resolved authority: channel, grant, and actor. */
interface Resolved {
  readonly route: BrowserRoute
  readonly grantId: string
  readonly actor: Agent
}

/** Resolve the live grant for one routing call; unauthorized paths fail closed. */
function resolveGrant(route: BrowserRoute, target: FsTarget, actor: unknown, mode: 'read' | 'write'): Resolved {
  if (!(actor instanceof Object) || !('session' in actor)) throw unauthorized()
  const agent = actor as Agent
  const grantId = route.findGrant(agent, mode, uriOf(target))
  if (grantId === undefined) throw unauthorized()
  return { route, grantId, actor: agent }
}

/** Read the whole file as UTF-8 through bounded broker windows; 64 windows cap the total. */
async function readWhole(resolved: Resolved, relativePath: string, signal: AbortSignal): Promise<string> {
  let offset = 0
  let text = ''
  for (let windows = 0; ; windows++) {
    if (windows >= 64) {
      throw new FsError(`"${relativePath}" exceeds the ${64 * resolved.route.limits.maxReadBytes}-byte browser read cap`, 'FS_IO_ERROR')
    }
    const value = await resolved.route.request(resolved.actor, resolved.grantId,
      { kind: 'read', path: relativePath, offset, length: resolved.route.limits.maxReadBytes, encoding: 'utf8' }, signal)
    if (value.kind !== 'read') throw new FsError(`browser read returned ${value.kind}`, 'FS_IO_ERROR')
    text += value.content
    if (value.eof) return text
    offset = value.nextOffset
  }
}

/**
 * Stat one browser-workspace path by listing its parent directory.
 * @param target - Browser-routed target. @param relativePath - Browser-relative path (root allowed).
 * @param route - The channel face. @param actor - The resolve-time actor. @param label - Workspace title.
 * @param signal - Cancellation.
 * @returns metadata, or undefined when the path is absent.
 */
export async function browserStat(target: FsTarget, relativePath: string, route: BrowserRoute, actor: unknown, signal: AbortSignal): Promise<FsInfo | undefined> {
  checkRelative(relativePath, true)
  const resolved = resolveGrant(route, target, actor, 'read')
  if (relativePath === '') return { version: FsVersion(`browser:${target.targetKey}`), type: 'directory' }
  const segments = relativePath.split('/')
  const name = segments.pop() as string
  const listing = await resolved.route.request(resolved.actor, resolved.grantId, { kind: 'list', path: segments.join('/') }, signal)
  if (listing.kind !== 'list') throw new FsError(`browser list returned ${listing.kind}`, 'FS_IO_ERROR')
  const entry = listing.entries.find(candidate => candidate.name === name)
  if (entry === undefined) return undefined
  return {
    version: FsVersion(`browser:${target.targetKey}:${entry.size ?? 'dir'}`),
    type: entry.kind === 'directory' ? 'directory' : 'file',
    ...entry.size !== null ? { size: entry.size } : {},
  }
}

/**
 * Read one browser-workspace text file whole.
 * @param target - Browser-routed target. @param relativePath - Browser-relative path.
 * @param route - The channel face. @param actor - The resolve-time actor. @param label - Workspace title.
 * @param signal - Cancellation.
 * @returns the decoded UTF-8 content.
 */
export async function browserReadText(target: FsTarget, relativePath: string, route: BrowserRoute, actor: unknown, signal: AbortSignal): Promise<string> {
  const resolved = resolveGrant(route, target, actor, 'read')
  try { return await readWhole(resolved, relativePath, signal) }
  catch (error) { throw channelError(error) }
}

/**
 * List one browser-workspace directory.
 * @param target - Browser-routed directory target. @param relativePath - Browser-relative directory path (root allowed).
 * @param route - The channel face. @param actor - The resolve-time actor. @param label - Workspace title.
 * @param signal - Cancellation.
 * @returns one entry per direct child in stable name order.
 */
export async function browserListDir(target: FsTarget, relativePath: string, route: BrowserRoute, actor: unknown, signal: AbortSignal): Promise<FsDirEntry[]> {
  checkRelative(relativePath, true)
  const resolved = resolveGrant(route, target, actor, 'read')
  try {
    const listing = await resolved.route.request(resolved.actor, resolved.grantId, { kind: 'list', path: relativePath }, signal)
    if (listing.kind !== 'list') throw new FsError(`browser list returned ${listing.kind}`, 'FS_IO_ERROR')
    return listing.entries.map(entry => ({
      name: entry.name,
      type: entry.kind === 'directory' ? 'directory' : 'file',
      target: { targetKey: FsTargetKey(`${target.targetKey}/${entry.name}`), displayPath: `${target.displayPath}/${entry.name}` },
      ...entry.size !== null ? { version: FsVersion(`browser:${entry.name}:${entry.size}`), size: entry.size } : {},
    }))
  } catch (error) { throw channelError(error) }
}

/**
 * Write one new text file into the browser workspace (create only: the broker
 * refuses to overwrite, and every write needs the browser's confirmation).
 * @param target - Browser-routed target. @param relativePath - Single-segment new file name.
 * @param content - Full UTF-8 content. @param route - The channel face. @param actor - The resolve-time actor.
 * @param label - Workspace title. @param signal - Cancellation.
 * @returns the write outcome (always a create).
 */
export async function browserWriteText(target: FsTarget, relativePath: string, content: string, route: BrowserRoute, actor: unknown, signal: AbortSignal): Promise<FsWriteOutcome> {
  const resolved = resolveGrant(route, target, actor, 'write')
  try {
    const value = await resolved.route.request(resolved.actor, resolved.grantId, { kind: 'workspaceWrite', name: relativePath, text: content }, signal)
    if (value.kind !== 'write') throw new FsError(`browser write returned ${value.kind}`, 'FS_IO_ERROR')
    // The confirmed name must be the requested name: the ordinary write never renames.
    if (value.name !== relativePath) {
      throw new FsError(`browser wrote "${value.name}" instead of the requested "${relativePath}"`, 'FS_IO_ERROR')
    }
    return { operation: 'create', version: FsVersion(`browser:${target.targetKey}:${value.bytes}`), before: null, after: content }
  } catch (error) { throw channelError(error) }
}
