# Agent Note: The module entry as a chip in the composer tool row

Status: implemented

[English](2026-09-15-module-entry-in-composer.md) | 中文

## Problem

模块入口此前位于侧栏底部，注册进 root 作用域的 `sidebar.footer.action` 座位，而这个位置付出的代价大于它带来的价值。

该座位把外壳的栏宽（`wide`）交给入口，于是组件承担了两种绘制形态：一张陈述工作页标签、模块、可用性词、已接入模块数与更换入口的卡片，以及栏折叠后只画字形的 rail。两种形态意味着两套要保持可读的布局，而 rail 形态之所以存在，只是因为 56px 的栏放不下那张卡片——这是关于侧栏的事实，不是关于「如何选择一个研究模块」的事实。

入口也无法陈述自己的前提。模块页面是 Session 级的，因此在没有当前 Session 时卡片拒绝每一行，并通过 `navigator.noSession` 说出来。这条拒绝无法触发：composer 才是读取 Session 的那个面，而侧栏底部在会话列表仍为空时就已经渲染。

chip 现在共享的两个面——composer 工具行与其填充——都跟随配色方案，而侧栏把自己的标签油墨写成面向深色栏的字面量。落在该子树里的卡片会把一个来源的油墨画在另一个来源的表面上：实测 1.1:1，portal 后的面板为 1.73:1。撤掉侧栏放置，也就一并撤掉了触发器上的这处配对问题。

## Decision

`ModuleNavigator` 注册进 `conversation.input.left`，即 Conversation 外壳在 composer 工具行左侧的 list 座位，并且只画一种形态：携带默认模块字形、名称与一个尖角的 chip。

### 座位是 Session 级的，因此无会话分支已消失

`conversation.input.left` 声明为 `kind: 'list'; scope: 'session'`，外壳只在 `input !== undefined && sessionId !== undefined` 之后渲染它（`InputBar.tsx`）。模块页面同样是 Session 级的，因此座位的存在与入口的前提是同一个事实，由外壳陈述一次。于是 `ModuleNavigator` 不再持有 `useSessions` 读取与 `hasSession` 值，`navigator.noSession` 退出两份字典，打开面板时传的是该座位保证的字面量 `hasSession`。「没有 Session 的组合拒绝任何页面」这条规则留在它该在的地方——`modules.ts` 里的 `rowState`——并被直接覆盖，而不是经由入口覆盖。

### chip 在任何栏宽下都只有一种形态

`wide` 不复存在：该座位不接收任何 owner props，因此类型变成 `PropsRuntime<'conversation.input.left'>`，解构去掉该成员，`clsx(css.navigator, wide ? css.wide : css.rail)` 变成常量类名。`.rail`、`.rail .trigger` 与 `.wide` 离开 `ModuleNavigator.module.css`。chip 高 28px，与 composer 该行其他控件一致；名称以省略号截断而不是换行——这一行没有宽度可以给一个名称。

### 这一行画不下的词交给可访问名

chip 只画模块名称，别的都不画。工作页标签、模块的可用性词与已接入模块数留在文案与触发器的可访问名里（`navigator.trigger` 为 `{module}（{availability}）。更换研究模块`），这正是让同一个控件继续陈述它作为卡片时陈述的同一事实的方式。计数不再绘制：一个与 composer 其他控件共用一行的紧凑 chip 没有第二行给它，而面板页脚在同一计数上有更宽裕的位置。

### chip 取得 composer 卡片的油墨

它命名的每一种颜色都是主题与 composer 卡片表面配对的 alias：指针悬停时 `--dsw-alias-interactive-bg-hover`，面板打开期间 `--dsw-alias-interactive-bg-active`，静止时 `--dsw-alias-label-secondary`，聚焦时 `--dsw-alias-label-primary`。侧栏的近白标签字面量正是这个 chip 绝不能继承的油墨，而它现在是一个该样式表从不提及的值。面板自身的配对未变：`Modal` 仍 portal 到 `document.body`，由同一方案同时提供表面与油墨。

## Alternatives considered

**把入口留在侧栏底部，只把它改成 chip 样式。** 这是最小替代方案，也是被否定的形态：要求是把入口搬进 composer 工具行，而底部的 chip 依旧是侧栏的占位者，依旧要面对侧栏的油墨与侧栏的栏宽。

**保留两种绘制形态，改用 composer 的宽度来切换。** composer 卡片确实会收窄，container query 也可以像侧栏的 `wide` 那样丢掉名称。否决理由：触发器届时需要一个该座位并不传递的宽度读数；而且失效方式是静默的——一个丢掉名称的 chip，只有在面板的可访问名仍可读时才可读，而此前的形态已经展示了 rail 的含义多么容易丢失。

**在本次改动里删掉那些已死字典键。** `navigator.page`、`navigator.change`、`navigator.meta` 与 `navigator.defaultPage` 现在已不被任何渲染读取，紧凑 chip 也不需要其中三个。它们留下，是因为删掉一个键还要改 `tests/qa-copy.client.spec.ts` 与 `tests/module-picker.client.spec.tsx` 中钉住本次改动保留键的文案断言，而本次任务的文件账本并不包含这两个 spec。移除它们是「一次字典编辑加上那几处断言」，面板那条 note 已经为 `navigator.aria` 与 `navigator.unavailable` 记下了同样的延期清理。

**为 chip 新写一条 title 文案，而不是复用 `navigator.open`。** 新键会用新的词说同一件事，而面板 note 的规则是：文案陈述读者可以据以行动的事实。`navigator.open` 命名 chip 打开的模块以及它落入的面板，这正是这次点击所做的事。

## Consequences

模块入口现在位于一次研究开始的地方，与 composer 的其他控件相邻，而侧栏底部不再有任何模块入口。这就是用户可见的结果：工具行里的一个 chip，以及它打开的那个未变的面板。

注册的座位移动了，因此生成的 client catalog 随之移动：`conversation.input.left` 的占位者增加了 `client-ui-taolu-research ModuleNavigator`，`sidebar.footer.action` 失去了它。座位的 id、order、locale 与注入动词均未变，没有新增 slot、store、会话事件或注入动词，面板的全部状态仍是组件本地的。

失去卡片同时也失去卡片用文字陈述的三件事：工作页标签、可用性词与已接入计数。可用性以可访问名存活，计数以面板页脚存活，而工作页标签两边都不再——chip 命名的是一个模块，而右栏显示哪一页本来就不是这个座位读得到的事实。

覆盖率是迁移而非缩水。删除无会话用例带走了从入口抵达 `rowState` 中 `!hasSession` 分支的唯一路径，因此 `tests/taolu-research-panel.client.spec.tsx` 现在直接调用 `paletteGroups(TAOLU_MODULES, '', false, …)` 并断言每一行都拒绝。`modules.ts` 与 `ModulePicker.tsx` 未被改动。

两个 spec 台架新增了 Session 级标准座位：`ModuleNavigatorProps` 现在是 `PropsRuntime<'conversation.input.left'>`，它要求 `useSession`、`sessionId` 与 `useProjection`，因此两个导航器 fixture 都提供它们。chip 对这三者一个都不读。

包 README 对承载与本 note 相同的事实：其「模块入口」一节现在描述 chip 与它的座位，其「入口的配色」一节现在描述 composer 卡片的 alias，而不是侧栏重绑的油墨与卡片实测的 10.37:1、14.07:1。

## Testing

`tests/browser-plugin.client.spec.tsx` 在声明了 `conversation.input.left` 的真实座位注册表上驱动：该座位恰好持有一条占位者——本包的 `ModuleNavigator`，带本包的 locale——而 `sidebar.footer.action` 一条都没有，释放前后都是如此；三个注入动词仍各自打开对应的页面类型。

`tests/taolu-research-panel.client.spec.tsx` 覆盖 chip：一个内部无其他控件的按钮、`aria-haspopup="dialog"`、携带模块与其可用性的可访问名、绘制文本只有模块名称、切换与其 `aria-expanded`，以及命名默认模块而不是当前页面。它还覆盖被继承的分支：`paletteGroups(TAOLU_MODULES, '', false, …)` 拒绝全部九行。

`tests/navigator-styles.client.spec.ts` 守住那些否则只有浏览器才能作为证据的声明：chip 高 28px 且名称在其内部以省略号截断，不存在 `.rail` 与 `.wide` 规则，chip 命名的每一种油墨都是主题 alias，并且侧栏字面量压在卡片上的 1.1:1 被钉住。面板那一块未变。

`tests/module-picker.client.spec.tsx` 保留面板用例，不再驱动无会话的导航器；其「没有当前 Session 时拒绝每个模块」用例变成「列出每个模块，只拒绝没有独立页面的行」。

浏览器证据是两个针对运行中应用的 CDP 探针，禁用缓存并做 `ignoreCache` 重载，且各自在测量前断言自己的前置条件（`entrySurfaceShown === false`、`menusOpen === 0`、`dialogsOpen === 0`）。在未改动的应用上，第一个探针报告 chip 在侧栏、composer 中为零；本次改动构建并加载之后，同一个探针报告 chip 位于 composer 卡片的工具行内（`inComposerToolRow: true`、宽 112px、`aria-haspopup="dialog"`、绘制文本 `GBD 可行性`），侧栏中为零；第二个探针点击它并读取 portal 后的对话框：四个方向标题下九个 listbox 选项，其中六个拒绝点击，chip 上 `aria-expanded="true"`，对话框是 `document.body` 的子节点。

入口闸门限制了这份证据的射程。`EntryRoot.tsx` 在每次刷新后重新要求入口步骤，因此探针必须先驱动它才能测量 composer；在运行中的 profile 里，「方案」入口挂载失败（`dsh-tool-qa: invalid configuration: qaServiceRoot must not be blank`，因为该服务启动时没有 `QA_SERVICE_ROOT`），所以闸门无法关闭，修正后的探针以退出码 2 结束而不是给出结论。上面那些 chip 与面板读数是在外壳的 composer 挂在闸门之下时取得的，那是带真实计算样式与真实几何的真实 DOM，但在那台服务器上不是用户可达的画面。要让它们成为验收证据，需要用带齐部署输入的 `dsh --profile taolu` 服务器（`architect/launch/start-taolu.ps1`）重跑这两个探针；`.artifacts/ui-preview/v4a/` 保存两个探针、它们的输出、截图与实测对比度，`.artifacts/ui-preview/v4a/prepare-app.mjs` 在部署能应答时负责驱动闸门。
