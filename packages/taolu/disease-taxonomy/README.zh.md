---
description: "为 taolu 工具提供疾病名称规范化：家族 taxonomy、同义词查找、疾病同一性、复合病名拆分与匹配等级。"
kind: "package-library"
---

# @deepseek-ai/dsh-taolu-disease-taxonomy

[English](README.md) | 中文

## 概述

一份疾病 taxonomy 及其上的纯查找，供各自需要匹配、拆分或改写病名的 taolu 工具共享。该表命名五个家族与二十一个规范疾病，每个疾病带有指称它的别名、容易与之混淆但不同的疾病、以及绝不能与之混为一谈的疾病。查找把调用方的写法解析到规范条目、比较两个名称是否同一、把一段复合描述拆成单个名称，并给出文本提及某目标的强度。本包不注册任何东西、不读取文件、不访问网络。

## 目录

- [使用本包](#use-this-package)
- [API](#api)
- [模型体验](#model-experience)
- [已知限制与待办](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

它是**库，不是服务或插件**：没有 `ctx`、不注册任何东西、除了从传入的表派生出的查找表之外不持有状态。

解析忽略大小写与首尾空白，因此 `RA` 与 `  ra  ` 抵达同一条目。表不认识的名称原样返回而不是被拒绝，这让调用方可以把未匹配的输入留在自己的路径上。

```ts
import { computeMatchLevel, getSynonyms, isSameDisease, splitDiseaseNames } from '@deepseek-ai/dsh-taolu-disease-taxonomy'

isSameDisease('类风湿关节炎', 'RA')            // true
isSameDisease('类风湿关节炎', '骨关节炎')       // false: a sibling, not the same disease
splitDiseaseNames('类风湿关节炎（RA）、骨关节炎（OA）')
// ['类风湿关节炎', '骨关节炎', 'OA', 'RA']
computeMatchLevel('类风湿关节炎、骨关节炎', getSynonyms('类风湿性关节炎'))  // 2 (MATCH_PRIMARY)
```

`buildLookupTables(families)` 从调用方提供的表派生查找表，因此部署可以扩充词汇而不必分叉查找逻辑；每个函数都把该查找表作为可选的末位参数。

<a id="api"></a>
## API

| 导出 | 职责 |
|---|---|
| `DISEASE_FAMILIES` | 随包发布的表：家族名 → 规范疾病名 → 其 `aliases`、`related_but_different` 与 `excludes`。 |
| `buildLookupTables(families)` | 派生一张家族表所蕴含的同义词表、排除表与反向别名表。 |
| `getSynonyms(name, lookup?)` | 某疾病的精确同义词；表不认识时返回 `[name]`。 |
| `getExpandedSynonyms(name, lookup?)` | 提供给即将生成更多内容的调用方的同义词。 |
| `isSameDisease(query, target, lookup?)` | 两个名称是否指同一疾病。 |
| `splitDiseaseNames(text)` | 一段复合描述拆成单个名称，去重，按首次出现顺序。 |
| `computeMatchLevel(text, synonyms)` | 文本提及某目标的强度：`MATCH_NONE` 0、`MATCH_SECONDARY` 1、`MATCH_PRIMARY` 2、`MATCH_EXACT` 3。 |
| `DiseaseRelations`、`DiseaseFamily`、`DiseaseFamilies` | 该表的类型，便于消费方声明自己的表。 |
| `DiseaseLookup` | 派生出的查找表，供只构建一次并复用的调用方使用。 |
| `MatchLevel` | `computeMatchLevel` 返回的 `0 \| 1 \| 2 \| 3` 标度。 |

<a id="model-experience"></a>
## 模型体验

无，因为本包只规范化交给它的疾病名称，不注册提示词、工具 schema 或会话事件；其查找结果的每一处模型可见用途都由消费方拥有。

#### KV Cache 影响

不直接导致失效；把解析出的名称或同义词列表放进请求的消费方，拥有对它的一切改动。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

- **随包发布的表只覆盖 21 个疾病**——本包移植的来源命名五个家族与二十一个条目，而实际规范化病名的部署面对更广的词汇。`buildLookupTables` 是扩展点；该表之所以是数据模块，正是为了让部署提供自己的表。扩充随包发布的表属待办。
- **`related_but_different` 被携带但从不读取**——查找只回答同一性、拆分与匹配等级，三者都不查它。它被移植是因为该表要与来源逐条比对；做同义词扩展的消费方可以直接读取它。
- **只做结构化匹配**——名称经大小写折叠与去空白后按字符串相等匹配，从不在名称内部做子串匹配，因此 `糖尿病` 不匹配 `糖尿病肾病`。这个排除是有意的：并发症不是该疾病。
- **`strip()` 跟随 Python**——移植版移除 Python `str.strip()` 所移除的控制分隔符，而不只是 JavaScript `String.trim()` 所移除的空白。在特殊输入上把本包的去空白与 `trim()` 对比的调用方会看到差异。
- **分隔符模式保留了一个不可达分支**——`合并有` 在备选序列中位于 `合并` 之后，因此永不匹配，`合并有` 会被拆成 `合并` + `有`。这个怪癖从来源保留并由夹具钉住；它不是本处要修的缺陷。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

`tests/fixtures/equivalence.json` 记录原始 Python 模块的答案，`tests/taxonomy.spec.ts` 据此断言移植版。用 `py -3 packages/taolu/disease-taxonomy/tests/fixtures/generate_fixtures.py` 重新生成；出现不一致意味着移植版错了，因此要修移植版而不是夹具。

</details>

**运行时不变式：** 不发布伴随文件。本纯库不拥有事件流或可变运行时数据，其结果只是表与参数的函数，因此基于夹具的单元测试就是全部检查。
