# Agent Note：售前方案交付把更新分发并入产品进程，局域网只留一扇门

Status: implemented

[English](2026-09-20-taolu-single-service-update-feed.md) | 中文

## 问题

策略 C 自动更新方案（冻结于 `DESKTOP-AUTO-UPDATE-001-R2`）把安装包分发挂在独立网关进程（`apps/gateway`）上，监听 `0.0.0.0:3181`。而 3181 同时是产品本体的局域网门：dsh CLI 有意拒绝 `--host 0.0.0.0`（Web 面能执行工具，全网卡绑定会把远程代码执行暴露给局域网），产品页面经哑 TCP 转发（`architect/launch/lan-proxy.js`，`0.0.0.0:3181` → `127.0.0.1:3180`）对外服务。网关进程与该转发无法同时占用 3181，维持两个功能就意味着维护两个各自常开的进程，且都没有看门狗：产品随启动会话消亡，更新通道随网关消亡。

## 决策

用户裁定（2026-09-20）：一个服务、一扇门、一个文件夹。更新分发并入常开的产品进程，网关进程退出交付路径。

### 产品进程自带更新分发

`packages/host/desktop-update-feed` 在 taolu 组合上注册 webServer 路由：从配置的 feed 目录流式回源（`/_/harness/desktop/stable/<target>/` 下的 `latest.yml`、安装包与 blockmap）、`GET /api/version`、`GET /api/download/:file`。路径安全只接受 basename；版本文档保留网关的诚实错误语义（`version.json` 缺失时省略 installer 段，损坏时 `500 INSTALLER_METADATA_INVALID`）。feed 路由不设浏览器会话认证，因为 electron-updater 不携带 cookie；它们只暴露运维者主动发布的文件。feed 根目录是经过校验的 `Config` 字段，指向 `architect/launch/installers/`——这也是 `publish-to-gateway.ts` 的新默认发布目标（`apps/gateway/installers/` 退役）。

### 单端口直达，由计划任务守护

用户进一步裁定（2026-09-20）：`3180` 直接对局域网开放——taolu-web 组合整体重述 webserver 行配置，有意绑定 `0.0.0.0`（webserver 文档定义的"有意的网络开放"；CLI `--host` 参数的拒绝保持不变，使该选择只能经组合层显式作出），lan-proxy 转发门随之退役。浏览器会话令牌仍把关页面与数据，feed 路由按设计匿名。`architect/launch/register-watchdog.ps1` 注册用户级计划任务（`TaoluWatchdog`：登录/开机自启 + 每分钟一次），守护轮次幂等地在产品停止监听时重新拉起，环境注入沿用生产启动器。

### 网关进程退出交付路径

其检索端点（`/api/nhanes/search` 等）保留代码与契约，留给调研工具改为调网关的后续改造（`architect/plans/CLIENT-GATEWAY-ARCHITECTURE.md`）；今天没有任何桌面客户端依赖它们。

## 备选方案

让网关进程独占 3181 并反代到 3180，可以把 feed 代码留在 R2 写它的地方，但仍要照看两个进程，产品页面还多绕一跳；与用户「单端口」裁定冲突，否决。保留 lan-proxy 转发门（0.0.0.0:3181 → 127.0.0.1:3180）曾是初版部署形态，但门与产品是两个要盯的部件，且暴露面与直绑 0.0.0.0 完全相同；用户最终裁定经组合配置直接绑 0.0.0.0——CLI `--host` 参数的安全拒绝保持不变，该选择只能经组合层显式作出，浏览器令牌仍把关页面。

## 后果

发布一个版本 = 一条 `publish:gateway` 命令写进被守护产品服务的文件夹，同事已装客户端自行检测并升级。同事机器上的调研工具仍读部署本地数据路径（`D:\claude\taolu\assets`、`D:\fady\qa-service`），因此本轮验收是装、更、跑——网关化改造仍是后续工作。2026-08-25 桌面打包 Note 的生产发布红线（强制 https、COS 上传）未被触及；该 Note 仍是签名与更新单元的权威，本 Note 只记录策略 C 决策的交付部署形态。

## 验证

`PRESALES-DELIVERY-002`（`architect/plans/PRESALES-DELIVERY-002.json`）：插件与组合单测（F-S1）、看门狗注册与恢复（W-S1）、对打包产物 `app-update.yml` feed 在 3180 端口的端到端 curl（E-S1）、typecheck 与聚焦套件（T-S1）、用户协助的干净机器 v1→v2 升级（U-S1）。
