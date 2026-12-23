# Code Map — 文件落位规范与代码地图

**地位：新文件落位的唯一依据。** 任何新文件（含测试、文档、脚本、资产）落盘前必须能在本表找到归属；找不到归属 = 先改本表，再落盘。
**同步责任人：架构师。** 每次任务验收时对照本图核对 `git -c core.quotepath=false status --porcelain` 输出；结构变化（新增目录类型、新模块包、新资产分类）在验收的同一动作里更新本文件。
**依据：** 用户指令 2026-09-15（文档管理是架构师职责）+ DEC-045（四工作线定点）+ DEC-046（本文件为落位权威）。现状普查基准：2026-09-15。

---

## 1. 总地图（现状，普查核实）

方案任务归属：[`scheme-task`](../packages/taolu/scheme-task/README.md) 拥有 Host 命令、候选工具和 Session 投影；[`SchemeTaskPanel`](../packages/client/ui-taolu-research/src/client/SchemeTaskPanel.tsx) 拥有表单及人工确认 UI。Host 入口挂一次，预设只挂 agent 工具入口。
学习中心归属：[`learning`](../packages/taolu/learning/README.md) 拥有全局只读 Host Remote（catalog/lesson/video，lesson-id-only 读取 `assets/taolu/learning/`，assetRoot 为 cordis.yml 显式配置）；[`LearningWorkspace`](../packages/client/ui-taolu-research/src/client/LearningWorkspace.tsx) 拥有课程工作区页面，[`LearningVideo`](../packages/client/ui-taolu-research/src/client/LearningVideo.tsx) 拥有受控侧栏视频页签（仅 player.bilibili.com embed）。学习模块无研究 scope 勾选。
风格原型归属（LEARNING-STYLE-001）：[`dsh-readonly-project-preview`](../assets/taolu/learning/lessons/dsh-readonly-project-preview.json)（ch-04，candidate）按 id 分流到 [`LessonPreview`](../packages/client/ui-taolu-research/src/client/LessonPreview.tsx) 结构化原型页（目标卡/三步/证据核对/独立练习）；示例项目在 [`sample-project/`](../assets/taolu/learning/sample-project/)（README+2 源码文件，课程核对点的真实依据）；其他课程保持旧版分区渲染。
GEO 结果呈现：[`GeoWorkspace.tsx`](../packages/client/ui-taolu-research/src/client/GeoWorkspace.tsx) 的 `DatasetRecord` 组装运行记录，`DatasetTotals` 只展示结果已有的命中与来源统计，`DatasetArticles` 拥有返回数据集的表格呈现，`DatasetLinks` 复用 GEO/GEO2R/PubMed 外链；`geo-view.ts` 只负责 `taoluGeoDatasets` 投影和表单请求，不生成表格数据。组件样式在同名 `.module.css`，测试在 `tests/geo-workspace.client.spec.tsx`。GEO 交互移交（GEO-RIGHT-001）：`GeoResearchPanel` 同一投影读取器分别供给弹窗表单与 `sidebar.right.pane.tab` 的 `taolu-geo` 结果页；有效提交后的 `onSubmitted` 由 [`index.ts`](../packages/client/ui-taolu-research/src/client/index.ts) 注入，先关闭 `workbench`，再调用 `sidebarRight.openTab`，不新增业务状态或持久化字段。

```
D:\sqtl\                                 ← DSH 上游骨架（根 63 项不可动，DEC-045）+ 产品增量
├─ packages\
│  ├─ taolu\                             ← 【后端·业务模块】一个模块 = 一个独立包，形态统一
│  │  └─ tool-<name>\ 或 <name>\         ← 现有 12 包：tool-nhanes / tool-mr / tool-network-pharmacology /
│  │        ├─ src\                      │   tool-geo / tool-gbd / tool-mimic / tool-faers / tool-cohort-dictionary /
│  │        │                            │   tool-literature / tool-qa / disease-taxonomy / research-rules
│  │        ├─ tests\                    │   业务逻辑（纯函数）+ 工具适配同包分层
│  │        │   └─ fixtures\             │   同包测试用相对导入 ../src/，禁止包名自导入
│  │        └─ README.md + .zh.md + .i18n.yaml   ← 三件套，含 Model Experience 节
│  └─ client\
│     └─ ui-taolu-research\              ← 【前端·产品 UI】唯一客户端包
│        ├─ src\client\                  ← 组件 .tsx + 样式 .module.css + views + locales.ts + *.generated.ts
│        └─ tests\                       ← 客户端脸测试 *.client.spec.tsx
├─ apps\
│  ├─ gateway\                           ← 【后端·知识库网关】端口 3181（DEC-045 迁入）
│  │  ├─ src\gateway.ts                  ← 现单文件；增长后拆 src\routes\ + src\lib\
│  │  └─ package.json + README.md
│  ├─ desktop\                           ← 【桌面端】Electron 打包 + electron-updater（自动更新客户端半边）
│  │  └─ src\ renderer\ scripts\ tests\
│  └─ cli\ web\ desktop-host\            ← DSH 骨架（产品经 profile 复用；改动须走门禁，勿随手改）
├─ assets\                               ← 【知识库·企业资产】不进安装包
│  ├─ taolu\skills\<module>.md           ← 各模块 skill（现有 7 份）
│  ├─ taolu\evidence-matrix\             ← 证据矩阵（4 份）
│  └─ scheme\templates\<分类>\*.docx     ← 方案模板（46 份，按 14DAY/单细胞/转录组/孟德尔+转录组/网络药理学 分类）
│     └─ manifest.json                   ← 必须可由 scripts\gen-scheme-manifest.ts 复算
├─ scripts\                              ← 【生成器·门禁】client 脸生成器配同位 *.client.spec.ts
├─ architect\                            ← 【架构师工作区】
│  ├─ codemap.md                         ← 本文件
│  ├─ ARCHITECT.md · requirements.md · decisions.md · tasks.md   ← L0 导航 + 三账本
│  ├─ plans\ · baselines\                ← 计划注册与冻结基线（机制管理，勿手改）
│  ├─ tasks\                             ← 任务卡（派发契约）
│  ├─ specs\                             ← 用户可见设计规格
│  ├─ previews\                          ← 用户确认的静态界面效果图（示例数据须标明）
│  ├─ audits\                            ← 审查报告 / 源仓库审计
│  ├─ snapshots\                         ← 会话快照
│  └─ launch\                            ← 启动运维：start-*.ps1 · lan-proxy.js · *.patch.yml · gateway-3181.log*
│     └─ attic\                          ← 退役脚本 + 历史日志
├─ .agents\notes\implemented\<kind>\     ← Agent Notes（kind：architecture/feature/bug-fix/process/simplification/testing）
└─ docs\ benchmarks\ vendor\ native\ python\ website\ examples\ patches\   ← DSH 骨架，产品不在此落盘
```

## 2. 落位规则表（按文件种类）

| 新文件种类 | 唯一落位 | 规则与标记 |
|---|---|---|
| 业务逻辑（纯函数） | `packages/taolu/<模块>/src/` | 一个模块一个包；禁止跨包复制逻辑 |
| 工具适配（config+schema+projection） | 同模块包 `src/` | thin adapter，与业务逻辑同包分层 |
| 模块测试（Host/Node 脸） | 同模块包 `tests/*.spec.ts` | 相对导入 `../src/`；夹具 `tests/fixtures/`；**测试不入 src/** |
| 前端组件 / 样式 / 状态 | `packages/client/ui-taolu-research/src/client/` | 组件 `.tsx`；样式 `.module.css`；文案一律进 `locales.ts`（i18n 门禁拒硬编码） |
| 前端测试 | 同包 `tests/*.client.spec.tsx` | 客户端脸后缀不可省 |
| 网关路由 / 逻辑 | `apps/gateway/src/` | 增长后拆 `routes/` `lib/`，拆分动作记入本图 |
| 桌面端（主进程 / 渲染 / 打包脚本） | `apps/desktop/src|renderer|scripts/` | 自动更新（electron-updater）代码同源 |
| 浏览器 e2e | `apps/web/tests/*.e2e.ts` | 产品级浏览器证据由架构师步执行（DEC-042/043） |
| skill | `assets/taolu/skills/<module>.md` | 四段式：何时用 / 怎么解读 / 绝不说什么 / 示例问句 |
| 知识库原始数据 | **不进仓库**：留在源仓库 `D:\claude\*`（只读），网关就地读取 | 派生索引/清单入 `assets/**` 且必须带 SHA-256 溯源 |
| 方案模板 | `assets/scheme/templates/<分类>/` | 新模板入清单须重跑生成器复算 `manifest.json` |
| 生成物 | 使用点旁 + `.generated.` 标记（如 `scheme-manifest.generated.ts`） | 必须可由 `scripts/` 生成器重建；禁止手改生成物 |
| 生成器 / 门禁脚本 | `scripts/` | client 脸生成器配同位 `*.client.spec.ts` |
| 架构文档 | 规格→`architect/specs/`；审查→`architect/audits/`；计划/基线→机制目录 | 三账本（requirements/decisions/tasks）在 `architect/` 根 |
| 界面预览图 | `architect/previews/` | 静态设计稿与 PNG 预览；示例数据必须标明，不作为业务测试证据 |
| 任务卡 | `architect/tasks/<任务ID>.md` | fileLedger 逐条可落到 §2 本表 |
| 启动运维脚本 | `architect/launch/` | 运行日志 `*.log` / `*.log.err` 同目录；退役进 `attic/` |
| Agent Notes | `.agents/notes/implemented/<kind>/` | 非平凡变更必须（仓库规则）；三语对齐 |
| 临时文件 / 调试输出 | **禁止入库** | 证据贴报告正文；确需落盘放 %TEMP% 且交付前删除并在报告披露 |

## 3. 执行机制（怎么保证不乱）

1. **派发前**：任务卡的 fileLedger 按本表填；落位不符 = 计划复审直接拒绝（架构师职责）。
2. **交付时**：架构师 `git -c core.quotepath=false status --porcelain` 逐条核对——既核越界，也核落位；乱放 = 验收阻断项，退回整改。
3. **同步**：验收通过的动作里，若出现新目录类型 / 新模块包 / 新资产分类，架构师**当场更新本图**（codemap 与现实永不脱节）。长期不更新视为架构师失职。
4. **禁区**：DEC-045 的根骨架 63 项永远不是落位选项；DSH 骨架目录（docs/vendor/benchmarks/native/python/website/examples/patches）不落产品文件。

## 方案台数据集粗筛、在线复核与优选库

本机方案台入口为 `scheme-studio/serve.mjs`（8143），表单与粗选弹窗在 `scheme-studio/app.js`。疾病及测序类型粗筛由 `geo-survey.mjs`、`geo-search.mjs`、`geo-curated.mjs` 负责，临床、预后和组织条件归属 `survey-constraints.mjs`。离线登记不等于在线证实。

`dataset-verify.mjs` 负责公开GEO样本注释、PubMed/PMC使用与分组证据、质量风险。`dataset-review-ui.js` 负责STEP 2二级复核、GSM成员调整及回填文本。`serve.mjs` 保存核验快照，并在DOCX成功落盘后验证和记录最终采用分组，文件与采用记录使用同一唯一生成标识。2026-11-30本机最终198项相关回归通过，BrowserOS完成GSE167363生成、刷新后历史复用及同页再次确认人数/成员后生成；重复确认按精确目标和GSE替换行及采用状态，手改同行明确保护。覆盖范围和证据见 `architect/audits/DATASET-ONLINE-REVIEW-ACCEPTANCE-20261130.md`，不以文件存在视为功能完成。

`dataset-library.mjs` 使用本机SQLite分开保存离线资料、在线核验和用户采用历史。`scripts/import-dataset-preferred.mjs` 是 `scheme-studio/` 内的安全ZIP导入器；对应行为测试在 `scheme-studio/tests/`。运行库 `scheme-studio/data/dataset-preferred.sqlite` 及WAL、SHM不提交，原ZIP不变。建库证据见 `architect/audits/PREFERRED-DATASET-LIBRARY-20261130.md`。

分组优选库批量整理归属 `scheme-studio/scripts/build-geo-group-library.py`，行为测试在 `scheme-studio/tests/test_geo_group_library.py`，使用说明在 `scheme-studio/scripts/geo-group-library-README.md`。2026-11-30独立库归档4240个GSE、337349条GSM，8480套原方案按成员分区去重为4241套，其中501套不足两组。首批10种之后，用户要求只要一个表格并继续扩充；唯一用户文件为 `C:/Users/xiaozhan/Downloads/GEO分组优选库.xlsx`；此前续批已验基线为74个GSE、79种文献分组，一表五列，基线14行有具体异常提醒。2026-11-30 18:50独立读取当前文件为86种、81个GSE，旧79种分组文本仍全部存在，新增7种的逐项原文复核尚未由本主协调者全部完成。18:56用户要求先记录待办，最近四会话均观察到调用限流而暂停，不称仍在持续研究；最新断点、复核缺口和接续事项已置顶原全量任务卡，不改配置、不自动重启。旧Downloads目录只留历史；本轮证据和独立库在LocalAppData/GEO-group-review/20261130-batch2/，候选、数据库、证据JSON不作多份用户交付。续批独立复跑工具24、产物41、Excel 16.0只读10项分别通过，全部0失败；原22种保留，原ZIP、8143库及WAL、原样表不变。未改正式应用或写用户采用记录；全库核证、逐GSM论文匹配和原生Excel截图未完成。已读研究页保存证据后关闭，方案台保留。用户再次明确全4240范围并指定Codex的GLM-5.3-flash/high；全量清单1414/1413/1413交集0已落盘。首次指定模型启动及接续曾断流，属于用户自行修复前的历史。2026-11-30用户报告已自行修复后明确要求继续调用Codex；已按 `architect/tasks/GEO-GROUP-LIBRARY-FULL-20261130-CODEX.md` 启动新的本机Codex会话，实际终端显示GLM-5.3-Flash high，已观察到模型输出和任务资料读取工具执行。不改用户修好的连接配置，维持唯一Excel写入者；本次尚未独立核得新科学成果，启动不等于全量完成。新接续回执在LocalAppData/GEO-group-review/20261130-full-run/resume-receipt-001.json。用户随后要求“四个并行”，总会话数调整为4，不是新增4个。原主会话保留1414项且唯一写用户表，另外3个Codex各942项，只写各自parallel-4/reviewer-N目录。独立分配检查6通过0失败，全部4240项恰好出现一次。四会话仍指定GLM-5.3-flash/high；每会话最多2个活动BrowserOS页，保存证据后立即关闭已读页。分配事实源在full-run/parallel-4/assignment-manifest.json，简报为 `architect/tasks/GEO-GROUP-LIBRARY-FOUR-PARALLEL-20261130.md`。四会话实际启动、模型标签及工具活动已分别核对；原主会话曾受到上游429限流而暂停，随后在收到研究者消息后恢复了真实工具执行、确认四路分配并回复研究者。不能据此保证持续吞吐或四倍提速。实际启动和边界记录在full-run/parallel-4/launch-summary.json。范围见 `architect/specs/geo-group-library-batch-plan-20261130.md`，证据见 `architect/audits/GEO-GROUP-LIBRARY-ACCEPTANCE-20261130.md`。

2026-12-01用户将原四队各5项的论文分组实测打回，随后明确“每一个队列单独入库”，取消1号跨队二次整理。当前写入规则为 `architect/tasks/GEO-QUEUE-OWNED-WRITES-20261201.md`，科学取数规则保留在 `architect/tasks/GEO-ROUND20-GSM-REWORK-20261201.md`。原四个glm-5.3-flash/high Codex各自核对并只写自己原5项，文献编号/标题/来源/原文绑定，未知编号不补猜；并行研究，实际写同一Excel的机制以最新500项工单为准（统一排他互斥、短批次写入，不再等接力许可），其他队不得重写记录。主会话只派单验收，不恢复全量或新增会话。论文给设计，本地GSM分组给对应计数，原元数据给平台；不在线逐GSM核验、不冒充独立例数。各自产物在LocalAppData/GEO-group-review/20261130-full-run/paper-round-20261201-01/queue-owned-20261201/slot-N/，旧失败与成本保留。当时检查点为105种/98GSE，不把旧集中报告105/97或消息送达当完成；未知来源的7行改动及原86种基线受保护，不改正式8143库或业务代码。

2026-12-01用户随后要求“再做20个”，新轮执行卡 `architect/tasks/GEO-ROUND20-NEW-20261201-02.md`，分工与证据在LocalAppData/GEO-group-review/20261130-full-run/paper-round-20261201-02/。原四队各续取5个未入表GSE，队4已跳过在库GSE6631/GSE6798，20项互斥。保留各队独立核对/入库、真实文献身份绑定及一张总表；旧消息接力门槛现已被后续500项单取消；未入库条目由所属队在统一排他写入下自行收尾，不计新增500项。仍有界20项，各队5项后停，不等同恢复全量或完成声明。

2026-12-01用户再授权原四个Codex每队新增500，共2000个新GSE。当前执行卡 `architect/tasks/GEO-CODEX-每队新增500个-20261201.md`，唯一分工为LocalAppData/GEO-group-review/20261130-full-run/codex-500-each-20261201/assignment-manifest.json，四个slot-N/queue.json各500，已核彼此不重叠、无现库项、不含前两轮40项。仍各队独立核对、冻结文献身份与五列并写自己范围。为解除上一轮已研究却互等写入的阻塞，旧消息交棒门槛取消；所有旧/新写入统一真正排他互斥，短批次机械保存同一Excel，不用另一模型整理。每50项留断点报告后继续，500后停；未通过则隔离，真实用量保留，不把2000已分配当完成。派单前现场104种/97GSE，BrowserOS已实测恢复。

**最新执行方式覆盖（50项新上下文，2026-12-01）：** 用户要求每50个GSE一个队列，由1个全新Codex调度/合并员分发给全新上下文的研究子Codex。执行 `architect/tasks/GEO-每50项新会话分发与合并-20261201.md`，替代旧四长会话续跑。源仍为原2000项，按原四份500清单各拆10份，总40批；最多4个研究批次并行，另1个调度Codex，均glm-5.3-flash/high。调度实现和自测唯一落位 `architect/launch/geo-batch50/`，在其独立工位内写；任务/运行清单、只读来源快照、各批证据/内部表/候选合并表在LocalAppData/GEO-group-review/20261130-full-run/batch50-fresh-20261201/，不入库。研究子会话仅写自己的批次目录，不写仓库或总表；只有调度员可机械生成合并候选，经主会话核准再替换唯一用户Excel。旧证据作为待复核输入保留，不按旧自报合格跳过。旧巡检6fd805b4已取消，新监督1073da09仅检查新协调员/50项批次，不因排队的旧提示恢复旧四会话，不删除历史、不动正式8143库和配置。

**已替代历史执行方式（2026-12-01）：** 用户再次指出停工，明确改成四队分别完成、最后由主会话核准合并。当前唯一覆盖单为 `architect/tasks/GEO-四队分开保存与最终合并-20261201.md`。原四Codex仅写各自slot-N/定稿及内部分队表，用户总Excel对工人只读，旧共享写锁/接力/直接写回条款失效。主会话最终只机械合并冻结五列，不做跨文献重生成；用户仍仅收到一张总表。19:53原生四队均主动结束，处理自报0/3/15/2，尚无证据证明为相互锁死。按新规则巡检续发原四队，不增加模型、范围或配置变更。

历史巡检：用户随后指出停工，实查四原生回合均结束、仅处理0/1/10/1，Excel实际新增9个本批GSE。已增 `architect/tasks/GEO-四队巡检与断点续跑-20261201.md`，本会话每4分钟轻量巡检，确认结束后在原线程按游标续跑；不以“继续中”的结束回复当活跃，不重复唤醒正在工作者，不重启旧内存压力杀掉的后台等待。巡检为会话内调度，最长7天，不代表500完成。

## Open-Science 连接器桥接导航

- 入口：packages/taolu/connector-bridge/src/index.ts（Cordis 插件，export apply）；131 个工具以 taolu_<module>_<id> 注册，模块 id 消解上游重名。首批 20 个连接器（临床试验/药物/通路/变异/文献等），enabledConnectors 可扩展到 80。
- vendor/：connector-core（引擎+注册表）和 connector-builtins（80 连接器编译产物）的 Apache-2.0 vendored 副本，经 file: 依赖 + createRequire 加载。上游源码 D:/opsc/（只读）。
- schema 窄化（src/schema.ts）：注册表 JSON Schema 子集剔 anyOf/allOf 后由引擎 ajv 全量校验原始 schema，只放宽模型侧提示不放宽执行约束。
- 独立审查（GLM-5.3-flash）：[CONNECTOR-BRIDGE-TEST-REPORT.md](audits/CONNECTOR-BRIDGE-TEST-REPORT.md)——结论可接受，P2-1 mountConnectors 死代码导出待整改，P2-2 默认 REAL-composition 测试待补。
- 四预设已接线（agent.cordis.yml 各加 connector-bridge 行）；组合测试 entry-composition.spec.ts 18/18 绿。

## Open-Science 四阶段并行植入导航

### 阶段1 领域 Know-how
- 5 个四段式 skill：assets/taolu/skills/{literature-review,indication-dossier,bibliometrics,figure-composer,paper-narrative}.md（README 三处已登记）
- DOI 验证 + 撤稿检测：packages/taolu/tool-literature/src/doi-verify.ts（verifyDois/crossrefLookup，移植 opsc kernel.py）；11 新测试

### 阶段2 R/Python 执行环境
- packages/taolu/tool-code-exec/：taolu_code_run({language:'python'|'r',code}) → {stdout,stderr,exitCode,durationMs}
- 沙箱：临时目录 cwd、POSIX ulimit -v 内存上限、超时 SIGKILL、env 剥离代理与凭据、输出截断 100KB、缺解释器响亮失败；20 测试

### 阶段3 溯源 provenance
- MIMIC/FAERS/GBD 三包结果与 output schema 统一加 provenance {sourceId,query,queriedAt,dataVersion,toolName}；字段复用已有值；每包 provenance.spec.ts

### 阶段4 .science 研究包
- packages/taolu/science-package/：exportSciencePackage（version=1 JSON + SHA-256 产物清单）与 importSciencePackage（版本校验）；taolu_science_export / taolu_science_import 两工具；6 roundtrip 测试

### 集成验收
- 四阶段合并测试 48 files / 664 tests 全绿
- scope check 6 个范围外文件均为并行会话遗留（NHANES 层2、UI settings、vitest 临时 json），非本任务四编码员产物
- 待后续：四包接入 cordis.yml 预设行 + Loader REAL-composition 测试（需另行卡）
