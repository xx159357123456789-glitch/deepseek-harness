---
description: "为组合、配置或调试三个 taolu_literature_* 工具及其 taoluLit 投影的部署，提供 PubMed 文献计量学可行性判断。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-literature

[English](README.md) | 中文

## 概述

本包度量疾病或研究主题的 PubMed 文献量及文献计量覆盖情况。可选的 `taolu_literature_decompose_topic` 起草词槽与 `AND`/`OR`/`NOT` 关系；`taolu_literature_expand_plan` 根据模型逐槽英文提案和用户结构拼出检索式；`taolu_literature_execute_query` 原样度量调用方提交的表达式。结果携带可复跑的检索式、文献量、重复性初判、候选文献、相似选题及基于实测计数的结论。本包既不读取全文，也不读取引用次数。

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

在制定方案前需要判断选题文献基础的会话中挂载本插件。所有上限均为必填，因此部署显式声明自己的边界，而不是继承隐藏的默认值。

### 组合

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-literature'
  config:
    pubmedApiKey: !!js process.env.NCBI_API_KEY ?? ''
    pubmedRequestTimeoutMs: 15000
    pubmedMaxTopArticles: 10
    pubmedMaxSimilarTopics: 3
    pubmedMaxTitleChars: 512
    pubmedMaxSourceChars: 256
    pubmedMaxResponseChars: 524288
    maxQueryChars: 300
```

### 配置

| 字段 | 必填 | 含义 |
|---|---|---|
| `pubmedBaseUrl` | 否 | E-utilities 基址；默认 NCBI 端点 |
| `pubmedApiKey` | 否 | 可选的 NCBI API key。它只提高请求速率上限，且永不落库：检索式、locator、元数据字段与消息中都不出现它，面向模型的文本会说明本次运行所用的速率模式 |
| `pubmedRequestTimeoutMs` | 是 | 单次 PubMed 请求的协作式超时 |
| `pubmedMaxRetries` | 否 | 临时失败后的自动重试次数；默认 1，且上限为 1 |
| `pubmedMaxTopArticles` | 是 | 一次运行读取的候选文献数；上限 10，即契约的文献上限 |
| `pubmedMaxSimilarTopics` | 是 | 一次运行度量的相似选题数；上限 3 |
| `pubmedMaxTitleChars`、`pubmedMaxSourceChars` | 是 | 单条候选文献各字段的保留上限 |
| `pubmedMaxResponseChars` | 是 | 单次 PubMed 响应体的字符上限 |
| `maxQueryChars` | 是 | 一次拆词调用所携带主题的字符上限；上限 300 |

激活时还会把每个上限与读取器及持久 schema 自身执行的上限比对，因此配置无法产出本包自校验会拒绝的载荷。

### 三个步骤

布尔结构由用户掌权：模型起草并 relay。Web 面板只在用户确认 Query box 后请求度量；执行工具本身接受直接调用方，没有持久审批令牌。

| 步骤 | 工具 | 做什么 | 绝不做什么 |
|---|---|---|---|
| 拆词 | `taolu_literature_decompose_topic` | 校验主题、词槽，以及恰好比词槽少一个的关系；trim 后记录草案 | 检索任何来源，或从措辞推断关系 |
| 扩展 | `taolu_literature_expand_plan` | 把确认过的结构逐词槽解析成英文主题词，应用 `omit`，并拼出检索式 | 改写结构、改关系、删词槽，或检索 |
| 执行 | `taolu_literature_execute_query` | 度量调用方提交的检索式，并在其上跑文献计量管线 | 改写或重新规划检索式 |

### 结果状态

| 状态 | 含义 |
|---|---|
| `completed` | 文献量已实测，且重复性初判已定：文献量未超过触发阈值，或文献计量检索式已被度量 |
| `no_results` | PubMed 对该检索式没有任何命中；这只说明该来源在该检索式下无命中 |
| `conditional` | 文献量已实测，但重复性初判未定 |
| `failed` | 运行以稳定错误码结束；不返回值 |
| `cancelled` | 调用方中止；重试是一次新的调用，带新的调用 id |

### 起草步骤的拒绝

拆词与扩展工具不做任何纠正：破坏其规则的入参会被稳定错误码挡下并指名被破坏的规则，由模型重发改正后的入参。这些错误码是 `INVALID_TOPIC`、`TERMS_OUT_OF_BOUNDS`、`TERM_TOO_LONG`、`EMPTY_TERM_SLOT`、`DUPLICATE_TERM_SLOT`、`RELATIONS_LENGTH_MISMATCH` 与 `EMPTY_TERM_GROUP`；最后一个还会指名被清空的词槽。关系词表本身由工具注册表在函数体运行前执行，报告为 `INVALID_ARGS`。

### 失败与恢复

每个 PubMed 失败都带稳定错误码：`INVALID_INPUT`、`PUBMED_UNAVAILABLE`、`PUBMED_RATE_LIMITED`、`PUBMED_SERVER_ERROR`、`PUBMED_INVALID_RESPONSE`、`PUBMED_RESPONSE_OVER_BOUND` 或 `CANCELLED`。这些错误码由 `HarnessError` 承载，因此工具注册表会把它们附加到结果上，agent loop 会把它们写入持久 `tool/result` 事件；投影在那里读取它们，以区分取消与失败。每个 PubMed 步骤最多自动重试一次，且仅限传输失败、超时、HTTP 429 或 HTTP 5xx；拒绝、不可读响应体或超出上限的响应永不重试。

客户端读的是 `taoluLit` 投影键。它折叠三个工具名的持久 `tool/call` 与 `tool/result` 事件，并逐步提供一个分段——已记录的草案、扩展计划与实测运行——外加未结算计数；每次调用的入参都从承载它的那个事件读回，因此它提供的一切都不需要第二个状态源。没有结果的调用在会话运行期间呈现为 `running`，会话不再运行后呈现为 `interrupted`；它永远不会被呈现为完成。拆分之前写入的会话携带历史工具名 `taolu_literature_feasibility`，其调用仍会折叠进运行分段，并保留当初写入的每个字段。卸载插件会移除这三个工具与投影键。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节——点击展开</summary>

本节说明工具如何读取与判断；可观察行为已在[使用本包](#use-this-package)完整覆盖。

### 设计概念

本包同时承担同一能力的 Service Definition、Provider 与 Consumer 三个角色：一条经由 `ctx.web` 的 PubMed 通路、一套产品规则，以及同时消费两者的三个工具，在本增量中一起演进。通用的研究模块注册表要等到第二个模块需要共享操作时再引入。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、激活校验、工具与投影注册 |
| [`src/analyze.ts`](src/analyze.ts) | 草案规范化、策展解析、`omit`、检索式拼装、候选种子、覆盖判定 |
| [`src/pubmed.ts`](src/pubmed.ts) | 检索与摘要两步、唯一重试所有者、响应上限 |
| [`src/doi-verify.ts`](src/doi-verify.ts) | DOI 核验与 CrossRef 引文查找助手，移植自 Open-Science literature-review kernel |
| [`src/tool.ts`](src/tool.ts) | 三个工具的 schema、运行结果、面向模型的文本、呈现 |
| [`src/projection.ts`](src/projection.ts) | `taoluLit` 三分段折叠与 running/interrupted 判定 |
| [`src/result.ts`](src/result.ts) | 持久化信封与失败到状态的映射 |
| [`src/wire.ts`](src/wire.ts) | 协议上限与持久/线边界校验 schema |
| [`src/constants.ts`](src/constants.ts) | 产品规则：工具名、拒绝码、文献计量术语、阈值、策展主题表 |

### 数据模型

所有请求都经 `ctx.web.fetch`；不存在第二个 HTTP 客户端。仅取计数的检索不请求标识，文献计量检索在同一个响应中既取计数也取至多 `pubmedMaxTopArticles` 个标识，随后一次摘要请求把这些标识变成候选文献。每个待度量主题各自一次 `esearch`，且逐个发出，使未认证部署始终处于来源的请求速率之内。

### 产品规则

- 拆词步骤不从拿到的词里推断任何东西：它 trim 主题与每个词槽，并对空白或重复的词槽报错而不是丢弃它——关系数组是位置性的，丢掉一个词槽会静默重配调用方从未配对过的运算符。`relations` 必须恰好比 `terms` 少一个。
- 扩展步骤先使用当前模型为用户确认过的结构逐槽提供的英文提案；只有没有可用英文提案时，既有策展词条才为该槽兜底。模型须保留复合词的全部核心概念，避免宽泛或无关术语，但其提案不是独立核验过的医学词，用户要在检索前审阅。含汉字的词永远不可检索，会从该词槽的扩展词中剔除；最终没有可用英文术语的词槽被标为 `unresolved`，此时计划**完全不携带检索式**——把该词槽排除在外的检索式会陈述一个用户从未确认的布尔结构。
- `omit` 只在词槽内部移除扩展词。条目会 trim 并按精确、大小写敏感的方式匹配，重复条目折叠，词槽与运算符的数量和顺序永不改变。没有匹配到任何扩展词的条目会以 `unmatchedOmit` 回报而不是被吞掉；丢光全部扩展词的词槽会被 `EMPTY_TERM_GROUP` 拒绝并指名该词槽，而不是变成一个空合取项。
- 检索式给每个词加引号并限定字段（`"term"[Title/Abstract]`），把同一词槽的扩展词以 `OR` 连接并包成一组，再按用户确认的关系严格左结合拼接，因此三个词槽两个关系得到 `((G1 op1 G2) op2 G3)`。`A OR (B AND C)` 这类右嵌分组无法表达；用户会在 Query box 手写这种检索式，由执行步骤原样度量。
- 文献量检索式就是被确认的那条检索式本身。重复性初判把它与九个固定文献计量术语合取，它实际度量的是**该主题自身的文献计量占比**：文献量检索式返回的记录中，同时被文献计量合取命中的那部分所占的比例。因此被比较对象已经位移——归档规则比较的是两个主题的体量（比值窗口加两个覆盖率），而此处读的是一个主题自身的占比——归档比值窗口的 1.3 上界在本位置不可达（文献量检索式的合取不可能比该检索式本身命中更多记录），故删除，而不是作为死上界保留。占比不低于 0.7 判为明确覆盖，不低于 0.3 判为可能覆盖。`clear_coverage` 表示该主题记录中有较高占比是文献计量类研究，**不**是重复的确认。
- 300 条的文献量阈值是归档的产品规则：高于它时运行读取候选文献并度量相似选题，等于或低于它时文献量本身就是答案。该阈值、九个术语、策展表以及两个占比界限都属于产品规则而非部署选项，因此是部署无法改动的代码常量。
- 候选种子仅来自候选文献的标题：归档读取器还会读取每篇文章的 PubMed 关键词，而本能力不读取任何关键词字段。若某个种子本身是、或包含文献计量词或通用研究词，则被剔除，因此种子列表不会复述检索式本身。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当包契约不够用时，请阅读以下页面。

- [Web 能力](../../web/web/README.zh.md) —— 本包通过它抓取；本包从不自建 HTTP 客户端。
- [会话投影注册表包](../../session/session-projection/) —— `taoluLit` 单元注册所依据的注册表。
- [工具注册表](../../core/tools/README.zh.md) —— 把抛出的失败转为持久错误标识的执行管线。
- [包总览](../../README.zh.md) —— 本包所属的分组布局。

-----

<a id="model-experience"></a>
## 模型体验

### 工具 schema

#### 模型看到什么

模型看到[工具目录](../../../docs/tool-catalog.zh.md#deepseek-aidsh-tool-literature)中生成的三个 schema：拆词工具取一个主题、1 到 8 个词槽，以及恰好比词槽少一个的运算符；扩展工具取同一结构，外加逐词槽提案与可选的 `omit` 列表；执行工具取一个主题、确认过的检索式与可选的种子词。每个描述都陈述模型自己的职责——起草并 relay 结构、绝不自行推导运算符、只在用户确认后调用执行工具——它产出的草案与计划都陈述左结合括号化规则，以及右嵌分组在 Query box 的手改出口。执行结果文本陈述结论、方案人员可复跑的检索式与请求、来源及其出版日期范围与检索时间、实测文献量、覆盖判定、每条候选文献、每个相似选题、本次运行所用的速率模式，以及全部限制；同样的事实以校验过的 `meta` 传给客户端，因此客户端无需解析散文。

#### Token 影响

三个 schema 合计增加一个主题字符串、两个数组与一个可选数组。拆词或扩展的结果只携带结构或解析出的术语，因此两者都不把 token 花在度量上。运行结果的长度取决于所配置的文献、选题与字段上限，而非来源规模；未读取候选文献的运行完全不返回文献文本。

#### KV Cache 影响

前缀稳定：本插件不注册系统提示段，因此启用它不会改变与不挂载它的组合相比的提示文本。只有挂载或卸载插件才会改变工具目录。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

这些限制界定了结果所描述的范围以及本包不做的事。

- **计数不是关于重复的裁决** —— 每个结果都携带「文献量或数量接近不构成重复的充分证据」这一限制，结论会陈述它所依据的两个计数。
- **`no_results` 是关于本来源与本检索式的断言** —— 它绝不声称现实中不存在此类研究，结果对此明确说明。
- **重复性初判读取的是一个主题的占比** —— 即该主题自身记录中被文献计量合取同时命中的比例；该占比是风险提示，而非「重复/不重复」的判定。明确覆盖表示该主题记录中有较高占比是文献计量类研究，不代表该主题已被重复。
- **括号化规则是左结合且无法拓宽** —— `A OR (B AND C)` 在草案结构里没有任何表示，这类请求只能在 Query box 手写并原样度量。该规则写在工具描述里，也就是模型读到它的地方。
- **未解析的词槽会让计划不携带检索式** —— 当模型没有提供可用英文提案、既有策展词条也无法兜底时，计划报告该词槽、它的 `unresolved` 判定与 `null` 检索式。中文原文不会发给 PubMed，词槽也不会被静默丢弃；用户可以修正词槽，或在确认前手写完整检索式。
- **`conditional` 结果说明它停在哪里** —— 低于阈值的运行说明初判从未发出；已发出但未取得结果的运行单独说明后者：两种事实永不共用一句话。两者都报告 `indeterminate`，并附一条说明该计数未被度量的限制。相似选题步骤没有种子词作用域的运行，会以 `TRANSLATION_UNAVAILABLE` 与「该步未执行」如实报告，而不是作为关于该主题的发现。
- **已声明的妥协：未度量的计数报告为 `0`** —— `duplicateCheck.totalResults` 冻结为 `number`，因此从未执行初判的运行（主题等于或低于阈值）或从未收到答复的运行在此处报告 `0`，随附的限制会说明属于哪一种。若修订契约，应表达为 `number | null` 或增加 `performed` 标志。
- **已声明的妥协：无标题的候选文献使用占位标题** —— 来源未给出候选文献标题时，记录使用 `PubMed article <pmid>`；该文本不是来源发布的标题，且会进入持久 `tool/result.meta` 载荷。
- **工具内部不额外调用模型** —— 本包从不调用 `ctx.llm`；会话模型逐槽提交英文提案，既有策展词条可为缺失提案兜底。提案同义词及 MeSH 名称没有经过独立核验；没有可用英文术语的词槽被标为未解析，不会悄悄缩小检索式。
- **未结算的调用不等于完成的调用** —— 结果从未落地的调用在不再运行的会话中呈现为 `interrupted`；只有持久结果才结算一次运行。
- **仅在所需服务被组合处挂载** —— 缺少 `tools`、`web` 与 `sessionProjections` 时，fiber 保持 pending，工具与投影键都不存在。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>面向维护者的工作上下文——点击展开</summary>

本包是把归档的 taolu 文献提供者（`taolu-integrations/src/literature-provider.ts` 与 `taolu-business/src/literature.ts`）迁移为本仓库的工具包形态。规则原样沿用；与归档实现之间有四处刻意差异。第一，归档读取器经 `efetch` 读取文章摘要与关键词，而本契约两者都不携带，因此由摘要步骤取代 `efetch`，候选种子仅来自标题。第二，归档读取器的疾病译名来自本仓库并不包含的 presales-runtime 知识库，因此 [`src/constants.ts`](src/constants.ts) 改为持有显式的策展表。第三，归档的顶层检查最多只报告 `possible_coverage`，而其逐候选结果可以报告 `clear_coverage`：此处冻结的 `duplicateCheck.evidenceLevel` 承载全部四个取值，且它读取的量是该主题自身的文献计量占比，而不是归档的逐候选「两主题体量比」。第四，归档提供者自行从请求推导检索式，而本能力改为度量用户确认过的那条检索式，这正是拆词、扩展、执行三步成为三个工具而不是一个工具的原因。

</details>

**运行时不变式：** 不发布伴随文件。本包自身的不变式——唯一重试所有者最多自动重试一次、关系数组永远与其词槽配对、`omit` 永不改变词槽数量、检索式只从确认过的结构拼装一次、以及未结算集合只会收缩的投影——由本包的测试断言；投影所依赖的事件关系（`tool/call` 与 `tool/result` 按调用 id 关联）由 `@deepseek-ai/dsh-agent-loop` 拥有并在运行时检查，不在此处。
