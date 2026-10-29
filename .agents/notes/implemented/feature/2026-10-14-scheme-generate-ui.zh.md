# Agent Note: 方案设计页的生成链路

Status: implemented

[English](2026-10-14-scheme-generate-ui.md) | 中文

## Problem

[2026-10-08-scheme-design-guided-template-flow](2026-10-08-scheme-design-guided-template-flow.zh.md) 交付的方案设计页是只读模板浏览器：生成动词以禁用绘制，标记取值从不离开页面局部状态。任务 SCHEME-GEN-001（用户 2026-10-14 批准）开启真实生成：引擎包（`taolu_scheme_generate`）把一份归档模板填充成 `.docx` 草稿并落盘。页面必须让读者触发这一趟并看到结果——同时页面自身绝不调用任何工具，因为 DEC-008 只保留一条执行路径：输入框与面板快捷入口都走当前会话，只有 agent 调用工具。

## Decision

`SchemeWorkspace.tsx` 获得生成链路，拆分方式沿用 `QaWorkspace.tsx`：新的 `SchemeResearchPanel` 承担框架读取（`useSession` 活性、`useInput`/`inputActions` 走 composer、`useProjection('taoluScheme')` 读运行），工作区组件保持为所给 props 的纯函数。

「生成方案」动词在选定模板后可用；当 composer 持有用户自己的草稿或附件时拒绝并写明占用原因（`composerIsFree`，各兄弟页面共用的同一道门）。点击经 `composeSchemeRequest`（新 `scheme-view.ts`）组成一条会话消息，由 `inputActions.setDraft` + `submit` 提交：模板 id、逐项人填取值原文（空值照列不丢）、AI 槽位名与「按本次会话调研上下文起草」的指示，以及边界行——价格、交付、发表承诺类文字只许使用模板原文，上下文推不出的物料留空，由引擎落「待定」占位。请求文本是与技能约定好的固定中文，两种词典下完全一致（geo/cohort/phenotype 先例）。

动词下方的状态区经 `schemeGenerationViewOf` 读取 `taoluScheme` 投影的最近一次运行：会话没有记录时呈现「尚未生成」；调用在途呈现「生成中」（会话已停且未返回结果则「已中断」）；失败呈现耐久错误代码与原文消息；完成时给出产物落盘路径与复制按钮（`writeClipboard`，反馈以被复制的路径为键），外加自检摘要——正文零残留、已填充槽位数、待定槽位逐名列出、批注层残留说明。导出本轮到此为止，卡片如实写明浏览器内下载与预览是后续立项。

投影类型逐字段镜像引擎包的 `types`/`wire`：`TaoluSchemeStatus` 为 `generated` / `generated_with_pending` / `failed` / `cancelled` / `running`——带「待定」占位的草稿以 `generated_with_pending` 落定，它是独立的成功状态，绝不折进失败——结果携带 `outputPath`、数值型的 `filledSlots`、`pendingSlots`、`hasPending`，以及含四道门与 `commentsResidue` 的 `report`。这些类型在 `scheme-view.ts` 复述并本地并入 `SessionProjectionMap` 的 `taoluScheme` 键，而不是直接导入，因为让本包能引用引擎的注册面（根 tsconfig 的 `paths` 表）属于架构师的挂载行（SCHEME-GEN-001 E4），本包必须先于它可编译。导入打通后，本块退役、改用 `import type {} from '@deepseek-ai/dsh-tool-scheme-generate/types'`：两处并入声明同一个键，同时存在即是故意的编译报错，而不是口径静默分叉。

## Alternatives considered

**页面自持有工具通道（Remote 调用或 Host 服务）。** 被 DEC-008 否决：composer 消息是唯一执行路径，运行身份、取消与模型可见输出都留在会话一侧。

**草稿的浏览器下载或页内预览。** 按计划推迟到后续卡片；本轮导出只到复制落盘路径，卡片如实写明，而不是提供一个无法兑现的控件。

**直接导入引擎类型、不设过渡镜像。** 本页建造期间引擎包已在本工作区落地，但导入仍不是本行能做主的事：根 `tsconfig.base.json` 的 `paths` 条目是架构师的注册面（E4 行），且实现者禁止 `pnpm install`。镜像让页面今天就能编译、带测试；双重并入的编译报错让最终收口不可能被漏掉。

**生成在途时锁住动词。** 未采纳：composer 空闲是各兄弟页面唯一的常设门，状态区已在呈现在途运行。

## Consequences

`scheme.generate.disabled` 文案退役；几处承诺「不提交、不生成」的旧文案（`scheme.intro`、两组的 detail、`scheme.ai.fold`、`module.schemeDesign.desc`）在双词典中改写为真实流程。组成消息的措辞成为与 scheme-design 技能的契约，E3 行改写技能以接住它。2026-10-08 引导流笔记中「生成动词保持禁用」的边界由本笔记取代；三段式流程本身不变。标记取值仍只活在页面局部状态，直到动词被点下——没有任何持久化。

## Testing

`tests/scheme-view.client.spec.ts` 钉住 `composeSchemeRequest`（工具名、模板行、含空值在内的逐项原文、AI 槽位名、边界行、显式空组、两词典下完全一致的字符串）、`schemeGenerationViewOf`（空态、按会话活性区分生成中与已中断、带耐久代码与消息的失败、已取消、无结果落定的 `RESULT_UNREADABLE` 读法、`generated` 与 `generated_with_pending` 两种完成态）与 `schemeZeroResidueFree`（门通过、门失败、门缺席）。`tests/scheme-workspace.client.spec.tsx` 走动词的门（选定后可用、composer 占用时拒绝并给出原因、一级表单上没有该动词），断言点击组成请求的内容且没有新的 fetch 随行，渲染状态区的五种状态，并覆盖复制按钮的成功、拒绝与以路径为键的反馈；面板用例证明提交走的是 composer 自己的 `setDraft` + `submit`。红-first：新用例对改动前的页面先失败（两文件共 17 处），实现后转绿。`verify-client-ui-i18n` 通过。
