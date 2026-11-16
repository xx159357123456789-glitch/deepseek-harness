---
description: "AI 知识助手的 SQLite 来源/记录存储：不可变快照、URL+哈希幂等、当日记录、运行与用量"
kind: "package-group"
---

# kb/source-store

[English](README.md) | 中文

## Summary

AI 知识助手（KB 前缀，与 taolu 平行，不改框架行为）的持久层，落地交接文档 §6 的最低数据契约在本地里程碑（M2）的形态：`SourceRecord`（稳定 id、原始与规范 URL、平台、时间戳、不可变 snapshot_id、内容哈希、方式 web/subtitle/audio、覆盖率与获取状态）、`DailyRecord`（绑定具体来源版本的解读、带定位的关键主张、主题、可查时间、待归并标记）、`Run`/`Usage`（幂等键、范围、尝试次数、产物引用、错误、actual/estimated/unknown 三档用量）。

幂等键 = 规范化 URL + 内容哈希。同链接同内容复用既有来源；内容变化开新版本并写新的不可变快照文件。快照是 `<dataDir>/snapshots/<sourceId>/` 下的纯文本文件，绝不被后续版本改写或删除。存储为每个数据根一个 SQLite 文件（`node:sqlite`），零新增运行时依赖。

本包不向任何 Cordis 接缝注册，不做网络与模型访问；由 `kb-pipeline` 组合使用。

## Table of Contents

- [公开面](#public-surface)
- [相关文档](#related-documentation)
- [开发注记](#dev-note)

<a id="public-surface"></a>
## 公开面

| 导出 | 职责 |
|---|---|
| `KbStore` | 全部记录操作：`upsertSource`、当日记录、`startRun`/`finishRun`、`recordUsage`、按日查询 |
| `normalizeUrl` / `detectPlatform` / `bilibiliBvId` | URL 规范化（去分享/追踪装饰，保留 B 站 `p` 参数）与平台识别 |
| `contentHash` | 快照文本 SHA-256 —— 幂等键的内容半边 |
| `openKbDatabase` / `resolveDataPaths` / `KB_SCHEMA_VERSION` | 连接与单调 schema 版本 |
| `KbNormalizeError` | 非绝对 URL 抛出 |

<a id="related-documentation"></a>
## 相关文档

- 契约来源：`architect/specs/KB-M2-001.md` 与 `D:\zstp\AI知识助手_交接文档评审\交接说明_提取.md` §6
- 消费方：`packages/kb/pipeline`

<a id="dev-note"></a>
## 开发注记

- `node:sqlite` 在 Node 24 仍是实验特性并打印 `ExperimentalWarning`，属预期噪音非失败。
- 覆盖率由获取方断言，本包不做推断；`partial` 必须端到端可见（交接 R05）。
