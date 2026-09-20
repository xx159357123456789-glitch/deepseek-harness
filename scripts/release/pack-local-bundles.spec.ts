/** Local bundle distribution: marker validation, workspace selection, and packing. */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PUBLISH_ORDER_FILE, tarballFiles } from './tarball.ts'
import {
  assertBundlePatchPacked,
  bundleMarker,
  packBundleTarball,
  packLocalBundles,
  selectLocalBundleManifests,
  selectLocalBundlePackages,
  type LocalBundlePackage,
} from './pack-local-bundles.ts'

const roots: string[] = []

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

/** A disposable workspace root whose globs reach two member areas. */
function createWorkspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-release-bundles-'))
  roots.push(root)
  write(join(root, 'pnpm-workspace.yaml'), 'packages:\n  - work/*/*\n  - solo/*\n')
  return root
}

function markedManifest(name: string, version: string, patch = './cordis.patch.yml'): Record<string, unknown> {
  return { name, version, private: true, dsh: { bundle: { patch } } }
}

function writeManifest(root: string, directory: string, manifest: Record<string, unknown>): void {
  write(join(root, directory, 'package.json'), `${JSON.stringify(manifest)}\n`)
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('bundle marker', () => {
  it('reads the patch path a manifest declares', () => {
    expect(bundleMarker(markedManifest('@deepseek-ai/dsh-x', '1.0.0'))).toEqual({ patch: './cordis.patch.yml' })
  })

  it('is absent without a dsh or bundle field', () => {
    expect(bundleMarker({ name: '@deepseek-ai/dsh-x' })).toBeUndefined()
    expect(bundleMarker({ dsh: {} })).toBeUndefined()
  })

  it('fails loud on a malformed declaration', () => {
    expect(() => bundleMarker({ dsh: 'yes' })).toThrow(/non-object dsh field/u)
    expect(() => bundleMarker({ dsh: { bundle: 'cordis.patch.yml' } })).toThrow(/non-object dsh\.bundle field/u)
    expect(() => bundleMarker({ dsh: { bundle: {} } })).toThrow(/declares dsh\.bundle without a patch path/u)
    expect(() => bundleMarker({ dsh: { bundle: { patch: '' } } })).toThrow(/declares dsh\.bundle without a patch path/u)
  })
})

describe('bundle manifest selection', () => {
  it('selects private dsh.bundle manifests by name and leaves the publish family its own', () => {
    const selected = selectLocalBundleManifests(new Map([
      ['work/bundle/zeta/package.json', markedManifest('@deepseek-ai/dsh-zeta', '1.0.0')],
      ['work/bundle/public/package.json', {
        name: '@deepseek-ai/dsh-public',
        version: '1.0.0',
        dsh: { bundle: { patch: './cordis.patch.yml' } },
      }],
      ['work/bundle/plain/package.json', { name: '@deepseek-ai/dsh-plain', version: '1.0.0', private: true }],
      ['solo/alpha/package.json', markedManifest('@deepseek-ai/dsh-alpha', '2.0.0', 'patch/nested.yml')],
    ]))

    expect(selected).toEqual([
      {
        directory: 'solo/alpha',
        name: '@deepseek-ai/dsh-alpha',
        version: '2.0.0',
        patch: 'patch/nested.yml',
        manifest: markedManifest('@deepseek-ai/dsh-alpha', '2.0.0', 'patch/nested.yml'),
      },
      {
        directory: 'work/bundle/zeta',
        name: '@deepseek-ai/dsh-zeta',
        version: '1.0.0',
        patch: './cordis.patch.yml',
        manifest: markedManifest('@deepseek-ai/dsh-zeta', '1.0.0'),
      },
    ])
  })

  it('rejects a malformed marker and a duplicated package name', () => {
    expect(() => selectLocalBundleManifests(new Map([
      ['work/bundle/broken/package.json', { name: '@deepseek-ai/dsh-broken', version: '1.0.0', private: true, dsh: { bundle: { patch: 42 } } }],
    ]))).toThrow(/declares dsh\.bundle without a patch path/u)
    expect(() => selectLocalBundleManifests(new Map([
      ['work/bundle/left/package.json', markedManifest('@deepseek-ai/dsh-twin', '1.0.0')],
      ['work/bundle/right/package.json', markedManifest('@deepseek-ai/dsh-twin', '1.0.0')],
    ]))).toThrow(/appears twice in the workspace/u)
  })

  it('refuses a workspace without private bundle packages', () => {
    expect(() => selectLocalBundleManifests(new Map([
      ['work/bundle/plain/package.json', { name: '@deepseek-ai/dsh-plain', version: '1.0.0', private: true }],
    ]))).toThrow(/no private dsh\.bundle package/u)
  })
})

describe('workspace enumeration', () => {
  it('enumerates the declared globs into the selected private bundles', () => {
    const root = createWorkspace()
    writeManifest(root, 'work/bundle/zeta', markedManifest('@deepseek-ai/dsh-zeta', '1.0.0'))
    writeManifest(root, 'solo/alpha', markedManifest('@deepseek-ai/dsh-alpha', '2.0.0'))
    writeManifest(root, 'work/bundle/plain', { name: '@deepseek-ai/dsh-plain', version: '1.0.0', private: true })

    expect(selectLocalBundlePackages(root).map(entry => entry.name)).toEqual([
      '@deepseek-ai/dsh-alpha',
      '@deepseek-ai/dsh-zeta',
    ])
  })

  it('refuses a workspace without private bundle packages', () => {
    const root = createWorkspace()
    writeManifest(root, 'work/bundle/plain', { name: '@deepseek-ai/dsh-plain', version: '1.0.0', private: true })

    expect(() => selectLocalBundlePackages(root)).toThrow(/no private dsh\.bundle package/u)
  })
})

describe('packed payload assertion', () => {
  const bundle: LocalBundlePackage = {
    directory: 'work/bundle/zeta',
    name: '@deepseek-ai/dsh-zeta',
    version: '1.0.0',
    patch: './cordis.patch.yml',
    manifest: {},
  }

  it('accepts a tarball that carries the declared patch file', () => {
    expect(() => {
      assertBundlePatchPacked(bundle, ['package/package.json', 'package/cordis.patch.yml'])
    }).not.toThrow()
  })

  it('rejects a tarball without it and names the missing file', () => {
    expect(() => {
      assertBundlePatchPacked(bundle, ['package/package.json'])
    }).toThrow(/packed no package\/cordis\.patch\.yml/u)
  })

  it('resolves a nested patch declaration below package/', () => {
    expect(() => {
      assertBundlePatchPacked(
        { ...bundle, patch: 'patch/nested.yml' },
        ['package/package.json', 'package/patch/nested.yml'],
      )
    }).not.toThrow()
    expect(() => {
      assertBundlePatchPacked({ ...bundle, patch: 'patch/nested.yml' }, ['package/package.json'])
    }).toThrow(/package\/patch\/nested\.yml/u)
  })
})

describe('distribution packing', () => {
  it('recreates the destination and packs the selected bundles in name order', async () => {
    const root = createWorkspace()
    writeManifest(root, 'work/bundle/zeta', markedManifest('@deepseek-ai/dsh-zeta', '1.0.0'))
    writeManifest(root, 'solo/alpha', markedManifest('@deepseek-ai/dsh-alpha', '2.0.0'))
    const destination = join(root, 'out')
    write(join(destination, 'stale.tgz'), 'stale\n')

    const fakeName = (name: string): string => `${name.slice('@deepseek-ai/'.length)}.tgz`
    const packedBy: string[] = []
    const packed = await packLocalBundles(root, destination, async (bundle, out) => {
      packedBy.push(`${bundle.name} -> ${out}`)
      write(join(out, fakeName(bundle.name)), 'tarball\n')
      return fakeName(bundle.name)
    })

    expect(packed).toEqual([fakeName('@deepseek-ai/dsh-alpha'), fakeName('@deepseek-ai/dsh-zeta')])
    expect(packedBy).toEqual([
      `@deepseek-ai/dsh-alpha -> ${destination}`,
      `@deepseek-ai/dsh-zeta -> ${destination}`,
    ])
    expect(existsSync(join(destination, 'stale.tgz'))).toBe(false)
    expect(readdirSync(destination).sort()).toEqual([fakeName('@deepseek-ai/dsh-alpha'), fakeName('@deepseek-ai/dsh-zeta')])
  })
})

const pnpmLifecycleReady = process.env.npm_execpath !== undefined && process.env.npm_execpath !== ''

describe.runIf(pnpmLifecycleReady)('packed through the real pnpm', () => {
  it('produces the bundle tarball with its declared patch and no publish order', async () => {
    const root = mkdtempSync(join(tmpdir(), 'dsh-release-bundle-e2e-'))
    roots.push(root)
    const directory = join(root, 'bundle')
    write(join(directory, 'package.json'), `${JSON.stringify({
      name: '@deepseek-ai/dsh-spec-bundle',
      version: '0.0.1',
      private: true,
      files: ['cordis.patch.yml'],
      dsh: { bundle: { patch: './cordis.patch.yml' } },
    })}\n`)
    write(join(directory, 'cordis.patch.yml'), 'plugins: []\n')
    const destination = join(root, 'out')
    const bundle: LocalBundlePackage = {
      directory,
      name: '@deepseek-ai/dsh-spec-bundle',
      version: '0.0.1',
      patch: './cordis.patch.yml',
      manifest: {},
    }

    const filename = await packBundleTarball(bundle, destination)

    expect(filename).toBe('deepseek-ai-dsh-spec-bundle-0.0.1.tgz')
    expect(readdirSync(destination).sort()).toEqual([filename])
    expect(readdirSync(destination)).not.toContain(PUBLISH_ORDER_FILE)
    assertBundlePatchPacked(bundle, tarballFiles(join(destination, filename)))
  }, 120_000)
})
