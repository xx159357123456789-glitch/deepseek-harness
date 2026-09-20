---
description: "在三个配置化的 MR 结局目录（UKB、EBI GWAS Catalog、Finngen R12）中检索候选结局 GWAS 条目，供组合或配置 taolu_mr_catalog_search 工具的部署使用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-mr

[English](README.md) | 中文

## 概述

本包回答一个有界的问题：部署所配置的三个目录中，针对某个疾病或表型关键词列出了哪些候选结局 GWAS 条目。模型以一条可选的英文关键词调用 `taolu_mr_catalog_search`，或不带关键词获取目录计数报告；结果携带每条命中的 accession、表型、目录中实际存在的人群与样本量字段、按原样存储的 CC0 许可状态、文件/工作表/行级来源，以及每个来源文件的 SHA-256、修改时间与行数。它绝不运行 MR 分析、绝不核验工具变量、绝不返回因果估计，并且每次结果都会说明这一点。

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

在需要按配置目录检索 MR 候选结局的会话中挂载本插件。所有上限均为必填，因此部署显式声明自己的边界，而不是继承隐藏的默认值；三份目录文件必须在激活时就存在且不超字节上限。

### 组合

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-mr'
  config:
    catalogDir: /srv/taolu/assets/MR
    maxFileBytes: 67108864
    maxRows: 250000
    maxQueryChars: 512
    maxMatches: 64
```

该目录必须恰好在场本能力读取的三份目录文件：`UKB.xlsx`（UK Biobank 表型代码与描述）、`EBI.xlsx`（GWAS Catalog 摘要统计条目）与 `Finngen-R12.xlsx`（Finngen R12 表型）。

### 配置

| 字段 | 必填 | 含义 |
|---|---|---|
| `catalogDir` | 是 | 存放三份目录工作簿的目录，原位读取、绝不复制。不存在默认值；文件缺失在激活时失败 |
| `maxFileBytes` | 是 | 每次读取前对已打开描述符校验的字节上限；交付目录至少需要 7,045,842 字节 |
| `maxRows` | 是 | 每份目录表头之后检查的数据行数；交付的 EBI 导出含 96,245 行 |
| `maxQueryChars` | 是 | 单条查询的字符上限 |
| `maxMatches` | 是 | 一次调用报告的命中数；有界列表同时携带命中总数与截断标记 |

激活时还会把每个数值上限与本包的协议上限比对，因此配置无法产出本包自校验会拒绝的载荷。

### 结果状态

| 状态 | 含义 |
|---|---|
| `matches` | 目录列出了匹配的候选结局 GWAS 条目；结果携带其来源与常设边界声明 |
| `no_match` | 目录可见文本字段中没有该子串；这只关于这三份目录，绝不是关于可行性 |
| `need_english_query` | 查询含中日韩文本；未执行扫描，结果要求提供英文名，同时携带目录自身行数，因此不可能被读成"没有数据" |
| `catalog_summary` | 未提供关键词；结果报告每份目录的行数与文件来源 |

### 失败与恢复

每个失败都带稳定码：`SOURCE_MISSING`（配置目录文件不存在或不是文件——激活时与每次调用都会检查）、`SOURCE_OVER_BOUND`（目录增长超过字节上限）、`INVALID_CATALOG`（字节不是工作簿、无法完整读取、或首个工作表缺少必需列）、`INVALID_INPUT`（查询超过 `maxQueryChars`）、或 `CANCELLED`（调用方中止；重试是一次新调用）。激活后被移除的来源文件会让受影响的调用失败，而不是静默读取别的内容。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点击展开</summary>

本节解释工具如何读取与检索；可观察行为已完整覆盖于[使用本包](#use-this-package)。

### 设计概念

本包是研究工作台 MR 模块的最小切片：只做候选结局目录检索。暴露侧查找、工具变量提取、谐波化与效应估计都在其外，结果文本在每次调用中都保持这条边界可见。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、激活检查、工具注册 |
| [`src/catalog.ts`](src/catalog.ts) | 单描述符读取、SHA-256 戳、表头校验、行归一化 |
| [`src/match.ts`](src/match.ts) | 中日韩文本识别、检索词归一化、有界扫描 |
| [`src/result.ts`](src/result.ts) | 各状态结论文本、许可声明、边界声明 |
| [`src/tool.ts`](src/tool.ts) | 工具 schema、运行结果、模型可见文本、呈现 |
| [`src/projection.ts`](src/projection.ts) | 客户端读取的 `taoluMr` 会话投影单元 |
| [`src/wire.ts`](src/wire.ts) | 协议边界、结果校验 schema 与投影 schema |
| [`src/config.ts`](src/config.ts) | 全必填配置 schema 及其上限检查 |

### 数据模型

每次目录读取只打开配置文件一次，所有决策都针对该打开描述符做出：其 stat 提供版本戳，SHA-256 对实际读到的字节计算，且只解析首个工作表。保留的行携带其一基工作表行号，因此被丢弃的占位行永远不会改变其余行的编号。

### 读取与匹配规则

- 一行被归一化为 accession、表型文本，以及——仅 EBI——EFO trait、原始发现人群文本、只从该文本首位数字解析的样本量；`null` 表示目录不含该字段，绝不是代填的假定值。
- 匹配是对上述文本字段的大小写不敏感子串测试，按目录与工作表顺序进行，并报告命中的字段。
- 含汉字、假名或谚文的查询绝不扫描：三份目录都是英文数据源，因此运行返回 `need_english_query`，而不是返回可能被误读为不可行的空扫描。
- 每条 EBI 行按原样报告其 `agreedToCc0` 值；当导出中该列不存在时，每条 EBI 行报告 `unknown`，结果的许可声明会显式说明。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当本包契约不够用时，阅读这些页面。

- [工具注册表](../../core/tools/README.zh.md)——把抛出的失败转化为持久错误身份的执行管线。
- [包地图](../../README.zh.md)——本包所属的组布局。

-----

<a id="model-experience"></a>
## 模型体验

### taolu_mr_catalog_search 工具

#### 模型所见

模型看到一份 `taolu_mr_catalog_search` schema，只有一个可选的 `query` 字符串——不存在路径、URL、来源文件、人群过滤或分析类字段可填。其描述说明该工具检索候选结局 GWAS 目录条目、报告每个文件的 SHA-256 与检索时间，绝不运行 MR 分析、绝不核验工具变量、绝不返回因果估计。结果文本陈述各状态结论文本、带文件来源的各目录行数、每条命中的 accession、表型、人群、样本量、按原样存储的许可状态、文件/工作表/行级来源，以及全部限制；同样的字段以校验过的 `meta` 形式携带，该记录正是右栏 MR 页面经 `taoluMr` 投影键折叠的值。`no_match` 与 `need_english_query` 各自保持自己的呈现状态，而不会被读成失败。

#### Token 影响

schema 新增一个可选属性。结果长度取决于配置的 `maxMatches` 上限与固定的逐字段保留上限，而不是目录的十几万行；`catalog_summary`、`no_match` 或 `need_english_query` 结果完全不携带命中文本。

#### KV 缓存影响

前缀稳定：本工具不注册任何系统提示段，因此启用它不会改变相对省略它时组合的提示文本。只有挂载或卸载插件才会改变工具目录。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

这些限制界定结果描述了什么、以及本包何时缺位。

- **目录命中不等于 MR 可行**——命中只说明目录列出匹配的候选结局 GWAS 条目；工具变量有效性、暴露-结局样本重叠与因果结论绝不因此成立，每条结果的第一条限制都会说明。
- **交付的 EBI.xlsx 导出不含 `agreedToCc0` 列**——每条 EBI 条目报告 `licenseStatus: "unknown"`，结果显式点名缺失列；完整 GWAS Catalog 导出的逐行 CC0 计数属于那份导出，不属于本文件。
- **UKB 与 Finngen 目录不含人群或样本量列**——这些字段在其行上为 `null`，而不是按目录惯常的人群范围代填。
- **中日韩查询绝不扫描**——运行会要求英文名并携带目录行数，语言障碍绝不会被报告成空目录。
- **读取有界且明说**——目录声明的行数超过 `maxRows` 时标记 `rowsTruncated`，命中超过 `maxMatches` 时报告未截断总数。
- **仅在服务被组合处挂载**——缺少 `tools`、`sessionProjections`（以及 `dsh-tools` 注入的 `systemPrompt` 服务）时 fiber 保持 pending，工具与投影键都不存在。
- **目录缺失或超限即大声失败**——激活拒绝该组合；绝不静默退化成残缺目录集。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

`tests/real-catalogs.spec.ts` 原位读取部署的真实目录（目录取自 `TAOLU_MR_CATALOG_DIR`，默认本部署的资源路径）并钉住其精确行数，因此更换导出会大声失败；在没有这些资源的机器上它会自行跳过。单元 spec 通过 `tests/fixtures/xlsx-writer.ts` 写出的夹具工作簿在所有环境运行。

</details>

**运行时不变量：**不发布 companion。有界的单描述符读取、表头漂移拒绝、中日韩不扫描规则、许可声明与边界声明由本包 spec 断言，工具注册表的 schema 校验在每次执行时负责输出检查。
