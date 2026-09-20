# LIT-FLOW 消费方缺口交接单

日期：2026-09-16。状态：待认领（**未修改任何产品文件**）。
来源：`LIT-FLOW-001`（文献计量学四步检索式构建）与 `LIT-FLOW-002`（消费方与翻译对收尾）执行期间，由两个实现者按停止条件上报，架构师独立核实。

## 变更事实

文献计量学能力由**单工具**改为**三工具**：

| | 名字 |
|---|---|
| 历史（已停止注册，仅投影回放旧会话） | `taolu_literature_feasibility` |
| 新：拆词 | `taolu_literature_decompose_topic` |
| 新：扩展 | `taolu_literature_expand_plan` |
| 新：执行 | `taolu_literature_execute_query` |

聚合常量 `TAOLU_LIT_TOOL_NAMES` 与三个单名常量已由 `@deepseek-ai/dsh-tool-literature` 包根导出（`LIT-FLOW-002` 完成）。

## 缺口 1（生产代码，需在飞工作流处理）

`packages/client/ui-taolu-research/src/client/research-card.ts:56`

```ts
export const RESEARCH_LIBRARY_TOOLS = {
  ...
  bibliometrics: 'taolu_literature_feasibility',   // ← 已不再是注册中的工具名
  ...
}
```

- **影响**：该表把调研名册库映射到「哪个工具的 `tool/call` 事件算这个库被调研过」。三工具注册后，新会话里 bibliometrics 行不再能匹配任何事件，名册状态会退化为「未执行」。
- **核实证据**：文件 mtime `2026-09-16 21:30:11`，`git status` 显示为 `??`（untracked，未提交）；同批文件与其测试、`assets/taolu/skills/full-library-research.md` 的 mtime 集中在 21:29–21:30，属同一条在飞工作流（full-library-research / research-report 特性）。
- **需要的改动**（由该工作流决定语义后实施）：
  1. 表值改为覆盖三个新名——若「被调研过」只应算真实检索，取 `taolu_literature_execute_query`；若拆词/扩展阶段也算，则表值类型需放宽为名字集合。**这是一个语义决定，不能由改名自动完成。**
  2. 同步 `packages/client/ui-taolu-research/tests/research-card.client.spec.tsx:259` 的断言。
- **为什么不建卡**：该文件此刻属于在飞任务范围（本仓既有先例：在飞任务的文件不得被其他任务纳入范围）。抢改会覆盖未提交的他人工作。

## 缺口 2（模型可见技能，需在飞工作流处理）

- `assets/taolu/skills/full-library-research.md:48` —— 技能表把 bibliometrics 指向旧工具名。
- `.agents/skills/full-library-research/`（会话侧派生副本，目录）——同源内容。

同目录的 `README.md:43` 与 `literature.md` 已由 `LIT-FLOW-001` 更正为三新名，故这两个文件是同一批内容中的漏网项。两者均为 `??`（untracked，在飞）。

## 缺口 3（deferred，无门禁依赖）

`packages/taolu/tool-research-report/` 以旧名作举例：`src/tool.ts:7`、`src/index.ts:10`、`README.md:12`、`README.zh.md:12`。散文提及，语义仍可读，无门禁依赖；且该包在同批在飞改动中，一并留待其作者处理。

## 缺口 4（记录不修）

`docs/tool-catalog.zh.md` 的 `qa_answer` 正文段比英文侧少最后一句（附件 `saved at` 路径说明）。这是`LIT-FLOW-002` 授权范围外的另一种漂移（正文段而非结构），按范围约束**只记录未修**，避免在该任务里顺带扩大改动。

## 应保留的旧名命中（正确，不是陈旧）

| 位置 | 为什么正确 |
|---|---|
| `packages/taolu/tool-literature/src/constants.ts:40` | 历史名常量本体，投影需用它回放旧会话 |
| `packages/taolu/tool-literature/tests/schema-drift.spec.ts:247` | 断言该历史名的取值 |
| `packages/taolu/tool-literature/README.md:93` / `README.zh.md:93` | 描述「拆分前写入的会话携带历史工具名」 |

## 复现命令

```sh
rg -n "taolu_literature_feasibility" --glob '!architect/**' --glob '!pnpm-lock.yaml' --glob '!**/node_modules/**'
git status --short -- packages/client/ui-taolu-research/src/client/research-card.ts \
  packages/client/ui-taolu-research/tests/research-card.client.spec.tsx \
  assets/taolu/skills/full-library-research.md
```
