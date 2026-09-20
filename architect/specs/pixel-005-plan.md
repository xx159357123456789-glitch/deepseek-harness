# PIXEL-005 逐文件整改计划（预览图像素级收敛 · 第二轮）

Status: 待用户批准。依据：`architect/pixel-spec.md` + 并排比对缺口清单（2026-09-11）。芯片策略已定：权限/模型芯片保留但弱化。

## A. 左栏补齐

### A1 工作区选择器卡片
- `packages/client/ui-workspace/src/client/rows/WorkspaceBrowser.tsx`：在会话列表上方增加工作区卡片（当前工作区名 + 下拉箭头），点击沿用既有工作区选择交互（native picker 流程已在该包）。数据：`useWorkspaces` 的当前工作区标量。
- `packages/client/ui-workspace/src/client/rows/Rows.module.css`：卡片样式（深色底上的浅绿边卡片，圆角 8px，与预览一致）。
- `packages/client/ui-workspace/src/client/locales.ts`：新增键 `workspace.current`（"当前工作空间"/"Current workspace"）。
- 测试：卡片渲染当前工作区名；无工作区时不渲染。

### A2 常驻搜索框
- `packages/client/ui-workspace/src/client/rows/WorkspaceBrowser.tsx`（或同层搜索组件）：搜索输入默认展开常驻（不再仅靠图标展开），占位"搜索历史对话…"（键已存在，PIXEL-002 已改）。
- 折叠展开行为保留（点放大镜仍可收起为图标）；出厂状态=展开。
- 测试：默认渲染输入框且占位正确；收起/展开交互不回归。

### A3 模块按钮裁切修复
- `packages/client/ui-taolu-research/src/client/ModuleNavigator.module.css`：两行布局下名称不再裁切（grid 单元 min-width 0 + 名称 `overflow-wrap:anywhere` 已部分就位，实测 GBD 按钮仍被裁：根因是 grid 单元内容溢出 + 图标 flex:none 挤压；修 `.module` 的 padding 与 `.label` 宽度计算）。
- 测试：四按钮名称 textContent 完整（已存在，PIXEL-003）+ 新增“宽态下按钮不溢出容器”（offsetWidth ≤ 容器）。

## B. 中栏会话态（预览图的真实主体）

### B1 消息气泡与 AI 名头
- `packages/client/ui-chat/src/client/`（消息行组件与样式）：用户气泡右置浅青底（`rgb(232,244,240)` 类）；AI 消息带头像 + 名头"Taolu Research Agent" + 时间戳。头像/名头只在 taolu profile 生效的方式：locale/品牌槽已有；AI 名头文本走 `conversation` 字典新键 `assistant.name`（默认保持原行为的风险——本仓库即产品，直接改键值，测试同步）。
- 测试：气泡对齐/色值断言 + 名头文本断言。

### B2 GBD 细进度行（替代大工具卡）
- `packages/client/ui-taolu-research/src/client/index.ts`：`ctx.slots.inject('tool.call.toolview', …)` 为 `taolu_gbd_feasibility` 注册专属原子视图：单行"正在核对疾病表与 PubMed 证据 · 当前/总数"+细进度条；完成态收敛为一行"已完成核验"（详情在右栏，不在中栏重复）。
- `packages/client/ui-taolu-research/src/client/GbdToolRow.tsx`（新）：上述视图组件。
- 测试：运行/完成两态渲染；不渲染参数/证据明细。

### B3 输入区视觉
- `packages/client/ui-conversation/src/client/skeleton/InputBar.tsx` + 样式：发送按钮改文字"发送"（teal 填充）样式；运行时"停止"次按钮；权限/模型芯片弱化（缩小字号、降对比，不删除——用户已定保留）。
- 相关 locale 键与测试同步。

## C. 右栏收敛

### C1 隐藏 dock 标签条（研究页唯一时）
- `packages/client/ui-sidebar-right/src/client/shell/SidebarRight.tsx`（或其 chrome 组件）：当 dock 只有一个标签且是默认研究页时，不渲染标签条（保留分屏/全屏入口于 hover 或右上图标）；加测试。
- 风险：需保留"再开一个文件标签"的能力；方案=有第二个标签时恢复显示。测试覆盖两态。

### C2 控件区两列与说明
- `packages/client/ui-taolu-research/src/client/GbdWorkspace.tsx`：疾病输入与检索语言并排两列；核验路径每项带说明（新 locale 键：分类表="核对疾病在 GBD 中的收录情况"、PubMed="检索相关文献，评估研究证据"）；读取范围改选择器样式（只读下拉外观，值="读取前 2 篇摘要"）；主按钮加搜索图标（ui-primitives 现成 search 图标）；
- `GbdWorkspace.module.css` 配套。
- 测试：并排结构（DOM 顺序）、说明文本、按钮含图标节点。

### C3 空态补齐产出物区块
- `packages/client/ui-taolu-research/src/client/GbdWorkspace.tsx`：空态也渲染"产出物"区块 + 空态卡"尚未生成可下载产出物 / 完成更深入的分析后可在此查看和下载相关结果"。
- 测试：空态下产出物区块存在。

## D. 验收方法纠偏（本轮核心）
1. 启动后以真实流程产生会话态：新建会话 → 右栏输入"乳腺癌" → 用于下一次核验（真实模型 + 工作簿 + PubMed）。
2. 会话进行中截图（1672×941）与预览图并排逐区比对；会话完成后截图（结论/证据/产出物区块）比对。
3. 若模型链路此刻仍失败，先修通再验收（不再用 hero 态冒充）。

## E. 设置弹窗对比度（I4 收尾）
- `packages/client/ui-taolu-research/src/client/theme.ts`：定位弹窗控件实际消费的 token（select/toggle 的 label 与 border alias），把近白文本值改到可读（保留暖白底）；回归测试：断言弹窗控件文本色与底色对比度 ≥ 4.5:1（WCAG AA）。
- 浏览器截图人工复核（对话框内控件可见）。

## 执行顺序与依赖
A（左栏）→ C（右栏）→ B（中栏会话态，依赖真实会话）→ D（真实验收）→ E（设置弹窗，可并行 C）。
- B2 依赖 tool-view 扩展点先例（ui-tool 注册表），先读 `packages/client/ui-tool` 的注册方式再写。
- 每段完成后跑该包测试；全段完成后统一门禁 + 重建 + 重启 + 截图对照。

## 明确不做
- 不改 DSH 会话/工具行为语义；不删 dock 的分屏/全屏能力（仅视觉收敛）；
- 不把"读取前 2 篇摘要"改成 5（2 是真实配置）；
- 不加底部用户头像行（预览有但无实际数据源，降级为"仅设置行"，记录在案）。
