# Agent Note: 方案台承载两个 Pi 入口

Status: implemented

[English](2026-12-23-sqtl-pi-main-wiring.md) | 中文

## 问题

方案台与独立工作台都使用根页面。员工登录 Cookie 仅覆盖 `/hermes-qa`，浏览器直接请求 `/api/qa` 时不会携带它。

## 决策

主站设置 `SQTL_PI_CONFIG` 后在同一监听端口挂载两个 Pi 处理器。工作台使用 `/workbench/`，处理会话 HTTP 请求和 WebSocket 连接。员工答疑保留 OAuth 回调与 Cookie 路径。支持的 API 别名使用 HTTP 307 跳转，以保留方法和正文。两个处理器共用 Pi 核心，各自管理存储和授权。

仅当 `gatewayAuth: true` 明确将认证交给反向代理时，主站工作台才允许通过 `browserAuth: "open"` 使用单个共享账号。仅凭公开来源匹配无法判断谁有权读取共享历史。此模式下处理器要求监听回环地址，并拒绝带有 Authorization 头的请求。

## 备选方案

**独立上游端口**需要额外转发来源信息和升级请求，仍需解决同域根路径冲突。

**扩大员工 Cookie 的路径**会将它发送给无关的站点路由。跳转将其使用范围限定在员工答疑路径。

## 影响

主站和两个处理器共享进程生命周期。启用 Pi 需要一致的 HTTPS 来源和独立锁定的 Pi 依赖。别名调用方必须支持同源跳转。配置错误会阻止启动。
