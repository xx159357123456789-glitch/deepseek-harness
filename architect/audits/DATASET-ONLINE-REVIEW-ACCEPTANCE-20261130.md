# 数据集在线复核与最终分组闭环验收

## 判定

补充验收通过。主会话最终独立执行10组198项相关测试，198通过、0失败、0取消、0跳过，exit 0。此前196项和刷新后历史复用没有覆盖“同一GSE已回填后再次修改并确认”，迟到回执到达后已收回该子路径完成结论、亲读并在真实BrowserOS复现修前5改4仍5，随后返修。新版已在同一页面真实验证4改3，再在组名、人数和显示文本不变的情况下更换成员；最终DOCX、真实下载和优选库均采用最后确认结果。该漏项现已关闭，没有用先前阶段绿替代补验。

运行环境为Windows 11、Node 24.14.1、本机8143、最新页面资源v20261176。用户原有页面8未刷新或关闭；新版验收页面10保持打开并置前。原ZIP不变。未提交、推送或外部发布。

用户授权来自已展示完整需求后的“sqtl的思考强度选low，继续执行吧”。当前会话思考强度没有通过工具直接切换，不冒称已切换，也未修改应用模型提供方、参数或凭证。

## 数据与资源供应链

| 层级 | 来源与副本 | 界面实际读取 |
| --- | --- | --- |
| 原始离线表 | `D:/claude/GEOAI/20260507已分析.xlsx`；另有698条GSE行的小样本表，版本不同，不互相覆盖 | 不直接显示；派生索引参与粗筛 |
| 全量与精选粗筛 | `D:/claude/taolu/assets/GEO/geo-datasets.jsonl`，146258条；`D:/sqtl/assets/GEO/curated-library.jsonl`，3250条 | `/api/geo-survey`共同过滤疾病、类型、临床、预后和组织；离线登记不等于真实性认证 |
| 优选原始资料 | `C:/Users/xiaozhan/Downloads/4000+json.zip`，保持不动 | 不执行归档代码 |
| 本机基础库 | `D:/sqtl/scheme-studio/data/dataset-preferred.sqlite`，4240个GSE、337349条GSM、8480套离线分组 | 选中GSE后读取，不冒充文献证实 |
| 在线证据 | GEO系列self与样本gsm两份SOFT brief；PubMed/PMC文献 | SQLite保存核验快照；STEP 2二级窗读取该快照，外部文字按文本显示 |
| 最终分组 | 页面确认成员、服务端核验快照、实际DOCX和SQLite采用历史 | 生成前验证目标、成员和表单；成功落盘后才保存采用。生成标识同时出现在文件名和采用记录中 |
| 资源副本 | 原主树快照、隔离工位、接收后的主树、8143与版本化浏览器模块 | 按SHA逐文件接收，不合并整个脏工位。主树16个集成接收文件有最终指纹清单；首页及新增模块均200，实际页面显示最终流程 |

数据库及WAL、SHM在本机git exclude排除，不提交。基础资料、核验快照和用户采用历史分开；重复导入不清空采用历史。两次在线成功结果都保留部分核验状态，不因已有离线资料或用户采用而改成完全核验。

## 精确证据

### 离线建库

主会话7项库测试通过，并在主树重新运行完整导入，不直接信任工位数据库。

- ZIP共4243成员，其中4240个JSON。
- 4240有效、0无效、0重复、0隔离。
- 4240唯一GSE，337349条GSM样本记录，8480套离线分组。
- 初始SQLite quick_check为ok。

这些不是337349个独立生物学样本或4240个数据集的科学认证。详情见同目录 `PREFERRED-DATASET-LIBRARY-20261130.md`。

### 最终独立回归

主会话在 `D:/sqtl` 执行：

```text
node --test --test-concurrency=1 --test-timeout=15000 scheme-studio/tests/geo-survey.spec.mjs scheme-studio/tests/survey-constraints.spec.mjs scheme-studio/tests/dataset-review-ui.spec.mjs scheme-studio/tests/dataset-review-route.spec.mjs scheme-studio/tests/dataset-verify.spec.mjs scheme-studio/tests/dataset-library.spec.mjs scheme-studio/tests/dataset-slot.spec.mjs scheme-studio/tests/dataset-rows.spec.mjs scheme-studio/tests/studio.spec.mjs scheme-studio/tests/cache-headers.spec.mjs
```

最终原文：

```text
ℹ tests 198
ℹ suites 0
ℹ pass 198
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 5240.0632
```

日志 `D:/sqtl/scheme-studio/work/dataset-online-review-20261130/main-reconfirm-198-tests.txt`。此前141基线、17项模块及181/187/191/194/195/196阶段结果不与最终198相加。编码者早期10组并发运行超过120秒，原因未确定；未将串行通过谎称为并发超时根因已解决。全仓检查未执行，不称全仓通过。

### 真实BrowserOS与产物

使用模板“4+单细胞标靶通讯”，疾病“脓毒症”，表型“炎症反应”，需求“脓毒症 单细胞”。首次调研30条结果，取消复核、关闭粗选再重开后仍恢复1条勾选；服务日志粗调研请求仍为1次。刷新页面后的新调研另计，不承诺跨刷新缓存。

GSE167363在线获取12/12条GSM，组织字段Blood/blood、物种Homo sapiens、单细胞测序及逐样本临床证据显示在二级窗。复核读到5个明确同donor的T0/T6配对风险和系列within-subject/repeated measures设计，未把12条GSM称为12名独立患者。

每次真实复核呈现5篇文献候选，其中PMID42857286有可核对使用引文：

> We analyzed single-cell transcriptomic profiles of peripheral blood mononuclear cells (PBMCs) from patients with early sepsis and healthy controls in the GSE167363 dataset to define myeloid subsets associated with clinical outcomes.

该项显示为复用文献、已确认使用。其他候选保守显示仅提及或未确认使用。没有核清具体组人数，不推荐，不编造分组文献背书。在线预后证据不足仍显示未知。

主会话展开真实样本注释，选择自行建组并添加第二组，排除五个T6样本。验收标签明确带“验收用”，不是冒充用户正式研究批准：

| 最终组 | 成员 |
| --- | --- |
| 验收用-脓毒症T0，5条 | GSM5102902、GSM5102904、GSM5511351、GSM5511353、GSM5511355 |
| 验收用-健康对照，2条 | GSM5102900、GSM5102901 |

确认风险后实际回填、生成及下载。页面刷新后再次选择GSE167363，历史分组可选且成员仍为5和2，选择历史并再次生成。最后部署防覆盖修复后第三次真实生成成功。该阶段数据库保留3条验收采用记录；每条都是上述明确标注的测试分组，不是额外的科学认证。保留最初失败核验记录，没有清理美化历史。

上一阶段5/2示例文件：

- 用户下载 `C:/Users/xiaozhan/Downloads/验收-最终版分组闭环-20261130.docx`。
- 服务端 `D:/sqtl/scheme-studio/output/4+单细胞标靶通讯-20261130043655-678e5610-c981-406a-87f4-78ebe3a0fef0.docx`。
- 大小16368字节，两处SHA256均为 `1da43ae37d34f80bbcc944c38fa2dccfe9d566f24680caab1f7db280cd4a38a8`。
- DOCX真实正文含最终5与2条GSM分组，物种、组织、测序类型和技术自动回填，未展开全部GSM成正文长清单。
- 文件名中的生成ID与第三条采用记录相同，之前生成文件的指纹保持不变。

## 同页重新确认的最终补验

补验任务 `D:/sqtl/architect/tasks/DATASET-RECONFIRM-20261130.md` 已完成。最新v20261176中，主会话真实BrowserOS先回填4条病例样本与2条对照，再重新确认3条病例样本，表单立即从4变3。随后再次进入同一GSE，将病例组的GSM5511351替换为GSM5511353，保持组名、人数和回填文本完全相同。没有清空旧行、刷新页面或绕过正常按钮。

最终病例组为GSM5102902、GSM5102904、GSM5511353；对照组仍为GSM5102900、GSM5102901。正常生成成功，DOCX仅有1次GSE167363，没有重复行。库中仅新增1条采用记录，确实包含GSM5511353而不含已换出的GSM5511351；前三条5/2验收记录保持不变。当前累计4条明确标为“验收用”的采用记录。

最新文件：

- 下载 `C:/Users/xiaozhan/Downloads/验收-同页重确认最终分组-20261130.docx`。
- 服务端 `D:/sqtl/scheme-studio/output/4+单细胞标靶通讯-20261130044926-935bee47-c2e0-40da-9a17-d91e2b73a9ad.docx`。
- 大小16374字节，下载与服务端SHA256均为 `9321649790aabb87f13b078e60cf57ec3e5e0eab8bc2c4d02785e0488dc6fffd`。
- 同一页面内三次选取确认，粗调研请求仍为1；核验快照在此次循环中没有重复新增。关闭重开结果缓存未被回填替换逻辑破坏。

证据为 `main-reconfirm-final-docx-members.json`、`main-reconfirm-close-check.json`、`main-reconfirm-live-source.json`、`browseros-reconfirm-same-count-swap.jpg` 和 `browseros-reconfirm-final-docx.jpg`，均在下述证据目录。修前红为 `main-reconfirm-before-fix.json` 与 `browseros-reconfirm-before-fix.jpg`。

## 发现并关闭的缺口

1. 否定或不限条件误筛。粗筛与二级警示共享语义，覆盖“不要求预后”“预后信息不限”“不需要临床信息”及正反混合。
2. 历史分组原先只能看。现在按当前GSM核对后可选，失效明确标记；自建、增删组和原始样本对照可用。
3. 客户端合成历史候选与服务端快照不一致。保存成功后仅使该GSE核验缓存失效，由服务端重新返回真实历史；不失效粗调研结果。
4. GEO all即使brief仍夹带平台大表。真实页面曾报响应过大，未冒称成功。主会话限量探针比较self4634字节、gsm56784字节后改为两请求，保留16MiB上限并校验所属系列，不以调大上限掩盖问题。
5. Blood/blood大小写差异误造组织分组。分组值折叠空白并大小写无关合并，保留原展示名；最终真实复核不再出现tissue伪组，真实疾病状态三组仍保留。
6. 父窗关闭、模板切换与迟到结果。不得重新弹子窗或回填到旧目标，成员非法或重复由服务端拒绝。
7. 生成失败不入库、保存失败明确反馈，测试覆盖失配文本、非法目标、并发限制和请求体限制。
8. 独立只读审查发现同模板同秒产物覆盖。隔离冻结时间先复现1项失败；修后唯一生成ID、wx禁止覆盖，并与采用记录共用ID。主会话亲读危险差异，最终196项及第三次真实生成验证通过。

9. 迟到独立回执发现同GSE重确认被旧行挡住。原处理器跳过分支由主会话亲读和真实页面复出，已改为精确目标/GSE替换行与采用状态；同名同数换成员仍更新，旧状态去重，手改行明确保护。新增实际确认按钮处理器行为回归，主会话最终198项和真实同页4→3、3→3换成员及生成入库通过。

## 独立审查及原则

有效的独立只读审查共发现产物覆盖与重确认丢弃两项，现均关闭。具名回执曾延迟送达，首次报告时没有将未收到的回执计为通过；收到后补记其5文件0注释的限定事实，并立即重开重确认验收。修后另一次新独立只读复核结论为指定处理器与两条测试0个可验证缺陷，未运行测试、未操作浏览器，不代替主会话真实补验。没有可用的跨厂商模型审阅，未冒称完成。

Fix Root Causes决定按实际平台大表根因分流官方响应，而非加大下载上限。Model the Domain决定离线资料、证据、风险、用户采用分开。Test Behavior, Not Implementation决定验证真实组成员、DOCX、下载和数据库，而非只检查按钮或组件。Prove It Works决定以BrowserOS真实页面、截图和实际产物作为完成依据。

## 改动清单

以下19个产品文件，完整路径均以 `D:/sqtl/` 为前缀：

```text
scheme-studio/app.js
scheme-studio/serve.mjs
scheme-studio/styles.css
scheme-studio/README.md
scheme-studio/geo-search.mjs
scheme-studio/geo-survey.mjs
scheme-studio/geo-curated.mjs
scheme-studio/dataset-review-ui.js
scheme-studio/survey-constraints.mjs
scheme-studio/dataset-verify.mjs
scheme-studio/dataset-library.mjs
scheme-studio/scripts/import-dataset-preferred.mjs
scheme-studio/tests/geo-survey.spec.mjs
scheme-studio/tests/dataset-review-ui.spec.mjs
scheme-studio/tests/dataset-review-route.spec.mjs
scheme-studio/tests/survey-constraints.spec.mjs
scheme-studio/tests/dataset-verify.spec.mjs
scheme-studio/tests/dataset-library.spec.mjs
scheme-studio/tests/dataset-rows.spec.mjs
```

本功能文档为 `architect/specs/dataset-online-review-and-preferred-plan-20261130.md`、`architect/audits/PREFERRED-DATASET-LIBRARY-20261130.md`、本验收报告及 `architect/codemap.md`。本机 `.git/info/exclude` 添加数据库忽略规则。运行数据库与证据目录不作为源码提交。此前预后调查及已替代窄计划不冒称本轮新增实现。

## 证据目录与截图

`D:/sqtl/scheme-studio/work/dataset-online-review-20261130/`：

- `main-reconfirm-198-tests.txt`，补验后最终独立测试198项。
- `main-final-196-tests.txt`，上一阶段独立测试196项。
- `main-reconfirm-before-fix.json`、`browseros-reconfirm-before-fix.jpg`，同页重新确认的修前红。
- `main-reconfirm-final-docx-members.json`、`main-reconfirm-close-check.json`、`main-reconfirm-live-source.json`。
- `browseros-reconfirm-same-count-swap.jpg`、`browseros-reconfirm-final-docx.jpg`，最后成员与生成界面。
- `main-release-files.json`，精确接收指纹。
- `main-final-source-check.json`，运行资源及文件一致性。
- `main-preferred-import.json`、`main-preferred-readback.json`、`main-preferred-integrity.json`。
- `main-first-ui-review.json`、`browseros-review-before-fix.jpg`，真实失败与采用0条。
- `main-ui-cache-reopen.json`，同条件关闭重开仍1次粗调研。
- `main-ui-docx-adoption.json`、`main-ui-download-match.json`。
- `main-ui-history-regeneration.json`，刷新后历史选择和再次生成。
- `main-final-unique-generation.json`，最终文件、真实下载、生成ID、成员和旧文件未改。
- `browseros-official-GSE167363.jpg`，官方原文。
- `browseros-literature-evidence.jpg`，真实复用文献引文。
- `browseros-quality-risks.jpg`，重复取样风险和此前采用。
- `browseros-final-group-edit.jpg`、`browseros-history-reuse.jpg`。
- `browseros-generated-docx.jpg`、`browseros-final-generated-docx.jpg`，真实生成界面。

原主树快照 `D:/sqtl/.audit/dataset-online-review-20261130-before/`；唯一决策日志 `D:/sqtl/.audit/dataset-online-review-20261130.tsv`。BrowserOS截图接口虽提示输出索引写入异常，实际图像已返回，主会话已目视并按文件路径复制存档；没有把未获得的图片当证据。

## 未验证边界

- 未逐一在线核验4240个GSE；离线登记仍可能错误。
- 实际在线全流程只覆盖GSE167363；GSE31210治疗/预后排除及GSE13904时间矛盾有样本级回归，不冒称两者均完成新版BrowserOS全流程。
- 真实例中没有充分分组人数文献证据，未展示真实推荐成功案例。推荐正反路径由注入原文与模型结果测试覆盖；这不等于全部论文都能找到或可读。
- 结构化阅读、公开网络或保存失败仍可能发生，界面保守提示。已有文献采用不等于风险消失。
- 未做全仓回归、跨平台、云端部署、多人同时操作压力测试或全部大数据集性能测试。早期并发测试超时原因仍未确定。
- 本机优选库有明确“验收用”的4条采用记录，不能当成用户正式研究批准。
- 页面结果缓存不跨刷新持久化；采用历史在SQLite持久化，已通过刷新后真实复用验证。
