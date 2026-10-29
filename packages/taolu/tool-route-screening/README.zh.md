---
description: "针对一个疾病，用实时 PubMed 证据对十四条公开数据研究路线做绿/黄/红查重筛查并携带证据 PMID，供组合或配置 taolu_route_screening 工具的部署使用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-route-screening

[English](README.md) | 中文

## 概述

本包回答一个有界的问题：针对一个疾病，十四条公开数据研究路线各自有没有人做过。模型以一段英文疾病短语或带引号的扩展式调用 `taolu_route_screening`，可附带路线 id 子集与一段成文稿。每条路线定居为 `dsh-research-rules` 内核给出的绿/黄/红判定（含理由、PubMed 命中数与已读 PMID），或一行明确的 `failed`，说明检索未定居的原因；定居的零命中检索与失败严格区分。成文稿中每个数字若溯源不到本次运行的计数或 PMID，即以 `REDLINE_VIOLATION` 拒绝。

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

在需要按实时 PubMed 证据筛查研究路线的会话中挂载本插件。所有上限均为必填，因此部署显式声明自己的边界，而不是继承隐藏的默认值；只有 PubMed 基础地址带默认值，因为它是协议项（外部服务地址），不是部署选择。

### 组合

```yaml
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-route-screening'
  config:
    maxQueryChars: 512
    maxDraftChars: 32768
    pubmedRequestTimeoutMs: 30000
    pubmedMaxArticles: 5
    pubmedMaxTitleChars: 1024
    pubmedMaxAbstractChars: 8192
    pubmedMaxResponseChars: 1048576
```

该行要求 `web` 服务带一个 fetch 提供器（`dsh-web` 加 `dsh-web-fetch-http` 之类的提供器）；缺少它时 fiber 保持挂起，工具不会注册。

### 配置

| 字段 | 必填 | 含义 |
|---|---|---|
| `maxQueryChars` | 是 | 疾病检索词字符上限，协议上限 512 |
| `maxDraftChars` | 是 | 成文稿字符上限，协议上限 32,768 |
| `pubmedBaseUrl` | 否（默认 `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/`） | PubMed E-utilities 基础地址；部署覆盖可指向镜像或测试桩 |
| `pubmedRequestTimeoutMs` | 是 | 单次 PubMed 请求的协作超时，上限 120,000 毫秒 |
| `pubmedMaxArticles` | 是 | 每条路线读取的摘要篇数，上限 5——筛查规则只读结果的前 5 篇，读更多只会取回没有规则会读的证据 |
| `pubmedMaxTitleChars` | 是 | 每篇题名保留字符数，上限 1,024 |
| `pubmedMaxAbstractChars` | 是 | 每篇摘要保留字符数，上限 8,192 |
| `pubmedMaxResponseChars` | 是 | 单次 PubMed 响应读取字符数，上限 1,048,576 |

激活时还会把每个数值上限与本包的上限比对，因此配置无法产出本包读取器会拒绝的读取。

### 结果状态

每条路线行是下列之一：

| 状态 | 含义 |
|---|---|
| `green` / `yellow` / `red` | 路线筛查规则对已定居住宅证据的判定，带内核的理由文本、总命中数与已读 PMID |
| `failed` | 该路线的 PubMed 检索未定居（不可达、超时或响应不可读）；该行携带稳定码，以及仅检索步骤定居时的计数——绝不是判定 |

定居的零命中检索是一种筛查结论（规则给出 `red` 或 `yellow`），与 `failed` 行严格区分。即使每条路线都失败，调用在信封层仍为 `completed`；结论会清点失败数并声明它们不等于"没有人做过"。

### 失败与恢复

被拒绝的调用携带稳定码：`INVALID_INPUT`（疾病词为空、超界或含中日韩文本；路线子集为空或含未知 id；成文稿超界）或 `REDLINE_VIOLATION`（成文稿数字溯源不到本次运行的计数或 PMID，并点名违规数字）。逐路线检索失败是行上的数据，不抛出：`PUBMED_UNAVAILABLE`、`PUBMED_RATE_LIMITED`、`PUBMED_SERVER_ERROR`、`PUBMED_INVALID_RESPONSE` 或 `PUBMED_RESPONSE_OVER_BOUND`。调用方中止会把整个调用按注册表自己的 `AbortError` 中止。没有自动重试：失败的路线通过再次调用工具重筛，一次调用发出的请求绝不超出模型所点。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点击展开</summary>

本节解释工具如何筛查；可观察行为已在[使用本包](#use-this-package)完整覆盖。

### 设计概念

本包是已验收 `dsh-research-rules` 内核之上的接线层：它只拥有 PubMed 检索与工具注册，每个判定与每次红线拒绝都来自内核的 `classifyRoute` 与 `checkSection`。判定、阈值与理由文本都是内核的移植行为，此处刻意不重新解读。

### 源码地图

| 文件 | 角色 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、激活检查、工具注册 |
| [`src/config.ts`](src/config.ts) | 必填上限的配置模式与上限校验 |
| [`src/pubmed.ts`](src/pubmed.ts) | 查询组合、经 `ctx.web` 的有界 esearch/efetch 读取、定向 XML 字段读取器 |
| [`src/screening.ts`](src/screening.ts) | 运行：路线解析、逐路线证据读取与分类、成文稿的事实基础 |
| [`src/tool.ts`](src/tool.ts) | 工具模式、输出模式、模型可读文本、呈现 |
| [`src/errors.ts`](src/errors.ts) | 跨工具边界传递的稳定错误标识 |
| [`src/constants.ts`](src/constants.ts) | 工具名与信封版本 |

### 数据模型

每条路线的检索式为 `(<疾病检索词>)[Title/Abstract] AND (<路线证据检索式>)[Title/Abstract]`，疾病词逐字包裹——扩展式中的引号与布尔运算符是调用方自己的组合，绝不改写。目录条目未声明证据检索式的路线（文献计量）只检索疾病本身。`esearch` 提供总命中数与至多 `pubmedMaxArticles` 个标识符；`efetch` 随后恰好读取这些文章，按字符上限保留 PMID、题名与摘要。结果行携带判定、计数、已读 PMID、确切的检索式与检索时刻，因此报告中的每个数字都能溯源到它的查询。

### 读取与拒绝规则

- 计数为正却没有标识符是不一致的应答：该路线以 `PUBMED_INVALID_RESPONSE` 失败，而不是捏造判定。
- 缺 PMID 或题名的文章被丢弃，绝不带着虚构的字段上报；一个定居却一篇都留不下的文章步骤同样让该路线失败。
- 被提供器截断或超界的响应绝不解析：保留的前缀可能看起来像一份更小的完整应答。
- 成文检查只按本次运行的事实给叙述评分——每条已筛查路线的计数与已读 PMID——失败路线不提供任何事实，因此成文稿不能借失败路线之名引用数字。
- 文章正文由定向字段读取器读取，不是完整 XML 解析器：本包不新增 XML 依赖，且仅保留的三类元素（`PMID`、`ArticleTitle`、`AbstractText`）都按配置上限截断。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当本包契约不够用时读这些页面。

- [研究规则](../research-rules/README.zh.md)——本包接线的路线目录、筛查规则与红线检查。
- [工具注册表](../../core/tools/README.zh.md)——把抛出失败转成持久错误标识的执行管线。
- [包地图](../../README.zh.md)——本包所属的分组布局。

-----

<a id="model-experience"></a>
## 模型体验

### taolu_route_screening 工具

#### 模型看到什么

模型看到一个 `taolu_route_screening` 模式：必填的 `diseaseQuery` 字符串、可选的 `routeIds`（十四条目录 id 的子集）与可选的 `draftText`——没有 URL、阈值或证据文本字段可填。其描述声明：本工具按实时 PubMed 证据筛查路线、返回逐路线判定（含命中数与证据 PMID）、拒绝溯源不到的成文稿，且绝不承诺研究结果。结果文本给出清点结论、每条路线一行（判定或失败原因与证据锚点）、提供成文稿时的成文检查结果、以及常设限制；路线理由与判定标签为中文，与内核移植来源的目录一致。

#### Token 影响

该模式新增一个必填与两个可选属性。结果长度由十四行路线面板与各字段保留上限决定：摘要虽被读取以判定 GSE 凭证类结论，但绝不进入结果——结果只携带 PMID 与计数。

#### KV 缓存影响

前缀稳定：本工具不注册任何系统提示段落，启用它不会改变相对未挂载组合的提示文本。只有挂载或卸载本插件才会改变工具目录。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

这些限制界定结果描述的范围与本包缺位的时机。

- **判定是查重初筛，不是可行性**——绿/黄/红是目录规则对有界 PubMed 证据的读法；每次结果的限制都声明本调用绝不确立某条路线能做成研究，而 duplicate_check 路线（网络药理学、网络毒理学）恒为黄灯，待人工按具体药物/毒物查重。
- **仅有定居计数绝不产生判定**——文章步骤未定居的路线为 `failed`，即使其检索步骤报告了命中；反过来，定居的零命中检索是真实判定（按规则 `red` 或 `yellow`），绝不是失败。
- **无自动重试**——一个未定居的 PubMed 步骤使其路线失败并如实上报；恢复方式是发起一次新的工具调用，因此一次调用对每条被点路线至多发出两个请求。
- **中日韩疾病词被拒绝**——PubMed 筛查需要英文短语或扩展式，否则中日韩查询只会产出误导性的全红面板。
- **路线按序筛查**——十四条路线发出二十八个串行请求，让无凭证的 PubMed 速率保持礼貌；整面板的耗时由最慢的一条路线决定。
- **本切片没有 Session 投影**——结果栖身于工具结果及其渲染文本；`taoluRouteScreening` 投影键属于未来会折叠它的研究工作台卡片，而该卡片尚不存在。
- **只在服务齐备的组合中挂载**——缺少 `tools` 与 `web` 时 fiber 保持挂起，工具不会注册。
- **fetch 提供方的解码正文上限是部署前提**——每次 PubMed 读取都经过组合出的 `ctx.web` fetch 提供方，其 `maxBodyChars` 必须达到本包配置的 `pubmedMaxResponseChars`；提供方上限不足会截断每个大响应，路线随之定居为 `PUBMED_RESPONSE_OVER_BOUND` 而非判定。出厂 taolu 产品在其 [bundle 补丁](../../bundle/taolu-web/cordis.patch.yml)中把该提供方行重述为 2,000,000 字符。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作背景——点击展开</summary>

文章响应由定向字段读取器读取，而非 `fast-xml-parser`（姊妹包 `dsh-tool-gbd` 的先例）：本包是在没有依赖安装步骤的前提下新增的，读取器恰好保留三类元素并按配置上限截断，因此这是一个有意的取舍——用更少的 XML 覆盖面换零新增运行时依赖。所有规格都以 `ctx.web` 桩替身运行，无一触网。请求 URL、保留字段与逐路上限由 `tests/screening.spec.ts` 钉住，经 vendored Loader 的组合由 `tests/loader-composition.spec.ts` 钉住。

</details>

**运行时不变量：** 不发布伴随包。诚实失败规则、有界读取与红线拒绝由本包规格断言，工具注册表的模式校验在每次执行时拥有输出检查。
