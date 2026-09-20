# 售前方案 Agent — 生产端一键启动
# 双击桌面快捷方式即可启动服务器并打开浏览器

$ErrorActionPreference = 'Stop'

# ── 部署配置 ──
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
# fangan（方案）预设挂载 taolu-qa 时必查：qa-service 检出的根（REQ-QA-001）
$env:TAOLU_QA_SERVICE_ROOT = 'D:\fady\qa-service'
$env:TAOLU_SKILL_ROOT = 'D:\sqtl\assets\taolu\skills'

$Port = 3180
$BindHost = '0.0.0.0'
$LanIP = '192.168.90.77'
$LogFile = "$env:TEMP\taolu-prod.log"

# ── 如果已有实例在跑，先停掉 ──
$existing = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -eq $Port }
if ($existing) {
    Write-Host "端口 $Port 已被占用 (PID $($existing.OwningProcess))，正在停止..."
    Stop-Process -Id $existing.OwningProcess -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 3
}

# ── 启动服务器 ──
Write-Host "正在启动售前方案 Agent (端口 $Port)..."
Set-Location 'D:\sqtl'

$proc = Start-Process -FilePath 'pwsh' -ArgumentList '-NoProfile', '-Command', @"
`$env:DSH_HOME = '$env:DSH_HOME'
`$env:TAOLU_PRESET_ROOT = '$env:TAOLU_PRESET_ROOT'
`$env:TAOLU_GBD_DATA_PATH = '$env:TAOLU_GBD_DATA_PATH'
`$env:TAOLU_NETPHARM_DATA_ROOT = '$env:TAOLU_NETPHARM_DATA_ROOT'
`$env:TAOLU_MIMIC_ICD_CODES_PATH = '$env:TAOLU_MIMIC_ICD_CODES_PATH'
`$env:TAOLU_MIMIC_SQL_TEMPLATE_DIR = '$env:TAOLU_MIMIC_SQL_TEMPLATE_DIR'
`$env:TAOLU_MR_CATALOG_DIR = '$env:TAOLU_MR_CATALOG_DIR'
`$env:TAOLU_COHORT_DICT_DIR = '$env:TAOLU_COHORT_DICT_DIR'
`$env:TAOLU_GEO_LIBRARY_PATH = '$env:TAOLU_GEO_LIBRARY_PATH'
`$env:NCBI_CONTACT_EMAIL = '$env:NCBI_CONTACT_EMAIL'
`$env:TAOLU_QA_SERVICE_ROOT = '$env:TAOLU_QA_SERVICE_ROOT'
`$env:TAOLU_UPDATE_FEED_ROOT = 'D:\sqtl\architect\launch\installers'
Set-Location 'D:\sqtl'
pnpm dsh --profile taolu --host 127.0.0.1 --port $Port --no-open 2>&1 | Out-File '$LogFile' -Encoding utf8
"@ -WindowStyle Hidden -PassThru

# ── 等待就绪 ──
Write-Host '等待服务器就绪...'
$ready = $false
for ($i = 1; $i -le 30; $i++) {
    Start-Sleep -Seconds 3
    $l = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -eq $Port }
    if ($l) {
        Write-Host "服务器已启动 (PID $($l.OwningProcess))，正在获取访问令牌..."
        $ready = $true
        break
    }
    Write-Host "  等待中... ($($i * 3)s)"
}

if (-not $ready) {
    Write-Host "启动超时。请检查日志: $LogFile" -ForegroundColor Red
    Read-Host '按回车退出'
    exit 1
}

# ── 获取令牌 ──
$token = $null
for ($i = 1; $i -le 10; $i++) {
    Start-Sleep -Seconds 2
    $m = Select-String -LiteralPath $LogFile -Pattern 'token=(\S+)' -ErrorAction SilentlyContinue | Select-Object -Last 1
    if ($m) { $token = $m.Matches[0].Groups[1].Value; break }
}

if (-not $token) {
    Write-Host "未能获取令牌。日志: $LogFile" -ForegroundColor Red
    Read-Host '按回车退出'
    exit 1
}

# ── 验证 ──
$localUrl = "http://127.0.0.1:$Port`?token=$token"
$lanUrl = "http://${LanIP}:$Port`?token=$token"
try {
    $r = Invoke-WebRequest -Uri $localUrl -UseBasicParsing -TimeoutSec 20
    Write-Host "验证通过: HTTP $($r.StatusCode)" -ForegroundColor Green
} catch {
    Write-Host "验证失败: $($_.Exception.Message)" -ForegroundColor Red
}

# ── 打开浏览器 ──
Write-Host "正在打开浏览器..."
Start-Process $localUrl

# ── 摘要 ──
Write-Host ""
Write-Host "═══════════════════════════════════════════" -ForegroundColor Cyan
Write-Host "  售前方案 Agent 已启动" -ForegroundColor Cyan
Write-Host "═══════════════════════════════════════════" -ForegroundColor Cyan
Write-Host "  本机访问: $localUrl"
Write-Host "  局域网访问: 未开启（产品按 DSH 安全约束只绑 127.0.0.1；同事入口 = 桌面端客户端 + 网关 3181，或未来部署到服务器）"
Write-Host "  局域网令牌: $token"
Write-Host "═══════════════════════════════════════════" -ForegroundColor Cyan
Write-Host ""
Write-Host "服务器在后台运行。关闭此窗口不会停止服务器。" -ForegroundColor Yellow
Write-Host "如需停止服务器，在任务管理器中结束 node.exe 进程。" -ForegroundColor Yellow
Write-Host ""
Read-Host '按回车关闭此窗口（服务器继续运行）'

