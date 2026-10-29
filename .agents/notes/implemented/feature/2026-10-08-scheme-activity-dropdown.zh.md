# Agent Note：活动套路字段改为飞书词表下拉

状态：已实现

[English](2026-10-08-scheme-activity-dropdown.md) | 中文

## 问题

[2026-10-08-scheme-design-guided-template-flow](2026-10-08-scheme-design-guided-template-flow.zh.md) 给方案设计一级表单的「活动套路」字段只配了一个开关，其全部词表就是 14 天交付组。验收时用户认为该字段太窄：飞书方案库的「活动套路」列定义了真实活动集合，字段应把它们全部做成下拉项。

## 决策

开关换成单选下拉：一个显示当前选中项的触发按钮，叠加 shipped `Menu` primitive 的单选形态（`selectedId`/`onSelect`，先例是 `EnterBehaviorRow`）。选项列表是默认行「全部活动」加飞书「活动套路」字段定义的 16 个真实活动——18 个选项过滤「是/否」脏值后的结果，快照在 `.artifacts/scheme-ui-mockup/taolu-vocab.json`。`scheme-catalog.ts` 的 `SCHEME_ACTIVITIES` 固定这份词表，每个活动一个稳定的英文 `id`；`name` 是字段原文 verbatim 渲染，与 `level1` 目录名同等待遇，因此活动名不进任何语言字典。

### 映射保持诚实

用户拍板的映射规则：只有「极速交付-14DAY」映射到归档模板库，即 `14DAY` 一级目录组的 13 份模板。其余任何活动选中时匹配数为零——目录还没有逐模板的活动标签——表单在下拉下方用一行话说明（该活动暂无已录入模板），同时计数为零、「选择模板」动词保持禁用。备选做法是从文件名猜映射，那会编造归档并不携带的事实。后续飞书方案库任务（006）将带来显式活动标签，此后词表中的每个活动才能诚实命中。

### 两个分面，不是一个

`SchemeCatalogEntry` 保留 `express`——卡片「14 天交付」标签读取的交付组标记——并新增 `activity: 'express-14day' | null`，即模板所属的活动。今天二者重合，只因为唯一有映射的活动恰好是唯一交付组；它们回答的是两个问题，保持为两个字段。`matchSchemeEntries` 把 `expressOnly: boolean` 选项换成 `activity: string | undefined`：`undefined` 不过滤，有映射的 id 只留其组，其余 id 零匹配。

## 备选方案

**写死几个活动的短列表。** 被用户自己的诉求否定：痛点就是字段给的太少，而手挑几项会在飞书字段定义一改时立刻漂移。

**从文件名推导活动归属。** 作为编造而否定：没有任何模板文件名提到 618 或会员日，推导出的每个映射都是冒充事实的猜测。

**翻译活动名。** 被先例否定：目录对 `level1` 目录名就是 verbatim 渲染，活动名同属源数据，不是界面文案。

## 影响

下拉的 17 行在下次从飞书刷新词表前固定；id 是稳定键，刷新只改一个常量。`Menu` 列表自身没有可访问名（primitive 不暴露该口子）；控件名由触发按钮的本地化 `aria-label` 与 `aria-haspopup`/`aria-expanded` 承载。

## 测试

`tests/scheme-catalog.client.spec.ts` 快照断言 16 组 id/名（按字段顺序），在 46 份 shipped 条目上钉住活动分面（13 份 `express-14day`、33 份无），并覆盖匹配：14DAY 活动只留其 13 份 shipped 模板、无映射活动即使叠加模块芯片也零匹配、不选不过滤、搜索叠加其上。`tests/scheme-workspace.client.spec.tsx` 走通下拉：默认「全部活动」计全库、触发按钮后 17 行原文、选 14DAY 计数变 13、选 618 出空态提示且动词禁用、选回「全部活动」恢复，以及中文字典下按原文名选「极速交付-14DAY」的预览走查。
