---
description: "为 taolu 工具提供研究路线目录、筛选规则分派与红线数字溯源。"
kind: "package-library"
---

# @deepseek-ai/dsh-research-rules

[English](README.md) | 中文

## 概述

研究路线作为数据，外加两道判定某条路线需要什么的检查。十四条路线各自声明名称、起步价、证据检索式与判定它的筛选规则；五条规则覆盖全部十四条，因此新增一条路线是改数据。筛选把一个检索结果变成绿、黄、红三色判定连同报告可携带的理由。红线检查拒绝任何数字无法溯源到事实的叙述。本包不注册任何东西、不读取文件、不访问网络。

## 目录

- [使用本包](#use-this-package)
- [API](#api)
- [模型体验](#model-experience)
- [已知限制与待办](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

它是**库，不是服务或插件**：没有 `ctx`、不注册任何东西、除了编译进包的目录之外不持有状态。

筛选只读取规则实际用到的字段。调用方交出的结果中，文章携带 PMID、题名与摘要——不涉及任何 PubMed 客户端，本包也从不抓取任何东西。

```ts
import { classifyRoute, checkSection, filterRelevantArticles } from '@deepseek-ai/dsh-research-rules'

classifyRoute('bibliometric', { count: 300, articles: [] }).status   // 'green'
classifyRoute('bibliometric', { count: 299, articles: [] }).status   // 'yellow'
filterRelevantArticles('transcriptomics', result, '"DIFFUSE glioma"')
checkSection({ key: 'assessment', facts: [{ label: '文献数', value: '12', ref: '' }], narrative: '检索到 12 篇。', missing: '' })  // []
```

来源目录未声明 `green_minimum` 时 `greenMinimum` 缺失，由筛选规则套用来源默认值 1。`checkSection` 同理：`missing` 原因非空的章节没有真实叙述，永不被评判。

<a id="api"></a>
## API

| 导出 | 职责 |
|---|---|
| `RESEARCH_ROUTES`、`ROUTE_IDS` | 按 id 索引的十四条路线，以及按目录顺序排列的 id。 |
| `MANUAL_REQUIREMENTS` | 公开数据无法初筛、必须由人处理的七项需求。 |
| `REGULAR_DELIVERY_MONTHS` | 按目标影响因子档位索引的交付月数。 |
| `findRoute(id)`、`isRouteId(id)` | 查找单条路线，以及判断某个值是否指称一条路线。 |
| `isManualSnowballRequirement(text)` | 去空白后的需求是否属于 `MANUAL_REQUIREMENTS`。 |
| `standardDeliveryMonths(targetIf)` | 某档位的月数；未知档位返回 `''`。 |
| `classifyRoute(routeId, result)` | 单条路线的绿/黄/红判定、理由、篇数与证据 PMID。 |
| `filterRelevantArticles(routeId, result, diseaseQuery)` | 摘要证明疾病上下文与路线的前五篇文章。 |
| `extractQueryPhrases(query)` | 疾病检索式的引号短语，或整条去空白检索式，或 `[]`。 |
| `ROUTE_EVIDENCE_TERMS`、`DATABASE_ROUTES`、`TITLE_DISEASE_ROUTES` | 证明路线的词表，以及要求疾病出现在题名中的路线集合。 |
| `checkSection(section)` | 叙述中每个无事实可溯源的数字给出一条消息；`[]` 表示通过。 |
| `checkReportSections(sections)` | 失败章节键到其违规；通过的章节不出现。 |
| `ResearchRoute`、`RouteScreening`、`ScreeningArticle`、`ScreeningSearchResult` | 目录条目，以及筛选的输入与输出。 |
| `RedlineFact`、`RedlineSection`、`ScreeningRule`、`ScreeningStatus`、`RouteId` | 红线输入、五个规则名、三种判定与路线 id。 |

<a id="model-experience"></a>
## 模型体验

无，因为本包只判定调用方交来的路线、文章与叙述，不注册提示词、工具 schema 或会话事件；其判定结果的每一处模型可见用途都由消费方拥有。

#### KV Cache 影响

不直接导致失效；把判定或红线违规放进请求的消费方，拥有对它的一切改动。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

- **判定停留在摘要级，不是全文**——筛选只读至多前五篇文章的题名与摘要。研究设计、字段与创新性仍需人工科研老师核对，理由文本也如实这样说，而不暗示已完成评估。
- **多数路线的绿色阈值默认保持 1**——只有 `mr`、`meta` 与 `bibliometric` 声明了 `green_minimum`；其余路线只要有一篇相关文章通过过滤就转绿。这是来源的行为，是移植而非修正。
- **`database_literature` 带有一个不可达分支**——合并的 `direct_literature`/`database_literature` 分支把同一个篇数条件测了两次，因此其 `state` 恒为 `green`，`yellow` 那个备选永不可达。该怪癖被保留并由夹具钉住。
- **使用与否定窗口按字符数而非词计**——某个数据库词是否成立，取决于使用或否定标记是否落在它周围的固定字符窗口内，因此离该词很远的措辞两个方向都不算。
- **`filterRelevantArticles` 在没有疾病短语时短路为 `[]`**——空或全空白的 `diseaseQuery` 取不到短语，因此在检查任何文章之前就返回空。
- **`clinical_ml` 是无证据词表的数据库路线**——它被列入 `DATABASE_ROUTES`，而 `ROUTE_EVIDENCE_TERMS` 没有为它声明任何词，因此其筛选只依赖题名疾病规则。来源也是这样声明的。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

`tests/fixtures/equivalence.json` 记录原始 Python 模块的答案，`tests/routes.spec.ts`、`tests/screening.spec.ts` 与 `tests/redline.spec.ts` 据此断言移植版。用 `py -3 packages/taolu/research-rules/tests/fixtures/generate_fixtures.py` 重新生成；生成器拒绝写出丢失了某条筛选规则、某个 `green_minimum` 边界或某个否定用法用例的夹具。出现不一致意味着移植版错了，因此要修移植版而不是夹具。

</details>

**运行时不变式：** 不发布伴随文件。本纯库不拥有事件流或可变运行时数据，其结果只是目录与参数的函数，因此基于夹具的单元测试就是全部检查。
