# Agent Note: Verdict lines in the research report — a text contract, envelope unchanged

Status: implemented

[English](2026-10-14-research-report-verdict.md) | 中文

## Problem

全库调研一轮的收口是状态汇报：每库条目带四态状态、证据条数与一段自由文本摘要，能回答"哪些库跑了"，却回答不了售前读者接着要问的两件事——这个套路有没有人做过（查重）、建议做什么（建议）。业务理解卡 `architect/specs/research-business-logic.md` 把目标每库行定义为 可行性+查重+建议+证据锚点，供给它的判断层（research-rules、topic-recommendation、product-matching）由 `architect/plans/JUDGE-WIRE-001.json` 单独接线。报告格式必须先定下来，且定稿不能动客户端会话卡片渲染并与本轮工具事件对账所依赖的持久化信封。

## Decision

verdict 格式以文本规约的形态落在两处，报告信封刻意不动。

### 技能承载编排

`assets/taolu/skills/full-library-research.md`（及其 `.agents/skills/` 下的会话侧副本）把一轮改写为三层漏斗：经现有名册工具做逐库可行性；判断层——`taolu_route_screening` 做逐路线绿/黄/红查重、`taolu_topic_recommendation` 取 Top3 套路卡、`taolu_product_match` 取产品推荐——每件都以本轮工具目录实际存在为准，目录没有就跳过并在 `limitations` 写明；然后每个调用成功的库在 `summary` 里写一行固定格式的 verdict（可行性：…。查重：…。建议：…。证据：…，锚点为 GSE/PMID/工作簿行号/SHA-256，无锚点的断言不进）；整轮只提交一次 `taolu_research_report`。Top3 套路卡以从简口径压进 1000 字符的 `conclusion`：每条只写 名称 + 一句差异化理由 + 价格/周期；完整套路卡不进信封，归方案设计环节。

### 工具描述在最后一个模型可见点复述格式

`packages/taolu/tool-research-report/src/tool.ts` 在 `summary` 与 `conclusion` 两个参数的模型可见描述里复述同一条 verdict 行规约。`wire.ts` 的 wire schema——字段集、枚举、字符上界、信封上限——一律不动，因此持久化信封版本、客户端报告卡片、以及[报告卡片 note](2026-09-16-research-report-card.zh.md) 记录的事件-信封对账全部保持现行为。`packages/taolu/tool-research-report/tests/skill.spec.ts` 钉住技能的 frontmatter、四段结构、verdict 模板与判断层工具的目录 caveat，使格式在任何一个家都不会悄悄腐化。

## Alternatives considered

**信封里加结构化 verdict 字段。** 每库一个 `verdict` 对象（可行性/查重/建议/锚点）可以机器校验，但它一次要动 wire schema、信封版本、客户端卡片与对账路径——为一个本来就能用文本规约约束模型的格式，背四个回归面。若真实会话证明文本规约太软，结构化形式另立一卡回来。

**只改技能文件。** 参数描述是报告入参落笔前最后一段模型可见文本，而没加载技能的模型也看得见目录描述；只约束技能会把规约的触及面砍掉一半。

**等 JUDGE-WIRE-001 落地再做。** 本卡落地时判断层工具尚未接线；技能把它们的缺席当作一种显式可记录的状态——对应段写 未执行（工具未接入），`limitations` 写明原因——因此格式不必等接线。

## Consequences

调用成功的库条目现在都带一行每个断言都有证据锚点的 verdict；在筛查工具缺席时凭记忆填绿/黄/红即违反成文规约。判断层工具落地前提交的报告按构造就是诚实的：受影响段写 未执行（工具未接入），缺口出现在 `limitations`。

该格式是规约而非校验：无视模板的 `summary` 仍能通过 schema。约束靠的是两段模型可见文本、钉住它们的技能 spec、以及客户端已在执行的对账；schema 级强制归那张被顺延的结构化字段卡。
