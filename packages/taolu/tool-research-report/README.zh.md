---
description: "taolu 多库调研的终态结构化报告工具：模型每轮提交一次报告，校验通过的信封成为客户端会话卡片渲染的载荷。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-research-report

[English](README.md) | 中文

## 概述

本包向模型暴露一个工具 `taolu_research_report`：taolu 产品一次多库调研的**终态报告**。模型逐库调用研究工具（`taolu_gbd_feasibility`、`taolu_literature_feasibility` 及其同族）之后，把整轮结果提交到这里一次；校验通过的报文成为持久化工具结果信封（`tool/result.meta`），客户端据此渲染会话结果卡。包是**纯校验器**：不读任何外部数据源、不持有状态、不派生事实。唯一的权威是报文 schema 与协议上界。

## 目录

- [使用本包](#use-this-package)
- [工具](#the-tool)
- [模型体验](#model-experience)
- [已知限制与待办](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用本包

在需要让会话用一次报告收束整轮多库调研处挂载本插件。

```yaml
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-research-report'
```

包无可配置字段：库名册、字段上界与信封字节上界都是协议常量，不是部署可调项。

<a id="the-tool"></a>
## 工具

`taolu_research_report` 接受一份报告：

| 字段 | 必填 | 含义 |
|---|---|---|
| `topic` | 是 | 本轮调研主题，1..200 字符 |
| `libraries` | 是 | 1..8 条逐库记录，每库至多一条；库名取自闭合名册（`gbd`、`bibliometrics`、`geo`、`nhanes`、`mr`、`mimic`、`faers`、`tcga`） |
| `libraries[].status` | 是 | `完成` \| `部分完成` \| `失败` \| `未执行` |
| `libraries[].evidenceCount` | 是 | 该库贡献的证据条目数，0..9999 |
| `libraries[].summary` | 是 | 该库的调研结论，1..500 字符 |
| `libraries[].reason` | 条件 | 状态为 `失败` 或 `未执行` 时必填，至多 300 字符 |
| `conclusion` | 是 | 跨库综合结论，1..1000 字符 |
| `limitations` | 否 | 本轮未能确立的事项，至多 8 条、每条至多 300 字符 |

失败以稳定 code 报告：`INVALID_INPUT`（报文越出 schema：字段上界、状态规则或重复库规则）、`REPORT_OVER_BOUND`（序列化信封超过 64 KiB 协议上界）。

## 模型体验

<a id="model-experience"></a>

### 报告工具

#### 模型看到什么

工具 schema 声明字段集与全部枚举，边界由描述写明、由工具体执行——该 schema 方言不携带长度与数量关键字，因此 `parseReport` 是这些边界所依据的权威。描述写明"整轮一次调用"：逐库一条、失败与未执行必须给理由、并给出跨库结论与其限制。返回文本按库列举 `- gbd：完成，证据 12 条——<摘要>`，有理由时附 `原因：` 行，末尾是 `限制：` 块。客户端会话卡片从同一份持久化信封按结构渲染。

#### Token 影响

参数与返回都受字段上界约束：一次调用最多 8 库 × 800 字符加结论与限制，模型可见文本因此有界，远低于 64 KiB 信封上界。

#### KV Cache 影响

本包不注册系统提示段落；挂载或卸载只改变工具目录。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

- **宿主呈现器只出最小通用卡。** `presentCall` 以报告主题为待决卡标题，`presentResult` 返回最小完成卡；结构化结果卡由客户端从持久化信封渲染，宿主不重复绘制。报告卡的形态属于产品呈现层，宿主 presenter 保持纯函数。
- **本包不自带会话投影。** 会话卡片与右栏"检索历史"由客户端包 `@deepseek-ai/dsh-client-ui-taolu-research` 从工具事件与信封派生，不在本包。
- **预设挂载在另一派发行。** 本包不修改任何预设；四入口挂载与其组合断言扩展属于 `RESEARCH-CARD-001` 的接线行。
- **会话快照延后。** `snapshots/` 顶层语料暂无 taolu 案例，且 taolu profile 依赖部署专属输入（`TAOLU_*` 数据路径与模型密钥，CI 不可用）。本增量的替代证据是 `entry-composition` 组合测试、客户端组件 specs 与真实会话转录；快照案例另立卡。
