# 方案设计：填表式 SaaS 形态改造（派工单，2026-11-17）

状态：**提案，等待用户批准**。来源：用户提供 Anker 风格线框图（步骤化表单 + AI 按钮 + 右侧预览），要求"以 SaaS 为主、AI 为辅，而不是 AI 为主"，并在看过可点击预览稿后回复"做吧"。

预览稿（不入产品，仅设计依据）：[`architect/prototypes/2026-11-17-scheme-design-saas-form.html`](../prototypes/2026-11-17-scheme-design-saas-form.html)

格式遵循 [`ARCHITECT.md` §计划格式](../ARCHITECT.md)。

## 1. 目标

「方案设计」页面由"一句话需求 + 模板库 + 变量表单"改造为**步骤化表单**：第一步选套路、第二步填客户需求、第三步生成；AI 能力全部收进字段旁的按钮，页面本身不再诱导用户与 AI 对话。

## 2. 计划与预期结果

| # | 子 agent | 本次负责的任务 | 限定改动的文件（越界由代码拦截） | 预期实现的功能 | 上游依赖 | 验收（TDD） | 批注 |
|---|---|---|---|---|---|---|---|
| D1 | `impl-scheme-form` | 把「方案设计」页面改成步骤化表单，并补齐文案 | `packages/client/ui-taolu-research/src/client/SchemeUnifiedWorkspace.tsx`<br>`packages/client/ui-taolu-research/src/client/SchemeUnifiedWorkspace.module.css`<br>`packages/client/ui-taolu-research/src/client/locales.ts`<br>`packages/client/ui-taolu-research/tests/scheme-workspace.client.spec.tsx` | 页面呈现「STEP 1 套路选择 / STEP 2 客户需求」两段带序号的区块；第一步含名称搜索框与 46 条模板卡，选中态可见；第二步列出该模板全部可填变量，每个变量旁有「AI 起草」按钮，按钮仅提交一条会话消息、不直接改页面状态；底部「生成方案」按钮旁常驻一行缺口提示（已填 N / 共 M，未填项将以「待定」占位）；页面自身不发起任何生成请求，直到用户点「生成方案」 | 立即 | 先扩写 `tests/scheme-workspace.client.spec.tsx` 并贴失败输出，再实现到 `pnpm vitest run packages/client/ui-taolu-research/tests/scheme-workspace.client.spec.tsx` 退出 0、`pnpm run verify-client-ui-i18n` 退出 0：①渲染后存在 STEP 1 与 STEP 2 两个区块且顺序固定；②搜索框输入后模板卡数量与 `matchSchemeEntries` 的返回一致；③选中一张卡后 STEP 2 出现该模板 `curlyVars`+`userMarkers` 的全部条目，每个条目有一个「AI 起草」按钮；④点击某个「AI 起草」只产生一次 `onSubmitRequest` 调用，且该变量值不因此改变；⑤缺口提示文字随已填数量变化并与实际值相等；⑥点「生成方案」前 `onSubmitRequest` 调用次数为 0，点击后为 1 且携带完整模板 id 与变量 | — |
| D2 | `review-scheme-form` | 独立审查 D1 | —（只读） | 结论：可接受 / 需修改 / 阻塞。审查者独立复现 D1 全部断言，并核对 diff 内无新增工具、服务、事件、表、依赖 | 等 D1 交付 | 独立复现 D1 的失败转绿全过程并给原始输出；`pnpm run verify-client-ui-i18n` 独立重跑；逐条核对 `git -c core.quotepath=false status --porcelain` 落在 D1 文件列内 | — |

**并行关系**：D1 → D2，串行。

## 3. 边界（代码拦截）

D1 的 `allow` 恰为：

```
packages/client/ui-taolu-research/src/client/SchemeUnifiedWorkspace.tsx
packages/client/ui-taolu-research/src/client/SchemeUnifiedWorkspace.module.css
packages/client/ui-taolu-research/src/client/locales.ts
packages/client/ui-taolu-research/tests/scheme-workspace.client.spec.tsx
```

**禁止清单**：`packages/taolu/**`、其它 `packages/client/**` 包、Host 核心、`apps/**`、`assets/**`、`packages/bundle/**`、`SchemeWorkspace.tsx`（其导出的 `CandidateDocument` 与 `GenerationStatus` 只被读取，不改）。

**不新增**：依赖、Host 工具、Cordis 服务、Session 事件、数据库表、client 插件包、路由。

**工作树前提**：主工作树当前有 1400 个未提交改动，`SchemeUnifiedWorkspace.tsx` 仍是未追踪文件。本轮**就地改动、不建 worktree、不合并**；D1 交付后由架构师逐条核对改动范围。

## 4. 验收（TDD）

| 派发 | 先写的失败测试 | 先红（贴失败输出） | 后绿（贴通过输出） |
|---|---|---|---|
| D1 | `tests/scheme-workspace.client.spec.tsx` 新增六组断言 | STEP 区块与字段级按钮尚不存在 → 失败 | `pnpm vitest run packages/client/ui-taolu-research/tests/scheme-workspace.client.spec.tsx` 退出 0；`pnpm run verify-client-ui-i18n` 退出 0 |

功能验收（用户可见，全部满足即本增量完成）：

1. 打开「方案设计」，看到带序号的两步：STEP 1 套路选择、STEP 2 客户需求。
2. 第一步能按名称搜索、点卡即选中，选中卡有可见选中态。
3. 第二步列出该模板全部可填变量，每个变量旁有「AI 起草」按钮。
4. 底部生成按钮旁显示"已填 N / 共 M"，未填项说明将以「待定」占位。
5. 点「AI 起草」只是在对话里提交一条请求，不会悄悄改掉页面上的值。
6. 页面自身不点生成就不发请求。

## 5. 本轮明确不做（各需独立卡片）

| 不做的事 | 为什么 | 代价 |
|---|---|---|
| 方案下载成 Word | 客户端目前只能显示生成文件的路径并复制，没有取文件的通道 | 需新增 Host 文件读取通道，属后端能力 |
| 成稿在线编辑 | 产出是 Word 文件，页面没有文档模型 | 需先决定编辑的是文档结构还是纯文本 |
| 右栏「调研预览」实时流 | 调研调用没有向页面推送过程的事件 | 需新增 Session 事件或投影字段 |
| 字段级 AI 直接回填 | 现在「AI 起草」走会话通道，模型回复落在对话里，不回写表单 | 需一条从工具结果回写页面状态的链路 |
| 新增"研究套路"分类 | 现有 46 模板按模块/活动分面已可当套路用 | 新增分类意味着 46 份模板重新标注 |
