# GEO分组库工具派单

## 目标

为用户批准的4000+GEO分组库实现离线候选归档、人工证据导入、单表五列Excel导出。主会话负责真实文献核查、全量执行和验收，不由编码者伪造科学结论。

## 授权与基线

用户于2026-11-30说“好的，丰富分组优选库，就用我给你的4000+数据集”。五列与备注口径此前已明确批准，范围见主树 `architect/specs/geo-group-library-batch-plan-20261130.md`。

主树实际HEAD为 `0895144177dd3c2ccf56b657db4ebfb51113b3b9`，隔离工位默认基线可能错误地停在841f76d3且没有scheme-studio。开工先检查本工位无改动，干净时用 `git switch --detach 0895144177dd3c2ccf56b657db4ebfb51113b3b9` 校正；有改动则先报告，不reset或清理。不切换、不重置主树。上次编码工位未改文件即退出，已被系统清理；不得假定旧工位仍存在。

## 必用技能与触发

- 启动先读 `C:/Users/xiaozhan/.claude/plugins/cache/cursor-plugins/pstack/0.15.46/skills/poteto-mode/worker.md`，再按其中要求加载pstack；代码施工适用同目录playbooks/feature.md，先写失败测试再实现。
- 设计数据和文献支持状态时使用 `geo-dataset-group-review` 技能，仅离线样例走查，不进行新检索。用户批准的备注精简口径覆盖技能中较宽的风险显示建议。
- 编写说明按pstack technical-writing；自查按no-comments；交付按Prove It Works检查真实合成SQLite与Excel，不把字符串检查当行为测试。
- 本会话只用pstack，禁止GOS。这个工具不涉及UI，不加载浏览器或调用真实模型。

## 必须阅读

主树路径以 `D:/sqtl/` 开头；隔离工位基线校正后可读对应跟踪文件，主树最新设计文档只读：

- `architect/specs/geo-group-library-batch-plan-20261130.md`。
- `architect/codemap.md:89`起，已登记新文件。
- `scheme-studio/scripts/import-dataset-preferred.mjs:35-54`，只参考原JSON规范，禁止调用其真实库写入入口。
- 根AGENTS.md及D:/pm/RULES.md。

Python执行为`py -3 -I`；openpyxl已安装。不安装依赖，不改锁文件。

## 唯一写入范围

仅新增本工位三文件：

1. `scheme-studio/scripts/build-geo-group-library.py`
2. `scheme-studio/tests/test_geo_group_library.py`
3. `scheme-studio/scripts/geo-group-library-README.md`

不得写主树、真实ZIP、真实SQLite、8143、共享地图、Downloads或任何其他源文件。不提交推送，不重启。测试仅使用测试临时目录内自己创建的合成ZIP和SQLite；主会话接收后才运行真实全量。

## CLI与数据要求

CLI接收 `--archive`、`--output-dir`、`--evidence-json`（可选）。从原ZIP逐条读JSON，不解压或执行归档内容。每成员上限32MiB，总展开上限1GiB，拒绝危险路径、重复成员、非法GSE/GSM、文件名GSE不符、同记录重复GSM。非JSON成员跳过；坏记录隔离留原因，不得静默伪造。

独立SQLite分别保存来源、数据集、候选方案、证据和待核/隔离原因。新建或幂等更新，保留先前已核证据。按同GSE成员集合分区canonical哈希去重 `group**`/`group_ab**`，保留别名。相同组名人数换成员不能被去重；不同时间点成员必须区分。至少2组才作为可比较候选导出，单组仍保留追踪记录。

含“人工审核”、明确不确定/冲突标记、样本RNA-seq与platform technique为array冲突的候选不自动优选，内部记录原因；元信息不一致不可合成为单一确定事实。不能只凭关键字就输出用户备注或证明样本有问题。

人工证据JSON：

```json
{"version":1,"reviewed":[{"gse":"GSE167363","species":"人","tissue":"外周血单个核细胞（PBMC）","seqType":"单细胞转录组","platformIds":["GPL24676"],"groups":[{"label":"组A","sampleIds":["GSM1"]},{"label":"组B","sampleIds":["GSM2"]}],"pmid":"42723823","paperTitle":"标题","doi":"10.x/xx","quote":"含GSE167363的取得的原文","sourceUrl":"https://www.frontiersin.org/论文路径","location":"方法部分","checkedAt":"2026-11-30","matchLevel":"design_matched","membersMatched":false,"confirmedAnomalies":[],"limitations":["具体成员尚未逐项核对"]}]}
```

示例仅说明形状，不是真实可用成员。主会话将提供真实来源和成员。证据必须验证：GSE存在；GSM属于该GSE且组内/跨组不重复；纯数字PMID；platformIds来自源记录；quote明确含目标GSE；sourceUrl只允许HTTPS、无凭证，域名限官方PubMed/PMC与Frontiers/Wiley/Springer/Nature/Elsevier/ScienceDirect/TaylorFrancis/DovePress/OUP等已知出版商准确域名或边界明确的子域名，不接受任意后缀匹配。文献身份、科学支持由主会话核实，程序不得声称自动证实。空引文/PMID或未达design_matched不进已核导出；direction_only留内部待核。人工核后species/tissue/seqType可覆盖错误离线标签，但不得篡改原资料。

## Excel要求

各导出只一张表，严格五列：`数据集GSE号`、`分组`、`文献依据（PMID号）`、`文献原文`、`补充备注`。

分组值格式：`GSE（物种，组织来源，组名和各组记录数，测序类型，平台号）`。

已核Excel只含达到设计一致或成员匹配的证据行，C列纯PMID并有PubMed链接，D列保留原文、位置及来源。用户备注仅用人工`confirmedAnomalies`，无则空白；日期、未知、免责声明、正常多时点不自动写入。内部仍保留limitations和membersMatched。

候选Excel明确命名“离线待核候选”，C/D空白，不把原始PMID列表贴到每种分组上。标签、成员可在库中追溯。所有外部单元格按文本防公式注入。表头冻结、筛选、自动换行、合理列宽；不得加第六列或隐藏状态列。

输出机器可读报告：新鲜GSE数、GSM数、原方案数、去重候选数、隔离/不足成组、已核GSE/方案数、待核数、输出路径及SHA。先完成临时产物再原子替换；无效输入不能破坏旧好库或Excel。源与输出路径碰撞必须拒绝。

## 测试与交付

先红后绿。行为测试覆盖：ZIP安全和坏JSON；重复GSE/GSM；分区去重及换成员；人工审核和平台冲突；非法证据成员/PMID/URL；多份文献合并幂等；重建保留已核证据；五列一表、备注空白、公式文本安全；源输出碰撞；失败不覆盖旧产物。通过读取实际合成SQLite/Excel断言，不只查代码字符串。

前三行回执为确切测试数、三文件清单、未验证边界。随后给实际执行命令、CLI用法、最终输入形状与输出文件名、文件SHA和工位路径。不得声称真实4240个已核、全库已联网或真实文献已由测试认证。

## 全量接续与执行权交接（2026-11-30）

用户再次明确：“数据集没有做完呀，有4000+数据集呢。你可以拉起codex ，用里面的GLM-5.3-flash，思考强度为high去做”。79种只是一段进度，先前按小批次收尾不满足完整范围。全量目标保持4240个来源GSE及其逐分组证据，不因已有74个GSE出现于表中就将这些GSE整项标完。

已在 `C:/Users/xiaozhan/AppData/Local/GEO-group-review/20261130-full-run/` 建立4240项清单及1414、1413、1413个GSE的三个互不重叠分片，并冻结已有79种证据。清单不是新核证成果。完整执行简报为 `architect/tasks/GEO-GROUP-LIBRARY-FULL-20261130-CODEX.md`。

已通过本机Orca实际启动Codex 0.172.0，终端 `term_ba253363-d761-42df-a936-7ff26b9cdec8`；启动回执成功且提示送达为 `handed-to-terminal`，实际终端画面显示 `GLM-5.3-Flash high`。独立启动回执在全量目录的 `launch-receipt.json`。此处只确认启动、模型选择和任务送达，不声称新增核证或全库完成。当前外部Claude无合法Orca sender terminal，创建监督Run失败且未创建Run，不借其他会话句柄；Codex可在自身合法会话中协调后续研究。

启动后的实际结果：第一轮模型流在研究前中断；原空闲TUI关闭释放其会话写锁后，在同一Codex线程进行一次只读接续复测，自带5次重连均失败，最终exit 1。原文为`Upstream Chat Completions stream ended before sending finish_reason`。当前没有活动核证执行者，本轮新增0种，不能把启动成功写成后台持续研究。没有修改提供方、模型或凭证，未绕过身份或写锁。完整状态见全量目录`launch-receipt.json`。

模型服务恢复并实际接续后，Codex仍是计划中的唯一用户Excel和全量覆盖总账写入者，外部Claude不与它并写用户表。研究助手只写各自分片目录。后续只更新同一份 `C:/Users/xiaozhan/Downloads/GEO分组优选库.xlsx`，保留79种，并在替换前验证用户文件未被人工修改。检查点不等于结单；逐项处理、设计已核、材料受限、仍需跟进分别计数。Google人工验证边界、BrowserOS、读完关闭自己研究页及备注精简口径均继续有效。

## 本阶段验收与后续核证队列

2026-11-30工具及首批交付已验收。主会话独立复跑24项行为测试、25项真实产物检查和9项Excel 16.0只读检查，全部通过。真实全量处理4240个GSE及337349条GSM，首批9个GSE的10种分组有已核文献，3732套可比较离线分区仍待核，501套不足两组只留库内追踪。证据与源指纹见 `architect/audits/GEO-GROUP-LIBRARY-ACCEPTANCE-20261130.md`。

后续文献核证仍属未完成任务，不以本阶段交付结清。用户打回“怎么才10个压”后明确“我只要一个表格，继续”。当前唯一用户文件为 `C:/Users/xiaozhan/Downloads/GEO分组优选库.xlsx`，不再交付候选表或数据库。2026-11-30续批实际更新到74个GSE、79种分组，比原10种新增69种，比中途22种新增57种；最终工具24、产物41、Excel 16.0读取10项分别通过，全部0失败。原22种均保留，源ZIP、正式库及WAL、原样表和首批独立库不变。

待办输入仍是内部独立库的未匹配分区。每批沿Scholar先、缺组才英文Labs的顺序，遇人工验证即停，不换身份或绕限制；本轮后段据原资料已有PMID及已取得的公开链接核读，未冒称Scholar查询成功。核清对象、记录数、时间点及纳入排除后按同一证据格式入库。人数相同但具体子集未识别、只用部分数据或被主分析排除者不导出。每条保留对应PMID、原文、位置、来源、GSM归属及membersMatched=false；没有确证异常时备注空白。79种不代表4240个GSE已核完，也不代表无风险。原生Excel截图、逐GSM论文清单及8143集成尚未验证。证据见原验收记录的续批部分。

用户最新要求读完文献页自动关闭。先保存证据，再关闭自己已读论文及检索页，只保留当前正在核对的页；方案台和其他任务页不关。

真实全量发现的容量问题已形成回归。候选摘要超过单格32767字符时，只从同一成员分区的原始别名选最短可完整容纳的方案，数据库原记录不改；全部别名均超长或已核原文超长时明确失败并保留旧产物。待核表排除已核同GSE同分区，但保留方向性证据和其他分区。
