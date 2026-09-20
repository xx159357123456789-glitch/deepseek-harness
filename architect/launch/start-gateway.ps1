# start-gateway.ps1 — 知识库网关（0.0.0.0:3181）守护式启动/停止
# 用法：.\start-gateway.ps1          启动（已监听则跳过）
#       .\start-gateway.ps1 -Stop    停止
# 必须用本脚本（Start-Process 分离进程）启动：子代理会话内直接启动的进程
# 会随该会话清理而消亡（2026-09-15 GATEWAY-IMPL-001 实测）。
param([switch]$Stop)
$ErrorActionPreference = 'Stop'
$repo = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent   # architect/launch → 仓库根
$port = 3181

$existing = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
if ($Stop) {
  if ($existing) {
    $existing | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force }
    "stopped pid(s) on $port"
  } else { "nothing listening on $port" }
  exit 0
}

if ($existing) { "already listening on $port (pid $($existing[0].OwningProcess))"; exit 0 }

Start-Process -FilePath 'node' `
  -ArgumentList '--import', 'tsx/esm', 'apps/gateway/src/gateway.ts' `
  -WorkingDirectory $repo -WindowStyle Hidden `
  -RedirectStandardOutput (Join-Path $PSScriptRoot 'gateway-3181.log') `
  -RedirectStandardError  (Join-Path $PSScriptRoot 'gateway-3181.log.err')
Start-Sleep -Seconds 2
$now = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
if ($now) { "gateway listening on $port (pid $($now[0].OwningProcess))" }
else { "FAILED to start — see gateway-3181.log.err"; exit 1 }
