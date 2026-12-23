# AI 数据集调研验收

## 目标

保留疾病与测序类型的联合条件。根据调研表自动拼装数据集描述。归类选项来自当前表单的全部数据集位置，并精确回填。

## 最终判定

本任务的相关回归和实际用户路径通过。主会话独立复跑四组测试，138 项通过、0 项失败、0 项跳过。BrowserOS 通过真实界面完成检索、选择目标、回填和生成方案，并检查实际输出文件。

不是全仓测试通过声明。扩展检查遇到一项与本次无关的既有台账固定数量断言失败，见下文。

## 环境与来源

- 环境为 Windows 11、Node v24.14.1、本机 BrowserOS、http://127.0.0.1:8143/。
- 最终服务 PID 为 60404。最终资源版本为 `v20261171`。实际界面链路在 `v20261170` 验证。之后仅删除两处注释并升级资源版本，未改变业务逻辑；主会话再次复跑138项测试并核对最终服务。
- `scheme-studio/serve.mjs` 启动加载 `assets/scheme/manifest.json` 和 `assets/GEO/curated-library.jsonl`。
- GEO 全量索引默认读取 `D:/claude/taolu/assets/GEO/geo-datasets.jsonl`。本任务不修改索引、精选数据、DOCX 模板或模板清单。
- `/api/manifest` 是表单实际读取的数据。`/api/template-file` 是预览实际读取的 DOCX。浏览器静态文件由服务注入统一版本参数。
- 最终独立比较确认 API 清单与磁盘全部 54 条记录完全一致，首页加载当前版本脚本。证据为 `scheme-studio/work/dataset-research-20261130/main-live-source-check.json`。

## 根因与修改

旧 8143 服务进程注入 `v20261155`，却从磁盘读取已更新的前端脚本和 DOCX。启动时缓存的旧模板清单仍包含手工元信息子字段，且没有单细胞目标。磁盘清单和 DOCX 已经正确，不能再往这些正确副本补字段。服务同步后，表单与预览使用同一版数据。

源码另有独立缺陷。组块推导的 bulk 覆盖用户明确输入的单细胞类型。类型词被独立当成疾病查询词，合并后可能混入其他疾病。类型过滤发生在候选限量之后，前面的普通转录组会占满名额。修正后独立保存 `diseaseTerms` 和 `sampleType`，精选与全量在取满名额之前同时执行疾病与类型过滤。后续补词和降级检索保留疾病条件。未知和空间类型不冒充普通转录组。

原弹窗只使用模板第一个数据集块。修正后从全部实际表单块生成 `{ key, label, sampleType }` 目标集合。选择保存实际组键。回填仅更新选中的组，保留其他组内容。缓存键包含模板标识和完整目标签名。切换模板后的旧弹窗不能回填。

数据行使用 `GSE编号（物种，组织，分组，测序类型 / 测序技术）`。信息来自选中结果，不编造缺失值。删除整条内部数据集说明，去掉名称中的“整行拼装”，修正双疾病默认疾病1的过时提示。最终页面不再要求逐项手填物种、组织、分组或测序类型。

## 测试证据

### 失败在先

编码者先增加配额前联合过滤回归。原始输出存于 `scheme-studio/work/dataset-research-20261130/red-before.txt`。

```text
✖ 调研约束在配额前过滤类型且排除无关疾病
ℹ tests 1
ℹ pass 0
ℹ fail 1
actual: [ 'GSE0' ]
expected: [ 'GSE999' ]
```

该输入在匹配的单细胞记录之前放置 25 条普通转录组。原实现错误返回前面的普通转录组记录。另有具体药物字段不能充当疾病锚点的失败回归，原始记录为 `red-worker-drug.txt`。不声称该测试能判断所有药名。

### 主会话独立复跑

```text
node --test scheme-studio/tests/geo-survey.spec.mjs scheme-studio/tests/dataset-slot.spec.mjs scheme-studio/tests/dataset-rows.spec.mjs scheme-studio/tests/studio.spec.mjs
ℹ tests 138
ℹ suites 0
ℹ pass 138
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

原始输出为 `scheme-studio/work/dataset-research-20261130/main-final-green.txt`。新增覆盖疾病与类型联合过滤、前置配额、精选与全量、降级与多轮、错误补词、明确药物字段、空间类型、归类目标、元信息与实际模板输出。原有显示名称预期随用户要求同步修改，不放宽功能断言。

扩展检查的原始输出为 `main-tests-1.txt`，162 项中 161 通过、1 失败。失败是 `companion-tags.spec.mjs:203` 固定要求台账 207 行，而本地现有台账为 237 行。该测试和台账加载实现不在本任务修改范围内。未改台账或把预期直接改成 237 来掩盖问题。

主会话第一次最终四组复跑为 138 项中 135 通过、3 失败，记录在 `main-final-tests.txt`。三项均锁定已被用户要求删除的“整行拼装”名称。更新这三处显示名称预期后重新运行，取得上面的 138/138 结果。保留失败原文，不将早期结果冒充最终状态。

## BrowserOS 实际操作

以下均由真实点击、填写与当前服务返回完成，没有替换网络响应或注入测试结果。

| 场景 | 实际操作与结果 | 证据 |
| --- | --- | --- |
| 混合组学检索单细胞 | 输入“脓毒症 单细胞”，30 条候选的测序类型均为单细胞转录组，非单细胞为 0。首条为 GSE167363。意图与样本类型分开展示 | 本会话 BrowserOS 页面4读回；最终纯单细胞检索截图 `screenshots/after-singlecell-v170.jpg`；中间版本截图另有明确命名，不冒充最终版本 |
| 只填单细胞位置 | 将 GSE167363 归到单细胞数据集。完整物种、组织、分组和测序技术自动填入。训练集和验证集仍为空 | BrowserOS 页面4输入框读回 |
| 普通转录组与目标隔离 | 改查“脓毒症 普通转录组”，返回30条转录组。GSE13904归训练，GSE26440归验证，已有GSE167363单细胞行不变 | `screenshots/after-form-and-generated.jpg` |
| 双疾病 | 当前表单的疾病1训练、疾病1验证、疾病2训练、疾病2验证四个目标均出现在归类列。选疾病2训练后，仅该框填入GSE76293，另外三框为空 | `screenshots/after-dual-disease-targets.jpg` 与页面5输入框读回 |
| 单细胞单目标与切换模板 | 将测试页从双疾病切换为4+单细胞标靶通讯。归类只显示该模板现有的“数据集”和“不用”，不残留四个双疾病目标。选GSE167363后准确回填唯一数据集框 | `screenshots/after-singlecell-v170.jpg` 与页面5输入框读回 |
| 生成与展示 | 混合组学表单达到必填5/5，点击生成。右侧真实文档分别显示训练、验证、单细胞完整内容，数据集占位符已消失 | `screenshots/after-form-and-generated.jpg` |

截图相对 `D:/sqtl/scheme-studio/work/dataset-research-20261130/`。临时测试页5已关闭。页面4保留已填好且已生成的混合组学方案供用户查看。

## 实际文件与下载副本

生成文件为 `D:/sqtl/scheme-studio/output/4+多组学+AI预测靶点-20261130020131.docx`。文件 18264 字节，SHA-256 为 `98350a43ee754552e54322449f5283bda60a1b0de99beca46c3bd0056424e1be`。

主会话读取这个真实文件并解包正文，同时读取页面下载链接的字节，确认二者一致。三个目标按训练、验证、单细胞顺序包含 GSE13904、GSE26440、GSE167363。物种、组织、分组、芯片与高通量测序信息存在。数据集占位符为 0。原始结果为 `scheme-studio/work/dataset-research-20261130/main-docx-check.json`。

## 本任务改动文件

相对任务开始时的脏文件快照，而非仓库 HEAD 统计。没有提交、推送或恢复其他任务的改动。

- `scheme-studio/app.js`。
- `scheme-studio/geo-search.mjs`。
- `scheme-studio/geo-survey.mjs`。
- `scheme-studio/serve.mjs`，仅资源版本。
- `scheme-studio/README.md`，数据集行为说明。
- `scheme-studio/tests/geo-survey.spec.mjs`。
- `scheme-studio/tests/dataset-slot.spec.mjs`。
- `scheme-studio/tests/studio.spec.mjs`，新显示名称预期。

任务文档为本文件及 `architect/specs/ai-dataset-research-20261130.md`。原始快照位于 `.audit/dataset-research-20261130-before/`。过程记录为 `.audit/dataset-research-20261130.tsv`。运行日志、截图和测试产物保留在 `scheme-studio/work/dataset-research-20261130/`，不作业务源码提交。

## 亲读与未验证边界

主会话亲读了检索过滤、疾病条件、目标键映射与回填的本任务差异。未改变权限、密钥、付费或对外发布逻辑。

首轮模型输出的疾病同义词仍依赖其语义理解。若模型把无关疾病本身误写进 `diseaseTerms`，系统无法靠字符串判定所有医学同义关系。仅有具体药名而无疾病或药物字段的自由短句也存在歧义。没有为此新增药物词典或第二模型。完整明确的疾病与类型条件在本次路径和回归中通过，不声称所有自由文本都不会误解。

没有逐一真实点击全部54个模板。覆盖了混合组学、双疾病、单目标单细胞三个实际模板，并执行了现有全清单字段测试。真实GEO原始记录的医学准确性不是本次数据清洗范围。没有执行全仓构建、全仓测试或跨设备验证。

没有提交、推送、创建PR或外部发布。用户只授权了本地开发和验证。

## 原则与复核

Fix Root Causes 决定追踪联合约束和旧快照，而不是只改意图文字。Experience First 决定删除内部说明和重复填写。Test Behavior, Not Implementation 决定验证返回结果、真实组键回填和生成文档。Prove It Works 决定以BrowserOS实际页面、磁盘文件和下载副本共同验收。

本次没有执行过程日志的跨厂商复核，不声称该项通过。注释专项复核由 `pstack:comment-sicko` 完成，只读检查本任务前端差异，没有修改文件。其会话记录的模型标记为 `gpt-6.1-terra`，不据此进一步断言服务商身份。其报告建议删除两处注释，主会话采纳并删除，无恢复、无复核重跑、无新增约束编码。第一处原说明误挂在新增目标枚举函数之前，第二处重复叙述布局。没有借注释复核修改应用逻辑。已有架构选择维持统一目标集合，未扩大为旧接口清理。

清理后升级资源版本至v20261171并重启。最终测试原文为 `scheme-studio/work/dataset-research-20261130/main-release171-tests.txt`，仍为138通过、0失败、0跳过。最终来源核对为 `scheme-studio/work/dataset-research-20261130/main-release171-source-check.json`。BrowserOS截图与生成文件在v20261170采集，v20261171仅清理上述注释，不冒充又做了一轮真实模型调用。

主会话核对了本会话原始记录中的测试执行、清单比较、真实文件检查及下载一致性。过程记录中的前三条阶段时间为手工填入，已在追加更正中说明，不能当作精确计时证据。原始记录位于 `C:/Users/xiaozhan/.claude/projects/D--sqtl/d4ee6920-cba0-4188-8afc-ab6353eb18a0.jsonl`。
