/**
 * Pack the private `dsh.bundle` workspace packages into the local distribution
 * directory the Desktop package set consumes as extra packed input.
 *
 * The release families skip every `private` manifest, so a private bundle
 * never receives a registry tarball, while the Desktop package-set closure
 * fails loud on any packed input requiring an unpacked internal package. This
 * script is the declared distribution channel for exactly that gap. It packs
 * each workspace manifest declaring `private` plus a `dsh.bundle` marker into
 * a standalone directory and records no publish order, because a distribution
 * set has no publish step. Public `dsh.bundle` packages stay out: the `dsh`
 * release family already packs them, and a second tarball here would
 * duplicate a package name across the Desktop closure inputs.
 */

import { existsSync, globSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { load } from 'js-yaml'
import { pnpmInvocation } from '../pnpm-invocation.ts'
import { tarballName } from './families.ts'
import { isEntry, runConcurrent } from './process.ts'
import { tarballFiles } from './tarball.ts'

/** Where the distribution tarballs land when `--out` is omitted. */
const DEFAULT_OUTPUT = 'dist/npm-local'

/** The workspace file whose `packages:` globs enumerate the manifest set. */
const WORKSPACE_FILE = 'pnpm-workspace.yaml'

/** The `dsh.bundle` declaration a bundle manifest carries. */
export interface BundleMarker {
  /** Patch document the bundle's runtime content resolves through. */
  readonly patch: string
}

/** One workspace package selected for local bundle distribution. */
export interface LocalBundlePackage {
  /** Package directory, as `pnpm --dir` resolves it. */
  readonly directory: string
  readonly name: string
  readonly version: string
  /** The validated `dsh.bundle.patch` declaration. */
  readonly patch: string
  readonly manifest: Readonly<Record<string, unknown>>
}

/**
 * Read the `dsh.bundle` marker off a parsed manifest.
 * @param manifest - parsed package manifest.
 * @returns The marker, or undefined when the manifest declares no bundle.
 */
export function bundleMarker(manifest: Readonly<Record<string, unknown>>): BundleMarker | undefined {
  const who = typeof manifest.name === 'string' ? manifest.name : '<unnamed>'
  const dsh = manifest.dsh
  if (dsh === undefined) return undefined
  if (dsh === null || typeof dsh !== 'object' || Array.isArray(dsh)) {
    throw new Error(`local bundle pack: ${who} has a non-object dsh field`)
  }
  const bundle = (dsh as Record<string, unknown>).bundle
  if (bundle === undefined) return undefined
  if (bundle === null || typeof bundle !== 'object' || Array.isArray(bundle)) {
    throw new Error(`local bundle pack: ${who} has a non-object dsh.bundle field`)
  }
  const patch = (bundle as Record<string, unknown>).patch
  if (typeof patch !== 'string' || patch === '') {
    throw new Error(`local bundle pack: ${who} declares dsh.bundle without a patch path`)
  }
  return { patch }
}

/**
 * The manifest globs the workspace's `pnpm-workspace.yaml` declares.
 * @param root - repository root holding the workspace file.
 * @returns One manifest glob per declared member area.
 */
export function workspaceManifestGlobs(root: string): string[] {
  const declared = (load(readFileSync(resolve(root, WORKSPACE_FILE), 'utf8')) as { packages?: unknown }).packages
  if (!Array.isArray(declared) || declared.length === 0) {
    throw new Error(`local bundle pack: ${WORKSPACE_FILE} declares no packages; the manifest set cannot be derived`)
  }
  return declared.map(member => `${String(member)}/package.json`)
}

/**
 * Select the local distribution set from parsed workspace manifests. Only
 * private `dsh.bundle` packages qualify: the publish channel owns every
 * non-private package, and a duplicate tarball would fail the Desktop
 * closure's fail-loud duplicate check.
 * @param manifests - parsed workspace manifests by manifest path, with `/` separators.
 * @returns Selected packages sorted by name.
 */
export function selectLocalBundleManifests(
  manifests: ReadonlyMap<string, Record<string, unknown>>,
): LocalBundlePackage[] {
  const selected = new Map<string, LocalBundlePackage>()
  for (const [manifestPath, manifest] of manifests) {
    const marker = bundleMarker(manifest)
    if (marker === undefined || manifest.private !== true) continue
    const name = requireString(manifest, 'name', manifestPath)
    const version = requireString(manifest, 'version', manifestPath)
    if (selected.has(name)) throw new Error(`local bundle pack: ${name} appears twice in the workspace`)
    selected.set(name, {
      directory: manifestPath.slice(0, manifestPath.length - '/package.json'.length),
      name,
      version,
      patch: marker.patch,
      manifest,
    })
  }
  if (selected.size === 0) {
    throw new Error('local bundle pack: no private dsh.bundle package found in the workspace; the Desktop distribution set would be empty')
  }
  return [...selected.values()].sort((left, right) => left.name.localeCompare(right.name))
}

/**
 * Enumerate the workspace manifests and select the local distribution set.
 * @param root - repository root.
 * @returns Selected packages sorted by name.
 */
export function selectLocalBundlePackages(root: string): LocalBundlePackage[] {
  const manifests = new Map<string, Record<string, unknown>>()
  for (const pattern of workspaceManifestGlobs(root)) {
    for (const path of globSync(pattern, { cwd: root }).sort()) {
      manifests.set(path.replaceAll('\\', '/'), readManifest(resolve(root, path)))
    }
  }
  return selectLocalBundleManifests(manifests)
}

/** Packs one selected bundle into the destination and returns the tarball filename. */
export type BundlePacker = (bundle: LocalBundlePackage, destination: string) => Promise<string>

/**
 * Assert that a packed tarball carries the file the bundle's patch declaration names.
 * @param bundle - the packed bundle.
 * @param files - every path inside the tarball.
 * @returns Nothing.
 */
export function assertBundlePatchPacked(bundle: LocalBundlePackage, files: readonly string[]): void {
  const declared = `package/${bundle.patch.replace(/^\.\//u, '').replaceAll('\\', '/')}`
  if (!files.includes(declared)) {
    throw new Error(`local bundle pack: ${bundle.name} packed no ${declared}; the dsh.bundle.patch declaration must reach the tarball`)
  }
}

/**
 * Pack one bundle with `pnpm pack` and check its payload.
 * @param bundle - the bundle to pack.
 * @param destination - absolute output directory.
 * @returns The tarball filename.
 */
export async function packBundleTarball(bundle: LocalBundlePackage, destination: string): Promise<string> {
  const invocation = pnpmInvocation(['--dir', bundle.directory, 'pack', '--pack-destination', destination])
  await runConcurrent(invocation.command, invocation.args)

  const filename = tarballName(bundle)
  const tarball = join(destination, filename)
  if (!existsSync(tarball)) throw new Error(`local bundle pack: ${bundle.name} produced no tarball at ${tarball}`)
  assertBundlePatchPacked(bundle, tarballFiles(tarball))
  return filename
}

/**
 * Pack the workspace's local distribution set into a fresh destination.
 * @param root - repository root.
 * @param destination - absolute output directory, recreated from empty.
 * @param pack - packs one bundle; the default drives the real `pnpm pack`.
 * @returns The tarball filenames in selection (name) order.
 */
export async function packLocalBundles(
  root: string,
  destination: string,
  pack: BundlePacker = packBundleTarball,
): Promise<string[]> {
  const bundles = selectLocalBundlePackages(root)
  rmSync(destination, { recursive: true, force: true })
  mkdirSync(destination, { recursive: true })

  const packed: string[] = []
  for (const bundle of bundles) packed.push(await pack(bundle, destination))
  return packed
}

/**
 * Read a required string field.
 * @param manifest - parsed manifest.
 * @param field - field name.
 * @param context - manifest path for the error message.
 * @returns The field value.
 */
function requireString(manifest: Record<string, unknown>, field: string, context: string): string {
  const value = manifest[field]
  if (typeof value !== 'string' || value === '') throw new Error(`local bundle pack: ${context} must declare a string ${field}`)
  return value
}

/**
 * Read and parse a manifest file.
 * @param path - absolute manifest path.
 * @returns The parsed object.
 */
function readManifest(path: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`local bundle pack: ${path} is not a JSON object`)
  }
  return parsed as Record<string, unknown>
}

/** Pack the private `dsh.bundle` packages into `--out`. */
async function main(): Promise<void> {
  const { values } = parseArgs({ options: { out: { type: 'string' } }, allowPositionals: false })
  const root = process.cwd()
  const destination = resolve(root, values.out ?? DEFAULT_OUTPUT)
  const packed = await packLocalBundles(root, destination)
  console.log(`local bundle pack: ${String(packed.length)} tarball(s) in ${values.out ?? DEFAULT_OUTPUT}`)
}

if (isEntry(import.meta.url)) await main()
