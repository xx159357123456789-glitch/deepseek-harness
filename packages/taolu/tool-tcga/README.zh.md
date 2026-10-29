---
description: "为组合、配置或调试 taolu_tcga_availability 工具及其 taoluTcga 投影的部署，提供 TCGA 临床数据文件级可用性判断。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-tcga

[English](README.md) | 中文

## 概述

本包回答关于一个疾病主题的一个有界问题：声明的目录里有哪些 TCGA 临床工作簿、每个命中文件携带多少临床行、以及每个文件名靠哪个码或词命中。模型以主题词调用 `taolu_tcga_availability`；运行把 `.xlsx` 文件名与疾病码及别名展开后的主题词做匹配，只报告文件级元数据——绝不返回任何患者级行。每条结果携带两条声明：临床数据准入已获用户授权，而本工具只报告最小切片；隐私分级为受限（患者级临床数据，用户 2026-10-14 确认）——工具与界面只出文件级元数据与聚合计数，患者级行不出界面、不进报告、不外发。无法读取的源抛出类型化错误，绝不是 `no_match` 结果。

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

在制定方案前需要判断声明的 TCGA 临床目录是否已支撑某个主题的会话中挂载本插件。唯一的配置字段为必填，因此部署显式声明自己的临床数据根；真实 TCGA 工作簿留在所有仓库与部署镜像之外。

### 组合

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-tcga'
  config:
    dataDir: !!js process.env.TCGA_DATA_DIR
```

### 配置

| 字段 | 必填 | 含义 |
|---|---|---|
| `dataDir` | 本地模式 | 其第一个子目录存放 TCGA 临床 `.xlsx` 工作簿的目录，调用时原位读取；`gatewayUrl` 非空时忽略 |
| `gatewayUrl` | 否（默认 `''`） | 部署 `taolu-gateway` 宿主插件的基址 URL；为空选本地模式，非空则每次运行经 `<gatewayUrl>/api/tcga/availability?q=<主题词>` 执行 |
| `gatewayRequestTimeoutMs` | 否（默认 `60000`） | 远程模式单次调用的请求预算，毫秒 |

激活时检查所选模式的取值，本地模式空白根在加载即失败；远程模式只检查请求预算，不读取任何本地 TCGA 路径。根与其子目录当前是否存在是激活后仍会变化的源状态，因此由需要它的那一次调用报告，携带稳定的 `SOURCE_MISSING` 码。

### 结果状态

| 状态 | 含义 |
|---|---|
| `matched` | 至少一个临床文件名命中；`matchCount` 与 `sources` 覆盖每个命中文件，`records` 至多保留前 12 条 |
| `no_match` | 目录可读但没有文件名命中；这一点不说明 TCGA 本身任何事 |

每条记录恰好携带四个固定值：文件名、硬编码的 `'Sheet 1'` 工作表标签、该文件的临床行数、以及命中的码（无码可用时为主题匹配标签）。每条 `sources` 条目携带相对声明根的文件定位、精确到秒的修改时间、以及作为 `observedMatchCount` 的临床行数。

### 失败与恢复

失败一律抛出携带稳定码的类型化错误，绝不落地为结果：声明的根或其临床子目录不存在或不可读为 `SOURCE_MISSING`，子目录没有可用 `.xlsx` 或命中文件读不了为 `SOURCE_INVALID`，主题词为空或归一化后为空为 `INVALID_INPUT`；远程模式另有 `GATEWAY_ERROR`——网关返回非 200，或请求失败（网络错误、超时、非 JSON 体）。中止信号在任何操作之前检查一次，并在每个命中文件读取之前再检查一次，因此被取消的调用至多读取它之前的文件。客户端视图是 `taoluTcga` 投影键，它折叠本工具名的持久 `tool/call` 与 `tool/result` 事件并给出最近一次运行；抛出的失败把稳定码留在运行上，不再运行的会话中等待结果的调用呈现为 `interrupted`。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内幕——点击展开</summary>

本节解释工具如何读取与判定；可观察行为已完全覆盖于[使用本包](#use-this-package)。

### 设计概念

本包持有同一能力的 Service Definition、Provider 与 Consumer 三个角色：原位目录读取器、移植的文件名匹配内核、以及消费两者的一个工具。内核是对源 `tcgaResult` 语义的 1:1 移植——目录发现、按码或按词的 OR 匹配、`rows.length - 1` 行数统计、固定四键记录、以及只作用于 records 的 12 条截断——并把源的三处裸 `Error` 收窄为上述类型化错误词表。

### 源码地图

| 文件 | 角色 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、激活检查、工具与投影注册 |
| [`src/config.ts`](src/config.ts) | 配置 schema 与激活形态检查 |
| [`src/dictionary.ts`](src/dictionary.ts) | 最小别名表、TCGA 码表、主题词推导与文件名匹配 |
| [`src/reader.ts`](src/reader.ts) | 原位发现、行数统计与文件戳 |
| [`src/result.ts`](src/result.ts) | 信封构造、双声明规则与状态映射 |
| [`src/tool.ts`](src/tool.ts) | 工具 schema、命中文件循环、面向模型的文本 |
| [`src/projection.ts`](src/projection.ts) | `taoluTcga` 折叠与 running/interrupted 解读 |
| [`src/wire.ts`](src/wire.ts) | 协议边界与持久/wire 校验 schema |
| [`src/constants.ts`](src/constants.ts) | 产品规则：`MAX_RECORDS`、`'Sheet 1'` 字面量、四个记录键、两条声明 |

### 数据模型

一次运行执行的读取与源完全一致：一次根目录列举、一次子目录列举、每个命中文件一次工作簿读取。读取器只解析每个工作簿的第一个工作表，因为行数是内容贡献的唯一事实；匹配只看文件名。调用之间不缓存任何东西——发生变化的目录由其当前状态作答——且到达结果的只有计数与文件名，没有任何工作簿内容。

### 产品规则

- 查询词是归一化主题词加上已知条目的英文名与别名，去重；最小别名表覆盖 TCGA 码表已知的两条乳腺癌条目，含其中文别名。
- 当解析出的疾病码出现在文件名大写形式中、或任一查询词出现在文件名中时，该文件名命中——与源一致的子串语义。
- 两条声明作为彼此独立的必填字段随每条结果旅行，结果文本逐字复现；它们绝不被合并成一个因果句。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当本包契约不够用时，阅读这些页面。

- [Session 投影注册表包](../../session/session-projection/) — `taoluTcga` 单元注册的注册表。
- [工具注册表](../../core/tools/README.zh.md) — 把抛出的失败变成持久错误身份的执行管线。
- [包地图](../../README.zh.md) — 本包所属的分组布局。

-----

<a id="model-experience"></a>
## 模型体验

### 工具面

#### 模型看到什么

模型看到 `taolu_tcga_availability`：一个带必填 `topic` 字符串的工具，其结果携带落定的 `status`（`matched` 或 `no_match`）、每条保留文件一条记录的固定四值、每个命中文件一行带行数的 source、以及结论旁的两条声明。失败是抛出的错误，携带稳定码 `SOURCE_MISSING`、`SOURCE_INVALID` 或 `INVALID_INPUT`，绝不是 `no_match` 形状的值。

#### Token 影响

工具 schema 增加一个属性。`sources` 的长度跟随命中文件数，`records` 受 12 条保留上限约束；`no_match` 结果不携带任何记录或 source 文本。

#### KV Cache 影响

前缀稳定：本工具不注册 system-prompt 段，因此启用它相对于省略它的组合不改变提示文本。只有挂载或卸载插件才改变工具目录。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

这些限制界定一条结果描述什么、本包不做什么。

- **命中文件数不等于可行样本量** —— `matchCount` 统计文件名命中的文件个数，`observedMatchCount` 统计每文件行数，两者都不是样本量；结果文本与 `tcga` 技能都保留此限定。
- **工作表末尾的整行空行不计入，而源会计入** —— 读取器丢弃工作表末尾的整行空行，源在 `defval: ''` 下会计入，故尾部含空行的工作簿行数可能偏小；内部整行空行两者都保留。夹具不含空行，本包给出的行数是「读取器保留的首工作表行数减表头」。
- **`工作表` 值是源硬编码的 `'Sheet 1'` 字面量** —— 它不是读取器观察到的任何工作表名，首工作表的真实名称从不读取。
- **`no_match` 只说明声明目录的文件名** —— 它绝不声称 TCGA 缺少该主题的数据，结果文本说明了这一点。
- **记录数据键集封闭于四键** —— 读取器不读任何临床列，工作簿的患者级字段到不了任何结果；wire schema 拒绝带第五个键的记录。
- **locator 相对声明根** —— 源的 locator 相对一个包含 `assets/GEO-TCGA` 的父目录；本包的 locator 从配置的 `dataDir` 本身起算，因此 locator 形如 `<子目录>/<文件>`。
- **别名表是最小子集** —— 只有 TCGA 码表覆盖的两条乳腺癌条目；其他疾病仅靠其主题词文本命中，并携带主题匹配标签。
- **激活只检查配置形态** —— 激活后出现、消失或变化的数据根由调用时的当前状态作答，这正是 `SOURCE_MISSING` 是调用期错误而非加载期错误的原因。
- **远程模式按网关自身的扫描语义作答** —— 配置 `gatewayUrl` 后，匹配是网关对查询串的单一小写子串匹配，不是本包的别名展开加疾病码匹配；远程 locator 只携带文件名（无子目录段）；网关至多报告 5 个文件，因此命中更多时 `sources`（与 `records`）可以短于 `matchCount`。`matchCount` 保持完整，结果封套不变，网关失败一律是类型化 `GATEWAY_ERROR`。
- **只在服务齐备的组合中挂载** —— 缺 `tools` 与 `sessionProjections` 时 fiber 保持 pending，工具与投影键都不存在。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

本包把 `local-feasibility-provider.ts` 的 `tcgaResult` 路径移植为本仓库的工具包形态。确定性的内核规则逐条保留；差异都是有意的。第一，源的模块级 `rowCache`（无失效路径）不再携带：每次调用原位列举并读取声明目录，这是部署组合的工具欠其调用者的。第二，源的三处裸 `Error` 变成类型化的 `SOURCE_MISSING`、`SOURCE_INVALID` 与 `INVALID_INPUT` 词表，且没有一处落地为结果。第三，源的 assessment 字符串收窄为 `matched`/`no_match` 状态对。第四，授权与隐私分级两条声明是新增的，作为彼此独立的必填字段随每条结果旅行；构造器、wire schema 与规格各自钉死它们。第五，xlsx 读取从 `xlsx` 包移到工作区既有的 `read-excel-file`，这正是上文记录的空行偏离的来源。

</details>

**运行时不变量：** 不发布 companion。本包自身的不变量——没有以 `no_match` 落地的失败、记录数据对象恰携四个固定键、每条构造出的结果都带两条声明、records 截断而 `sources` 与 `matchCount` 不截断——由本包的测试断言；投影依赖的事件关系（按 call id 关联的 `tool/call` 与 `tool/result`）由 `@deepseek-ai/dsh-agent-loop` 持有并做运行时检查，不在这里。
