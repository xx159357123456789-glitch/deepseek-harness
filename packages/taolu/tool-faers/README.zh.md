---
description: "面向组合或配置 taolu_faers_signal_precheck 的部署，提供基于部署自有 FAERS PostgreSQL 数据源的不良反应报告计数信号预检工具。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-faers

[English](README.md) | 中文

## 概述

本包把某个部署的 FAERS PostgreSQL 数据源以单一工具 `taolu_faers_signal_precheck` 暴露给模型：对药品、适应症或首选术语关键词做预检，报告不良反应报告计数——药品名匹配到的不同报告数，以及不良反应、适应症或药品各维度报告数最多的条目。数据库访问全程参数化；连不上的数据源以失败结算而不是报告零条；每条读法都声明：报告数不等于发生率，也不构成因果关系的证据。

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

在需要预检 FAERS 报告计数的会话中挂载本插件。所有上限均为必填，部署显式声明自己注入的凭据前缀，因此缺失变量会显式失败，而不会静默改查相邻数据库。

### 组合

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-faers'
  config:
    connectionEnvPrefix: FAERS_PG
    maxRows: 200
    maxQueryChars: 500
    requestTimeoutMs: 30000
```

### 配置

| 字段 | 必填 | 含义 |
|---|---|---|
| `connectionEnvPrefix` | 是 | 承载 FAERS PostgreSQL 凭据的五个环境变量的前缀：`HOST`、`PORT`、`USER`、`PASSWORD`、`DATABASE`。只读这五个变量——没有默认主机、没有默认端口、也不回落到任何其他前缀 |
| `maxRows` | 是 | 单个分面查询可返回的行数上限，由绑定的 `LIMIT` 在服务端强制，封顶 50——即 wire 的单分面族上界，更宽的上限会让读数被记录校验拒绝 |
| `maxQueryChars` | 是 | 单个搜索关键词的字符上限，封顶 500——上游关键词上限 |
| `requestTimeoutMs` | 是 | 一次调用的协作超时，覆盖连接、认证与全部查询，封顶 300000 毫秒——按真实 FAERS 来源实测，常见药名的一次 drug 模式调用约需 100 秒 |
| `gatewayUrl` | 否 | 空（默认）为本地模式直连部署的 PostgreSQL；非空则把每次调用转为 `POST {gatewayUrl}/api/faers/search`（JSON 体携带 `{ mode, query, filters? }`），不读本地凭据 |
| `gatewayRequestTimeoutMs` | 否 | remote 模式下一次网关请求的协作超时；默认 60000 毫秒——慢速的带筛选读取要把它调到 `requestTimeoutMs` 之上 |

### 工具

| 工具 | 模式 | 返回 |
|---|---|---|
| `taolu_faers_signal_precheck` | `drug` | 药品名匹配到的不同报告数，以及不良反应按首选术语与系统器官分类两组报告中数最多的条目。接受可选 `filters` 收窄计数人群：`sex`（`Female`/`Male`）、`ageMin`/`ageMax`（0–120）、`years`、`countries`、`routes`、`doseForms`（大小写不敏感的列表）与 `indication`（对该药适应症术语的子串关键词）。其他模式携带 filters 会以 `INVALID_INPUT` 拒绝 |
| `taolu_faers_signal_precheck` | `disease` | 匹配关键词的适应症及其报告数 |
| `taolu_faers_signal_precheck` | `reaction` | 报告携带该首选术语的药品及其报告数 |

### 失败与恢复

每个失败都带稳定错误码。`CONFIGURATION` 在任何套接字打开之前指名缺失的凭据变量。`SOURCE_UNAVAILABLE` 覆盖端点不可达、认证被拒、服务端报错或读取中途断连——携带该码的调用不产生任何记录。`INVALID_RESULT` 表示读法超出本包校验的形状。`INVALID_INPUT` 拒绝空白或超长关键词。`TIMEOUT` 结算超时的调用。

三种结算状态在设计上可区分：`SOURCE_UNAVAILABLE`（没有读法——数据源无法触达）、`no_match`（数据源已触达、查询成功但没有匹配）与 `completed`（有数据返回）。上游审计曾发现本工具的一个版本把连接失败报告成成功的零条结果；该形态在这里结构上不可能出现。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

本节说明一次调用如何触达数据库；可观察行为已在[使用本包](#use-this-package)中完整覆盖。

### 设计思路

本包把上游 `taolu-business` 的 FAERS 纯逻辑——药物匹配与报告探索校验——适配为一个由本包拥有数据库访问的工具。它不拥有的是数据：`faers_raw` 各表留在部署自己的 PostgreSQL 中，任何数据文件都不进入本仓库。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、激活校验、工具注册 |
| [`src/config.ts`](src/config.ts) | 全必填上限及其天花板，激活时校验 |
| [`src/env.ts`](src/env.ts) | 唯一的凭据读取：配置前缀下的五个变量，无任何回落 |
| [`src/sql.ts`](src/sql.ts) | 参数化语句计划：文本静态，关键词字节只进绑定值 |
| [`src/postgres-client.ts`](src/postgres-client.ts) | 零依赖 wire 协议客户端：启动、cleartext/MD5/SCRAM-SHA-256 认证、扩展查询协议 |
| [`src/faers-drug-search.ts`](src/faers-drug-search.ts) | 适配的药物搜索校验：源快照、关键词、时间戳 |
| [`src/faers-report-exploration.ts`](src/faers-report-exploration.ts) | 适配的探索校验：分面桶与报告数 |
| [`src/tool.ts`](src/tool.ts) | 工具 schema、运行形态、模型可见文本、呈现 |
| [`src/projection.ts`](src/projection.ts) | 客户端读取的 `taoluFaers` 会话投影单元 |
| [`src/wire.ts`](src/wire.ts) | 协议边界、持久记录 schema 与投影 schema |
| [`src/errors.ts`](src/errors.ts) | 稳定失败码 |

### 数据访问规则

- 语句是编译期常量；每个由关键词派生的字节都作为绑定值经扩展查询协议传输，LIKE 通配符同样在绑定值里，且关键词自身的 `%`、`_` 与 `\` 均已转义。带筛选的 drug 模式语句遵守同一规则：每个筛选谓词都以其参数非 NULL 为闸门（`$n IS NULL OR …`），数组筛选作为一个绑定的 JSON 文档在服务端展开，`null` 绑定以长度 −1 编码——任何值都不会进入语句文本。
- 凭据环境只通过配置前缀读取。错误消息只给变量名与服务端 SQLSTATE，绝不给变量值；若服务端消息回显口令，客户端会将其脱敏。
- 结算记录在发布任何字段之前校验每一条读法——快照形状、分面上限、标签唯一性、非负报告数。
- 每条结算结论与限制块都声明：FAERS 报告数不等于发生率，也不构成因果关系的证据。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当本包契约不够用时，可读以下页面。

- [PubMed 文献计量可行性工具](../tool-literature/README.zh.md) — 本组的姊妹预检工具。
- [方案答疑工具](../tool-qa/README.zh.md) — 本包运行形态所遵循的姊妹适配层。
- [工具注册表](../../core/tools/README.zh.md) — 把抛出的失败转成持久错误身份的执行流水线。
- [新增一个工具](../../../docs/cookbook/adding-a-tool.zh.md) — 本包遵循的工具包约定。
- [包地图](../../README.zh.md) — 本包所属的分组布局。

-----

<a id="model-experience"></a>
## 模型体验

### 工具面

#### 模型看到什么

模型看到一个工具 `taolu_faers_signal_precheck`，带两个必填参数：`mode`（`drug`、`disease` 或 `reaction`）与 `query`（关键词，不超过配置的字符上限）。每条结果文本给出结论及其报告数声明、来源定位与服务端版本、检索时间、drug 模式下的匹配报告数、非空分面家族及其逐条计数，以及限制行；同一批事实以已校验的 `meta` 随持久结果携带，因此没有客户端需要解析散文。该记录正是右栏 FAERS 页面经 `taoluFaers` 投影键折叠的值：`no_match` 保持为独立于失败的结算，而无法连通的来源结算为失败，而不是零行读数。

#### Token 影响

一条结果在每个分面家族最多携带 `maxRows` 个条目、最多四个家族，其长度取决于配置上限而非数据库规模；失败的调用只贡献一行带稳定码的错误，`no_match` 结果无论数据库多大都很短。

#### KV Cache 影响

前缀稳定：插件不注册系统提示段落，因此启用它相对于省略它的组合不会改变提示文本。只有挂载或卸载插件会改变工具目录。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

这些限制界定了结果描述的范围，以及本包不拥有的部分。

- **仅明文连接** — wire 客户端不做 TLS 握手；仅接受 TLS 的部署以 `SOURCE_UNAVAILABLE` 失败。凭据留在部署自己的网络内，但对任何能观测该网络的存在可见。
- **仅支持 SCRAM-SHA-256、MD5 与明文认证** — 要求其他 SASL 机制（或 GSS/SSPI）的服务端会使调用失败；SCRAM 迭代次数超过 65536 会被作为拒绝服务上界拒绝。
- **一个关键词一种模式** — 上游分析工作台的过滤探索（年龄、性别、国家、年份、给药途径与剂型细化）未移植；预检接受一个关键词并报告分面领先条目。
- **`faers_raw` 模式是部署自己的契约** — 语句点名 `faers_raw.drug`、`faers_raw.reac`、`faers_raw.indi` 与 `faers_raw.meddra_pt2soc`；布局不同的数据源会让受影响调用以 `SOURCE_UNAVAILABLE` 失败。
- **只投影最近一次调用** — `taoluFaers` 键只折叠一个 `latest` 运行，页面读到的是最近一次调用，对更早的调用不作陈述；要做历史视图需要投影增加字段。
- **仅在其服务被组合处挂载** — 缺少 `tools` 与 `sessionProjections` 时该 fiber 保持 pending，工具与投影键都不存在。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>供维护者参考的工作上下文 — 点击展开</summary>

wire 客户端由本包测试内的脚本化回环服务器覆盖，包括服务端 SCRAM 校验；测试套件不接触任何真实 FAERS 部署。

</details>
