/** Assemble and pack the taolu local-service installation package from prepared Desktop runtimes. */

import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import { c } from 'tar'
import { resolveDesktopTargetBuildPaths } from './desktop-build-paths.mjs'

const APP_ROOT = resolve(import.meta.dirname, '..')
const REPOSITORY_ROOT = resolve(APP_ROOT, '..', '..')
const DSH_PACKAGE = join('node_modules', '@deepseek-ai', 'dsh')
const TAOLU_PACKAGE = join('node_modules', '@deepseek-ai', 'dsh-taolu-web')
const CLI_ENTRY = join('dsh', DSH_PACKAGE, 'lib', 'bin.js')
const PLACEHOLDER_PATTERN = /卡 2|占位|TODO\(card-2\)/u
const LAUNCH_DIR = join(REPOSITORY_ROOT, 'architect', 'launch', 'local-service')

/** Inputs and destinations for one local-service package assembly. */
export interface LocalServiceAssemblyOptions {
  readonly runtimeRoot: string
  readonly dshRoot: string
  readonly outputRoot: string
  readonly version: string
  readonly launchSource?: string
}

function executableName(): string {
  return process.platform === 'win32' ? 'node.exe' : 'node'
}

/**
 * Validate one assembled local-service package tree.
 * @param dir - Assembled package directory.
 * @returns Nothing; throws naming the first structural defect.
 */
export function assertServicePackage(dir: string): void {
  const nodeExe = join(dir, 'node', executableName())
  if (!existsSync(nodeExe)) throw new Error(`local-service package: missing ${nodeExe}`)
  const cliEntry = join(dir, CLI_ENTRY)
  if (!existsSync(cliEntry)) throw new Error(`local-service package: missing dsh CLI entry ${cliEntry}`)
  const taoluRoot = join(dir, 'dsh', TAOLU_PACKAGE)
  for (const resource of ['presets', 'skills']) {
    if (!existsSync(join(taoluRoot, resource))) {
      throw new Error(`local-service package: missing dsh-taolu-web ${resource} directory under ${taoluRoot}`)
    }
  }
  if (!existsSync(join(dir, 'scripts', 'local-service-key.ts'))) {
    throw new Error('local-service package: missing scripts/local-service-key.ts')
  }
  // One-click entry: colleagues double-click the .bat, never the .ps1.
  if (!existsSync(join(dir, '启动售前方案.bat'))) {
    throw new Error('local-service package: missing 启动售前方案.bat one-click launcher')
  }
  // The key module imports js-yaml (+ its argparse dependency); without them
  // the first-run key fetch dies with ERR_MODULE_NOT_FOUND (2026-09-25 E2E).
  for (const dep of ['js-yaml', 'argparse']) {
    if (!existsSync(join(dir, 'node_modules', dep, 'package.json'))) {
      throw new Error(`local-service package: missing node_modules/${dep} required by scripts/local-service-key.ts`)
    }
  }
  const startScript = readFileSync(join(dir, 'start-local.ps1'), 'utf8')
  if (PLACEHOLDER_PATTERN.test(startScript)) {
    throw new Error('local-service package: start-local.ps1 still contains 卡 2/占位 placeholder residue')
  }
  if (!startScript.includes('lib\\bin.js') || !startScript.includes('--profile taolu')) {
    throw new Error('local-service package: start-local.ps1 lacks the pinned CLI entry or taolu launch arguments')
  }
  if (!startScript.includes("Join-Path $PSScriptRoot 'node\\node.exe'")) {
    throw new Error('local-service package: start-local.ps1 lacks the package-root node.exe path (2026-09-25 E2E fix)')
  }
  let version: Record<string, unknown>
  try {
    version = JSON.parse(readFileSync(join(dir, 'version.json'), 'utf8')) as Record<string, unknown>
  } catch (error) {
    throw new Error(`local-service package: version.json is not valid JSON`, { cause: error })
  }
  if (typeof version.version !== 'string' || version.localService !== true) {
    throw new Error('local-service package: version.json must carry { version: string, localService: true }')
  }
}

/**
 * Apply the packaged-layout placeholder replacements to start-local.ps1.
 * @param source - Repository start-local.ps1 content (carries card-2 placeholders).
 * @returns Packaged start-local.ps1 content.
 */
export function buildPackagedStartScript(source: string): string {
  const replacements: ReadonlyArray<readonly [string, string]> = [
    // Key-module invocation appends '/scripts/local-service-key.ts' to RepoRoot, so RepoRoot is the package root.
    ["if ($RepoRoot -eq '') { $RepoRoot = Split-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) -Parent }",
      "if ($RepoRoot -eq '') { $RepoRoot = $PSScriptRoot }"],
    ["[string] $DshRoot = '.\\dsh',", "[string] $DshRoot = '',"],
    ["$DshRootAbs = if ([System.IO.Path]::IsPathRooted($DshRoot)) { $DshRoot } else { Join-Path (Get-Location) $DshRoot }",
      "if ($DshRoot -eq '') { $DshRoot = Join-Path $PSScriptRoot 'dsh' }\n$DshRootAbs = if ([System.IO.Path]::IsPathRooted($DshRoot)) { $DshRoot } else { Join-Path $PSScriptRoot $DshRoot }"],
    ["        # 卡 2 打包占位：这里用 PATH 上的 node（开发机/打包机验证用）。\n        # 安装包布局约定为 $DshRootAbs\\node\\node.exe，卡 2 打包时切换为该路径。\n        $nodeExe = if (Test-Path (Join-Path $DshRootAbs 'node\\node.exe')) { Join-Path $DshRootAbs 'node\\node.exe' } else { 'node' }",
      "        # node.exe 位于包根 node\\（$DshRootAbs 指向 <包根>\\dsh，勿用错）。\n        $nodeExe = Join-Path $PSScriptRoot 'node\\node.exe'"],
    // The actual start segment computes its own node path (distinct line from
    // the key-fetch block above); same package-root correction (2026-09-25 E2E).
    ["    $nodeExe = Join-Path $DshRootAbs 'node\\node.exe'",
      "    $nodeExe = Join-Path $PSScriptRoot 'node\\node.exe'"],
    ["    # 卡 2 打包占位：CLI 入口路径按安装包布局约定为\n    #   & \"$DshRootAbs\\node\\node.exe\" \"$DshRootAbs\\<cli-entry>.js\" --port 3180 --host 127.0.0.1 --no-open\n    # 具体入口（如 packages 产物中的 CLI js）在卡 2 打包时落定；当前以注释占位。\n    Write-Host \"What if: 用 Start-Process（隐藏窗口、分离）启动 DSH：\"\n    Write-Host \"  可执行: $DshRootAbs\\node\\node.exe\"\n    Write-Host \"  入口: <DshRoot 内 CLI 入口 —— 卡 2 打包时落定>\"\n    Write-Host \"  参数: --host $BindHost --port $Port --no-open\"",
      "    Write-Host \"What if: 用 Start-Process（隐藏窗口、分离）启动 DSH：\"\n    Write-Host \"  可执行: $(Join-Path $PSScriptRoot 'node\\node.exe')\"\n    Write-Host \"  入口: $CliEntry\"\n    Write-Host \"  参数: --profile taolu --host $BindHost --port $Port --no-open\""],
    ["    # 卡 2 打包占位：CLI 入口路径。布局约定：<DshRoot>\\cli\\<entry>.js，\n    # 打包时替换 $CliEntry 为实际入口文件（相对 $DshRootAbs）。\n    $CliEntry = Join-Path $DshRootAbs 'cli\\entry.js'   # TODO(card-2): 替换为打包落定的 CLI 入口",
      "    $CliEntry = Join-Path $DshRootAbs 'node_modules\\@deepseek-ai\\dsh\\lib\\bin.js'"],
    ["    # 安装包内 DSH 根目录（占位：.\\dsh，卡 2 打包时替换为实际布局约定）",
      "    # 安装包内 DSH 根目录（默认：包内 dsh\\，脚本所在目录）"],
    ["    # 仓库根（scripts/local-service-key.ts 所在仓库；留空 = 脚本目录上两级，\n    # 卡 2 打包时替换为安装包内该模块的实际路径）",
      "    # 仓库根（scripts/local-service-key.ts 的父目录；留空 = 包根目录）"],
    ["        Write-Host \"❌ 未找到 $nodeExe —— 安装包布局尚未就位（卡 2 打包时落定），无法启动 DSH。\"",
      "        Write-Host \"❌ 未找到 $nodeExe —— 安装包不完整，无法启动 DSH。\""],
    ["        Write-Host \"❌ 未找到 CLI 入口 $CliEntry（卡 2 打包时落定）。\"",
      "        Write-Host \"❌ 未找到 CLI 入口 $CliEntry —— 安装包不完整。\""],
  ]
  let script = source
  for (const [from, to] of replacements) {
    if (!script.includes(from)) throw new Error(`local-service package: start-local.ps1 anchor not found: ${from.split('\n')[0]}`)
    script = script.replace(from, to)
  }
  if (PLACEHOLDER_PATTERN.test(script)) {
    throw new Error('local-service package: placeholder residue survived the packaged-layout replacement')
  }
  return script
}

/**
 * Copy the runtime npm dependencies of scripts/local-service-key.ts into the
 * package root's node_modules. pnpm layouts symlink packages, so resolve the
 * real directory first; Node's module resolution walks up from scripts/.
 * @param packageDir - Assembled package directory.
 */
function copyKeyModuleRuntimeDeps(packageDir: string): void {
  // Resolve from the repository's own copy of the key module — its import
  // graph is anchored there; the temp/package dir has no node_modules chain.
  const require = createRequire(join(REPOSITORY_ROOT, 'scripts', 'local-service-key.ts'))
  for (const dep of ['js-yaml', 'argparse']) {
    const manifestPath = require.resolve(`${dep}/package.json`)
    const sourceDir = realpathSync(dirname(manifestPath))
    cpSync(sourceDir, join(packageDir, 'node_modules', dep), { recursive: true, dereference: true })
  }
}

/**
 * Assemble the local-service package tree from prepared runtime trees.
 * @param options - Prepared tree roots, package output root, version, and launch-script source directory.
 * @returns The assembled package directory.
 */
export async function assembleLocalServicePackage(options: LocalServiceAssemblyOptions): Promise<string> {
  const { runtimeRoot, dshRoot, outputRoot, version } = options
  const launchSource = options.launchSource ?? LAUNCH_DIR
  const nodeExe = join(runtimeRoot, 'node', executableName())
  if (!existsSync(nodeExe)) {
    throw new Error(`local-service package: ${nodeExe} is absent — run pnpm prepare:runtime and pnpm prepare:dsh first (see apps/desktop/scripts/prepare-runtime.ts)`)
  }
  if (!existsSync(join(dshRoot, DSH_PACKAGE, 'lib', 'bin.js'))) {
    throw new Error(`local-service package: ${dshRoot} lacks the prepared dsh tree — run pnpm prepare:dsh first`)
  }
  const taoluRoot = join(dshRoot, TAOLU_PACKAGE)
  for (const resource of ['presets', 'skills']) {
    if (!existsSync(join(taoluRoot, resource))) {
      throw new Error(`local-service package: prepared dsh tree lacks dsh-taolu-web ${resource} under ${taoluRoot} — stop: preset/skill contract broken`)
    }
  }

  const packageDir = join(outputRoot, `taolu-local-service-v${version}`)
  rmSync(packageDir, { recursive: true, force: true })
  mkdirSync(join(packageDir, 'node'), { recursive: true })
  cpSync(nodeExe, join(packageDir, 'node', executableName()))
  cpSync(dshRoot, join(packageDir, 'dsh'), { recursive: true })
  mkdirSync(join(packageDir, 'scripts'), { recursive: true })
  cpSync(join(REPOSITORY_ROOT, 'scripts', 'local-service-key.ts'), join(packageDir, 'scripts', 'local-service-key.ts'))
  writeFileSync(join(packageDir, 'start-local.ps1'), buildPackagedStartScript(readFileSync(join(launchSource, 'start-local.ps1'), 'utf8')))
  cpSync(join(launchSource, '启动售前方案.bat'), join(packageDir, '启动售前方案.bat'))
  copyKeyModuleRuntimeDeps(packageDir)
  writeFileSync(join(packageDir, 'version.json'), `${JSON.stringify({ version, localService: true }, undefined, 2)}\n`)
  const guide = [
    '# 快速开始',
    '1. 解压后双击「启动售前方案.bat」（首次运行自动拉取模型密钥并启动服务）。',
    '2. 浏览器自动打开 http://127.0.0.1:3180，稍等片刻即可对话。',
    '',
    readFileSync(join(launchSource, 'README.md'), 'utf8'),
  ].join('\n')
  writeFileSync(join(packageDir, '首次运行说明.md'), guide)
  assertServicePackage(packageDir)
  return packageDir
}

async function main(): Promise<void> {
  const buildPaths = resolveDesktopTargetBuildPaths()
  const manifest = JSON.parse(readFileSync(join(APP_ROOT, 'package.json'), 'utf8')) as { version?: unknown }
  if (typeof manifest.version !== 'string') throw new Error('local-service package: desktop package manifest has no version')
  const version = manifest.version
  const packageDir = await assembleLocalServicePackage({
    runtimeRoot: buildPaths.runtime,
    dshRoot: buildPaths.dsh,
    outputRoot: buildPaths.artifacts,
    version,
  })
  const parent = join(packageDir, '..')
  const dirName = basename(packageDir)
  const tarball = join(parent, `${dirName}.tar.gz`)
  rmSync(tarball, { force: true })
  await c({ gzip: true, file: tarball, cwd: parent, portable: true }, [dirName])
  const digest = createHash('sha256').update(readFileSync(tarball)).digest('hex')
  const checksum = `${tarball}.sha256`
  writeFileSync(checksum, `${digest}  ${basename(tarball)}\n`)
  console.log(`local-service package: ${tarball} (${statSync(tarball).size} bytes, sha256 ${digest})`)
}

if (import.meta.main) await main()
