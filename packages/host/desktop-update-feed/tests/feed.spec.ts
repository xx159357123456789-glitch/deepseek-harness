/**
 * The desktop-update-feed routes over a real WebServer booted through the
 * vendored Loader (the REAL-composition requirement): target/file admission
 * with traversal defense, the version document's three honesty states, byte
 * streaming, and the loud composition failure for a missing feed root. The
 * composition provides no `connection` service at all 鈥?the feed's anonymous
 * reachability is structural, and any accidental fence consult would fail
 * the boot instead of leaking into a runtime behavior difference.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'

// Node 24's fetch honors the proxy environment by default; a deployment with
// a broken system proxy would otherwise route these loopback requests through
// it and fail. The feed under test is loopback-only.
process.env.NO_PROXY = '127.0.0.1,localhost'
process.env.no_proxy = '127.0.0.1,localhost'

import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import * as DesktopUpdateFeed from '../src/index.ts'

let root: string | undefined
let context: Context | undefined
/** Feed roots to remove after the current test (the boot config dir is `root`). */
const feeds: string[] = []

/** Dispose the booted composition, if one is up. */
async function disposeContext(): Promise<void> {
  await context?.fiber.dispose()
  context = undefined
}

afterEach(async () => {
  await disposeContext()
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
  for (const feed of feeds.splice(0)) await rm(feed, { recursive: true, force: true })
})

const LATEST_YML = 'version: 9.9.9\npath: taolu-9.9.9.exe\n'
const EXE_BYTES = new Uint8Array([0x4d, 0x5a, 0x01, 0x02])

/** Boot webserver + desktop-update-feed over one prepared feed root through the real Loader. */
async function boot(feedRoot: string): Promise<string> {
  root = await mkdtemp(join(tmpdir(), 'dsh-desktop-update-feed-'))
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-host-webserver'",
    '  config:',
    "    host: '127.0.0.1'",
    '    port: 0',
    "- name: '@deepseek-ai/dsh-host-desktop-update-feed'",
    '  config:',
    `    feedRoot: ${JSON.stringify(feedRoot)}`,
    '',
  ].join('\n'))

  context = new Context()
  context.baseUrl = pathToFileURL(root).href + '/'
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-host-webserver', WebServer],
    ['@deepseek-ai/dsh-host-desktop-update-feed', DesktopUpdateFeed],
  ])
  context.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as unknown as NonNullable<typeof context.loader.internal>
  await context.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(configPath).href },
  })
  await context.loader.await()
  expect([...context.loader.entries()].filter(entry => entry.fiber === undefined && !entry.disabled)).toEqual([])
  return `http://127.0.0.1:${String(context.webServer.port)}`
}

/** One published feed root: win-x64 latest.yml, a real MZ-prefixed installer, and the commit point. */
async function publishedFeed(): Promise<string> {
  const feedRoot = await mkdtemp(join(tmpdir(), 'dsh-desktop-update-feed-published-'))
  feeds.push(feedRoot)
  await mkdir(join(feedRoot, 'win-x64'), { recursive: true })
  await writeFile(join(feedRoot, 'win-x64', 'latest.yml'), LATEST_YML)
  await writeFile(join(feedRoot, 'win-x64', 'taolu-9.9.9.exe'), EXE_BYTES)
  await writeFile(join(feedRoot, 'version.json'), JSON.stringify({
    version: '9.9.9', file: 'taolu-9.9.9.exe', sha512: 'a'.repeat(128),
  }))
  return feedRoot
}

describe('the installer feed routes', () => {
  it('serves latest.yml as yaml and the installer as octet-stream bytes', async () => {
    const origin = await boot(await publishedFeed())
    const yml = await fetch(`${origin}/_/harness/desktop/stable/win-x64/latest.yml`)
    expect(yml.status).toBe(200)
    expect(yml.headers.get('content-type')).toBe('text/yaml; charset=utf-8')
    expect(await yml.text()).toBe(LATEST_YML)
    const exe = await fetch(`${origin}/_/harness/desktop/stable/win-x64/taolu-9.9.9.exe`)
    expect(exe.status).toBe(200)
    expect(exe.headers.get('content-type')).toBe('application/octet-stream')
    const bytes = new Uint8Array(await exe.arrayBuffer())
    expect([bytes[0], bytes[1]]).toEqual([0x4d, 0x5a])
  })

  it('rejects targets outside the fixed set, traversal names, and dotfiles', async () => {
    const origin = await boot(await publishedFeed())
    for (const path of [
      '/_/harness/desktop/stable/bogus-target/latest.yml',
      '/_/harness/desktop/stable/win-x64/%2e%2e%2fversion.json',
      '/_/harness/desktop/stable/win-x64/.hidden',
      '/_/harness/desktop/stable/win-x64/nested/taolu.exe',
      '/_/harness/desktop/stable/win-x64/',
      '/_/harness/desktop/stable/win-x64/missing.yml',
    ]) {
      const response = await fetch(`${origin}${path}`)
      expect([400, 404]).toContain(response.status)
    }
    const dotfile = await fetch(`${origin}/_/harness/desktop/stable/win-x64/%2e%2e%2fversion.json`)
    expect(dotfile.status).toBe(400)
    expect(await dotfile.json()).toMatchObject({ code: 'INVALID_FILE' })
  })

  it('reports /api/version honestly across the missing, published, and corrupt states', async () => {
    const empty = await mkdtemp(join(tmpdir(), 'dsh-desktop-update-feed-empty-'))
    feeds.push(empty)
    const emptyOrigin = await boot(empty)
    const missing = await fetch(`${emptyOrigin}/api/version`)
    expect(missing.status).toBe(200)
    expect(await missing.json()).toEqual({})
    await disposeContext()

    const origin = await boot(await publishedFeed())
    const published = await fetch(`${origin}/api/version`)
    expect(published.status).toBe(200)
    expect(await published.json()).toEqual({
      version: '9.9.9',
      installer: { version: '9.9.9', file: 'taolu-9.9.9.exe', sha512: 'a'.repeat(128) },
    })
    await disposeContext()

    const corruptRoot = await mkdtemp(join(tmpdir(), 'dsh-desktop-update-feed-corrupt-'))
    feeds.push(corruptRoot)
    await writeFile(join(corruptRoot, 'version.json'), '{ not json')
    const corruptOrigin = await boot(corruptRoot)
    const corrupt = await fetch(`${corruptOrigin}/api/version`)
    expect(corrupt.status).toBe(500)
    expect(await corrupt.json()).toMatchObject({ code: 'INSTALLER_METADATA_INVALID' })
  })

  it('serves /api/download with the same basename admission as the feed directory', async () => {
    const origin = await boot(await publishedFeed())
    const ws = Reflect.get(context as object, 'webServer') as { exact: Map<string, unknown>; prefixes: Map<string, unknown> }
    // eslint-disable-next-line no-console
    console.log('DEBUG tables', JSON.stringify([...ws.exact.keys()]), JSON.stringify([...ws.prefixes.keys()]))
    const yml = await fetch(`${origin}/api/download/latest.yml`)
    expect(yml.status).toBe(404)
    const committed = await fetch(`${origin}/api/download/version.json`)
    // eslint-disable-next-line no-console
    console.log('DEBUG committed', committed.status, await committed.text())
    expect(committed.status).toBe(200)
    const traversal = await fetch(`${origin}/api/download/%2e%2e%2fsecret.txt`)
    expect(traversal.status).toBe(400)
  })
})

describe('the composition', () => {
  it('fails the feed row and mounts no feed route when the feed root does not exist', async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-desktop-update-feed-'))
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, [
      "- name: '@deepseek-ai/dsh-host-webserver'",
      '  config:',
      "    host: '127.0.0.1'",
      '    port: 0',
      "- name: '@deepseek-ai/dsh-host-desktop-update-feed'",
      '  config:',
      `    feedRoot: ${JSON.stringify(join(root, 'does-not-exist'))}`,
      '',
    ].join('\n'))
    context = new Context()
    context.baseUrl = pathToFileURL(root).href + '/'
    await context.plugin(Loader)
    context.loader.builtins.include = Include
    const modules = new Map<string, unknown>([
      ['@deepseek-ai/dsh-host-webserver', WebServer],
      ['@deepseek-ai/dsh-host-desktop-update-feed', DesktopUpdateFeed],
    ])
    context.loader.internal = {
      version: 'v2',
      async import(specifier: string) {
        if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
        return modules.get(specifier)
      },
    } as unknown as NonNullable<typeof context.loader.internal>
    await context.loader.create({
      name: 'cordis:include',
      config: { path: pathToFileURL(configPath).href },
    })
    // The row's mount throw surfaces as a failed fiber — the loud artifact the
    // launcher and the watchdog report (nothing listens, guard round says down).
    // The row's mount throw surfaces as a failed fiber — the loud artifact the
    // launcher and the watchdog report (nothing listens, guard round says down).
    // No feed route may serve in that state.
    const response = await fetch(`http://127.0.0.1:${String(Reflect.get(context as object, 'webServer').port)}/api/version`)
    expect(response.status).toBe(404)
  })
})
