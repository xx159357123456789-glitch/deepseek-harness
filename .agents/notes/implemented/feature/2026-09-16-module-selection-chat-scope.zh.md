# Agent Note: Session module selection scopes each chat to checked modules

Status: implemented

[English](2026-09-16-module-selection-chat-scope.md) | 中文

## Problem

工作台的模块面板列出十个已接入模块，而无论用户当下在调研什么，每个会话都能触达所有模块的知识库与技能。「已接入」这一能力事实与「本轮会话覆盖什么」这一会话事实是两回事，产品却把它们混在一起；并且在 REQ-W3-005 把四个入口拉平为共享全部模块之后，连收窄单个会话的机制都不存在了。

## Decision

用户选择「提示+目录级」门控而非执行级隔离。`/modules <all|id,id,…>` 命令写入一条 log-only 的 `taolu/modules` 会话事件（latest-wins、整值替换）；`taoluModules` 投影折叠它；同一份选择喂给三个面——`taolu:modules` 提示段（十个模块全勾时渲染为空）、一个 `SkillRegistry.registerVisibility` 贡献（把面向模型的目录与 `skill` 加载器经同一次读取一并过滤），以及浏览器勾选框渲染的投影。三个机制支撑设计：可见性接缝在注册表 collect 缓存**之后**过滤，逐会话的可见性绝不进缓存键；提示段与接缝读同一份「当前集合」（pending 优先于日志），因此提示与目录不可能互相矛盾；工具目录本身永不裁剪，因为裁剪会让每次切换都扰动请求前缀（plan-mode 的目录先例）。

## Alternatives considered

执行级硬隔离——未勾选模块的工具在执行器直接拒绝——被用户以成本数倍否决（需要触碰工具装配的会话级门控机制）；REQ-ENTRY-002 的执行器证明标准保留，产品将来需要更强约束时仍可启用。仅提示段门控被否决，因为未勾选技能仍会被目录广告且可加载，与已确认的目录级强度矛盾。由产品监听器改写目录消息被否决，原因是监听器顺序脆弱且目录与加载器可能分叉。

## Consequences

本特性写出的日志会被旧构建拒绝：事件刻意不带 `ignorable` 标记，因为看不见这份范围的构建绝不能在错误的范围下重建会话。勾选框需要已组合的 commands 注册表——有投影而无命令注册表的部署会渲染出看似可用却毫无效果的开关。这次模型可见变更的 keyless recorded-session 快照被延后（taolu 部署环境与机器绑定；替代证据是选择包的 REAL Loader 组合 spec 与客户端 specs），沿用研究报告卡的先例。计划注册门对 `planReview.status` 无论载荷形状都读出 undefined，因此本增量的三份计划按 SCHEME-MODULE-001 / RESEARCH-CARD-001 / WAVE2-MVP-PARALLEL-001 先例链手写入册，独立复审结论记录在文件内；后来者应把「复审直接读手写文件」预算进一轮。逐模块的知识来源句同时存在于技能 README 映射表（权威方）与选择包的段渲染器中，对这一对适用同批更新纪律。本笔记扩展[侧栏模块底座](2026-09-14-module-picker-in-sidebar-foot.zh.md)、[命令面板](2026-09-15-module-picker-command-palette.zh.md)与[composer 模块入口](2026-09-15-module-entry-in-composer.zh.md)：面板的行仍打开各自工作页，且每行现在还带一个勾选框，其勾选集合划定会话范围；为勾选框更新面板笔记所记录的事实，留给拥有那批笔记、当前正被另一会话维护的批次执行。
