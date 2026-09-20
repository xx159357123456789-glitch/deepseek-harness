---
description: "基于部署配置的只读网络药理学资料目录（原位读取）的预检工具：药名级命中携带实测列事实，靶点证据只来自实测含靶点列的来源与 CTD 成分—靶点缓存，并如实陈述本次阅读的边界。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-network-pharmacology

[English](README.md) | 中文

## 概述

本包回答一个有界的问题：某个药名或化合物名是否出现在部署所配置的网络药理学资料中，以及这些资料能提供什么靶点证据。模型以一条查询文本调用 `taolu_network_pharmacology_feasibility`；结果把答案分成两级——药名级（名称出现在某来源的行中）与靶点级（只来自实测表头含靶点列的来源，外加 CTD 成分—靶点缓存）——并陈述自己的局限。它不返回可行性结论、不虚构靶点、也不会把未命中说成现实中不存在。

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

在需要按配置资料目录预检药名的会话中挂载本插件。所有上限均为必填，因此部署显式声明自己的边界，而不是继承隐藏的默认值。

### 组合

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-network-pharmacology'
  config:
    dataRoot: /srv/taolu/assets/网络药理学
    maxFileBytes: 8388608
    maxRows: 20000
    maxQueryChars: 200
    maxMatches: 50
    requestTimeoutMs: 30000
```

### 配置

| 字段 | 必填 | 含义 |
|---|---|---|
| `dataRoot` | 是 | 只读资料目录，原位读取、绝不复制；路径不可用在激活时即失败 |
| `maxFileBytes` | 是 | 字节上限，在打开的文件描述符上核对后再读取 |
| `maxRows` | 是 | 每次来源扫描的行上限——含表头行的工作表行与缓存条目；超出上限的来源被截断并如实报告 |
| `maxQueryChars` | 是 | 单次查询文本的字符上限；请求契约为 1–200 字符 |
| `maxMatches` | 是 | 每个来源保留的命中行上限；超出上限的来源被截断并如实报告 |
| `requestTimeoutMs` | 是 | 单次调用的协作式超时预算，通过调用的取消信号执行 |

激活时还会把每项配置与其读取器自身执行的协议上限核对，因此配置不可能产生其自身校验会拒绝的读取。

### 两级证据

| 层级 | 说明的事实 | 来源 |
|---|---|---|
| `nameLevel` | 归一化后的查询出现在某来源的行中——仅此而已 | 四个药名工作簿（TCMSP、HERB、SymMap、BATMAN-TCM） |
| `targetLevel.sources` | 命中行靶点列中的去重靶点值 | 只来自实测表头含靶点列的来源；不含靶点列的来源绝不进入此列表，也绝不被静默降级为「无靶点」 |
| `targetLevel.ctd` | 该化合物的基因符号 | 部署方由 `CTD-Drug-Target.csv` 预建的 `cache/compound_cache.json` 索引 |

每份结果都携带 `limitations`（永不为空）、所读取文件的 SHA-256 与修改时间，以及检索时间。药名级命中不携带任何靶点断言：两级是不同的字段，结果文本也分开陈述。

### 失败与恢复

来源失败携带恰好一个互斥状态：`SOURCE_MISSING`（配置目录或某个必需文件不存在）、`READ_ERROR`（I/O 失败或文件超过 `maxFileBytes`；可重试）、或 `PARSE_ERROR`（字节已读出但内容无法服务本契约）。错误以抛出方式落为注册表的错误身份——绝不是成功但为空的结果。查询为空、超过 `maxQueryChars` 或不是字符串时以 `INVALID_INPUT` 失败。被取消的调用以中止收场；重试是一次新调用。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点击展开</summary>

本节解释工具如何读取与判定；可观察行为已全部在[使用本包](#use-this-package)覆盖。

### 设计概念

本包同时承担一个能力的 Service Definition、Provider 与 Consumer 角色：一个部署配置的资料目录与一个对其预检药名的工具一起演化。业务内核（`sources.ts`、`result.ts`）掌握资料契约与边界文案；格式工作（`reader.ts`）掌握容器与上限；工具体只做请求校验与失败映射。

### 源码地图

| 文件 | 角色 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、激活检查、工具注册 |
| [`src/reader.ts`](src/reader.ts) | 有界原位读取：字节上限的描述符、OOXML 容器、共享字符串与工作表部件、缓存结构 |
| [`src/sources.ts`](src/sources.ts) | 五个来源声明、归一化与匹配、两级证据、三态来源失败 |
| [`src/result.ts`](src/result.ts) | 规范结果信封与局限的组装 |
| [`src/presentation.ts`](src/presentation.ts) | 模型侧文本与客户端卡片 |
| [`src/projection.ts`](src/projection.ts) | 客户端读取的 `taoluNetworkPharmacology` 会话投影单元 |
| [`src/tool.ts`](src/tool.ts) | 工具 schema、请求校验、失败映射 |
| [`src/wire.ts`](src/wire.ts) | 协议上限、配置上限、声明的输出 schema、元数据校验与投影 schema |
| [`src/config.ts`](src/config.ts) | 全必填的配置 schema 及其上限检查 |
| [`src/types.ts`](src/types.ts) | 与客户端读者共享的结果词汇 |

### 本工具所实测的数据现实

四个已配置药名工作簿都是名录。当前资产的实测表头：TCMSP `herb_cn_name`/`herb_pinyin`；SymMap `Herb_id`/`Chinese_name`/`Pinyin_name`；HERB `Herb_id`/`Herb_pinyin_name`/`Herb_cn_name`/`Herb_alias_name`/`Herb_en_name`/`Herb_latin_name`；BATMAN `Pinyin.Name`/`Chinese.Name`/`English.Name`/`Latin.Name`/`Ingredients`。没有任何已配置工作簿携带靶点列；只有 BATMAN 携带成分列。列事实在每次运行时从各文件的表头行实测——声明的候选列名不是列事实——因此将来某份资产加入靶点列时，无需改代码即可进入靶点级。

所配置资料中唯一的靶点数据是 `CTD-Drug-Target.csv` 及由其衍生的 `cache/compound_cache.json` 索引（中文化合物名、英文名、CTD 基因符号）。本版本读缓存，不直接扫描 CSV；缓存有界、快速，携带相同的基因符号。

### 读取与匹配规则

- 匹配是归一化后（NFKC、小写、去除空白/下划线/连字符）对数据行任意单元格内按 `;；|、,，/` 切分的整词精确相等；表头行是列事实的测量处，绝不作为匹配对象。部分匹配或子串名称绝不继承某一行。
- 容器用 `node:zlib` 在逐部件协议上限内解包；单元格经共享字符串表或其自身的内联/原始值解析，保留其存储文本，不做日期转换。本包的约束集禁止新增依赖，因此这份解包是自研代码，而兄弟工具使用 `read-excel-file` 包。
- 取消信号在文件之间与行批次之间被响应；超时预算是注册表的协作式截止时间。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当本包契约不够时阅读这些页面。

- [工具注册表](../../core/tools/README.zh.md) — 把抛出的失败转为持久错误身份的执行管线。
- [GBD 可行性工具](../tool-gbd/README.zh.md) — 兄弟工具，本包的上限沿袭其工作簿读取器形态。
- [包地图](../../README.zh.md) — 本包所属的组布局。

-----

<a id="model-experience"></a>
## 模型体验

### 工具面

#### 模型看到什么

模型看到 `taolu_network_pharmacology_feasibility`：一个工具，唯一必填参数是 `query` 字符串，没有其他参数——不存在路径、来源选择器、列名或分析类字段可供填写。其描述说明该预检就地读取部署方自有的资产目录，报告名称级命中及其从各文件实测到的成分列与靶点列事实，且只从实测携带靶点列的来源给出靶点证据。每条结果文本携带逐来源的名称级命中、分开报告的靶点层级及其样本靶点与 CTD 缓存命中、带 SHA-256 指纹的已查阅文件、阅读限度与截断事实，以及「药名命中不是靶点证据」「预检不是可行性结论」这两条恒常声明；命中、证据与限制这些事实以已校验的 `meta` 随持久结果携带，而该记录正是右栏网络药理页经 `taoluNetworkPharmacology` 投影键折叠的值。

#### Token 影响

工具 schema 增加一个属性。结果长度取决于配置的 `maxMatches`、`maxRows` 与 `maxFileBytes` 上限，而不是资产目录的规模；未命中的查询完全不携带命中文本。

#### KV 缓存影响

前缀稳定：本工具不注册任何系统提示词段落，启用它不会改变相对省略它时组合了哪些工具。只有挂载或卸载插件会改变工具目录。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

这些限制定义了结果所描述的事实以及本包何时缺席。

- **已配置的药名工作簿不含靶点列** —— 对当前资产实测如此，因此对它们的药名级命中不会产生来源靶点证据；唯一的靶点数据是面向化合物名的 CTD 缓存，结果会说明本次使用的是哪一个。
- **预检不是结论** —— 结果只陈述收录与证据事实；它绝不会断定某个研究方向可行或不可行，未命中的名称也可能在别处存在。
- **两级证据绝不合并** —— 药名级命中只说明该名称出现在来源的行中；靶点证据只存在于实测携带靶点列的来源与部署方配置的 CTD 缓存中，`src/projection.ts` 按记录本来的分界折叠这两级。
- **本信封不携带可行性结论** —— 预检只报告已配置来源里有什么，绝不判断网络药理学研究是否值得开展。
- **只投影最近一次调用** —— `taoluNetworkPharmacology` 键只折叠一个 `latest` 运行，页面读到最近一次调用，对更早的调用不作陈述。
- **仅在其服务被组合处挂载** —— 缺少 `tools` 与 `sessionProjections` 时该 fiber 保持 pending，工具与投影键都不存在。
- **入口挂载由注册面决定** —— 按 `REQ-W3-005`，四个入口预设挂载同一行，任何入口的会话都能调用本工具；挂载行位于 bundle 的 `presets/` 组合中，不在本包内。
- **一次调用即重新读取资料** —— 没有跨调用缓存；单次调用的开销由 BATMAN 部件解包与所读文件的哈希主导（按当前资产规模为秒级）。先提高 `requestTimeoutMs`，再提高 `maxFileBytes`。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

- `tests/real-data.spec.ts` 在未设置 `TAOLU_NETPHARM_REAL_DATA_ROOT` 指向资料目录时自动跳过；设置后运行会在每次查询打印一条证据记录（命中来源、行数、列事实、SHA-256）——该输出即真实资料验收记录。
- `tests/fixtures/xlsx-writer.ts` 写出各 spec 所需的工作簿形态（共享与内联单元格、存储与压缩条目）；它仅供测试使用，不试图成为电子表格库。
- 本包 tsconfig 的 references 恰好列出其源码导入的项目（`vendor/cordis`、`vendor/schemastery`、`core/tools`、`util/values`）；仅测试使用的包无需 reference。

</details>

**运行时不变量：** 不发布 companion。本包自身的不变量——读取被在打开描述符上核对的字节上限约束、靶点级只由实测表头含靶点列的来源构建、三种互斥来源状态绝不取空结果形态、limitations 永不为空——均由本包测试断言。
