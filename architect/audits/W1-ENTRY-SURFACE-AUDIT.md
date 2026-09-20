# W1 入口面只读审计（2026-09-12）

状态：已完成。执行者：DeepSeek Flash 只读审计子代理 `3917d582`。未写任何文件、未跑构建或测试。
用途：为 REQ-ENTRY-001 / REQ-ENTRY-003 的实现落点与状态门控提供证据。所有行号对应当前工作树。

## 结论

- **实现落点**：`packages/client/ui-conversation/src/client/skeleton/ConversationRoot.tsx` 的 hero 分支。会话前状态已经是那里的一等阶段（`:272-273` 定义 `hero`，`:355` 计算 `phase`，`:373` 挂 `data-phase`），无会话时该分支只渲染 hero 外观加一个 inert 输入框（`:324`、`:329-344`）。
- **"更换模式"落点**：加性列表槽 `sidebar.footer.action`（声明 `ui-sidebar/src/client/contract/slots.ts:50`，渲染 `SidebarRoot.tsx:271`），本分支的 `ui-taolu-research` 已在使用该座位（`ui-taolu-research/src/client/index.ts:106-119`）。
- **明确的错误做法**：往 `sidebar.settings` 再注册一个同优先级占位者——`ui-settings-general` 已以默认优先级占位，同优先级第二次注册在加载时抛错（`ui-slots/src/index.ts:839-841`）。

## 冷启动事实

- `hero` 的判定是 `sessionId === undefined || (shellPhase === 'blank' && (openState === 'open' || summaryBlank === true))`（`ConversationRoot.tsx:272-273`）。**因此今天的 `hero` 含义是"空会话"，不是"没有会话"。**
- `sessionId` 来自 `session-maybe` 作用域的标准属性（`ui-session/src/client/index.ts:200-204`、`:417-418`、`:354-356`、`:428-438`）。
- 输入框是一个无条件的 session-maybe 槽，`sessionId === undefined` 时为 inert；**它永远不会按需创建会话**（`:319-344`）。会话只经工作区连接产生：`openWorkspace → connectWorkspace` 复用该工作区的空会话或 `sessions.create({ workspaceId })`（`ui-workspace/src/client/navigation.ts:118-131`、`:139-146`）。

## 关键更正：刷新会自动产生一个空会话

`ui-workspace` 的 `watchNavigation` 首次 reconcile（`navigation.ts:197-239`）在第一个 ready 的工作区+会话快照上运行：`current === undefined` 时取 `recentWorkspace`（`:210`、`:253-272`），调 `connectWorkspace`（`:216`，复用空会话或新建，`:118-131`），再打开它（`:219-221`）。

**后果**：只要有至少一个已注册工作区，刷新后就会存在一个真实的宿主空会话。因此把"显示四个按钮"的门控写成 `sessions.list.current === undefined` 是错的——除了全新的空安装，它几乎从不成立。

`connectWorkspace` 会**优先复用**同 cwd 的空会话（`:121-126`），所以刷新不一定新增会话。

## 槽位占用现状

| 槽 | 类型 | 占用者 |
|---|---|---|
| `conversation.hero.agentPreset` | single（`ui-conversation/src/client/contract/slots.ts:163-164`） | `ui-agent-preset`（优先级 0，`index.ts:158-162`） |
| `conversation.hero.workspace` | single（`slots.ts:160`） | `ui-workspace` |
| `conversation.hero.brand.mark` | single（`slots.ts:162`） | `ui-taolu-research` |
| `conversation.composer` | chain（`slots.ts:158`） | 无会话时**不可用**：`fallbackOnly: sessionId === undefined`（`ConversationRoot.tsx:359`） |
| `sidebar.settings` | single（`ui-sidebar/.../slots.ts:45`） | `ui-settings-general`（优先级 0） |
| `sidebar.footer.action` | list（`slots.ts:50`） | `ui-taolu-research`、`extensions/ui-cordis` |
| `shell.overlay` | list（`ui-layout/src/client/index.ts:91`） | 空闲；但文档化为点击穿透层，只能浮在其上、不能替换 hero |

**single 槽的优先级语义**：同优先级第二次注册抛错；优先级更低的注册者遮蔽并渲染（`ui-slots/src/index.ts:757-763`、`:839-841`、`:964-967`）。

## 已存在的"全屏阻断面"机制

`packages/client/ui-primitives/src/OnboardingSurface.tsx:12-26`：body 端口化一个全屏舞台，并在挂载期间把 `#root` 置为 `inert`。这是仓库里已有的**阻断式全屏面**先例，且它位于 `ui-primitives`，**不依赖设置域**（设置只是它的一个消费方，经 `settings.onboarding` 槽）。四入口首屏若需要阻断形态，应复用该机制而不是新造。

## 工作区依赖

- hero 本身不需要工作区：零会话零工作区时 hero 照常渲染（"Choose workspace" 芯片 + inert 输入框），出厂 e2e 断言的正是这个（`apps/web/tests/startup-auto-selection.e2e.ts:43-63`，工作区在 `:67` 才连接）。
- **创建会话需要工作区**：`connectWorkspace` 对未知工作区抛错（`navigation.ts:113-115`）；`startSession()` 在解析不到工作区时改为 `sessions.clear()`，即回到纯粹的"无会话"视图（`navigation.ts:154-169`）。
- 因此入口点击要么先走工作区步骤（hero 现有芯片就是这一步），要么新增一条当今不存在的 `create({ cwd })` 路径。

## 需要重新基线化的测试

今天断言"冷启动即 hero"的用例必须重写，因为新的入口阶段要与 `hero` 可区分：

- `apps/web/tests/startup-auto-selection.e2e.ts:43-63` 与刷新后阶段序列断言 `:123-141`（当前要求恰好 `['hero']`）。
- `packages/client/ui-conversation/tests/assembly-surfaces.client.spec.tsx:144-163`。

## 未解决

- 是否需要一个新的 `data-phase` 取值来标记入口阶段，还是复用 `hero` 并靠子槽区分——取决于下面这条产品决定。
- "用户还没选模式"这一事实由什么承载。今天的候选：无会话（需抑制自动连接）、一个新的客户端本地标记（引入 1 个新事实），或会话预设本身（需要一个哨兵预设）。审计不替产品决定。
