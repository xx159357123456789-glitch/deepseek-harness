---
description: "AI 知识助手的网页获取：有界抓取与 readability 正文提取"
kind: "package-group"
---

# kb/fetch-web

[English](README.md) | 中文

## Summary

KB 入库管线的通用网页获取（交接 M2-C）。一次有界 HTTP 抓取（体积上限 + 超时 + 浏览器 UA），随后用 `@mozilla/readability` 在 jsdom 上做正文提取。产出是提取的正文加元数据（标题、页面语言、文本长度）——这段文本就是管线落盘为不可变快照的原文，解读证据因此可定位。

提取失败按环节命名（`http`、`content-type`、`oversized`、`parse`、`extract`、`extract-empty`）；管线记录环节，不做猜测。抓取器可注入，单元测试离线运行。

## Table of Contents

- [公开面](#public-surface)
- [相关文档](#related-documentation)
- [开发注记](#dev-note)

<a id="public-surface"></a>
## 公开面

| 导出 | 职责 |
|---|---|
| `fetchWebPage` | 有界抓取 + 正文提取，失败分环节 |
| `DEFAULT_WEB_FETCH_CONFIG` | 5 MB / 30 秒默认，可覆写 |

<a id="related-documentation"></a>
## 相关文档

- 评审注记（提取库选型）：`D:\zstp\AI知识助手_交接文档评审\评审意见.md` §四（readability/trafilatura 属现成件）
- 消费方：`packages/kb/pipeline`

<a id="dev-note"></a>
## 开发注记

- `jsdom` 版本钉在仓库根既有 devDependency；`@mozilla/readability` 是 KB 包引入的唯一新运行时依赖。
