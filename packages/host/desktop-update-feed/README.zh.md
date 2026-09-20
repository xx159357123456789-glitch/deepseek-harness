---
description: "desktop-update-feed 的宿主半边：把运维者发布的桌面安装包 feed 与版本文档作为三条匿名 webServer 路由，服务策略 C 局域网交付。"
---

# @deepseek-ai/dsh-host-desktop-update-feed

## 概述

把 `dsh-host-desktop-update-feed` 挂进常开的产品组合，让产品进程自己向桌面客户端提供更新 feed——策略 C 局域网交付因此保持一个服务、一扇门、一个发布文件夹（`architect/plans/PRESALES-DELIVERY-002.json`）。插件注册三条 GET 路由：`/_/harness/desktop/stable/<target>/<file>` 流式回源运维者发布的通道文档、安装包与 blockmap；`/api/version` 报告发布提交点；`/api/download/<file>` 按名流式回源单个已发布文件。

## 配置

| 字段 | 含义 |
|---|---|
| `feedRoot` | 已发布的 feed 目录绝对路径；装配时必须存在。部署经 `TAOLU_UPDATE_FEED_ROOT` 命名（taolu-web patch 读取环境变量）。 |

## 信任故事

这些路由从不询问组合的 `connection` 服务：桌面更新器不带浏览器会话，feed 天生匿名。暴露面由构造收窄——仅 GET、仅一个运维者发布的目录、文件名只接受固定 target 集合加 basename 等值、无路径逃逸，路由背后没有会话、工具或模型可见状态。`version.json` 缺失时省略 installer 段；损坏时大声返回 `500 INSTALLER_METADATA_INVALID`，绝不静默变成"没有更新"。

## 已知限制与遗留工作

无。
