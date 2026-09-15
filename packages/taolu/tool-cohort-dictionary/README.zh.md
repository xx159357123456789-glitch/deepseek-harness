---
description: "为组合、配置或调试 taolu_cohort_variable_search 工具及其 taoluCohortDictionary 投影的部署，提供基于配置化 CHARLS 与 CLHLS 变量字典的关键词检索能力。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-cohort-dictionary

[English](README.md) | 中文

## 概述

本包回答一个有界的问题：对给定的关键词，CHARLS 与 CLHLS 两个队列的变量字典收录了哪些变量。模型以一条关键词文本调用 `taolu_cohort_variable_search`；结果携带每个命中变量及其队列与来源行号、两份字典的读取报告（条数、文本编码与 SHA-256），以及随行的许可与证据状态声明。它从不返回个体级或微观数据、效应估计或任何自行产出的证据——变量字典是它读取的唯一来源，且每次结果都明确说明这一点。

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

在需要检索两个队列变量字典的会话中挂载本插件。五个配置项全部必填，因此部署显式声明自己的边界，而不是继承隐藏的默认值。

### 组合

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-cohort-dictionary'
  config:
    dataDir: /srv/taolu/assets/CLHLS-CHARLS
    maxFileBytes: 4194304
    maxRecords: 10000
    maxQueryChars: 200
    maxMatches: 20
```

### 配置

| 字段 | 必填 | 含义 |
|---|---|---|
| `dataDir` | 是 | 存放两份字典的目录，原位读取、绝不复制：`CHARLS.csv`（GBK）与 `CLHLS.xlsx`（首个工作表）。不存在机器或仓库默认值；不可用的目录在激活时失败 |
| `maxFileBytes` | 是 | 读取前对每份字典已打开描述符校验的字节上限 |
| `maxRecords` | 是 | 每份字典保留的变量条数；声明更多条数的字典按上限有界读取，并报告截断 |
| `maxQueryChars` | 是 | 单条关键词文本的字符上限 |
| `maxMatches` | 是 | 一次调用报告的命中数；其余计入 `totalMatches` 并以 `truncated` 标记 |

激活时还会把每个上限与读取器自身执行的上限比对，因此配置无法产出本包自校验会拒绝的载荷。

### 结果状态

| 状态 | 含义 |
|---|---|
| `completed` | 两份字典均已读取，且关键词至少命中一个变量 |
| `no_match` | 两份字典均已读取，关键词无命中；这是关于字典的陈述，绝不断言该变量在现实中不存在 |
| `failed` | 运行以稳定错误码结束；不返回值 |
| `cancelled` | 调用方中止；重试是一次新的调用，带新的调用 id |

无论何种状态，每个成功结果的 `limitations` 都携带同三条声明：CHARLS 许可声明（禁止商业用途与再分发；本产品用于售前，数据所有方已自担风险，REQ-W3-002——这不是法律结论）、CLHLS 证据状态声明（证据矩阵无已登记的 CLHLS 证据，该队列仅有变量字典）、以及字典-only 范围声明（命中说明字典收录；未命中不是存在性断言）。

### 失败与恢复

每个失败都带稳定错误码：`SOURCE_MISSING`、`SOURCE_OVER_BOUND`、`INVALID_SOURCE`、`EMPTY_SOURCE`、`INVALID_INPUT` 或 `CANCELLED`。缺失、超限或格式错误的字典会让受影响的调用以其错误码失败并指名文件；空关键词或超出字符上限的请求在任何文件读取之前即以 `INVALID_INPUT` 失败。激活时校验两份字典，来源不可用的部署在加载时失败。

客户端读的是 `taoluCohortDictionary` 投影键。它折叠本工具名的持久 `tool/call` 与 `tool/result` 事件，按调用 id 关联，并提供最新一次运行与未结算计数。没有结果的调用在会话运行期间呈现为 `running`，会话不再运行后呈现为 `interrupted`；它永远不会被呈现为完成。卸载插件会同时移除工具与投影键。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节——点击展开</summary>

本节说明工具如何读取与检索；可观察行为已在[使用本包](#use-this-package)完整覆盖。

### 设计概念

本包同时承担同一能力的 Service Definition、Provider 与 Consumer 三个角色：一个由部署配置的字典目录，与一个以其为对象的本地检索工具，在本增量中一起演进。该能力是本地离线的：不发任何网络请求、不调用任何模型，因此只注入 `tools` 与 `sessionProjections`。一个包覆盖两个队列——CHARLS 与 CLHLS 字典只是格式不同、契约相同，两者经由同一读取策略、同一身份与声明路径。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、激活校验、工具与投影注册 |
| [`src/dictionary.ts`](src/dictionary.ts) | 单描述符读取、显式 GBK/UTF-8 解码、CSV 与工作表解析、SHA-256 身份 |
| [`src/match.ts`](src/match.ts) | 规范化子串检索，带计数的报告命中上限 |
| [`src/tool.ts`](src/tool.ts) | 工具 schema、运行结果、随行声明、面向模型的文本、呈现 |
| [`src/projection.ts`](src/projection.ts) | `taoluCohortDictionary` 折叠与 running/interrupted 判定 |
| [`src/result.ts`](src/result.ts) | 持久化信封与失败到状态的映射 |
| [`src/wire.ts`](src/wire.ts) | 协议上限与持久/线边界校验 schema |

### 数据模型

每份字典的读取只打开其文件一次，并让所有判断都基于该描述符：它自身的 stat 提供修改时间与字节上限所校验的大小，读取用的也是同一个描述符。读取报告文件的 SHA-256、字节大小、编码与条数；命中携带其队列、来源行号与所属字典的摘要。被丢弃的空行在 `rowNumber` 中留下空档，而不会重新编号其后的行。

### 读取与检索规则

- `CHARLS.csv` 按 GBK 解码；开头的 UTF-8 字节序标记会把解码切到 UTF-8，而按声明编码无法解码的无 BOM 文件报 `INVALID_SOURCE`，而不是被静默读成乱码。
- CSV 解析遵循 RFC-4180 形状：带引号的字段保留其内嵌逗号与成对引号转义，因此源文件自带的引号含义按一个字段解析。
- 检索是对变量名与含义的规范化子串匹配，NFKC 折叠并转小写；命中按 CHARLS 在前报告，各自保持源顺序，被报告上限截掉的数量始终留在 `totalMatches` 与 `truncated` 中。
- 每次调用都读取两份字典，因此两次调用之间被替换的来源会按新字节读取、并按新 SHA-256 报告。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当包契约不够用时，请阅读以下页面。

- [会话投影注册表包](../../session/session-projection/) —— `taoluCohortDictionary` 单元注册所依据的注册表。
- [工具注册表](../../core/tools/README.zh.md) —— 把抛出的失败转为持久错误标识的执行管线。
- [包总览](../../README.zh.md) —— 本包所属的分组布局。

-----

<a id="model-experience"></a>
## 模型体验

### 工具 schema

#### 模型看到什么

模型看到生成的 [`taolu_cohort_variable_search` schema](../../../docs/tool-catalog.zh.md#deepseek-aidsh-tool-cohort-dictionary)：一个工具，唯一必填参数是 `keyword` 字符串，没有其他参数——不存在队列选择器、路径、URL 或 SQL 字段可供填写。其描述说明工具检索什么、永不返回什么，且每条结果文本列出带 `[CHARLS]`/`[CLHLS]` 队列标记的命中、含各文件 SHA-256 的字典读取报告，以及限制中的许可与证据声明，因此模型不会在没有随行告警的情况下读到任何命中。

#### Token 影响

工具 schema 只增加一个属性。结果长度取决于所配置的 `maxMatches` 上限，而非字典规模；`no_match` 完全不返回命中文本。

#### KV Cache 影响

前缀稳定：本工具不注册系统提示段，因此启用它不会改变与不挂载它的组合相比的提示文本。只有挂载或卸载插件才会改变工具目录。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

这些限制界定了结果所描述的范围以及本包缺席时的行为。

- **CHARLS 许可明文禁止商业用途与再分发** —— 本产品用于售前，数据所有方已自担风险（REQ-W3-002），每条结果都重复该声明；平台绝不把它呈现为确定的法律结论。
- **CLHLS 无已登记证据** —— 证据矩阵中没有任何 CLHLS 证据（W0-B），该队列仅贡献变量字典，每条结果都如此声明。
- **`no_match` 是关于字典的陈述** —— 不同的拼写、译名，或这两份字典之外的变量仍可能存在，结果明确说明未命中不是存在性断言。
- **GBK 解码依赖完整 ICU** —— 缺少 GBK 解码表的 Node 构建会让 CHARLS 读取以 `INVALID_SOURCE` 失败，而不是被静默误读。
- **仅在所需服务被组合处挂载** —— 缺少 `tools` 与 `sessionProjections` 时，fiber 保持 pending，工具与投影键都不存在。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>面向维护者的工作上下文——点击展开</summary>

无。

</details>

**运行时不变式：** 不发布伴随文件。本包自身的不变式——字典读取受其在已打开描述符上校验的字节上限约束、命中上限会计数它截掉的部分而不是静默截断、来源行号在被丢弃的空行后保持原值、以及未结算集合只会收缩的投影——由本包的测试断言；投影所依赖的事件关系（`tool/call` 与 `tool/result` 按调用 id 关联）由 `@deepseek-ai/dsh-agent-loop` 拥有并在运行时检查，不在此处。
