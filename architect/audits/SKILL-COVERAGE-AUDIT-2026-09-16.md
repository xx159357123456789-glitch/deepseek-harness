# Skill 覆盖盘点与写作标准提案（2026-09-16）

状态：**提案，等待用户批准**（用户裁定：全量体检+补齐；标准先看样板；维持 TAOLU_SKILL_ROOT 全量读；先出盘点报告）。

## 1. 覆盖矩阵（模块注册表 10 + 数据库维）

| 对象 | 工具线名 | skill | 体裁 | 结论 |
|---|---|---|---|---|
| GBD 可行性（`gbd`，默认模块） | `taolu_gbd_feasibility` | **无** | 工具手册 | **缺口①**（样板见 §4） |
| 文献计量（`bibliometrics`） | `taolu_literature_feasibility` | **无** | 工具手册 | **缺口②** |
| 方案答疑（`qa`） | `qa_answer` / `qa_triage` / `qa_phenotype_source` / `qa_knowledge` | 无工具手册；7 份流程 skill 覆盖方法论 | — | **待裁定**：是否补一份「答疑结果怎么解读」的工具手册 |
| 网络药理（`network-pharmacology`） | `taolu_network_pharmacology_feasibility` | ✅ network-pharmacology.md | 工具手册 | 已有 |
| GEO（`geo`） | `taolu_geo_feasibility` | ✅ geo.md | 工具手册 | 已有 |
| MIMIC（`mimic`） | `taolu_mimic_cohort_feasibility` | ✅ mimic.md | 工具手册 | 已有 |
| FAERS（`faers`） | `taolu_faers_signal_precheck` | ✅ faers.md | 工具手册 | 已有 |
| MR（`mr`） | `taolu_mr_catalog_search` | ✅ mr.md | 工具手册 | 已有 |
| 队列变量字典（`cohort-dictionary`；CHARLS/CLHLS 骑此工具） | `taolu_cohort_variable_search` | ✅ cohort-dictionary.md | 工具手册 | 已有（CHARLS/CLHLS 视为已覆盖） |
| TCGA（并行线新接入，未入模块注册表） | `taolu_tcga_availability` | ✅ tcga.md（并行线产物，未验收） | 工具手册 | 纳入本轮**体检**（事实性复核），不代改 |
| 方案设计（`scheme-design`，页面型模块） | —（无 Host 工具） | ✅ scheme-design.md | 模板/页面类 | 2026-09-16 已验收 |
| SEER | 未接入本仓库 | 无 | — | 模块未接入；按 §3 制度化条款：接入时 skill 随卡交付 |

## 2. 既有 16 份 skill 的体检发现

1. **体裁二分成立**：8 份工具手册类（四段式）+ 7 份答疑流程类（自身体裁：七类定义/安全边界/已知坑等）+ 1 份模板类。四段式标准只约束工具手册类；流程类的结构异构是体裁使然，体检只查事实性，不强制改结构。
2. **frontmatter 16/16 合规**（name 与文件名一致、description、whenToUse 齐备）。
3. **工具线名零漂移**：nhanes 工具包改名（tool-nhanes→nhanes-dictionary）后线名 `taolu_nhanes_dictionary_lookup` 不变，skill 引用仍准确。
4. **tcga.md 未过验收**（并行线 TCGA 卡产物）：四段齐、frontmatter 齐，但事实性未对照其工具 README 复核——纳入本轮体检清单，发现失实先报告该线，不直接改。
5. 深度体检（逐份对照各工具 README「已知限制」的反向承诺对账）留实现阶段，按 §3 标准执行。

## 3. 写作标准提案 v2（工具手册类）

四段式骨架不变（何时用 / 怎么解读 / 绝不说什么 / 示例问句含越界反例），新增三条硬性要求与七条验收断言：

**硬性要求**
- a. 「绝不说什么」必须与该工具 README「已知限制」**逐条对账**——每条限制有一句对应的反向承诺，不许多也不许少。
- b. 正文引用的工具线名、包名、数值上限必须与 `docs/tool-catalog.zh.md` **逐字一致**（防漂移，可 grep 断言）。
- c. 登记义务照 skills README 规则 3：技能树 + 命中映射表各一行，缺一不算登记。

**验收断言（可机械判定）**
1. frontmatter 三键齐，name=文件名，description ≤500 字符且写清「什么时候用/不用我」。
2. 四段标题齐（工具手册类）。
3. 正文线名与 tool-catalog 逐字一致（grep 对账零差异）。
4. 全仓唯一（无 `.agents/skills/` 派生副本，规则 1 豁免类除外并登记理由）。
5. skills README 技能树 + 命中映射表各一行。
6. 无越界能力承诺（按各工具边界定禁词表，如 GBD：发病/死亡/DALY/导出/批量）。
7. 真实会话可发现（沿用 entry-composition 式组合断言：`TAOLU_SKILL_ROOT` 下目录含该 skill 且正文可取）。

**制度化条款**（一句，写进 skills README 维护规则）：模块交付 = 业务逻辑 / tool / 知识库就地 / skill 四层，**skill 缺一不算模块验收**；新模块卡的工作量清单必须含 skill 行。

**接线**：维持现状——四预设 `customSkillDirs: [TAOLU_SKILL_ROOT]` 全量读，`start-taolu.ps1` 默认指 `assets/taolu/skills`，不动预设。

## 4. 样板：`assets/taolu/skills/gbd.md` 全文（供定标准，批准后随卡落盘）

```markdown
---
name: gbd
description: GBD 分类核验技能：回答"这个疾病或主题在不部署配置的 GBD 分类工作簿里是不是精确条目、PubMed 有没有针对它的 GBD 文献"；不返回发病、死亡、DALY 等任何流行病学数值。
whenToUse: 售前或方案阶段需要判断选题是否在 GBD 分类体系内、或需要 GBD 相关文献证据支撑时。
---
# GBD 分类与文献核验技能（taolu_gbd_feasibility）

面向会话中调用 GBD 可行性工具的 agent。工具回答一个有界问题：**这个疾病或主题是不是所配置 GBD 分类工作簿的精确条目，以及 PubMed 中有没有针对它的 GBD 文献**。

## 一、何时用

- 售前或方案阶段，判断「这个病/危险因素在 GBD 分类表里有没有条目、有没有 GBD 相关文献」时：先用本工具核验，再谈发病率负担分析可行性。
- 用户给出疾病名（中文或英文均可）询问「GBD 里有没有这个病」时。
- 不要用于：获取发病率、死亡率、DALY、国家、年份、年龄、性别数值——工作簿与工具都不含这些维度。
- 不要用于：一次核验多个主题——工具每次只回答一个主题，批量需求如实说明需多次调用。

## 二、怎么解读

- `outcome: completed`：工作簿精确命中（命中行带工作表名与行号，可复核），且至少读到一篇带摘要的 GBD 相关文章。文章清单就是文献证据的全部，读取范围以结果自述为准（部署上限，出厂每次读 2 篇摘要）。
- `outcome: no_match`：**只是所配置工作簿无精确条目**。表中仍可能有不同拼写、译名或更宽/更窄的条目；它不是「GBD 不覆盖该病」的断言。
- `outcome: conditional`：表格证据成立但文献核验未完成——仅有标题、仅有计数或来源不可用，各带原因。它不是失败，是如实标注读了多少。
- 匹配是**规范化后完全相等**：请求必须等于整条标签、某一语言部分或括号内缩写才命中；部分、前缀、子串相等不命中，子类不继承上位条目。
- PubMed 表达式把请求限定为标题/摘要字面短语并与 GBD 证据词合取，因此请求文本无法操纵命中集合。
- `failed` 带稳定错误码（如 `MATCH_OVERFLOW`：精确命中超过单次报告上限）；`retrievedAt` 是检索时刻，引用文献证据时应带上。

## 三、绝不说什么

- 绝不说「GBD 没有这个病 / GBD 不覆盖」——`no_match` 只针对所配置的工作簿。
- 绝不报告或推算发病率、死亡率、DALY、国家、年份、年龄、性别数值——工具不返回，工作簿不含。
- 绝不把「命中工作簿条目」说成「GBD 官方收录」的权威断言——数据源是部署配置的工作簿，不是 GBD 官方数据库本身。
- 绝不把 `conditional` 说成文献核验已完成。
- 绝不承诺批量核验、导出清单或对接 GBD 官方结果工具——本工具只做单主题核验。

## 四、示例问句（含 1 条越界反例）

- 「抑郁症在 GBD 分类表里有条目吗？有相关文献吗？」
- 「查一下 Type 2 Diabetes 在 GBD 工作簿的条目，PubMed 证据读到了什么？」
- 「焦虑障碍算不算 GBD 分类里的条目？」
- 越界反例：「把 GBD 里抑郁症 2019 年中国的 DALY 排序列出来。」——本工具不读取也不返回任何流行病学数值，此类需求应引导用户到 IHME 官方结果工具或部署的其余数据源，而不是调用本工具。
```

## 5. 派工提案（批准后出卡）

| 卡 | 内容 | 验收 |
|---|---|---|
| A（补缺口） | `gbd.md`（按 §4 样板，经用户对标准 Feedback 修订）+ `literature.md`（文献计量工具手册，同标准）+ skills README 登记 + 格式/线名/登记/唯一性断言 | §3 七条断言 |
| B（体检） | 既有 8 份工具手册 + tcga.md 逐份对照各自工具 README「已知限制」反向对账；失实清单报架构师裁决后统一修 | 对账表零差异或失实已修 |
| C（待裁定） | 方案答疑工具手册（qa_answer 结果解读：分诊概览/答复/转办/表型 PMID/知识库版本）——**要不要由用户定**，因为方法论已被 7 份流程 skill 覆盖 | §3 七条断言 |

待用户裁定：①样板标准是否认可（或要改哪里）；②卡 C 做不做；③卡 A/B 是否一次派发。
