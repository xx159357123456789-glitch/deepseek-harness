---
description: "针对一次客户请求，从经 manifest 校验的套路目录快照中推荐至多三条套路卡，或以如实说明缺什么的诚实引导态作答，供组合或配置 taolu_topic_recommendation 工具的部署使用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-topic-recommendation

[English](README.md) | 中文

## 概述

本包回答一个有界的售前问题：哪些目录套路适配这一次客户请求。模型以疾病以及任何已知的预算、方向提示或 MVP 参数调用 `taolu_topic_recommendation`；结果携带至多三条套路卡，含目录自己的价格、周期、推荐理由、话术与基准 PMID，或六种诚实引导态之一，指明需要先确认什么。它绝不编造套路、绝不改写目录文案、绝不承诺发文或数据适配。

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

在需要按部署的套路目录快照推荐 taolu 套路的会话中挂载本插件。快照路径是必填配置，因此部署显式声明自己的数据来源，而不是继承隐藏的默认值；文件必须在激活时就存在且与其 manifest 匹配。

### 组合

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-topic-recommendation'
  config:
    catalogSnapshotPath: C:/deploy/topic/catalog-snapshot.json
```

快照的旁车 `<name>.manifest.json` 必须与其同目录；manifest 的 SHA-256 钉住本工具所服务的确切字节。

### 配置

| 字段 | 必填 | 含义 |
|---|---|---|
| `catalogSnapshotPath` | 是 | `dsh-taolu/catalog-snapshot@1` 格式的导出目录快照的文件系统路径。不存在默认值；路径空白、文件缺失或被篡改都会在激活时失败 |

### 结果状态

| 模式 | 含义 |
|---|---|
| `routine_recommendation` | 至多三条排序后的套路卡，每条逐字携带目录自己的价格、周期、推荐理由、客户话术与基准 PMID |
| `needs_budget_confirmation` | 未提供预算，或没有已审核套餐覆盖该预算；引导语要求补充预算，绝不猜测 |
| `needs_manual_consultation` | 预算达到 10 万元及以上；引导语转人工专家，不提供标准化套餐 |
| `needs_disease_confirmation` | 疾病与科室都没有产出候选；引导语要求提供标准疾病名称 |
| `needs_disease_library` | 疾病候选没有已入库的套路证据；候选或暂挂证据绝不会被推荐 |
| `needs_catalog_completion` | 已识别可行疾病方向，但匹配的在售套路未完成正式知识卡；引导语要求先补齐 |

### 失败与恢复

每个失败都带稳定码：`INVALID_CATALOG_SNAPSHOT`（配置路径空白、不可读或 manifest 校验失败——激活时检查，因此组合拒绝加载），或 `INVALID_INPUT`（请求未通过有界 schema：字段超长、枚举越出词表或携带未知键）。参数类型错误会更早在注册表自身的参数校验处失败，码为 `INVALID_ARGS`。调用方中止以注册表的中止身份了结；重试是一次新调用。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点击展开</summary>

本节解释工具如何校验、推荐与渲染；可观察行为已完整覆盖于[使用本包](#use-this-package)。

### 设计概念

本包是研究工作台套路推荐模块的接线切片：自身不持有任何推荐逻辑。`@deepseek-ai/dsh-topic-recommendation` 库从校验过的快照计算一切；本包只拥有面向模型的边界——有界请求 schema、信封身份与渲染。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、激活检查、工具注册 |
| [`src/config.ts`](src/config.ts) | 必填路径配置 schema、空白检查与经 manifest 校验的加载 |
| [`src/wire.ts`](src/wire.ts) | 协议边界、带上游归一化的请求 schema、结果信封 schema |
| [`src/tool.ts`](src/tool.ts) | 工具 schema、运行、模型可见文本、呈现 |
| [`src/errors.ts`](src/errors.ts) | 注册表负责归一化的稳定带码错误 |
| [`src/types.ts`](src/types.ts) | 配置类型 |
| [`src/constants.ts`](src/constants.ts) | 工具名与信封版本 |

### 请求处理

- 请求 schema 逐字段镜像上游 `RecommendationRequest`，并在引擎运行前应用其归一化：文本去首尾空白、`data_quality_flags` 排序去重、两个药物列表按首次出现顺序去重。
- 只有 `disease` 必填；其余每个字段都默认到引擎自己的"未知"值，因此省略的字段绝不会变成编造的事实。
- 每次调用都服务正式（可直接给客户看的）卡片契约，因此没有预算的请求返回预算确认引导而不是卡片。
- 引擎结果逐字透传：信封只增加 `tool` 与 `metaVersion` 两个身份字段，渲染只在目录文案外加结构性字段标签。

### 数据模型

快照只在激活时读取一次：文件字节经哈希并与 manifest 的 SHA-256 比对，格式标签与各表行数经断言，解析后的目录驻留内存。一次调用不执行任何文件 I/O 与网络请求；更换目录的部署导出一份新快照并重启。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当本包契约不够用时，阅读这些页面。

- [套路推荐库](../topic-recommendation/README.zh.md)——本工具包装的引擎、目录读取路径与快照加载器。
- [工具注册表](../../core/tools/README.zh.md)——把抛出的失败转化为持久错误身份的执行管线。
- [包地图](../../README.zh.md)——本包所属的组布局。

-----

<a id="model-experience"></a>
## 模型体验

### taolu_topic_recommendation 工具

#### 模型所见

模型看到一份 `taolu_topic_recommendation` schema，唯一的必填字段是 `disease`；其余十四个字段——`department`、`intent`、`direction_hint`、`target_if`、`budget_w`、`has_own_data`、`data_quality_flags`、`customer_message`、`mvp_only`、`mvp_route_type`、`study_drugs`、`comparison_drugs`、`target_event` 与 `target_soc`——均为可选，并默认到引擎的未知值。其描述说明答案来自部署的经 manifest 校验的目录快照、卡片文案逐字来自目录、本工具绝不承诺发文或数据适配。结果文本携带引擎写下的引导语（若有）、每张卡的排名、价格、周期、推荐理由、话术与基准 PMID，以及常设声明；同样的事实以校验过的 `meta` 形式携带，含 `tool` 与 `metaVersion` 身份字段。

#### Token 影响

schema 新增一个必填与十四个可选属性。结果长度受 Top3 卡数上限与逐字段 wire 上界约束，而不是快照的 142 条路线；引导态结果完全不携带卡片文本。

#### KV 缓存影响

前缀稳定：本工具不注册任何系统提示段，因此启用它不会改变相对省略它时组合的提示文本。只有挂载或卸载插件才会改变工具目录。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

这些限制界定结果描述了什么、以及本包何时缺位。

- **推荐不等于承诺**——卡片陈述的是目录自己的价格、理由与话术；每条结果的常设声明都说明它不构成发文、录用或数据一定适配的承诺。
- **仅有快照数据源**——本工具只服务 manifest 钉住的那份导出；它绝不连接飞书实时目录，部署通过导出新快照并重启来更新答案。
- **始终应用正式卡片契约**——每次调用都以 `formal_only` 运行，因此没有预算的请求回答 `needs_budget_confirmation` 而不是非正式卡片；上游引擎的非结构化调试模式不对外开放。
- **方案正文只随元数据走**——渲染文本展示每张卡的理由与话术；更长的 `customer_solution` 与 `operator_solution` 渲染稿随校验过的 `meta` 携带，留给方案页面消费。
- **无会话投影**——本包不注册任何投影键；Web 卡片从原始事件与持久化的结果元数据派生，工作台页面若要投影需在后续工作自行添加。
- **请求上界是协议上限**——逐字段最大值的存在是为了让输错的参数不会变成无界载荷；它们远高于业务词表，且不是部署可调项。
- **仅在服务被组合处挂载**——缺少 `tools`（以及 `dsh-tools` 注入的 `systemPrompt` 服务）时 fiber 保持 pending，工具不存在。
- **快照缺失或不可校验即大声失败**——激活拒绝该组合；绝不静默退化成过期或残缺的目录。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

spec 读取仓库内真实快照 `assets/topic/catalog-snapshot.json`，其字节由旁车 manifest 的 SHA-256 钉住，因此引擎答案是确定的；`tests/tool.spec.ts` 钉住了 肺癌 / 4.5 万 / 单细胞 场景的实测模式，更换导出会大声失败。wire schema 的结果侧在每次组合调用时经注册表校验，并在回放时驱动呈现窄化。

</details>

**运行时不变量：**不发布 companion。请求上界、上游归一化、逐字透传与激活时的 manifest 校验由本包 spec 断言，工具注册表的 schema 校验在每次执行时负责输出检查。
