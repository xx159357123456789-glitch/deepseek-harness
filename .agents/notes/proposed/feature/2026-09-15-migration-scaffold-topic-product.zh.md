# Agent Note：套路推荐与产品匹配的迁移骨架

Status: proposed

[English](2026-09-15-migration-scaffold-topic-product.md) | 中文

## 问题

本仓库移植的售前产品，其上游以 Python 存在于 `D:\claude\yunying`：产品决策树（`core/product_matcher.py`、`core/report.py`）与 taolu 套路推荐器（`topic_recommender/`）。部署需要两者成为 `packages/taolu/` 下的纯 TypeScript 库，但一个包无法带着实现一步落地：tsconfig paths、模块图、锁文件与文档门禁都以包清单为准绳。注册半个包会让门禁变红，而在实现存在之前注册实现，会让产品导航器谎称某个模块已经可用。

## 提案

先把两个包作为受审计的骨架落地——任务 `MIG-RECO-SCAFFOLD-001`——再由两张实现卡填充：`architect/plans/MIG-TOPIC-REC-001.json`（基于导出目录的套路推荐）与 `architect/plans/MIG-PRODUCT-MATCH-001.json`（产品匹配器）。每个骨架只含类型，topic-recommendation 另含一个注入式 config 接口；两者都不注册任何工具、提示词或会话事件。

本次迁移是**复制，不是剪切**：上游仓库保持只读，骨架卡在其工作前后各断言一次两个仓库的 `git status --porcelain`，行集合相等。套路推荐器的数据源是位于 `assets/topic/catalog-snapshot.json` 的导出目录快照（格式 `dsh-taolu/catalog-snapshot@1`；142 条目录路线、7888 行疾病证据、1167 行科室疾病），骨架对其行形状逐行实测后 1:1 镜像。

两个包刻意不对称。`topic-recommendation` 声明运行时 `TopicRecommendationConfig`，因为其快照以部署方供给的文件到达，路径只有调用组合知道。`product-matching` 不声明任何 config，因为其产品数据随实现卡编译进包、成为 TypeScript 数据模块，没有可供注入的值。

## 备选方案

- 不建库包，由局域网网关直接暴露推荐逻辑——否决：工具、预设与客户端都无法消费这段逻辑，网关会成为多个界面共同所需行为的唯一运行时。
- 不移植，以 sidecar 进程运行 Python 上游——否决：本仓库的包是 ESM TypeScript，不引入 Python 运行时依赖；且 `W1-RULES-001` 已确立「移植为 TypeScript + Python 预言机」的范式，本次迁移沿用该范式。
- 两个业务域合并为一个包——否决：两者数据来源不相交（导出目录快照 vs 编译进包的 YAML）且各自独立演化；分开的包让每个预言机协议与 README 契约保持单一目的。

## 验证

两包的 `src/**` grep 不到 `ctx.tool`、`ctx.effect`、`ctx.plugin` 与 `register`；`tsc -b tsconfig.host.json` 报告零条可归因于新包的错误；tsconfig-paths 与 module-graph 两个生成器重跑干净；锁文件出现两个 importer；文档门禁没有新增任何提及这两个包的失败。

## 验收标准

- 两个包只导出类型（`CatalogRouteRow`、`DiseaseEvidenceRow`、`DepartmentDiseaseRow`、`ClientProfile`、`ProductMatch`）与那个 config 接口；无运行时行为、无工具注册、除 cordis peer/dev 对之外无任何依赖。
- `architect/plans/MIG-TOPIC-REC-001.json` 与 `architect/plans/MIG-PRODUCT-MATCH-001.json` 是骨架所推迟一切的具名归属。
- 上游工作树的 `git status --porcelain` 集合前后不变：复制，不是剪切。

## 风险

上游重新导出目录时，行形状会漂移。快照格式串（`dsh-taolu/catalog-snapshot@1`）与实测列集合钉住今日的形状；增删列或改类型的重新导出必须同时更新 `src/types.ts` 与导入方代码。42 列的 `CatalogRouteRow` 刻意很宽——它是上游的表，不是精选投影——消费方把它当数据读，而不是当需要稳定的 API。
