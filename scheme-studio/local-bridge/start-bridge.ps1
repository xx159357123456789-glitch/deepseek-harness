# 本机桥启动脚本（Windows PowerShell 5.1+）
# 用法：
#   powershell -ExecutionPolicy Bypass -File start-bridge.ps1 -Dir "D:\客户资料\2026 基金申报"
#   powershell -ExecutionPolicy Bypass -File start-bridge.ps1 -Dir "..." -Port 3181
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string] $Dir,
    [int] $Port = 3181
)

$ErrorActionPreference = 'Stop'
$bridge = Join-Path $PSScriptRoot 'bridge.mjs'

if (-not (Test-Path -LiteralPath $bridge)) {
    throw "bridge.mjs not found: $bridge"
}
if (-not (Test-Path -LiteralPath $Dir -PathType Container)) {
    throw "Whitelist root does not exist or is not a directory: $Dir"
}

Write-Host "[bridge] root: $Dir"
Write-Host "[bridge] bind: 127.0.0.1:$Port (local only)"

& node $bridge --dir $Dir --port $Port
exit $LASTEXITCODE
