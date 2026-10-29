# local-service — 同事机本机服务启动（LOCAL-SERVICE-KEY-001 / D3，LOCAL-SERVICE-PACK-001 / D2a）

## 用途

在同事的 Windows 机器上"双击式"完成四件事：

1. 按需从产品网关拉取 `DEEPSEEK_API_KEY`，经仓库 `scripts/local-service-key.ts`
   （D2 交付的 `fetchModelKey` + `storeKey`）写入本机 DSH 凭据文件
   `<DshHome>\.credentials.yaml`（键名按网关返回，为 `refs.DEEPSEEK_API_KEY`）。密钥值只在
   node 进程内存与凭据文件之间流转，不回显控制台/日志。
2. 启动服务子进程前注入环境变量（见「环境变量注入」）。
3. 启动服务前向网关 `GET /api/version` 做版本检查（见「启动时版本检查」）。
4. 启动本机 DSH 服务（绑定 `127.0.0.1:3180`）并打开浏览器。

网关不可达或返回 503（未配置密钥）时，给出同事可读的中文提示并退出，
不打印任何密钥内容。

## 参数

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `-GatewayUrl` | `http://192.168.90.77:3180` | 产品网关源，`GET /api/model-key` 与 `GET /api/version` 所在 |
| `-DshRoot` | `.\dsh` | 安装包内 DSH 根目录（打包时替换为包内 `dsh\`） |
| `-DshHome` | `%LOCALAPPDATA%\taolu-agent\home` | 本机 DSH home，凭据文件所在 |
| `-WhatIf` | — | 干跑：打印将执行的每步（URL、路径、环境变量），不启动不拉取 |

## 环境变量注入（环境 seed）

启动服务子进程前，脚本在本进程内设好以下变量；`Start-Process` 默认继承
本进程环境，子进程即获得同一份：

| 变量 | 值 | 缺失时行为 |
| --- | --- | --- |
| `DSH_HOME` | `-DshHome` 的绝对路径 | 始终注入 |
| `TAOLU_PRESET_ROOT` | `<DshRoot>\node_modules\@deepseek-ai\dsh-taolu-web\presets` | 目录不存在 → fail loud：`❌ 未找到 … —— 安装包不完整，请联系管理员。`，退出码 1 |
| `TAOLU_SKILL_ROOT` | 同目录 `skills` | 同上 |

预设根缺失时预设花名册为空、任何会话都创建不了；技能根缺失时业务技能
不进任何入口的目录。两者都应随安装包就位，缺失即安装包不完整，故直接
fail loud。

数据资产变量族（`TAOLU_GBD_DATA_PATH`、`TAOLU_QA_SERVICE_ROOT`、
`TAOLU_COHORT_DICT_DIR`、`TAOLU_NETPHARM_DATA_ROOT`、`TAOLU_NHANES_DICT_PATH`）
**不在安装包内**：资产存放在管理员机器上，后续由网关模式补齐。任一未设置
时启动前打印提示"数据资产未配置，调研类工具不可用，请联系管理员获取资产
路径"（并说明资产在管理员机、后续由网关补齐、其他功能不受影响），
**不阻断启动**。

## 启动时版本检查

启动服务前 `GET <GatewayUrl>/api/version`（超时 3 秒）：

- 网关不可达、超时或返回非 JSON → **静默跳过**（离线可用优先）。
- 响应无 `localService.version` 字段（旧版网关）→ 静默跳过。
- 本地 `version.json`（打包时生成在脚本旁）不存在或损坏 → 静默跳过
  （仓库内开发布局本就没有该文件）。
- 两端版本号均非空且字符串不等 → 打印醒目提示：
  `发现新版本 vX，当前 vY，请联系管理员获取更新包，或访问 <GatewayUrl> 下载。`
  提示不阻断本次启动。

比对逻辑提取为脚本内函数 `Test-LocalServiceUpdateAvailable`（纯字符串不等
判定，不做 semver 语义比较）；网关侧拉取是 `Get-GatewayLocalServiceVersion`
（任何失败返回 `$null`）。

**边界**：本卡只做提示；自动下载并替换安装包在后续迭代实现（部署冻结档
`architect/specs/frozen/deployment.md` F4 的完整链路）。当前同事看到提示后
联系管理员拿新包即可。

### 手动验证步骤

1. 把 `start-local.ps1` 复制到任意临时目录，旁边写 `version.json`
   （内容 `{"version":"0.0.0-test","localService":true}`）；再准备一个含
   `DEEPSEEK_API_KEY` 字行的假 `.credentials.yaml`，经 `-DshHome` 指入
   （凭据步骤据此跳过真实拉取）。
2. 指向无 `localService` 段的网关（当前 3180 产品服务即是）运行 →
   无任何版本提示，属预期路径。
3. 本地起一个返回 `{"localService":{"version":"9.9.9"}}` 的 stub
   （一条 node 命令即可）并指向它 → 看到"发现新版本 v9.9.9，当前
   v0.0.0-test"提示横幅。
4. 把 `version.json` 的 version 改成与 stub 相同 → 无提示。
5. 指向无监听的地址（如 `http://127.0.0.1:9`）→ 静默快速通过。

## 文件

- `start-local.ps1` — 启动脚本（**UTF-8 with BOM**，PowerShell 5.1 兼容；
  勿用会剥离 BOM 的工具重新保存，先例见 `..\watchdog.ps1` 头注释）。

## 打包落定（package-local-service.ts 负责）

源脚本内保留了若干打包锚点（搜索 `卡 2` / `TODO(card-2)`），打包脚本
`apps/desktop/scripts/package-local-service.ts` 的 `buildPackagedStartScript`
逐字替换后产出包内落定版：

1. `-DshRoot` 默认 `.\dsh` → 包内 `<包根>\dsh`。
2. 密钥拉取的 node 可执行路径固定为 `<DshRoot>\node\node.exe`（去掉 PATH 回退）。
3. `-RepoRoot` 默认 → `$PSScriptRoot`（脚本目录即包根）。
4. CLI 入口 → `<DshRoot>\node_modules\@deepseek-ai\dsh\lib\bin.js`。
5. 启动参数 → `--profile taolu --host 127.0.0.1 --port 3180 --no-open`。

打包产物经占位残留校验（`assertServicePackage` + spec）：锚点文本必须逐字
保留在源脚本里，新增内容不得再出现"卡 2 / 占位 / TODO(card-2)"字样。

## fail-loud 清单

| 条件 | 行为 |
| --- | --- |
| 凭据拉取失败（网关 503 / 不可达 / 密钥为空） | 中文原因 + 联系管理员，退出码 1 |
| `<DshRoot>\node\node.exe` 不存在 | 报路径，退出码 1 |
| CLI 入口 js 不存在 | 报路径，退出码 1 |
| 包内 presets / skills 目录缺失 | `安装包不完整，请联系管理员`，退出码 1 |
| 启动 60 秒内端口未监听 | 报超时 + 联系管理员，退出码 1 |
| 数据资产变量未设置 | 仅打印提示，**不退出** |
| 版本检查任何一步失败 | 静默跳过，**不退出** |

## 验收步骤

1. 干跑：`powershell -File start-local.ps1 -WhatIf`，核对输出中每步的
   URL、路径、三个注入环境变量行、数据资产提示与版本检查说明行。
2. 真跑（验证机）：
   1. 删除 `<DshHome>\.credentials.yaml`；
   2. 运行 `start-local.ps1`（网关端点在产品服务上，本机验证可用
      `-GatewayUrl http://127.0.0.1:3180` 指向本机产品服务）；
   3. `Get-NetTCPConnection -LocalPort 3180 -State Listen` 确认监听；
   4. 浏览器打开 `http://127.0.0.1:3180`；
   5. 确认凭据文件已含 `refs.DEEPSEEK_API_KEY`（只看键名，不看值）。
3. 版本检查：按「手动验证步骤」过一遍三种网关状态（无 localService 段 /
   有段且不一致 / 不可达）。

## 已知边界

- PowerShell 无单测先例（本仓库无 Pester 基建），验收以干跑 + 手动真跑
  记录为准，见交付报告。
- 拉取密钥时会在 `%TEMP%` 生成一个随机名临时 `.mjs` 启动脚本
  （`start-local-key-<guid>.mjs`，参数经 argv 传入，不含密钥），执行完立即
  删除；node 的 stdout/stderr 只在内存中读取（状态行/错误码），不落盘、
  不含密钥值。PS5.1 的 Start-Process 带重定向在环境变量大小写重复
  （NO_PROXY/no_proxy）的机器上会抛错，故用 .NET Process 启动。
- 版本检查只提示不自动更新；数据资产提示不阻断启动——两者语义见上文各自
  小节。
- 维护者注意：编辑 `start-local.ps1` 的工具链必须保留 UTF-8 BOM——本文件
  在 D2a 期间曾被一次无 BOM 回写导致 PS5.1 按 ANSI 误读、整脚本解析失败；
  任何编辑后应复验首三字节为 `EF BB BF`。
