---
description: "AI 知识助手的入库管线与当日查询入口"
kind: "package-group"
---

# kb/pipeline

[English](README.md) | 中文

## Summary

KB 入库链的编排：URL 进 → 获取（字幕优先、音频兜底、失败分环节）→ 不可变快照（`kb-source-store`）→ 简报解读（`kb-interpret`，过 R05 围栏）→ `SourceRecord` + `DailyRecord` + `Run`/`Usage` 落库。运行幂等键取规范化 URL：成功的运行在重发时原样复用，失败的运行累计尝试次数；同链接内容变化开新版本。超长拒收与获取失败都持久化为带 `failureStage`/`failureNote` 的来源记录，并带上「不得据此生成摘要」的标记——失败记录的快照是失败说明，不是内容。

`queryToday`/`searchToday`/`formatTodayAnswer` 是 E 交付物：只依赖持久记录就能回答「今天入库的资料讲了什么」的临时本地入口，拒收/失败来源一并保留展示。

`src/cli.ts` 是 M2 驱动（非产品入口）：`ingest <url>` 与 `today [--search 关键词]`。cookies 路径读 `~/.dsh/video.json`，ASR 端点读 `~/.dsh/asr.json`，模型 provider 取 `KB_MODEL_PROVIDERS`（可用 `KB_MODEL_PROVIDER` 覆写）；数据根为 `--data-root` 或 `KB_DATA_ROOT`（默认 `<cwd>/.kb-data`）。

## Table of Contents

- [公开面](#public-surface)
- [相关文档](#related-documentation)
- [开发注记](#dev-note)

<a id="public-surface"></a>
## 公开面

| 导出 | 职责 |
|---|---|
| `ingestUrl` | 全链编排，失败分环节，运行幂等 |
| `queryToday` / `searchToday` / `formatTodayAnswer` | 当日查询入口（E） |
| `segmentsToSnapshot` | 带时间码的段 → 可定位的快照文本 |

<a id="related-documentation"></a>
## 相关文档

- 里程碑规格：`architect/specs/KB-M2-001.md`
- 上游：`packages/kb/fetch-video`、`packages/kb/fetch-web`、`packages/kb/interpret`、`packages/kb/source-store`

<a id="dev-note"></a>
## 开发注记

- 全部网络与进程边界（`bilibili`、`web`、`asr`、`model`、`audioPrepare`）可注入；测试套件离线运行，覆盖幂等、拒收、双失败、部分覆盖、缺 key、当日查询。
