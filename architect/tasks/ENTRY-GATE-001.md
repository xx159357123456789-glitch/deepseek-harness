# ENTRY-GATE-001 阻断入口面与更换模式（任务卡 · 修订 R1）

状态：已冻结，待派发。修订 R2（2026-09-12）：批准包 tsconfig 授权（仓库 TS 布局要求每个 workspace 依赖有 `references` 项），并预授权可能被依赖边牵动的 module-graph 生成物；验收 5 的浏览器层改为架构师承担的交付后动作。R1 修订：实现者动手前停手报回三条阻断，架构师据此**撤回 DEC-029 的机制**并改走第三条路，授权范围随之大幅收窄。
来源：DEC-023/027/028/031/033、[W1 入口面审计](../audits/W1-ENTRY-SURFACE-AUDIT.md)、REQ-ENTRY-001/003/006。

## 触发本次修订的阻断（实现者报回，架构师已独立核实）

**F1（前提错误，已核实）**：`Config` 字段**到不了浏览器 `apply`**。cordis.yml 的 `config:` 只到 node 半边；浏览器由 boot manifest 组合，`packages/client/web/src/boot-client.ts:50` 是 `loader.create({ name })`，`WebBootEntry`/`WebBootGraph`（`packages/client/modules/src/client/manifest.ts:82-93`）**没有 config 通道**。后果：产品层在补丁里设 `autoConnect: false`，`dump-config` 会显示已关闭，**而浏览器照样自动连接**——这正是 DEC-031 描述的假绿。**DEC-029 的机制作废。**

**F2/F3（阻断，已核实）**：入口要选定预设只能走 `ctx.remote.agentPresets.select(sessionId, presetId)`（`ui-agent-preset/src/client/seat-store.ts:197`；`sessions.create` 无预设参数），连工作区要 `ctx.uiWorkspace`（`ui-workspace/src/client/navigation.ts:110-173`）。两者都要求 `packages/client/ui-taolu-research/package.json` 增加依赖边。原卡未授权该文件。

## 架构裁定

### 裁定一：F1 两个候选都不选，改走"客户端本地交互事实"

不采纳 (a)（授权 `ui-workspace` node 半边 + `webserver/index-inject` 推送）：它要动一个 shell 包、新增一条 boot 注入通道，并把"通用 Web profile 行为不变"从**结构保证**降级为**默认值保证**。

**采纳 (c)：不再抑制自动连接，把门控建在产品插件自己的"已选模式"交互事实上。**
- 空会话照旧被自动创建（对用户不可见），阻断面覆盖应用并把 `#root` 置 inert，直到用户选定入口。
- 选定 → 用 `agentPresets.select` 把该入口预设落到那个空会话上 → 交互事实置真 → 阻断面卸载。
- 刷新 → 该事实是内存态，随应用生命周期重置 → 阻断面重现。REQ-ENTRY-001 的"每次冷进入都要选一次，包括刷新"由此自然成立。
- **结果**：`ui-workspace` 一行不改、无 boot 通道、`docs/config-catalog.*` 不动、**新增公共接口回到 0**。"通用 profile 行为不变"是**结构上**成立，不是靠默认值。

**权威分离（一个事实一个权威，不产生第二真相）**：
- **能力权威** = 会话的预设（组合决定工具，未变）。
- **门控状态** = 产品插件的声明式 store，回答的是"本应用生命周期内用户是否已走过入口这一步"。这是**交互状态**，`packages/client/AGENTS.md` 明确允许由 register 处声明的 store 承载（selection / drafts / panel widths 同类）。

**代价（显式记账）**：DEC-023 的"新增业务状态 0"修正为"**新增业务状态 0；新增 1 个客户端交互事实**"。它不入会话日志、不跨刷新、不影响任何能力边界。

### 裁定二：授权 `packages/client/ui-taolu-research/package.json`，并有限授权锁文件

F2/F3 是真实运行期依赖，必须声明。因此授权该 `package.json`，并**有限授权 `pnpm-lock.yaml`**（条件见下）。

## 接口契约（冻结）

1. **门控事实** = 插件 store 的"本应用生命周期内已选定入口"。
2. **阻断形态** = 复用 `packages/client/ui-primitives/src/OnboardingSurface.tsx:12-26`（body 端口 + `#root` inert + 卸载恢复）。不新造。
3. **单一座位两种状态**：`sidebar.settings`（single、根作用域，渲染于 `packages/client/ui-sidebar/src/client/SidebarRoot.tsx:273-275`；`ui-settings-general` 已禁用故空出）。有会话时渲染"更换模式"触发行（须同时支持宽栏与 56px 轨道，参照 `ui-settings-general/src/client/SettingsRoot.tsx:182-204`）；无选定入口时渲染阻断式四入口面。声明所渲染的每个子槽，用 `ctx.slots.inject` 等待声明。
   **R2 更正（实现者按 TS 报错纠正，架构师采纳）**：`ui-settings-general/src/client/index.ts:146-158` 只能作为**注册结构**的模板，不能作为**注入工厂签名**的模板——那个注册**没有 store**，其工厂只收 `(actions?)`。**当注册处声明 store 且作用域非 session 时，工厂签名是单参 `(actions)`**，不是 `(sessionId, actions)`；照抄模板会得到 `No overload matches this call`。此规则应同时补进 `packages/client/AGENTS.md` 的 slot 规则（另立小卡，不在本任务）。
4. **选定流程**：解析目标工作区 → 连接（可能**复用**该工作区的既有空会话）→ `agentPresets.select(sessionId, <入口 id>)` → 置交互事实。**不得假定新建会话已是目标预设**（`connectWorkspace` 会复用，`navigation.ts:121-126`）。
5. **零工作区**必须给出可操作路径（现有 hero 工作区芯片即此步，`ConversationRoot.tsx:293-317`），不得静默无效。
6. **更换模式** = 清除当前会话选择（`navigation.ts:166` 既有路径）→ 交互事实复位 → 阻断面重现；原对话留在历史中并保留自己的模式标签。
7. **文案**全部走客户端本地化字典（`verify-client-ui-i18n` 强制）；四入口名称与 `preset.yml` 一致：运营 / 售前 / 方案 / 售后。

## 逐文件授权（唯一写入者：待分派实现者）

| 文件 | 操作 | 唯一目的 |
|---|---|---|
| `packages/client/ui-taolu-research/src/**` | 修改/新增 | 入口面与更换模式（新增 `entry/` 域；`apply.ts` 为唯一跨域装配点） |
| `packages/client/ui-taolu-research/tests/**` | 修改/新增 | 组件与交互测试 |
| `packages/client/ui-taolu-research/package.json` | 修改 | 声明 `@deepseek-ai/dsh-api-remotes`、`@deepseek-ai/dsh-client-ui-workspace` 等真实依赖边 |
| `packages/client/ui-taolu-research/tsconfig.json` | 修改（R2 追加） | 仓库 TS 布局要求每个 workspace 依赖有对应 `references` 项（`packages/AGENTS.md`）；缺则 `pnpm run typecheck` 必红。**该文件已授权即覆盖任意所需的 references 项**，不必逐条申请 |
| `docs/module-graph.md`、`.zh.md`、`.i18n.yaml` | 修改（R2 预授权，**非义务**） | 仅当新依赖边导致生成器要求重出时才动，且必须由生成器产出 |
| `apps/web/tests/startup-auto-selection.e2e.ts` | **应当保持逐字节不变**（R2 裁定） | 见下方 e2e 裁定 |
| `pnpm-lock.yaml` | 修改（**有条件**，见下） | 使 importer 与清单一致 |

**锁文件条款（R2 重写；原条件 1/2 在本检出上不可同时成立，实现者指出并已采纳）**

失败原因：原条件 1 的前提（"importer 已存在则不得改"）与事实相反——`packages/client/ui-taolu-research` 这个 importer 在 HEAD **和**本轮基线里**都不存在**（`git show HEAD:pnpm-lock.yaml` 无该键，因为该包未提交）；原条件 2 假设 install 是显式命令，实际上 **pnpm 11 会在清单与锁文件失配时自行触发 install**——实现者跑 `pnpm exec tsc` 就触发了，这不是它能控制的。

**有效条款（今后同类任务照此写）**：
1. 先在**只读**状态下判定：该 importer 是否已含所需条目。
2. 报告**动手前**的锁文件 SHA-256，并在任何时候察觉哈希变化时如实报告（无论是自己触发还是 pnpm 隐式触发）。
3. 报告**可归因于本卡的最小增量**（新增了哪几条），并把**无法归因**的部分明确标为不可归因——不要声称整体干净。
4. 若出现**超出相关 importer** 的增量且可归因于本次操作，停手回报。
5. 并行会话随时可能重写锁文件；发现外部改写如实报告，不要试图"修好"。

**R2 实际结果（架构师已独立复核）**：实现者未跑 `pnpm install --lockfile-only`；`pnpm exec tsc` 触发 pnpm 隐式 install，哈希由 `B81578CD…` 变为 `8400A8FE…`。架构师实测：`8400A8FE…` 吻合；importer 已存在且含所需条目；**`pnpm install --frozen-lockfile --lockfile-only` exit 0 且探测不写文件** → **清单与锁文件自洽**。可归因本卡的最小增量为 3 条 devDependency。隐式 install 属超出卡内命令授权的偏离，**如实上报即为正确处置，不记为违规**。

禁止：`packages/client/ui-workspace/**`、`packages/preset/**`、`packages/settings/**`、`packages/taolu/**`、`packages/bundle/**`、`docs/**`、新建客户端包、`architect/**`、`D:\claude\*`。

## 验收

1. **冷启动阻断**：已有注册工作区时打开产品，只看到四入口；底层应用不可达（`#root` inert）。点"售前"后进入会话界面。
2. **零工作区**：给出可操作路径，不得静默无效。
3. **复用空会话时模式正确**：以"售前"进入、不发言、刷新回入口面、改选"方案" → 会话运行**方案**而非售前。
4. **更换模式**：点击回到入口面；原对话仍在历史中且保留模式标签；**再选另一入口得到"运行新模式的会话"**——同一空白会话被改选、或新建会话，两者都算。
   **R2 更正（实现者指出，架构师采纳）**：原措辞"得到新会话"与验收 3 的复用机制矛盾。`agentPresets.select` 只在空会话生效，且连接会带回同一空白会话，所以同一工作区下**不可能是新会话**。验收判据是**该会话运行的预设等于新选的入口**，不是会话 id 是否变化。
   **已知未覆盖面（交付时如实声明，不阻断）**：`changeMode` 在"工作区可达"时走 `uiWorkspace.startSession(workspaceId)`；实现者只覆盖了"清空即回门控"的 stub 路径，真实 `startSession` 路径**无端到端证据**。逻辑成立（新/复用的空会话 id ≠ store 记录的 id），但由独立审查者优先尝试证伪。
5. **设置移除证据（W2 转交）——按 R2 拆成两层**：
   - **(a) 组合层：已完成**（ENTRY-WIRE-001 已接受：5 行 disabled、fiber ACTIVE、17 处 `inject(['settings'…])` 全为可选形式）。**不要重做。**
   - **(b) 浏览器层：改为架构师交付后自取的验收动作**，不是本任务交付物。原因：要在浏览器里看到产品行为必须叠加 `dsh-taolu-web`，而 `apps/web/tests/scaffold.ts:527-533` 的补丁在 overlay 之后应用且**整体替换** `config`，会把 overlay 给的 `roots` 冲掉，导致四入口预设不在 roster 里。产品预览的启动脚本在 `architect/launch/`，归架构师。若范围内能便宜地拿到，顺手做；拿不到不要绕，交付时说明"浏览器层证据归架构师"即可。
6. **通用 profile 未受影响**：本卡不触碰 `ui-workspace` 与任何 boot 通道，故为结构性成立；仍需一条说明性证据（例如确认这些文件在本卡 diff 中为空）。

## e2e 裁定（R2）

`apps/web/tests/startup-auto-selection.e2e.ts` 跑的是**通用 web profile**，而 `packages/bundle/web-app/package.json` 不声明 `ui-taolu-research`。按 DEC-035，通用 profile 的行为**结构上**未受影响——因此它现有的 `['hero']` 刷新断言**正是验收 6 的证据**，往里叠 taolu overlay 会同时毁掉它的用途并冲掉 `agent-presets` 的 `roots`。

**裁定：该文件在本次交付中保持逐字节不变。** 若 R1/R2 改动没让它变红，那是**正面结果**，照原样报告；不得为了"有改动"去动它。若它变红了，停手回报——那说明通用 profile 被影响了，是设计问题。

## 预算

生产文件 ≤ 8；子代理 1 实现者 + 1 独立审查者。新增业务状态 0、模型调用 0、持久字段 0、后台调度 0、**新增公共接口 0**（唯一新增是 1 个客户端交互事实，见裁定一）。

## 测试与门禁

**类型门禁（R2 两度更正，DEC-039 / DEC-041）**：门禁命令是**仓库自己的入口** `pnpm run typecheck`（内部 = `build:lib:host` + `tsc -b tsconfig.client.json`），报告其**原始输出与 exit code**。叶级 `tsc -p packages/…/tsconfig.json --noEmit` 只编译 `src`，不构成证据（第一次交付时叶级为绿、聚合为红，5 处 `TS2339: Property 'store' does not exist on type 'StoreInstanceLike'`）。

**并且：会 emit 的命令必须前后各查一次残留。** `tsc -b` 会连带构建被引用的项目，产物**就地**落进源码树——本卡第一次交付时 `vendor/cordis/src/fiber.js` 顶替了 `fiber.ts`，导致 **Cordis 自身被影子文件替换**、`ctx.fiber` 变 undefined、整张共享测试台塌掉（含另一会话的 spec）。扫描范围**必须包含 `vendor/**/src`**：`vendor` 与 `packages` 两处、只删有同名 `.ts` 兄弟的当天产物，并在报告中给出残留为 0 的证据。注意 `pnpm run typecheck` 内部的 `build:lib:host` **同样可能触发同类 emit**，所以这条自检是**替代不了**的，不是被新命令取代。

按 `packages/client/AGENTS.md` 阶梯：内循环 `pnpm run test:gui`；触及装配产物或可见 UI 输出 → `DSH_SNAPSHOT=replay pnpm run test:web`。**不得据以判绿**：`verify-cordis-config` 的平面分离/闭包检查（DEC-031），以及本检出上必然 exit 1 的既知符号链接原因。范围核查标签不是内容 diff（DEC-033）——验收须由审查者读实际字节。

## 暂停条件

- 需要新建客户端包、或需要改锁文件中**本 importer 以外**的部分 → 停手回报。
- 需要改 `ui-workspace`／`packages/preset/**`／`packages/settings/**`／`packages/taolu/**` 才能通过 → 停手回报，那是设计问题。
- 发现验收场景本身有问题 → 回报，不得改场景迁就实现。
