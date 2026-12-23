<#
.SYNOPSIS
  云端 MIMIC/FAERS 常驻隧道：适配器(43182) + SSH 反向转发到云服务器回环(43181)，断线自动重连。
#>
[CmdletBinding()]
param([switch]$Stop, [int]$ReconnectDelaySeconds = 5)
$ErrorActionPreference = 'Stop'
$Key = 'C:/Users/xiaozhan/.ssh/sqtl-47.116.177.58-admin-20261107'
$KnownHosts = 'C:/Users/xiaozhan/.ssh/sqtl-47.116.177.58-admin-1793242003751.known_hosts'
$Adapter = Join-Path $PSScriptRoot 'adapter.mjs'
if ($Stop) {
  Get-CimInstance Win32_Process -Filter "Name='node.exe' OR Name='ssh.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*adapter.mjs*' -or $_.CommandLine -like '*SQTL-CLOUD-TUNNEL*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  return
}
function Test-Port([int]$p) { @(Get-NetTCPConnection -State Listen -LocalPort $p -ErrorAction SilentlyContinue).Count -gt 0 }
if (-not (Test-Port 43182)) {
  Start-Process -FilePath (Get-Command node).Source -ArgumentList @('--', $Adapter) -WindowStyle Hidden
  $wait = 0
  while (-not (Test-Port 43182) -and $wait -lt 15) { Start-Sleep -Seconds 1; $wait++ }
}
if (-not (Test-Port 43182)) { throw 'adapter failed to start on 43182' }
Write-Host 'adapter up (43182)'
while ($true) {
  Write-Host ('ssh -R started ' + (Get-Date -Format u))
  & ssh -N -T -i $Key -o IdentitiesOnly=yes -o BatchMode=yes -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -o ConnectTimeout=15 -o StrictHostKeyChecking=yes -o ("UserKnownHostsFile=" + $KnownHosts) -R 127.0.0.1:43181:127.0.0.1:43182 -R 127.0.0.1:43183:192.168.100.134:5432 admin@47.116.177.58 SQTL-CLOUD-TUNNEL
  Write-Host ("ssh exited, retry in " + $ReconnectDelaySeconds + "s")
  Start-Sleep -Seconds $ReconnectDelaySeconds
}
