# Agent Note：composer 移除权限胶囊

Status: implemented

[English](2026-09-15-composer-drops-permission-chip.md) | 中文

## 问题

composer 工具行里带有一个权限胶囊：`InputBar` 读取 `permissions` 投影并渲染 `PermissionSelect`——一个类 `<select>` 的胶囊，它打开预设菜单、通过命令面提交 `/permission <preset>`，并把 `danger-full-access` 挡在 `RiskConfirmation` 之后。该胶囊硬编码在外壳包里，因此在产品希望这一行只保留消息控件时，没有任何注册或优先级能压制它。它承载的能力本就有两处入口：`/permission` 命令注册同一个切换，`ui-permission-presets` 为它注册一行设置项。胶囊本身也不显示任何自有权限状态——它只是复述 host 已拥有的投影。

## 决策

`InputBar` 不再渲染任何权限控件。`accessSelect` 元素、它的 `PermissionSelect` 导入、它的 `useProjection('permissions')` 读取，以及已无人读取的 `command` 参数都被移除；`PermissionSelect.tsx`、`PermissionSelect.module.css` 及其孤立的 `.select` 规则被删除。只被 `PermissionSelect` 读取的九个文案键在两种语言中一并删除：`input.accessMode`、`access.preset.readOnly`、`access.preset.workspaceWrite`、`access.preset.fullAccess`、`access.confirm.title`、`access.confirm.description`、`access.confirm.acknowledge`、`access.confirm.cancel`、`access.confirm.enable`。文案字典与共享 `common` 字典合并，因此幸存的 `close` 键仍服务于其余读取方。

`.row` 尺寸容器保留：`ui-model-selection` 的 `ModelSelect.module.css` 查询同一个匿名容器；该模块里关于已删 460px 断点的注释仍保持过时，因为匿名容器的名字按模块生成，无法从另一份样式表复述。

`/permission` 与设置页行仍是两个权限入口，默认策略仍是 `workspace-write`。强制点未变：host 的权限预设拥有该投影与命令，因此移除一个客户端控件只移除了呈现。单元覆盖断言工具行不渲染任何无障碍名指向权限模式的按钮，且模式簇的首个子元素是计划胶囊；录制 Web 期望与三个原本驱动该胶囊的浏览器场景改为驱动命令路径。

## 考虑过的替代方案

**在策略等于默认值时隐藏胶囊。** 改动更小，但胶囊仍会随一个不改变其他可见状态的用户手势出现和消失，而外壳包要为一个用户很少进入的状态继续保留该组件、其样式与文案。

**删除胶囊但保留 `PermissionSelect.tsx`。** 本仓库不保留死代码，而 `InputBar` 是唯一消费者，该组件在每种组合里都将不可达。

**在 composer entry 中保留 `command` 参数。** 该参数是 entry 输入，但胶囊离开后本包内已无读取方，而类型检查器把未读取的解构参数视为错误而非警告。

## 影响

用户失去可见的策略指示与一键切换。了解当前策略现在需要运行不带参数的 `/permission` 或打开设置页，且从 composer 选择完全权限时不再有 `RiskConfirmation` 把关。该改动从外壳包中删除代码，因此未来与上游 DSH 同步会在 `InputBar.tsx` 上冲突。

`permissions` 投影保留其 host 生产者与设置页消费者，因此 `@deepseek-ai/dsh-permission-presets` 仍作为 `ui-conversation` 的 `devDependencies` 边服务于其客户端类型；本包自身的测试不再构造该投影值。
