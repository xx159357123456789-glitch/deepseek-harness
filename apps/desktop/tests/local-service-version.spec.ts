/** Local-service version protocol: the publish branch's `localService` section and the consumer-side comparison. */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { dump } from 'js-yaml'
import { afterEach, describe, expect, it } from 'vitest'
import { compareLocalServiceVersion, publishToGateway } from '../scripts/publish-to-gateway.ts'

const INSTALLER_NAME = 'deepseek-harness-1.2.3-win-x64.exe'
const INSTALLER_BYTES = Buffer.from('MZfake-installer-bytes-for-spec')
const BLOCKMAP_BYTES = Buffer.from('blockmap-bytes')
const TARBALL_NAME = 'taolu-local-service-v1.2.3.tar.gz'
const TARBALL_BYTES = Buffer.from('fake-local-service-tarball-bytes')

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

function createFixture(version = '1.2.3'): FixturePaths {
  const root = mkdtempSync(join(tmpdir(), 'dsh-local-service-version-'))
  roots.push(root)
  const repositoryRoot = join(root, 'repo')
  const appRoot = join(repositoryRoot, 'apps', 'desktop')
  const artifactsRoot = join(root, 'unsigned-artifacts')
  write(join(repositoryRoot, 'package.json'), `${JSON.stringify({ name: '@deepseek-ai/dsh-root', version })}\n`)
  write(join(appRoot, 'package.json'), `${JSON.stringify({ name: '@deepseek-ai/dsh-desktop', version })}\n`)
  mkdirSync(artifactsRoot, { recursive: true })
  return { repositoryRoot, appRoot, artifactsRoot }
}

function sha512Of(path: string): string {
  return createHash('sha512').update(readFileSync(path)).digest('base64')
}

function tarballSha256(): string {
  return createHash('sha256').update(TARBALL_BYTES).digest('hex')
}

function writeInstallerSet(fixture: FixturePaths): void {
  writeBytes(join(fixture.artifactsRoot, INSTALLER_NAME), INSTALLER_BYTES)
  writeBytes(join(fixture.artifactsRoot, `${INSTALLER_NAME}.blockmap`), BLOCKMAP_BYTES)
  const sha512 = sha512Of(join(fixture.artifactsRoot, INSTALLER_NAME))
  write(join(fixture.artifactsRoot, 'latest.yml'), `${dump({
    version: '1.2.3',
    files: [{ url: INSTALLER_NAME, sha512, size: INSTALLER_BYTES.length, blockMapSize: BLOCKMAP_BYTES.length }],
    path: INSTALLER_NAME,
    sha512,
  })}\n`)
}

function publish(fixture: FixturePaths, outDir: string, localServiceTarball?: string): ReturnType<typeof publishToGateway> {
  return publishToGateway({
    repositoryRoot: fixture.repositoryRoot,
    appRoot: fixture.appRoot,
    artifactsRoot: fixture.artifactsRoot,
    outDir,
    ...(localServiceTarball === undefined ? {} : { localServiceTarball }),
  })
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('local-service publish branch', () => {
  it('adds the four-field localService section and leaves the installer record byte-identical', async () => {
    const fixture = createFixture()
    writeInstallerSet(fixture)
    const tarball = join(fixture.repositoryRoot, 'dist', TARBALL_NAME)
    writeBytes(tarball, TARBALL_BYTES)
    const defaultOut = join(fixture.repositoryRoot, 'gateway', 'default')
    const branchOut = join(fixture.repositoryRoot, 'gateway', 'branch')

    await publish(fixture, defaultOut)
    const result = await publish(fixture, branchOut, tarball)

    expect(result.localService).toEqual({
      version: '1.2.3',
      file: TARBALL_NAME,
      sha256: tarballSha256(),
      size: TARBALL_BYTES.length,
    })
    expect(readdirSync(branchOut).sort()).toEqual([
      INSTALLER_NAME,
      `${INSTALLER_NAME}.blockmap`,
      TARBALL_NAME,
      'latest.yml',
      'version.json',
    ].sort())

    const sha512 = sha512Of(join(branchOut, INSTALLER_NAME))
    const defaultText = readFileSync(join(defaultOut, 'version.json'), 'utf8')
    expect(defaultText).toBe(
      `{\n  "version": "1.2.3",\n  "file": "${INSTALLER_NAME}",\n  "sha512": "${sha512}",\n  "size": ${INSTALLER_BYTES.length}\n}\n`,
    )
    expect(readFileSync(join(branchOut, 'version.json'), 'utf8')).toBe(
      `{\n  "version": "1.2.3",\n  "file": "${INSTALLER_NAME}",\n  "sha512": "${sha512}",\n  "size": ${INSTALLER_BYTES.length},\n  "localService": {\n    "version": "1.2.3",\n    "file": "${TARBALL_NAME}",\n    "sha256": "${tarballSha256()}",\n    "size": ${TARBALL_BYTES.length}\n  }\n}\n`,
    )
  })

  it('refuses a missing or non-tar.gz local-service payload before publishing anything', async () => {
    const fixture = createFixture()
    writeInstallerSet(fixture)
    const outDir = join(fixture.repositoryRoot, 'gateway', 'installers')

    await expect(publish(fixture, outDir, join(fixture.artifactsRoot, 'absent.tar.gz')))
      .rejects.toThrow(/missing or empty local-service tarball/u)
    const notTarball = join(fixture.artifactsRoot, 'notes.txt')
    writeBytes(notTarball, Buffer.from('notes'))
    await expect(publish(fixture, outDir, notTarball)).rejects.toThrow(/\.tar\.gz/u)

    expect(existsSync(outDir)).toBe(false)
  })
})

describe('compareLocalServiceVersion', () => {
  const published = { version: '2.0.0', file: 'taolu-local-service-v2.0.0.tar.gz', sha256: 'ab'.repeat(32), size: 4096 }

  it('prompts when the published local-service version differs from the running one', () => {
    expect(compareLocalServiceVersion(
      JSON.stringify({ version: '1.2.3', file: INSTALLER_NAME, sha512: 'hash==', size: 7, localService: published }),
      '1.0.0',
    )).toEqual({ outcome: 'prompt', remote: published })
  })

  it('stays silent when the versions match', () => {
    expect(compareLocalServiceVersion(JSON.stringify({ localService: published }), '2.0.0')).toEqual({ outcome: 'silent' })
  })

  it('skips when the record carries no local-service section', () => {
    expect(compareLocalServiceVersion(
      JSON.stringify({ version: '1.2.3', file: INSTALLER_NAME, sha512: 'hash==', size: 7 }),
      '1.0.0',
    )).toEqual({ outcome: 'skip' })
  })

  it('skips when the feed body is not JSON', () => {
    expect(compareLocalServiceVersion('<html>502 Bad Gateway</html>', '1.0.0')).toEqual({ outcome: 'skip' })
  })

  it('skips when the local-service section is incomplete', () => {
    expect(compareLocalServiceVersion(
      JSON.stringify({ localService: { version: '2.0.0', file: published.file } }),
      '1.0.0',
    )).toEqual({ outcome: 'skip' })
  })

  it('compares the raw version.json text the gateway serves verbatim', async () => {
    const fixture = createFixture()
    writeInstallerSet(fixture)
    const tarball = join(fixture.repositoryRoot, 'dist', TARBALL_NAME)
    writeBytes(tarball, TARBALL_BYTES)
    const outDir = join(fixture.repositoryRoot, 'gateway', 'installers')
    await publish(fixture, outDir, tarball)

    const served = readFileSync(join(outDir, 'version.json'), 'utf8')
    expect(compareLocalServiceVersion(served, '0.0.0')).toEqual({
      outcome: 'prompt',
      remote: { version: '1.2.3', file: TARBALL_NAME, sha256: tarballSha256(), size: TARBALL_BYTES.length },
    })
    expect(compareLocalServiceVersion(served, '1.2.3')).toEqual({ outcome: 'silent' })
  })
})
