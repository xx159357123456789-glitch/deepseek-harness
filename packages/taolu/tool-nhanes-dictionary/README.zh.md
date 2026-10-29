---
description: "面向组合、配置或调试 taolu_nhanes_dictionary_lookup 工具与 taoluNhanesDictionary 投影的部署：按关键词检索部署配置的 NHANES 变量字典。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-nhanes-dictionary

[English](README.md) | 中文

## 摘要

本包回答一个有界问题：部署配置的 NHANES 变量字典为某个关键词收录了哪些变量名。模型以一个关键词字符串调用 `taolu_nhanes_dictionary_lookup`；结果携带每个命中的所属 Category、数据模块、中英文说明与调查人群，字典的实测结构（字段清单、记录数、去重变量数、模块数、文件 SHA-256），以及常驻限制声明。它从不返回个体数据、微观数据或任何效应估计——变量字典是它唯一读取的来源，且每个结果都如此声明。

## 目录

- [使用本包](#使用本包)
- [理解实现](#理解实现)
- [延伸阅读](#延伸阅读)
- [模型体验](#模型体验)
- [已知限制与延后事项](#已知限制与延后事项)
- [开发注记](#开发注记)

-----

<a id="使用本包"></a>
## 使用本包

在需要让会话检索 NHANES 变量字典的位置挂载本插件。五个本地边界均为必填，由部署声明自己的上限，而不是继承隐藏默认值。

### 组合

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-nhanes-dictionary'
  config:
    gatewayUrl: ''            # 留空保持本地模式；填写 taolu 网关基址即网关模式
    dataPath: /srv/taolu/assets/nhanes-variables.json
    maxFileBytes: 10485760
    maxRecords: 20000
    maxQueryChars: 200
    maxMatches: 500
    maxFieldChars: 4096
```

### 配置

| 字段 | 必填 | 含义 |
|---|---|---|
| `gatewayUrl` | 否（默认 `''`） | 提供 `/api/nhanes/search` 的 taolu 网关基址。非空即网关模式：关键词经 HTTP 发送，本地不再加载字典 |
| `gatewayRequestTimeoutMs` | 否（默认 `60000`） | 单次网关模式 HTTP 请求的上限 |
| `dataPath` | 是 | NHANES 变量字典 JSON，原位读取、从不复制。不存在机器或仓库默认值；不可读的文件在激活时失败 |
| `maxFileBytes` | 是 | 读取前对文件检查的字节上限 |
| `maxRecords` | 是 | 字典不得超过的记录上限 |
| `maxQueryChars` | 是 | 单个关键词字符串的字符上限 |
| `maxMatches` | 是 | 单次调用报告的命中行数；其余计入 `matchCount` 并以 `matchesTruncated` 标记 |
| `maxFieldChars` | 是 | 单个命中行单个字段保留的字符数；被截断的字段在 `truncatedFields` 中点名 |

激活时还会对照 wire 校验执行的 ceiling 逐项检查各边界，因此配置不可能产生包自身校验会拒绝的载荷。

### 结果状态

| 状态 | 含义 |
|---|---|
| `completed` | 字典已读取且关键词命中至少一个变量名（上游信封词汇中的 `matched`） |
| `no_match` | 字典已读取且关键词无命中；这是关于该字典的陈述，绝不表示该变量不存在 |
| `failed` | 本次运行以稳定错误码结算；不返回值 |
| `cancelled` | 调用方中止；重试是一次新的调用、新的 call id |

每个成功结果无论状态都携带上游信封依据实测结构推导的常驻限制：字典不含调查周期、年份、数据集文件名或 CDC URL，因此 `matchCount` 只是变量名的子串计数，绝不构成 NHANES 数据可用性的证据。

### 失败与恢复

每个失败都携带稳定错误码：`SOURCE_MISSING`、`SOURCE_OVER_BOUND`、`SOURCE_OVER_RECORDS`、`EMPTY_DICTIONARY`、`INVALID_DICTIONARY`、`INVALID_INPUT`、`GATEWAY_ERROR`、`CANCELLED`。字典缺失、超限、超记录数、为空或格式错误时，受影响的调用以对应错误码失败；请求为空或超字符上限时在任何文件读取之前以 `INVALID_INPUT` 失败。激活时对配置文件做 stat 检查，因此来源不可用的部署在加载时失败。

客户端视图是 `taoluNhanesDictionary` 投影键。它折叠本工具名的持久 `tool/call` 与 `tool/result` 事件，按 call id 关联，输出最近一次运行与待结算计数。无结果的调用在会话运行中呈现为 `running`，会话停止后呈现为 `interrupted`；绝不呈现为已完成。卸载插件同时移除工具与该键。

-----

<a id="理解实现"></a>
## 理解实现

<details>
<summary>实现内部——点击展开</summary>

本节解释工具如何读取与检索；可观察行为已在[使用本包](#使用本包)完整覆盖。

### 设计概念

本包持有一个能力的 Service Definition、Provider 与 Consumer 三重角色，因为一个部署配置的字典文件与其上的一个有界检索工具共同演进。字典读取、匹配与信封组装属于 `@deepseek-ai/dsh-nhanes-dictionary`；本包增加 cordis 注册、网关模式 HTTP 客户端、持久信封与投影。该能力不调用模型；网关模式下唯一的网络请求就是对 `/api/nhanes/search` 的一次调用。

### 源码地图

| 文件 | 角色 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、激活检查、工具与投影注册 |
| [`src/tool.ts`](src/tool.ts) | 工具 schema、运行结果、网关客户端、模型可见文本、展示 |
| [`src/projection.ts`](src/projection.ts) | `taoluNhanesDictionary` 折叠与 running/interrupted 判读 |
| [`src/result.ts`](src/result.ts) | 持久信封与失败到状态的映射 |
| [`src/wire.ts`](src/wire.ts) | 协议边界与持久/wire 校验 schema |
| [`src/config.ts`](src/config.ts) | 配置 schema、网关模式判定、边界复查 |
| [`src/constants.ts`](src/constants.ts) | 工具名与信封版本，镜像上游标识 |

### 数据模型

本地模式委托上游 `lookupNhanesVariables`：每次调用完整读取文件（被替换的字典按新字节与新 SHA-256 读取）、执行字节与记录边界、要求恰好七个已知字段、并按 `maxFieldChars` 限定每个命中字段。网关模式对 `GET {gatewayUrl}/api/nhanes/search?q=` 发出一次编码关键词的请求；200 响应体即同一上游信封，其余一律为稳定 `GATEWAY_ERROR`。两条路径只做一次信封转换：上游 `matched` 读作 `completed`，结论在此组合，常驻限制原样写入 `tool/result.meta`。

</details>

-----

<a id="延伸阅读"></a>
## 延伸阅读

当包的契约不够时阅读这些页面。

- [NHANES 字典包](../nhanes-dictionary/README.zh.md) —— 本工具组合的上游读取器、匹配器与常驻限制。
- [会话投影注册表包](../../session/session-projection/) —— `taoluNhanesDictionary` 单元注册的目标注册表。
- [工具注册表](../../core/tools/README.md) —— 把抛出的失败转为持久错误标识的执行管线。
- [包地图](../../README.md) —— 本包所属的分组布局。

-----

<a id="模型体验"></a>
## 模型体验

### 工具 schema

#### 模型看到什么

模型看到 `taolu_nhanes_dictionary_lookup` schema：只有一个必填 `keyword` 字符串参数的工具。其描述声明本工具只检索变量字典、从不返回个体数据、微观数据或效应估计；每个结果文本都以模块标记列出命中、带文件 SHA-256 的字典读取报告、以及常驻限制，模型不会在缺少这些告诫的情况下读取命中。

#### Token 影响

工具 schema 增加一个属性。结果长度跟随配置的 `maxMatches` 边界而非字典规模，`no_match` 不返回任何命中文本。

#### KV Cache 影响

前缀稳定：本工具不注册系统提示段，启用它不会相对省略它的组合改变提示文本。只有挂载/卸载插件才改变工具目录。

## 已知限制与延后事项

<a id="已知限制与延后事项"></a>

这些限制定义了结果描述什么、以及包何时不存在。

- **`matchCount` 是变量名的子串计数** —— 字典不含调查周期、年份、数据集文件名或 CDC URL，本工具的任何结果都不构成 NHANES 数据可用性的证据；每个结果都如此声明。
- **`no_match` 是关于字典的陈述** —— 换一种拼写或字典之外的变量仍可能存在，结果声明未命中不是存在性结论。
- **只检索变量名字段** —— 匹配从不触及 Category、模块或描述字段；该规则属于上游包，且每个结果都重复它。
- **网关模式信任网关信封** —— 200 响应体被读作上游 lookup JSON，仅校验其 `tool`/`metaVersion` 标识，因此返回"版本相同但内容陈旧"信封的网关在此不可分辨。
- **仅在服务已组合处挂载** —— 缺少 `tools` 与 `sessionProjections` 时 fiber 保持 pending，工具与键都不存在。

<a id="开发注记"></a>
### 开发注记

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>

**运行时不变量：** 未发布 companion。本包自身的不变量——激活时按字节上限检查的字典读取、计数而非静默截断的命中边界、点名被截断字段的逐字段边界、以及只收缩的投影待结算集合——由本包测试断言；投影依赖的事件关系（按 call id 关联的 `tool/call` 与 `tool/result`）由 `@deepseek-ai/dsh-agent-loop` 拥有并运行时检查，不在此处。
