# WAVE1-RULES-001：研究路线规则与核验内核（移植自 yunying）

> **交接提示（2026-09-13）**：前一个实现者 `609449df` 在 `src/` 阶段停滞四轮后被停止，**`src/` 一个文件都没写**；夹具三件已完成并经架构师独立核验（`routes.json` / `screening.json` / `redline.json`），**不要重做**。
> 停滞前其收尾消息称「**13 routes**」，但架构师直接解析 `routes.json` 实测为 **14** 条，本卡与账本均已按 14 更正。**续做前先核对夹具的实际路线数，不要采信该数字。** 它报的用例数亦与实测有出入（称 filter 25，实测 24）——一律以夹具文件本身为准。

状态：待实现（夹具已完成）。派发日期：2026-09-13。

## 1. 目标与理由

产品当前把「研究路线」写死在各个工具里：`tool-gbd` 只认 GBD，`tool-literature` 只算文献量。而 yunying 早已把**路线本身做成目录**，用 `screening_rule` 字段分派筛选规则。

**这就是让其余路线近乎免费的通用机制**：13 条路线共用 4 个规则分支；机制到位后，加一条路线 = 加一条配置。

同时移植 `redline.py`——「LLM 论述里每个数字都必须能溯源到事实」的核验，这是已迁移的三个模块都**没有**的诚实性保证。

## 2. 源

| 源文件 | 行数（实测） | 依赖 |
|---|---|---|
| `D:\claude\yunying\config\snowball_routes.yaml` | 104 | 无（纯数据） |
| `D:\claude\yunying\core\snowball_catalog.py` | 28 | `yaml` |
| `D:\claude\yunying\core\snowball_screening.py` | 233 | `re`、dataclasses、`core.pubmed`、`core.snowball_catalog` |
| `D:\claude\yunying\core\redline.py` | 80 | `re`、`core.report.Section` |

**行数口径**：上表用 `Get-Content -Raw` + 计 `\n` 实测。`Measure-Object -Line` 在本环境**系统性少计**（它曾把 233 报成 193、把 80 报成 61），不得使用。

**两个未决依赖的处置**：
- `core.snowball_catalog`（28 行，YAML 加载）：其**数据**迁入本包的 TS 数据模块；**加载器本身不移植**（改为编译期模块）。`manual_requirements` 与 `regular_delivery_months` 两个非路线段**必须一并迁入**——它们同属该 yaml，且 `is_manual_snowball_requirement` / `standard_delivery_months` 会读。
- `core.report.Section`：**不移植**那个 Streamlit 报告契约；本包用**最小结构化输入**（叙述文本 + facts 数组）表达红线核验所需的一切。

源 HEAD：`cccbf3234a74e1cf61489d3d169dd18c4a9edc80`
归档副本：`.artifacts/source-snapshots/yunying.tar`

## 3. 移植范围

**A. 路线目录**（`snowball_routes.yaml` → 数据模块）
**14** 条路线（实测，非 13）：`transcriptomics`、`single_cell`、`spatial_transcriptomics`、`mr`、`mimic`、`nhanes`、`seer`、`gbd`、`faers`、`meta`、`bibliometric`、`clinical_ml`、`network_pharmacology`、`network_toxicology`。
每条含 `name` / `start_price_wan` / `price_text` / `evidence_query` / `screening_rule` / 可选 `green_minimum`。
另含 `manual_requirements`（7 项）与 `regular_delivery_months`（4 档）——**必须一并迁入**。

**B. 筛选规则分派**（`snowball_screening.py:99-133`）
`route.screening_rule` 有 **5 个取值**（实测去重）：`volume`、`geo_gse`、`direct_literature`、`database_literature`、`duplicate_check`；代码里有 **4 个分支**（`direct_literature` 与 `database_literature` 共用一个分支）。`volume` 阈值 300；`direct_literature`/`database_literature` 阈值默认 1，mr/meta 为 3。
配套：`extract_query_phrases`(`:66`)、`filter_relevant_articles`(`:78`)、`_has_route_evidence`(`:149`)、`_has_database_usage`(`:173`)、`_has_primary_disease_context`(`:138`)、`_DATABASE_ROUTES`(`:44`)、`_TITLE_DISEASE_ROUTES`(`:45`)、`RouteScreening`(`:13`)、以及 `:49-64` 的用法词表。

**C. 红线核验**（`redline.py:26-72`）
遍历 LLM 叙述文本里的每个数字，要求它出现在该章节 `facts` 的 `label`/`value`/`ref` 中。

## 4. 明确不移植

- `product_matcher.py` / `product_relevance.py`（产品决策树与报价）——**总计划 `PRESALES-PLATFORM-PLAN.md:9` 把「报价与商务边界」列为非目标**。
- `pubmed.py` / `public_evidence.py`——**产品已有** `packages/taolu/tool-literature/src/pubmed.ts`（17.9KB），不得重复实现。
- `validator.py`（依赖 LLM 翻译器）、`evidence.py`、飞书、Streamlit UI。

## 5. 目标形状

新纯库包：`packages/taolu/research-rules/`

```
src/index.ts        公开导出
src/types.ts        仅类型
src/routes.ts       14 条路线 + manual_requirements + regular_delivery_months（数据模块）
src/screening.ts    规则分派与证据判定
src/redline.ts      数字溯源核验
tests/*.spec.ts
tests/fixtures/     Python 原版生成的对照夹具
README.md / README.zh.md / README.i18n.yaml
```

**关键约束——不得制造包依赖**：`snowball_screening` 原本依赖 `core.pubmed.Article/SearchResult`。移植时**不要**依赖 `tool-literature`，而是在本包内定义筛选所需的最小结构化输入（它实际只读 title / abstract / 疾病上下文）。**先读代码确认真正读了哪些字段，只保留这些。**

**注册点与 allow 清单**（复审要求补全；全部用**具体路径，不用 glob**——上一片因账本写 glob 导致范围核查无法展开）：
1. 新增 `packages/taolu/research-rules/`：`package.json`、`tsconfig.json`、`src/{index,types,routes,screening,redline}.ts`、`tests/{routes,screening,redline}.spec.ts`、`tests/fixtures/generate_fixtures.py`、`tests/fixtures/equivalence.json`、`README.md`、`README.zh.md`、`README.i18n.yaml`
2. `tsconfig.base.json` —— **生成的 paths 区**（`// BEGIN generated package aliases` … `// END`），**必须跑 `pnpm run gen-tsconfig-paths`，不得手改**
3. `tsconfig.host.json` —— 加 references
4. `packages/taolu/README.md` + `.zh.md` + `.i18n.yaml` —— 组 README 的包表登记新包
5. `docs/module-graph.md` + `.zh.md` + `.i18n.yaml` —— 跑 `pnpm run gen-module-graph` 重新生成
6. `scripts/verify-package-readme-model-experience.ts` —— 加 `SENTENCE_MODEL_EXPERIENCE` 条目
7. `.agents/notes/**` —— 仓库规则要求非平凡改动同 PR 附 Agent Note（新包属非平凡）
8. `pnpm-lock.yaml` —— 仅在新包产生新 importer 时

`pnpm-workspace.yaml` 已通配 `packages/*/*`，无需改。

## 6. 硬性约束

- 纯函数库：不注入 `ctx`、不注册服务、不做网络请求、不依赖 LLM。
- **忠实移植，不"顺手改进"**。原版有明显缺陷的（如阈值默认值、词表），照搬并在 README 记录，不在本卡修。
- 不改动其他包；不触碰 `D:\claude\**`。
- 每个导出有 JSDoc（含 `@param`/`@returns`），注释英文。

## 7. 验收（可机械判定）

**V1 — 路线目录等价**：从 yaml 解析出的路线数、每条路线的全部字段值，与 TS 数据模块逐一相等。用脚本对照，输出差异数（须为 0）。

**V2 — 筛选行为等价（核心）**：用 Python 原版对构造的输入集运行 `classify_route`，导出 `(route_id, 文章集合) → RouteScreening` 夹具；断言 TS 移植给出相同 `status` / `reason` / `count`。
夹具**由 `tests/fixtures/generate_fixtures.py` 用 Python 源实测生成**，输入集须覆盖：
- **5 个 `screening_rule` 取值各至少 3 例**（`volume` / `geo_gse` / `direct_literature` / `database_literature` / `duplicate_check`）
- 每个 `green_minimum` 的**边界前 / 恰好 / 边界后**各至少 1 例
- `_DATABASE_ROUTES` 内与外的路线各至少 1 例
- `_has_primary_disease_context` 正例与反例各至少 1 例
- `_NEGATED_ROUTE_USAGE` 反例至少 1 例

**必须断言**：夹具总例数下限（≥ 60）；上述每个类别**至少 1 例存在**（逐类存在性断言），使空夹具或极小夹具无法通过；并报告每类实际例数与总数。

**V3 — 红线行为等价**：对含数字的叙述文本与 facts 集合，断言与原版相同的通过/拦截判定与警告文本。须含：数字在 facts 中、不在、多数字部分命中、以及无数字文本。

**V4 — 无重复实现**：确认未新增任何 PubMed/HTTP 客户端代码（grep 本包 `src/` 无 `fetch` / `http` / `XMLHttpRequest`）。

**V5 — 类型与构建**：`tsc -b` 退出码 0，报告原始输出。

**V6 — 无 emit 残留**：构建后 `git status --porcelain -- vendor packages` 无与 `.ts` 同级的新 `.js`/`.d.ts`/`.d.ts.map`/`.js.map`。

**V7 — 测试通过**：`pnpm vitest run packages/taolu/research-rules` 退出码 0。

## 8. 停止条件

- 行为等价夹具出现任何不一致 → 停止，**不得改夹具迁就实现**。
- 发现必须依赖 `tool-literature` 或引入新依赖才能完成 → 停止并报告。
- 需要改动第 5 节注册点以外的既有文件 → 停止并报告。
- Python 不可用导致 V1/V2/V3 无法生成夹具 → 停止并报告，改用源测试转译并说明弱化。

## 9. 报告要求

每个验收项的原始输出与退出码；实际改动的全部文件清单（含 mtime 窗口内所有文件）；夹具生成命令与用例数；未达成项如实标注。
