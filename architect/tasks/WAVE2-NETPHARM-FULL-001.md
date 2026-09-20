# WAVE2-NETPHARM-FULL-001：网络药理学模块全量交付（业务逻辑 + 工具 + 知识库 + Skill）

状态：待用户确认契约后派发。日期：2026-09-14。
取代：`WAVE2-NETPHARM-001.md`（本卡是其超集，按用户确认的四层形态重写）。

## 0. 用户确认的需求形态（2026-09-14）

每个模块交付四层：**① 业务逻辑**（纯函数内核，输入输出定义清楚）→ **② 工具**（薄适配：config + schema + 结果 + 投影）→ **③ 知识库**（原位只读 + 可追溯）→ **④ Skill**（何时用、回答什么、**不回答什么**）。

## 1. 知识库（③）

| 资产 | 大小 | 位置（**原位只读，不复制**） |
|---|---|---|
| CTD-Drug-Target.csv | 42,330,155 | `D:\claude\taolu\assets\网络药理学\` |
| CTD-Structure.csv | 227,273 | 同上 |
| 网药药物名称-BATMAN2.0-20260217.xlsx | 5,111,776 | 同上 |
| 网药药物名称-HERB-20260217.xlsx | 628,527 | 同上 |
| 网药药物名称-SymMap-20260217.xlsx | 32,718 | 同上 |
| 网药药物名称-TCMSP-20240618.xlsx | 21,962 | 同上 |
| cache/compound_cache.json | 2,177,958 | 同上 |

**数据现实（决定工具能承诺什么）**：源 `network-pharmacology.ts:60-63` 实测——TCMSP/HERB/SymMap 的 `ingredientColumnCandidates` 为**空**（无成分列），仅 BATMAN-TCM 有 `['Ingredients']`；四者 `targetColumnCandidates` 均非空（有靶点列）。CTD 有药物-靶点对。

**总计划 `:20` 的表述与本实测相反，以本实测为准。**

## 2. ① 业务逻辑（输入输出契约）

来源：`D:\claude\taolu\packages\taolu-business\src\network-pharmacology.ts`(19.6KB)、`network-pharmacology-compound.ts`(6.4KB)。**已是 TypeScript**，本卡是适配 + 边界强化，不是翻译。

```
输入  { query: string（药名/中药名，非空、≤200 字符） }
输出  {
  query,
  nameLevel: {                    ← 药名级命中（只说明"这个名字在来源里"）
    sources: [{ source: 'TCMSP'|'HERB'|'SymMap'|'BATMAN-TCM',
                matched: boolean, hasIngredientColumn: boolean, hasTargetColumn: boolean }],
  },
  targetLevel: {                  ← 靶点级命中（只有含靶点列的来源才进这里）
    sources: [{ source, targetCount, sampleTargets: string[] (≤20) }],
    ctd: { matched: boolean, targetCount, sampleTargets: string[] (≤20) },
  },
  limitations: string[],          ← 必非空（见 §3 边界文案）
  sourceFiles: [{ path, sha256 }], retrievedAt,
}
错误三态（互斥，且不得与空结果同形）：
  SOURCE_MISSING（目录或某文件不存在）/ READ_ERROR（I/O 失败，可重试）/ PARSE_ERROR（内容无法解析）
```

**核心规则（必须由类型与结构强制，不得只靠提示词）**：`nameLevel.sources` 中 `hasTargetColumn === false` 的来源**不得**出现在 `targetLevel`；且 `limitations` 必须包含一句「该来源不含成分/靶点列，无法提供靶点证据」级别的显式说明。

## 3. 硬边界（写进 ④ Skill 与结果 `limitations`）

1. **药名命中 ≠ 有可信靶点。** 两者必须分开陈述；药名级命中不得被渲染成靶点证据。
2. 无靶点列的来源必须说「该来源不含靶点列」，**不得**静默降级为「无靶点」。
3. 未命中只说明所配置来源无命中，**不构成现实不存在的结论**。
4. 网络药理学是机制类研究方向的**预检**，不构成研究方向可行性的结论。

## 4. ② 工具

| 项 | 值 |
|---|---|
| 包 | `packages/taolu/tool-network-pharmacology/` |
| 工具名 | `taolu_network_pharmacology_feasibility` |
| 形状 | `src/{config,constants,types,wire,tool,projection,result,errors,index}.ts` + `tests/{tool,projection,schema-drift,loader-composition}.spec.ts` + README 三件套 |
| config（**全部必填，无默认**） | `dataRoot`（48MB 资产目录绝对路径）、`maxFileBytes`、`maxRows`、`maxQueryChars`、`maxMatches`、`requestTimeoutMs` |
| 入口归属 | **全部四个入口共享**（用户决定 2026-09-14，`REQ-W3-005`）：实现方式为四个入口预设的 `agent.cordis.yml` 均挂载本工具行（不回 Host 平面，保留将来按入口收窄的能力） |

## 5. ④ Skill 资产（新增交付物）

每模块一份 skill 文件，路径 `assets/taolu/skills/network-pharmacology.md`，内容四段：
**何时用**（什么问题该调这个工具）／**怎么解读**（两级命中如何读）／**绝不说什么**（§3 四条边界，逐条）／**示例问句**（2 条正例 + 1 条诱导越界的反例及其正确应对）。

## 6. 验收

| 项 | 判定 |
|---|---|
| W1 两级命中可区分 | 同一药名下，无靶点列来源与有靶点列来源结构不同；无靶点列来源不产出「无靶点」类结论 |
| W2 真实资料 | 对真实目录做 ≥3 次查询，记录命中来源/行数/文件 SHA-256/检索时间；**不可读则如实标注未做** |
| W3 来源缺失三态 | 目录缺/单文件缺/列不匹配 → 三种互不相同错误；复用 `NetworkPharmacologySourceUnavailableError` |
| W4 边界 | 超大单元格/超行数/超长查询/多字节边界被有界拒绝，报错不含文件内容 |
| W5 skill 存在且含四段 | `assets/taolu/skills/network-pharmacology.md` 四段齐、§3 四条逐条在列 |
| W6 `tsc -b tsconfig.host.json` | 退出码 0（**非叶子构建**，DEC-039） |
| W7 残留 | `src/**` 无 `.js/.d.ts/.d.ts.map/.js.map`（在 W6 后查） |
| W8 vitest | `pnpm vitest run packages/taolu/tool-network-pharmacology` 退出码 0 |
| W9 四门禁 | tsconfig-paths / module-graph / readme-model-experience / translation-pairing 全 0 |

## 7. 停止条件

- 需要把 48MB 资产复制进仓库 → 停（违反总计划 `:63`）
- 需要网络或 LLM → 停
- 无法在不合并「药名命中」与「靶点证据」的前提下给出结果 → 停
- 需要改动 allow 外文件或新增依赖 → 停
- emit 残留无法定位 → 停

## 8. 报告

每项验收原始输出与退出码；全部改动文件清单；真实资料查询的来源与 SHA-256；**总计划 `:20` 表述相反的更正记录**；入口归属标注待用户确认；未达成项如实标注。
