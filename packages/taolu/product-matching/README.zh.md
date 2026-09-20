---
description: "自 yunying 决策树 1:1 移植的确定性售前产品匹配；数据编译进包的纯库。"
kind: "package-library"
---

# @deepseek-ai/dsh-product-matching

[English](README.md) | 中文

## 概述

本包把 yunying 售前产品推荐移植为纯 TypeScript 库：`matchProducts` 走毕业、发文、课题申报、学技能决策树并安全兜底到人工科研评估；`relevantProductIds`/`productRelevanceReason` 划定客户版相关产品边界；`fundPath` 按身份给出基金申报路径。产品目录（含报价）与基金规则编译进包；无运行时 IO、无 config、无语言模型调用。Python 预言机测试逐字段钉住移植等价性。

## 目录

- [使用本包](#use-this-package)
- [模型体验](#model-experience)
- [已知限制与待办](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

本包是**库，不是服务或插件**：没有 `ctx`、不注册任何东西、运行时不读取文件、不访问网络。

```ts
import { fundPath, matchProducts, productRelevanceReason, relevantProductIds } from '@deepseek-ai/dsh-product-matching'
import type { ClientProfile } from '@deepseek-ai/dsh-product-matching'

// The six V1-required fields; every later field is optional with the upstream default.
const profile: ClientProfile = {
  role: '硕士在读',
  disease: '三阴性乳腺癌',
  goal: '毕业',
  data_situation: '有测序数据',
  budget: '10W内',
  timeline: '1年内',
  has_degree_delivery: '是',
}

const matches = matchProducts(profile) // primary + alternatives, or the manual-review fallback
const relevant = relevantProductIds(profile) // customer-visible ids in DISPLAY_ORDER
const reason = productRelevanceReason(profile, 'shuobo') // one customer-facing sentence
const funds = fundPath(profile) // proposed fund categories for the profile's role
```

业务字符串——身份名、枚举答案、推荐理由、约束句、报价——是数据而非 UI 文案，逐字保留上游中文表述。决策树、相关性规则与每一条目录取值都 1:1 移植自 `D:\claude\yunying`（`core/product_matcher.py`、`core/product_relevance.py`、`config/products.yaml`、`config/fund_rules.yaml`）；`tests/oracle.spec.ts` 用原始 Python 实现的落盘输出回放 37 个画像 fixture，逐字段断言相等，含每一条 reason 与 constraint 文案。

<a id="model-experience"></a>
## 模型体验

无，因为本包是编译数据之上的确定性决策树库；它不注册提示词、工具 schema 或会话事件，画像与匹配结果的每一处模型可见用途都由消费方拥有。

#### KV Cache 影响

不直接导致失效；把画像或匹配结果放进请求的消费方，拥有对它的一切改动。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

- **目录与基金规则是编译时快照**——`src/products-data.ts` 与 `src/fund-rules-data.ts` 把 `D:\claude\yunying\config\products.yaml`（业务版本 `2026-07-31`）与 `config/fund_rules.yaml` 编译进包。上游 YAML 改动在有人重新编译这两个模块之前不会到达本包；这正是「报价与商务承诺以业务负责人更新为准」的落点——快照镜像业务负责人的更新，既不编造也不追踪。
- **网关端点与 UI 不在本包**——本包只提供确定性匹配库；推荐网关与客户端界面属于同一迁移的后续卡（`architect/plans/MIG-PRODUCT-MATCH-001.json` 把本卡范围限定在库本身）。
- **上游两处防御性检查被折叠**——上游 `_append` 的去重守卫（无任何调用点可达：每个分支至多追加一次同产品）与基金路径的类别过滤（编译数据使其恒可满足）已在模块 JSDoc 说明；预言机测试证明可达输入上输出完全相等。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

`ClientProfile` 移植自 `core/report.py` 的 frozen dataclass：前六个字段是上游 V1 的必填核心，其后每个字段都是可选的，因为上游 dataclass 给它们的默认值是 `''`（`grant_deadline_days` 为 `null`），字段缺席即取该默认值。`matchProducts` 镜像 `match_products`，`relevantProductIds`/`productRelevanceReason` 镜像 `core/product_relevance.py`，`fundPath` 镜像 `fund_path`。用上游 venv 解释器并在禁用字节码写入的前提下重生成预言机 fixture：`PYTHONDONTWRITEBYTECODE=1 D:\claude\yunying\.venv\Scripts\python.exe tests/oracle/run_oracle.py`——runner 通过 `sys.path` 注入只读上游源码，只写本包的 `tests/fixtures/oracle/expected.json`。

</details>
