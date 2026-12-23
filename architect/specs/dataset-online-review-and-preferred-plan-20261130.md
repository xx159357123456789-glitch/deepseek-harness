# 数据集粗检索、在线复核和优选库实施计划

## 目标与授权

实现已向用户展示的完整流程：按表头粗筛候选 → 用户选取 → 在线核对校正 → STEP 2二级弹窗展示文献、分组和质量风险 → 用户确认或调整 → 回填与生成 → 最终采用分组进入优选库。

用户先要求复述，主会话已展示上述流程及七项范围。用户随后原话“sqtl的思考强度选low，继续执行吧”授权继续执行这些已展示范围。此文将获批流程落盘，不冒充已实现或已验收。此前只修预后的窄计划被本计划取代。保留无提交、无推送、无外部发布边界。公开GEO和PubMed检索仅在用户选取或有限验收时执行，不对整个压缩包进行批量联网核验。

当前会话未提供可修改运行中思考强度的工具；项目设置文件不存在。已告知用户可用会话内 `/effort low` 选择，不擅自修改全局或应用模型参数。

## 已确认输入

- 用户提供 `C:/Users/xiaozhan/Downloads/4000+json.zip`，11784171字节。
- 只读列目录共4243个成员，其中4240个JSON，总解压字节304926958。仅证明成员计数，不代表4240个有效独立数据集。
- 示例含 `gse_id`、系列标题、原文PMID、被引PMID、平台、选取时间和逐GSM样本 `group_info`。
- 样本含原始特征，以及 `group**`、`group_ab**`、临床与生存T/F标记。它们是离线来源，不自动成为在线确认结论。
- 示例存在“bulk RNA-seq”与“Expression profiling by array”并存，故核验必须能校正测序技术，不照搬离线标签。
- GSE31210样本有辅助治疗或不完全切除的预后排除标记，GSE13904有不同时间取样信息。这是本轮质量风险的实际素材，不是预先判定数据集不可用。

## 执行顺序和分工

- [x] 阻塞前置。固定接口、留原始快照、核对压缩包输入安全和既有回归基线。主会话基线141通过，快照在 `.audit/dataset-online-review-20261130-before/`。
- [x] 独立工作流A。额外隔离编码会话建立优选库、导入器、样本级分组、持久化API和自己的测试。主会话7项通过、全ZIP重新导入和SQLite读回通过，未全库联网。
- [x] 独立工作流B。另一隔离编码会话实现在线GEO/PubMed证据和质量评估模块及其测试，不改表单或数据库模块。主会话最终17项通过，模块已接收。
- [x] 共享可变状态。两个工作流各用独立worktree，修改文件互斥。集成由一个新编码者负责，不与他们并发写主工作树。
- [x] 最小安全分解。前两项是独立产物；集成单一所有者修改表单、HTTP路由、生成和粗筛条件。亲读及真实页面发现的否定需求、历史复用、官方取数范围、大小写伪组和同秒产物覆盖均已返修验证。
- [x] 主会话亲读危险差异、独立复跑并接入本机8143。最终v20261176共10组198通过、0失败、0取消、0跳过。BrowserOS完成GSE167363生成及刷新后历史复用，并针对迟到审查发现的同页重确认漏项，真实验证4改3、同名同人数换成员后生成及入库。最新两组为3/2，旧验收记录不变。用户页未清空或关闭。补验任务 `../tasks/DATASET-RECONFIRM-20261130.md` 已关闭；证据及未验证边界见 `../audits/DATASET-ONLINE-REVIEW-ACCEPTANCE-20261130.md`。

## 数据和接口约定

### 优选库

使用Node 24自带SQLite，避免新增数据库服务或依赖。基础导入资料、在线核验记录和用户采用分组分开保存。原ZIP保持不动。数据库为本机运行数据，不提交。一个GSE允许多套分组；用户采用不等于科学质量认证。

新增 `scheme-studio/dataset-library.mjs`，导出：

```text
openDatasetLibrary({ dbPath })
  get(gse) -> PreferredDataset | null
  list({ query, limit }) -> PreferredDatasetSummary[]
  saveVerification(review) -> reviewId
  getVerification(reviewId) -> DatasetReview | null
  saveAdoptedSchemes({ generationId, templateId, schemes }) -> { saved, skipped }
  getAdoptedSchemes(gse) -> AdoptedScheme[]
  close()
```

`PreferredDataset`至少包含 `gse,title,totalSamples,samples,groupOptions,originalPmids,citingPmids,platforms,source`。每个样本至少有 `gsm,title,organism,sourceName,tissue,platformId,groupLabel,groupCode,clinical,prognosis,attributes`。T/F归一化，保留原属性和不确定状态。分组由GSM列表表示，不只保存文字和计数。

`GroupOption`统一为：

```text
{id,label,groups:[{label,sampleIds:[]}],source,
 evidence:[{pmid,url,quote}],publicationSupported,recommended}
```

离线导入的方案 `publicationSupported:false`。PMID被列在文件里不能证明那篇文献使用了特定分组。导入器验证GSE/GSM标识、重复、JSON有效性和文件名一致性，异常隔离并给出完整数量对账。安全解包只到新空目录，禁止路径穿越、执行归档内脚本或覆盖应用文件。

`AdoptedScheme`保存 `gse,targetKey,reviewId,optionId,groups,userEdited,riskAcknowledged` 及生成记录、时间和来源。生成标识与方案内容幂等，失败生成不入库。导入库或复核记录不能覆盖用户采用历史。

### 在线核验

新增 `scheme-studio/dataset-verify.mjs`，导出：

```text
verifyDataset({ gse, libraryRecord=null, needText='', fetchImpl,
                llmFactory, signal, timeoutMs }) -> DatasetReview
```

所有依赖可注入，测试不烧真实模型。实际默认沿用应用当前模型客户端，不读取或打印密钥，不更换提供方。请求只允许固定GEO、NCBI、PubMed、PMC官方域名，编号必须验证，避免由不可信资料构造任意URL。

`DatasetReview`统一为：

```text
{gse,status,checkedAt,
 metadata:{title,disease,species,tissue,seqType,seqTech,groups,
           totalSamples,geoLink,pubmedLink},
 samples:[],papers:[],groupOptions:[],recommendedOptionId,
 risks:[],limitations:[],sources:[]}
```

状态 `verified/partial/unverified/failed` 必须诚实区分。字段证据缺失不能用离线资料冒充在线确认。来源有URL、获取时间和可复查片段或摘要哈希。

文献 `papers` 至少有 `pmid,pmcid,title,url,kind,confirmedUsage,evidenceText,groupOptionIds`。`kind`区分原始文献、复用、仅提及和未确认。原文链接或被引关系不能自动赋值为confirmedUsage。

推荐只能指向已有分组，并有对应文献和可核对引文。模型引文必须能在已获取文档中定位。没有可核对证据时不推荐；用户仍可查看候选并自行选择调整。模型不能编造GSM、PMID、引用或分组。

风险 `risks` 至少有 `code,level,message,sampleIds,evidence,literatureUsesSameDesign`。覆盖潜在伪重复、技术重复、同一对象重复取样、配对或时间序列、药物/处理、辅助治疗或切除排除标记、跨平台、元信息矛盾。推测标为潜在风险；文献采用同样设计要说明，但不能自动消除风险。

### 集成和生成

- `POST /api/dataset-review` 接收一个GSE与需求，取得基础库记录，执行核验并保存；返回 `{ok,reviewId,review}`。限制并发、总预算与响应体大小，按数据集展示进度，不触发4240条全库联网。
- 可增加只读优选库查询接口用于复用最终方案，但必须保留核验日期、采用来源和风险。
- 原“确认回填”改为进入STEP 2二级核验弹窗。结果未核验前不直接回填离线描述。
- 弹窗展示校正前后、文献使用证据、多套GSM分组、推荐依据和风险。用户可改组名、选择样本、排除样本；计数自动更新。
- 确认时保存目标组键与reviewId，回填校正后的元信息和最终分组。保留模板切换保护。
- 生成请求带最终分组选择。服务端按保存的核验记录验证样本属于该GSE，不能信任客户端伪造元信息。
- DOCX生成成功并已落盘后才调用采用方案入库。生成失败不入库；入库失败明确报告“方案已生成，分组未保存”，不假报全成功。
- 生成方案使用用户最后确认的分组。后续改动表单致核验选择失配时需显式重新确认，不能把陈旧方案入库。

## 粗检索条件

沿用先前已讨论的按列拆需求方向，同时接入疾病、临床、预后、组织和测序类型条件。疾病同义词内部可以或者，独立条件之间必须并且。条件在补词、降级、精选与全量、限量前一致执行。

明确这是粗筛登记，不是最终真实性结论。未登记或元信息不可信的候选不得被宣传为已核实。用户选取后仍走在线复核。肺腺癌不向上扩大成所有肺癌；转录组不能混入单细胞和空间；临床与预后分别判断。

## 验收清单

1. ZIP成员数、有效条目、重复、隔离项、唯一GSE及样本总数可完整对账。重新导入幂等，用户采用历史不丢失。
2. 原始PMID和引用PMID不冒充在线确认的生信复用证据。可核对引文支持推荐；无证据显示未确认，不编造推荐。
3. 至少实际验证一个库内数据集，从粗选到在线核验、二级弹窗、调整分组、回填、生成和再次读取优选方案。
4. 对GSE31210的治疗/预后排除、GSE13904时间取样类素材有实际样本字段回归。技术重复不能当作独立生物样本数。
5. 在线校正的测序类型和分组真正进入表单及DOCX，不只显示弹窗文字。
6. 切换模板、未核验、核验失败、部分证据、生成失败、保存失败、重复点击和重启后读取均有行为测试。
7. 同条件重开和回填后重开不重复调研；核验请求可以有明确时间和条件缓存，但不能复用另一GSE或失效的分组选择。
8. 数据集组合法性、样本成员验证、外部请求白名单、SQL参数化、不可信HTML按文本展示均须亲读与测试。
9. 主会话独立复跑新旧相关测试，保存准确数字。全仓既有红不混入本轮绿声明。
10. BrowserOS真实用户路径截图与数据文件核对。未在线覆盖的部分明确标记。保留页面，不提交推送发布。

## 原则

Fix Root Causes决定离线粗筛与在线核验分开。Model the Domain决定采用证据、分组方案、质量风险和用户采用记录的明确形状。Separate Before Serializing Shared State决定独立隔离产物与单一集成写者。Test Behavior, Not Implementation决定验证真正回填、DOCX和入库记录。所有数量以实际输出为准。
