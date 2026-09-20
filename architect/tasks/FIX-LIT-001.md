# FIX-LIT-001 — 文献模块审查整改

状态：已冻结派发。来源：MOD-LITERATURE-001 独立审查（fe1339d0，「需修改」）。只改本卡列出的文件，不扩范围。

## 架构裁决（C 项，先定语义再改代码）

**背景**：归档实现里顶层 `duplicateCheck` 只可能给 `no_coverage_found` / `indeterminate` / 恒定 `possible_coverage`；`clear_coverage` 只出现在逐候选结果，其 `countRatio = candidateCount/userCount` 比较的是**两个主题的体量**（上界 1.3 有意义）。新实现把该阶梯搬到唯一一次实测检查上，而此处 `candidateCount` 是**用户主题的子集**（主题 ∧ 9 个文献计量术语），于是 ratio ∈ [0,1]：`COUNT_RATIO_RISK_MAX = 1.3` 不可达，`userCoverage ≡ countRatio`，`candidateCoverage = 1`，`clear_coverage ⟺ ratio ≥ 0.7`。

**裁决：批准保留三档判定，但必须把被测量说清楚，并删除不可达的界。**

理由：新位置实际测量的是一个直接可观测的量——**该主题自身记录中匹配文献计量术语的占比**。这与「选题是否已被文献计量学研究做透」直接相关，比归档的「两主题体量比」更贴近用途；它不是把旧启发式换个地方复用，而是一个可复核的实测比例。前提是代码与文档必须点明这一位移，且不得保留任何暗示「存在未使用窗口」的死常量。

**禁止**：不得为了保住旧措辞而保留 `COUNT_RATIO_RISK_MAX`；不得让 `clear_coverage` 被表述为「已确认重复」。

## 必改项

| ID | 锚点（整改前） | 要求 |
|---|---|---|
| C-1 | `src/analyze.ts:232-241`、`src/constants.ts:58-68` | 用占比语义直接表达：`share = candidateCount / userCount`；`share ≥ 0.7 → clear_coverage`；`share ≥ 0.3 → possible_coverage`；否则 `no_coverage_found`。删除 `COUNT_RATIO_RISK_MAX` 与 `candidateCoverage = 1` / `userCoverage ≡ countRatio` 的伪仿射；常量按新语义命名（如 `BIBLIOMETRIC_SHARE_CLEAR_MIN` / `BIBLIOMETRIC_SHARE_RISK_MIN`），保持「一个事实一个权威」：只有一处定义、不可部署调整 |
| C-2 | `src/analyze.ts:218-231` JSDoc、`README.md:172` 与 `README.zh.md` 对应段 | 明写：被比较对象已从「两主题体量」变为「该主题自身的文献计量占比」；归档的 1.3 上界在此位置不可达故已删除；`clear_coverage` 意为「该主题的记录中有较高占比是文献计量类研究」，**不**是重复的确认 |
| P1 | `src/tool.ts`（失败路径用的 limitation）与 `src/constants.ts` | 「未执行」（低于阈值）与「已执行但未取得结果」（失败）必须使用不同措辞；不得一条常量同时承担两种事实 |
| P1 | `src/pubmed.ts:157-173`、`src/tool.ts:123` | 脱敏不得依赖调用方记得调用：`searchPubmed` 返回值只携带脱敏 URL（或把原始 URL 限制为不可导出的内部值），使密钥无法经任何导出字段离开 |
| P2 | `src/analyze.ts`（`removeSubsetTerms` 重复调用） | 同一组词只去子集一次；保持等价输出 |
| P2 | `README.md` / `README.zh.md` 的 Known Limitations | 补两条已声明妥协：① `duplicateCheck.totalResults` 为 `number`，低于阈值时显示 0 表示「未执行」（下一版契约建议 `number \| null` 或加 `performed` 标志）；② 来源未给标题时使用占位标题 `PubMed article <pmid>`，会进入持久记录 |

## 明确不做（记入 deferred，后续卡）

- 契约改 `totalResults: number | null`（属 wire 变更，超出本卡）
- `source.locator` 字段改名（现名 `publication-date-range` 已由 JSDoc 声明「描述读到的记录、非检索过滤」，暂留）
- call/result 折叠的第三份拷贝抽公共实现（第四份出现前先写 ADR）
- tool-gbd 的裸 `Error` 缺陷（其非取消类失败在投影里退化为 `TOOL_FAILED`）——**另立小卡**，不在本卡

## 逐文件授权（唯一写入者：acb019bc）

| 文件 | 操作 |
|---|---|
| `packages/taolu/tool-literature/src/analyze.ts` | 修改：占比语义、注释、去重复调用 |
| `packages/taolu/tool-literature/src/constants.ts` | 修改：删除不可达上界、按新语义命名常量、拆分两种 limitation 措辞 |
| `packages/taolu/tool-literature/src/tool.ts` | 修改：失败/未执行措辞分派、脱敏取值 |
| `packages/taolu/tool-literature/src/pubmed.ts` | 修改：只导出脱敏 URL |
| `packages/taolu/tool-literature/tests/analyze.spec.ts`、`tests/tool.spec.ts`、`tests/pubmed.spec.ts`、`tests/schema-drift.spec.ts` | 修改：断言新语义与两种措辞；保留原有场景 |
| `packages/taolu/tool-literature/README.md`、`.zh.md`、`.i18n.yaml` | 修改/重录：C-2 与 P2 两条 |

禁止：其它文件；`docs/*` 生成物（本卡不改契约，无需重生成）；客户端；Host 核心；`D:\claude\*`。

## 复杂度预算

生产文件 4（全为既有文件原地修改）；测试 4；文档 3。新增业务状态 0、模型调用 0、持久工件/DB 0、Scheduler 0、公共接口 0、新文件 0。子代理：1 实现者 + 1 独立复审者（复用）。

## 验收

1. 占比语义：`share=0.7 → clear_coverage`、`0.3 → possible_coverage`、`0.299… → no_coverage_found`、`0 → no_coverage_found`；边界含精确等号。
2. 代码中不存在 `COUNT_RATIO_RISK_MAX` 或任何不可达判定；阈值仍只有一处定义且不可从 config 调整。
3. 低于阈值（未执行）与失败（已执行未得结果）两条路径的 limitation 文案不同，且各有断言。
4. 带密钥的真实调用：任何导出字段、locator、渲染文本均不含密钥；断言不依赖调用方主动脱敏。
5. 结论句仍含「不构成选题重复的充分证据」，且不含「已确认重复」。
6. 包 vitest 全绿（原有 90 例不减少）、包 tsc=0、`tsc -b tsconfig.host.json`=0、`verify-package-readme-*`、`verify-translation-pairing`、`verify-md-links`、`verify-md-wrap`、`git diff --check` 全 0。
7. README 两处新增说明与代码一致，中英逐句对应、行数一致。

完成后停写回报原始退出码；由 fe1339d0 复审。UI 与真实 PubMed 端到端仍未验收。
