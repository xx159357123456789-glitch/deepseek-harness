# WAVE1-TAXONOMY-001：疾病名称规范化纯库（移植自 GEOAI）— v2

状态：待实现。v2 日期：2026-09-13。v2 修订依据：独立复审 5 条必须修改项 + 实现者只读侦察发现。

## 1. 目标

把 `D:\claude\GEOAI\disease_taxonomy.py`（619 行，零外部依赖的纯逻辑）移植为产品仓库的**纯库包** `packages/taolu/disease-taxonomy/`。

理由：产品已有三个模块（`tool-gbd` 匹配 workbook 条目、`tool-literature` 转 PubMed 检索式、`tool-qa` 识别方案疾病）**各自都在处理病名规范化**。该模块正是为同一问题写的。

## 2. 源（已核验）

- 源文件：`D:\claude\GEOAI\disease_taxonomy.py`
- 源 SHA-256：`92EDCB0BC2098F9191F34BB14AD213BD2D8A9866B51CCAB1A26694EAB23F8314`（实现者实测）
- 归档副本：`.artifacts/source-snapshots/GEOAI.tar` 内 `./disease_taxonomy.py`
- 源 HEAD：`14abcb7a22c399e3a644e080535294ebd1cfc255`
- **`D:\claude` 不是 git 仓库**（`git rev-parse` 退出码 128）→「源只读」以文件哈希为证。
- Python：`py -3` → 3.14.3；`%LOCALAPPDATA%\Programs\Python\Python311\python.exe` → 3.11.6。**已确认可用，V1 走真夹具路线。**

## 3. 移植范围

**数据**：`DISEASE_FAMILIES`（`:25-361`，实测 **5 大家族 / 21 个疾病条目**，含 `aliases` / `related_but_different` / `excludes`）。

**常量**：`MATCH_NONE=0` / `MATCH_SECONDARY=1` / `MATCH_PRIMARY=2` / `MATCH_EXACT=3`。

**公开函数**：`get_synonyms`(`:419`)、`get_expanded_synonyms`(`:436`)、`is_same_disease`(`:450`)、`split_disease_names`(`:494`)、`compute_match_level`(`:549`)。

**私有实现**：`_build_lookup_tables`(`:371`)、`_resolve_canonical`(`:403`)、三个查找表(`:362-368`)、正则 `_CHINESE_SEPARATORS`(`:483`)、`_PAREN_ABBREV`(`:488`)。

**已实测的移植安全点（实现者用原版验证，须在报告中保留为证据）**：

| 风险点 | 实测结论 |
|---|---|
| `str.lower()` vs `toLowerCase()` | 155 个 alias key 逐一相同，0 差异 |
| `sorted()` vs `Array.sort()` | 251 个字符串**均无非 BMP 码点** → Python 码点序与 JS UTF-16 序一致 |
| `_CHINESE_SEPARATORS` 分支顺序 | `合并有` **不可达**：`"A合并有B" → ['A','有B']`。**必须保持原顺序** |
| `_ALIAS_LOOKUP` 首候选 | 77 个 key、0 个多候选 → `candidates[0]` 无歧义 |
| `[一-鿿]` 边界 | Node `[\u4e00-\u9fff]` 实测等价（U+9FFF true / U+3400 false） |
| `_PAREN_ABBREV` 执行顺序 | 括号重写在 `_CHINESE_SEPARATORS` 分词**之前**，且是**反向原地改写**，因此**紧贴右括号的分隔符会被重写吃掉**。实测：`类风湿关节炎（RA）合并肺间质纤维化 → ['类风湿关节炎','肺间质纤维化','RA']`；对照 `类风湿关节炎（RA）、骨关节炎（OA） → ['类风湿关节炎','骨关节炎','OA','RA']`。**顺序不可调换**——这是「顺手优化」最容易破坏的一处 |

**裁剪**：`_CONTAINS_CJK`（`:491`）**只出现 1 次（定义处本身），是死代码，不移植**，在 README 记录该决定。

## 4. 明确不移植

网络调用、LLM 调用、文件 IO、`app.py`、`pipeline.py`。疾病表覆盖面窄（21 条 vs 实际业务 102+）不在本卡解决，只要求忠实移植并把表做成可替换的数据模块。

## 5. 目标形状与注册点（v2 修订）

```
src/index.ts          公开导出
src/types.ts          仅类型（仓库规则：不含运行时代码）
src/families.ts       DISEASE_FAMILIES 数据表 + 关系类型
src/taxonomy.ts       查找表构建 + 5 个公开函数 + 4 个常量
tests/*.spec.ts
tests/fixtures/generate_fixtures.py    ← 夹具生成脚本，必须置于包内
tests/fixtures/*.json
README.md / README.zh.md / README.i18n.yaml
```

**骨架按 `packages/util/values` 先例**（复审必须修改项 1，与前一版卡片相反）：
- `tsconfig.json`：`references: []`
- `package.json`：`@deepseek-ai/cordis` 同时进 `peerDependencies` 与 `devDependencies`，均为 `workspace:^`；含 `publishConfig`、`repository.directory`、`files`、`license`、`type: module`、`exports`

**注册点（allow 清单）**：
1. 新增 `packages/taolu/disease-taxonomy/`（含上列全部文件）
2. `tsconfig.base.json` —— **生成的 paths 区**（`// BEGIN generated package aliases` @258 … `// END` @468）。**必须跑 `pnpm run gen-tsconfig-paths` 生成，不得手改。**
3. `tsconfig.host.json` —— 增加 `{ "path": "./packages/taolu/disease-taxonomy" }`
4. `docs/module-graph.md` + `.zh.md` + `.i18n.yaml` —— 跑 `pnpm run gen-module-graph` 重新生成
5. `scripts/verify-package-readme-model-experience.ts` —— **架构师裁定 (A)：授权在 `NO_MODEL_EXPERIENCE_SECTION`(`:32`) 增加一条本包条目**，理由措辞对齐 `packages/util/values` / `packages/util/workspace-path` 的同款写法。本包零模型面，其消费者拥有任何模型可见用途。
6. `pnpm-lock.yaml` —— 仅在新包产生新 importer 时

**不授权**（实现者已正确排除）：
- `packages/taolu/README.md` —— **加了反而会失败**：`verify-subsystem-pages.ts:23` 对该组已有豁免，加包表行会让组 README 落入「links a subsystem page but remains exempt」判失败。
- `packages/README.md`（只列组、不含包名）
- `docs/tool-catalog.*` / `docs/config-catalog.*`（纯库不贡献条目）

## 6. 硬性约束

- **纯函数库**：不注入 `ctx`、不注册服务/工具/会话事件、不做网络请求、不依赖 LLM。
- 零运行时依赖（能不加就不加）。
- **忠实移植，不"顺手改进"**。原版缺陷（如 `合并有` 不可达）照搬并在 README 记录。
- 除第 5 节 allow 清单外，不得修改任何既有文件。
- 不触碰 `D:\claude\**`。
- 每个导出有 JSDoc（含 `@param`/`@returns`），注释英文。
- README 须自带 `## Known Limitations and Deferred Work`。
- **不要做全仓递归扫描**（本机实测 120s 超时）；只读明确需要的文件。

## 7. 验收（v2 修订）

**V1 — 行为等价（核心）**
- 夹具由 `tests/fixtures/generate_fixtures.py` 用 Python 原版生成，脚本**置于包内**（放仓库根 `scripts/` 会越界）。
- 输入域**从 taxonomy 自身导出**（全部 canonical/alias/related/excludes = 251 条）+ 未命中/大小写/空白扰动 + 手写解析分支（分隔符 `、，,;；/和及与合并伴`、全半角括号、嵌套、`合并有` 不可达反例、`[一-鿿]` 边界外 `㐀`/`〇`、空串、纯空白）。
- **必须断言**：总例数下限（≥ 300）；**逐分支类别存在性**（每个类别至少 1 例），防止夹具为空或极小也通过。
- 报告须含：Python 绝对路径、源文件 SHA-256、生成命令、总例数。

**V2 — 数据表等价**
- 用 Python **导入原模块 dump** 每个家族的条目与别名集合，与 TS 侧逐项比对。**不用正则计数**（同数异表能过）。

**V3 — 类型与构建**：`tsc -b` 退出码 0，报告原始输出。

**V4 — 无 emit 残留**（**声明在 V3 之后执行**）：显式检查 `src/**` 下不存在 `.js`/`.d.ts`/`.d.ts.map`/`.js.map`。不用 `git status --porcelain`（看不见被忽略的 `lib/`）。

**V5 — 测试通过**：`pnpm vitest run packages/taolu/disease-taxonomy` 退出码 0。

**V6 — 门禁自查**：`pnpm run verify-tsconfig-paths --check` 与 `pnpm run verify-module-graph --check` 退出码 0。

## 8. 停止条件

- 行为等价夹具出现任何不一致 → 停止，**不得改夹具迁就实现**。
- 需要改动第 5 节 allow 清单以外的文件 → 停止并报告。
- 需要新增依赖才能通过 → 停止并报告。
- **Python 不可用 → 停止并报告**（v2 删除前一版的"手工转译"回退：Python 已验证可用，回退会弱化验收）。
- 需要改变夹具输入域定义以绕过失败 → 停止。
- emit 残留无法定位 → 停止。

## 9. 报告要求

每个验收项的**原始输出与退出码**；实际改动的**全部**文件清单（含 mtime 窗口内所有文件）；夹具生成命令与总例数；`合并有` 等已实测语义陷阱的保留证据；未达成项如实标注为未达成。
