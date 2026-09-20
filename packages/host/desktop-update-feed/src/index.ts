/**
 * Host half of desktop-update-feed: the operator-published desktop installer
 * feed served from the composition's `webServer`, so the always-on product
 * process is the single update source of the strategy-C LAN delivery
 * (`architect/plans/PRESALES-DELIVERY-002.json`).
 *
 * Security has one home, here, and it is deliberately narrower than
 * open-in-app's. These routes never ask the composition's `connection`
 * service for a rejection: the desktop updater presents no browser session
 * (no login cookie, no Origin header a Host/Origin fence could match), so
 * the feed must be reachable anonymously. The exposure is bounded by
 * construction instead: GET-only routes over one operator-published
 * directory, names admitted through a fixed target set plus basename
 * equality, no path escapes, and no session, tool, or model-visible state
 * behind them. The only writable step is the operator running the publish
 * script; the routes never mutate anything.
 *
 * The version document keeps the retired gateway's honest error semantics:
 * a missing `version.json` means "nothing published yet" and the response
 * omits the installer section, while a present-but-corrupt document is a
 * loud `500 INSTALLER_METADATA_INVALID` — a broken publication never
 * masquerades as "no update available".
 */

import { createReadStream, readFileSync } from 'node:fs'
import { existsSync, statSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import z from '@deepseek-ai/schemastery'

/** Cordis function-plugin name. */
export const name = 'desktop-update-feed'
/** The route carrier; nothing else — the feed is anonymous by design. */
export const inject = ['webServer']

/** Desktop-update-feed host configuration. */
export interface Config {
  /**
   * Absolute path of the operator-published feed directory: one subdirectory
   * per update target plus the `version.json` commit point the publish
   * script writes last. Must exist when the plugin mounts.
   */
  readonly feedRoot: string
}

export const Config: z<Config> = z.object({
  feedRoot: z.string().required(),
})

/** The fixed feed path segments after the origin, per electron-builder's generic provider. */
const FEED_PREFIX = '/_/harness/desktop/stable'
/** The update targets the desktop release pipeline publishes (fixed by the packaging pipeline). */
const TARGETS = new Set(['mac-arm64', 'mac-x64', 'win-x64'])

/** One failed publish document: the commit point exists but does not parse or validate. */
class InstallerMetadataInvalid extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InstallerMetadataInvalid'
  }
}

/** The published installer record the version document commits to. */
interface PublishedInstaller {
  readonly version: string
  readonly file: string
  readonly sha512: string
}

/** Read `version.json` with the gateway's exact honesty: missing is empty, corrupt is loud. */
function publishedInstaller(feedRoot: string): PublishedInstaller | undefined {
  const path = join(feedRoot, 'version.json')
  if (!existsSync(path)) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'))
  }
  catch (error) {
    throw new InstallerMetadataInvalid(`version.json is not valid JSON: ${String(error)}`)
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new InstallerMetadataInvalid('version.json is not a JSON object')
  }
  const record = parsed as Record<string, unknown>
  for (const field of ['version', 'file', 'sha512'] as const) {
    if (typeof record[field] !== 'string' || (record[field] as string).length === 0) {
      throw new InstallerMetadataInvalid(`version.json has no string ${field}`)
    }
  }
  return { version: record.version as string, file: record.file as string, sha512: record.sha512 as string }
}

/** JSON response (no-store: publication state is a live fact). */
function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

/** 405 with the route's one supported method. */
function sendMethodNotAllowed(res: ServerResponse, allow: 'GET'): void {
  res.statusCode = 405
  res.setHeader('allow', allow)
  res.end()
}

/** Admit one request path segment as a plain file name: basename equality, no dotfiles, non-empty. */
function admittedName(raw: string): string | undefined {
  let name: string | undefined
  try {
    name = decodeURIComponent(raw)
  }
  catch {
    return undefined
  }
  if (name === '' || name !== basename(name) || name.startsWith('.') || name.includes('/') || name.includes('\\')) return undefined
  return name
}

/** Stream one feed file; a mid-stream read failure can only drop the connection. */
function sendFile(res: ServerResponse, absolutePath: string): void {
  const stats = statSync(absolutePath)
  if (!stats.isFile()) {
    sendJson(res, 400, { code: 'INVALID_FILE', message: 'not a regular file' })
    return
  }
  res.statusCode = 200
  res.setHeader('content-type', absolutePath.endsWith('.yml') ? 'text/yaml; charset=utf-8' : 'application/octet-stream')
  res.setHeader('content-length', String(stats.size))
  const stream = createReadStream(absolutePath)
  // Headers are already sent: a read failure at this point leaves no precise
  // answer, so drop the connection instead of appending a JSON error body.
  stream.on('error', () => res.destroy())
  stream.pipe(res)
}

/** Cordis function plugin: mount the three anonymous GET routes. */
export function apply(ctx: Context, config: Config): void {
  if (!isAbsolute(config.feedRoot) || !existsSync(config.feedRoot) || !statSync(config.feedRoot).isDirectory()) {
    throw new Error(`desktop-update-feed: feedRoot must be an existing absolute directory, got ${JSON.stringify(config.feedRoot)}`)
  }
  const feedRoot = config.feedRoot

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: FEED_PREFIX,
    handler: async (req: IncomingMessage, res: ServerResponse) => {
      if (req.method !== 'GET') {
        sendMethodNotAllowed(res, 'GET')
        return
      }
      const pathname = new URL(String(req.url), 'http://localhost').pathname
      const rest = pathname.slice(FEED_PREFIX.length).replace(/^\//, '')
      const [rawTarget, rawFile] = rest.split('/')
      // The target segment is validated but not used as a directory: the
      // publisher writes one flat directory per feed, and the channel document
      // plus the installer all live at its root.
      if (rawTarget === undefined || !TARGETS.has(rawTarget) || rawFile === undefined) {
        sendJson(res, 400, { code: 'INVALID_FILE', message: `invalid feed path: ${JSON.stringify(rest)}` })
        return
      }
      const admitted = admittedName(rawFile)
      if (admitted === undefined) {
        sendJson(res, 400, { code: 'INVALID_FILE', message: `invalid feed path: ${JSON.stringify(rest)}` })
        return
      }
      const absolutePath = join(feedRoot, admitted)
      if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
        sendJson(res, 404, { code: 'INSTALLER_NOT_FOUND', message: `no published file: ${rawTarget}/${admitted}` })
        return
      }
      sendFile(res, absolutePath)
    },
  }), 'desktop-update-feed: GET /_/harness/desktop/stable/<target>/<file>')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/api/version',
    handler: async (_req: IncomingMessage, res: ServerResponse) => {
      if (_req.method !== 'GET') {
        sendMethodNotAllowed(res, 'GET')
        return
      }
      try {
        const installer = publishedInstaller(feedRoot)
        sendJson(res, 200, installer === undefined ? {} : { version: installer.version, installer })
      }
      catch (error) {
        if (error instanceof InstallerMetadataInvalid) {
          sendJson(res, 500, { code: 'INSTALLER_METADATA_INVALID', message: error.message })
          return
        }
        throw error
      }
    },
  }), 'desktop-update-feed: GET /api/version')

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/api/download',
    handler: async (req: IncomingMessage, res: ServerResponse) => {
      if (req.method !== 'GET') {
        sendMethodNotAllowed(res, 'GET')
        return
      }
      const pathname = new URL(String(req.url), 'http://localhost').pathname
      const raw = pathname.slice('/api/download'.length).replace(/^\//, '')
      const file = admittedName(raw)
      if (file === undefined) {
        sendJson(res, 400, { code: 'INVALID_FILE', message: `invalid installer file name: ${JSON.stringify(raw)}` })
        return
      }
      const absolutePath = join(feedRoot, file)
      if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
        sendJson(res, 404, { code: 'INSTALLER_NOT_FOUND', message: `installer not found: ${file}` })
        return
      }
      sendFile(res, absolutePath)
    },
  }), 'desktop-update-feed: GET /api/download/<file>')
}
