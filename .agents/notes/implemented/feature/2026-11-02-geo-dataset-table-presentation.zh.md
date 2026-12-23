# Agent Note：GEO 数据集表格呈现

Status: implemented

[English](2026-11-02-geo-dataset-table-presentation.md) | 中文

## 问题

GEO 数据集检索把每条返回记录呈现为独立卡片。研究人员比较疾病、物种、组织、测序方法与临床字段时，需要在不同卡片的不同纵向位置反复查找。检索结果已经携带测序技术，但旧布局没有展示它。呈现调整必须保留既有检索行为与索引边界。

## 决策

结果区先呈现统计概览，随后呈现一个语义化表格。概览分别从 `terms`、`totalMatched`、`datasets.length` 与 `provenance.recordsRead` 得出有命中的词条数、索引命中数、本次返回数与读取索引记录数。每条返回数据集独占一行，固定列展示 accession、疾病、物种、组织、测序技术、测序类型、临床与预后标记、分组原文和外部链接。表格具有本地化无障碍名称，并在自身容器内横向滚动，窄面板不会因此撑宽页面。

既有词条命中报告、三处截断披露、来源与索引边界说明保留在表格外。检索输入、模型请求、工具返回与 `taoluGeoDatasets` 投影保持不变。空字段使用本地化缺失文案。界面不虚构平台号、样本数、耗时或原始语料规模，因为返回记录不含这些事实。[GEO 数据集调研决策](../../proposed/feature/2026-09-16-taolu-geo-dataset-research.zh.md)继续拥有检索与索引决策。

## 备选方案

**保留卡片并调整间距。** 这无法让不同记录的字段按列对齐，比较时仍需逐张卡片查找。

**用看似合理的研究元数据补齐表格列。** 工具返回不含样本数、原始语料规模或处理耗时。展示虚构值会误述索引内容，并破坏面板的证据边界。

**从相关页面或预览数值派生其他统计。** 这些数字既不描述本次检索结果，也不描述其来源。概览只使用当前结果上的字段。

## 影响

研究人员可以逐行比较索引登记字段，并打开相同的索引外链。窄面板中的长表格需要横向滚动，而不是过度压缩每一列。相关度与单条数据集的命中词条仍保留在工具结果中，但不作为独立表格列；既有词条命中报告继续可见。缺失值明确显示为缺失，不会变成零或猜测的元数据。

## 验证

`pnpm exec vitest run packages/client/ui-taolu-research/tests/geo-workspace.client.spec.tsx packages/client/ui-taolu-research/tests/geo-view.client.spec.ts` 通过，共 2 个文件、39 项测试。组件测试覆盖两条数据集进入同一表格、固定表头、真实行字段、链接、事实统计、截断、无命中与中文文案。`pnpm exec tsc -b packages/client/ui-taolu-research/tsconfig.json --pretty false` 因 `ui-primitives/src/markdown/parse.ts`、`src/client/index.ts`、`LearningWorkspace.tsx` 与 `LessonPreview.tsx` 的既有错误退出 1；GEO 表格文件没有新增报错。
