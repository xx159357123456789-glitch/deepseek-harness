---
description: "为组合、配置或调试 taolu_gbd_feasibility 工具及其 taoluGbd 投影的部署，提供基于配置化 GBD 分类表与 PubMed 文献核验的查询能力。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-gbd

[English](README.md) | 中文

## 概述

本包回答一个有界的问题：某个疾病或主题是否是部署所配置 GBD 分类工作簿中的条目，以及 PubMed 中是否存在针对它的 GBD 文献。模型以一条请求文本调用 `taolu_gbd_feasibility`；结果携带命中的工作簿行及其来源、PubMed 请求记录与实际读到的文章，以及明确的阅读范围。它不返回发病、死亡、DALY、国家、年份、年龄或性别数值，因为所配置的来源并不包含这些维度。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与待办](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

在需要按配置工作簿核验主题的会话中挂载本插件。所有上限均为必填，因此部署显式声明自己的边界，而不是继承隐藏的默认值。

### 组合

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-gbd'
  config:
    dataPath: /srv/taolu/assets/GBD.xlsx
    maxWorkbookBytes: 4194304
    maxWorkbookRows: 5000
    maxRowColumns: 8
    maxCellChars: 512
    maxQueryChars: 500
    maxMatchCandidates: 8
    pubmedRequestTimeoutMs: 15000
    pubmedMaxArticles: 2
    pubmedMaxTitleChars: 512
    pubmedMaxAbstractChars: 4096
    pubmedMaxSourceChars: 256
    pubmedMaxResponseChars: 524288
```

### 配置

| 字段 | 必填 | 含义 |
|---|---|---|
| `dataPath` | 是 | 要读取的工作簿。不存在机器或仓库默认值；不可用的路径在激活时失败 |
| `maxWorkbookBytes` | 是 | 读取前对已打开描述符校验的字节上限 |
| `maxWorkbookRows`、`maxRowColumns`、`maxCellChars` | 是 | 行、列与单格保留上限 |
| `maxQueryChars` | 是 | 单条请求文本的字符上限 |
| `maxMatchCandidates` | 是 | 一次调用可报告的最大精确命中数，超出即 `MATCH_OVERFLOW` 失败 |
| `pubmedBaseUrl` | 否 | E-utilities 基址；默认 NCBI 端点 |
| `pubmedRequestTimeoutMs` | 是 | 单次 PubMed 请求的协作式超时 |
| `pubmedMaxRetries` | 否 | 临时失败后的自动重试次数；默认 1，且上限为 1 |
| `pubmedMaxArticles` | 是 | 一次核验读取的文章数；与 `pubmedMaxResponseChars` 成对约束——完整 efetch 响应体必须落在该上限内，且单条文章记录可超过 20 万字符，调高文章数前必须先调高响应上限 |
| `pubmedMaxTitleChars`、`pubmedMaxAbstractChars`、`pubmedMaxSourceChars` | 是 | 各字段保留上限 |
| `pubmedMaxResponseChars` | 是 | 单次 PubMed 响应体的字符上限；与 `pubmedMaxArticles` 成对约束，文章数须低到单次 efetch 响应能落在该上限内 |
| `gatewayUrl` | 否 | 远程模式网关基址（`GET {gatewayUrl}/api/gbd/check`）；留空（默认）保持本地工作簿模式。非空时激活跳过本地工作簿与 PubMed 校验，每次运行经网关执行（服务端运行同一 `runFeasibility` 并返回相同的结果 JSON） |
| `gatewayRequestTimeoutMs` | 否 | 远程模式单次网关请求的超时，ms；默认 120000，且须高于网关自身 90 秒的调用预算 |

激活时还会把每个上限与读取器自身执行的上限比对，因此配置无法产出本包自校验会拒绝的载荷。

### 结果状态

| 状态 | 含义 |
|---|---|
| `completed` | 命中工作簿精确条目，且至少读到一篇带摘要的文章 |
| `no_match` | 所配置工作簿中没有该请求的精确条目；这不是关于 GBD 覆盖面的断言 |
| `conditional` | 表格证据成立，但文献核验未完成：仅有标题、仅有计数、或来源不可用 |
| `failed` | 运行以稳定错误码结束；不返回值 |
| `cancelled` | 调用方中止；重试是一次新的调用，带新的调用 id |

### 失败与恢复

每个失败都带稳定错误码：`SOURCE_MISSING`、`SOURCE_OVER_BOUND`、`INVALID_WORKBOOK`、`EMPTY_WORKBOOK`、`INVALID_INPUT`、`MATCH_OVERFLOW`、`PUBMED_UNAVAILABLE`、`PUBMED_RATE_LIMITED`、`PUBMED_SERVER_ERROR`、`PUBMED_INVALID_RESPONSE`、`PUBMED_RESPONSE_OVER_BOUND`、`GATEWAY_ERROR`（远程模式：网关返回非 200 或请求未完成）或 `CANCELLED`。每个 PubMed 步骤最多自动重试一次，且仅限传输失败、超时、HTTP 429 或 HTTP 5xx；拒绝、不可读响应体或超出上限的响应永不重试。激活后被移除的来源会让受影响的调用失败，而不会静默读取别的内容。

客户端读的是 `taoluGbd` 投影键。它折叠本工具名的持久 `tool/call` 与 `tool/result` 事件，按调用 id 关联，并提供最新一次运行与未结算计数。没有结果的调用在会话运行期间呈现为 `running`，会话不再运行后呈现为 `interrupted`；它永远不会被呈现为完成。卸载插件会同时移除工具与投影键。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节——点击展开</summary>

本节说明工具如何读取与核验；可观察行为已在[使用本包](#use-this-package)完整覆盖。

### 设计概念

本包同时承担同一能力的 Service Definition、Provider 与 Consumer 三个角色：一个由部署配置的工作簿、一条经由 `ctx.web` 的 PubMed 通路，以及一个同时消费两者的工具，在本增量中一起演进。通用的研究模块注册表要等到第二个模块需要共享操作时再引入。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、激活校验、工具与投影注册 |
| [`src/workbook.ts`](src/workbook.ts) | 单描述符工作簿读取、行来源、双语标签切分 |
| [`src/match.ts`](src/match.ts) | 对工作簿标签的规范化精确匹配 |
| [`src/pubmed.ts`](src/pubmed.ts) | 检索与文章两步、唯一重试所有者、响应上限 |
| [`src/tool.ts`](src/tool.ts) | 工具 schema、运行结果、面向模型的文本、呈现 |
| [`src/projection.ts`](src/projection.ts) | `taoluGbd` 折叠与 running/interrupted 判定 |
| [`src/result.ts`](src/result.ts) | 持久化信封与失败到状态的映射 |
| [`src/wire.ts`](src/wire.ts) | 协议上限与持久/线边界校验 schema |

### 数据模型

工作簿读取只打开一次配置路径，并让所有判断都基于该描述符：它自身的 stat 提供版本戳与字节上限所校验的大小，读取用的也是同一个描述符。保留的行携带一基工作表行号与有界单元格，因此被丢弃的空行不会重新编号其余行。

### 读取与匹配规则

- 双语标签 `<Chinese>（<Latin>）` 在其前文仅含汉字、后文含拉丁字母的那个左括号处切分，因此子类自带的 `(iNTS)` 留在中文部分，而不会截断拉丁部分。
- 匹配在规范化后要求完全相等：请求文本只有在等于整条标签、某一语言部分或括号内缩写时才命中。部分、前缀与子串相等被排除，因此子类不会继承上位条目。
- PubMed 表达式把请求作为一个限定在标题/摘要的字面短语，并与同样限定字段的 GBD 证据词合取，因此请求文本无法改变检索命中的记录集合。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当包契约不够用时，请阅读以下页面。

- [Web 能力](../../web/web/README.zh.md) —— 本包通过它抓取；本包从不自建 HTTP 客户端。
- [会话投影注册表包](../../session/session-projection/) —— `taoluGbd` 单元注册所依据的注册表。
- [工具注册表](../../core/tools/README.zh.md) —— 把抛出的失败转为持久错误标识的执行管线。
- [包总览](../../README.zh.md) —— 本包所属的分组布局。

-----

<a id="model-experience"></a>
## 模型体验

### 工具 schema

#### 模型看到什么

模型看到生成的 [`taolu_gbd_feasibility` schema](../../../docs/tool-catalog.zh.md#deepseek-aidsh-tool-gbd)：一个工具，唯一必填参数是 `diseaseOrTopic` 字符串，没有其他参数——不存在国家、年份、年龄、性别、指标、SQL、路径或 URL 字段可供填写。其描述说明工具核验什么、以及永不返回什么。结果文本陈述结论、命中的工作簿行及其工作表与行号、PubMed 请求、读到的每篇文章，以及本次阅读的全部限制；同样的事实以校验过的 `meta` 传给客户端，因此客户端无需解析散文。

#### Token 影响

工具 schema 只增加一个属性。结果长度取决于所配置的文章与字段上限，而非工作簿规模；`no_match` 完全不返回文章文本。

#### KV Cache 影响

前缀稳定：本工具不注册系统提示段，因此启用它不会改变与不挂载它的组合相比的提示文本。只有挂载或卸载插件才会改变工具目录。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

这些限制界定了结果所描述的范围以及本包缺席时的行为。

- **所配置工作簿只分类疾病与危险因素** —— 它不含国家、年份、年龄、性别、发病、死亡或 DALY 维度，因此任何运行都无法报告其中任一。
- **`no_match` 是关于本工作簿的断言** —— 表中仍可能存在不同拼写、译名，或更宽/更窄的条目，结果对此明确说明。
- **PubMed 核验有界且如实标注范围** —— 仅标题、仅有计数或来源不可用都会得到带原因的 `conditional`，绝不声称完成了文献核验。
- **未结算的调用不等于完成的调用** —— 结果从未落地的调用在不再运行的会话中呈现为 `interrupted`；只有持久结果才结算一次运行。
- **仅在所需服务被组合处挂载** —— 缺少 `tools`、`web` 与 `sessionProjections` 时，fiber 保持 pending，工具与投影键都不存在。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>面向维护者的工作上下文——点击展开</summary>

无。

</details>

**运行时不变式：** 不发布伴随文件。本包自身的不变式——工作簿读取受其在已打开描述符上校验的字节上限约束、精确匹配判定不会回落到上位条目、唯一重试所有者最多自动重试一次、以及未结算集合只会收缩的投影——由本包的测试断言；投影所依赖的事件关系（`tool/call` 与 `tool/result` 按调用 id 关联）由 `@deepseek-ai/dsh-agent-loop` 拥有并在运行时检查，不在此处。
