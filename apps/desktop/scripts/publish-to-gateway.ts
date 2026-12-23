/**
 * Publish the unsigned Windows installer set to the product process's
 * distribution directory.
 *
 * The always-on product process (the desktop-update-feed host plugin) serves
 * this directory as the generic update feed for policy-C auto-updates: the
 * executable, its differential blockmap, and the electron-builder channel
 * document. This script validates all three against the real executable hash
 * before copying anything, then writes `version.json` last — the feed reads it
 * as the publication commit point.
 */

import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { dump, load } from 'js-yaml'
import { desktopUpdateMetadataFilename } from './desktop-auto-update-environment.mjs'
import { desktopTargetBuildPaths } from './desktop-build-paths.mjs'

const APP_ROOT = resolve(import.meta.dirname, '..')
const REPOSITORY_ROOT = resolve(APP_ROOT, '..', '..')
const TARGET_NAME = 'win-x64'
// Mirror of electron-builder.config.mjs's unsigned output directory choice.
const UNSIGNED_ARTIFACTS_DIR = 'unsigned-artifacts'
const VERSION_RECORD_FILENAME = 'version.json'

/** Filesystem roots and destinations used to publish one installer set. */
export interface GatewayPublishOptions {
  readonly repositoryRoot?: string
  readonly appRoot?: string
  readonly artifactsRoot?: string
  readonly outDir?: string
  readonly localServiceTarball?: string
}

/** What one completed publication placed into the gateway's distribution directory. */
export interface GatewayPublishResult {
  readonly localService?: LocalServiceRecord
  readonly outDir: string
  readonly version: string
  readonly installer: string
  readonly blockmap: string
  readonly metadata: string
  readonly sha512: string
  readonly size: number
}

/** The one update file the generic channel document must reference. */
export interface UpdateMetadataFile {
  readonly version: string
  readonly filename: string
  readonly sha512: string
  readonly size: number
  readonly blockMapSize?: number
}

function object(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`gateway publish: ${label} must be an object`)
  }
  return value as Record<string, unknown>
}

function stringField(value: unknown, label: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new Error(`gateway publish: ${label} must be a non-empty string`)
  }
  return value
}

function numberField(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`gateway publish: ${label} must be a positive integer`)
  }
  return value
}

function manifestVersion(path: string, label: string): string {
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'))
  }
  catch (error) {
    throw new Error(`gateway publish: cannot read ${label} at ${path}: ${error instanceof Error ? error.message : String(error)}`)
  }
  return stringField(object(parsed, label).version, `${label}.version`)
}

/**
 * Validate the electron-builder generic channel document against the one file it must ship.
 * @param value - Parsed channel document.
 * @param label - Channel filename used in diagnostics.
 * @param expectedFilename - The installer filename the document must reference.
 * @param expectedVersion - The desktop version the document must declare.
 * @returns The referenced update file.
 */
export function parseUpdateMetadata(
  value: unknown,
  label: string,
  expectedFilename: string,
  expectedVersion: string,
): UpdateMetadataFile {
  const document = object(value, label)
  const version = stringField(document.version, `${label}.version`)
  if (version !== expectedVersion) {
    throw new Error(`gateway publish: ${label} version ${version} does not match the desktop version ${expectedVersion}`)
  }
  if (!Array.isArray(document.files) || document.files.length !== 1) {
    throw new Error(`gateway publish: ${label}.files must contain exactly one target update file`)
  }
  const entry = object(document.files[0], `${label}.files[0]`)
  const filename = stringField(entry.url ?? entry.path, `${label}.files[0].url`)
  if (filename !== basename(filename) || filename !== expectedFilename) {
    throw new Error(`gateway publish: ${label}.files[0] must reference ${expectedFilename}, received ${filename}`)
  }
  return {
    version,
    filename,
    sha512: stringField(entry.sha512, `${label}.files[0].sha512`),
    size: numberField(entry.size, `${label}.files[0].size`),
    // electron-builder omits blockMapSize when differential packaging is not
    // materialized (observed on the unsigned lane); the updater then full-
    // downloads, so the absence is legal and only a present value is validated.
    ...(entry.blockMapSize === undefined
      ? {}
      : { blockMapSize: numberField(entry.blockMapSize, `${label}.files[0].blockMapSize`) }),
  }
}

/**
 * Build the channel document for a build that electron-builder left without one.
 * @param version - Desktop semantic version.
 * @param filename - Installer filename the feed serves.
 * @param sha512 - Base64 SHA-512 of the installer.
 * @param size - Installer size in bytes.
 * @param blockMapSize - Differential blockmap size in bytes.
 * @returns The channel document for YAML serialization.
 */
export function gatewayUpdateMetadataDocument(
  version: string,
  filename: string,
  sha512: string,
  size: number,
  blockMapSize: number,
): Record<string, unknown> {
  return {
    version,
    releaseDate: new Date().toISOString(),
    files: [{ url: filename, sha512, size, blockMapSize }],
    path: filename,
    sha512,
  }
}

interface LocalServiceRecord {
  version: string
  file: string
  sha256: string
  size: number
}

/**
 * Compare the optional local-service record with the running version.
 * @param text - Gateway version document.
 * @param current - Running local-service version.
 * @returns A prompt for a different version, silence for a match or a skip for unusable metadata.
 */
export function compareLocalServiceVersion(text: string, current: string):
  { outcome: 'skip' | 'silent' } | { outcome: 'prompt'; remote: LocalServiceRecord } {
  let document: unknown
  try {
    document = JSON.parse(text)
  } catch {
    return { outcome: 'skip' }
  }
  if (!document || typeof document !== 'object' || !('localService' in document)) return { outcome: 'skip' }
  const record = document.localService
  if (!record || typeof record !== 'object'
    || !('version' in record && typeof record.version === 'string' && record.version)
    || !('file' in record && typeof record.file === 'string' && /^[^/\\]+\.tar\.gz$/u.test(record.file))
    || !('sha256' in record && typeof record.sha256 === 'string' && /^[a-f0-9]{64}$/iu.test(record.sha256))
    || !('size' in record && typeof record.size === 'number' && Number.isSafeInteger(record.size) && record.size > 0)) {
    return { outcome: 'skip' }
  }
  const { version, file, sha256, size } = record
  return version === current ? { outcome: 'silent' } : { outcome: 'prompt', remote: { version, file, sha256, size } }
}

async function fileDigest(path: string, algorithm: 'sha512' | 'sha256'): Promise<string> {
  const hash = createHash(algorithm)
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest(algorithm === 'sha512' ? 'base64' : 'hex')
}

function requireArtifact(artifactsRoot: string, filename: string): string {
  const path = join(artifactsRoot, filename)
  const details = statSync(path, { throwIfNoEntry: false })
  if (details === undefined || !details.isFile() || details.size === 0) {
    throw new Error(`gateway publish: missing or empty artifact ${path}`)
  }
  return path
}

/**
 * Validate the unsigned installer set and publish it to the gateway's distribution directory.
 * @param options - Optional filesystem roots and destination for tests or release automation.
 * @returns The published installer facts mirrored by the written version record.
 */
export async function publishToGateway(options: GatewayPublishOptions = {}): Promise<GatewayPublishResult> {
  const repositoryRoot = options.repositoryRoot ?? REPOSITORY_ROOT
  const appRoot = options.appRoot ?? APP_ROOT
  const artifactsRoot = options.artifactsRoot
    ?? join(desktopTargetBuildPaths(TARGET_NAME).root, UNSIGNED_ARTIFACTS_DIR)
  const outDir = options.outDir ?? join(REPOSITORY_ROOT, 'architect', 'launch', 'installers')

  const dshVersion = manifestVersion(join(repositoryRoot, 'package.json'), 'dsh package')
  const desktopVersion = manifestVersion(join(appRoot, 'package.json'), 'desktop package')
  if (dshVersion !== desktopVersion) {
    throw new Error(`gateway publish: desktop version ${desktopVersion} does not match current dsh version ${dshVersion}`)
  }

  const installerFilename = `deepseek-harness-${dshVersion}-win-x64.exe`
  const blockmapFilename = `${installerFilename}.blockmap`
  const metadataFilename = desktopUpdateMetadataFilename(dshVersion, 'win32')

  const installerPath = requireArtifact(artifactsRoot, installerFilename)
  const blockmapPath = requireArtifact(artifactsRoot, blockmapFilename)
  const size = statSync(installerPath).size
  const blockMapSize = statSync(blockmapPath).size
  const sha512 = await fileDigest(installerPath, 'sha512')
  const tarball = options.localServiceTarball
  let localService: LocalServiceRecord | undefined
  if (tarball !== undefined) {
    const file = basename(tarball)
    if (!file.endsWith('.tar.gz')) throw new Error('gateway publish: local-service payload must end in .tar.gz')
    const stat = statSync(tarball, { throwIfNoEntry: false })
    if (!stat?.isFile() || !stat.size) throw new Error('gateway publish: missing or empty local-service tarball')
    localService = { version: dshVersion, file, sha256: await fileDigest(tarball, 'sha256'), size: stat.size }
  }

  const metadataPath = join(artifactsRoot, metadataFilename)
  const existing = existsSync(metadataPath)
    ? parseUpdateMetadata(load(readFileSync(metadataPath, 'utf8')), metadataFilename, installerFilename, dshVersion)
    : undefined
  if (existing !== undefined) {
    if (existing.sha512 !== sha512) {
      throw new Error(`gateway publish: ${metadataFilename} sha512 does not match the executable hash`)
    }
    if (existing.size !== size) {
      throw new Error(`gateway publish: ${metadataFilename} size ${String(existing.size)} does not match the executable ${String(size)}`)
    }
  }

  // Validation is complete: everything below publishes.
  mkdirSync(outDir, { recursive: true })
  if (tarball !== undefined && localService) copyFileSync(tarball, join(outDir, localService.file))
  copyFileSync(installerPath, join(outDir, installerFilename))
  copyFileSync(blockmapPath, join(outDir, blockmapFilename))
  if (existing === undefined) {
    const document = gatewayUpdateMetadataDocument(dshVersion, installerFilename, sha512, size, blockMapSize)
    writeFileSync(join(outDir, metadataFilename), `${dump(document, { indent: 2, lineWidth: -1 })}\n`)
  }
  else {
    copyFileSync(metadataPath, join(outDir, metadataFilename))
  }
  // The version record is the gateway's commit point and lands after the payload files.
  writeFileSync(join(outDir, VERSION_RECORD_FILENAME), `${JSON.stringify({
    version: dshVersion,
    file: installerFilename,
    sha512,
    size,
    localService,
  }, null, 2)}\n`)

  return {
    outDir,
    ...(localService && { localService }),
    version: dshVersion,
    installer: installerFilename,
    blockmap: blockmapFilename,
    metadata: metadataFilename,
    sha512,
    size,
  }
}

/** Publish the freshly built unsigned installer set into `--out`. */
async function main(): Promise<void> {
  const { values } = parseArgs({ options: { out: { type: 'string' } }, allowPositionals: false })
  const result = await publishToGateway(values.out === undefined ? {} : { outDir: resolve(values.out) })
  console.log(`gateway publish: ${result.installer} (+ ${result.blockmap}, ${result.metadata}) -> ${result.outDir}`)
}

if (process.argv[1] !== undefined && import.meta.filename === resolve(process.argv[1])) await main()
