# 方案设计：填表式 SaaS 页面（新建版，不改旧页）（派工单，2026-11-17）

状态：**提案，等待用户批准**。来源：用户在看过 `SCHEME-SAAS-FORM-001` 的落地效果后指示「不要在原来的基础上改，而是重建一个」。

**与 001 的差别**：001 在既有 `SchemeUnifiedWorkspace` 上改造，已实施后按用户指示整体撤回（旧组件与旧样式已还原为改动前状态，测试回到 45 例基线）。本轮改为**新建一套页面文件**，旧页面一字不动。

## 1. 目标

新增一个独立的「方案设计（填表版）」页面，以步骤化表单呈现套路选择与客户需求，AI 能力收进字段旁按钮；旧页面文件保持原样、可用于对照。

## 2. 计划与预期结果

| # | 子 agent | 本次负责的任务 | 限定改动的文件（越界由代码拦截） | 预期实现的功能 | 上游依赖 | 验收（TDD） | 批注 |
|---|---|---|---|---|---|---|---|
| D1 | `impl-scheme-form-v2` | 新建填表版页面，并让模块入口渲染它 | `packages/client/ui-taolu-research/src/client/SchemeFormPage.tsx`（新建）<br>`packages/client/ui-taolu-research/src/client/SchemeFormPage.module.css`（新建）<br>`packages/client/ui-taolu-research/tests/scheme-form-page.client.spec.tsx`（新建）<br>`packages/client/ui-taolu-research/src/client/locales.ts`<br>`packages/client/ui-taolu-research/src/client/SchemeWorkspace.tsx`（只改第 92 行附近的入口渲染与对应 import） | 模块打开后渲染新页面：STEP 1 套路选择（名称搜索 + 两列模板卡 + 选中态）、STEP 2 客户需求（所选模板全部可填变量，每个变量右侧一个「AI 起草」按钮）、底部「已填 N / 共 M」提示与「生成方案」按钮；「AI 起草」只调 `onSubmitRequest`、不回写页面值；旧页面的组件、样式、行为一字不动 | 立即 | 先写 `tests/scheme-form-page.client.spec.tsx` 并贴失败输出，再实现到 `pnpm vitest run packages/client/ui-taolu-research` 退出 0：①新页面渲染出 STEP 1 与 STEP 2 且顺序固定；②搜索后卡片数等于 `matchSchemeEntries` 对同一关键字的结果数；③选中模板后出现该模板 `curlyVars`+`userMarkers` 全部条目与同数量的「AI 起草」按钮；④点某个「AI 起草」只调一次 `onSubmitRequest` 且该变量值不变；⑤「已填 N / 共 M」随输入变化且数字正确；⑥点「生成方案」前 `onSubmitRequest` 为 0 次，点击后为 1 次且含模板 id 与各变量值；⑦旧页面仍可独立渲染且其既有 45 例测试全绿 | — |
| D2 | `review-scheme-form-v2` | 独立审查 D1 | —（只读） | 结论：可接受 / 需修改 / 阻塞。审查者独立复现 D1 全部断言，并核对旧页面零改动 | 等 D1 交付 | 独立复现失败转绿；`git diff` 证明旧页面两个文件零改动；核对 `git -c core.quotepath=false status --porcelain` 落在 D1 文件列内 | — |

**并行关系**：D1 → D2，串行。

## 3. 边界（代码拦截）

D1 的 `allow` 恰为：

```
packages/client/ui-taolu-research/src/client/SchemeFormPage.tsx
packages/client/ui-taolu-research/src/client/SchemeFormPage.module.css
packages/client/ui-taolu-research/tests/scheme-form-page.client.spec.tsx
packages/client/ui-taolu-research/src/client/locales.ts
packages/client/ui-taolu-research/src/client/SchemeWorkspace.tsx
```

**禁止清单**：`SchemeUnifiedWorkspace.tsx`、`SchemeUnifiedWorkspace.module.css`（旧页面，本轮一字不动）、`scheme-catalog.ts`、`scheme-view.ts`、`index.ts`、`faces.ts`、其它 `packages/client/**` 包、`packages/taolu/**`、`packages/bundle/**`、`assets/**`、Host 核心、`apps/**`。

**不新增**：依赖、Host 工具、Cordis 服务、Session 事件、数据库表、client 插件包、路由。

**工作树前提**：主工作树有大量未提交改动；本轮就地改动、不建 worktree、不合并。

## 4. 验收（TDD）

| 派发 | 先写的失败测试 | 先红（贴失败输出） | 后绿（贴通过输出） |
|---|---|---|---|
| D1 | `tests/scheme-form-page.client.spec.tsx` 七组断言 | 新页面不存在 → 失败 | `pnpm vitest run packages/client/ui-taolu-research` 退出 0；旧页面既有 45 例仍绿 |

功能验收（用户可见，全部满足即本增量完成）：

1. 打开「方案设计」看到新页面：STEP 1 套路选择、STEP 2 客户需求。
2. 搜索能筛套路，点卡即选中。
3. 选中后列出全部可填格子，每格一个「AI 起草」。
4. 底部显示「已填 N / 共 M」。
5. 点「AI 起草」只在对话里发一条请求，不改页面上的值。
6. 不点「生成方案」就不发请求。
7. 旧页面文件内容与改动前逐字相同。

## 5. 本轮明确不做

与 001 相同：下载成 Word、成稿在线编辑、右栏调研实时流、字段级 AI 直接回填、新建「研究套路」分类。

## 6. 撤回记录（001 的落地内容如何被撤回）

- `SchemeUnifiedWorkspace.tsx`：从同机另一工作副本 `D:\sqtl-upgrade-0.2.2-alpha.3-20261104` 取回改动前版本；该副本与主树的唯一差异是一个图标名（`IconListPenOutlineRegular` → `IconListPenOutline16`），已按主树可用导出修正。
- `SchemeUnifiedWorkspace.module.css`：同源取回，类名与旧组件使用的 22 个类逐一对应（含 `.columns`、`.library`、`.editor`）。
- `locales.ts`：删除本轮新增的 5+5 个文案键。
- 测试文件：删除新增的 6 个用例与配套辅助；面板两个用例恢复为对旧页面的驱动方式，45 例全绿。
