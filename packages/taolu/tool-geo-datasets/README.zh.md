---
description: "部署方 GEO 索引中匹配某个疾病词条，并满足物种、组织、测序类型、肿瘤类型、临床与预后条件的数据库检索，供组合或配置 taolu_geo_dataset_search 工具的部署使用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-geo-datasets

[English](README.md) | 中文

## 概述

本包回答一个有界的问题：部署方 GEO 索引中，哪些数据集匹配某个疾病词条，并满足物种、组织、测序类型、测序技术、肿瘤类型、临床与预后条件。模型以 1 到 8 个疾病词条与可选筛选调用 `taolu_geo_dataset_search`；结果携带命中的数据集体清单、以 GSE 计的命中总量、三处彼此分离的截断披露、逐词条命中报告，以及索引的路径、字节数、修改时间、SHA-256 与读取记录数。每条结果都会说明该索引是带日期的快照，而不是 GEO 全量。部署还可以配置一份精选库：命中先取自精选库，再合并全量索引并按 GSE 去重，结果的信封同时披露两个来源的身份。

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

在需要先找到数据集、再规划方案的会话中挂载本插件。所有上限均为必填，因此部署显式声明自己的边界，而不是继承隐藏的默认值；配置的索引位置必须是非空路径。

### 组合

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-geo-datasets'
  config:
    libraryPath: /srv/taolu/assets/GEO/geo-library.jsonl
    maxLibraryBytes: 201326592
    maxRecords: 200000
    maxTerms: 8
    maxTermChars: 64
    maxMatches: 50
    cacheTtlMs: 3600000
```

激活不读取任何索引内容：它按已加载的 schema 校验配置、拒绝空白的 `libraryPath`，并把每个数值上限与本包的 `CONFIG_CEILINGS` 比对，因此敲错的值不会变成无界读取或本包 wire schema 会拒绝的载荷。因此，索引不可达的部署在首次调用时以 `SOURCE_MISSING` 失败，而不是在加载时失败。

### 配置

| 字段 | 必填 | 含义 |
|---|---|---|
| `gatewayUrl` | 否（默认 `''`） | taolu 网关的基址；非空白时每次检索都经 HTTP 远程执行，不读取本地索引，下述本地字段全部不参与检查。空白时运行本地索引 |
| `gatewayRequestTimeoutMs` | 否（默认 `60000`） | 一次远程网关请求的预算，单位毫秒；仅远程模式检查 |
| `libraryPath` | 是 | 原位读取的已构建 JSONL 索引；空白路径在激活时被拒绝，且不存在默认值 |
| `maxLibraryBytes` | 是 | 每次读取前对文件 stat 校验的字节上限；交付索引为 132,590,397 字节，因此部署取值必须大于它。上限 268,435,456 |
| `maxRecords` | 是 | 从索引读取的数据记录数；交付索引含 146,258 条。上限 250,000 |
| `maxTerms` | 是 | 一次请求可携带的疾病词条数；上限 8 |
| `maxTermChars` | 是 | 单个疾病词条的字符数；上限 64 |
| `maxMatches` | 是 | 一条结果报告的数据集数；有界列表同时携带命中总量与截断标记。上限 200 |
| `cacheTtlMs` | 是 | 常驻索引的寿命，单位毫秒。上限 86,400,000 |
| `curatedPath` | 否（默认 `''`） | 精选库 JSONL 的路径；空白表示不启用精选库，检索行为与未提供本字段时完全一致 |
| `maxCuratedBytes` | 启用精选库时必填 | 精选库文件的字节上限，每次读取前对文件 stat 校验；`curatedPath` 为空时本字段不参与任何检查。上限 67,108,864 |

### 结果状态

| 状态 | 含义 |
|---|---|
| `matches` | 筛选后的来源中存在匹配数据集；`totalMatched` 在匹配上限之前以 GSE 计精选库与索引的并集，列表先列精选命中的数据集、再列索引命中（同一 GSE 只出现一次，精选版本优先），每条携带疾病、物种、组织、肿瘤类型、测序技术、测序类型、临床与预后标记、分组文本、三条链接、相关度、匹配层级与命中词条。配置了精选库时，信封额外携带 `curatedSource`：精选库路径、字节数、修改时间、SHA-256、读取条数、跳过行数、截断标记与返回列表中来自精选库的条数；未配置精选库的结果不含该字段 |
| `no_match` | 精选库与索引中都没有数据集登记这些疾病词条；这只关于这两份来源，绝不是关于 GEO |

### 失败与恢复

每个失败都带稳定码：`SOURCE_MISSING`（配置的索引或精选库不存在或无法读取——每次调用都会检查；启用了精选库而文件缺失时，本次调用以该码失败，绝不退回无精选模式）、`SOURCE_OVER_BOUND`（索引或精选库增长超过各自的字节上限）、`INVALID_LIBRARY`（索引的某一行不是一条可读的数据集记录）、`INVALID_INPUT`（请求字段缺失、为空、超出上限或不在词表内）、或 `CANCELLED`（调用方中止；重试是一次新调用）。精选库的坏行——不是 JSON、`verified` 不为严格 `true`、缺少 accession 或疾病标签、疾病文本超出记录上限——不会让调用失败，而是被跳过并计入 `curatedSource.skippedLines`，从不静默当作零条。三处截断披露彼此分离，因为把它们合并会让有界的答案被读成有界的来源：`matchTruncated` 说排序集的数据集多于 `maxMatches`，`sourceTruncated` 说索引自身的记录多于 `maxRecords`，`recordsTruncated` 统计返回数据集中分组文本被构建截断的条数；精选库自己的读取截断记在 `curatedSource.sourceTruncated`。

### 索引如何构建

仓库根目录的 `scripts/build-geo-library.ts` 把部署方的整理表转换为一份 JSONL 文件，每个数据集一条记录：

```sh
node --stack-size=4000 --import tsx/esm scripts/build-geo-library.ts <source-workbook> <target-jsonl>
```

固定栈大小，是因为工作簿读取器在该表上会溢出 Node 的默认栈：实测不加该参数时 8 次运行出现 1 次 `RangeError`。该脚本从检出目录运行，且不在发布的 `files` 列表内，因此部署只构建一次索引并交付产物，而不是工作簿。构建按 GSE 合并整理表的行、丢弃其自带黑名单列标记的行、归一物种与测序类型、抽取疾病词条；检索期的词条索引则由 `diseaseKeywords`、按分组抽取的 `terms` 与 `疾病` 文本本身共同构成，因为 `terms` 只在约四分之一的记录上有值，而 `diseaseKeywords` 每条记录都有。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点击展开</summary>

本节解释工具如何读取、筛选与排序；可观察行为已完整覆盖于[使用本包](#use-this-package)。

### 设计概念

本包是研究工作台 GEO 模块的检索切片：只做数据集查找。样本结构核验留在 `tool-geo`——它按单个 GSE 读取 NCBI series-matrix 元数据；每条结果的结论都提示模型，在把某个数据集当作适配方案的依据前应先调用它。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、激活检查、插件 fiber 上的索引缓存、工具与投影注册 |
| [`src/config.ts`](src/config.ts) | 全必填配置 schema 及单规则表的上限检查 |
| [`src/library.ts`](src/library.ts) | 单描述符读取、SHA-256 戳、行校验、常驻索引缓存 |
| [`src/curated.ts`](src/curated.ts) | 精选库的入库门禁与投影、单描述符读取、常驻精选库缓存 |
| [`src/match.ts`](src/match.ts) | 词条索引、分类表扩展、筛选器、移植的相关度规则与精选优先合并 |
| [`src/build.ts`](src/build.ts) | CLI 驱动的纯工作簿转记录构建逻辑 |
| [`src/result.ts`](src/result.ts) | 结果信封、模型可见文本与三处截断披露 |
| [`src/tool.ts`](src/tool.ts) | 工具 schema、运行结果、呈现 |
| [`src/projection.ts`](src/projection.ts) | 客户端读取的 `taoluGeoDatasets` 会话投影单元 |
| [`src/wire.ts`](src/wire.ts) | 协议边界、配置上限与结果校验 schema |

### 读取与缓存

索引每进程读取并解析一次，并记忆在插件 fiber 上——即插件激活创建的缓存实例，因为注册是 effect，模块级缓存会活得比拥有它的 fiber 更久。条目以路径、大小与修改时间为键，并在 `cacheTtlMs` 后过期。只常驻一个条目，且记账文本超过常驻字节上限的索引只用于回答本次调用而不被常驻，因此漂移的库无法把内存钉在该上限之外。每次调用都先重新 stat 文件：激活后被移除的来源报 `SOURCE_MISSING`，激活后被替换的来源会被重读，而不是用陈旧索引作答。冷缓存被并发调用读取时可能构建多次索引；此后由常驻条目服务后续每次调用。精选库有第二个同形的缓存实例，同一套键、寿命与淘汰规则，与索引缓存互不挤占。

### 筛选与排序

- 请求词条会经 `dsh-taolu-disease-taxonomy` 的同义词查找扩展，每个候选的相关度由分类表对该记录自身 `疾病` 文本算出的匹配层级得出。匹配对索引词条是精确匹配；不存在前缀或后缀回退。
- `species` 与 `seqType` 是对记录自身数组的成员测试，因此 `转录组` 筛选绝不会命中唯一分段为 `单细胞转录组` 的记录；`tissueKeyword` 是唯一的子串测试（不区分大小写），`seqTech` 与 `tumorType` 比较记录的完整值。筛选对精选库投影出的记录同等适用。
- 筛选在打分之前执行；某个词条在库内覆盖的数据集数超过覆盖上限时，按命中 0 个计数而不参与打分，因为覆盖几乎全部的词条不具备区分度。精选库条目逐行入库为与索引同形的记录，其 `diseases` 列表即词条索引的来源，因此精选命中与索引命中走同一条相关度规则；合并时精选条目整体排前，同一 GSE 以精选版本优先。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当本包契约不够用时，阅读这些页面。

- [GEO 样本结构可行性](../tool-geo/README.zh.md)——按 NCBI series-matrix 元数据核验单个 GSE 样本结构的工具。
- [疾病分类表](../disease-taxonomy/README.zh.md)——本工具用于扩展词条的同义词查找与匹配层级库。
- [工具注册表](../../core/tools/README.zh.md)——把抛出的失败转化为持久错误身份的执行管线。

-----

<a id="model-experience"></a>
## 模型体验

### taolu_geo_dataset_search 工具

#### 模型所见

模型看到一份 `taolu_geo_dataset_search` schema：必填的 `diseaseTerms` 数组，以及可选的 `species`、`tissueKeyword`、`seqType`、`seqTech`、`tumorType`、`hasClinical`、`hasPrognosis` 字段——不存在路径、URL 或来源文件字段可填。渲染文本携带结论、索引路径及其字节数、SHA-256 与读取记录数、命中总量与返回条数、每一处触发的截断披露、逐词条命中报告，以及每个返回数据集的登记分组文本与链接；配置了精选库时，渲染文本在索引行之后多一行精选库的身份与计数（读取条数、跳过行数、来自精选库的返回条数），未配置时不多出任何行。同样的字段以校验过的 `meta` 形式携带，该记录正是 GEO 页面调研模式经 `taoluGeoDatasets` 投影键折叠的值。`no_match` 保持自己的呈现状态，而不会被读成失败。以下三段文本按原文钉住：

##### 工具描述

```markdown
调研 GEO 公开数据集：按疾病词条与物种、组织、测序类型、临床信息、预后信息等条件检索部署的 GEO 数据集索引，返回可支撑方案设计的数据集清单。
```

##### matches 结论

```markdown
结果来自部署整理的 GEO 数据集索引快照，不是 GEO 全量、也不实时；样本数与分组文本是整理表登记内容，未经 NCBI 核验；核验某个 GSE 的样本结构请调用 taolu_geo_feasibility。
```

##### no_match 结论

```markdown
该索引中没有数据集登记了这些疾病词条；这只是这份索引的情况，不代表 GEO 上没有相关数据集。
```

#### Token 影响

schema 在必填词条数组之外新增八个属性。结果长度取决于配置的 `maxMatches`、`maxTerms` 与固定的逐字段保留上限，而不是索引的 146,258 条记录；`no_match` 结果完全不携带数据集文本。

#### KV 缓存影响

前缀稳定：本工具不注册任何系统提示段，因此启用它不会改变相对省略它时组合的提示文本。只有挂载或卸载插件才会改变工具目录。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

这些限制界定结果描述了什么、以及本包何时缺位。

- **没有样本数字段，也没有 `minSamples` 筛选**——整理表没有该列，例数只存在于自由文本的分组信息里。真实样本结构由 `taolu_geo_feasibility` 按单个 GSE 从 NCBI 读取。
- **索引是带日期的快照（2026-05-07），不是 GEO 全量、也不实时**——该日期之后发表或重新注释的数据集不在其中，每条结果的结论都会说明。
- **复现的黑名单只是整理表自带的列**——上一套工具链在运行期施加的两个过滤不在本次构建内，因此在那里被排除的数据集在这里仍可能被返回。
- **匹配对索引词条是精确匹配加 disease-taxonomy 同义词扩展，没有前缀或后缀回退**——原始索引查找有这一路，补上它是延后项，待出现召回不足的证据。
- **精选库条目的肿瘤标记与临床、预后标记恒为未登记**——精选交付契约不携带这三列，投影按空值与 `false` 入库；要核验某个精选数据集的样本结构仍应调用 `taolu_geo_feasibility`。
- **没有录制会话快照**——重放 harness 只覆盖 `headless` profile，而本工具挂在 taolu profile 上；该缺口记为明确延后项，替代证据是本包的 REAL 组合测试、客户端与 bundle 测试，以及对真实产物的一次调用。
- **仅在服务被组合处挂载**——缺少 `tools` 与 `sessionProjections`（以及 `dsh-tools` 注入的 `systemPrompt` 服务）时 fiber 保持 pending，工具与投影键都不存在。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

`tests/loader-composition.spec.ts` 经 vendored Loader 启动测试专用 `cordis.yml`，对着一份夹具 JSONL 索引运行，因此注册、一次真实工具调用与销毁都是针对真实文件覆盖的。索引不是入库产物：维护者用上面的命令重建它，部署交付的是 JSONL 而不是工作簿。

</details>

**运行时不变量：**不发布 companion。有界的单描述符读取、索引与精选库两份缓存的键与淘汰行为、筛选语义、精选优先合并的 GSE 去重、坏行的跳过计数披露、三处彼此分离的截断披露与构建的合并规则由本包 spec 断言，工具注册表的 schema 校验在每次执行时负责输出检查。
