# 本机服务启动脚本 — LOCAL-SERVICE-KEY-001 D3 / LOCAL-SERVICE-PACK-001 D2a
# 用途：在同事机上拉起本机 DSH（127.0.0.1:3180），并按需从产品网关拉取
#       DEEPSEEK_API_KEY 写入本地凭据文件（经 scripts/local-service-key.ts 模块）。
#       D2a 增补：起服务前注入 DSH_HOME / TAOLU_PRESET_ROOT / TAOLU_SKILL_ROOT，
#       数据资产变量未配置时打印提示（不阻断），并向网关 /api/download/version.json 做版本检查。
# 注意：本文件必须保存为 UTF-8 with BOM。部署机为 Windows PowerShell 5.1，
#       无 BOM 的 UTF-8 会被按 ANSI 误读，中文注释与提示会乱码
#       （先例见 ..\watchdog.ps1 头注释）。请勿用会剥离 BOM 的工具重新保存。

[CmdletBinding(SupportsShouldProcess = $true)]
param(
    # 产品网关地址（/api/model-key 所在源）
    [string] $GatewayUrl = 'http://192.168.90.77:3180',
    # 安装包内 DSH 根目录（占位：.\dsh，卡 2 打包时替换为实际布局约定）
    [string] $DshRoot = '.\dsh',
    # 本机 DSH home（凭据文件 .credentials.yaml 所在目录）
    [string] $DshHome = (Join-Path $env:LOCALAPPDATA 'taolu-agent\home'),
    # 仓库根（scripts/local-service-key.ts 所在仓库；留空 = 脚本目录上两级，
    # 卡 2 打包时替换为安装包内该模块的实际路径）
    [string] $RepoRoot = ''
)

$ErrorActionPreference = 'Stop'
$Port = 3180
$BindHost = '127.0.0.1'
$LocalUrl = "http://${BindHost}:$Port"
$CredentialFile = Join-Path $DshHome '.credentials.yaml'

function Write-Step { param([string] $Text) Write-Host "[start-local] $Text" }

# 列出未设置的数据资产环境变量（值为空白视同未设置）。
function Get-UnsetDataAssetVarNames {
    param([string[]] $Names)
    @($Names | Where-Object { [string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($_)) })
}

# 数据资产未配置提示：不阻断启动。资产存放在管理员机上，后续由网关模式补齐。
function Write-DataAssetNotice {
    param([string[]] $UnsetNames)
    Write-Host "──────────────────────────────────────────────" -ForegroundColor Yellow
    Write-Host "  提示：数据资产未配置，调研类工具不可用，请联系管理员获取资产路径。" -ForegroundColor Yellow
    Write-Host "  （未设置: $($UnsetNames -join '、')）" -ForegroundColor Yellow
    Write-Host "  数据资产存放在管理员机器上，本机安装包不附带；后续由网关模式补齐，" -ForegroundColor Yellow
    Write-Host "  其他功能不受影响，可正常使用。" -ForegroundColor Yellow
    Write-Host "──────────────────────────────────────────────" -ForegroundColor Yellow
}

# 版本比对：两端版本号均非空且字符串不等时，判定有新版（只做提示，不自动下载）。
function Test-LocalServiceUpdateAvailable {
    param([string] $LocalVersion, [string] $RemoteVersion)
    return (-not [string]::IsNullOrWhiteSpace($LocalVersion)) -and
           (-not [string]::IsNullOrWhiteSpace($RemoteVersion)) -and
           ($LocalVersion -ne $RemoteVersion)
}

# 拉取网关 /api/download/version.json 原文的 localService.version（feed 的 /api/version 是白名单不含该段，裁决 2026-09-25）；离线、超时或网关尚无该段时返回 $null。
function Get-GatewayLocalServiceVersion {
    param([string] $GatewayUrl)
    try {
        $response = Invoke-RestMethod -Uri "$GatewayUrl/api/download/version.json" -TimeoutSec 3 -UseBasicParsing
        if ($null -ne $response.localService -and -not [string]::IsNullOrWhiteSpace([string] $response.localService.version)) {
            return [string] $response.localService.version
        }
    } catch {
        # 网关不可达或响应非 JSON：离线可用优先，静默返回 $null 跳过版本检查。
    }
    return $null
}

# PS5.1 的 param 默认值里 $PSScriptRoot 为空，仓库根默认在主体里解析
# （脚本位于 <repo>\architect\launch\local-service，上三级即仓库根）。
if ($RepoRoot -eq '') { $RepoRoot = Split-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) -Parent }

# ── 0. 解析为绝对路径，便于 -WhatIf 输出自解释 ──
$DshRootAbs = if ([System.IO.Path]::IsPathRooted($DshRoot)) { $DshRoot } else { Join-Path (Get-Location) $DshRoot }
$DshHomeAbs = if ([System.IO.Path]::IsPathRooted($DshHome)) { $DshHome } else { Join-Path (Get-location) $DshHome }
$RepoRootAbs = if ([System.IO.Path]::IsPathRooted($RepoRoot)) { $RepoRoot } else { Join-Path (Get-Location) $RepoRoot }

# 包内 taolu-web 资源根（预设与业务技能）；打包后 $DshRootAbs 指向 <包根>\dsh。
$TaoluWebRoot = Join-Path $DshRootAbs 'node_modules\@deepseek-ai\dsh-taolu-web'
$PresetRoot = Join-Path $TaoluWebRoot 'presets'
$SkillRoot = Join-Path $TaoluWebRoot 'skills'
# 包内版本清单（打包时生成在脚本旁）；仓库内开发布局没有该文件，版本检查自动跳过。
$VersionFile = Join-Path $PSScriptRoot 'version.json'
# 数据资产环境变量族：资产存放在管理员机器上，本机安装包不附带。
$DataAssetVarNames = @('TAOLU_GBD_DATA_PATH', 'TAOLU_QA_SERVICE_ROOT', 'TAOLU_COHORT_DICT_DIR', 'TAOLU_NETPHARM_DATA_ROOT', 'TAOLU_NHANES_DICT_PATH')

# ── 1. 凭据检查：已有 refs.DEEPSEEK_API_KEY 则跳过拉取 ──
$hasKey = $false
if (Test-Path -LiteralPath $CredentialFile) {
    # 简单文本匹配即可，不解析 YAML；密钥值不读不显。
    # 还须带 version 布局行：旧版写入器留下的无 version 文件会让 credentials-local
    # 拒绝加载、服务起不来（2026-09-25 同事机实录），此时同样走拉取以触发迁移重写。
    $hasKey = (Select-String -LiteralPath $CredentialFile -Pattern 'DEEPSEEK_API_KEY' -Quiet) -eq $true `
        -and (Select-String -LiteralPath $CredentialFile -Pattern '^\s*version\s*:' -Quiet) -eq $true
}

if (-not $hasKey) {
    if ($WhatIfPreference) {
        Write-Host "What if: 从网关 $GatewayUrl 拉取模型密钥（不实际请求），" `
            "并经 node 调用 $RepoRootAbs\scripts\local-service-key.ts 的 fetchModelKey+storeKey" `
            "写入 $CredentialFile（键名按网关返回，为 refs.DEEPSEEK_API_KEY；密钥值不回显）"
    } else {
        Write-Step "凭据文件不含 refs.DEEPSEEK_API_KEY，开始从网关拉取: $GatewayUrl"
        # 经 node 调 D2 模块。密钥只在 node 进程内存与凭据文件之间流转：
        # PowerShell 侧只收 exit code，stdout 固定为一条不含密钥的状态行。
        # 脚本写入临时 .mjs 文件、参数走 argv、用完即删：PS5.1 的
        # Start-Process 在环境变量大小写重复（NO_PROXY/no_proxy）的机器上
        # 重定向 stdin 会抛 "Item has already been added"。
        # 模块路径用动态 import（ESM 静态 import 说明符不能是表达式）。
        $mjs = Join-Path $env:TEMP ("start-local-key-{0}.mjs" -f ([guid]::NewGuid().ToString('N')))
        Set-Content -LiteralPath $mjs -Encoding utf8 -Value @(
            '// 本机代理环境（如 127.0.0.1:7890）会把内网网关请求错发给代理；内网地址必须直连。'
            'process.env.NO_PROXY = ''*'''
            "const { fetchModelKey, storeKey } = await import('file:///' + process.argv[2].replace(/\\/g, '/') + '/scripts/local-service-key.ts')"
            'try {'
            '  const result = await fetchModelKey(process.argv[3])'
            '  await storeKey(process.argv[4], result.name, result.key)'
            "  console.log('KEY_STORED')"
            '} catch (err) {'
            "  console.error('KEY_ERROR:' + (err && err.code ? err.code : 'UNKNOWN'))"
            '  process.exit(1)'
            '}'
        )
        # 卡 2 打包占位：这里用 PATH 上的 node（开发机/打包机验证用）。
        # 安装包布局约定为 $DshRootAbs\node\node.exe，卡 2 打包时切换为该路径。
        $nodeExe = if (Test-Path (Join-Path $DshRootAbs 'node\node.exe')) { Join-Path $DshRootAbs 'node\node.exe' } else { 'node' }
        $outText = ''
        $errText = ''
        $exit = $null
        try {
            # PS5.1 的 Start-Process 带输出重定向在本机会因环境变量大小写
            # 重复（NO_PROXY/no_proxy）抛 "Item has already been added"；
            # .NET Process 不经过该字典，输出仅在内存中读取。
            $psi = New-Object System.Diagnostics.ProcessStartInfo
            $psi.FileName = $nodeExe
            # .NET Framework（PS5.1）无 ArgumentList，参数拼为字符串并加引号。
            $argParts = @('--experimental-strip-types', '--no-warnings', $mjs, $RepoRootAbs, $GatewayUrl, $DshHomeAbs) | ForEach-Object { '"' + ($_ -replace '"', '\"') + '"' }
            $psi.Arguments = $argParts -join ' '
            $psi.UseShellExecute = $false
            $psi.RedirectStandardOutput = $true
            $psi.RedirectStandardError = $true
            $psi.CreateNoWindow = $true
            $p = [System.Diagnostics.Process]::Start($psi)
            if (-not $p.WaitForExit(60000)) { $p.Kill() }
            $outText = $p.StandardOutput.ReadToEnd()
            $errText = $p.StandardError.ReadToEnd()
            $exit = $p.ExitCode
        } catch {
            Write-Step "node 调用失败: $($_.Exception.Message)"
        } finally {
            Remove-Item -LiteralPath $mjs -ErrorAction SilentlyContinue
        }
        if ($exit -ne 0 -or -not (Test-Path -LiteralPath $CredentialFile) -or -not (Select-String -LiteralPath $CredentialFile -Pattern 'DEEPSEEK_API_KEY' -Quiet)) {
            $code = if ($errText -match 'KEY_ERROR:(\S+)') { $Matches[1] } else { 'UNKNOWN' }
            switch ($code) {
                'KEY_NOT_CONFIGURED' { $hint = '网关尚未配置 DEEPSEEK_API_KEY（HTTP 503）。' }
                'KEY_FETCH_FAILED'   { $hint = '无法连接网关（网络不通或地址错误）。' }
                'KEY_INVALID'        { $hint = '网关返回的密钥为空，网关配置有误。' }
                default              { $hint = "拉取或写入密钥失败（代码 $code）。" }
            }
            Write-Host "❌ $hint" -ForegroundColor Red
            Write-Host "   请联系管理员处理，然后重新运行本脚本。网关: $GatewayUrl" -ForegroundColor Yellow
            Write-Host "   密钥值不会被打印到控制台或日志。" -ForegroundColor Yellow
            exit 1
        }
        Write-Step "密钥已写入 $CredentialFile"
    }
} else {
    if ($WhatIfPreference) {
        Write-Host "What if: 凭据已存在（$CredentialFile 含 refs.DEEPSEEK_API_KEY），跳过拉取"
    } else {
        Write-Step "凭据已存在，跳过密钥拉取"
    }
}

# ── 2. 启动 DSH（绑 127.0.0.1:3180）──
if ($WhatIfPreference) {
    # 卡 2 打包占位：CLI 入口路径按安装包布局约定为
    #   & "$DshRootAbs\node\node.exe" "$DshRootAbs\<cli-entry>.js" --port 3180 --host 127.0.0.1 --no-open
    # 具体入口（如 packages 产物中的 CLI js）在卡 2 打包时落定；当前以注释占位。
    Write-Host "What if: 用 Start-Process（隐藏窗口、分离）启动 DSH："
    Write-Host "  可执行: $DshRootAbs\node\node.exe"
    Write-Host "  入口: <DshRoot 内 CLI 入口 —— 卡 2 打包时落定>"
    Write-Host "  参数: --host $BindHost --port $Port --no-open"
    Write-Host "  环境: DSH_HOME=$DshHomeAbs"
    Write-Host "  环境: TAOLU_PRESET_ROOT=$PresetRoot"
    Write-Host "  环境: TAOLU_SKILL_ROOT=$SkillRoot"
    Write-Host "What if: 启动前校验 $PresetRoot 与 $SkillRoot 存在（缺失即报错`"安装包不完整，请联系管理员`"并退出）"
    Write-Host "What if: 启动前检查数据资产变量（$($DataAssetVarNames -join ' / ')）；未设置的打印提示，不阻断启动"
    $unsetPreview = Get-UnsetDataAssetVarNames -Names $DataAssetVarNames
    if ($unsetPreview.Count -gt 0) { Write-DataAssetNotice -UnsetNames $unsetPreview }
    Write-Host "What if: 启动前 GET $GatewayUrl/api/download/version.json（超时 3 秒，失败静默继续），与 $VersionFile 的 version 比对；不一致时打印新版本提示"
    Write-Host "What if: Start-Process 打开浏览器 $LocalUrl"
    return
}

# ── 2a. 启动前版本检查：网关不可达、超时或响应无 localService 段时静默跳过（离线可用）──
if (Test-Path -LiteralPath $VersionFile) {
    $localVersion = $null
    try {
        $localVersion = [string] (Get-Content -LiteralPath $VersionFile -Raw -Encoding UTF8 | ConvertFrom-Json).version
    } catch {
        # version.json 损坏：跳过本次检查，不阻断启动。
    }
    $remoteVersion = Get-GatewayLocalServiceVersion -GatewayUrl $GatewayUrl
    if (Test-LocalServiceUpdateAvailable -LocalVersion $localVersion -RemoteVersion $remoteVersion) {
        Write-Host "══════════════════════════════════════════════" -ForegroundColor Magenta
        Write-Host "  发现新版本 v$remoteVersion，当前 v$localVersion" -ForegroundColor Magenta
        Write-Host "  请联系管理员获取更新包，或访问 $GatewayUrl 下载。" -ForegroundColor Magenta
        Write-Host "  本次启动不受影响，可继续使用当前版本。" -ForegroundColor Magenta
        Write-Host "══════════════════════════════════════════════" -ForegroundColor Magenta
    }
}

if (Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -eq $Port }) {
    Write-Step "端口 $Port 已有服务在监听，跳过启动"
} else {
    Write-Step "启动 DSH（$BindHost`:$Port）..."
    $nodeExe = Join-Path $DshRootAbs 'node\node.exe'
    if (-not (Test-Path -LiteralPath $nodeExe)) {
        Write-Host "❌ 未找到 $nodeExe —— 安装包布局尚未就位（卡 2 打包时落定），无法启动 DSH。" -ForegroundColor Red
        Write-Host "   当前 DshRoot: $DshRootAbs" -ForegroundColor Yellow
        exit 1
    }
    # 卡 2 打包占位：CLI 入口路径。布局约定：<DshRoot>\cli\<entry>.js，
    # 打包时替换 $CliEntry 为实际入口文件（相对 $DshRootAbs）。
    $CliEntry = Join-Path $DshRootAbs 'cli\entry.js'   # TODO(card-2): 替换为打包落定的 CLI 入口
    if (-not (Test-Path -LiteralPath $CliEntry)) {
        Write-Host "❌ 未找到 CLI 入口 $CliEntry（卡 2 打包时落定）。" -ForegroundColor Red
        exit 1
    }
    # 预设与技能根必须随包就位：缺失即安装包不完整，fail loud。
    foreach ($requiredDir in @($PresetRoot, $SkillRoot)) {
        if (-not (Test-Path -LiteralPath $requiredDir)) {
            Write-Host "❌ 未找到 $requiredDir —— 安装包不完整，请联系管理员。" -ForegroundColor Red
            exit 1
        }
    }
    # 环境 seed：Start-Process 默认继承本进程环境，子进程即获得以下变量。
    $env:DSH_HOME = $DshHomeAbs
    $env:TAOLU_PRESET_ROOT = $PresetRoot
    $env:TAOLU_SKILL_ROOT = $SkillRoot
    # 工具走网关模式：NHANES 等支持 gatewayUrl 的工具直连管理员机网关取数，
    # 无需本地数据资产（frozen/deployment.md F3 的本意；不 seed 则挂载即失败）。
    $env:TAOLU_GATEWAY_URL = $GatewayUrl
    Write-Step "环境 seed: DSH_HOME=$env:DSH_HOME"
    Write-Step "环境 seed: TAOLU_PRESET_ROOT=$env:TAOLU_PRESET_ROOT"
    Write-Step "环境 seed: TAOLU_SKILL_ROOT=$env:TAOLU_SKILL_ROOT"
    $unsetAssets = Get-UnsetDataAssetVarNames -Names $DataAssetVarNames
    if ($unsetAssets.Count -gt 0) { Write-DataAssetNotice -UnsetNames $unsetAssets }
    # 服务输出必须落日志：同事机启动失败时这是唯一可读证据（2026-09-25 同事机静默失败教训）。
    # 经 cmd 包装做 >> 追加重定向——PS5.1 的 Start-Process -Redirect* 在 NO_PROXY/no_proxy
    # 大小写重复的机器上会抛 "Item has already been added"（先例见 D3 排障记录）。
    $logDir = Join-Path $DshHomeAbs 'logs'
    New-Item -ItemType Directory -Path $logDir -Force | Out-Null
    $logFile = Join-Path $logDir 'service.log'
    $cmdLine = '/c ""{0}" "{1}" --profile taolu --host {2} --port {3} --no-open >> "{4}" 2>&1"' -f $nodeExe, $CliEntry, $BindHost, $Port, $logFile
    Write-Step "服务日志: $logFile"
    Start-Process -FilePath 'cmd.exe' -ArgumentList $cmdLine -WindowStyle Hidden | Out-Null

    # 首次启动 = 编译 + 插件组合挂载 + 杀软首次扫描，办公机上 2~5 分钟正常；
    # 就绪判定打 HTTP 页面而非端口监听（监听≠组合就绪，先例见 watchdog.ps1 头注释）。
    $ready = $false
    for ($i = 1; $i -le 240; $i++) {
        Start-Sleep -Seconds 2
        try {
            $probe = Invoke-WebRequest -Uri $LocalUrl -UseBasicParsing -TimeoutSec 3
            if ($probe.StatusCode -eq 200) { $ready = $true; break }
        } catch { Start-Sleep -Seconds 1 }
        if (($i % 5) -eq 0) { Write-Host "  等待中... ($($i * 2)s)" }
    }
    if (-not $ready) {
        Write-Host "❌ DSH 启动超时（$BindHost`:$Port 未就绪）。请把服务日志发给管理员：" -ForegroundColor Red
        Write-Host "   $logFile" -ForegroundColor Yellow
        if (Test-Path -LiteralPath $logFile) {
            Write-Host "   —— 日志末尾 ——" -ForegroundColor Yellow
            Get-Content -LiteralPath $logFile -Tail 20 | ForEach-Object { Write-Host "   $_" }
        }
        exit 1
    }
    Write-Step "DSH 已就绪 $LocalUrl"
}

# ── 3. 打开浏览器 ──
Write-Step "打开浏览器: $LocalUrl"
Start-Process $LocalUrl
Write-Host ""
Write-Host "═════════════════════════════════════" -ForegroundColor Cyan
Write-Host "  本机服务已启动" -ForegroundColor Cyan
Write-Host "═════════════════════════════════════" -ForegroundColor Cyan
Write-Host "  访问地址: $LocalUrl"
Write-Host "  凭据文件: $CredentialFile"
Write-Host "  关闭本窗口不影响服务；停止服务请在任务管理器结束 node.exe。"
Write-Host ""
