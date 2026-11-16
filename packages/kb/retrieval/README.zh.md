---
description: "AI 知识助手的全文检索层：FTS5 trigram 语料、中文滑窗查询、按契约为空的长期知识页"
kind: "package-group"
---

# kb/retrieval

English | [中文](README.md)

## 概述

KB 语料的全文检索（M3 任务 A）。每条解读记录一行 FTS5 `trigram` 索引，承载标题、简报、关键主张、不可变快照全文与主题；运行时探针先断言分词器存在再依赖它。查询分词为带引号的 trigram 短语（中文三字滑窗、ASCII 词小写化），OR 连接保证召回；不足三字的词作为 LIKE 词在候选行上扫描，日期过滤限定范围。中英混合召回是基线断言而非优化项：中文问法经中文简报命中英文资料，英文术语经保留的原语言术语命中中文资料。`kb_longterm_knowledge` 表存在但按契约保持为空（归并属 M4）；每个回答都显式说明空页。

本包不注册任何 Cordis 面，也不做网络或模型访问。

## 目录

- [公开面](#public-surface)
- [相关文档](#related-documentation)
- [开发注记](#dev-note)

<a id="public-surface"></a>
## 公开面

| 导出 | 职责 |
|---|---|
| `indexRecord` / `reindexDate` | 语料写入：每条记录一行；按日期从存储回填（无模型调用） |
| `searchKnowledge` / `formatSearchHits` | bm25 排序命中，带来源定位、相关性标签与长期知识页说明 |
| `parseQuery` / `tokenizeDocument` / `MIN_TRIGRAM_QUERY_LENGTH` | 查询/文档共用的分词契约 |
| `probeFtsAvailability` | 运行时 FTS5 + trigram 可用性探针 |

<a id="related-documentation"></a>
## 相关文档

- 里程碑任务书：`architect/specs/KB-M3-001.md`（任务 A）
- 存储层 schema：`packages/kb/source-store`（schema v2，`kb_fts` 与 `kb_longterm_knowledge`）

<a id="dev-note"></a>
## 开发注记

- `tokenize = 'trigram'` 是承重的：默认 unicode61 分词器下连续中文文本是一个 token，短语查询全部失效（实测，非假设）。
- LIKE 扫描在设置日期过滤时被限定；单用户当日量级下是小扫描，界限在此如实陈述而非隐藏。
