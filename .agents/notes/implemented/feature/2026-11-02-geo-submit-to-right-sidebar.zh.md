# Agent Note：GEO 提交后移交右侧栏

Status: implemented

[English](2026-11-02-geo-submit-to-right-sidebar.md) | 中文

## 问题

GEO 弹窗把两个长配置表单与两种运行读数混在一起。研究人员必须保持遮挡页面的弹窗打开才能查看结果，相同控件又在读数旁占用空间。数据集表格还允许疾病、测序与分组长文本换行，拖慢了逐行比较。

## 决策

弹窗只保留 accession 核验与数据集检索表单。任一表单通过既有校验并到达 Session 输入框后，提交回调按顺序关闭工作台并打开右侧 `taolu-geo` 页。无效输入或输入框繁忙不触发移交。右侧页以纯结果视图复用 `GeoResearchPanel`，读取相同的 `taoluGeo` 与 `taoluGeoDatasets` 投影；不新增 Session 字段、请求路径或公共服务。

既有表格统计与固定列保留。固定宽度文本单元格采用单行省略，`title` 属性保留完整文本及分组截断标记，链接保持可见且可点击。[表格呈现决策](2026-11-02-geo-dataset-table-presentation.zh.md)继续拥有结果列与事实统计；[GEO 数据集调研决策](../../proposed/feature/2026-09-16-taolu-geo-dataset-research.zh.md)继续拥有检索与索引决策。

## 备选方案

**在弹窗中同时保留表单与读数。** 这要求结果阅读期间保持遮挡页面的弹窗打开，并在研究人员需要比较的数据旁重复控件。

**打开另一段对话或创建新结果记录。** 右侧页只是既有 Session 投影的页类型。另一段对话或记录会改变所要求的工作流并复制耐久状态。

**让文本换行，或不提供完整文本就截断。** 换行破坏紧凑逐行比较；没有完整 `title` 文本的截断会隐藏索引证据。单行单元格兼顾密度与原文可读性。

## 影响

有效提交后立即离开配置弹窗，不等待工具落定。右侧页继续从同一记录呈现待运行、已中断、失败、无命中与已完成读数。关闭弹窗不会清空任一投影。长文本需通过悬停提示完整阅读，窄面板中的表格仍支持横向滚动。

## 验证

`pnpm exec vitest run packages/client/ui-taolu-research/tests/geo-workspace.client.spec.tsx packages/client/ui-taolu-research/tests/geo-view.client.spec.ts packages/client/ui-taolu-research/tests/browser-plugin.client.spec.tsx` 通过，共 3 个文件、45 项测试，覆盖两种有效提交回调、拒绝路径、纯结果渲染、右侧页注册与先关后开的装配顺序。`pnpm exec tsc -b packages/client/ui-taolu-research/tsconfig.json --pretty false` 因 `ui-primitives`、`src/client/index.ts`、`LearningWorkspace.tsx` 与 `LessonPreview.tsx` 的既有错误退出 1，没有 GEO 相关新增报错。
