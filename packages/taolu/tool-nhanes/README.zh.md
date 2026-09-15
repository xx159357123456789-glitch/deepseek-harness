---
description: "为 taolu 工具提供有界的 NHANES 变量字典子串查表与实测字段报告。"
kind: "package-library"
---

# @deepseek-ai/dsh-tool-nhanes

[English](README.md) | 中文

## 概述

把 NHANES 变量字典收敛成一个有界且确定的问题：这个子串匹配到哪些变量名，以及这个字典实际携带哪些字段。本包在原位读取部署配置的 `nhanes-variables.json`——文件绝不复制进仓库——对读到的字节取 SHA-256，并实测它所报告的结构：记录数、去重变量名数、模块数与字段清单。无论匹配与否，每个结果都携带实测的 `dictionaryFields` 与常备的 `limitations`，因为字典不携带调查周期、年份、数据集文件名与 CDC URL：匹配数永远不是"某课题存在 NHANES 数据"的证据，查表也绝不编造字典缺失的事实。本包不注册任何东西、不持有状态、不访问网络与模型。

## 目录

- [使用本包](#use-this-package)
- [API](#api)
- [模型体验](#model-experience)
- [已知限制与待办](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

它是**库，不是服务或插件**：没有 `ctx`、不注册任何东西、不持有状态，并且每次查表都重新读取配置的文件，因此被替换的字典会以新版本被读到。

```ts
import { inspectNhanesDictionary, lookupNhanesVariables } from '@deepseek-ai/dsh-tool-nhanes'

const config = {
  dataPath: 'D:/data/nhanes-variables.json',
  maxFileBytes: 32_000_000,
  maxRecords: 20_000,
  maxQueryChars: 200,
  maxMatches: 5,
  maxFieldChars: 200,
} as const

const result = await lookupNhanesVariables('blood pressure', config)
result.matchCount        // matching records; never a data-availability claim
result.dictionaryFields  // the seven field names measured from the file
result.limitations       // what this result does not establish

await inspectNhanesDictionary(config)  // the structure alone: fields, counts, sha256, read time
```

查询会先去空白，再只作为变量名称字段的大小写不敏感子串进行匹配；空查询或超界查询在读文件之前就被稳定错误拒绝。

<a id="api"></a>
## API

| 导出 | 职责 |
|---|---|
| `lookupNhanesVariables(query, config)` | 那一个有界问题：匹配、实测字段清单、来源标识与常备限制。 |
| `inspectNhanesDictionary(config)` | 仅实测结构：字段、记录数、去重变量名数、模块数、来源标识。 |
| `readNhanesDictionary(config)` | 结构加上查表所匹配的类型化行。 |
| `matchNhanesRows(rows, query, maxMatches, maxFieldChars)` | 变量名字段上的确定性子串匹配，含行有界与截断。 |
| `validateNhanesQuery(query, config)` | 去空白后的查询，或稳定的 `INVALID_INPUT` 拒绝。 |
| `assertNhanesConfig(config)` | 对每个无法产出可读查表的配置字段报错并点名。 |
| `nhanesStandingLimitations(structure)` | 由实测结构加给每个结果的限制行。 |
| `buildNhanesLookup(query, structure, matchSet)` | 查表所用的信封组装；供重新包装的消费方使用。 |
| `TaoluNhanesConfig`、`TaoluNhanesLookup`、`TaoluNhanesMatch` | 配置、结果信封与单行有界匹配。 |
| `TaoluNhanesDictionary`、`TaoluNhanesDictionaryRow`、`TaoluNhanesDictionaryStructure`、`TaoluNhanesDictionarySource` | 读到的字典、单条类型化记录、实测结构与来源标识。 |
| `TaoluNhanesMatchSet`、`TaoluNhanesLookupStatus`、`TaoluNhanesError`、`TaoluNhanesErrorCode` | 匹配集、两种状态与稳定错误标识。 |
| `TAOLU_NHANES_TOOL_NAME`、`TAOLU_NHANES_META_VERSION`、`NHANES_DICTIONARY_FIELDS` | 信封标识与七个经确认的字段名。 |

<a id="model-experience"></a>
## 模型体验

无，因为本包只对配置的本地字典回答调用方给出的子串查询，不注册提示词、工具 schema 或会话事件；其结果的每一处模型可见用途都由消费方拥有。

#### KV Cache 影响

不直接导致失效；把查表结果放进请求的消费方，拥有对它的一切改动。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

- **字典不携带调查周期、年份、数据集文件名或 CDC URL**——实测的七个字段（所属 Category、数据模块、变量名称、英文简介、中英文详情、调查人群）就是它的全部，因此 `matchCount` 是本字典内部的子串计数，永远不是"某课题存在 NHANES 数据"的证据。每个结果都在 `limitations` 里声明这一点，查表也绝不编造缺失的事实。周期级或数据集级的字典是另一种数据资产，不是被本字典藏起来的字段。
- **匹配只做名称子串**——其余六个字段不参与检索，变量名是列代码而非临床术语，代码中不含查询词的课题不会命中。
- **模式漂移即响亮失败**——记录未携带恰好七个已知字段名的字典以 `INVALID_DICTIONARY` 拒绝；适配改名或扩展的字典是一次刻意的代码变更，绝不是静默重映射。
- **每次查表都重新读取并重新取哈希**——每次调用约 6.4 MB 读取加 SHA-256，数十毫秒，因此被替换的字典总会以新版本被读到；缓存推迟到有消费方需要时再做。
- **结果行按设计有界**——单次结果至多携带 `maxMatches` 行、每字段至多 `maxFieldChars` 字符；`matchCount` 仍统计每条匹配记录，`matchesTruncated` 声明行是否被丢弃。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

`tests/fixtures/dictionary.json` 是真实七字段模式下的十条合成记录；`tests/nhanes.spec.ts` 守住诚实信封与有界拒绝，`tests/real-dictionary.spec.ts` 钉住部署字典的实测结构——14,395 条记录、12,667 个去重变量名、450 个模块、7 个字段及文件的 SHA-256——并在配置的文件存在时运行真实查询，不存在时自行跳过。Cordis 工具注册与入口归属（建议售前，待用户确认）由架构工作流负责，不属于本包。

</details>

**运行时不变式：** 不发布伴随文件。本包不拥有事件流或可变运行时数据；一次查表只是其配置、查询与配置文件的纯函数，因此基于夹具与部署字典的单元测试就是全部检查。
