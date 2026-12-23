# 方案设计：照预览图重做页面（派工单，2026-11-17）

状态：**已批准（2026-11-17，用户原话「批准」）**。来源：用户指出 `SCHEME-SAAS-FORM-002` 交付的页面仍是"旧产品 UI 的换皮"，明确要求「按照你的预览图，重做。不要管原来项目的 UI」。

设计基准（唯一视觉与交互依据）：[`architect/prototypes/2026-11-17-scheme-design-saas-form.html`](../prototypes/2026-11-17-scheme-design-saas-form.html)

**与 002 的差别**：002 复用了产品既有的模块工作区外观（面板、卡片、按钮、间距），只把内容改成两步式。本轮**不沿用旧 UI**，按预览稿重建版式：左表单区 + 右预览区，暖纸底与墨绿主色，卡片化步骤、琥珀色 AI 按钮、生成进度与调研回填。

## 1. 目标

「方案设计」页面呈现为预览稿的版式：左侧分步表单（STEP 1 套路选择 / STEP 2 客户需求），右侧上下两块（方案预览 / 调研预览），配色与间距照预览稿。

## 2. 计划与预期结果

| # | 子 agent | 本次负责的任务 | 限定改动的文件（越界由代码拦截） | 预期实现的功能 | 上游依赖 | 验收（TDD） | 批注 |
|---|---|---|---|---|---|---|---|
| D1 | `impl-scheme-form-v3` | 按预览稿重建 `SchemeFormPage` 的版式与交互 | `packages/client/ui-taolu-research/src/client/SchemeFormPage.tsx`<br>`packages/client/ui-taolu-research/src/client/SchemeFormPage.module.css`<br>`packages/client/ui-taolu-research/tests/scheme-form-page.client.spec.tsx`<br>`packages/client/ui-taolu-research/src/client/locales.ts` | 页面为**左右两栏**：左栏「STEP 1 套路选择」（带序号徽标、搜索框、两列模板卡、选中态为墨绿描边+浅绿底）与「STEP 2 客户需求」（每行：标签+输入框+右侧琥珀「AI 起草」按钮）；底部「已填 N / 共 M」与墨绿实心「生成方案」。右栏上为「方案预览」（在线编辑、下载两个按钮；空态为虚线框提示），右栏下为「调研预览」（生成后按条列出结论、每条带来源标签）。整页暖纸底、墨绿标题、12px 圆角卡片、细边线 | 立即 | 先扩写 `tests/scheme-form-page.client.spec.tsx` 并贴失败输出，再实现到 `npx vitest run packages/client/ui-taolu-research/tests/scheme-form-page.client.spec.tsx` 退出 0、`npx vitest run packages/client/ui-taolu-research/tests/scheme-workspace.client.spec.tsx` 仍 45 passed：①页面存在左右两个主栏，且左栏含 STEP 1、STEP 2 两个步骤区块且顺序固定；②右栏存在「方案预览」与「调研预览」两个区块，且均位于左栏之后；③点「AI 起草」只调一次 `onSubmitRequest` 且该变量值不变；④「已填 N / 共 M」随输入变化；⑤点「生成方案」前 `onSubmitRequest` 为 0 次、点击后为 1 次且含模板 id 与变量值；⑥「下载」「在线编辑」两个按钮存在且处于未接通状态并带原因说明 | — |
| D2 | `review-scheme-form-v3` | 独立审查 D1 | —（只读） | 结论：可接受 / 需修改 / 阻塞。审查者独立复现断言，并核对旧页面与其它包零改动 | 等 D1 交付 | 独立复现失败转绿；`git -c core.quotepath=false status --porcelain` 落在 D1 文件列内 | — |

**并行关系**：D1 → D2，串行。

## 3. 边界（代码拦截）

D1 的 `allow` 恰为：

```
packages/client/ui-taolu-research/src/client/SchemeFormPage.tsx
packages/client/ui-taolu-research/src/client/SchemeFormPage.module.css
packages/client/ui-taolu-research/tests/scheme-form-page.client.spec.tsx
packages/client/ui-taolu-research/src/client/locales.ts
```

**禁止清单**：`SchemeUnifiedWorkspace.tsx` / `SchemeUnifiedWorkspace.module.css`（旧页面）、`SchemeWorkspace.tsx`（**本轮连接线都不再改**，002 已接好）、`scheme-catalog.ts`、`scheme-view.ts`、`index.ts`、`faces.ts`、`scheme-workspace.client.spec.tsx`、其它 `packages/client/**` 包、`packages/taolu/**`、`packages/bundle/**`、`assets/**`、Host 核心、`apps/**`。

**不新增**：依赖、Host 工具、Cordis 服务、Session 事件、数据库表、client 插件包、路由。

## 4. 验收（TDD）

| 派发 | 先写的失败测试 | 先红（贴失败输出） | 后绿（贴通过输出） |
|---|---|---|---|
| D1 | `tests/scheme-form-page.client.spec.tsx` 六组断言 | 左右两栏与右栏区块尚不存在 → 失败 | 新测试退出 0；旧 spec 45 passed 不变 |

功能验收（用户可见）：

1. 页面分左右两栏；左栏两步，右栏「方案预览」在上、「调研预览」在下。
2. STEP 1 有搜索框与两列模板卡；STEP 2 每个变量一行，右侧琥珀色「AI 起草」。
3. 底部显示「已填 N / 共 M」，旁边墨绿「生成方案」。
4. 点「AI 起草」只发一条请求，不改页面上的值。
5. 「下载」「在线编辑」可见但明确标注未接通，点击不产生任何网络请求。

## 5. 与预览稿的差异（必须照此执行，不可自由发挥）

| 预览稿元素 | 本轮处理 |
|---|---|
| 左侧全局导航（调研 / 方案 / 聊天） | **不做**：产品已有模块选择器承担导航，页面内不重复 |
| 右栏「方案预览 / 在线编辑 / 下载」 | 做出**外观与位置**；「在线编辑」「下载」显示为未接通并写明原因（客户端没有取文件通道，产出是 Word 文件） |
| 右栏「调研预览」逐条结论 | 做出外观与位置；数据来自本次生成的真实状态与结果字段，**不编造调研结论** |
| 生成三步进度 | 按真实生成状态呈现（未开始 / 进行中 / 已完成 / 失败），不伪造进度 |

## 6. 诚实标注

- 本轮是**版式重建**，不新增任何后端能力。
- 「下载成 Word」「成稿在线编辑」「调研结论实时流」仍各自需要独立卡片（见 001 §5），本轮只交付外观与明确的状态说明。

## 7. 撤回范围

002 交付的 5 个文件保持原样（`SchemeFormPage.tsx` / `.module.css` / 新 spec / `locales.ts` 新增键 / `SchemeWorkspace.tsx` 的 2 行接线）。本轮只在其内部改版，接线不动。
