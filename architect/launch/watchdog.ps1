<#
.SYNOPSIS
  售前方案平台看门狗：一轮守护，检测并按需拉起两个常开端口。

.DESCRIPTION
  - 3180（127.0.0.1）：产品服务 `pnpm dsh --profile taolu --host 127.0.0.1 --port 3180 --no-open`。
    环境注入与 start-taolu-production.ps1 完全一致，输出重定向到
    taolu-3180.log / taolu-3180.log.err（两条 .gitignore 已忽略的运行日志）。
  - 3181（0.0.0.0）：局域网哑 TCP 门 lan-proxy.js（node 直接运行），
    输出重定向到 lan-proxy.log / lan-proxy.log.err。

  幂等约定：端口已有监听 = 健康，直接跳过；绝不重复拉起，绝不误杀任何监听进程
  （哪怕监听者不是本脚本拉起的进程）。

  编码约定：本文件必须是 UTF-8 with BOM。部署机只有 Windows PowerShell 5.1，
  它按 ANSI 代码页读取无 BOM 文件，会把下方中文路径字面量读错
  （run-taolu-daemon.ps1 记录过同一坑）。

  调度约定：register-watchdog.ps1 注册的计划任务每分钟触发单轮（-Loop 缺省 0），
  任务设置 MultipleInstances=IgnoreNew，所以拉起后等待端口就绪的这一轮会挡住
  后续触发，不会并发拉出重复实例。常驻循环模式用 -Loop <秒>。

  部署路径为冻结值（与 start-taolu-production.ps1 相同的数据盘路径）：本脚本
  不做可重定位改写；仓库整体搬迁时同步改这里的字面量。
#>
[CmdletBinding()]
param(
  # 0 = 单轮（计划任务模式）；>0 = 常驻循环，轮间隔秒数。
  [int]$Loop = 0,
  # 拉起 dsh 后等待 3180 进入监听的上限秒数。首次冷启动 = pnpm run 前的依赖
  # 补装（node_modules 落后 lockfile 时全量重解析）+ tsx 冷编译，可达分钟级；
  # spawn 链中途死亡会提前结束等待，不会空耗满额。
  [int]$DshStartTimeoutSec = 600,
  # 拉起 lan-proxy 后等待 3181 进入监听的上限秒数（node 秒级启动）。
  [int]$ProxyStartTimeoutSec = 20
)

$ErrorActionPreference = 'Continue'

$launchDir = $PSScriptRoot
$repoRoot = Split-Path -Path (Split-Path -Path $launchDir -Parent) -Parent
$PortDsh = 3180
$PortProxy = 3181
$watchdogLog = Join-Path $launchDir 'watchdog.log'
$dshStdoutLog = Join-Path $launchDir 'taolu-3180.log'
$dshStderrLog = Join-Path $launchDir 'taolu-3180.log.err'
$proxyStdoutLog = Join-Path $launchDir 'lan-proxy.log'
$proxyStderrLog = Join-Path $launchDir 'lan-proxy.log.err'
$proxyScript = Join-Path $launchDir 'lan-proxy.js'
$MaxWatchdogLogBytes = 1MB
$RotateKeepLines = 200

function Repair-CaseCollidingEnvironment {
  # PS 5.1 Start-Process copies the process environment into a case-insensitive
  # StringDictionary; an environment block holding both NO_PROXY and no_proxy
  # makes it throw "Item has already been added" (Get-ChildItem Env: throws the
  # same way, so enumerate via the case-sensitive GetEnvironmentVariables).
  # Observed on the deployment box: a session may inherit the trio
  # no_proxy/http_proxy/https_proxy alongside their uppercase registry twins.
  for ($pass = 0; $pass -lt 10; $pass++) {
    $raw = [System.Environment]::GetEnvironmentVariables()
    $seen = @{}
    $drops = @()
    foreach ($k in @($raw.Keys)) {
      $u = ([string]$k).ToUpperInvariant()
      if ($seen.ContainsKey($u)) { $drops += [string]$k } else { $seen[$u] = $true }
    }
    if ($drops.Count -eq 0) { break }
    # The remove API matches case-insensitively; collapsing to one entry per
    # name is all Start-Process needs.
    foreach ($d in $drops) { [System.Environment]::SetEnvironmentVariable($d, $null) }
    Write-WatchdogLog ('env: collapsed case-colliding variables: ' + ($drops -join ', '))
  }
}

function Write-WatchdogLog {
  param([string]$Message)
  # 轮转：超过 1MB 只保留最后 200 行，防止常开机器上无限膨胀。
  if ((Test-Path -LiteralPath $watchdogLog) -and ((Get-Item -LiteralPath $watchdogLog).Length -gt $MaxWatchdogLogBytes)) {
    $tail = @(Get-Content -LiteralPath $watchdogLog -Tail $RotateKeepLines -ErrorAction SilentlyContinue)
    $marker = '[rotate] truncated at ' + (Get-Date -Format o) + '; kept last ' + $RotateKeepLines + ' lines'
    Set-Content -LiteralPath $watchdogLog -Value $marker -Encoding UTF8
    if ($tail.Count -gt 0) { Add-Content -LiteralPath $watchdogLog -Value $tail -Encoding UTF8 }
  }
  Add-Content -LiteralPath $watchdogLog -Value ('[' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '] ' + $Message) -Encoding UTF8
}

function Test-PortListening {
  param([int]$Port)
  $conn = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue
  return [bool]$conn
}

function Get-ListenPid {
  param([int]$Port)
  $conn = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($conn) { return [int]$conn.OwningProcess }
  return $null
}

function Wait-PortListening {
  param([int]$Port, [int]$TimeoutSec)
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    if (Test-PortListening -Port $Port) { return $true }
    Start-Sleep -Seconds 2
  }
  return (Test-PortListening -Port $Port)
}

function Test-TaoluDshAlive {
  # 3180 尚无监听时，判断是否已有本产品的 dsh 实例在运行或启动中；有则本轮
  # 绝不能再 spawn（并发两棵 pnpm 树会争抢 node_modules，且 dsh 启动序列存在
  # 绑定后短暂释放 3180 的窗口，仅凭端口判定会误判 down）。无状态判据：按
  # 命令行特征匹配进程——pnpm.cmd 包装链（启动中）与 dsh 服务 node 本体
  # （`bin.ts --profile taolu ...`，绑定切换期端口可能瞬时空闲）都算活着。
  # 不带 --profile 的其他 dsh web 进程不属于本产品，不匹配、也不受影响。
  $hits = Get-CimInstance Win32_Process -Filter "Name = 'node.exe' OR Name = 'cmd.exe'" -ErrorAction SilentlyContinue |
    Where-Object {
      $cl = $_.CommandLine
      if (-not $cl) { return $false }
      if ($cl -match 'apps[\\/]cli[\\/]src[\\/]bin\.ts' -and
          $cl -match '--profile' -and $cl -match 'taolu') { return $true }
      # CreateNoWindow 拉起的 cmd 包装（cmd /c "...pnpm.cmd" dsh --profile taolu ...）
      # 在 pnpm 预检（依赖补装 + tsx 冷编译，可达分钟级）期间 node 本体尚未出现，
      # 只凭 bin.ts 特征会漏判，导致下一轮并发 spawn 出第二棵进程树。
      if ($_.Name -eq 'cmd.exe' -and $cl -match 'pnpm\.cmd' -and
          $cl -match '--profile' -and $cl -match 'taolu') { return $true }
      return $false
    }
  return [bool]$hits
}

function Resolve-ToolPath {
  param([string]$CommandName, [string[]]$FallbackPaths)
  # 只接受 Application（exe/cmd）；pnpm.ps1 这类 ExternalScript 需要解释器，不直接采用。
  $hit = Get-Command -Name $CommandName -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandType -eq 'Application' -and $_.Source } |
    Select-Object -First 1
  if ($hit) { return $hit.Source }
  foreach ($p in $FallbackPaths) {
    if ($p -and (Test-Path -LiteralPath $p)) { return $p }
  }
  return $null
}

function Set-TaoluEnvironment {
  # 与 start-taolu-production.ps1 完全一致的注入清单（另加 TAOLU_SKILL_ROOT，
  # 取 start-taolu.ps1 的默认值）。Start-Process 拉起的子进程继承本进程环境。
  $env:DSH_HOME = 'D:\sqtl\.dsh-taolu-home'
  $env:TAOLU_PRESET_ROOT = 'D:\sqtl\packages\bundle\taolu-web\presets'
  $env:TAOLU_GBD_DATA_PATH = 'D:\claude\taolu\assets\GBD\GBD.xlsx'
  $env:TAOLU_NETPHARM_DATA_ROOT = 'D:\claude\taolu\assets\网络药理学'
  $env:TAOLU_MIMIC_ICD_CODES_PATH = 'D:\claude\taolu\assets\mimic\icd_codes.json'
  $env:TAOLU_MIMIC_SQL_TEMPLATE_DIR = 'D:\claude\taolu\assets\SQL代码'
  $env:TAOLU_MR_CATALOG_DIR = 'D:\claude\taolu\assets\孟德尔随机化'
  $env:TAOLU_COHORT_DICT_DIR = 'D:\claude\taolu\assets\CLHLS-CHARLS'
  $env:TAOLU_GEO_LIBRARY_PATH = 'D:\claude\taolu\assets\GEO\geo-datasets.jsonl'
  $env:NCBI_CONTACT_EMAIL = 'taolu-presales@example.com'
  $env:TAOLU_QA_SERVICE_ROOT = 'D:\fady\qa-service'
  $env:TAOLU_SKILL_ROOT = 'D:\sqtl\assets\taolu\skills'
  # 桌面更新 feed 的发布目录（desktop-update-feed 插件的 feedRoot，同值见 taolu-web patch）。
  $env:TAOLU_UPDATE_FEED_ROOT = 'D:\sqtl\architect\launch\installers'
}

function Ensure-Dsh {
  if (Test-PortListening -Port $PortDsh) {
    $listenPid = Get-ListenPid -Port $PortDsh
    Write-WatchdogLog ('dsh(3180): listening already (pid=' + $listenPid + '); skip')
    return $true
  }
  if (Test-TaoluDshAlive) {
    Write-WatchdogLog 'dsh(3180): not listening but a taolu dsh process/chain is alive; skip (no duplicate spawn)'
    return $false
  }

  $pnpmPath = Resolve-ToolPath -CommandName 'pnpm.cmd' -FallbackPaths @(
    (Join-Path $env:APPDATA 'npm\pnpm.cmd'),
    (Join-Path $env:LOCALAPPDATA 'pnpm\pnpm.exe'))
  if (-not $pnpmPath) {
    Write-WatchdogLog 'dsh(3180): ERROR pnpm.cmd not resolvable; cannot spawn'
    return $false
  }

  Set-TaoluEnvironment
  # 静默拉起：CreateNoWindow 让子链（cmd → pnpm → node）完全不拿控制台。
  # Start-Process -WindowStyle Hidden 管不住控制台子进程——它们挂在任务那一轮的
  # 控制台上，桌面留下驻留窗口，用户关窗即触发 CTRL_CLOSE 把整树带走（exit -1，
  # 2026-09-20 反复拉起-死亡循环的根因）。输出经 cmd 文件流落盘而非匿名管道，
  # 长驻服务不会撑爆管道缓冲导致假死。
  try {
    $inner = '"' + $pnpmPath + '" dsh --profile taolu --host 127.0.0.1 --port ' + $PortDsh + ' --no-open > "' + $dshStdoutLog + '" 2>&1'
    $si = New-Object System.Diagnostics.ProcessStartInfo
    $si.FileName = $env:ComSpec
    $si.Arguments = '/c "' + $inner + '"'
    $si.WorkingDirectory = $repoRoot
    $si.UseShellExecute = $false
    $si.CreateNoWindow = $true
    $proc = [System.Diagnostics.Process]::Start($si)
  } catch {
    Write-WatchdogLog ('dsh(3180): ERROR spawn failed: ' + $_.Exception.Message)
    return $false
  }
  Write-WatchdogLog ('dsh(3180): spawned pid=' + $proc.Id + ' via ' + $pnpmPath + '; waiting up to ' + $DshStartTimeoutSec + 's')
  # 三路退出：端口就绪 / 实例彻底死亡（无 cmd 包装也无 dsh node 本体）/ 超时。
  # cmd 包装在服务 node 拉起后会退场，所以"死亡"必须两者都不在才算。
  $deadline = (Get-Date).AddSeconds($DshStartTimeoutSec)
  while ($true) {
    if (Test-PortListening -Port $PortDsh) {
      $listenPid = Get-ListenPid -Port $PortDsh
      Write-WatchdogLog ('dsh(3180): listening (pid=' + $listenPid + ')')
      return $true
    }
    if (-not (Get-Process -Id $proc.Id -ErrorAction SilentlyContinue) -and -not (Test-TaoluDshAlive)) {
      Write-WatchdogLog ('dsh(3180): spawned instance exited before 3180 listened; see taolu-3180.log(.err)')
      return $false
    }
    if ((Get-Date) -gt $deadline) { break }
    Start-Sleep -Seconds 2
  }
  Write-WatchdogLog ('dsh(3180): NOT listening after ' + $DshStartTimeoutSec + 's; instance left running, later rounds skip while it lives')
  return $false
}

function Ensure-LanProxy {
  if (Test-PortListening -Port $PortProxy) {
    $listenPid = Get-ListenPid -Port $PortProxy
    Write-WatchdogLog ('proxy(3181): listening already (pid=' + $listenPid + '); skip')
    return $true
  }
  if (-not (Test-Path -LiteralPath $proxyScript)) {
    Write-WatchdogLog ('proxy(3181): ERROR missing ' + $proxyScript)
    return $false
  }

  $nodePath = Resolve-ToolPath -CommandName 'node.exe' -FallbackPaths @(
    (Join-Path $env:ProgramFiles 'nodejs\node.exe'))
  if (-not $nodePath) {
    Write-WatchdogLog 'proxy(3181): ERROR node.exe not resolvable; cannot spawn'
    return $false
  }

  try {
    # 同 Ensure-Dsh：CreateNoWindow + cmd 落盘重定向，理由见该处注释。
    $inner = '"' + $nodePath + '" "' + $proxyScript + '" > "' + $proxyStdoutLog + '" 2>&1'
    $si = New-Object System.Diagnostics.ProcessStartInfo
    $si.FileName = $env:ComSpec
    $si.Arguments = '/c "' + $inner + '"'
    $si.WorkingDirectory = $repoRoot
    $si.UseShellExecute = $false
    $si.CreateNoWindow = $true
    $proc = [System.Diagnostics.Process]::Start($si)
  } catch {
    Write-WatchdogLog ('proxy(3181): ERROR spawn failed: ' + $_.Exception.Message)
    return $false
  }
  Write-WatchdogLog ('proxy(3181): spawned pid=' + $proc.Id + ' via ' + $nodePath + '; waiting up to ' + $ProxyStartTimeoutSec + 's')
  if (Wait-PortListening -Port $PortProxy -TimeoutSec $ProxyStartTimeoutSec) {
    $listenPid = Get-ListenPid -Port $PortProxy
    Write-WatchdogLog ('proxy(3181): listening (pid=' + $listenPid + ')')
    return $true
  }
  Write-WatchdogLog ('proxy(3181): NOT listening after ' + $ProxyStartTimeoutSec + 's; see lan-proxy.log(.err)')
  return $false
}

function Invoke-WatchdogRound {
  $roundStart = Get-Date
  Repair-CaseCollidingEnvironment
  $dshOk = Ensure-Dsh
  $proxyOk = Ensure-LanProxy
  $elapsed = [int]((Get-Date) - $roundStart).TotalMilliseconds
  Write-WatchdogLog ('round done: dsh=' + $(if ($dshOk) { 'ok' } else { 'down' }) + ' proxy=' + $(if ($proxyOk) { 'ok' } else { 'down' }) + ' elapsed=' + $elapsed + 'ms')
  return ($dshOk -and $proxyOk)
}

if ($Loop -gt 0) {
  Write-WatchdogLog ('watchdog: resident loop start, interval=' + $Loop + 's')
  while ($true) {
    [void](Invoke-WatchdogRound)
    Start-Sleep -Seconds $Loop
  }
}
else {
  $ok = Invoke-WatchdogRound
  if ($ok) { exit 0 } else { exit 1 }
}
