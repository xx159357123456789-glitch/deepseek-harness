# GEO 数据集调研融合 派工单（TASK-GEO-SEARCH-003，2026-09-16）

状态：**已注册并冻结，实施中**（实现者 `impl-geo-research` = agent `21abff7f`，已绑定围栏）。机器账本 [plans/TASK-GEO-SEARCH-003.json](TASK-GEO-SEARCH-003.json)（digest `5c5a1810224cff8047c3f39e492e982b8e1ca6921f56cbaf363f43084a771219`），冻结基线 [baselines/TASK-GEO-SEARCH-003.json](../baselines/TASK-GEO-SEARCH-003.json)（HEAD `39be686c78`）。

**本卡取代 TASK-GEO-SEARCH-002。** 第二版按"工具直读整理表工作簿、不做构建产物"冻结，该形态经实测否定（单次解析 24.3 秒 / 峰值 883 MB / 常驻 423 MB，且与同组缓存先例相悖），其计划与基线只作审计记录保留、不再实施；其 `allow` 里的 `assets/taolu/geo-library/*` 与 `tools/build-library.py` 条目同时作废。旧版派工单文本亦一并作废，以本文件为准。

格式遵循 [`ARCHITECT.md` §计划格式](../ARCHITECT.md)：**一行 = 一次派发 = 一个子 agent**。账本 `owner` 只有 `implementer` 一个，故下表按工作阶段分组列同一 agent 的文件（一个文件只出现一次，并集 = 账本 53 条）。

## 1. 目标

GEO 面板可按疾病与组织来源、物种、测序类型、临床信息、预后信息筛选（或凭一条长需求由模型拆成这些条件），返回可支撑方案设计的数据集清单与来源指纹，且清单来自部署本地的 GEO 整理表索引而非单号核验。

## 2. 计划与预期结果

| # | 子 agent | 本次负责的任务 | 限定改动的文件（越界由代码拦截） | 预期实现的功能 | 上游依赖 | 验收（TDD） | 批注 |
|---|---|---|---|---|---|---|---|
| R1 | `impl-geo-research` | 工具包本体 + 构建脚本（A1–A6） | `packages/taolu/tool-geo-datasets/`<br>`scripts/build-geo-library.ts` | **构建**：一个 TS 脚本把 GEOAI 那张 17 万行的整理表变成**一个索引文件**——同一个数据集的多行合并成一条、物种的 13 种写法统一成清单、测序类型按顿号拆开并核对词表（出现没见过的词就构建失败）、例数之外该有的字段逐项限长（超长就构建失败）、分组文本超长时截断并在那条记录上标注。**检索**：模型给疾病名（可多个同义词）加组织、物种、测序类型、临床、预后条件，工具就把相符数据集按相关度排出，给出命中总数、说明有没有被截断、并注明读的是哪个索引文件（含指纹与读取时间）。索引文件没配好时当场报错，绝不返回空清单充数。**一条硬底线**：测序类型必须整词相等——筛「转录组」不能把「单细胞转录组」也算进来 | **立即** | 先写包内单测（合并、物种归一、词表闭集、字段限长、memo 到期/文件被换/文件被删）→ 贴失败输出 → `pnpm vitest run packages/taolu/tool-geo-datasets` 退出 0；构建脚本实跑：记录数 = 去黑名单后唯一数据集数 146258，抽检 GSE100961 | — |
| R2 | `impl-geo-research` | 测试（A7） | `packages/taolu/tool-geo-datasets/tests/`<br>`packages/client/ui-taolu-research/tests/geo-workspace.client.spec.tsx`<br>`packages/client/ui-taolu-research/tests/browser-plugin.client.spec.tsx`<br>`packages/client/ui-taolu-research/tests/geo-fixtures.client.ts`<br>`packages/bundle/taolu-web/tests/entry-composition.spec.ts` | 包级测试覆盖配置空值与上下限、结果字段上限（恰好命中与超一字节各一例）、词表闭集、合并与物种归一、缓存到期与文件被替换/删除、三种截断标记、五个失败臂；再有一条"**照真配置装一遍**"的测试：用测试专用配置启动，确认工具确实出现在模型可用列表里；客户端测试覆盖调研模式与结果卡；四入口的精确工具集断言随之更新 | **等 R1 完成** | 先扩展各 spec（新工具/新模式不存在 → 红）→ 贴失败输出 → 三个测试命令均退出 0 | — |
| R3 | `impl-geo-research` | 包文档（A11 包侧） | `packages/taolu/tool-geo-datasets/README.md`<br>`packages/taolu/tool-geo-datasets/README.zh.md`<br>`packages/taolu/tool-geo-datasets/README.i18n.yaml` | 中英双语包文档：工具怎么用、构建命令（含必须固定栈大小的实测理由）、数据来源与黑名单范围（只复现工作簿自带那一列，不含飞书黑名单与本地排除表）、**v1 没有样本数字段**（例数只写在分组文本里，模型自行阅读）、已知限制 | **等 R1 完成** | 文档行无 TDD；双语配对门禁对本卡新增配对无报错 | — |
| R4 | `impl-geo-research` | 面板调研模式（A8） | `packages/client/ui-taolu-research/src/client/GeoWorkspace.tsx`<br>`packages/client/ui-taolu-research/src/client/geo-view.ts`<br>`packages/client/ui-taolu-research/src/client/locales.ts`<br>`packages/client/ui-taolu-research/src/client/index.ts`<br>`packages/client/ui-taolu-research/README.md`<br>`packages/client/ui-taolu-research/README.zh.md`<br>`packages/client/ui-taolu-research/README.i18n.yaml` | GEO 右侧面板多出「数据集调研」：六个筛选框（疾病、组织来源、物种、测序类型、临床信息、预后信息）加一个可以直接贴整段需求的大输入框。结果显示为卡片：每条含数据集编号、疾病、物种、组织、测序类型、分组构成与链接，并标出命中的词条、命中总量与截断情况。中英文界面各显示各的语言，**发给后台的条件值固定不变**（界面显示 Human，实际发「人」）。调研模式长在**现有 GEO 页面里**，不新增模块行，原有的 GSE 核验照常可用 | **等 R1 完成** | 先扩展客户端 spec（新模式/结果卡不存在 → 红）→ 贴失败输出 → `pnpm vitest run packages/client/ui-taolu-research` 与 `pnpm run verify-client-ui-i18n` 均退出 0 | — |
| R5 | `impl-geo-research` | 注册面与生成物（A10） | `tsconfig.base.json`<br>`tsconfig.host.json`<br>`tsconfig.client.json`<br>`packages/client/ui-taolu-research/tsconfig.json`<br>`packages/client/ui-taolu-research/package.json`<br>`packages/bundle/taolu-web/package.json`<br>`pnpm-lock.yaml`<br>`scripts/gen-tool-catalog.ts`<br>`packages/extensions/cordis-client-runner/src/client/slot-catalog.ts` | 把新工具该登记的几处都登记齐：工程路径别名、编译清单、面板依赖与引用、四个入口的依赖、依赖锁文件、生成工具目录的脚本配方（登记条目必须保持"激活时不解析产物"），以及客户端槽位目录。少登一处，工具就装不上或门禁直接报错 | **等 R1、R4 完成** | 先跑相关门禁（新包未登记 → 红）→ 贴失败输出 → `verify-tsconfig-paths`、`verify-cordis-config`、`verify-tool-catalog`、`verify-module-graph`、`verify-config-catalog`、`verify-client-catalog` 均通过或仅保留预存红项 | — |
| R6 | `impl-geo-research` | 部署接线（A9） | `packages/bundle/taolu-web/presets/shouqian/agent.cordis.yml`<br>`packages/bundle/taolu-web/presets/fangan/agent.cordis.yml`<br>`packages/bundle/taolu-web/presets/yunying/agent.cordis.yml`<br>`packages/bundle/taolu-web/presets/shouhou/agent.cordis.yml`<br>`architect/launch/start-taolu.ps1`<br>`architect/launch/start-taolu-production.ps1` | 四个入口（售前、方案、运营、售后）的 Agent 都能用上这个新工具；启动脚本增加一个指向索引文件的参数与环境变量（默认指向部署资产目录，不指向 GEOAI 的工作目录），文件缺失时启动告警、会话创建时报错，而不是假装查过。生产启动脚本没有参数块，只加环境变量赋值与回显 | **等 R1 完成** | `pnpm vitest run packages/bundle/taolu-web` 与 `pnpm run verify-cordis-config` 均退出 0；两个启动器文本抽检含新变量 | — |
| R7 | `impl-geo-research` | 技能与决策记录（A11 技能/笔记侧） | `assets/taolu/skills/geo-dataset-research.md`<br>`assets/taolu/skills/README.md`<br>`assets/taolu/skills/README.zh.md`<br>`assets/taolu/skills/README.i18n.yaml`<br>`assets/taolu/skills/full-library-research.md`<br>`.agents/skills/full-library-research/SKILL.md`<br>`.agents/notes/proposed/2026-09-16-taolu-geo-dataset-research.md`<br>`.agents/notes/proposed/2026-09-16-taolu-geo-dataset-research.zh.md`<br>`.agents/notes/proposed/2026-09-16-taolu-geo-dataset-research.i18n.yaml` | 写一份给模型看的使用手册：客户一句长需求怎么拆成上面那些筛选条件；疾病同义词只能往更细的方向扩展（「肺腺癌」可以带出「LUAD」，绝不能扩成「非小细胞肺癌」）；「空转」按「空间转录组」去筛；每组少于 3 例只是**建议**（工具不强制，例数要模型自己从分组文本里读）；并如实说明这是 2026-05-07 的快照库、不等于 GEO 全库、未做核验。流程串起来：**先调研挑数据集 → 记下编号 → 用核验工具看样本结构 → 交方案设计**。全库调研名册里的 geo 行同步改成"调研用新工具、核验用可行性工具"。另留一份中英双语决策记录（为什么把数据搬进平台、为什么复用已有疾病名匹配规则、为什么本次不录自动化回归用例及其真实原因） | **等 R1 完成** | 文档行无 TDD；名册正本与副本只差互相指向行；配对门禁对新增配对无报错 | — |
| R8 | `impl-geo-research` | 生成文档与组表（A10 文档侧） | `docs/tool-catalog.md`<br>`docs/tool-catalog.zh.md`<br>`docs/tool-catalog.i18n.yaml`<br>`docs/module-graph.md`<br>`docs/module-graph.zh.md`<br>`docs/module-graph.i18n.yaml`<br>`docs/config-catalog.md`<br>`docs/config-catalog.zh.md`<br>`docs/config-catalog.i18n.yaml`<br>`packages/taolu/README.md`<br>`packages/taolu/README.zh.md`<br>`packages/taolu/README.i18n.yaml` | 把三份自动生成的清单文档（工具目录、模块图、配置目录，各带中英两版）重新生成一遍，让新工具出现在里面；taolu 组的 README 表格补一行。这些文档一律由脚本生成，不许手工改 | **等 R1、R5 完成** | 先跑生成器的 `--check`（新包未枚举 → 红）→ 贴失败输出 → 重生成后 `--check` 退出 0 | — |

**并行关系**：R1 先行；R2、R3、R4、R6、R7 等 R1 完成后可并行编辑（互不重叠），R5 等 R1+R4，R8 等 R1+R5 收尾。全部由同一个已绑定实现者按 A1→A12 顺序推进，不做假并行。

**阅读约定（术语对照，只帮助读表，不改变任何要求）**：

| 表里出现的说法 | 大白话 |
|---|---|
| 先红 / 后绿 | 先写一个必然失败的检查（工具还没做，测试自然报错）并贴出失败输出，实现完再贴通过输出。防止把「看起来对」当成做完 |
| 门禁 / `--check` | 仓库里自动跑的校验脚本，没过就是红的，不通过不算完成 |
| 生成物 | 由脚本生成的文件（工具目录、模块图、配置目录、路径别名区、客户端槽位目录），只许用脚本重新生成，不许手改 |
| 围栏 / allow / 越界 | 实现者被限定的可写文件清单；写清单外的文件会被机制直接拒绝 |
| wire 字面量 | 发给后台的固定取值（例如界面显示 Human，实际固定发「人」），与界面语言无关 |
| REAL 组合测试 | 不手搭环境，而是按真实配置把产品启动一遍再断言 |
| 快照（回归用例） | 录下一段真实对话，之后不需要密钥就能重放比对；本次不录，真实理由见诚实标注③ |
| 指纹 | 文件的 SHA-256 与修改时间，用来证明这批数据读的确实是哪个版本 |
| 索引文件 | 由整理表离线生成的单一数据集清单（一个数据集一条），工具按次读取 |

## 3. 边界（代码拦截）

上表「限定改动的文件」列的并集 = 冻结基线（`architect/baselines/TASK-GEO-SEARCH-003.json`）的 `allow`，逐条如下（53 条）：

```
packages/taolu/tool-geo-datasets/
packages/taolu/tool-geo-datasets/tests/
packages/taolu/tool-geo-datasets/README.md
packages/taolu/tool-geo-datasets/README.zh.md
packages/taolu/tool-geo-datasets/README.i18n.yaml
scripts/build-geo-library.ts
assets/taolu/skills/geo-dataset-research.md
assets/taolu/skills/README.md
assets/taolu/skills/README.zh.md
assets/taolu/skills/README.i18n.yaml
assets/taolu/skills/full-library-research.md
.agents/skills/full-library-research/SKILL.md
.agents/notes/proposed/2026-09-16-taolu-geo-dataset-research.md
.agents/notes/proposed/2026-09-16-taolu-geo-dataset-research.zh.md
.agents/notes/proposed/2026-09-16-taolu-geo-dataset-research.i18n.yaml
tsconfig.base.json
tsconfig.host.json
tsconfig.client.json
packages/client/ui-taolu-research/tsconfig.json
packages/client/ui-taolu-research/package.json
packages/bundle/taolu-web/package.json
pnpm-lock.yaml
scripts/gen-tool-catalog.ts
packages/client/ui-taolu-research/src/client/GeoWorkspace.tsx
packages/client/ui-taolu-research/src/client/geo-view.ts
packages/client/ui-taolu-research/src/client/locales.ts
packages/client/ui-taolu-research/src/client/index.ts
packages/client/ui-taolu-research/README.md
packages/client/ui-taolu-research/README.zh.md
packages/client/ui-taolu-research/README.i18n.yaml
packages/client/ui-taolu-research/tests/geo-workspace.client.spec.tsx
packages/client/ui-taolu-research/tests/browser-plugin.client.spec.tsx
packages/client/ui-taolu-research/tests/geo-fixtures.client.ts
packages/bundle/taolu-web/presets/shouqian/agent.cordis.yml
packages/bundle/taolu-web/presets/fangan/agent.cordis.yml
packages/bundle/taolu-web/presets/yunying/agent.cordis.yml
packages/bundle/taolu-web/presets/shouhou/agent.cordis.yml
packages/bundle/taolu-web/tests/entry-composition.spec.ts
architect/launch/start-taolu.ps1
architect/launch/start-taolu-production.ps1
packages/extensions/cordis-client-runner/src/client/slot-catalog.ts
docs/tool-catalog.md
docs/tool-catalog.zh.md
docs/tool-catalog.i18n.yaml
docs/module-graph.md
docs/module-graph.zh.md
docs/module-graph.i18n.yaml
docs/config-catalog.md
docs/config-catalog.zh.md
docs/config-catalog.i18n.yaml
packages/taolu/README.md
packages/taolu/README.zh.md
packages/taolu/README.i18n.yaml
```

- 本派工单文件 `architect/plans/GEO-SEARCH-PLAN.md` 是 **architect-owned** 交付物，不在账本也不在 `allow` 内；范围核查时按架构师自有越界记录处理，不记入实现者。
- **越界的文件工具写入**由执行机制直接拒绝（实测有效）。
- **命令行写入不被围栏覆盖**（实测：子代理用 pwsh 可写 allow 之外文件）。边界由围栏 + 实现者自律 + 交付后架构师 `git -c core.quotepath=false status --porcelain` 逐条核对共同保证；命令行产生的临时证据文件必须在交付前清理并在报告中披露。
- 实现者需要越界时**停下打报告**，不得自行扩大范围；架构师据报告决定是扩大 allow（出新计划）还是自己改并记一条 architect-owned 越界记录。
- **禁止清单**：`D:\claude\**`（只读来源：整理表与 pkl 只读不写）、`packages/core/**`、`apps/**`、`.dsh-taolu-home/**`、其它 `packages/client/**` 包、`packages/taolu/` 既有工具包（`tool-geo` 等一律不动）、`snapshots/**`。
- **不新增**：Cordis 服务、Session 事件类型、数据库表、client 插件包、调度器、模型调用；新包依赖仅限既有同组先例（schemastery、zod、read-excel-file、`@deepseek-ai/dsh-taolu-disease-taxonomy`）。

## 4. 验收（TDD）

| 派发 | 先写的失败测试 | 先红（贴失败输出） | 后绿（贴通过输出） |
|---|---|---|---|
| R1 | `packages/taolu/tool-geo-datasets/tests/{config,wire,match,library,build,tool}.spec.ts` | 包、构建逻辑与工具都不存在 → 失败 | `pnpm vitest run packages/taolu/tool-geo-datasets` 退出 0 |
| R2 | 客户端与四入口 spec 扩展 | 新模式与四入口新行不存在 → 失败 | client 与 bundle 两个测试命令退出 0 |
| R3、R7 | —（文档行） | — | 配对与名册一致性门禁通过 |
| R4 | `tests/geo-workspace.client.spec.tsx` + `tests/browser-plugin.client.spec.tsx` | 调研模式与结果卡不存在 → 失败 | `pnpm vitest run packages/client/ui-taolu-research` 退出 0；`pnpm run verify-client-ui-i18n` 退出 0 |
| R5 | 相关 `verify-*` 与生成器 `--check` | 新包未登记/未枚举 → 失败 | 各门禁退出 0（预存红项除外） |
| R6 | `packages/bundle/taolu-web/tests/entry-composition.spec.ts` 新断言 | 四入口缺新工具行或 fixture 库未建 → 失败 | `pnpm vitest run packages/bundle/taolu-web` 退出 0；`pnpm run verify-cordis-config` 退出 0 |
| R8 | `pnpm exec tsx scripts/gen-tool-catalog.ts --check` | 新包未枚举 → 失败 | `--check` 退出 0 |

功能验收（用户可见，全部满足即本增量完成）：

1. GEO 面板可填疾病 + 组织来源 + 物种 + 测序类型 + 临床信息 + 预后信息并提交；也可只贴一条长需求，由模型拆成上述条件。
2. 返回清单每条含数据集编号、疾病、物种、组织、测序类型、分组构成与链接，并标注命中词条、命中总量与截断情况。
3. 测序类型筛选语义正确：「转录组」不返回单细胞或空转数据集；「空间转录组」返回两种空间标注写法。
4. 未配置索引文件路径时会话创建即报错并点名该配置项，不静默返回空清单。
5. 四入口会话工具目录都含新工具；增量无新服务、无新事件类型、无新表、无引擎改动；原 GSE 核验模式照常可用。
6. 每个进程首次查询后，后续查询走内存缓存；索引文件被替换或删除时立即按新文件或报错处理，不返回陈旧结果。

**诚实标注**：①本卡首期只做调研检索——GEOAI 的深度流水线（下载/质量评审/分组评审/汇总）与向量检索明确不在范围内（后者由模型的同义词扩展取代）。②整理库是 2026-05-07 快照（171,376 行 → 去黑名单后 171,258 行 → 146,258 个数据集），基因表达矩阵与逐样本临床原值都不在库内；**v1 没有样本数字段**，例数只写在分组文本里由模型阅读；黑名单只复现工作簿自带那一列，不含 GEOAI 运行时的飞书黑名单与本地排除表。③**快照缺口**：真实原因是 harness 只重放 `headless` profile，taolu profile 目前不可重放——本卡不新增快照框架能力，按测试政策记为明确延后项，替代证据为包级 REAL 组合测试 + 客户端与四入口测试 + 真实会话转录。④**预存红项**：`duplication`、`verify-translation-pairing`、`verify-config-catalog` 在本任务开始前即为红；判据是新增配对无报错、克隆数不增，不宣称整条门禁转绿。⑤**并行重构**：工作树有 500+ 条 porcelain 记录（含未跟踪的 `tool-tcga`、`tool-research-report`、`full-library-research`），共享生成物的差异可能混入他人行，一律按生成器产出为准，不手工裁剪。
