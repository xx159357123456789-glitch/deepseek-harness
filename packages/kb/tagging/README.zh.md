---
description: "轻量相关性标签：面向用户 AI 方向的规则优先分类、一次模型调用回退、台账表"
kind: "package-group"
---

# kb/tagging

English | [中文](README.md)

## 概述

入库时打相关性标签（M3 任务 D，轻量）。规则优先，面向用户的 AI 应用开发方向：课程类主题（数学、历史、学校课程）判低，AI 方向资料判高。**两个判定都只读标题与主题——身份字段——绝不读解读产出**：简报按「对 AI 应用开发者有什么用」模板生成，其措辞几乎让所有资料命中（example.com 实测），解读里的学科词同样不得判低。歧义学科词（数学、物理）只在伴随课程语境词时判低；短英文词（'ai'、'gpt'、'rag'）按词边界匹配而非子串。规则不自信时恰好回退一次模型调用；每个标签带一句理由、`rule` 或 `model` 的 `basis`，落入 `relevance_tags` 台账。标签失败让记录保持无标签并如实上报——绝不猜。

## 目录

- [公开面](#public-surface)
- [相关文档](#related-documentation)
- [开发注记](#dev-note)

<a id="public-surface"></a>
## 公开面

| 导出 | 职责 |
|---|---|
| `classifyByRules` | 规则判定；不自信时返回 null |
| `classifyByModel` | 一次调用回退；回复无法解析时响亮失败 |
| `saveRelevanceTag` / `getRelevanceTag` / `listRelevanceTags` | 台账读写（按 source id upsert） |
| `tagFromVerdict` | 共享的标签构造 |

<a id="related-documentation"></a>
## 相关文档

- 里程碑任务书：`architect/specs/KB-M3-001.md`（任务 D；台账可见）
- 管线挂接：`packages/kb/pipeline`（`tagRecord`、`cli.ts tag`/`tags`）

<a id="dev-note"></a>
## 开发注记

- 两个回归用例（解读内提及不得判低；标题课程词在简报提及 AI 时仍判低）是固定测试，不是可调项。
- 模型回退从管线声明的 `apiKeyEnv` 读 key；没有它时 CLI 让记录保持无标签并说明原因。
