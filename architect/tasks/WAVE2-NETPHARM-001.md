# WAVE2-NETPHARM-001：网络药理学可行性工具（新 tool）

状态：待实现。派发日期：2026-09-13。

## 1. 目标

产品导航器已声明 `network-pharmacology` 模块但标为**未接入**（`packages/client/ui-taolu-research/src/client/modules.ts:32`）。本卡交付其 Host 能力。

**关键前提：源已是 TypeScript**，本卡是**适配**而非翻译——这与 Wave 1（Python 移植）性质不同，成本显著更低。

## 2. 源

| 源文件 | 大小 | 内容 |
|---|---|---|
| `D:\claude\taolu\packages\taolu-business\src\network-pharmacology.ts` | 19,598 B | 靶点 provider |
| `D:\claude\taolu\packages\taolu-business\src\network-pharmacology-compound.ts` | 6,436 B | 成分可行性查询 |

源 HEAD：`10c3e2c55355ca683bbab329376923dad9e899b7`

**已确认的公开接口**：
- `network-pharmacology.ts:452` `createTaoluNetworkPharmacologyTargetProvider(...)`
- 类型：`NetworkPharmacologyLocalSource`(:25)、`TaoluNetworkPharmacologyTargetProviderOptions`(:32)、`NetworkPharmacologyTargetProvider`(:41)
- 错误：`NetworkPharmacologySourceUnavailableError`(:45)、`NetworkPharmacologySearchCancelledError`(:52)
- `network-pharmacology-compound.ts:146` `lookupLocalCompoundFeasibility(...)`、类型 `LocalCompoundFeasibility`(:16)

**依赖的数据资产**（48.19 MB / 7 文件，位于 `D:\claude\taolu\assets\网络药理学\`）：
`CTD-Drug-Target.csv`(42.3MB)、`CTD-Structure.csv`(227KB)、`网药药物名称-BATMAN2.0-*.xlsx`(5.1MB)、`网药药物名称-HERB-*.xlsx`(628KB)、`网药药物名称-SymMap-*.xlsx`(32KB)、`网药药物名称-TCMSP-*.xlsx`(22KB)、`cache/compound_cache.json`(2.2MB)

## 3. 本卡的核心：契约与数据不符，必须分开承诺

源文件自己承认了数据现实（`:60-63`）：

| 数据源 | `ingredientColumnCandidates` | `targetColumnCandidates` |
|---|---|---|
| TCMSP | **`[]`（空）** | `['Targets','Target','靶点','GeneSymbol']` |
| HERB | **`[]`（空）** | 同上 |
| SymMap | **`[]`（空）** | 同上 |
| BATMAN-TCM | `['Ingredients']` | 同上 |

**含义**：TCMSP/HERB/SymMap 三个 xlsx **只有靶点列、没有成分列**。因此"药名命中"与"有可信靶点"是**两件不同的事**，绝不能合并成一句结论。

这直接对应总计划 `:20` 的记录：「契约与数据不符：TCMSP/HERB/SymMap 无靶点列，仅 BATMAN 有成分列」——注意**总计划的表述把两者写反了**（源文件实测是"无成分列、有靶点列"）。本卡以源文件实测为准，并在报告中标注该更正。

**硬性要求**：
- 结果必须**显式区分**：该药名在哪些来源命中（药名级）；其中哪些来源提供了靶点列（靶点级）。
- 只有靶点级命中才能支撑"存在已知靶点"的表述；药名级命中**不得**被渲染成靶点证据。
- 无靶点数据时必须如实说明"该来源不含靶点列"，**不得**静默降级为"无靶点"。

## 4. 明确不移植

- `taolu-dsh-plugin-network-pharmacology/src/index.ts`（52 行薄封装，为旧 DSH API 写的）
- `packages/taolu-dsh-bundle/src/network-pharmacology-executor.ts`
- SaaS 层 `src/app/api/network-pharmacology/**`
- 旧文档中自认 `needs_review` 的部分

## 5. 目标形状

`packages/taolu/tool-network-pharmacology/`，按 `tool-gbd` / `tool-literature` 既有形状：
`src/{config,constants,types,wire,tool,projection,result,errors,index}.ts` + `tests/{tool,projection,schema-drift,loader-composition}.spec.ts` + README 三件套。

**知识库位置由配置提供，不复制进仓库**（遵守总计划 `:63`「数据不复制进仓库，一律原位只读」；与 `TAOLU_GBD_DATA_PATH` 同款）。配置项至少：`dataRoot`（48MB 资料目录的绝对路径）、`maxFileBytes`、`maxRows`、`maxQueryChars`、`maxMatches`、`requestTimeoutMs`。**全部必填**，不设机器默认。

**注册点**：`tsconfig.base.json`（跑生成器）、`tsconfig.host.json`、本包 `tsconfig.json`。

**入口归属**：与 GEO 同理——`REQ-ENTRY-004` 矩阵 α 未给网络药理学分配入口。**建议默认给「方案」**（机制类研究偏方案侧）。**须标注为待用户确认**，不得当作已决。

## 6. 硬性约束

- 只读本地文件，**零网络、零 LLM**。
- 不改动 `tool-gbd`/`tool-literature`/`tool-qa`。
- 不触碰 `D:\claude\**`。
- 每个导出有 JSDoc（含 `@param`/`@returns`），注释英文。
- README 须自带 `## Known Limitations and Deferred Work`，并**明确记录**第 3 节的数据现实。
- 不要做全仓递归扫描（实测 120s 超时）。

## 7. 验收（可机械判定）

**V1 — 药名级与靶点级可区分（核心）**：对同一药名，构造一个"仅药名命中、无靶点列"的来源与一个"药名+靶点列都有"的来源，断言结果对象对两者给出**结构上不同**的标记；并断言无靶点列的来源**不会**产出"无靶点"这类与"有靶点但为空"同形的结论。

**V2 — 真实资料验收**：对 `D:\claude\taolu\assets\网络药理学\` 下的真实文件做一次查询，记录命中来源、行数、来源文件与 SHA-256、检索时间。**若资料不可读则如实标注未做，不得用构造数据冒充。**

**V3 — 来源缺失可区分**：数据目录不存在 / 单个文件缺失 / 文件存在但列不匹配，三种情况返回**互不相同**的错误态（源已提供 `NetworkPharmacologySourceUnavailableError`，须复用而非新造静默路径）。

**V4 — 边界**：超大单元格、超行数、超长查询、多字节边界均被有界拒绝，且报错信息不含文件内容。

**V5 — 类型与构建**：`tsc -b` 退出码 0，报告原始输出。

**V6 — 无 emit 残留**（在 V5 之后）：`src/**` 下无 `.js`/`.d.ts`/`.d.ts.map`/`.js.map`。

**V7 — 门禁**：`pnpm run verify-tsconfig-paths --check` 与 `verify-module-graph --check` 退出码 0，且 diff 不超出本包与注册点。

**V8 — 测试通过**：`pnpm vitest run packages/taolu/tool-network-pharmacology` 退出码 0。

## 8. 停止条件

- 发现必须把 48MB 资料复制进仓库才能完成 → 停止并报告（违反总计划 `:63`）。
- 需要网络或 LLM → 停止并报告。
- 无法在不合并"药名命中"与"靶点证据"的前提下给出结果 → 停止并报告。
- 需要改动 allow 清单以外的文件 → 停止并报告。
- emit 残留无法定位 → 停止。

## 9. 报告要求

每项验收的原始输出与退出码；实际改动的全部文件清单；真实资料查询的来源文件与 SHA-256；**总计划 `:20` 表述与源文件实测相反这一更正的记录**；入口归属建议标注为待确认；未达成项如实标注。
