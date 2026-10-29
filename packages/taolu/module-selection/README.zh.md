---
description: "taolu 工作台的会话级模块勾选：taolu/modules 事件、taoluModules 投影、/modules 命令、taolu:modules 提示段，以及它驱动的技能可见性贡献。"
kind: "package-reference"
---

# @deepseek-ai/dsh-taolu-module-selection

[English](README.md) | 中文

## 概述

本包决定一个会话覆盖 taolu 工作台十二个调研模块中的哪几个。用户在命令面板逐行勾选，`/modules <all|id,id,…>` 整份替换勾选集合，一条仅入日志的 `taolu/modules` 事件把它记录下来，因此恢复与分叉都会还原同一范围。三个读取面读的都是这一个集合，谁都不自行推导：`taolu:modules` 提示段声明当前生效范围，技能可见性贡献拒绝未勾选模块的技能，`taoluModules` 投影供浏览器读取。全勾的会话既不渲染该段，也不过筛任何技能。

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

在需要按此方式限定范围的每个 agent 组合中挂载本插件。它只注册进宿主注册表、不发布任何自有服务，因此不需要 isolate realm，也不接受配置：十二个模块及其知识来源、技能、工具是产品事实，不是部署选择。

### 组合

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-skill'
- name: '@deepseek-ai/dsh-taolu-module-selection'
```

`systemPrompt`、`sessionProjections`、`skills` 是必需注入：缺少其一的组合会让本插件保持 pending，而不是只应用一半。`commands` 注册表是可选的：没有它时其余四项贡献照常工作，只是不存在 `/modules`。

### `/modules` 命令

| 输入 | 效果 |
|---|---|
| `all` | 勾选全部模块。日志中没有勾选记录的会话也是这一状态 |
| `gbd,mr` | 用且仅用这些模块整份替换勾选集合 |
| 其它 | 拒绝并列出合法 id；勾选集合不变 |

勾选集合是集合而非列表：参数中的顺序与重复无关，记录下来的值始终按导航顺序。在回合打开期间提交的勾选会保持 pending，直到下一个被接受的回合内 pre-step 落盘，因此同一步的请求与工具调用不会运行在中途改变的范围下；回合之间则立即提交。命令结果会说明四种结局中的哪一种发生：committed、queued、cancelled（清掉了一个相反的 pending 且日志集合本就一致）或 no-op。

### 技能可见性贡献

[`src/modules.ts`](src/modules.ts) 映射中的每个技能都受门控：某技能所属模块未勾选的调用方，既看不到会话目录里的该技能，也无法通过 `skill` 工具加载它。不在任何模块内的技能一律不受门控；没有 agent 的调用方——会话列表所做的冷会话目录读取——看到完整目录，因为休眠会话没有可施加的勾选。该贡献在每次注册表读取时求值而非缓存，因此勾选变化在下一次读取即生效，且不会让任何目录失效。

### `taoluModules` 投影

wire 值形如 `{ modules: string[]; pending: boolean }`：当前生效的勾选集合，以及是否有一个已提交但尚未落盘的勾选。读到该键缺失的读取方应理解为能力缺失（未组合本插件），而不是「什么都没勾选」。折叠在 `taolu/modules` 事件上 latest-wins，并按 command id 把 `/modules` 的 `command/run` 与其 `command/done` 配对；日志中没有勾选时折叠为全部十二个模块。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现内部——点击展开</summary>

本节说明四个读取面如何保持一致；可观察行为已在[使用本包](#use-this-package)中完整覆盖。

### 设计要点

一个集合决定一切。提示段、技能过滤与投影读的是同一个值——存在 pending 勾选时读 pending，否则读已落盘值——因此模型读到的措辞与它能加载的目录，在变更尚未落盘期间也不会互相矛盾。

### 源码地图

| 文件 | 角色 |
|---|---|
| [`src/index.ts`](src/index.ts) | 插件入口：`taolu/modules` 事件词汇，以及提示段、命令、投影、可见性四项注册 |
| [`src/modules.ts`](src/modules.ts) | 十二个模块及其知识来源、技能、工具，以及 `/modules` 语法与提示段渲染 |
| [`src/projection.ts`](src/projection.ts) | `taoluModules` 折叠及其 wire 值 |

### 决策

- **仅入日志、不上 surface。** `taolu/modules` 携带整份勾选集合而非增量：该规则让每个投影折叠的转移都极其廉价，并让每个被服务的值自描述。新增 `SessionEventMap` 成员属于词汇增长，`SESSION_FORMAT_VERSION` 因此不动；该事件刻意不带 `ignorable` 标记，否则不认识它的构建会按错误范围重建会话。这类构建会拒绝该日志，而这一既有后果正是预期失败。
- **提示段位置。** 该段取 `TEAM_POLICY` 位：在 persona 之后、每个按工具分节之前，因此范围先于它所约束的工具说明被读到。相同 order 按段名排序，因此共用位置不会带来不可预期的重排。
- **不裁工具目录。** 移除工具会让每次勾选变化都搅动请求前缀，而可见性接缝已经承担了约束中承重的那一半。留在目录里的 schema 不构成邀请：该段禁止调用它。
- **`phenotype-recommendation` 由独立的 `phenotype` 模块门控。** 方案答疑流水线会加载该技能，因此只勾 `qa` 不勾 `phenotype` 的会话看不到它——这一收窄正是模块范围在做它该做的事，默认全勾则两者都保留。技能树中的 `phenotype` 分支由此成为门控轴，不只是展示轴。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当本包契约不足以回答时，读这些页面。

- [技能注册表](../../skill/skill/README.zh.md) —— 本包贡献的可见性接缝。
- [会话投影注册表包](../../session/session-projection/) —— `taoluModules` 单元注册所对的注册表。
- [Plan mode](../../plan/plan-mode/README.zh.md) —— 本包沿用的「已落盘选择 + pending 至 pre-step」形态。
- [Tool skill 包](../../skill/tool-skill/) —— 可见性贡献收窄的目录与加载器。
- [包地图](../../README.zh.md) —— 本包所属的分组布局。

-----

<a id="model-experience"></a>
## 模型体验

### 提示段

#### 模型看到什么

只有当勾选集合窄于全部十二个模块时，模型才会看到 `taolu:modules` 段。该段逐行给出每个已勾选模块的中文显示名、id、知识来源、技能与工具，并以禁令收尾：未列模块的数据与结论不得作为答复依据、其技能不得加载、其工具不得调用。全勾时该段贡献空串，因此从不收窄范围的会话发出的提示，与在本包存在之前写成的提示逐字节相同。

#### Token 影响

该段每个已勾选模块占一行，全勾时完全不占。收窄勾选还会因被门控技能条目而缩短会话技能目录。

#### KV Cache 影响

常见情况下前缀稳定，且这是刻意的：工具 schema 从不随勾选变化，而保持全勾的会话根本不渲染该段。收窄勾选会改变该段文本并重发技能目录，这与任何其它携带状态的段所产生的提示变更相同。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

- **是提示段加目录过滤，不是执行级门禁。** 模型若调用未列出的工具，本包不会拒绝：该段禁止它，技能加载器拒绝被门控的技能，而 sandbox 与 approval 两条轴保持独立。执行级隔离在本轮被明确排除在范围之外。
- **工具目录成员身份不是范围。** 勾选模块对应的工具行未被组合时，该段仍会列出这些工具名；这些名字是产品词汇，不会对已组合的注册表做任何校验。
- **客户端的投影值类型在本包没有出口。** 工作台通过自己的投影表读取 `taoluModules`；本包的围栏内不含纯类型模块，因此客户端要么在本地声明该表项，要么等一个后续的 `./types` 出口。
- **暂无 keyless recorded-session 快照。** 以部署专属入口组合为测试替身：本包自有的 REAL Loader 组合 spec 端到端驱动命令、提示段、目录与加载器。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

本包的两个 spec 以文本方式读取其它正本而不是 import：客户端注册表提供十二个模块 id、导航顺序与中文显示名，各工具包的 `src/constants.ts` 提供工具名。这是刻意的——该映射不得获得对十五个部署可能并未安装的包的依赖——而且它对值导入会掩盖的那类漂移同样会失败。

</details>

**运行时不变量：** 不发布同伴包。本包自身的不变量——一个集合同时决定提示段、过滤与投影；pending 勾选在所约束的装配之前落盘；折叠在整值事件上 latest-wins——由本包测试断言，而投影依赖的事件配对（`command/run` 与 `command/done` 按 command id 关联）由 `@deepseek-ai/dsh-commands` 拥有并在运行时校验，不在本包。
