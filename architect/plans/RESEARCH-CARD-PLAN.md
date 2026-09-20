# 全库调研结果卡片 + 右栏检索历史 派工单（RESEARCH-CARD-001，2026-09-15）

状态：**提案，等待用户批准**（逐行批注中）。来源：用户给出调研卡片目标样式 mock（乳腺癌·全库调研）并裁定：卡片照 mock、不建左侧"我的调研"、右栏底部"检索历史"为新增、**全库调研由模型编排**；技能管理"先全量读"。机器账本已入册 [plans/RESEARCH-CARD-001.json](RESEARCH-CARD-001.json)（独立复审 accepted，M1–M7 采纳），本派工单是其人读形态，两者一致。

格式遵循 [`ARCHITECT.md` §计划格式](../ARCHITECT.md)：**一行 = 一次派发 = 一个子 agent**，整份计划是一张派工单。

## 1. 目标

会话中发起全库或单库调研后，会话流出现一张聚合结果卡（逐库状态与证据计数**以真实工具调用为准**），且右栏底部可重看本会话全部调研卡。

## 2. 计划与预期结果

| # | 子 agent | 本次负责的任务 | 限定改动的文件（越界由代码拦截） | 预期实现的功能 | 上游依赖 | 验收（TDD） | 批注 |
|---|---|---|---|---|---|---|---|
| D1 | `impl-report-tool` | 新建 `taolu_research_report` 工具包：报告 schema 校验 + 持久化信封（卡片契约载体） | `packages/taolu/tool-research-report/`<br>`tsconfig.base.json`<br>`tsconfig.host.json` | 工具接收模型终态报告（主题/范围/逐库状态/证据计数/结论/限制）并按 schema 校验后落为持久化工具结果信封（骑 `tool/result.meta`）；**产品级闭合库名册 8 库（含未接入的 nhanes/tcga）**；失败与未执行必带理由；计数与字段/字节上界生效；README Model Experience 记录最小卡理由与快照延后决策 | **立即** | 先写 `tests/report-schema.spec.ts`：非法状态、缺理由、未知库名、超界 payload 全部被拒并给字段路径；tiny and exact limits 用例 → 贴失败输出 → 实现到 `pnpm vitest run packages/taolu/tool-research-report` 退出 0 | — |
| D2 | `impl-driver` | 交付全库调研编排驱动 skill（模型编排 + 诚实状态机） | `assets/taolu/skills/full-library-research.md`<br>`.agents/skills/full-library-research/` | skill 覆盖：范围识别（单库/多库/全库）→ 逐库调用**已接入**工具 → 诚实状态机（未接入=未执行·未接入；调用失败=失败+原因；部分完成=不产出越界结论）→ 终态调用 `taolu_research_report`；以模型自身工具目录为接入性事实源；四段齐且不含未接入能力的承诺 | **等 D1 完成**（报告 schema 是它的终态契约） | 文档行无 TDD；登记核对（技能树+命中映射表两处）与示例会话产出并入 D8 功能验收 | — |
| D3 | `impl-card` | 会话流结果卡片 + 右栏底部检索历史 | `packages/client/ui-taolu-research/src/client/research-card.ts`<br>`packages/client/ui-taolu-research/src/client/ResearchCardNodeView.tsx`<br>`packages/client/ui-taolu-research/src/client/research-history.ts`<br>`packages/client/ui-taolu-research/src/client/ResearchHistoryView.tsx`<br>`packages/client/ui-taolu-research/src/client/index.ts`<br>`packages/client/ui-taolu-research/src/client/locales.ts`<br>`packages/client/ui-taolu-research/tests/research-card.client.spec.tsx`<br>`packages/client/ui-taolu-research/tests/research-history.client.spec.tsx` | 会话流出现聚合结果卡：逐库行（状态点/摘要/证据计数）**从本轮真实 `tool/call`+`tool/result` 事件派生**，报告信封提供主题/结论/限制；报告与事件偏差被标注；无信封不渲染卡；历史 prepend 下确定性重放；右栏底部"检索历史"倒序列出本会话调研卡、点击重开快照 | **等 D1 完成**（信封字段是卡片数据面） | 先写 `tests/research-card.client.spec.tsx` + `tests/research-history.client.spec.tsx`（夹具事件渲染、偏差标注、无信封不渲染、prepend 确定性重放、倒序与重开）→ 贴失败输出 → 实现到 `pnpm vitest run packages/client/ui-taolu-research` 退出 0、`pnpm run verify-client-ui-i18n` 退出 0、`pnpm run test:gui` 退出 0 | — |
| D4 | `impl-wire` | 四入口预设挂载新工具 + 组合断言扩展 + 依赖登记 | `packages/bundle/taolu-web/presets/yunying/agent.cordis.yml`<br>`packages/bundle/taolu-web/presets/shouqian/agent.cordis.yml`<br>`packages/bundle/taolu-web/presets/fangan/agent.cordis.yml`<br>`packages/bundle/taolu-web/presets/shouhou/agent.cordis.yml`<br>`packages/bundle/taolu-web/package.json`<br>`packages/bundle/taolu-web/tests/entry-composition.spec.ts`<br>`pnpm-lock.yaml` | 四入口的会话工具目录出现 `taolu_research_report`（不加 isolate realm，与现有六行同理）；`package.json` dependencies 登记新包；entry-composition 断言扩展为**第七件共享研究工具**并更新四入口 `productTools` 精确相等；收尾由主代理一次 `pnpm install` 刷新锁文件 | **等 D1、D2 完成**（挂载依赖工具包存在；断言依赖 skill 语义定稿） | 先扩展 `tests/entry-composition.spec.ts` 断言（新行缺失 → 红）→ 贴失败输出 → 实现到 `pnpm vitest run packages/bundle/taolu-web` 退出 0；`pnpm run verify-cordis-config` 退出 0 | — |
| D5 | `impl-docs` | 工具目录接线 + 组表/技能树登记 | `scripts/gen-tool-catalog.ts`<br>`docs/tool-catalog.md`<br>`docs/tool-catalog.zh.md`<br>`docs/tool-catalog.i18n.yaml`<br>`packages/taolu/README.md`<br>`assets/taolu/skills/README.md` | 生成器枚举新包；`docs/tool-catalog.md` 重生成并通过 `--check`（zh 侧走 pairing）；`packages/taolu/README.md` 组表登记新包（顺手核缺行不扩权）；技能树与命中映射表**两处**登记 full-library-research | **等 D1 完成** | 先跑 `pnpm exec tsx scripts/gen-tool-catalog.ts --check`（新包未枚举 → 红）→ 贴失败输出 → 实现到退出 0；doc-sync 相关门绿 | — |
| D6 | `review-report` | 独立审查 D1：schema 拒绝面与信封正确性 | —（只读） | 结论：可接受 / 需修改 / 阻塞。审查者独立复算全部拒绝断言（含一条实现者未列的非法 payload），不采信实现者报告 | **等 D1 交付** | 独立复现 D1 全部断言并给原始输出；与 D2 **并行**（不改 D2 文件） | — |
| D7 | `review-card` | 独立审查 D2+D3：skill 诚实状态机 + 卡片以事件为准 + 检索历史行为 | —（只读） | 结论：可接受 / 需修改 / 阻塞。审查者独立驱动卡片断言（含偏差标注与无信封不渲染）、核对 `git -c core.quotepath=false status --porcelain` 全部落在 D2+D3 文件列内 | **等 D2、D3 交付** | 独立复现 D2/D3 全部断言；核对 porcelain 无越界 | — |
| D8 | `impl-note` + 架构师 | Agent Note 落盘 + 端到端验收收尾 | `.agents/notes/implemented/` | Agent Note（卡片契约载体=报告信封、客户端对账位置、快照延后理由）落盘；重启产品，新会话「全库调研 乳腺癌」端到端：卡片逐库状态与真实调用对账、右栏检索历史可重开；`DSH_SNAPSHOT=replay pnpm run test:web` 回归 | **等 D4、D6、D7 交付** | 重启后真实会话转录 + 截图；replay 回归退出 0；Agent Note 文件存在且过 notes 门禁 | — |

**并行关系**：D1 → （D2 ∥ D3 ∥ D5 ∥ D6）→ D4 → D7 → D8。D2/D3/D5/D6 四行真并行；D4 等工具包与 skill 语义定稿；D7 等 D3；D8 收尾。

**批注怎么用**：你在「批注」列逐行写意见（直接说"某行批注：…"即可，我落进表里）。批准后该行的任务、限定文件、验收不再变更；要改就出一份新计划，批注只作留痕。

## 3. 边界（代码拦截）

上表「限定改动的文件」列的并集 = 冻结基线（`architect/baselines/RESEARCH-CARD-001.json`）的 `allow`，逐条如下：

```
packages/taolu/tool-research-report/
tsconfig.base.json
tsconfig.host.json
pnpm-lock.yaml
packages/client/ui-taolu-research/
packages/bundle/taolu-web/presets/
packages/bundle/taolu-web/package.json
packages/bundle/taolu-web/tests/entry-composition.spec.ts
scripts/gen-tool-catalog.ts
docs/tool-catalog.md
assets/taolu/skills/full-library-research.md
.agents/skills/
packages/taolu/README.md
assets/taolu/skills/README.md
.agents/notes/implemented/
```

- 绑定 D1 时其 `allow` 只含 D1 那一列；绑定 D2 时只含 D2 那一列，依此类推。**越界写入被机制直接拒绝**，不靠自觉。
- **命令行写入不被围栏覆盖**：实现者用 pwsh 可写 allow 之外文件——边界由围栏 + 自律 + 交付后架构师 `git -c core.quotepath=false status --porcelain` 逐条核对共同保证；命令行产生的临时证据文件交付前清理并在报告披露。
- 实现者需要越界时**停下打报告**，不得自行扩大范围；架构师据报告决定扩大 allow（出新计划）或自己改并记 architect-owned 越界记录。
- **禁止清单**：引擎层（`packages/core/**`、会话事件模型、投影机制——新增会话事件类型即触发停止条件）、其它 `packages/client/**` 包、`packages/taolu/` 既有工具包（若其结果信封缺卡片字段，**停下打报告**，不得自行改）、`apps/**`、`.dsh-taolu-home/**`、`D:\claude\**`、`D:\fady\**`（只读来源）。
- **不新增**：Cordis 服务、Session 事件类型、数据库表、client 插件包、Host 核心；新包依赖仅限既有同组先例（zod，tool-qa/tool-gbd 同款）。

## 4. 验收（TDD）

| 派发 | 先写的失败测试 | 先红（贴失败输出） | 后绿（贴通过输出） |
|---|---|---|---|
| D1 | `packages/taolu/tool-research-report/tests/report-schema.spec.ts` | 工具与 schema 不存在 → 失败 | `pnpm vitest run packages/taolu/tool-research-report` 退出 0 |
| D2 | —（文档行；登记核对并入 D8 功能验收） | — | — |
| D3 | `tests/research-card.client.spec.tsx` + `tests/research-history.client.spec.tsx` | 卡片与历史都不存在 → 失败 | `pnpm vitest run packages/client/ui-taolu-research` 退出 0；`pnpm run verify-client-ui-i18n` 退出 0 |
| D4 | `tests/entry-composition.spec.ts` 新断言 | 新工具行缺失 → 失败 | `pnpm vitest run packages/bundle/taolu-web` 退出 0；`pnpm run verify-cordis-config` 退出 0 |
| D5 | `gen-tool-catalog.ts --check` | 新包未枚举 → 失败 | `--check` 退出 0 |
| D6/D7 | —（只读审查行） | — | 独立复现被审行全部断言并给原始输出 |

功能验收（用户可见，全部满足即本增量完成）：

1. 新会话问「全库调研 乳腺癌」：模型逐库调用已接入工具，会话流出现聚合结果卡（范围、逐库状态与证据计数、综合结论与限制、"条件性结论"类标注）。
2. 未接入的库（如 TCGA）在卡上如实显示"未执行·未接入"，不冒充完成。
3. 卡片逐库行与真实工具调用对账：报告声称与事件不符的库被标注偏差。
4. 右栏底部"检索历史"列出本会话全部调研卡（倒序），点击重开该次快照。
5. 四入口会话工具目录都含 `taolu_research_report`；增量 diff 无新服务、无新事件类型、无新表、无引擎改动。

**诚实标注**：①快照决策=延后——`snapshots/` 现无任何 taolu 案例，且 taolu profile 依赖部署专属环境（`TAOLU_*` 数据路径与 ZHIPU 密钥，CI 不可用）；替代证据=entry-composition + 客户端 specs + 真实会话转录，理由记入新包 README 与 Agent Note（复审 M7 口径）。②本卡不含置灰四模块的引导页（先前讨论的 B 方向），另立卡。③`packages/taolu/README.md` 组表缺 `tool-tcga` 行为既有缺口，D5 登记时可顺手补齐，不因此扩权。
