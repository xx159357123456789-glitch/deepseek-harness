---
description: "面向组合、配置或调试 taolu_mimic_cohort_feasibility 工具的部署，提供只读 MIMIC-IV 队列可行性预检：单调漏斗计数、字段可用性与知识库 SHA-256 来源快照。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-mimic

[English](README.md) | 中文

## 概述

本包回答一个有边界的售前问题：给定的人群定义在部署配置的 MIMIC-IV 来源上是否还剩足够的受试者。模型以一份人群定义调用 `taolu_mimic_cohort_feasibility`；本次运行打开一个只读事务，先探测定义所依赖的字段，随后执行一条参数化聚合语句，其逐步骤计数构成单调漏斗。结果携带漏斗、字段可用性，以及本次读取的知识库文件的 SHA-256 来源。它绝不返回患者级数据行；未执行的筛选步骤被报告为未执行——绝不会被报告为「剔除 0 人的成功」。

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

在需要预检 MIMIC 队列可行性的会话中挂载本插件。所有字段均必填：部署显式声明自己的来源身份、知识库位置、加密选择与边界，而不是继承隐藏的默认值。

### 组合

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-mimic'
  config:
    connectionEnvPrefix: MIMIC_PG
    sourceId: mimic-local
    sourceLocator: mimic://configured-source
    sourceVersion: MIMIC-IV 3.0
    icdCodesPath: /srv/taolu/assets/mimic/icd_codes.json
    sqlTemplateDir: /srv/taolu/assets/SQL代码
    sslMode: require
    connectTimeoutMs: 5000
    statementTimeoutMs: 30000
    maxConcurrentCalls: 2
    maxIcdCodesBytes: 33554432
    maxIcdDiseaseNames: 256
    maxSqlTemplateFiles: 32
    maxSqlTemplateBytes: 1048576
```

连接本身从不进入配置：调用时本包从进程环境读取 `MIMIC_PG_HOST`、`MIMIC_PG_PORT`、`MIMIC_PG_USER`、`MIMIC_PG_PASSWORD` 与 `MIMIC_PG_DATABASE`（或其它 `connectionEnvPrefix` 下的同名变量）。仓库内不存在任何主机、用户、密码或数据库名；缺失变量以 `CONFIGURATION` 失败并在错误中点名该变量。

### 配置

| 字段 | 必填 | 含义 |
|---|---|---|
| `connectionEnvPrefix` | 是 | 连接读取自的环境变量前缀；须匹配 `^[A-Z][A-Z0-9_]{0,31}$` |
| `sourceId`、`sourceLocator`、`sourceVersion` | 是 | 每条结果都会记录的来源身份 |
| `icdCodesPath` | 是 | ICD 编码清单，调用时原位读取 |
| `sqlTemplateDir` | 是 | SQL 查询模板目录，调用时原位读取 |
| `sslMode` | 是 | `disable`，或 `require`（加密但不校验服务器身份） |
| `connectTimeoutMs` | 是 | 一次连接建立的协作超时，至多 60,000 |
| `statementTimeoutMs` | 是 | 应用于每条语句的服务端语句超时，1,000..300,000 |
| `maxConcurrentCalls` | 是 | 一个已挂载插件并发执行的运行数，至多 4；超限调用以 `SOURCE_UNAVAILABLE` 失败 |
| `maxIcdCodesBytes` | 是 | 配置的 ICD 清单字节上限 |
| `maxIcdDiseaseNames` | 是 | 从 ICD 清单保留的疾病名条数上限 |
| `maxSqlTemplateFiles`、`maxSqlTemplateBytes` | 是 | 一次快照可哈希的模板数量与单文件字节上限 |

激活时还会对照上限复核每个值，因此误填的值在加载时失败，而不是在模型调用中失败。

### 结果状态

| 状态 | 含义 |
|---|---|
| `observed` | 漏斗每一步都已执行；计数单调不增，`finalCount` 为最后一步计数。计数为 0 也是本状态、判定为 `not_met`——是观察结果，不是失败 |
| `incomplete_source` | 显式降级：来源缺少至少一个必需字段，漏斗语句因此从未执行，每一步都报告为 `executed: false`，判定为 `unable_to_determine` |
| `failed` | 运行以稳定错误码结束；不返回任何值 |
| `cancelled` | 调用方中止；重试是一次带新调用 id 的新调用 |

### 失败与恢复

每个失败都带稳定错误码：`CONFIGURATION`、`INVALID_INPUT`、`INVALID_RESULT`、`KNOWLEDGE_BASE_UNAVAILABLE`、`SOURCE_OVER_BOUND`、`SOURCE_UNAVAILABLE`、`TIMEOUT` 或 `CANCELLED`。语句失败以抛错结束，因此失败的筛选步骤绝不会被呈现为漏斗的一步；`TIMEOUT` 标记服务端语句超时（`57014`）。漏斗本身被检查两次——行聚合处与结果窄化处——任何违规（包括计数回升）都是 `INVALID_RESULT`，绝不钳制。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点击展开</summary>

本节说明工具如何读取与计数；可观察行为已全部覆盖于[使用本包](#use-this-package)。

### 设计概念

业务逻辑移植自 taolu 所有者模块（`mimic-cohort-count.ts`、`mimic-cohort-feasibility.ts`、`mimic-baseline.ts`），它们是漏斗语义、可行性阈值、定义哈希与聚合专用基线契约的唯一实现所有者。工作区没有 PostgreSQL 驱动且本包不得新增依赖，因此连接由本包自带的极简协议 3.0 客户端完成：SSL 协商、cleartext/MD5/SCRAM-SHA-256 认证（校验服务器签名）、扩展查询协议——每条语句都参数化，任何值都不拼进语句文本。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、激活检查、工具注册 |
| [`src/contracts.ts`](src/contracts.ts) | 人群定义解析、1,000 阈值判定、定义哈希 |
| [`src/query.ts`](src/query.ts) | 有界、参数化、聚合专用的计数语句 |
| [`src/funnel.ts`](src/funnel.ts) | 以 `executed` 判别的漏斗步骤及其窄化 |
| [`src/availability.ts`](src/availability.ts) | 必需字段推导与目录探测 |
| [`src/pg-client.ts`](src/pg-client.ts) | 零依赖只读 PostgreSQL 客户端 |
| [`src/source.ts`](src/source.ts) | 一个只读会话：连接、`READ ONLY` 事务、语句超时 |
| [`src/knowledge-base.ts`](src/knowledge-base.ts) | 知识库原位读取与 SHA-256 快照 |
| [`src/baseline.ts`](src/baseline.ts) | 为后续分析阶段移植的基线契约 |
| [`src/tool.ts`](src/tool.ts) | 工具 schema、运行顺序、并发闸门、输出 schema |
| [`src/result.ts`](src/result.ts) | 一条结果的模型可见文本，以及已结算调用持久化的信封 |
| [`src/projection.ts`](src/projection.ts) | 客户端读取的 `taoluMimic` 会话投影单元 |
| [`src/wire.ts`](src/wire.ts) | 协议边界、持久呈现信封与投影 schema |
| [`src/config.ts`](src/config.ts) | 全必填配置 schema 与激活边界 |
| [`src/errors.ts`](src/errors.ts) | 唯一的稳定错误类型及其错误码 |

### 漏斗规则

- 计数语句是一条 CTE 链，最终行为按 `step_index` 排序的逐步骤 `COUNT(DISTINCT subject_id)`：要么每一步都执行，要么语句失败。
- 漏斗步骤是以 `executed` 判别的联合类型。只有已执行步骤才拥有 `count` 与 `excluded` 字段；未执行步骤没有可报告的计数。行聚合与结果窄化都会拒绝计数回升、步骤缺失、或 `excluded` 不等于前差的情况。
- 判定仅当 `finalCount` 严格大于 1,000 时为 `met`；不可获得的计数为 `unable_to_determine`，绝不会成为负面判定。

### 零患者级行

本包不引入也不构造任何成员关系查询：它能运行的语句只有可用性探测与计数语句，结果窄化会拒绝聚合信封未声明的任何字段，因此患者级载荷不可能混入结果。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当本包契约不够用时阅读这些页面。

- [工具注册表](../../core/tools/README.zh.md) —— 把抛出的失败转为持久错误身份的执行管线。
- [包地图](../../README.zh.md) —— 本包所属的分组布局。

-----

<a id="model-experience"></a>
## 模型体验

### 工具面

#### 模型看到什么

模型看到 `taolu_mimic_cohort_feasibility`：一个工具，三个必填参数——`cohortId`、`basePopulation`（`icu` 或 `hospital`）与有序的 `criteria` 列表——不存在可填的主机、凭据、路径或 SQL 字段。其描述说明该预检在只读事务中逐步骤计数、报告定义所需字段的可用性，并附知识库文件的 SHA-256 来源信息。结果文本陈述状态与结论、带 `executed` 语义的逐步漏斗、字段可用性报告、已查阅文件的指纹、「报告计数不是合格样本量」这一恒常声明，以及全部限制；`incomplete_source` 的一次运行把每一步都报告为未执行，而不是零排除。已结算的调用还会在持久结果上携带一个聚合信封——漏斗、判定及其固定阈值、来源身份、观测时间与限制——这正是右栏 MIMIC 页面经 `taoluMimic` 投影键折叠的值；该信封不含知识库快照、字段可用性报告与定义哈希（它们留在工具值上），其任何字段都不可能携带患者级数据行。

#### Token 影响

工具 schema 增加三个属性。结果长度取决于提交的判据以及配置的 `maxIcdDiseaseNames`、`maxSqlTemplateFiles` 与 `maxSqlTemplateBytes` 上限，而不是 MIMIC 来源的规模；从未执行计数语句的运行完全不携带漏斗计数。

#### KV Cache 效应

前缀稳定：该工具不注册系统提示词段落，启用它不会改变相对省略它时提示词文本。只有挂载或卸载插件才会改变工具目录。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

这些限制定义了一条结果描述什么，以及本包不拥有什么。

- **报告计数不是合格样本量** —— 每条结果都声明这一点，本能力的任何运行都无法承诺它。
- **字段可用性仅是目录存在性** —— 探测只回答表或列是否存在；不回答该字段在本队列中的完整性。
- **`sslMode: require` 加密但不校验服务器身份** —— 需要身份校验的部署必须用自己掌控的隧道前置来源；本包没有 CA 配置。
- **SCRAM 密码按 UTF-8 哈希，未做 `saslprep`** —— 密码含组合 Unicode 字形的部署必须固定一种字形。
- **基线契约尚无工具面** —— `parseMimicBaselineResult` 为后续分析阶段导出，售前工具尚不调用。
- **连接仅以脚本化套接字验证，未连真实 MIMIC 来源** —— 规格证明协议会话本身；真实来源检查是部署方以环境注入真实凭据完成的事项。
- **本版本之前存储的结果不携带信封** —— MIMIC 页面折叠的是本版本起工具持久化的聚合信封；更早的记录、以及注册表从不投影的嵌套调用，都折叠为历史记录，页面如实说明这一点，而不是给出一次读数。
- **仅在其服务被组合处挂载** —— 缺少 `tools` 与 `sessionProjections` 时该 fiber 保持 pending，工具与投影键都不存在。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作背景——点击展开</summary>

连接规格以脚本化伪双工服务器替代数据库，因此完整协议会话可离线无密钥运行；`openMimicReadOnlySource` 与工具的 `withSource` 接缝是规格使用的两个注入点。

</details>

**运行时不变量：** 不发布伴随物。本包自身的不变量——漏斗不可能把未执行步骤当作计数报告、单调性违规抛错而非钳制、语句路径不可能拼接人群值、结果不可能携带患者级字段——由本包测试断言。
