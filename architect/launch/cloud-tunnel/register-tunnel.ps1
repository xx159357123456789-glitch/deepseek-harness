<#
.SYNOPSIS
  用 HKCU Run 键注册/撤销云端隧道登录自启（无需管理员）。
.DESCRIPTION
  Register-ScheduledTask 与 schtasks 在本机非交互会话均被拒绝；HKCU Run 由 explorer 在登录时启动，等效且免权限。桌面双击本脚本可切换状态。
#>
[CmdletBinding()]
param([switch]$Unregister)
$ErrorActionPreference = 'Stop'
$Name = 'SqtlCloudTunnel'
$RunKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
if ($Unregister) {
  Remove-ItemProperty -Path $RunKey -Name $Name -ErrorAction SilentlyContinue
  Write-Host 'autostart removed'
} else {
  $cmd = 'powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + (Join-Path $PSScriptRoot 'start-tunnel.ps1') + '"'
  New-ItemProperty -Path $RunKey -Name $Name -Value $cmd -PropertyType String -Force | Out-Null
  Write-Host 'autostart registered (HKCU Run)'
}
