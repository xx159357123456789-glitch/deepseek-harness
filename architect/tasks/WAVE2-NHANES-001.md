# WAVE2-NHANES-001：NHANES 变量字典可行性工具（新 tool）

状态：待实现。派发日期：2026-09-13。

## 1. 侦察结论（决定了本卡的范围）

| 事实 | 证据 |
|---|---|
| 真实实现在 **taolu 的 HEAD**，工作树里是 5 行的退役桩 | `git show HEAD:src/app/api/nhanes/feasibility/route.ts` = 283 行；工作树 = 5 行，内容为 `legacyAgentRouteRetired('/api/nhanes/feasibility')` |
| **该实现是 LLM 驱动的 Next.js 路由** | 导入 `NextRequest/NextResponse` 与 `invokeLLMWithRetry`(`@/lib/dify-llm`)；`search/route.ts` 另导 `verifySurveyResults` |
| 其测试是 Playwright，不是单测 | `tests/nhanes.spec.ts` 导 `@playwright/test` |
| 唯一真实数据资产 | `public/nhanes-variables.json`（6.4MB / 14,395 条 / 变量名去重 12,667 / 450 个数据模块 / **字段恰好 7 个**）+ `assets/NHANES/Nhanes变量表.xlsx`（0.97MB） |
| **决定性缺口** | **无周期/年份字段、无数据集文件名、无 CDC URL**；含年份字样的记录仅 38/14,395（W0-A 实测） |

**因此在 agent 平台上**：那段 LLM 流程**由 agent 本身取代**，不需要移植。本卡只交付**知识库 + 确定性查表**。

## 2. 目标与诚实边界

交付一个 tool，回答一个**有界且诚实**的问题：

> **「这个子串匹配到哪些 NHANES 变量名，以及这个字典实际携带哪些字段」**

**它不能回答**「这个课题有没有 NHANES 数据」——因为字典里没有周期、没有数据集文件名、没有 CDC URL。**这是本卡最重要的约束**。

**硬性要求**：
- 结果必须**显式携带**字段清单与该字典的**声明限制**，使模型无法把 `matchCount` 渲染成"有数据"。
- 名称必须让误用难以发生（例如结果中带 `dictionaryFields` 与 `limitations`，而非只给 `matchCount`）。
- **不得**由工具自行编造周期、年份或 CDC URL 来"补全"。

## 3. 源

- 数据：`D:\claude\taolu\public\nhanes-variables.json`（6,430,642 B）、`D:\claude\taolu\assets\NHANES\Nhanes变量表.xlsx`（1,015,977 B）
- 逻辑参考（**只读参考，不移植其 LLM/Next.js 部分**）：`git show HEAD:src/app/api/nhanes/feasibility/route.ts`
- taolu HEAD：`10c3e2c55355ca683bbab329376923dad9e899b7`

## 4. 明确不移植

- `invokeLLMWithRetry` / `dify-llm` / `survey-verify`（SaaS 层 LLM 编排）
- Next.js 路由与 `NextRequest/NextResponse`
- Playwright 测试
- 工作树中的退役桩 `legacyAgentRouteRetired`

## 5. 目标形状

`packages/taolu/tool-nhanes/`，按 `tool-gbd` / `tool-literature` 既有形状。

**知识库路径由配置提供，不复制进仓库**（总计划 `:63`「数据不复制进仓库，一律原位只读」；与 `TAOLU_GBD_DATA_PATH` 同款）。配置至少：`dataPath`、`maxFileBytes`、`maxRecords`、`maxQueryChars`、`maxMatches`、`maxFieldChars`。**全部必填**。

**注册点**：`tsconfig.base.json`（跑生成器）、`tsconfig.host.json`、本包 `tsconfig.json`。

**入口归属**：矩阵 α 未分配。**建议给「售前」**（数据库可得性判断）。**须标注为待用户确认**。

## 6. 硬性约束

- 只读本地文件，零网络、零 LLM。
- 不改动既有包；不触碰 `D:\claude\**`。
- 每个导出有 JSDoc（含 `@param`/`@returns`），注释英文。
- README 自带 `## Known Limitations and Deferred Work`，**必须记录第 1 节的决定性缺口**。
- 不做全仓递归扫描（实测 120s 超时）。

## 7. 验收（可机械判定）

**V1 — 限制随结果同行（核心）**：断言结果对象**始终**同时含 `dictionaryFields`（实测应为 7 个字段）与 `limitations`；构造一个高 `matchCount` 的查询，断言结果中**不存在**任何可被读成"该课题有 NHANES 数据"的字段或文本。

**V2 — 字典结构与实测一致**：断言记录数 14,395、变量名去重 12,667、模块数 450、字段数 7 —— 与独立从此文件重算的结果相等（报告须给出重算命令与输出）。**若实测与这些数字不符，以实测为准并在报告中更正。**

**V3 — 真实数据验收**：对 `nhanes-variables.json` 做若干真实查询，记录命中数与来源文件 SHA-256、读取时间。

**V4 — 边界**：超长查询、空查询、超大文件、超记录数被有界拒绝。

**V5 — 类型与构建**：`tsc -b` 退出码 0，报告原始输出。

**V6 — 无 emit 残留**（在 V5 之后）：`src/**` 下无 `.js`/`.d.ts`/`.d.ts.map`/`.js.map`。

**V7 — 门禁**：`verify-tsconfig-paths --check` 与 `verify-module-graph --check` 退出码 0，diff 不超出本包与注册点。

**V8 — 测试通过**：`pnpm vitest run packages/taolu/tool-nhanes` 退出码 0。

## 8. 停止条件

- 发现必须编造周期/年份/CDC URL 才能给出有用答案 → 停止并报告（这正是本卡要避免的）。
- 需要把 6.4MB 数据复制进仓库 → 停止并报告。
- 需要网络或 LLM → 停止并报告。
- 需要改动 allow 清单以外的文件 → 停止并报告。
- emit 残留无法定位 → 停止。

## 9. 报告要求

每项验收的原始输出与退出码；全部改动文件清单；V2 的独立重算命令与实测数字（**与 W0-A 记录不符时以实测为准并显式更正**）；入口归属建议标注为待确认；未达成项如实标注。
