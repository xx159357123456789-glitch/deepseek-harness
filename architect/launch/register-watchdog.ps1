<#
.SYNOPSIS
  注册/撤销 Windows 计划任务 TaoluWatchdog：开机自启（延迟 1 分钟）+ 每 1 分钟
  触发一轮 watchdog.ps1。

.DESCRIPTION
  当前用户作用域注册（Register-ScheduledTask，RunLevel Limited，不要求管理员）。
  宿主 shell 解析：Get-Command pwsh 优先（PowerShell 7），部署机没有时回退
  powershell.exe（Windows PowerShell 5.1）。watchdog.ps1 是 UTF-8 with BOM，
  两个宿主都能正确读取中文路径字面量。

  权限实测（2026-09-20，本机）：「每 1 分钟重复」触发器当前用户可注册；
  「AtStartup 开机自启」触发器被拒绝（Access is denied，非管理员不可注册
  开机触发）。因此注册流程分两档：先尝试完整任务（开机 + 分钟），被拒后
  自动回退为仅分钟守护任务，并把需要管理员的开机自启命令打印给用户手动
  补做（schtasks /SC ONSTART，管理员 PowerShell）。

  任务实例策略 MultipleInstances=IgnoreNew：上一轮还在等 dsh 冷启动时，
  新触发直接跳过，避免并发拉出重复服务实例。

  注意：以 Interactive 令牌注册的任务只在当前用户登录的会话里运行——
  开机触发实际生效的时机是"开机且该用户已登录"。常开值守机保持登录即可。
#>
[CmdletBinding()]
param(
  # 撤销计划任务而不是注册。
  [switch]$Unregister
)

$ErrorActionPreference = 'Stop'

$TaskName = 'TaoluWatchdog'
$ManualStartupTaskName = 'TaoluWatchdog-AtStartup'
$launchDir = $PSScriptRoot
$watchdogScript = Join-Path $launchDir 'watchdog.ps1'

if (-not (Test-Path -LiteralPath $watchdogScript)) {
  throw "register-watchdog: watchdog script not found at $watchdogScript"
}

if ($Unregister) {
  foreach ($name in @($TaskName, $ManualStartupTaskName)) {
    $existing = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    if ($existing) {
      Stop-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
      Unregister-ScheduledTask -TaskName $name -Confirm:$false
      Write-Host "已撤销计划任务 $name"
    }
    else {
      Write-Host "计划任务 $name 不存在，跳过"
    }
  }
  exit 0
}

# 宿主 shell：pwsh 优先，回退 Windows PowerShell 5.1。
$shell = (Get-Command pwsh -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (-not $shell) {
  $shell = (Get-Command powershell -ErrorAction Stop | Select-Object -First 1).Source
}

$action = New-ScheduledTaskAction -Execute $shell `
  -Argument ('-NoProfile -ExecutionPolicy Bypass -File "' + $watchdogScript + '"') `
  -WorkingDirectory $launchDir

# 触发器 1：开机自启，延迟 1 分钟（等磁盘/网络就绪）。
$startupTrigger = New-ScheduledTaskTrigger -AtStartup
$startupTrigger.Delay = 'PT1M'

# 触发器 2：每 1 分钟重复。PS 5.1 对 [TimeSpan]::MaxValue 的 CIM 转换不可靠，
# 用 3650 天表达"无限重复"。
$repeatTrigger = New-ScheduledTaskTrigger -Once -At (Get-Date) `
  -RepetitionInterval (New-TimeSpan -Minutes 1) `
  -RepetitionDuration (New-TimeSpan -Days 3650)

$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 15) `
  -MultipleInstances IgnoreNew

$principal = New-ScheduledTaskPrincipal -UserId ("{0}\{1}" -f $env:USERDOMAIN, $env:USERNAME) `
  -LogonType Interactive -RunLevel Limited

$description = '售前方案平台看门狗：每分钟检测并按需拉起 3180 产品服务（dsh taolu）与 3181 局域网哑门（lan-proxy.js）；开机自启延迟 1 分钟。'

function Show-Registered {
  Write-Host "已注册计划任务 $TaskName"
  Write-Host "  宿主:   $shell"
  Write-Host "  动作:   -NoProfile -ExecutionPolicy Bypass -File `"$watchdogScript`""
  Write-Host "撤销: .\register-watchdog.ps1 -Unregister"
}

function Show-ManualStartupCommands {
  Write-Host ''
  Write-Host '开机自启需要管理员权限，请用管理员 PowerShell 补做一次（二选一）：'
  Write-Host ('  schtasks /Create /F /TN ' + $ManualStartupTaskName + ' /TR "' + $shell + ' -NoProfile -ExecutionPolicy Bypass -File ' + $watchdogScript + '" /SC ONSTART /DELAY 0001:00 /RL LIMITED')
  Write-Host '  或用「任务计划程序」GUI：触发器勾"启动时"、延迟 1 分钟（详见 architect/launch/README.md 常见问题）。'
  Write-Host '不补做也不影响守护：只要该用户登录，每分钟一轮的守护会持续拉起服务。'
}

try {
  Register-ScheduledTask -TaskName $TaskName -Action $action `
    -Trigger @($startupTrigger, $repeatTrigger) `
    -Settings $settings -Principal $principal `
    -Description $description `
    -Force -ErrorAction Stop | Out-Null
  Show-Registered
  Write-Host "  触发器: 开机自启（延迟 1 分钟）+ 每 1 分钟一轮"
}
catch {
  Write-Host "完整注册被拒: $($_.Exception.Message)" -ForegroundColor Yellow
  try {
    # 回退档：仅分钟守护（当前用户态可注册，2026-09-20 实测）。
    Register-ScheduledTask -TaskName $TaskName -Action $action `
      -Trigger $repeatTrigger `
      -Settings $settings -Principal $principal `
      -Description $description `
      -Force -ErrorAction Stop | Out-Null
    Show-Registered
    Write-Host "  触发器: 每 1 分钟一轮（开机自启因权限被拒，未包含）"
    Show-ManualStartupCommands
  }
  catch {
    Write-Host "注册失败: $($_.Exception.Message)" -ForegroundColor Red
    Write-Host ''
    Write-Host '手动替代（管理员 PowerShell 中执行）：'
    Write-Host ('  schtasks /Create /F /TN ' + $ManualStartupTaskName + ' /TR "' + $shell + ' -NoProfile -ExecutionPolicy Bypass -File ' + $watchdogScript + '" /SC ONSTART /DELAY 0001:00 /RL LIMITED')
    Write-Host ('  schtasks /Create /F /TN ' + $TaskName + ' /TR "' + $shell + ' -NoProfile -ExecutionPolicy Bypass -File ' + $watchdogScript + '" /SC MINUTE /MO 1')
    Write-Host '（schtasks 路径含空格时需内层引号转义；GUI 方式见 architect/launch/README.md 常见问题。）'
    exit 1
  }
}
