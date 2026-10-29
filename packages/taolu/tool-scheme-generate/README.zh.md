---
description: "从清单声明的模板生成方案草稿 docx：在四道自检门下以人填变量与 AI 物料填充槽位，供组合或配置 taolu_scheme_generate 工具的部署使用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-scheme-generate

[English](README.md) | 中文

## 概述

本包执行一个有界的操作：用调用方提供的人填变量与 AI 物料填充清单模板的声明槽位，通过四道自检门证明产出文档，并把草稿 docx 写入配置的输出目录。填充是 run-aware 的——Word 拆到多个 `<w:t>` run 的标记在段落拼接文本上匹配并原位改写——且每次调用都重新校验模板字节与清单的 SHA-256。缺失槽位填规范占位文本「待定——需人工补充」，草稿标「含待定项」；引擎绝不为过门虚构值。价格、周期、交付承诺等商务文本逐字来自模板、别无出处，草稿是内部评审件，绝不自动外发。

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

在需要从模板语料生成方案草稿的会话中挂载本插件。所有字段均为必填，因此部署显式声明自己的路径与上限，而不是继承隐藏的默认值；任何资产不可用时激活即响亮失败。

### 组合

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-scheme-generate'
  config:
    templatesDir: /srv/taolu/assets/scheme/templates
    manifestPath: /srv/taolu/assets/scheme/manifest.json
    outputDir: /srv/taolu/output/scheme-drafts
    maxValueChars: 8192
```

### 配置

| 字段 | 必填 | 含义 |
|---|---|---|
| `templatesDir` | 是 | 按清单相对路径存放模板 docx 的目录，原位读取、绝不复制。不存在默认值；目录缺失在激活时失败 |
| `manifestPath` | 是 | 模板清单：每个模板的 id、相对路径、文件名、SHA-256、字节数与三类槽位清单（花括号变量、人填标记、AI 标记） |
| `outputDir` | 是 | 草稿写入目录；激活时必须已存在 |
| `maxValueChars` | 是 | 单条注入值的字符上限；激活期拒绝超过协议上限 8192 的配置 |

激活时加载清单并核对每个模板文件的存在性与字节数；每次调用的读取再证明模板字节的 SHA-256，填充只消费通过证明的字节。

### 输入与槽位契约

模型以清单中的 `templateId`、`values` 映射（键：花括号变量名如 `研究对象`，或人填标记原文如 `[数据集]`）与 `aiMaterials` 映射（键：AI 标记原文如 `[英文名]`）调用 `taolu_scheme_generate`。槽名封闭于该模板的清单条目——多给的键以 `INVALID_INPUT` 拒绝。未填、填空白或填占位文本本身的槽位以「待定——需人工补充」填充并列进自检报告。注入值先做 XML 转义（`&` `<` `>`），换行转为 run 内 `<w:br/>`，值不得包含花括号对或该模板的任一声明标记。

### 结果状态

| 状态 | 含义 |
|---|---|
| `generated` | 每个槽位都是真实值；四道自检门全绿；草稿已写入 |
| `generated_with_pending` | 至少一个槽位为待定占位；门全绿、草稿已写入，结果列出待定槽位 |

### 失败与恢复

每种失败携带稳定代码：`INVALID_INPUT`（模板 id 为空或超长、槽名越出清单、值非字符串或越界、值含花括号对或声明标记）、`TEMPLATE_UNKNOWN`（id 不在清单）、`TEMPLATE_MISSING`（配置路径或模板文件缺失）、`TEMPLATE_INTEGRITY`（字节与清单 SHA-256 或字节数不符）、`MANIFEST_INVALID`（清单无法读取、解析或违反语义不变量）、`SELF_CHECK_FAILED`（门红——不写任何文件）、`OUTPUT_UNWRITABLE`（草稿写入失败）。激活后被替换的模板会在下一次调用时完整性证明失败，而不是悄悄填充漂移的字节。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点击展开</summary>

本节解释填充与自检如何工作；可观察行为已在[使用本包](#use-this-package)完整覆盖。

### 设计概念

本包是方案生成链路的引擎行：页面组装请求，模型按调研上下文提供槽位值，而本工具是唯一接触文档的位置。填充算法移植自 `scripts/template-standardize.ts`（已在交付语料上验证，其中 110 个标记跨 run 拆分）；脚本不是包、不能跨界 import，因此算法以包内模块的形式落在这里。

### 源文件地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、激活检查、工具与投影注册 |
| [`src/engine.ts`](src/engine.ts) | 值转义与换行转换、run-aware 段落替换、标记扫描、JSZip 读取/重打包 |
| [`src/templates.ts`](src/templates.ts) | 清单形状与语义校验、激活检查、逐次调用的 SHA-256 证明读取 |
| [`src/generate.ts`](src/generate.ts) | 填充编排与四道自检门 |
| [`src/result.ts`](src/result.ts) | 分状态结论、待定声明、批注范围声明 |
| [`src/tool.ts`](src/tool.ts) | 工具 schema、模型 JSON 边界的槽位纪律、草稿写入、展示 |
| [`src/projection.ts`](src/projection.ts) | 客户端读取的 `taoluScheme` Session 投影单元 |
| [`src/wire.ts`](src/wire.ts) | 协议上界、清单/结果/报告校验 schema、投影 schema |
| [`src/config.ts`](src/config.ts) | 必填字段配置 schema 及其上限校验 |

### 四道自检门

1. **structure（结构）**——重打包的 docx 可重新打开，`document.xml` 逐字节回读一致，非空段落数不变，`<w:t>` 标签配平。
2. **zero_residue（零残留）**——正文无存活的声明标记、无 `{{`/`}}` 序列。注入值内的方括号文本（如 PubMed 字段限定 `[MeSH Terms]`）是合法内容，不在此范围；声明标记不可能藏进值里，因为输入校验已拒绝它们。
3. **slot_closure（槽名封闭）**——应用的槽位集合恰为清单条目声明的集合，且提供的键无一越界。
4. **count_alignment（计数对齐）**——每个声明标记在原文至少出现一次且替换次数恰好相等，原文的通用标记集合恰为声明标记集合——模板携带未入清单的标记、或清单声明了正文没有的槽位，都在这里失败。

残留检查范围仅正文（`word/document.xml`）：`word/comments.xml` 中的标记列入报告的 `commentsResidue`，绝不悄悄填充、也绝不悄悄丢弃。

### 待定策略

值为缺失、空白或恰为规范占位文本的槽位以「待定——需人工补充」填充，在报告 `slots` 中记 `pending: true` 并列入 `pendingSlots`；结果状态变为 `generated_with_pending`，结论与限制声明点名这些槽位。引擎不存在任何虚构值的代码路径。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当包契约不够用时读这些页面。

- [工具注册表](../../core/tools/README.zh.md)——把抛出失败转为持久错误身份的执行管线。
- [MR 目录工具](../tool-mr/README.zh.md)——本包沿用的配置、投影与 Loader 组合模式的姊妹包。
- [包地图](../../README.zh.md)——本包所属的分组布局。

-----

<a id="model-experience"></a>
## 模型体验

### taolu_scheme_generate 工具

#### 模型看到什么

模型看到一个 `taolu_scheme_generate` schema：必填的 `templateId` 字符串与两个开放对象映射——不存在路径、输出文件名或格式字段可填。描述声明槽位封闭（多给的键被拒绝）、待定占位策略（引擎绝不虚构）、四道自检门，以及「价格与承诺文本逐字来自模板、草稿是内部评审件绝不外发」的边界。结果文本给出结论（存在待定槽时含「含待定项」）、草稿路径与字节数、模板 SHA-256、逐槽填充计数、门摘要与限制声明；同样的事实以校验过的 `meta` 传输，这正是方案页通过 `taoluScheme` 投影键折叠的记录。`generated_with_pending` 结算保持自己的呈现状态，而不是被读作失败。

#### Token 影响

schema 增加一个必填与两个可选属性。结果长度取决于模板的槽位数量（受清单的每模板槽位上限约束）与固定的逐字段保留上界，与模板字节数无关，且不携带任何文档正文。

#### KV 缓存影响

前缀稳定：本工具不注册系统提示词段落，启用它不会改变相对未挂载组合的关键词文本。只有挂载或卸载插件才会改变工具目录。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

这些限制定义了结果描述什么、以及包何时缺席。

- **草稿是内部评审件**——价格、周期、交付承诺文本是模板原文逐字措辞；本工具既不生成也不修改它们，绝不把草稿发往任何地方，每个结果的第一条限制都写明这一点。
- **待定槽位是占位，不是内容**——`generated_with_pending` 草稿把未完成槽位标出待人工补全；引擎绝不虚构值（PMID、数据集编号或任何其他）来让零残留门变绿。
- **残留检查仅覆盖正文**——`word/comments.xml` 中的标记列入 `commentsResidue` 与限制声明，绝不填充；交付语料中有一个模板（`转录组/肿瘤/肿瘤10+方案`）携带此类批注标记。
- **值内方括号文本收窄残留证明**——因为合法值可含 `[MeSH Terms]` 式限定符，零残留门证明的是声明标记与花括号对的缺席，而非一切方括号形态字符串；清单的填充前对齐检查才是兜住未入清单模板标记的那道。
- **清单逐次调用重读**——会话中替换的清单在下一次调用生效；激活期的字节数核对与逐次调用的 SHA-256 证明把模板字节钉在清单上。
- **仅在服务组合齐全处挂载**——缺少 `tools`、`sessionProjections`（以及 `dsh-tools` 注入的 `systemPrompt` 服务）时 fiber 保持 pending，工具与键都不存在。
- **缺失或漂移的资产响亮失败**——激活在路径缺失或字节漂移时拒绝组合；不会悄悄降级为部分语料。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

`tests/real-templates.spec.ts` 原位读取仓库的真实模板语料（资产根取 `TAOLU_SCHEME_ASSETS_DIR`，默认 `assets/scheme`）：固定乳腺癌填充 `14DAY/14天文献计量学1档2.8w` 的用例（含其模板 SHA-256），并以待定占位横扫全部 46 份模板，对照语料的 110 个跨 run 拆分标记证明 run-aware 填充、并证明 `转录组/肿瘤/肿瘤10+方案` 的批注标记报告；在没有资产的机器上自行跳过。单元 spec 在任何机器上运行，使用 `tests/fixtures/docx-writer.ts` 写出的 fixture 文档——段落是 run 文本数组，因此 spec 能以 Word 的方式把标记拆到多个 run。

</details>

**运行时不变量：** 不发布伴生组件。run-aware 填充、槽位封闭、待定策略与四道门由本包 spec 断言，工具注册表的 schema 校验在每次执行时拥有输出检查。
