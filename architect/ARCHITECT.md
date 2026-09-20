# Taolu Agent Platform Architecture Workspace

## Purpose

This workspace is the L0 navigation for the Taolu Agent platform initiative. It records confirmed requirements, architecture decisions, bounded tasks, and acceptance evidence without replacing DSH package documentation or source contracts.

## Authorities

| Subject | Authority |
|---|---|
| Product commitments and status | [Requirements ledger](requirements.md) |
| Cross-boundary technical decisions | [Decision ledger](decisions.md) and linked Agent Notes |
| Delegated work and review state | [Task ledger](tasks.md) |
| DSH architecture | [`docs/architecture.md`](../docs/architecture.md) |
| Package behavior | Owning package README and source |

## Status vocabulary

- **Confirmed fact**: verified from the current target repository, an accepted review, or a direct user commitment.
- **Current observation**: observed in a working tree or external source that is not an accepted target baseline.
- **Proposal**: a design awaiting authorization or implementation evidence.
- **Assumption**: a temporary premise that must be validated before it becomes a contract.
- **Unknown**: information that blocks a stronger claim.

## 计划格式（强制）

每张卡的计划由四块组成，**只有这四块**。不在格式里的内容（背景叙述、非目标长文、复杂度讨论）不进计划，需要时写进对应单元格。

### 1. 目标

一句话，可判定。

### 2. 计划与预期结果（一张大表：一行 = 一次派发 = 一个子 agent）

**计划就是派工单。** 架构师照这张表绑定实现者与审查者。

| # | 子 agent | 本次负责的任务 | 限定改动的文件（越界由代码拦截） | 预期实现的功能 | 上游依赖 | 验收（TDD） | 批注 |
|---|---|---|---|---|---|---|---|

- **子 agent**：命名形如 `impl-<scope>` / `review-<scope>`。**一行就是一次派发**；一行可以拥有多个文件，但**一个文件只能出现在一行里**。
- **本次负责的任务**：一句话说清这次派发交付什么。
- **限定改动的文件**：这一行的 `allow`，逐条列出（目录以 `/` 结尾；生成物标注"（生成物）"；删除要写明"删掉后由谁承担原功能"）。所有行的该列并集 = 冻结基线的 `allow`，**越界写入被机制直接拒绝**。审查行写 `—（只读）`。
- **预期实现的功能**：改完之后**可观察**的事实，不是"写好了"。
- **上游依赖**：`立即`，或 `等 <子 agent> 完成后启动`。同一行的文件互相编译、或被同一次测试运行覆盖时**不得拆行**——拆开是假并行，两个 agent 会互相踩。
- **验收（TDD）**：这一行先写的**失败测试**（测试文件 + 它断言的行为），然后实现到绿。
- **批注**：用户对该行派发的意见，逐行记录。**批准前**用户在意见记在这里；**批准后**该行的任务、限定文件、验收不再变更（要改就出一份新计划），批注只作留痕。空白写 `—`。

### 3. 边界（代码拦截）

- 允许写入的路径集合 = 上表「限定改动的文件」列所有行的并集，与冻结基线的 `allow` **恰等**；绑定某一行的子 agent 时，其 `allow` = 该行这一列。
- **越界的文件工具写入**由执行机制直接拒绝（`write`/`edit` 会被围栏挡下，实测有效）。
- **命令行写入不被围栏覆盖**（2026-09-15 实测：子代理用 pwsh 可以直接写 allow 之外的文件）。因此边界由三件事共同保证：围栏拦住文件工具 + 实现者自律 + 交付后架构师用 `git -c core.quotepath=false status --porcelain` 逐条核对。**必须带 `-c core.quotepath=false`**：中文路径会被 git 转义成八进制，否则范围判定出现假阳性（D1 实例：一次误报 40 份模板越界）。命令行产生的临时证据文件必须在交付前清理并在报告中披露。
- 实现者需要越界时**停下打报告**，不得自行扩大范围；架构师据报告决定是扩大 allow（出新计划）还是自己改并记一条 architect-owned 越界记录。
- 禁止清单逐条点名不允许触碰的路径。

### 4. 验收（TDD）

功能的完成定义是"测试由红转绿"，不是"看起来对"：

- 先贴出先写的失败测试的**失败输出**（证明测试确实在测东西），再贴实现后的**通过输出**。
- **红输出必须落在报告正文里**，不要只存在临时文件：临时文件会在交付前被清理，事后无法独立复核（D1 实例：L1-a 因此只能记为自述证据）。架构师把"先红"记为**自述证据**，不当作独立证据。
- 断言不得与被测数据同源到循环论证的程度：拿"实现者自己算出的值"当期望值只能证明它自洽。**至少一个外部锚点**必须独立可复算（例如黄金摘要常量，由审查者另写实现复算同值）。
- 每张卡至少一条断言落在**用户可见或产物可验证**的事实上，而不是内部实现细节。
- 报告必须给出可复现命令与退出码；未达成项如实标注。

## Current baseline

- **Confirmed fact**: `D:\sqtl` tracks `deepseek-ai/deepseek-harness` at initial commit `c291e7961a515f6d7af9304e7fd1d257929aef26` for this initiative.
- **Confirmed fact**: the initial clone was clean before this architecture workspace was created; the frozen record is `architect/baselines/ARCH-INIT-001.json`.
- **Current observation**: `D:\claude\taolu` contains extensive uncommitted and untracked work, so its files are migration evidence rather than an accepted source baseline.
- **Unknown**: the exact Taolu capability set that is safe and valuable to migrate.

## Workspace map（工作区地图，2026-09-15 整理，DEC-045）

四条工作线 → 各自固定的家：

| 工作线 | 位置 | 说明 |
|---|---|---|
| 代码开发 | `packages/taolu/*`（业务模块包）、`packages/client/ui-taolu-research`（产品 UI）、`scripts/gen-scheme-manifest.ts`、`assets/scheme/` | 全部在 pnpm workspace 内，走标准构建/测试 |
| 知识库网关 | `apps/gateway/`（HTTP API，端口 3181）+ `assets/taolu/skills/` | 企业资产节点；启动 `node --import tsx/esm apps/gateway/src/gateway.ts` |
| 桌面端打包 | `apps/desktop/` | electron-builder 配置齐备；`pnpm run package:desktop:win:x64:unsigned` |
| 自动更新机制 | 客户端半边 `apps/desktop`（electron-updater 已在 devDeps）+ 网关半边 `apps/gateway`（`/api/version` + 安装包下载，Wave 3 实现） | 策略 C 一步到位（用户裁定 2026-09-15） |

架构师工作区（本目录）：

| 目录 | 内容 |
|---|---|
| [`codemap.md`](codemap.md) | **文件落位规范与代码地图——任何新文件落位的唯一依据**，验收时由架构师同步（DEC-046） |
| `plans/`、`baselines/` | 计划注册与冻结基线（机制管理，勿手改） |
| `tasks/` | 任务卡（派发契约） |
| `specs/` | 用户可见设计规格（ui-spec、pixel 系列） |
| `audits/` | 审查报告与源仓库快照审计 |
| `snapshots/` | 架构师会话快照 |
| `launch/` | 启动与运维脚本（`start-taolu*.ps1`、`lan-proxy.js`、`taolu-host-only.patch.yml`——最后者 live 3180 依赖，勿动） |
| `launch/attic/` | 退役脚本与历史日志（lock-* 修复脚本、旧运行日志） |
| 三账本 | `requirements.md` / `decisions.md` / `tasks.md` |
