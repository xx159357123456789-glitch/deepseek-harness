# Agent Note: 产品匹配决策树以 taolu_product_match 抵达模型

Status: implemented

[English](2026-10-14-tool-product-matching.md) | 中文

## Problem

判断层第三个组件最后接线是有原因的：`@deepseek-ai/dsh-product-matching` 把 yunying 售前决策树 1:1 移植落地，Python 预言机 fixture 钉住每一句理由与约束文案（见[移植提案](../../proposed/feature/2026-09-15-product-match-port.zh.md)），但它一直是纯库——全库调研一轮里模型没有办法把客户画像匹配成产品推荐，`architect/specs/research-business-logic.md` 定义的 verdict 行"建议"列因此缺产品数据源（缺口 G1，`architect/plans/JUDGE-WIRE-001.json` 的 E3 行）。接线必须保住移植的核心保证——每条中文业务文案逐字、绝不发明——并回答一个库留给消费者的诚实问题：决策树落入人工科研评估兜底时，靠什么阻止模型把转人工包装成推荐、或包装成"没有合适产品"的判词？

## Decision

新建零配置工具包 `@deepseek-ai/dsh-tool-product-matching`（`packages/taolu/tool-product-matching/`），注册一个工具 `taolu_product_match`，沿用 `@deepseek-ai/dsh-tool-research-report` 的零配置校验器先例。

### 工具是薄转述层，信封即为证明

`matchProducts` 与 `fundPath` 决定一切。结果信封只携带协议身份（`tool`、`metaVersion`）、派生的 `status`、决策树的 `matches`、按角色的 `fund_path`、以及常驻 `limitations`；匹配与基金条目保留库的 snake_case 字段名，每个取值逐字——报价、理由、交付、卖点、约束、能力标签、资格条件。唯一派生字段是 `status`：树命中至少一个产品为 `matched`，全部匹配均为兜底时为 `manual_review`。manual_review 结算还额外带一行限制声明，正面回答那个诚实问题：转人工就是转人工，绝不是"没有合适产品"的判词。渲染文本只打印匹配实际携带的事实，因此人工兜底的空约束与空能力列表不留空行。

### 零配置，因为数据编译进包

产品目录与基金规则编译进库内；上游 YAML 加载器刻意未迁移，因此不存在可供 config 指名的目录路径。本包不导出 `Config`、激活时不做任何检查、以裸 cordis.yml 行挂载——loader-composition spec 启动的正是这样一行。所有上界都是 `src/wire.ts` 里的协议常量，不是部署可调项。

### 上界在工具体内，schema 即漂移警报

注册表的参数 schema 方言不携带长度与数量关键字，因此 `src/wire.ts` 的 zod `profileSchema` 是这些上界所依据的权威——与 research-report 工具里 `parseReport` 拥有的分工相同。schema 逐字段镜像 `ClientProfile`（6 个必填、40 个可选，`grant_deadline_days` 为 0..36500 的整数或 `null`；标签字段 256 字符、自由文本字段 2048 字符），画像对象与请求根都是 strict：契约之外的键以 `INVALID_INPUT` 结算（`HarnessError` 子类把 code 带到持久化 `tool/result` 事件上），结构层违约更早结算为注册表的 `INVALID_ARGS`。上游新增画像字段因此会在本边界响亮失败，直到 schema 学会它——这正是设计的警报。

### 本包刻意不做的事

不做会话投影（今天没有客户端页面折叠产品匹配；`tool/result.meta` 上的持久化信封是唯一产物），不做网关模式（计算是同步确定性的树遍历），不做取消处理（纯计算内部没有取消点），也不输出相关性——`relevantProductIds`/`productRelevanceReason` 回答的是"客户报告应展示哪些产品"，报告层需要时可直接问库。

## Alternatives considered

- **目录路径 config。** 否决：库的编译内置数据正是「报价与商务承诺以业务负责人更新为准」的落点；目录路径会发明第二个目录来源——移植刻意丢掉的那个，计划复审也从卡上删掉了同款死配置（M3）。
- **信封携带相关性 id 与理由。** 放弃：那会钉住一个没有当前消费者的表面，而这些取值离报告层只有一次库调用。
- **仿 tool-mr 的 `taoluProductMatch` 会话投影。** 放弃：投影为客户端表面而存在；折叠无人渲染的匹配只是复述持久化信封已有的内容。
- **46 个平铺顶层参数而非一个 `profile` 对象。** 放弃：对象与库契约一一对应，保持工具签名可读，并给严格拒键一个家。

## Consequences

- 模型在调研一轮中可以补上 verdict 行的产品列；走不到任何产品路径的画像以 `manual_review` 结算并声明转人工，信息不全读作信息不全，而不是否定答案。
- 输入诚实在做决定的操作内执行：越界或未知字段永远到不了决策树，失败 code 留在持久化记录上。
- fixture 对齐 spec 从库的 37 条预言机画像中抽样 12 条——每个决策树分支族至少一条、两种状态齐备——断言工具输出与直接调用 `matchProducts`/`fundPath` 逐字段相等：转述层改一个字就红。
- 四预设挂载、注册面收口（paths、references、锁文件、门禁、目录）与组合断言扩展属于 `JUDGE-WIRE-001` 的架构师行；verdict 格式的消费方见[研究报告 verdict 笔记](2026-10-14-research-report-verdict.zh.md)。
- 不取代任何既有笔记：本包把零配置校验器与[客户端派生呈现](../architecture/2026-08-23-client-derived-tool-presentation.zh.md)先例应用到产品匹配表面。

## Testing

测试先于实现写成并在模块缺失时红；实现后本包 34 条 spec 全绿：fixture 对齐与 schema 上界（`tests/product-match.spec.ts`）、真实注册表下的工具与其失败身份和呈现器（`tests/tool.spec.ts`）、真实 Loader 启动零配置行并验证卸载（`tests/loader-composition.spec.ts`）。包级 `tsc -b` 退出 0；`src/` 达到 per-file 100% 语句/分支/函数/行覆盖，仅两处带注解的 `v8 ignore`——决策树总会赋值的两个可选字段使其默认分支不可达。
