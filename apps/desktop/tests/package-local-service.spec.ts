import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  assertServicePackage,
  assembleLocalServicePackage,
} from '../scripts/package-local-service.ts'

const LAUNCH_DIR = resolve(import.meta.dirname, '..', '..', '..', 'architect', 'launch', 'local-service')

const tempRoots: string[] = []

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-local-service-'))
  tempRoots.push(root)
  return root
}

function fakePrepareTrees(root: string): { runtimeRoot: string; dshRoot: string } {
  const runtimeRoot = join(root, 'runtime')
  const dshRoot = join(root, 'dsh')
  mkdirSync(join(runtimeRoot, 'node'), { recursive: true })
  writeFileSync(join(runtimeRoot, 'node', 'node.exe'), 'node-binary')
  const taolu = join(dshRoot, 'node_modules', '@deepseek-ai', 'dsh-taolu-web')
  mkdirSync(join(taolu, 'presets'), { recursive: true })
  mkdirSync(join(taolu, 'skills'), { recursive: true })
  writeFileSync(join(taolu, 'presets', 'cordis.yml'), 'preset\n')
  writeFileSync(join(taolu, 'skills', 'gbd.md'), 'skill\n')
  mkdirSync(join(dshRoot, 'node_modules', '@deepseek-ai', 'dsh', 'lib'), { recursive: true })
  writeFileSync(join(dshRoot, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'), 'cli\n')
  return { runtimeRoot, dshRoot }
}

async function assembleInto(root: string): Promise<string> {
  const { runtimeRoot, dshRoot } = fakePrepareTrees(root)
  return assembleLocalServicePackage({
    runtimeRoot,
    dshRoot,
    outputRoot: join(root, 'out'),
    version: '0.1.5-rc.3',
    launchSource: LAUNCH_DIR,
  })
}

afterAll(() => {
  for (const root of tempRoots) rmSync(root, { recursive: true, force: true })
})

describe('assertServicePackage', () => {
  it('accepts a correctly assembled service package tree', async () => {
    const root = tempRoot()
    const packageDir = await assembleInto(root)
    expect(() => assertServicePackage(packageDir)).not.toThrow()
  })

  it('rejects a tree missing node.exe', async () => {
    const root = tempRoot()
    const packageDir = await assembleInto(root)
    rmSync(join(packageDir, 'node', 'node.exe'))
    expect(() => assertServicePackage(packageDir)).toThrow(/node\.exe/u)
  })

  it('rejects a tree missing the dsh CLI entry', async () => {
    const root = tempRoot()
    const packageDir = await assembleInto(root)
    rmSync(join(packageDir, 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'))
    expect(() => assertServicePackage(packageDir)).toThrow(/bin\.js/u)
  })

  it('rejects a tree missing the taolu presets directory', async () => {
    const root = tempRoot()
    const packageDir = await assembleInto(root)
    rmSync(join(packageDir, 'dsh', 'node_modules', '@deepseek-ai', 'dsh-taolu-web', 'presets'), { recursive: true })
    expect(() => assertServicePackage(packageDir)).toThrow(/presets/u)
  })

  it('rejects a tree whose start-local.ps1 still carries card-2 placeholders', async () => {
    const root = tempRoot()
    const packageDir = await assembleInto(root)
    writeFileSync(join(packageDir, 'start-local.ps1'), '# 占位：卡 2 打包时落定\n')
    expect(() => assertServicePackage(packageDir)).toThrow(/占位|卡 2/u)
  })

  it('rejects a tree missing the one-click launcher', async () => {
    const root = tempRoot()
    const packageDir = await assembleInto(root)
    rmSync(join(packageDir, '启动售前方案.bat'))
    expect(() => assertServicePackage(packageDir)).toThrow(/启动售前方案\.bat/u)
  })

  it('rejects a tree missing the key module runtime dependencies', async () => {
    const root = tempRoot()
    const packageDir = await assembleInto(root)
    rmSync(join(packageDir, 'node_modules', 'js-yaml'), { recursive: true, force: true })
    expect(() => assertServicePackage(packageDir)).toThrow(/js-yaml/u)
  })

  it('rejects an invalid version.json', async () => {
    const root = tempRoot()
    const packageDir = await assembleInto(root)
    writeFileSync(join(packageDir, 'version.json'), '{ not json')
    expect(() => assertServicePackage(packageDir)).toThrow(/version\.json/u)
  })
})

describe('assembleLocalServicePackage', () => {
  it('fails loud when the dsh tree lacks the taolu presets (stop condition)', async () => {
    const root = tempRoot()
    const { runtimeRoot, dshRoot } = fakePrepareTrees(root)
    rmSync(join(dshRoot, 'node_modules', '@deepseek-ai', 'dsh-taolu-web', 'presets'), { recursive: true })
    expect(assembleLocalServicePackage({
      runtimeRoot, dshRoot, outputRoot: join(root, 'out'), version: '1.0.0', launchSource: LAUNCH_DIR,
    })).rejects.toThrow(/presets/u)
  })

  it('falls loud when the runtime tree lacks node.exe and names the prepare scripts', async () => {
    const root = tempRoot()
    const { runtimeRoot, dshRoot } = fakePrepareTrees(root)
    rmSync(join(runtimeRoot, 'node', 'node.exe'))
    await expect(assembleLocalServicePackage({
      runtimeRoot, dshRoot, outputRoot: join(root, 'out'), version: '1.0.0', launchSource: LAUNCH_DIR,
    })).rejects.toThrow(/prepare:runtime/u)
  })

  it('lands the start script with pinned node path, package-local key module, and taolu CLI argv', async () => {
    const root = tempRoot()
    const packageDir = await assembleInto(root)
    const script = readText(join(packageDir, 'start-local.ps1'))
    expect(script).toContain("Join-Path $PSScriptRoot 'node\\node.exe'")
    expect(script).not.toContain("$DshRootAbs 'node\\node.exe'")
    // Key fetch must bypass machine proxy env (2026-09-25 E2E: Clash-style
    // 127.0.0.1:7890 proxy swallowed LAN gateway requests with UND_ERR_SOCKET).
    expect(script).toContain('NO_PROXY')
    // The service must log to a file (colleague machines give no console) and
    // readiness must probe HTTP, not just the listening socket.
    expect(script).toContain('service.log')
    expect(script).toContain('Invoke-WebRequest')
    expect(readText(join(packageDir, '启动售前方案.bat'))).toContain('Unblock-File')
    expect(script).not.toContain("else { 'node' }")
    expect(script).toContain('lib\\bin.js')
    expect(script).toContain('--profile taolu')
    expect(script).not.toMatch(/卡 2|占位|TODO\(card-2\)/u)
    expect(readText(join(packageDir, 'scripts', 'local-service-key.ts'))).toContain('export')
    // The .bat must stay pure ASCII: cmd.exe parses batch files in the system
    // ANSI codepage, and any non-ASCII byte breaks line parsing (2026-09-25
    // incident: a Chinese rem line fragmented the powershell invocation).
    const batBytes = readFileSync(join(packageDir, '启动售前方案.bat'))
    expect([...batBytes].every(byte => byte < 128)).toBe(true)
    expect(readText(join(packageDir, '启动售前方案.bat'))).toContain('start-local.ps1')
    // Runtime deps of the key module must be physically present (not symlinks),
    // or the first-run key fetch dies with ERR_MODULE_NOT_FOUND on colleagues'.
    for (const dep of ['js-yaml', 'argparse']) {
      expect(JSON.parse(readText(join(packageDir, 'node_modules', dep, 'package.json'))) as { name?: unknown }).toHaveProperty('name', dep)
    }
    const version = JSON.parse(readText(join(packageDir, 'version.json'))) as { version?: unknown; localService?: unknown }
    expect(version).toEqual({ version: '0.1.5-rc.3', localService: true })
    const guide = readText(join(packageDir, '首次运行说明.md'))
    expect(guide).toContain('快速开始')
    expect(guide).toContain('启动售前方案.bat')
    expect(guide).toContain('local-service')
  })
})

function readText(path: string): string {
  return readFileSync(path, 'utf8')
}
