# 售前方案平台 · 单服务架构与操作手册

本机（192.168.90.77，Windows）常开运行「售前方案 agent 平台」，局域网同事与桌面客户端全部**直达 3180 单端口**。用户裁定（2026-09-20）：**3180 端口看门狗守护、崩了自动拉起、重启后登录即自启、常开不管**；全程一个服务进程、一个端口、一个发布文件夹。

## 架构

```
局域网同事                    本机 192.168.90.77（Windows，用户态，无管理员要求）
┌──────────────┐             ┌────────────────────────────────────────────────┐
│ 浏览器        │    HTTP     │  dsh --profile taolu（0.0.0.0:3180）             │
│  ↓           │   直达 3180  │  单一产品服务进程：                               │
│ 桌面客户端    │             │   · Web 会话/调研工具（令牌把关）                  │
│ （自动更新    │             │   · 桌面更新 feed 路由（匿名，供更新器）           │
│  feed 同端口）│             │   · 安装包目录 installers/                      │
└──────────────┘             └────────────────────────────────────────────────┘
                                           ▲
                              TaoluWatchdog（计划任务，每 1 分钟一轮）
                              端口没了就拉起，已在监听就跳过（幂等）
```

- **3180**：唯一端口（`pnpm dsh --profile taolu --port 3180 --no-open`）。绑定地址 `0.0.0.0` 由 taolu-web 组合包的 webserver 行声明（有意的网络开放，浏览器令牌仍把关页面与数据）；桌面客户端的自动更新 feed 路由也挂在同一进程、同一端口上。
- **绑定来源**：CLI 的 `--host` 参数按 DSH 安全约束不接受 0.0.0.0；本部署经组合配置声明（webserver 文档定义的"有意的网络开放"路径），命令行不再传 --host。
- **旧 3181 转发门（lan-proxy.js）与旧网关独立进程均已退役**（`start-gateway.ps1` 仅留作参考，不要启动它）。

## 文件清单

| 文件 | 作用 |
| --- | --- |
| `watchdog.ps1` | 看门狗：单轮（默认）或 `-Loop <秒>` 常驻循环；检测并按需拉起 3180；结果追加 `watchdog.log`（超 1MB 自动截断保留末 200 行） |
| `register-watchdog.ps1` | 注册/撤销计划任务 `TaoluWatchdog`（登录/开机自启 + 每 1 分钟一轮）；`-Unregister` 撤销 |
| `start-taolu.ps1` | 开发者用交互式启动器（前台运行，双击不适用） |
| `start-taolu-production.ps1` | 一键启动（含浏览器打开与令牌获取）；环境注入清单的权威来源 |
| `installers/` | 桌面安装包发布目标目录（二进制不入 git，仅留 `.gitignore` 占位） |

## 看门狗操作

```powershell
# 手动跑一轮（拉起缺失的端口，已在监听的跳过）
cd D:\sqtl\architect\launch
.\watchdog.ps1

# 常驻循环模式（不注册计划任务时的替代；本机首选计划任务）
.\watchdog.ps1 -Loop 60

# 注册（当前用户作用域，无需管理员）
.\register-watchdog.ps1

# 撤销
.\register-watchdog.ps1 -Unregister

# 查看任务与手动触发一轮
Get-ScheduledTask -TaskName TaoluWatchdog
Start-ScheduledTask -TaskName TaoluWatchdog
```

注册细节：先尝试完整任务（开机自启延迟 1 分钟 + 登录自启 + 每 1 分钟重复）；「开机自启」触发器非管理员会被拒绝（Access is denied，2026-09-20 实测），脚本随即**自动回退**为「登录自启 + 每 1 分钟重复」——重启机器后，登录的那一刻服务即被拉起，无需管理员。实例策略 `IgnoreNew`：上一轮还在等 dsh 冷启动时，新触发直接跳过，不会并发拉出重复实例；执行时限 15 分钟。任务以当前用户（Interactive）运行，值守机保持登录即可。

## 启动与停止

- **启动**：什么都不用做。注册好计划任务后，重启登录后或任意一轮检测到端口缺失即自动拉起；也可手动 `.\watchdog.ps1`。
- **正常停止**：`.\register-watchdog.ps1 -Unregister` 后再停服务，否则 1 分钟内会被看门狗拉回（这是设计行为，不是故障）。
- **停服务**：杀掉监听 PID（或任务管理器结束对应 node.exe）：
  ```powershell
  Get-NetTCPConnection -State Listen -LocalPort 3180 |
    Select-Object -ExpandProperty OwningProcess -Unique |
    ForEach-Object { Stop-Process -Id $_ -Force }
  ```

## 发布新版本（桌面客户端安装包/更新包）

```powershell
cd D:\sqtl
pnpm --filter @deepseek-ai/dsh-desktop run publish:gateway
```

发布脚本把安装包三件套（exe / rc.yml / blockmap）写入 `architect/launch/installers/`，3180 服务的 feed 路由直接对该目录流式分发，同事的桌面客户端在同一端口自动检测、下载并升级。发布即生效，无需重启 3180。首次给新同事：把安装包下载地址 `http://192.168.90.77:3181/api/download/<安装包文件名>` 换成 **`http://192.168.90.77:3180/api/download/<安装包文件名>`** 发给对方安装 v1 即可。

## 日志位置（均已被 .gitignore 忽略）

| 文件 | 内容 |
| --- | --- |
| `architect/launch/watchdog.log` | 看门狗每轮结果（时间戳、跳过/拉起/PID/耗时），超 1MB 自动截断 |
| `architect/launch/taolu-3180.log` / `.log.err` | 产品服务 stdout / stderr（每次重新拉起时覆盖） |

## 常见问题

**端口被别的进程占了怎么办？**
看门狗只认"3180 有没有监听"，不认识监听者是谁：被外来进程占着时它视为健康直接跳过，**绝不误杀**。若 3180 被非产品进程占用，先手动停掉那个进程（按 PID 定位：`Get-NetTCPConnection -State Listen -LocalPort 3180`），下一轮看门狗会自动把产品拉起来。

**令牌 URL 哪里拿？**
产品启动后会把 `token=...` 打到 `taolu-3180.log`。本机访问 `http://127.0.0.1:3180/?token=<令牌>`；同事访问 `http://192.168.90.77:3180/?token=<令牌>`（单端口直达，令牌写在查询串即可）。

**计划任务注册被拒绝/要求管理员？**
「每 1 分钟守护」与「登录自启」当前用户即可注册（无需管理员）；只有「开机自启」触发器需要管理员（非管理员实测 Access is denied）。登录自启已覆盖重启场景：重启后登录的那一刻服务即被拉起。如仍想补「开机即自启（不等登录）」，在管理员 PowerShell 执行：
```powershell
schtasks /Create /F /TN TaoluWatchdog-AtStartup /TR "powershell -NoProfile -ExecutionPolicy Bypass -File D:\sqtl\architect\launch\watchdog.ps1" /SC ONSTART /DELAY 0001:00 /RL LIMITED
```
或用「任务计划程序」GUI 创建：触发器勾"启动时"、延迟 1 分钟，操作填 `powershell -NoProfile -ExecutionPolicy Bypass -File D:\sqtl\architect\launch\watchdog.ps1`。以 Interactive 令牌注册的任务只在当前用户已登录时运行，值守机请保持登录。

**脚本编码注意（维护者）**
部署机只有 Windows PowerShell 5.1，它按 ANSI 代码页读取**无 BOM** 的 .ps1，会把中文路径字面量（如 `D:\claude\taolu\assets\网络药理学`）读错。`watchdog.ps1` 与 `register-watchdog.ps1` 必须保持 **UTF-8 with BOM**——保存或重写这两个文件后，用支持 BOM 的编辑器确认，或执行：
```powershell
$t = Get-Content -Raw -Encoding UTF8 <文件>; Set-Content <文件> -Value $t -Encoding UTF8 -NoNewline
```
（PS 5.1 的 `-Encoding UTF8` 写出即带 BOM。）
