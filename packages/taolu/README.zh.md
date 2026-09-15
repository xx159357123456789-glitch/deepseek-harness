---
description: "部署方自行配置的可行性工具：GBD 分类工作簿与 PubMed 核验、PubMed 文献计量学可行性，以及基于 qa-service 检出目录的方案答疑工具。"
kind: "package-group"
---

# taolu/ — 部署方自行配置的可行性工具

[English](README.md) | 中文

## 摘要

本组收纳面向模型的工具，其主题是部署方自己的数据，而不是 Harness 运行时服务，并收纳这些工具及其消费方共享的纯库。每个工具读取由自身已验证的 `Config` 指定的部署输入，并在既有的 `ctx.tools` 接缝上注册自己的工具；本组的库不注册任何东西，也不提供供其他子系统消费的服务。

## 目录

- [包](#packages)
- [相关文档](#related-documentation)
- [开发说明](#dev-note)

<a id="packages"></a>
## 包

| 包 | 职责 | ctx 键 |
|---|---|---|
| [`tool-gbd`](tool-gbd/README.zh.md) | 基于已配置分类工作簿并提供 PubMed 核验的 GBD 可行性工具 | —（在 `ctx.tools` 上注册 `taolu_gbd_feasibility`） |
| [`tool-literature`](tool-literature/README.zh.md) | PubMed 文献计量学可行性工具：文献量、重复性初判与候选文献 | —（在 `ctx.tools` 上注册 `taolu_literature_feasibility`） |
| [`tool-qa`](tool-qa/README.zh.md) | 基于部署自有 qa-service 本地规则路径的方案答疑适配层 | —（在 `ctx.tools` 上注册 `qa_answer`、`qa_triage`、`qa_phenotype_source`、`qa_knowledge`） |
| [`research-rules`](research-rules/README.zh.md) | 研究路线目录、筛选规则分派与红线数字溯源，纯库 | —（不注册任何东西） |

<a id="related-documentation"></a>
## 相关文档

- [taolu 研究工作台](../client/ui-taolu-research/README.zh.md) — 渲染本组 Session 投影的浏览器页面。
- [新增工具](../../docs/cookbook/adding-a-tool.zh.md) — 这些包遵循的工具包约定。

<a id="dev-note"></a>
## 开发说明

无。
