测试：本续批独立复跑工具行为测试24通过、0失败；最终真实产物检查41通过、0失败；Microsoft Excel 16.0读取检查10通过、0失败。三类数字分开，不累加。
改动文件：更新唯一用户Excel及内部证据和增量库；仓库仅同步本记录、计划、任务卡和代码地图，另更新D:/pm/METRICS.md；未改业务工具或正式应用。
未验证边界：累计74个GSE、79种分组达到文献设计匹配，未完成4240个GSE全库核证；全部保留membersMatched=false；未做原生Excel界面截图；未接入8143。

# GEO分组优选库续批核证与单表交付

## 全量接续状态（2026-11-30）

用户再次指出79种并未完成原4000+来源，明确要求Codex使用GLM-5.3-flash、high继续。已实际建立覆盖全部4240个GSE、互不重叠的1414/1413/1413三份队列，并保留79种种子。Orca本机启动回执成功，提示已送达，Codex 0.172.0终端实际显示GLM-5.3-Flash high。启动核验不增加已核数量，本记录下方79种仍为交接时用户表基线。

完整任务简报为 `architect/tasks/GEO-GROUP-LIBRARY-FULL-20261130-CODEX.md`。独立启动回执位于 `C:/Users/xiaozhan/AppData/Local/GEO-group-review/20261130-full-run/launch-receipt.json`，终端句柄为 `term_ba253363-d761-42df-a936-7ff26b9cdec8`。外部Claude因无自身合法sender terminal未能建立监督Run，未借别人的句柄。Codex接管唯一用户表与覆盖总账写入，外部Claude不并写。

后续运行核验发现，首轮模型流在任何研究前中断。外部协调消息因无合法sender未发送；原生接续先被该TUI正常写锁阻止，未绕锁。关闭本任务自己的已失败空闲TUI后，在原Codex线程做一次read-only接续复测，Codex自带5次重连均失败，最终exit 1，错误为`Upstream Chat Completions stream ended before sending finish_reason`。当前没有活动核证执行者，本轮新增0种，不能声称已在后台持续全量研究。未改提供方、凭证或模型，未将代理自报计入科学成果。

本轮只确认全量任务曾送达正确模型选择的执行会话，但执行因服务中断而阻塞；尚不声明新增核证、逐项覆盖完成或后台提供方模型身份已经独立核验。用户文件仍为下方已验的79种/74个GSE；后续更新须由实际文件和公开原文支持。

## 当前用户交付

2026-11-30实际更新 `C:/Users/xiaozhan/Downloads/GEO分组优选库.xlsx`。只有这一份是当前用户交付，不再把待核候选表或数据库作为用户成果。文件只有一张表、五列、79种分组，覆盖74个GSE。相对原10种新增69种，相对中途22种新增57种。14行有已证实且相关的备注，65行留空。备注空白不代表所有风险均已排除；论文采用也不意味着数据没有质量问题。

用户先指出“怎么才10个压”，后明确说“我只要一个表格，继续”。这是对首批实际扩充规模不足的打回和对交付形式的进一步限定，不以工具建设、4240个来源归档或候选数替代真实文献成果。没有重新索要同范围批准，也没有改正式应用。

### 副本与实际读取关系

- 原ZIP、正式8143库及WAL、原备注精简样表均未改。4份保护文件的指纹在生成前和发布后独立检查一致。
- 旧 `Downloads/GEO分组优选库_20261130/` 仍是首批10种历史产物，不再称最新用户交付；该旧独立库指纹亦不变。
- 本轮资料和库在 `C:/Users/xiaozhan/AppData/Local/GEO-group-review/20261130-batch2/`。`main-evidence.json`保存最先新增12条，两个研究证据文件分别保存15和24条研究记录；并非其中每条都获准导出。
- 主审裁决在 `review-decisions.json`，补证和同篇复用事实在 `additional-facts.json`、`reused-paper-facts.json`。最终输入为 `merged-reviewed-evidence-v2.json`。71条本轮输入中70条达到设计匹配，1条仅方向性依据留内部。
- 最终生成库和内部两份工具导出在同目录 `final-build/`。库内81条证据含80条设计匹配记录和1条方向性记录；同分区多篇文献合并后为79行，不把证据篇次当分组数。
- 最终真实产物经检查后原子替换唯一用户Excel。替换前校验中途22种版本的SHA未被用户修改，并在内部保留该版本备份。未覆盖用户自行编辑的版本。

### 科学复核与排除

主会话逐项核对研究者的分组、原文、正式来源及样本归属，实读相应方法、人数段落或表格。新查到的分组设计证据不等于论文补充GSM名单逐项一致。主要裁决如下。

- GSE7621的候选16/9与论文16/8不符；GSE14841只使用部分数据；GSE7753未取得17/30补充表；GSE12643来源为培养肌管而所引文献描述不一致。四条不导出。
- GSE5090、GSE5850在所引论文中只列初始质控，后排除主分析，不用初始人数表冒充最终方案证据。后续同篇复用亦排除GSE34526、GSE10946的lean子集和GSE48301的eEN子集。
- GSE15471仍仅方向性证据留内部，未将39/39的整体数量直接认证为论文最终样本清单。
- GSE7305补读PMID30106115，明确10/10；GSE4172新读GEO官方设计，确认B19相关8/4，与论文方法一致。两条在补证后才升级，不是仅更改状态。
- GSE34573只取GPL570的16/4表达芯片，排除44条SNP平台记录。GSE13601排除淋巴结；GSE30784排除17条异型增生；GSE8157只取治疗前10条病例和13条对照。人数与成员均按源字段展开，不据总数猜成员。
- GSE175453新增原始文献PMID34484194。4/5方案与既有二次论文合并为一行；另增加原文明确的CCI3/健康5方案。没有因RAP仅1例就编造三组直接比较。
- GSE232404为circRNA/mRNA、GSE242059为miRNA，分别为5/5。两者来自同一研究，不当成两个独立验证人群。
- GSE23558官方明确4条独立对照和1条混样；GSE51010源平台分布为病例48条GPL201、对照8条GPL570，官方病例与对照样本页分别复核了平台。两者都写入具体提醒，不因论文采用或批次校正就删除风险。
- 新核实的药物、非独立记录、异常对照及质控提醒只写对应行。例如GSE15573全部18例使用DMARDs；GSE1009每组3条来自2个肾脏。正常配对、纵向和多时间点不自动写备注。

普通Scholar先查；其后遇到人工验证即停Google和Labs，不换身份、不绕过验证。未取得新Scholar结果时沿原资料已知PMID及已取得的公开链接读PubMed、PMC和正式出版商，未冒称已完成Scholar查询。PMC8415415的403、Wiley安全验证、Elsevier空白及未读成功的补充PDF均留内部，未将访问失败写成文章不存在或已读全文。当前文章的撤稿通知与参考文献、相关论文中的撤稿条目分开判断。

### 本轮独立验证

验证环境为Windows 11、Python 3.14、openpyxl和Microsoft Excel 16.0。业务工具未改，主会话重新运行实际行为测试。

```text
py -3 -I -X utf8 -B -m unittest discover -s D:/sqtl/scheme-studio/tests -p test_geo_group_library.py
Ran 24 tests in 34.290s
OK
```

最终文件检查读取真实ZIP、SQLite和Excel，并核对全部原JSON不变、81条证据、成员归属、平台子集、排除条件、79行去重、纯文本PMID、真实来源、备注、原22种不丢失、无公式、单表五列、冻结筛选、保护文件及原子替换。首次检查误把表头也要求自动换行，定位为A1:E1后按“正文自动换行、表头32行高且内容完整”的实际要求纠正探针；失败发生在替换前，没有写用户文件。

最终原始输出摘要如下。不是原生Excel界面截图验收。

```json
{"reviewedGroups":79,"reviewedGse":74,"newGroupsSince10":69,"newGroupsSince22":57,"notesRows":14,"sourceZipUnchanged":true,"productionDatabaseUnchanged":true,"paperGsmListsMatched":false,"bytes":24324,"sha256":"7ba020e0ddc840dadba18e9f95362a43a6db6e6ba6a8a37a591dc14d982bf57c","artifactChecks":{"passed":41,"failed":0},"excelChecks":{"version":"16.0","passed":10,"failed":0,"nativeGuiScreenshot":false}}
```

实际检查命令如下，临时脚本验证结束后清理；逐项检查名和结果留在 `C:/Users/xiaozhan/AppData/Local/GEO-group-review/20261130-batch2/final-verification.json`。

```text
py -3 -I -X utf8 -B C:/Users/xiaozhan/AppData/Local/Temp/geo-review-final-check-20261130.py --work C:/Users/xiaozhan/AppData/Local/GEO-group-review/20261130-batch2 --archive C:/Users/xiaozhan/Downloads/4000+json.zip --user-file C:/Users/xiaozhan/Downloads/GEO分组优选库.xlsx --builder D:/sqtl/scheme-studio/scripts/build-geo-group-library.py
```

Excel以独立实例只读打开用户实际文件，逐格值与79行生成文件一致；关闭不保存，文件SHA不变。最终用户文件24324字节，SHA-256为 `7ba020e0ddc840dadba18e9f95362a43a6db6e6ba6a8a37a591dc14d982bf57c`。两份自建临时脚本在验证后删除。主会话所有已完成研究页均关闭，BrowserOS只保留方案台和布局预览；并行研究者的页面清理不计入主会话已核数字。

### 迟到回执定点复核

研究者在最终交付后补充建议GSE7305保守维持方向性依据。主会话随后实际读取原始论文PMID17640886、PMC1941489的Human Samples、RNA Extraction and Microarray Analysis及Statistical Analysis：明确为同一患者10份卵巢异位病灶与10份配对对照内膜，月经相位2例卵泡期、8例黄体期，使用配对t检验，并明确GSE7305。官方GEO确认20条记录及GPL570，但其Summary本身未写配对；配对依据是原始论文，不把GEO泛述扩大为配对证据。当前用户表没有将对照写成健康人，也未声称逐GSM或配对编号已对应。因此维持该行设计匹配结论，表格不回退、不新增行。补核证据在内部 `late-gse7305-review.json`；重新核对用户文件SHA不变，仍79种、74个GSE，7项未解决分组未混入。此处不把研究者未读成功的PMC冒称其已读。两张本次新开研究页保存证据后关闭。

这只是续批核证，不结清4240个GSE长期任务。未核部分、精确GSM论文对应、原生Excel截图、正式应用集成继续明确保留边界。无提交、推送、发布、服务重启、模型API调用或凭证读取。

---

# 首批10种历史记录（不代表当前交付）

历史测试：24项工具、25项产物、9项Excel读取分别通过。以下保留原批次证据和历史产物指纹，不将历史路径误称为最新唯一用户表。

## GEO分组优选库首批扩充验收

## 验收结论

2026-11-30在Windows 11、Python 3.14、openpyxl和Microsoft Excel 16.0环境中，独立建库与首批文件交付通过本阶段验收。全量原资料归档完成，长期逐组文献核证没有完成。独立库与正式方案台原库分开，没有提交、推送、发布或重启。

用户授权原话为“好的，丰富分组优选库，就用我给你的4000+数据集”。五列格式和备注精简沿用此前明确批准的口径。流程只用pstack，不用GOS。

## 来源副本及用户读取关系

| 副本 | 本轮用途与写入情况 |
| --- | --- |
| `C:/Users/xiaozhan/Downloads/4000+json.zip` | 原始资料，只读逐成员解析，不解压执行，运行前后指纹相同。 |
| `D:/sqtl/scheme-studio/data/dataset-preferred.sqlite`及WAL | 正式方案台原库，本轮不写入，运行前后指纹相同。 |
| `C:/Users/xiaozhan/Downloads/GEO分组核证资料_20261130/首批逐组文献证据.json` | 人工核读的来源、引文、成员、匹配程度与内部限制。不是模型自动认证。 |
| `C:/Users/xiaozhan/Downloads/GEO分组优选库_20261130/分组证据库.sqlite` | 本轮独立库，保留全量原记录、候选分区、别名、问题原因和10份人工证据。 |
| 同目录`已核文献分组.xlsx` | 用户审核首批10种分组的实际文件，只有一张表、五列。 |
| 同目录`离线待核候选.xlsx` | 用户查看3732种尚未匹配原文的可比较离线方案。PMID和原文均空白，不冒充文献认证。 |

用户此前批准的GSE167363备注精简样表保留不变。正常配对、不同时间点取样不自动写成重复样本异常。只有混样与已确认治疗背景两行有备注，其余8行为空白。

## 全量与首批数字

| 项目 | 实际数量 | 口径 |
| --- | ---: | --- |
| 来源GSE | 4240 | 每份来源与原ZIP对应JSON逐项相同。 |
| GSM记录 | 337349 | 不是独立患者数，也不是单细胞数。 |
| 原始方案 | 8480 | 每个GSE的两个离线分组字段。 |
| 按成员分区去重后候选 | 4241 | 相同成员分区合并，原始别名全部保留。 |
| 不足两组的候选 | 501 | 库内保留，不作为比较方案导出。 |
| 已核GSE | 9 | 每个至少有一种首批设计证据，不代表该GSE所有可能分组已核完。 |
| 已核分组 | 10 | 其中GSE167363有两种。 |
| 待核可比较候选 | 3732 | 已核同GSE同分区不再出现在待核表；不同分区仍保留。 |
| 坏来源隔离 | 0 | 不含正常不足成组或内部人工审核提示。 |
| 超长摘要等价别名替代 | 1 | GSE224127的509组、2188条记录完整保留。 |

4241种原候选中，3740种至少两组，501种不足两组。首批10种人工方案中8种匹配原候选分区，GSE167363两种为另外明确的文献方案。因此待核表为3740减8，即3732行，不能用3740减10计算。

## 首批科学证据

| GSE | 分组记录数 | PMID | 核证要点 |
| --- | --- | --- | --- |
| GSE167363 | 初始病例5与对照2；存活6、未存活4、对照2 | 42723823；40612938 | 两篇分别支持两种设计，第二种保留三组。记录数不冒充独立患者数。 |
| GSE100054 | 帕金森病10、对照9 | 30665415 | 使用二次论文自身编号，不将原始摘要35与23的整体人数贴给芯片子集。 |
| GSE100170 | 胃癌5、配对非癌5 | 28831102 | circRNA芯片筛选与另外50对验证组织分开。 |
| GSE100684 | KS病灶4、配对非病灶4 | 29352292 | 备注说明4名供体HIV阳性及ART疗程，不断言治疗已造成组间混杂。 |
| GSE100926 | 膀胱癌3、配对邻近组织3 | 29355840 | 2022勘误修正Figure 9B和9C图像，没有改写本次3对微阵列设计。 |
| GSE101193 | RA混样3、健康对照混样3 | 29140972 | 论文和GEO明确混样设计。备注禁止将3条混样记录解释成3名独立受试者。具体池内供体名单未核清。 |
| GSE101727 | POAG10、白内障对照10 | 34926471 | 二次论文Table 1支持10与10，官方GEO确认白内障对照，不写成完全健康人。 |
| GSE102128 | 患病同胞来源NPC3、未患病同胞来源NPC3 | 29396410 | 比较CZS供体状态，基础RNA-seq不是体外病毒感染组对未感染组。 |
| GSE102215 | APS9、健康对照9 | 28931754 | 人外周血中性粒细胞，RNA-seq。 |

GSE100054、100170、100926、101193、101727的核后类型改为微阵列，原始JSON没有改写。GSE101193由初读的同方向证据升级为混样3对3设计匹配前，主会话进一步读了原文Results和Data Availability，以及官方GEO。

10种分组全部保留`membersMatched: false`。成员属于对应GSE且组内、跨组不重复已经检查，但没有逐项对应论文补充名单。两者不是同一项核证。

普通Google Scholar先查8个新GSE，未覆盖组才用英文Scholar Labs补查。原始PMID、二次论文PMID、DOI与实际引用来源分别核对。正文、方法、表格和相关勘误按分组需要阅读，未声称完整阅读每篇的全部补充材料或穷尽检索。登录沿用BrowserOS，不读取、保存或导出凭证，有用页面保留。

## 独立验证

主会话亲读ZIP路径与大小限制、证据成员归属、HTTPS域名白名单、公式文本处理、证据保留和替换回滚代码。编码者只用合成资料，真实全量由主会话执行。

最终工位行为回归命令如下。主树三文件以SHA逐项接收，与已测工位相同。

```text
py -3 -I -B -m unittest discover -s D:/sqtl/.claude/worktrees/agent-af563f7a1d6193cbf/scheme-studio/tests -p test_geo_group_library.py
Ran 24 tests in 25.084s
OK
```

真实首次全量执行使用下列入口，最终退出0。

```text
py -3 -I -B D:/sqtl/scheme-studio/scripts/build-geo-group-library.py --archive C:/Users/xiaozhan/Downloads/4000+json.zip --output-dir C:/Users/xiaozhan/Downloads/GEO分组优选库_20261130 --evidence-json C:/Users/xiaozhan/Downloads/GEO分组核证资料_20261130/首批逐组文献证据.json
```

独立产物检查使用临时验证脚本，逐条读取原ZIP和SQLite，并读取两份Excel。原始收尾输出如下。

```json
{"passed":25,"failed":0,"gse":4240,"gsm":337349,"deduplicated_candidates":4241,"insufficient":501,"reviewed_gse":9,"reviewed_groups":10,"candidate_rows":3732,"pending_partitions":3732}
```

检查包括来源JSON逐项相同、分区去重、别名、成员归属、10份证据原样保存、五列表头、单表、冻结与筛选、PMID链接、原文和来源、5种芯片类型更正、备注空白、超长509组完整导出、无公式及报告指纹。

Microsoft Excel 16.0使用独立应用实例只读打开两份表，关闭时不保存。原始收尾输出如下。

```json
{"excel_version":"16.0","passed":9,"failed":0,"native_gui_screenshot":false}
```

9项包括每表只读与单表、真实行列数、五列表头、文献与备注或待核空白，以及打开前后两份Excel指纹不变。这是实际Excel读取，不是原生界面截图验收。

真实幂等复跑省略`--evidence-json`。退出0，SQLite字节指纹完全相同，两份Excel全部单元格值相同，9个GSE和10种已核分组均保留，待核仍3732。Excel容器时间属性变化导致文件SHA改变，最终指纹以本记录下表和最终报告为准。

## 回退与审查记录

首次派单因工位停在上游基线及技能契约缺项退回，0改动。后续在干净隔离工位切到本地主树`0895144177dd3c2ccf56b657db4ebfb51113b3b9`，没有重置主树。

实现共三轮续修。先解决多文献重复行、异常替换回滚和行为测试。再解决候选测序字段取错与默认行高裁切。真实全量首次运行因GSE224127摘要42854字符超过32767而失败，未替换任何正式产物。最终只从相同成员分区选择原始短别名，不截断、不换成员、不丢来源，同时排除待核表中的已核同分区。

只读审查者利用此前论文核读记录审查GSE100170、100926、101193、102215，四条设计匹配站住，未发现确证引用失真。审查者没有独立重核RA两句逐字原文和100926勘误，本次结论保留这两个审查边界。主会话已直接读取相关Results、Data Availability和勘误，不将主会话补证冒称审查者独立确认。

候选内部的人工审核、类型冲突不自动写用户备注。备注空白不表示已经全面排除所有用药或混样风险。断电、强杀和并发运行下不保证整套产物事务一致，未测试这些场景；普通替换异常回滚已有行为测试。

## 最终交付指纹

| 文件 | 字节 | SHA-256 |
| --- | ---: | --- |
| `分组证据库.sqlite` | 280895488 | `5cf94bb3d31753fd71952a0bf86540bc928e091821c83fb44eb9950e8e92439c` |
| `已核文献分组.xlsx` | 9713 | `6b669c7b40a4ddd10394b967490417cdc22d75266bb18cee4417e82c76bcaa6b` |
| `离线待核候选.xlsx` | 502637 | `f0337a8638d73c3e00041daa3b02fa9b912fb4dd6f335d522db430c8bf08fd76` |
| `报告.json` | 1055 | `bbfcb26010aba557d5b70e7275bd8ccc79beae6956435abbe0a39c110827a50b` |
| `首批逐组文献证据.json` | 18536 | `daa885cb5e8db4d3af1037824a8e56025f4f3de31f6ed8e35b540f29295e5541` |

原ZIP前后SHA为`8304b53fd4cb8be037c30ec532f38790c7a397383fea9590df7e68454afe06ed`。原SQLite前后SHA为`67cd59574c05fb436eb78fecdb049ee9ca04882137c1e043d28fed22e2d28b60`，WAL为`6a0c51ef60e7d6a83bb12dac01bc98d7ffed3079a033e3d2213344592dfdc966`。原备注精简样表前后SHA为`01f1b8dc4e4be9bc4c5b0da6dae4ce2489be22b1e51a679e85da0b90dfb34ff0`。

## 仓库文件清单

- `scheme-studio/scripts/build-geo-group-library.py`，SHA `a13a49b83c64e8282a4c1488e7715462d9e99fc33c88d429e973fdd2d26c48de`。
- `scheme-studio/tests/test_geo_group_library.py`，SHA `9b356b901fe7f0b4afe2f6da0b8845184369f6e73576f26ceb274ffd9f737a94`。
- `scheme-studio/scripts/geo-group-library-README.md`，SHA `394c97533030bf17c1a15b5dcbbeecade1758c4e26860edcdf4335701bf60eff`。
- `architect/specs/geo-group-library-batch-plan-20261130.md`。
- `architect/tasks/GEO-GROUP-LIBRARY-BUILD-20261130.md`。
- `architect/codemap.md`，只更新本功能登记，保留原有其他任务改动。
- `architect/audits/GEO-GROUP-LIBRARY-ACCEPTANCE-20261130.md`。

临时验收脚本在本轮验证完成后删除，不加入仓库。可重复执行的正式建库工具、24项行为测试和人工证据输入保留。全量核证待办在原任务卡中登记，不以本批交付结清全库科研核验。
