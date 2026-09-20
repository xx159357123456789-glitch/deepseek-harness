# UI-V4 计划：模块入口入 composer · 移除权限胶囊

## 1. 目标

composer 工具行出现模块入口 chip 且不再渲染权限胶囊；`verify-client-catalog` 由红转绿。

## 2. 计划与预期结果（一行 = 一次派发 = 一个子 agent）

| # | 子 agent | 本次负责的任务 | 限定改动的文件（越界由代码拦截） | 预期实现的功能 | 上游依赖 | 验收（TDD） | 批注 |
|---|---|---|---|---|---|---|---|
| 1 | `impl-entry-to-composer` | 模块入口注册从 `sidebar.footer.action` 迁到 `conversation.input.left`，触发器改为工具行紧凑 chip；随座位退役 rail 形态与不可达的无会话分支 | packages/client/ui-taolu-research/src/client/index.ts、packages/client/ui-taolu-research/src/client/ModuleNavigator.tsx、packages/client/ui-taolu-research/src/client/ModuleNavigator.module.css、packages/client/ui-taolu-research/src/client/locales.ts、packages/client/ui-taolu-research/tests/browser-plugin.client.spec.tsx、packages/client/ui-taolu-research/tests/taolu-research-panel.client.spec.tsx、packages/client/ui-taolu-research/tests/navigator-styles.client.spec.ts、packages/client/ui-taolu-research/tests/module-picker.client.spec.tsx、packages/client/ui-taolu-research/README.md、packages/client/ui-taolu-research/README.zh.md、packages/client/ui-taolu-research/README.i18n.yaml、packages/extensions/cordis-client-runner/src/client/slot-catalog.ts、.agents/notes/implemented/feature/2026-09-15-module-entry-in-composer.md、.agents/notes/implemented/feature/2026-09-15-module-entry-in-composer.zh.md、.agents/notes/implemented/feature/2026-09-15-module-entry-in-composer.i18n.yaml、.artifacts/ui-preview/v4a/ | ① `+` 之后出现 chip（字形 + 模块名 + `aria-haspopup="dialog"`），点击打开与冻结基线时刻一致的命令面板；② 侧栏底部再无模块入口，`sidebar.footer.action` 只剩 `extensions/ui-cordis`；③ **rail 形态退役**：新座位不带 owner props（packages/client/ui-conversation/src/client/contract/slots.ts:171-172），删除 `ModuleNavigator.tsx` 的 `wide` 解构 / `css.wide` / `css.rail` 分支与 `ModuleNavigator.module.css` 的 `.rail`、`.rail .trigger`、`.wide` 规则；同步修 packages/client/ui-taolu-research/tests/module-picker.client.spec.tsx:122-136 的 `ModuleNavigatorProps` 字面量（删 `wide: true`）与 navigator-styles.client.spec.ts:140-149 的 rail 断言；④ **无会话分支不可达**：座位仅在 `input !== undefined && sessionId !== undefined` 时渲染（packages/client/ui-conversation/src/client/skeleton/InputBar.tsx:529-531），故删除 navigator 的 `hasSession` 与 `navigator.noSession` 文案，并改写 module-picker.client.spec.tsx:345-362 那条「无会话时拒绝」用例；⑤ **覆盖继承**：删掉 ④ 的用例会让 modules.ts:137（`if (!hasSession) return { disabled: true }`）的 false 分支失去覆盖，而 modules.ts 与 ModulePicker.tsx **不在本行范围**，故本行必须在 packages/client/ui-taolu-research/tests/taolu-research-panel.client.spec.tsx 内补一条直接用例 `paletteGroups(TAOLU_MODULES, '', false, …)`，把该分支的覆盖接管过来；⑥ chip 墨与 composer 卡面合成后 ≥ 4.5:1；⑦ `verify-client-catalog` 由红转绿；⑧ **先补台架声明**：browser-plugin.client.spec.tsx 的 `runtime.declare` 目前只声明 `sidebar.settings`、`sidebar.footer.action`、`sidebar.right.pane.tab`、`tool.call.toolview`（:80-89），需加 `conversation.input.left`，否则新座位的 entries 断言无处可读 | 立即 | **先写失败测试并贴红输出**：browser-plugin.client.spec.tsx 断言 `slots.entries('sidebar.footer.action')` 长度 0、`slots.entries('conversation.input.left')` 长度 1；taolu-research-panel.client.spec.tsx 断言触发器不再依赖 `wide` 并新增 `paletteGroups(TAOLU_MODULES, '', false, …)` 用例。**浏览器探针先写先跑**（改动前 chip 在侧栏底部，断言「chip 在工具行」必然红），贴红输出，再实现到绿。取样前置条件写进探针并断言：`entrySurfaceShown === false`、`menusOpen === 0`、`dialogsOpen === 0`，禁缓存 + `ignoreCache` 重载 | — |
| 2 | `impl-drop-permission-chip` | 从 composer 工具行移除权限胶囊，并删除因此成为孤儿的组件、样式与文案 | packages/client/ui-conversation/src/client/skeleton/InputBar.tsx、packages/client/ui-conversation/src/client/skeleton/InputBar.module.css、packages/client/ui-conversation/src/client/skeleton/PermissionSelect.tsx、packages/client/ui-conversation/src/client/skeleton/PermissionSelect.module.css、packages/client/ui-conversation/src/client/locales.ts、packages/client/ui-conversation/tests/input-bar.client.spec.tsx、packages/client/ui-conversation/tests/composer-chip-styles.client.spec.ts、snapshots/web/（记录权限控件的 .expected.md，约 65 个文件）、apps/web/tests/expected/（约 20 个文件）、apps/web/tests/approval-composer.e2e.ts、apps/web/tests/permission-policy-context.e2e.ts、apps/web/tests/seeded-history.e2e.ts、packages/client/ui-conversation/README.md、packages/client/ui-conversation/README.zh.md、packages/client/ui-conversation/README.i18n.yaml、.agents/notes/implemented/feature/2026-09-15-composer-drops-permission-chip.md、.agents/notes/implemented/feature/2026-09-15-composer-drops-permission-chip.zh.md、.agents/notes/implemented/feature/2026-09-15-composer-drops-permission-chip.i18n.yaml、.artifacts/ui-preview/v4b/ | ① 工具行不再渲染任何权限控件（`PermissionSelect.tsx` 与 `PermissionSelect.module.css` 删除）；② `InputBar.tsx` 不再 import `PermissionSelect`；③ 默认权限仍是 `workspace-write`，`/permission` 命令与设置页权限行仍在，被删的是**三个权限界面之一**（composer 工具行那一个）；④ ui-conversation 的 locales.ts 中只被 PermissionSelect 读取的键（`input.accessMode`、`access.preset.*`、`access.confirm.*`，共 9 键 × 2 语）随功能一并删除；⑤ InputBar.module.css 中引用已删组件的过时注释修正，`container-type: inline-size` 保留（ui-model-selection 的 ModelSelect.module.css:77 仍依赖同一匿名容器） | 立即 | **先写失败测试并贴红输出**：packages/client/ui-conversation/tests/input-bar.client.spec.tsx 断言工具行内权限控件数为 0（按可访问名查询）。实现后贴绿输出。工具行的浏览器断言由第 3 行承担 | — |
| 3 | `review-integration` | 只读独立审查：第 1、2 行合起来的真实渲染与行为 | —（只读） | ① 工具行内四个具名控件的**相对顺序**为 `+` → 模块 chip → 模型 → 发送，且不存在权限控件（该行另有 ui-plan 的计划 chip 与 ContextMeter，非本计划范围，不作穷举条件）；② chip 打开的面板与冻结基线时刻一致（搜索/四组/双列/键盘/焦点归还）；③ `verify-client-catalog` 绿；④ chip 对比度实测值 | 等 `impl-entry-to-composer` 与 `impl-drop-permission-chip` 完成后启动 | 复跑门禁 + 独立测浏览器；与实现者结论不一致时以审查者为准；不得引用实现者自述作为证据 | — |

## 3. 边界（代码拦截）

**每行独立注册为一个任务并各自冻结基线**；绑定某行子 agent 时其 `allow` = 该行「限定改动的文件」列，与该行基线恰等。第 3 行只读，不注册 `allow`。

**基线诚实说明**：基线记录**当下工作树**，该树带有另一条工作线的未提交改动。与本计划直接相关的是本包内三个文件——packages/client/ui-taolu-research/src/client/ModulePicker.tsx、packages/client/ui-taolu-research/tests/module-picker.client.spec.tsx、packages/client/ui-taolu-research/tests/theme.client.spec.tsx——以及 .agents/notes/implemented/feature/2026-09-15-module-picker-command-palette.md 与其 .zh.md、.i18n.yaml。**行 1 必须改 module-picker.client.spec.tsx**（删 `wide: true`、改写无会话用例），因此该文件的基线指纹是**两条线之间的协调点**：若那条线在本行执行期间继续写该文件，以本行基线的冻结时刻为准，冲突时停下报告，不得自动合并。其余外来足迹还包括 packages/client/ui-chat/tests/chat-surface-styles.client.spec.ts、tsconfig.client.json（客户端 typecheck 聚合本身，外来改动可影响本行绿灯）、未跟踪的 packages/client/ui-taolu-research/src/client/scheme-manifest.generated.ts、scripts/gen-scheme-manifest.ts、scripts/gen-scheme-manifest.client.spec.ts、assets/scheme/。

**执行顺序**：本计划（V4）先执行；品牌与配色是**另一份计划（V5）**，它需要 packages/client/ui-taolu-research/src/client/locales.ts、index.ts、ModuleNavigator.module.css 与 README 三件套——这些均由本计划行 1 独占，故 V5 必须在本计划结项后另行注册与冻结，不复用本次基线。

禁止清单（越界写入由机制直接拒绝）：

- packages/taolu/**
- packages/client/ui-primitives/**
- packages/interaction/permission-presets/**、packages/client/ui-permission-presets/**（第 2 行之后必须仍可用）
- packages/client/ui-conversation/src/client/contract/**
- packages/client/ui-taolu-research/src/client/{ModulePicker.tsx,modules.ts,ModuleState.tsx}
- packages/client/ui-taolu-research/src/client/{Brand.tsx,Brand.module.css,theme.ts} 与 packages/client/ui-taolu-research/tests/{brand.client.spec.tsx,theme.client.spec.tsx}（属 V5 计划）
- 除第 1、2 行「限定改动的文件」列所列文件外，其余 packages/client/**（含 packages/client/ui-model-selection/src/client/ModelSelect.module.css，其 :75 的注释在本计划内保持过时）
- architect/**

## 4. 验收（TDD）

- 完成定义是**测试由红转绿**：先贴先写的失败测试的**失败输出**，再贴实现后的**通过输出**。浏览器探针同样必须先写先跑并贴红输出——改动前 chip 在侧栏底部，断言「chip 在工具行」必然失败。
- 每行至少一条断言落在**用户可见或产物可验证**的事实上（chip 的实际渲染、座位注册名、实测对比度），不落在内部实现细节上。
- 报告须给出可复现命令与退出码；未达成项如实标注为未达成。
- 浏览器取样的前置条件必须在探针内断言：应用已完成入口步（`entrySurfaceShown === false`）、`menusOpen === 0`、`dialogsOpen === 0`，且禁缓存 + `ignoreCache` 重载后再测。
