/** Gateway publish flow: channel metadata validation, generation, and the commit-point record. */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { dump, load } from 'js-yaml'
import { afterEach, describe, expect, it } from 'vitest'
import {
  gatewayUpdateMetadataDocument,
  parseUpdateMetadata,
  publishToGateway,
} from '../scripts/publish-to-gateway.ts'

const INSTALLER_NAME = 'deepseek-harness-1.2.3-win-x64.exe'
const INSTALLER_BYTES = Buffer.from('MZfake-installer-bytes-for-spec')
const BLOCKMAP_BYTES = Buffer.from('blockmap-bytes')

const roots: string[] = []

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

function writeBytes(path: string, bytes: Buffer): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, bytes)
}

interface FixturePaths {
  readonly repositoryRoot: string
  readonly appRoot: string
  readonly artifactsRoot: string
}

function createFixture(version = '1.2.3', desktopVersion = version): FixturePaths {
  const root = mkdtempSync(join(tmpdir(), 'dsh-desktop-publish-'))
  roots.push(root)
  const repositoryRoot = join(root, 'repo')
  const appRoot = join(repositoryRoot, 'apps', 'desktop')
  const artifactsRoot = join(root, 'unsigned-artifacts')
  write(join(repositoryRoot, 'package.json'), `${JSON.stringify({ name: '@deepseek-ai/dsh-root', version })}\n`)
  write(join(appRoot, 'package.json'), `${JSON.stringify({ name: '@deepseek-ai/dsh-desktop', version: desktopVersion })}\n`)
  mkdirSync(artifactsRoot, { recursive: true })
  return { repositoryRoot, appRoot, artifactsRoot }
}

function sha512Of(path: string): string {
  return createHash('sha512').update(readFileSync(path)).digest('base64')
}

function writeInstallerSet(fixture: FixturePaths): string {
  writeBytes(join(fixture.artifactsRoot, INSTALLER_NAME), INSTALLER_BYTES)
  writeBytes(join(fixture.artifactsRoot, `${INSTALLER_NAME}.blockmap`), BLOCKMAP_BYTES)
  const sha512 = sha512Of(join(fixture.artifactsRoot, INSTALLER_NAME))
  write(join(fixture.artifactsRoot, 'latest.yml'), `${dump({
    version: '1.2.3',
    files: [{ url: INSTALLER_NAME, sha512, size: INSTALLER_BYTES.length, blockMapSize: BLOCKMAP_BYTES.length }],
    path: INSTALLER_NAME,
    sha512,
  })}\n`)
  return sha512
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('channel metadata validation', () => {
  const valid = {
    version: '1.2.3',
    files: [{ url: INSTALLER_NAME, sha512: 'hash==', size: 3, blockMapSize: 2 }],
    path: INSTALLER_NAME,
    sha512: 'hash==',
  }

  it('accepts the electron-builder generic channel document', () => {
    expect(parseUpdateMetadata(valid, 'latest.yml', INSTALLER_NAME, '1.2.3')).toEqual({
      version: '1.2.3',
      filename: INSTALLER_NAME,
      sha512: 'hash==',
      size: 3,
      blockMapSize: 2,
    })
  })

  it('rejects a document whose version, file set, target name, or hashes are wrong', () => {
    const broken = (patch: Record<string, unknown>): unknown => ({ ...valid, ...patch })
    expect(() => parseUpdateMetadata(broken({ version: '9.9.9' }), 'latest.yml', INSTALLER_NAME, '1.2.3')).toThrow(/does not match/u)
    expect(() => parseUpdateMetadata(broken({ files: [] }), 'latest.yml', INSTALLER_NAME, '1.2.3')).toThrow(/exactly one/u)
    expect(() => parseUpdateMetadata(broken({
      files: [{ url: 'other.exe', sha512: 'hash==', size: 3, blockMapSize: 2 }],
    }), 'latest.yml', INSTALLER_NAME, '1.2.3')).toThrow(/must reference/u)
    expect(() => parseUpdateMetadata(broken({
      files: [{ url: INSTALLER_NAME, sha512: '', size: 3, blockMapSize: 2 }],
    }), 'latest.yml', INSTALLER_NAME, '1.2.3')).toThrow(/sha512/u)
    expect(() => parseUpdateMetadata(broken({
      files: [{ url: INSTALLER_NAME, sha512: 'hash==', size: 3 }],
    }), 'latest.yml', INSTALLER_NAME, '1.2.3')).not.toThrow()
    // A present blockMapSize must still be a positive integer; the absent one
    // is the electron-builder unsigned shape and means full-download updates.
    expect(() => parseUpdateMetadata(broken({
      files: [{ url: INSTALLER_NAME, sha512: 'hash==', size: 3, blockMapSize: 0 }],
    }), 'latest.yml', INSTALLER_NAME, '1.2.3')).toThrow(/blockMapSize/u)
  })
})

describe('generated channel document', () => {
  it('carries the electron-builder generic channel fields', () => {
    const document = gatewayUpdateMetadataDocument('1.2.3', INSTALLER_NAME, 'hash==', 7, 4)
    expect(document.version).toBe('1.2.3')
    expect(document.files).toEqual([{ url: INSTALLER_NAME, sha512: 'hash==', size: 7, blockMapSize: 4 }])
    expect(document.path).toBe(INSTALLER_NAME)
    expect(document.sha512).toBe('hash==')
    expect(typeof document.releaseDate).toBe('string')
  })
})

describe('gateway publish flow', () => {
  it('copies the validated installer set and writes version.json as the commit point', async () => {
    const fixture = createFixture()
    writeInstallerSet(fixture)
    const outDir = join(fixture.repositoryRoot, 'gateway', 'installers')

    const result = await publishToGateway({
      repositoryRoot: fixture.repositoryRoot,
      appRoot: fixture.appRoot,
      artifactsRoot: fixture.artifactsRoot,
      outDir,
    })

    expect(result).toMatchObject({
      version: '1.2.3',
      installer: INSTALLER_NAME,
      blockmap: `${INSTALLER_NAME}.blockmap`,
      metadata: 'latest.yml',
      sha512: sha512Of(join(outDir, INSTALLER_NAME)),
      size: INSTALLER_BYTES.length,
    })
    expect(readdirSync(outDir).sort()).toEqual([
      INSTALLER_NAME,
      `${INSTALLER_NAME}.blockmap`,
      'latest.yml',
      'version.json',
    ].sort())
    expect(JSON.parse(readFileSync(join(outDir, 'version.json'), 'utf8'))).toEqual({
      version: '1.2.3',
      file: INSTALLER_NAME,
      sha512: sha512Of(join(outDir, INSTALLER_NAME)),
      size: INSTALLER_BYTES.length,
    })
  })

  it('refuses to publish when the channel yml disagrees with the executable hash', async () => {
    const fixture = createFixture()
    writeBytes(join(fixture.artifactsRoot, INSTALLER_NAME), INSTALLER_BYTES)
    writeBytes(join(fixture.artifactsRoot, `${INSTALLER_NAME}.blockmap`), BLOCKMAP_BYTES)
    write(join(fixture.artifactsRoot, 'latest.yml'), `${dump({
      version: '1.2.3',
      files: [{ url: INSTALLER_NAME, sha512: 'wrong-hash', size: INSTALLER_BYTES.length, blockMapSize: BLOCKMAP_BYTES.length }],
      path: INSTALLER_NAME,
      sha512: 'wrong-hash',
    })}\n`)
    const outDir = join(fixture.repositoryRoot, 'gateway', 'installers')

    await expect(publishToGateway({
      repositoryRoot: fixture.repositoryRoot,
      appRoot: fixture.appRoot,
      artifactsRoot: fixture.artifactsRoot,
      outDir,
    })).rejects.toThrow(/sha512 does not match/u)
    expect(existsSync(outDir)).toBe(false)
  })

  it('generates the channel yml when electron-builder left none, pinned to the real executable hash', async () => {
    const fixture = createFixture()
    writeBytes(join(fixture.artifactsRoot, INSTALLER_NAME), INSTALLER_BYTES)
    writeBytes(join(fixture.artifactsRoot, `${INSTALLER_NAME}.blockmap`), BLOCKMAP_BYTES)
    const outDir = join(fixture.repositoryRoot, 'gateway', 'installers')

    await publishToGateway({
      repositoryRoot: fixture.repositoryRoot,
      appRoot: fixture.appRoot,
      artifactsRoot: fixture.artifactsRoot,
      outDir,
    })

    const served = load(readFileSync(join(outDir, 'latest.yml'), 'utf8')) as {
      version?: unknown
      files?: Array<{ url?: unknown; sha512?: unknown; size?: unknown; blockMapSize?: unknown }>
    }
    expect(served.version).toBe('1.2.3')
    expect(served.files).toEqual([{
      url: INSTALLER_NAME,
      sha512: sha512Of(join(outDir, INSTALLER_NAME)),
      size: INSTALLER_BYTES.length,
      blockMapSize: BLOCKMAP_BYTES.length,
    }])
  })

  it('rejects mismatched repository versions and a missing differential blockmap', async () => {
    const mismatched = createFixture('1.2.3', '9.9.9')
    await expect(publishToGateway({
      repositoryRoot: mismatched.repositoryRoot,
      appRoot: mismatched.appRoot,
      artifactsRoot: mismatched.artifactsRoot,
      outDir: join(mismatched.artifactsRoot, 'out'),
    })).rejects.toThrow(/does not match current dsh version/u)

    const fixture = createFixture()
    writeBytes(join(fixture.artifactsRoot, INSTALLER_NAME), INSTALLER_BYTES)
    await expect(publishToGateway({
      repositoryRoot: fixture.repositoryRoot,
      appRoot: fixture.appRoot,
      artifactsRoot: fixture.artifactsRoot,
      outDir: join(fixture.artifactsRoot, 'out'),
    })).rejects.toThrow(/missing or empty artifact/u)
  })
})
