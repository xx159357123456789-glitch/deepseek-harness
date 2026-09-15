---
description: "为组合、配置或调试 taolu_geo_feasibility 工具及其 taoluGeo 投影的部署，提供 GEO 数据集样本结构可行性判断。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-geo

[English](README.md) | 中文

## 概述

本包回答关于一个 GEO series 的一个有界问题：它有多少样本、按哪个 characteristics 字段分组、每组多少例。模型以 `GSE` 登录号调用 `taolu_geo_feasibility`；运行从 NCBI 读取 series matrix 元数据、在表达量表之前停止下载，并报告带关键词派生 control/disease 角色的分组构成。未测得任何东西的结果会说明自身的状态——所查地址没有 matrix 文件、请求未完成、内容不可读、或被配置上限拒绝——且这些状态没有一种与样本结构同形。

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

在制定方案前需要判断某个 GEO series 样本结构的会话中挂载本插件。所有上限均为必填，因此部署显式声明自己的边界，而不是继承隐藏的默认值。

### 组合

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-geo'
  config:
    ncbiEmail: !!js process.env.NCBI_CONTACT_EMAIL
    requestTimeoutMs: 15000
    cacheTtlMs: 604800000
    maxSamples: 5000
    maxMatrixBytes: 33554432
    userAgent: 'DSH-Tool-Geo'
```

### 配置

| 字段 | 必填 | 含义 |
|---|---|---|
| `ncbiEmail` | 是 | 随每个请求发送的联系地址，来源要求如此 |
| `requestTimeoutMs` | 是 | 单次出站请求的协作式超时；上限 120000 |
| `cacheTtlMs` | 是 | 单个进程内缓存条目的生命周期；上限 30 天 |
| `maxSamples` | 是 | 一次运行读取的样本条目数；上限 5000，即持久 schema 的边界 |
| `maxMatrixBytes` | 是 | 单次响应可传输的字节数，压缩与解压皆计；上限 64 MiB |
| `userAgent` | 是 | User-agent 令牌，与联系地址一起构成请求身份 |

激活时还会把每个上限与读取器自身执行的上限比对，因此配置无法产出本包自校验会拒绝的请求或载荷。

### 结果状态

| 状态 | 含义 |
|---|---|
| `mapped` | series matrix 已读取并解析；`totalSamples` 至少为 1，因为没有样本行的 matrix 属于 `parseError` |
| `notFound` | GEO 对所查询的 matrix 地址回答 HTTP 404；只针对该地址的陈述 |
| `networkError` | 请求未完成：超时、连接失败或其他非 2xx 应答；可重试 |
| `parseError` | 内容已到达，但不是可读的 gzip series matrix |
| `limitExceeded` | 内容已到达，但超出配置的 `maxSamples` 或 `maxMatrixBytes` 上限 |

mapped 结果携带 `totalSamples`、选定的 `groupingKey`、每组的计数与关键词派生角色，以及每个样本的标签、角色、标题与来源名称。未测得任何东西的结果携带 `detail` 且不含上述字段，因此没有失败路径与样本结构同形，也没有任何失败会被报告成零样本。

### 失败与恢复

来源失败是已结算的结果值，不是抛出的错误：outcome 字段区分它们，面向模型的文本说明每种状态不意味着什么——`notFound` 绝不会被读成「该数据集不存在」。失败永不入缓存，因此暂时失败后的重试一定会再次触达来源。非法的 `gseId`（必须匹配 `^GSE\d+$`）或 `gplId`（`^GPL\d+$`）在任何请求发出前即被拒绝，并以稳定错误码 `INVALID_INPUT` 结算为错误；调用方中止结算为 abort。客户端视图是 `taoluGeo` 投影键，它折叠本工具名的持久 `tool/call` 与 `tool/result` 事件并提供最新一次运行；已结算的来源失败在运行上保留其 outcome 并呈现为 `unavailable`。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节——点击展开</summary>

本节说明工具如何读取与判断；可观察行为已在[使用本包](#use-this-package)完整覆盖。

### 设计概念

本包同时承担同一能力的 Service Definition、Provider 与 Consumer 三个角色：一个有界的 series matrix 读取器、确定性的分组内核，以及同时消费两者的一个工具。读取器直连两个白名单内的 NCBI 域名，因为 matrix 是 gzip 二进制，`ctx.web` 接缝无法承载；每个请求都在本包内完成白名单校验、超时融合与字节封顶。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、激活校验、工具与投影注册 |
| [`src/matrix.ts`](src/matrix.ts) | URL 构造、白名单、有界 gzip 读取器、分组解析器 |
| [`src/cache.ts`](src/cache.ts) | MD5 键、TTL 过期的进程内映射缓存 |
| [`src/tool.ts`](src/tool.ts) | 工具 schema、抓取序列、结果并集、面向模型的文本 |
| [`src/projection.ts`](src/projection.ts) | `taoluGeo` 折叠与 running/interrupted 判定 |
| [`src/result.ts`](src/result.ts) | 持久化信封与状态映射 |
| [`src/wire.ts`](src/wire.ts) | 协议上限与持久/线边界校验 schema |
| [`src/constants.ts`](src/constants.ts) | 产品规则：control 指示词、分组窗口、出站白名单 |

### 数据模型

一次运行最多发出三次读取：先取不带平台的 series matrix；当查询声明了平台且上一步为 404 时，取该平台的文件；当仍然未命中时，读取 matrix 目录列表以发现平台文件。gzip 读取器以流式解压，按块执行压缩与解压双字节上限，并在 `!series_matrix_table_begin` 处切断传输，因此标记之后的表达量表永不被下载。只有 mapped 结果进入缓存；缓存键是所请求登录号的 MD5，与归档内核的派生方式完全一致。

### 产品规则

- 分组键是其不同取值最能区分样本的 characteristics 字段：在具有 2 到 20 个不同非空取值的键中，优先取值中含 control 指示词的键，其次取基数最接近 3 的键，再其次取更早的行。这是归档内核的启发式，原样沿用。
- 组的角色在其标签包含任一 control 指示词（`normal`、`healthy`、`对照`……）时为 `control`，否则为 `disease`；没有标签的样本携带空角色。**这些角色是关键词提示，绝不是临床分组。**
- 原始逐样本 characteristics 永不进入任何结果字段：解析器读取它们只是为了派生分组标签，结果只携带标签、角色、标题与来源名称。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当包契约不够用时，请阅读以下页面。

- [会话投影注册表包](../../session/session-projection/) —— `taoluGeo` 单元注册所依据的注册表。
- [工具注册表](../../core/tools/README.zh.md) —— 把抛出的失败转为持久错误标识的执行管线。
- [包总览](../../README.zh.md) —— 本包所属的分组布局。

-----

<a id="model-experience"></a>
## 模型体验

### 工具界面

#### 模型看到什么

模型看到 `taolu_geo_feasibility`：一个工具，必填参数是 `gseId` 字符串、可选参数是 `gplId`，其结果并集中 `mapped` 臂承载样本结构，每种失败状态各有独立一臂，说明发生了什么以及它不意味着什么。

#### Token 影响

工具 schema 只增加两个属性。mapped 结果的长度取决于所配置的样本上限而非来源规模，未测得任何东西的结果完全不携带样本文本。

#### KV Cache 影响

前缀稳定：本工具不注册系统提示段，因此启用它不会改变与不挂载它的组合相比的提示文本。只有挂载或卸载插件才会改变工具目录。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

这些限制界定了结果所描述的范围以及本包不做的事。

- **`notFound` 是关于所查询地址的陈述** —— 它绝不声称该数据集不存在、已撤回或没有样本，结果文本对此明确说明。
- **角色标签是归档内核的关键词启发式** —— 标签只要包含指示词就读为 `control`（含子串语义），因此角色是供人工核实的风险提示，不是临床分组。
- **缓存是进程生命周期的内存** —— 归档内核的磁盘缓存不予沿用：重启后重新下载，命中时报告原始检索时刻，且键使用所请求的登录号，因此发现选中平台的文件像归档内核一样缓存在裸 `GSE` 键下。
- **本包只读元数据** —— 不读表达值、不读 supplementary 文件、不读原始逐样本 characteristics；离开解析器的只有派生的分组标签、角色、标题与来源名称。
- **传输是本包自有的有界 fetch** —— `ctx.web` 接缝把响应体解码为文本，无法承载 gzip matrix，因此本包对两个白名单内的 NCBI 域名自行发请求；解压字节上限在解压过程中按块执行，两个字节上限都是部署在其下取值的协议天花板。
- **多平台 series 只报告一个平台** —— 目录列出所请求平台时取之，否则取第一个列出的文件；平台之间不合并，结果会说明它读取的是哪一个。
- **未结算的调用不等于完成的调用** —— 结果从未落地的调用在不再运行的会话中呈现为 `interrupted`；只有持久结果才结算一次运行。
- **仅在所需服务被组合处挂载** —— 缺少 `tools` 与 `sessionProjections` 时，fiber 保持 pending，工具与投影键都不存在。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>面向维护者的工作上下文——点击展开</summary>

本包把归档的 GEOAI 内核（`geo_sample_mapper.py` 与 `matrix_cache.py`）迁移为本仓库的工具包形态。确定性解析规则原样沿用；差异是刻意的。第一，归档读取器的 `except Exception: return []` 把网络故障报告成「没有 matrix 文件」；本能力携带封闭的结果并集——`notFound` 仅指 HTTP 404，传输与非 2xx 应答为 `networkError`，不可读内容为 `parseError`，配置上限拒绝为 `limitExceeded`——且目录读取失败不再能变成假的 `notFound`。第二，归档工具宿主不校验登录号；此处非法的 `gseId` 或 `gplId` 在任何请求发出前即被拒绝。第三，归档输出携带全部原始 characteristics 值；本能力丢弃它们，只保留派生的分组标签与角色，附标题与来源名称。第四，无标签的组携带空角色，而归档内核会将其标为 `disease`。第五，归档的磁盘缓存变为进程内的、有界的、TTL 过期的缓存，因为本包没有可配置的缓存目录，而隐藏默认值不是可配置边界。

</details>

**运行时不变式：** 不发布伴随文件。本包自身的不变式——没有失败路径与样本结构同形、非法登录号绝不抵达传输层、每个请求都在发出它的操作中通过白名单校验、缓存永不保留失败、以及未结算集合只会收缩的投影——由本包的测试断言；投影所依赖的事件关系（`tool/call` 与 `tool/result` 按调用 id 关联）由 `@deepseek-ai/dsh-agent-loop` 拥有并在运行时检查，不在此处。
