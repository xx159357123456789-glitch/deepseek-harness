# Agent Note: 套路推荐引擎以 taolu_topic_recommendation 抵达模型

Status: implemented

[English](2026-10-14-tool-topic-recommendation.md) | 中文

## Problem

判断层的第二个组件一直是纯库：`@deepseek-ai/dsh-topic-recommendation` 把 yunying 的 `RecommendationEngine` 1:1 移植落地，Python 预言机 fixture 钉住每一句卡片与引导文案（见[移植提案](../../proposed/feature/2026-09-15-topic-rec-port.zh.md)），但在全库调研一轮里，模型没有办法把一次疾病/预算/方向请求变成 Top3 套路卡或诚实引导态，`architect/specs/research-business-logic.md` 定义的 verdict 行"建议"列因此缺套路数据源（缺口 G1，`architect/plans/JUDGE-WIRE-001.json` 的 E2 行）。接线必须保住移植的核心保证——每句业务文案逐字、绝不编造——以及上游"绝不服务过期目录"的铁律：快照字节必须与 manifest 的 SHA-256 匹配才会被消费。

## Decision

新工具包 `@deepseek-ai/dsh-tool-topic-recommendation`（`packages/taolu/tool-topic-recommendation/`）注册一件工具 `taolu_topic_recommendation`，结构照抄 `@deepseek-ai/dsh-tool-mr` 模板。

### 工具是薄转述层，信封即为证明

`RecommendationEngine.recommend` 决定一切。结果信封只增加协议身份（`tool`、`metaVersion`）；五个镜像字段——`mode`、`catalog_source`、`notice`、`guidance`、`cards`——逐字透传，spec 断言与直接调用引擎逐字段相等，因此转述层改一个字符都会失败。引导态文案绝不缺省补齐，渲染只在目录文案外加结构性字段标签。每次调用都服务正式（可直接给客户看的）卡片契约（`formal_only: true`），与库 README 的部署示例一致：没有预算时回答是 `needs_budget_confirmation` 而不是无预算卡片，预算达到 10 万元及以上转人工咨询。

### 一个必填配置，激活时校验

`catalogSnapshotPath` 是本包唯一的配置：在 schemastery `Config` 中必填且无默认值，先做空白检查，再在激活时读取并经 manifest 校验——先 SHA-256，再格式标签与各表行数——因此无法服务被钉住导出的部署在加载时以 `INVALID_CATALOG_SNAPSHOT` 失败，绝不拖到第一次工具调用。校验过的快照驻留内存；一次调用不执行任何文件 I/O 与网络请求。

### 上界在工具体内，schema 即漂移警报

注册表的参数 schema 方言没有长度或条数关键字，因此 `src/wire.ts` 里的 zod `requestSchema` 才是上界回答的权威——与 tool-mr 的 wire 模块同一分工。该 schema 逐字段镜像上游 `RecommendationRequest`，并应用库所信任调用方完成的归一化：文本去首尾空白、`data_quality_flags` 排序去重、两个药物列表按首次出现顺序去重。只有 `disease` 必填；其余每个字段都默认到引擎自己的"未知"值，因此省略的字段绝不会变成编造的事实。每个字段都有上界且根对象是 strict：超长值、越出词表的枚举或未知键以 `INVALID_INPUT` 了结（`HarnessError` 子类把码带到持久的 `tool/result` 事件上），结构性类型错误则更早以注册表的 `INVALID_ARGS` 了结。上游新增的请求字段因此在学会它之前会在这个边界大声失败——这正是有意设置的警报。

### 本包刻意不做的事

无会话投影（今天没有客户端页面折叠推荐结果；`tool/result.meta` 上的持久信封是唯一的产物，遵循[客户端派生呈现](../architecture/2026-08-23-client-derived-tool-presentation.zh.md)先例）、无网关模式（计算是对已校验快照的同步确定性读取）、无逐调用重载（manifest 钉住确切字节，文件变更等于新部署，而不是可刷新的来源）。

## Alternatives considered

- **隐藏默认快照路径。** 否决：路径是部署数据；库本身不携带默认值，配置 schema 与之镜像，因此未配置的 row 在加载时失败，而不是猜测一个位置。
- **每次调用重新读取并校验快照。** 否决：manifest 钉住确切字节，逐调用重载只能反复确认同一份目录或失败；激活时校验才是上游"绝不服务过期目录"规则的诚实读法，且调用保持零 I/O。
- **把 `formal_only` 暴露为参数。** 放弃：部署方是售前组合，永远需要可直接给客户看的卡片；暴露这个开关会让一次调用丢掉预算护栏，因为非结构化模式改为按已确认数据质量标记过滤，而不是强制先问预算。
- **像 tool-mr 那样的 `taoluTopic` 会话投影。** 放弃：投影的存在是为了喂养客户端界面；折叠没有人渲染的推荐结果，只是把持久信封已经携带的内容复述一遍。

## Consequences

- 模型在调研一轮里可以把 verdict 行的建议列填成 Top3 套路卡；每种不足都以六种引导态之一了结，文案点名缺什么，因此不完整的图景读起来是不完整，而不是否定答案。
- 输入诚实性在作出决定的算子处强制：超长、越出词表或未知字段永远到不了引擎，失败码留在持久记录上。
- 派工单场景（肺癌、预算 4.5 万、方向提示 单细胞）在 manifest 钉住的快照上返回 `routine_recommendation` 与三条卡；spec 钉住了这个实测模式，因此更换导出会大声失败。
- 四预设挂载、注册面收口（paths、references、锁文件、门禁、目录）与组合断言扩展属于 `JUDGE-WIRE-001` 的架构师行；verdict 格式的消费方见[研究报告 verdict 笔记](2026-10-14-research-report-verdict.zh.md)。
- 不取代任何笔记：本包把 tool-mr 接线模板与客户端派生呈现先例应用到套路推荐界面；库本身未动，[其移植提案](../../proposed/feature/2026-09-15-topic-rec-port.zh.md)拥有引擎保证。

## Testing

spec 先于实现写成，并因模块不存在而失败变红；实现之后本包 22 条 spec 全绿：真实快照场景含 manifest 校验断言、与直接调用引擎的逐字段相等、schema 上界与归一化（`tests/tool.spec.ts`），以及配置化 row 的真实 Loader 启动——成功的注册表调用、类型错误与超长拒绝、未配置/空白/不可读的激活失败与卸载（`tests/loader-composition.spec.ts`）。本包 `tsc -b` 退出 0，`src/` 保持每文件 100% 语句/分支/函数/行覆盖，其中一处带注解的 `v8 ignore`（加载器不可能抛出的非 Error 防御性回退）。
