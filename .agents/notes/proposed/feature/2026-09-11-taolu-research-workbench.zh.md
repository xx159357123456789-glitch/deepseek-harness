# Agent Note: 基于 DSH Web 组合的 Taolu 调研工作台

Status: proposed

[English](2026-09-11-taolu-research-workbench.md) | 中文

## Problem

一个生物医学调研产品需要复用 DSH 的 Session、Agent、工具和 Web 基础，同时呈现聚焦的三栏工作台。复制旧 Taolu Next.js 应用会产生第二套浏览器壳和运行时网关，而替换 DSH 已交付的右侧 Sidebar 会破坏依赖 `ctx.sidebarRight` 的 Conversation、引用和工具展示。

首个可用增量也必须真实表达数据能力。现有 GBD 来源只包含疾病分类列表并支持 PubMed 核验；它不包含国家、年份、年龄、性别、发病、死亡或 DALY 维度。

## Proposal

Taolu bundle 叠加在标准 DSH Web bundles 之上并选择 Taolu agent preset。该 bundle 新增一个 GBD Host 插件和一个 Taolu Client UI 插件，不修改 Agent Loop、Web 启动内核、三栏框架、Conversation 壳或右侧 Sidebar 实现。

首个 GBD 插件合并 Service Definition、Provider 和 Consumer 角色，因为本增量中一个 provider 与一个 tool 同步演进。通用调研模块 registry 延后到第二个真实模块需要共享操作或发现契约时再建立。

### Host lifecycle and data

Taolu preset 为其 Sessions 提供生物医学 persona 和 `taolu_gbd_feasibility` tool。该 tool 接受一个疾病或研究主题，读取配置的工作簿路径，通过现有 `ctx.web` 能力用 PubMed 核验匹配疾病，并返回经过校验的 JSON，包括结论、限制、来源版本、行级来源、查询记录、阅读范围和证据状态。

标准持久 `tool/call` 和 `tool/result` events 是运行记录。结果的工具私有 `meta` 保存经过校验的 UI projection，Host Session projection 将这些标准 events 折叠成右栏数据。本增量不新增 Session event type，也不修改 `SESSION_FORMAT_VERSION`；重试产生新的 tool call，恢复时没有结果的 call 绝不显示为完成。

工作簿路径是必填部署配置。在确认来源可再分发之前，仓库不复制该工作簿。文件缺失、疾病未命中、PubMed 不可用、取消和无效输入保持为不同结果；本地未命中绝不表示 GBD 在全球范围没有相关数据。

### Browser composition

Client 插件把紧凑模块入口注册到 `sidebar.footer.action`，并通过 `ctx.sidebarRightTabs` 与 `sidebar.right.pane.tab` 注册 Session 范围的页面。选择入口会打开现有右侧 Sidebar，且绝不调用 `ctx.layout.selectPanel`，因此中间区域保持 Conversation。

该页面展示受支持的 GBD 控件，以及一整块陈述正在运行的这次或最近一次运行如何落定的区块。一次运行的结论、限制、证据来源与查询记录以一张结果卡片出现在对话里，其数据取自那次调用自身的持久 `tool/result` 元数据，而不是取自某个投影：投影只保留一次最新运行，用它构造的卡片会把更晚一次运行的结论显示在更早一次调用的身份下。国家、年份、年龄、性别、发病、死亡和 DALY 控件不出现或明确不可用。其他调研模块可以显示为不可用，但不得暴露可执行控件或结果。

模块页面不注册右侧 Sidebar guide entry，因为这会改变已交付的默认页面选择。右侧 Sidebar docking state 继续只存在于内存。Client persistence 可以保存查看偏好，但绝不成为运行、结论、证据记录或产出物的权威来源。

右栏快捷入口通过与手工输入相同的 Session input path 发送用户消息。Agent 仍是 GBD tool 的唯一调用者；Client 不调用 GBD provider，也不建立平行执行 API。

## Alternatives considered

**复制 Taolu Next.js 应用和网关。** 这会重复 DSH Web 壳、Session projection 和运行时生命周期，导致会话与调研状态出现两个权威来源。

**替换 `rightbar` occupant。** 已交付的 Conversation、文件引用和工具视图依赖 `ctx.sidebarRight`；遮蔽或卸载该 occupant 会使必需插件保持 pending，或让导航在运行时失败。

**从右栏直接调用 GBD provider。** 直接 Remote 或 HTTP 执行路径会与 Agent tool 路径争夺运行标识、取消、结果顺序和持久证据的归属。

**在首个增量建立通用模块 registry。** 一个 GBD provider 尚不能形成共享契约。在第二个模块出现前引入 registry，会增加没有当前消费者的公开状态和生命周期机制。

**展示计划中的 GBD 维度筛选。** 现有工作簿和契约无法执行这些筛选。启用占位控件会错误表达产品能力，并产生不可核验的参数。

## Acceptance criteria

- 由标准 Web bundles 与 Taolu bundle 组成的 profile 通过 `dsh --profile` 启动并选择 Taolu preset，不增加另一个应用 launcher。
- 左侧模块入口在现有右侧 Sidebar 中打开 Taolu 页面，同时中间 Conversation 保持挂载。
- 一个真实配置的工作簿案例和一次真实 PubMed 请求产生可重放的 GBD 结果，并包含来源版本、行级来源、查询时间、阅读范围、结论和限制。
- 对话输入和右栏快捷入口进入同一个 Session input，并使用同一个模型可见 tool；不存在 Client 直连 provider 的执行路径。
- 刷新和重连由持久日志重建每一次已落定运行的卡片；失败、取消和中断任务绝不显示为完成。
- Client 文案通过 locale ownership 检查；聚焦单元、真实组合、Web replay 和浏览器测试通过；GUI 审查包含来自被审查代码树的真实 GIF。

## Risks

源 Taolu 工作树不是已接受基线，因此其代码和文档只作为迁移证据。GBD 工作簿没有已确认的再分发记录，真实 PubMed 或模型验证也可能受网络或凭据阻断。标准右侧 Sidebar 会包含概念图之外的 docking chrome，而且必须先存在 Session 才能打开模块页面。后续模块可能需要共享 registry 或更强的模块选择持久化，但本增量不预先固定这些契约。
