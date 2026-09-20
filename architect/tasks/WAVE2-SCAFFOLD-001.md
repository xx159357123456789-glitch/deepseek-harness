# WAVE2-SCAFFOLD-001：剩余模块的包骨架

状态：待注册派发（计划已送审一次，按复审意见修正后重送）。日期：2026-09-13。

用户指令：「先把架子搭起来，密钥就先这样，后面我会自己改」。

## 1. 目标与非目标

**目标**：为产品剩余的计划模块搭出**包骨架**，让结构就位，后续按各自任务卡填充实现。

**非目标**：**不是实现**。骨架不含任何筛选/查询/解析逻辑，也不含测试。

**为什么这是安全的**：骨架**绝不注册工具**。产品左栏导航器以「已接入／未接入」区分模块状态；一个注册了却不工作的工具会让导航器**说谎**。骨架只导出类型与 config，模块状态因此保持不变。

## 2. 范围：三个包

`packages/taolu/tool-geo/`、`packages/taolu/tool-network-pharmacology/`、`packages/taolu/tool-nhanes/`

每个骨架**恰好**包含：

| 文件 | 内容 |
|---|---|
| `package.json` | 骨架对齐 `packages/util/values`：cordis 进 `peerDependencies` **与** `devDependencies` 且均 `workspace:^`，含 `publishConfig.access`、`repository.directory`、`files`、`license`、`type: module`、`exports` |
| `tsconfig.json` | extends `../../../tsconfig.base.json`，`rootDir: src`、`outDir: lib/types`、`references: []` |
| `src/types.ts` | 该模块的结果类型，据对应任务卡 §3 的接口定义 |
| `src/config.ts` | 据对应任务卡列出的**必填**配置项 |
| `src/index.ts` | **只导出类型与 config schema**；不含 `ctx`、不含 `ctx.tool`/`ctx.effect`/任何注册 |

各包的接口与配置项权威来源：

| 包 | 任务卡 |
|---|---|
| `tool-geo` | `architect/tasks/WAVE2-GEO-001.md` §5–§6 |
| `tool-network-pharmacology` | `architect/tasks/WAVE2-NETPHARM-001.md` §5 |
| `tool-nhanes` | `architect/tasks/WAVE2-NHANES-001.md` §5 |

## 3. 复审提出的三条（已并入）

1. **组索引表必须列新包** —— allow 必须含 `packages/taolu/README.md`、`README.zh.md`、`README.i18n.yaml`（该表是组内包的唯一索引，三包不进去即不可发现）。
2. **Model Experience 措辞** —— 英文 README 用**一句话形式**：`None, as ...` 一句 + `#### KV Cache effect` + 一段非空文字，该段**恰好三行非空**（一句话、字段标题、段落）。不要与**结构化形式**（`#### What the model sees` / `#### Token effect` / `#### KV Cache effect` 三个字段标题）混淆——本包零模型面，走一句话形式。
3. **README `kind:` 必须明确** —— 与 `verify-package-readme-limitations` 的要求一致；每个包 README 自带 `## Known Limitations and Deferred Work`。

**另需注意**：`tsconfig.host.json` 第 304 行附近**已有重复 reference**，加新条目时不要照抄该重复。

## 4. 骨架不得成为"死包"（复审的合理关切）

三个包在 `tsc -b` 中暂无消费方。为避免将来无人能判断它们是否废弃，每个 README **必须**：

- 在 Summary 显式写「**骨架，未注册任何工具**」
- 在 `## Known Limitations and Deferred Work` 指向其对应任务卡路径
- 说明「实现由该卡交付；本包当前只定义类型与配置」

## 5. 注册点与 allow（全部具体路径，无 glob）

1. 三个新包目录
2. `tsconfig.base.json` —— 生成的 paths 区，跑 `pnpm run gen-tsconfig-paths`
3. `tsconfig.host.json` —— 加三条 reference
4. `docs/module-graph.md` + `.zh.md` + `.i18n.yaml` —— 跑 `pnpm run gen-module-graph`
5. `scripts/verify-package-readme-model-experience.ts` —— 加三条 `SENTENCE_MODEL_EXPERIENCE` 条目（`{ kind: 'none', reason: '...' }`，对齐 `packages/util/deque`）
6. `packages/taolu/README.md` + `.zh.md` + `.i18n.yaml` —— 组索引表列三个新包
7. `.agents/notes/proposed/feature/2026-09-13-wave2-scaffold.md` + `.zh.md` + `.i18n.yaml` —— **Agent Note 双语三件套**（`verify-translation-pairing` 强制；只写英文侧会让门禁变红）
8. `pnpm-lock.yaml` —— 三个新包各产生一个 importer，须跑 `pnpm install --lockfile-only`（依据：`disease-taxonomy` 与 `research-rules` 均有 importer）

## 6. 硬性约束

- **不动 `D:\claude\**`**；**不新增依赖**；**不写 `.env` 或任何凭据**。
- 中文 README 代码块须与英文**逐字节相同**（注释不翻译）。
- 若某包 README 的下一 H2 是"已知限制与待办"，其 `<a id>` 锚点放在**标题之后**、用空行隔开（对齐 `packages/util/deque/README.md:90-92`）。
- 测试导入用**相对路径**（若将来加测试）。
- 不做全仓递归扫描（实测 120s 超时）；窄检查用 `pnpm vitest run packages/taolu/<pkg>`。
- 行数统计用 `Get-Content -Raw` 计 `` `n ``，**不要用 `Measure-Object -Line`**（本环境系统性少计）。

## 7. 验收（可机械判定）

**V1 — 骨架字段**：三包的 `package.json` 与 `tsconfig.json` 满足 §2 表格逐项；`references` 为 `[]`。

**V2 — 不注册工具（核心）**：grep 三包 `src/**` 断言**不含** `ctx.tool`、`ctx.effect`、`register`、`ctx.plugin`；`index.ts` 只导出类型与 config。

**V3 — 类型检查**：`tsc -b tsconfig.host.json` 退出码 0。
> **不得**用叶子构建 `tsc -b packages/taolu/<pkg>` 代替——DEC-039 明文规定叶子构建只编译 `src` 自己，**不构成类型检查通过的证据**。（本会话已因此误判过一次 V5。）

**V4 — emit 残留**（在 V3 之后）：三包 `src/**` 下无 `.js`/`.d.ts`/`.d.ts.map`/`.js.map`。

**V5 — 六道门禁**：`verify-tsconfig-paths --check`、`verify-module-graph --check`、`verify-package-readme-model-experience`、`verify-package-readme-summaries`、`verify-export-jsdoc`、`verify-translation-pairing` 全部退出码 0。

**V6 — lock importer**：`pnpm-lock.yaml` 中出现三个新包的 importer。

**V7 — 组索引表**：`packages/taolu/README.md` 与 `.zh.md` 的包表含三个新包行，且 `verify-translation-pairing` 对它们通过。

## 8. 停止条件

- 需要注册任何工具才能让结构"看起来完整" → 停止并报告（这正是本卡要避免的）。
- 需要新增依赖 → 停止并报告。
- 需要改动 §5 allow 以外的文件 → 停止并报告。
- `tsc -b tsconfig.host.json` 失败且根因不在本卡范围 → 停止并报告。
- Agent Note 只写英文侧导致配对门禁变红 → 停止，补齐中文侧与配对记录后再继续。

## 9. 报告要求

每项验收的**原始输出与退出码**；实际改动的全部文件清单（含 mtime 窗口内）；V2 的 grep 断言原始输出；未达成项如实标注。
