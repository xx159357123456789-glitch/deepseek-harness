---
description: "为组合、配置或调试 qa_answer、qa_triage、qa_phenotype_source、qa_knowledge 及 taoluQa 投影的部署，提供基于部署自有 qa-service 检出目录的方案答疑工具。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-qa

[English](README.md) | 中文

## 概述

本包把某一个部署的方案答疑服务以四个工具暴露给模型：`qa_answer` 读取一份方案文档或一条客户提问，能由已审核知识条目回答的给出答复，其余给出转办；`qa_triage` 把一条提问归入该服务的七类之一；`qa_phenotype_source` 把表型的参考文献解析为 PMID；`qa_knowledge` 列出该服务会据以答复的已审核条目。每个工具都是某个既有端点函数加一层校验边界；它们都不自行分类、检索、门控或组装答复。服务端的知识、规则与数据不进入本仓库：插件按路径加载部署自己的检出目录，只复制该服务返回的内容。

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

在需要按部署自有服务答复方案问题的会话中挂载本插件。所有上限均为必填，因此部署显式声明自己的边界，而不是继承隐藏的默认值。

### 组合

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-qa'
  config:
    qaServiceRoot: /srv/taolu/qa-service
    maxTextChars: 30000
    maxAnswerItems: 64
    maxKnowledgeEntries: 256
    maxPmids: 128
    maxFieldChars: 4096
```

### 配置

| 字段 | 必填 | 含义 |
|---|---|---|
| `qaServiceRoot` | 是 | qa-service 检出目录，本插件从其 `src` 模块加载。不存在机器或仓库默认值；不可用的路径在激活时失败 |
| `maxTextChars` | 是 | 单条请求文本的字符上限。受该服务自身 `MAX_TEXT_LENGTH` 封顶，即其 HTTP 端点对同一批函数施加的同一上限 |
| `maxAnswerItems` | 是 | 一次 `qa_answer` 结果保留的答复条目数；计数仍取服务的真实总数，记录会声明被截断 |
| `maxKnowledgeEntries` | 是 | 一次 `qa_knowledge` 结果保留的条目数，截断规则相同 |
| `maxPmids` | 是 | 一次 `qa_phenotype_source` 答复可解析的 PMID 数。更长的答复以 `PMID_OVER_BOUND` 失败，而不是返回被裁短的清单 |
| `maxFieldChars` | 是 | 单个字段保留的字符数，并受该字段 schema 声明的协议上限进一步压低 |
| `maxAnswerFileBytes` | 是 | 一次 `qa_answer` 调用读取的单个方案文件的字节上限。在打开文件前即校验，因此超限文件永远不会进入请求文本 |

激活时还会对每个上限校验其读取方与 schema 所施加的上限，因此配置无法产出本包自身校验会拒绝的载荷。检出目录还必须带有 `src/docx.ts`：`qa_answer` 通过服务自带的零依赖读取器读取 docx 材料，缺少该模块的检出目录会在激活时以 `SERVICE_ROOT_MISSING` 失败。

### 工具

| 工具 | 服务函数 | 返回 |
|---|---|---|
| `qa_answer` | `src/answer.ts` 的 `answerPackage`（docx 文件另经 `src/docx.ts` 的 `readDocx`） | 每个提取出的问题一条：结果、答复草稿或转办去向与原因、适用的边界与提示原文、以及其依据条目 id |
| `qa_triage` | `src/triage.ts` 的 `triage` | 七类分类、其下一步动作、清单，以及可能的方案体检发现 |
| `qa_phenotype_source` | `src/phenotype.ts` 的 `phenotypeSource` | 唯一解析到一篇文献的参考文献 PMID，除此之外不加任何内容 |
| `qa_knowledge` | `src/server.ts` 的 `revisionOf` 与 `src/store.ts` 的 `listPublicEntries` | 已审核条目，以及读取它们时所依据的知识文件修订号 |

`qa_answer` 有两条给出材料的途径：`text` 用于粘贴的方案或问题清单，`files` 用于已保存的方案文件路径（每次调用至多 16 个）。文件按顺序在编号标题下合并，随后接上粘贴文本，构成服务据以提取问题的唯一请求文本——因此上传了 docx 的调用方只需给出其保存路径，不必复述文档内容。只读 `.docx`、`.txt` 与 `.md`；docx 贡献正文段落、带作者与所评论段落的批注，以及脚注、页眉页脚——客户的问题常常正在这些位置。

### 失败与恢复

每个失败都带稳定错误码：`SERVICE_ROOT_MISSING`、`SERVICE_UNLOADABLE`、`SERVICE_FAILED`、`SERVICE_RESULT_INVALID`、`FEISHU_CREDENTIALS_MISSING`、`MODEL_PATH_UNSUPPORTED`、`INVALID_INPUT`、`PMID_OVER_BOUND`、`FILE_TYPE_UNSUPPORTED`、`FILE_UNREADABLE`、`FILE_TOO_LARGE`、`CANCELLED`。三个文件类错误码属于请求而不属于服务：扩展名不在允许集合内、Host 读不到该文件、以及文件超过 `maxAnswerFileBytes`，都是本适配器对一个请求的拒绝答复。服务抛错时沿用其自身消息；服务返回超出其公开契约的值时，失败信息给出出错字段路径。激活后被移除的检出目录只让受影响的调用失败，而不会静默改读其他内容。

客户端视图是 `taoluQa` 投影键。它折叠四个工具名的持久 `tool/call` 与 `tool/result` 事件，按 call id 关联，并给出最近一次运行与待决计数。没有结果落地的调用在会话运行中呈现为 `running`，会话不再运行后呈现为 `interrupted`；它永远不会被呈现为已完成。卸载插件会同时移除四个工具与该键。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部细节 — 点击展开</summary>

本节说明工具如何触达服务；可观察行为已在[使用本包](#use-this-package)中完整覆盖。

### 设计思路

本包是适配层，只承担他人能力的 Consumer 角色。分类、检索、边界门控、答复组装与表型检索只有一个权威——部署的 qa-service——该权威不在本包重复。本包拥有的是边界：配置校验、模块加载、请求上限、对每次服务返回的 schema 校验、保留上限，以及投影。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`Config`、激活校验、工具与投影注册 |
| [`src/service.ts`](src/service.ts) | 唯一触达 qa-service 之处：检出目录检查、动态导入、调用前置条件、返回校验 |
| [`src/convert.ts`](src/convert.ts) | 由已校验的服务返回到有界记录的四组转换 |
| [`src/tool.ts`](src/tool.ts) | 四个工具的 schema、运行结果、模型可见文本、呈现 |
| [`src/projection.ts`](src/projection.ts) | `taoluQa` 折叠与 running/interrupted 读法 |
| [`src/result.ts`](src/result.ts) | 持久信封与失败到状态的映射 |
| [`src/wire.ts`](src/wire.ts) | 协议上限，以及模块、持久与 wire 三层 schema |

### 适配规则

- 请求文本只校验、不改写。问题提取会读取调用方的空白与换行，此处做 trim 会改变服务产出的读法。
- 服务自身的字段只复制、不派生。条目的结果、其转办去向与原因、其所引用的边界原文、表型的 PMID，都按服务产出的样子进入记录；本包不新增高风险布尔、不新增匹配判定、也不自行总结。
- 读取任何字段前先校验服务返回。qa-service 模块是外部、独立演进的模块，其返回值属于模块边界：schema 容忍服务新增的键，并要求本包读取的每一个键，因此改名会显式失败，而不会读到 `undefined`。
- 截断必须声明、绝不静默。条目清单或字段文本被裁剪的记录保留服务自身的总数、置截断标记，并追加一条说明被裁内容的限制行。
- 不发布服务的模型路径。qa-service 依据其自身进程环境中的 `OPENAI_API_KEY` 在模型路径与本地路径之间选择，本插件既不设置凭据也不传递凭据。服务在模型路径上产出的读写以 `MODEL_PATH_UNSUPPORTED` 报告，而不是被改标，因此成功结果的 `engine` 恒为 `local`。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当本包契约不够用时，可读以下页面。

- [GBD 可行性工具](../tool-gbd/README.zh.md) — 本组的姊妹工具，也是 `taoluQa` 单元遵循的投影形态。
- [工具注册表](../../core/tools/README.zh.md) — 把抛出的失败转成持久错误身份的执行流水线。
- [会话投影注册表包](../../session/session-projection/) — `taoluQa` 单元注册所针对的注册表。
- [新增一个工具](../../../docs/cookbook/adding-a-tool.zh.md) — 本包遵循的工具包约定。
- [包地图](../../README.zh.md) — 本包所属的分组布局。

-----

<a id="model-experience"></a>
## 模型体验

### 工具 schema

#### 模型看到什么

模型看到生成的 [`qa_answer` schema](../../../docs/tool-catalog.zh.md#deepseek-aidsh-tool-qa) 及其三个姊妹工具：各带一个必填字符串参数，`qa_knowledge` 不含任何参数；不存在可填的路径、条目 id、知识文本或查询语言。`qa_answer` 取方案文档或提问，`qa_triage` 取待分类文本，`qa_phenotype_source` 取一条点名某个表型的提问。每个结果文本给出服务达到的读法、逐条结果及其答复草稿或转办去向与原因、适用的边界与提示原文，以及记录自身的限制；同一批事实以已校验的 `meta` 供客户端使用，因此没有客户端需要解析散文。

#### Token 影响

每个工具新增一个属性或不新增。结果长度取决于配置的条目与字段上限，而非知识库规模；转办类读法不返回任何答复文本。

#### KV Cache 影响

前缀稳定：插件不注册系统提示段落，因此启用它相对于省略它的组合不会改变提示文本。只有挂载或卸载插件会改变工具目录。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

这些限制界定了结果描述的范围，以及本包不拥有的部分。

- **按路径加载某一个部署的检出目录** — 插件从配置目录导入 `src` 模块，因此目录布局不同的检出会在激活时失败。加载依赖 Node 自带的 TypeScript 类型擦除，这也是适配层既不为服务做构建、也不起子进程的原因。
- **只发布本地规则路径** — 为自有模型路由设置了 `OPENAI_API_KEY` 的部署会让 qa-service 走模型路径，此后每次该路径上的读法都以 `MODEL_PATH_UNSUPPORTED` 失败。该服务公布的质量数字（含误答率）描述的是本包所暴露的本地路径。
- **取消只在本适配层的边界处被观察到** — 服务函数不接受取消信号，因此调用中途到达的中止无法打断它；适配层在加载前、加载后、调用后各检查一次信号，并且不发布任何部分转换的读法。
- **表型路径需要宿主凭据与服务工作自己的网络客户端** — 它从进程环境读取 `FEISHU_APP_ID` 与 `FEISHU_APP_SECRET`，并经服务自身的 fetch 触达飞书与 PubMed，而不经过 harness 的 web 能力缝。缺少任一变量时，工具在调用服务之前就以 `FEISHU_CREDENTIALS_MISSING` 失败。
- **知识库的事实源在部署自己的存储中** — `qa_knowledge` 报告服务知识文件当前持有的内容。刷新该文件是服务自己的同步任务，不是本包的工具。
- **工具目录与生成器接线待办** — 本包的工具尚未被采集进 `docs/tool-catalog.md`，`scripts/gen-tool-catalog.ts` 也尚未登记本包。该集成与其生成目录行是另一项改动。
- **仅在所需服务已组合处挂载** — 缺少 `tools` 与 `sessionProjections` 时，fiber 保持待决，工具与投影键均不存在。
- **docx 以文本抵达服务，而非经由服务自带的文件入口** — `qa_answer` 用服务的 `readDocx` 读取 docx，并把该读数合并进请求文本，因此抽取是在文本上进行的。qa-service 自带的 `intakeFromPaths` 还多做一件事：按批注作者角色把批注映射成问题，并把我方审核者的批注排除在问题列表之外。本适配器的路径因此把每条批注都当作材料：在一份随仓库发布的方案模板上，它提出四个问题，而服务的 intake 提出两个。服务能找到的问题一个都不会丢（`tests/consistency.spec.ts` 针对真实检出目录钉住了这一点），但需要作者角色读法的部署应当调用服务的 intake 路径，本包不加载它。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>供维护者参考的工作上下文 — 点击展开</summary>

一致性测试把本适配层对一份夹具文档的读法与仓库之外某个 qa-service 检出目录里的 `node scripts/answer.ts` 输出作比对；部署没有该检出目录时，它会带着打印出的原因自跳过。

</details>

**运行时不变式：** 不发布伴生包。本包自身的不变式——请求上限不高于服务自身的文本上限、读取任何字段前先校验服务返回、保留值处于其配置上限与协议上限之内、投影的待决集合只减不增——由本包测试断言；投影所依赖的事件关系（`tool/call` 与 `tool/result` 按 call id 关联）由 `@deepseek-ai/dsh-agent-loop` 拥有并运行时校验，不在本包。
