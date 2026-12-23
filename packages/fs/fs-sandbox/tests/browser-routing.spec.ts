/**
 * Failure-branch tests for browser-workspace routing in the sandbox backend:
 * a browser session cwd routes through the browser-files channel and every
 * failure (missing service, missing actor, unregistered workspace, missing
 * grant, out-of-bounds path, non-create write intent) fails with a structured
 * FsError and never touches host paths.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { FsError } from '@deepseek-ai/dsh-fs'
import SandboxPolicyService from '@deepseek-ai/dsh-sandbox-policy'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { SandboxedFileSystem } from '@deepseek-ai/dsh-fs-sandbox'
import { BROWSER_WORKSPACE_PREFIX, browserTarget, isBrowserWorkspaceCwd } from '../src/browser.ts'

const URI = `${BROWSER_WORKSPACE_PREFIX}11111111-2222-4333-8444-555555555555`
const ACTOR: unique symbol = Symbol('actor') as unknown as unique symbol
const signal = new AbortController().signal

interface ChannelCall { readonly kind: string }

async function boot(options: {
  readonly withChannel?: boolean
  readonly withWorkspace?: boolean
  readonly grantFor?: (mode: 'read' | 'write') => string | undefined
}): Promise<{ fs: SandboxedFileSystem; calls: ChannelCall[]; dispose: () => Promise<void> }> {
  const ctx = new Context()
  const calls: ChannelCall[] = []
  if (options.withChannel === true) {
    ctx.provide('browserFiles', {
      limits: { maxReadBytes: 16 },
      request: async (_agent: unknown, _grantId: string, operation: ChannelCall) => {
        calls.push(operation)
        throw new Error('unexpected channel use in a failure-branch test')
      },
      findGrant: (_agent: unknown, mode: 'read' | 'write') => options.grantFor?.(mode),
    } as never)
  }
  if (options.withWorkspace === true) {
    ctx.provide('workspaceRegistry', {
      list: () => [{ path: URI, origin: 'browser' as const, title: 'folder' }],
    } as never)
  }
  await ctx.plugin(SessionProjectionRegistry, {})
  await ctx.plugin(SandboxPolicyService, { mode: 'workspace-write', workspaceRoot: tmpdir() })
  const fiber = await ctx.plugin(SandboxedFileSystem, { cwd: tmpdir() })
  return {
    fs: ctx.fs as SandboxedFileSystem,
    calls,
    dispose: async () => { await fiber.dispose() },
  }
}

let hostScratch: string

beforeEach(async () => {
  hostScratch = await mkdtemp(join(tmpdir(), 'dsh-fssbx-browser-'))
})

afterEach(async () => {
  await rm(hostScratch, { recursive: true, force: true })
})

describe('browser-workspace routing failure branches', () => {
  it('recognizes the cwd prefix and composes in-workspace targets', () => {
    expect(isBrowserWorkspaceCwd(URI)).toBe(true)
    expect(isBrowserWorkspaceCwd('C:\\work')).toBe(false)
    expect(browserTarget(URI, 'sub/file.txt').relativePath).toBe('sub/file.txt')
  })

  it('rejects an out-of-bounds path before any channel round-trip', async () => {
    const { fs, calls, dispose } = await boot({ withChannel: true, withWorkspace: true, grantFor: () => 'g' })
    try {
      await expect(fs.resolve('../escape.txt', { cwd: URI, actor: ACTOR })).rejects.toMatchObject({ code: 'FS_NOT_FOUND' })
      await expect(fs.resolve('C:/absolute.txt', { cwd: URI, actor: ACTOR })).rejects.toMatchObject({ code: 'FS_NOT_FOUND' })
      expect(calls).toEqual([])
    } finally { await dispose() }
  })

  it('fails closed without the browser-files service, without an actor, and for an unregistered workspace', async () => {
    const missing = await boot({ withWorkspace: true })
    const noActor = await boot({ withChannel: true, withWorkspace: true })
    const unknown = await boot({ withChannel: true })
    try {
      await expect(missing.fs.resolve('a.txt', { cwd: URI, actor: ACTOR })).rejects.toMatchObject({ code: 'FS_PERMISSION_DENIED' })
      await expect(noActor.fs.resolve('a.txt', { cwd: URI })).rejects.toMatchObject({ code: 'FS_PERMISSION_DENIED' })
      await expect(unknown.fs.resolve('a.txt', { cwd: URI, actor: ACTOR })).rejects.toMatchObject({ code: 'FS_PERMISSION_DENIED' })
      expect(missing.calls).toEqual([])
    } finally {
      await missing.dispose()
      await noActor.dispose()
      await unknown.dispose()
    }
  })

  it('rejects reads and writes without a live grant, never touching host paths', async () => {
    const { fs, calls, dispose } = await boot({ withChannel: true, withWorkspace: true, grantFor: () => undefined })
    try {
      const target = await fs.resolve('report.txt', { cwd: URI, actor: ACTOR })
      await expect(fs.readText(target, signal)).rejects.toBeInstanceOf(FsError)
      await expect(fs.writeText(target, 'content', undefined, signal)).rejects.toMatchObject({ code: 'FS_PERMISSION_DENIED' })
      expect(calls).toEqual([])
      // The same display path on the host stays untouched.
      const { existsSync } = await import('node:fs')
      expect(existsSync(join(hostScratch, 'report.txt'))).toBe(false)
    } finally { await dispose() }
  })

  it('rejects a version-guarded write intent for a browser target', async () => {
    const { fs, calls, dispose } = await boot({ withChannel: true, withWorkspace: true, grantFor: mode => mode === 'write' ? 'gw' : undefined })
    try {
      const target = await fs.resolve('report.txt', { cwd: URI, actor: ACTOR })
      await expect(fs.writeText(target, 'content', { kind: 'replaceIfVersion', version: 'browser:old' }, signal))
        .rejects.toMatchObject({ code: 'FS_NOT_OBSERVED' })
      expect(calls).toEqual([])
    } finally { await dispose() }
  })

  it('rejects an ordinary write without a live write grant', async () => {
    const { fs, calls, dispose } = await boot({ withChannel: true, withWorkspace: true, grantFor: mode => mode === 'write' ? 'gw' : undefined })
    try {
      const target = await fs.resolve('report.txt', { cwd: URI, actor: ACTOR })
      await expect(fs.writeText(target, 'content', { kind: 'createIfAbsent' }, signal))
        .rejects.toMatchObject({ code: 'FS_PERMISSION_DENIED' })
      expect(calls).toEqual([])
    } finally { await dispose() }
  })

  it('leaves host sessions completely unrouted (host paths resolve as before)', async () => {
    const { fs, dispose } = await boot({ withChannel: true, withWorkspace: true, grantFor: () => 'g' })
    try {
      const target = await fs.resolve('plain.txt', { cwd: hostScratch })
      expect(String(target.targetKey).startsWith(BROWSER_WORKSPACE_PREFIX)).toBe(false)
    } finally { await dispose() }
  })
})
