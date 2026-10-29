# Agent Note：网关真执行 MIMIC/FAERS，工具经 remote 模式走网关

状态：已实现

[English](2026-10-12-gateway-mimic-faers-wired.md) | 中文

## 问题

售前平台的预检此前由各工具插件进程内直连数据库，而作为局域网程序接口的 `taolu-gateway` 宿主插件在两条数据库路由上只回 `501 DB_NOT_WIRED`——用程序接口跑 MIMIC 漏斗或 FAERS 预检根本没有入口；而本可骑网关的工具 remote 模式会丢 `mode`（更别说 `filters`）：它的请求只是带关键词的 GET。

## 决定

**网关的两条数据库路由是工具包运行器的薄适配器**——其他检索路由早已遵循的同一模式。`POST /api/mimic/check` 对部署知识库（路径随 `dataRoot` 派生）与 PostgreSQL 跑 `runFeasibility`；`/api/faers/search` 为桌面调用方保留退役的 `GET ?q=` 契约（drug 模式无筛选），并以 `POST { mode, query, filters? }` 承接完整形态，应答即工具的落定记录。两条路由按语义映射失败码（`INVALID_INPUT` 400、`SOURCE_UNAVAILABLE`/`CONFIGURATION` 503、`TIMEOUT` 504），未注入凭据时保持诚实的 `503 DB_NOT_CONFIGURED`。网关内部运行器的 `gatewayUrl` 恒为空——非空会把调用回环进同一台服务器。

工具的 remote 模式升级为携带完整调用：`taolu_faers_signal_precheck` 以 POST 发送 `{ mode, query, filters? }`，并改用记录 schema 校验应答，取代原来的直接 cast。出厂预设只把 MIMIC/FAERS 两行经新部署变量 `TAOLU_PG_GATEWAY_URL`（`http://127.0.0.1:3180`）指向网关，其余研究工具的本地读法不变；FAERS 行同时声明 `gatewayRequestTimeoutMs: 310000`——remote 超时必须盖住实测 100–130 秒的带筛选 drug 调用，否则网关还在作答、调用方已超时。

## 后果

预检成为局域网任何调用方都能直发的一条 HTTP 调用——脚本拿 FAERS 分布或 MIMIC 漏斗不需要会话也不需要模型——而工作台的模型链、会话记录与页面呈现原样不变；无网关部署下工具的本地模式保持完整。网关 Config 新增必填的 `mimic`/`faers` 块，早于本改动的部署补丁在补齐这两块前会在激活期失败（本部署的补丁已携带）。

## 测试

`gateway.spec.ts` 以真实组合启动、用脚本化运行器驱动两条路由：POST 全形、GET 桌面契约、400/503/504 失败映射。`tool-faers/tests/gateway.spec.ts` 钉住 remote 模式的 POST 体（mode+filters 转发、无则不携带）与不可读记录的拒绝。端到端在部署服务器上，两条路由经 `Invoke-WebRequest` 返回真实计数，工作台预检页经网关回环照常落定记录。
