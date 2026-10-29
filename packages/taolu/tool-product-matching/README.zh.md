---
description: "taolu_product_match 工具：把一份客户画像送入编译内置的产品匹配决策树，逐字转述库的产品推荐与基金申报路径，供组合售前判断层的部署使用。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-product-matching

[English](README.md) | 中文

## 概述

本包向模型暴露一个工具 `taolu_product_match`：接受一份客户画像（售前表单的标签式答案），在编译内置目录上运行 `@deepseek-ai/dsh-product-matching` 的确定性决策树，并逐字转述库的输出——产品推荐及其报价、理由、交付、卖点、约束与能力标签，外加按画像角色建议的基金申报路径。工具不改写、不补全、不发明任何推荐：人工科研评估兜底以 `manual_review` 状态结算，明确表述为转人工。包是纯转述层：不读外部源、无状态、无配置。

## 目录

- [使用本包](#use-this-package)
- [工具](#the-tool)
- [模型体验](#model-experience)
- [已知限制与待办](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## 使用本包

在需要让会话把客户画像匹配成产品推荐处挂载本插件。

```yaml
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-product-matching'
```

包无可配置字段：产品目录与基金规则编译进 `@deepseek-ai/dsh-product-matching`（上游 YAML 加载器刻意未迁移），没有可指向的目录路径；字段上界是协议常量，不是部署可调项。

<a id="the-tool"></a>
## 工具

`taolu_product_match` 接受一个 `profile` 对象，逐字段镜像库的 `ClientProfile` 契约：

| 字段 | 必填 | 含义 |
|---|---|---|
| `role` | 是 | 客户角色，如 `临床医生`、`在校老师`、`硕士在读`、`博士在读`、`其他` |
| `disease` | 是 | 研究疾病（中文） |
| `goal` | 是 | 核心目标，如 `发文`、`毕业`、`晋升`、`课题申报`、`学技能`、`迷茫` |
| `data_situation` | 是 | 数据情况，如 `有测序数据`、`有临床数据`、`无数据` |
| `budget` | 是 | 预算区间 |
| `timeline` | 是 | 时间里程碑，如 `3个月内`、`半年内`、`1年内`、`1年以上` |
| 40 个可选字段 | 否 | `ClientProfile` 的其余全部字段（`experiment_condition` 至 `snowball_routes`）；缺省即上游默认值（`''`，`grant_deadline_days` 为 `null`），不是"未知" |

字段集与逐字段上界唯一存放在 `src/wire.ts`（`profileSchema`）：标签式字段至多 256 字符，自由文本与多选字段至多 2048 字符，`grant_deadline_days` 为 0..36500 的整数或 `null`。契约之外的键一律拒绝，因此上游新增画像字段会在本 schema 处响亮失败，直到 schema 学会它。

### 结果形态

| 状态 | 含义 |
|---|---|
| `matched` | 决策树命中至少一个产品推荐；`matches` 携带主推荐与备选，文案逐字来自库 |
| `manual_review` | 全部匹配均为人工科研评估兜底；画像转交科研老师。这是转人工，绝不是"没有合适产品"的判词 |

每个结果还携带 `fund_path`（按角色建议的基金类目，各类目资格条件逐字转述、供人工确认）与 `limitations`（常驻边界声明：报价以业务负责人更新为准、未填字段按上游默认参与决策树、基金条件以官方当年通告为准）。

### 失败与恢复

失败以稳定 code 结算：`INVALID_INPUT`（画像越出 schema：类型错误、字段越界或未知键）。参数 schema 本身拒绝的值——缺必填字段、结构层类型错误——更早结算为注册表的 `INVALID_ARGS`。

-----

<a id="model-experience"></a>
## 模型体验

### 产品匹配工具

#### 模型看到什么

模型看到一个 `taolu_product_match` schema，只有一个必填的 `profile` 对象；属性描述给出枚举答案（沿用上游中文原文）并写明工具体执行的字符上界。工具描述写明：所有推荐文案逐字来自产品匹配库；`manual_review` 结算表示转人工而非发明推荐；本工具不做商务承诺。返回文本打印状态、每条匹配的报价/理由/交付/卖点/约束/能力标签、按角色建议的基金路径及其资格条件、以及限制声明；同一组字段以校验过的 `meta` 落在持久化工具结果上。

#### Token 影响

schema 只增一个对象参数，其属性都是短标签；40 个可选属性完全可以不传。结果受协议常量约束：至多 8 条匹配、5 个基金类目、8 行限制，每个字段都有字符上界，远低于任何上下文顾虑。

#### KV Cache 影响

本包不注册系统提示段落；挂载或卸载只改变工具目录。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

- **目录与基金规则是库的编译内置快照**——报价、套餐与商务承诺以业务负责人的更新为准；本工具只转述快照，不发明也不跟踪其变化，每条结果的第一行限制都如此声明。
- **相关性边界留在库内**——`relevantProductIds`/`productRelevanceReason`（客户报告应展示哪些产品）不在本工具结果内；报告层需要时可直接调用库。
- **本包不自带会话投影**——目前没有客户端页面折叠产品匹配结果；`tool/result.meta` 上的持久化信封是唯一产物，投影属于渲染它的那张卡片。
- **预设挂载在另一派发行**——本包不修改任何预设；四入口挂载与其组合断言扩展属于 `JUDGE-WIRE-001` 的接线行。

**Runtime invariant：** 不发布伴随不变量。本工具不拥有自己的事件序列、注册表关系或可变数据关系：画像在工具边界校验一次，确定性决策树对同一画像算出同一结果，不存在第二个可能分叉的观察点。
