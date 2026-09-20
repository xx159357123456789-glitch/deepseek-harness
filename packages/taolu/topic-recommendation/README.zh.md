---
description: "导出目录快照之上的套路推荐内核：manifest 校验的加载、目录读路径，以及从上游 Python 推荐器 1:1 移植的 Top3 推荐引擎。"
kind: "package-library"
---

# @deepseek-ai/dsh-topic-recommendation

[English](README.md) | 中文

## 概述

从上游 Python `RecommendationEngine` 1:1 移植而来的套路推荐内核。输入一份经 manifest 校验的目录快照，输出一份推荐结果：或是带客户版与运营版渲染的 Top3 套路卡，或是如实说明缺什么的 guidance 状态。疾病—路线候选配对、预算档位、评分与同分规则、活动与停售过滤、MVP测试与正式卡准入，以及全部业务文案，都与上游逐字段一致，并由 Python 预言机 fixture 钉住。本包不注册任何东西、不持有状态、不访问网络。

## 目录

- [使用本包](#use-this-package)
- [API](#api)
- [模型体验](#model-experience)
- [已知限制与待办](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

它是**库，不是服务或插件**：没有 `ctx`、不注册任何东西，所有输入都以参数到达。快照是唯一数据源，且快照必须与其 manifest 一起消费：先对文件字节做哈希并与 manifest 比对，再进入解析——过期或被篡改的导出会当场报错，而不是悄悄提供旧数据。

```ts
import { RecommendationEngine, SnapshotCatalogDatabase, readCatalogSnapshot } from '@deepseek-ai/dsh-topic-recommendation'

const snapshot = readCatalogSnapshot('C:/deploy/topic/catalog-snapshot.json')
const engine = new RecommendationEngine(new SnapshotCatalogDatabase(snapshot))
const result = engine.recommend({
  department: '呼吸科',
  disease: '肺癌',
  intent: 'unspecified',
  target_if: null,
  data_quality_flags: [],
  customer_message: '预算大概四万五，希望做单细胞',
  formal_only: true,
  budget_w: 4.5,
  direction_hint: '单细胞',
})
result.mode // 'routine_recommendation' or an honest guidance state such as 'needs_budget_confirmation'
result.cards[0]?.recommendation_reason // business copy, word-for-word the upstream wording
```

请求字段到达时已被校验：上游 pydantic 模型会剥离空白、排序 `data_quality_flags`、去重药物列表，本库与上游引擎一样信任这份规范化。

<a id="api"></a>
## API

| 导出 | 职责 |
|---|---|
| `readCatalogSnapshot(path, options?)` | 读取 `dsh-taolu/catalog-snapshot@1` 文件并对照 manifest 校验：先 SHA-256，再 format 与三表计数。 |
| `parseCatalogSnapshot(contents)` | 纯解析快照文本，带同样的忠实性断言与行级校验，不碰文件系统。 |
| `CATALOG_SNAPSHOT_FORMAT` | 每份被接受的快照与 manifest 携带的 format 标签。 |
| `SnapshotCatalogDatabase` | 上游 `CatalogDatabase` 在解析后快照上的读路径：`summary()`、`listRoutes({ active_only })`、`listDiseaseEvidence(diseases?)`、`listDepartmentDiseases(department)`，SQL 的过滤、分组与排序语义原样保留。 |
| `RecommendationEngine` | 移植后的决策内核；`recommend(input)` 返回 `RecommendationResult`。 |
| `RecommendationRequest`, `RecommendationCard`, `RecommendationResult` | 领域契约，与上游模型逐字段对应。 |
| `quality_flag_label(flag)` | 单条数据质量要求的人工标签；`manual:` 前缀转为需人工确认提醒。 |
| `QUALITY_FLAG_LABELS`, `ROUTE_FAMILY_LABELS` | 两张标签词表，与上游字典逐条对应。 |
| `_ROUTE_TAG_TERMS`, `_AI_TAG_TERMS` | 引擎匹配所用的路线家族与 AI 关键词表；保留上游命名以便逐行 diff。 |
| `CatalogRouteRow`, `DiseaseEvidenceRow`, `DepartmentDiseaseRow` | 快照原始行形状，对每条导出行实测而得。 |
| `TopicRecommendationConfig` | 未来组合注入的 `catalogSnapshotPath`。 |

<a id="model-experience"></a>
## 模型体验

无，因为本包只基于调用方提供的快照数据计算推荐结果，不注册提示词、工具 schema 或会话事件；推荐结果的每一处模型可见用途都由消费方拥有。

#### KV Cache 影响

不直接导致失效；把推荐结果放进请求的消费方，拥有对它的一切改动。

## 已知限制与待办

<a id="known-limitations-and-deferred-work"></a>

- **数据源仅限快照**——本移植只消费导出的 `assets/topic/catalog-snapshot.json`，从不连接飞书在线目录。上游「读不到在线数据时拒绝回退旧快照」的不变量，在这里表现为「只消费字节与 manifest 钉住的 SHA-256 及三表计数一致的快照」；其余一律在加载时失败。
- **只有读路径**——移植的是引擎需要的四个 `CatalogDatabase` 读取（`list_routes`、`list_disease_evidence`、`list_department_diseases`、`summary()` 的 `catalog_source` 部分）。写入、访问密钥、审计、咨询日志与同步运行在快照中没有对应物，全部缺席；因此 `summary()` 没有疾病别名计数，也没有最近同步元数据。
- **两个上游死代码未移植**——`_formal_route_focus_score` 与 `_mvp_route_order` 在上游全树零调用，移植选择省略而非携带死代码。
- **一组上游守卫按「可证不可达」折叠**——移植自身的准入与守卫代码证明每一条都死了，每个折叠点都内联写着证明：`formal_only` 蕴含有预算（结构化守卫先行返回）、结构化预算过滤蕴含选中价非空；Top3 切片蕴含名次只能 1–3（开场语与名次标签）；路线准入蕴含评分非空、交付周期非空；MVP 准入蕴含 `score_band` 与 `data_type` 非空；正式渲染时请求疾病为空蕴含科室非空（候选守卫），因此专业版开场与选题价值里的「当前科室」回退已死；`scoreRange` 的第三个捕获组在模式中不可缺省；`formatG` 的指数尾数由 `toExponential(5)` 生成、必然带小数点。预言机 fixture 钉住一切可达输入上的行为，移植在 `pnpm vitest run --coverage --coverage.include="packages/taolu/topic-recommendation/src/**" packages/taolu/topic-recommendation` 下保持 per-file 100% 语句/分支/函数/行覆盖。
- **当前快照上 `needs_data_confirmation` 不可自然触发**——每个有 approved 证据的疾病都还匹配至少一条零要求的在售路线，纯目录数据无法把候选集过滤到空。该分支由合成测试钉住；预言机通过引擎文档化的 `live_routes` 参数以真实路线覆盖它。
- **当前导出不含 MVP测试与待补文献路线**——预言机的 MVP 场景只能到达如实的「白名单为空」guidance，`待补文献` 排除由合成测试钉住。MVP 渲染路径本身由合成的 MVP 完整路线覆盖。
- **空白判断跟随 JavaScript，而非 Python**——文本空白判断使用 `String.trim()`，其空白集合与 Python 的 `str.strip()` 在奇异控制字符上不同；现有导出行与业务文案都不会触到这个差异。
- **请求规范化留在上游**——剥空白、排序标记、药物去重属于 pydantic 模型，不属于本库。未来的网关卡负责在调用 `recommend` 之前完成请求校验。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

预言机对 `tests/fixtures/oracle/{requests,expected}.json` 记录了上游 Python 引擎在 16 个场景下的答案，由 `tests/oracle/run_oracle.py` 生成。用源仓 venv 解释器再生成，并保持源仓只读（`PYTHONDONTWRITEBYTECODE=1`，sqlite 先拷贝到 `%TEMP%`）：

```sh
PYTHONDONTWRITEBYTECODE=1 D:/claude/yunying/.venv/Scripts/python.exe packages/taolu/topic-recommendation/tests/oracle/run_oracle.py gen --fixtures-dir packages/taolu/topic-recommendation/tests/fixtures/oracle
```

TypeScript 输出与 `expected.json` 出现任何字段差异，都意味着移植错了——修移植，绝不修 fixture。spec 的 Python 一侧在没有源仓 checkout 的机器上自行跳过；fixture 比对本身永远运行。引擎方法保留上游的 snake_case 命名，便于与 `topic_recommender/recommendation.py` 逐行 diff。运行时词表位于 `src/engine.ts`（经包根再导出），因为 `src/types.ts` 只放类型；单元套件把引擎每条分支都驱动到 per-file 100% 覆盖线，含每条折叠守卫的可达性证明。

</details>

**运行时不变量：** 不发布 companion。本纯库不拥有事件流或可变运行时数据，其结果完全是经校验快照与参数的函数，因此预言机与单元测试就是全部检查。
