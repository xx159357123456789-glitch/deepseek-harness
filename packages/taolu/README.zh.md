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
| [`tool-literature`](tool-literature/README.zh.md) | PubMed 文献计量学可行性工具：文献量、重复性初判与候选文献 | —（在 `ctx.tools` 上注册 `taolu_literature_decompose_topic`、`taolu_literature_expand_plan`、`taolu_literature_execute_query`） |
| [`tool-qa`](tool-qa/README.zh.md) | 基于部署自有 qa-service 本地规则路径的方案答疑适配层 | —（在 `ctx.tools` 上注册 `qa_answer`、`qa_triage`、`qa_phenotype_source`、`qa_knowledge`） |
| [`tool-cohort-dictionary`](tool-cohort-dictionary/README.zh.md) | 在已配置的 CHARLS 与 CLHLS 队列变量字典上做关键词检索 | —（在 `ctx.tools` 上注册 `taolu_cohort_variable_search`） |
| [`tool-faers`](tool-faers/README.zh.md) | 基于部署方配置的 PostgreSQL 来源做 FAERS 不良事件报告数预检 | —（在 `ctx.tools` 上注册 `taolu_faers_signal_precheck`） |
| [`tool-geo`](tool-geo/README.zh.md) | 读取 NCBI series-matrix 元数据的 GEO series（GSE）样本结构可行性核验 | —（在 `ctx.tools` 上注册 `taolu_geo_feasibility`） |
| [`tool-geo-datasets`](tool-geo-datasets/README.zh.md) | 在部署方已构建的 JSONL 产物上做 GEO 数据集调研检索：疾病词条加物种、组织、测序、肿瘤、临床与预后条件 | —（在 `ctx.tools` 上注册 `taolu_geo_dataset_search`） |
| [`tool-mimic`](tool-mimic/README.zh.md) | 只读的 MIMIC 队列可行性预检：逐步漏斗计数、字段可用性与来源信息 | —（在 `ctx.tools` 上注册 `taolu_mimic_cohort_feasibility`） |
| [`tool-mr`](tool-mr/README.zh.md) | 在已配置的 UKB、EBI 与 Finngen 结局目录中检索候选结局 GWAS 条目 | —（在 `ctx.tools` 上注册 `taolu_mr_catalog_search`） |
| [`tool-network-pharmacology`](tool-network-pharmacology/README.zh.md) | 基于部署方配置的网络药理学资产目录做药材或化合物名称预检 | —（在 `ctx.tools` 上注册 `taolu_network_pharmacology_feasibility`） |
| [`tool-research-report`](tool-research-report/README.zh.md) | 一次多库调研的终态结构化报告：逐库状态与证据条数、跨库结论与本轮限制 | —（在 `ctx.tools` 上注册 `taolu_research_report`） |
| [`tool-scheme-generate`](tool-scheme-generate/README.zh.md) | 在已入库模板树上的方案草稿生成：清单校验的 run-aware 填充、自检报告，欠料写显式「待定」占位而非虚构 | —（在 `ctx.tools` 上注册 `taolu_scheme_generate`） |
| [`tool-route-screening`](tool-route-screening/README.zh.md) | 对编译内置的十四条路线目录逐条做绿/黄/红查重筛查（PubMed 有界读取），并对溯源不到的数字成文执行红线拒答 | —（在 `ctx.tools` 上注册 `taolu_route_screening`） |
| [`tool-topic-recommendation`](tool-topic-recommendation/README.zh.md) | 在经清单校验的套路目录快照上做选题推荐：Top3 套路卡或诚实引导态 | —（在 `ctx.tools` 上注册 `taolu_topic_recommendation`） |
| [`tool-product-matching`](tool-product-matching/README.zh.md) | 在编译内置的产品推荐决策树上做客户画像匹配：逐字转述，兜底如实转人工 | —（在 `ctx.tools` 上注册 `taolu_product_match`） |
| [`module-selection`](module-selection/README.zh.md) | 会话级研究模块勾选：写入日志的 `taolu/modules` 范围、`taoluModules` 投影、`/modules` 命令、`taolu:modules` 提示段，以及隐藏未勾选模块技能的可见性贡献 | —（不注册任何东西） |
| [`scheme-task`](scheme-task/README.zh.md) | Session 持有的路线匹配与显式人工确认；Host 命令与按预设隔离的候选提交 | `ctx.taoluSchemeTask`（Host 入口） |
| [`learning`](learning/README.zh.md) | 全局只读学习中心：AI 研发课程草案目录与逐课资料，仅按 lesson id 读取 | `ctx.taoluLearning`（Host 入口） |
| [`research-rules`](research-rules/README.zh.md) | 研究路线目录、筛选规则分派与红线数字溯源，纯库 | —（不注册任何东西） |
| [`product-matching`](product-matching/README.zh.md) | 自上游产品匹配器 1:1 移植的产品推荐决策树与基金路径文案，编译内置数据的纯库 | —（不注册任何东西） |
| [`topic-recommendation`](topic-recommendation/README.zh.md) | 自上游推荐器 1:1 移植的套路推荐内核：经清单校验的目录快照加载与 Top3 引擎，纯库 | —（不注册任何东西） |
| [`disease-taxonomy`](disease-taxonomy/README.zh.md) | 面向 taolu 工具的疾病名归一化，纯库：家族分类表、同义词查找、疾病同一性、复合名拆分与匹配等级 | —（不注册任何东西） |
| [`nhanes-dictionary`](nhanes-dictionary/README.zh.md) | 有界 NHANES 变量字典子串检索并报告实测字段，纯库 | —（不注册任何东西） |

<a id="related-documentation"></a>
## 相关文档

- [taolu 研究工作台](../client/ui-taolu-research/README.zh.md) — 渲染本组 Session 投影的浏览器页面。
- [新增工具](../../docs/cookbook/adding-a-tool.zh.md) — 这些包遵循的工具包约定。

<a id="dev-note"></a>
## 开发说明

无。
