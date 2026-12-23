# 分组文献支持与检索覆盖缺口

## 状态与范围

2026-11-30，用户指出GSE167363两套分组没有逐组对应文献，并询问“没有文献支持”是否经过充分检索。本轮核查与修订仅涉及HTML预览，不改正式核验逻辑，不写优选库，不调用模型，不提交或发布。

已修订预览：`D:/sqtl/architect/previews/20261130-online-review-layout.html`。这不是正式功能修复完成声明。

## 已确认的覆盖限制

实际读取 `scheme-studio/dataset-verify.mjs:127-154`：

- PubMed按GSE编号检索最多返回5个编号，再将原始、检索、离线和被引候选合并后截取至5篇，并非全量文献检索。
- `readingWindows`（同文件15-19行）抽取编号附近最多5个窗口以及方法部分片段，总长最多24000字符。即使取回全文，也不等于逐段读完全文。
- 分组背书要求同一段引文满足数据集使用、具体组名及人数等条件，严格匹配失败不能推论没有相关分组文献。此次未完整回放当时模型输入，不能断言是哪一项限制导致此前漏判。

## 本次真实浏览器核查

使用BrowserOS公开页面，检索式为 `GSE167363`。PubMed结果页显示34条结果。仅核读下列3篇全文，没有阅读全部34条，也没有穷尽其他文献库、出版商补充材料或分析代码。34是页面显示的检索命中数，不是已确认使用该数据集的论文总数。

来源： https://pubmed.ncbi.nlm.nih.gov/?term=GSE167363

### 按生存结局

PMID 42857286，全文： https://pmc.ncbi.nlm.nih.gov/articles/PMC13651797/

标题为 *Ferroptosis Profiling of Outcome-Associated Monocyte Subsets and the Potential Regulatory Role of LDHA in Early Sepsis*。

- 统计部分明确写 `10 septic samples, including 4 non-survivors`。
- 结果明确写数据含两名健康对象和10条脓毒症样本记录。
- 结果比较存活、未存活与健康对照；未存活样本标记为S7–S10。
- 支持结局分组方向，不能说只证明数据集使用。
- 6条存活是由10条病例中4条未存活推算，不能写成原文直接给出的逐GSM映射。
- 预览的两组排除了健康对照，论文保留健康对照，因此不得把预览标为完整复现原文分组。
- 尚未逐一核对GSM编号、时间点与补充材料，保留重复取样风险，不推荐为已完整核实的采用方案。

### 只取0小时，病例5条 / 对照2条

本次未核到这套精确方案的文献依据，不能标为“无文献”。

另核读PMID 38291374： https://pmc.ncbi.nlm.nih.gov/articles/PMC10826082/ ，文中使用GSE167363，但本次取得的证据不足以核实上述仅0小时的5/2方案。

另核读PMID 40837006： https://pmc.ncbi.nlm.nih.gov/articles/PMC12363545/ ，数据获取部分写明6条记录：2条健康对照、2条存活、2条未存活。它有不同取样方案，不是预览两方案的精确背书，GSM与时点未核对。

## 待处理任务：正式功能证据覆盖

该缺口已登记，正式施工未开始，不把HTML标签修订当作后台检索修复。

- [ ] 分组逐项关联文献、原文位置及支持程度，区分“同方向”“人数吻合”“成员已匹配”。
- [ ] 区分已确认支持、检索范围内未找到、全文不可得、未核查，不将阴性当作不存在。
- [ ] 显示检索范围、命中数、实际核读数、截断或失败；不能声称检索全了。
- [ ] 补查分组相关正文、表格、补充材料和必要样本映射，不仅看摘要或编号附近片段。
- [ ] 用PMID 42857286的真实正文作漏判回归；最终以真实界面上的逐组证据验收。

## 预览验收口径

默认仍为极简排布。每套分组直接显示证据状态；详细依据与检索范围折叠。正式后台、数据库与8143服务保持不变。

## 2026-11-30续查：逐组检索与Scholar Labs可行性

本段是用户询问高效检索后的只读试查与提案，不是正式检索实现或完整分组认证。未修改HTML或正式产品。BrowserOS检索页面保留。

### 入口实测

- 用户提供的 https://scholar.google.com/scholar_labs/search?hl=zh-CN 跳转Google登录页。未尝试登录、读取凭证或绕过，未实际测试Labs回答质量。
- 官方介绍 https://scholar.googleblog.com/2026/06/scholar-labs-update-search-10x-faster.html 表述Labs会拆解研究问题、检索Scholar、筛选并解释论文关联，可追问；需要登录。官方速度宣传不是本次实测，不作为性能证据。
- 普通Google Scholar可访问。两次定向检索分别为 `"GSE167363" ("0h" OR "0 h" OR "T0" OR baseline)` 与 `"GSE167363" (survivor OR survivors OR "non-survivors")`。页面各显示约79条与约106条结果。这些是近似检索命中，不是去重后的相关论文数，也不是已证实使用或支持分组的数量。

### 新取得的正文依据

**0小时病例取样方向**

- 文献 *Sepsis Endotypes Defined by Lymphocyte Thresholds and Inflammation Inform Precision Immunomodulation*，PMID 41492360， https://pmc.ncbi.nlm.nih.gov/articles/PMC12765407/ 。
- 第4.6节明确写：`PBMCs collected at sepsis recognition (0 h) from five adult ICU patients ... (GEO: GSE167363; sample identifiers are provided in Table S1)`。原文不换行标准化后的0 h仅为引用排版，本次浏览器读到0与h之间为不换行空格。
- 证实有论文只分析5名病例的0小时数据；尚不能证明预览的“另外纳入2条健康对照”的完整比较方案。Table S1及具体GSM未核对。
- Scholar还命中 https://link.springer.com/article/10.1007/s13721-026-00888-z ，摘要可读，但方法正文为订阅内容。搜索摘要提到baseline/T0不能替代取得并核对全文，不算已确认精确方案。

**按结局取样方向及记录数**

- 文献 *A novel, rapid, and practical prognostic model for sepsis patients based on dysregulated immune cell lactylation*， https://www.frontiersin.org/journals/immunology/articles/10.3389/fimmu.2025.1625311/full 。
- Figure 5附近正文明确写：`GSE167363 ... healthy controls (n=2), survivors (n=6), and non-survivors (n=4)`。
- 比此前由10减4推算更直接：原文明示6与4。该文仍包含健康对照，不把仅取其中两组当作完整复现；GSM未逐项匹配。

**不能只看人数相同**

- https://pmc.ncbi.nlm.nih.gov/articles/PMC13649984/ 的方法写T0/T6先按患者聚合，再比较5名病例与2名健康对象、2名未存活与3名存活。
- 这不是“只取0小时的5/2”，也不是“把6/4条记录当作独立对象”。人数或方向类似不代表同一设计，不能给预览方案错误背书。

### 推荐的高效策略（提案，未实施）

1. 每套分组记录比较对象、纳入排除、时间点、治疗、样本记录数和独立受试者数，不只保存一个组名。
2. 同一GSE先共用候选池，综合原始文献、PubMed、PMC全文和Scholar；Labs可作有登录时的辅助，不作唯一必需入口。
3. 对尚无依据的分组单独补查同义词，人数不作初轮硬条件，以免漏掉组数放在表格中的论文。
4. 同一论文只获取、解析一次，将方法、结果、图表和补充资料的证据分别映射到多套分组。允许一篇文献支持多个方案，不要求每组论文不同。
5. 优先找齐每组至少1篇确实匹配的证据。找到后停止为该组重复找相同证据，继续查未覆盖组。这是覆盖任务的停止条件，不等于检索穷尽。
6. 无法取得全文、达到时间或访问限制、仍未找到时保留状态和范围，不能为凑每组一篇而贴不匹配文献。
7. 缓存已核证据和分组指纹，保留来源、核对时间及失效条件；修改成员或时间点后重新匹配，不沿用旧背书。

### 边界

不能保证任意自定义分组都曾被发表，也不能保证公开检索覆盖所有论文。当前两套方向各有至少一篇相关正文依据，但两套完整预览分组与逐GSM成员都未完成精确复现认证。只读核查不构成新的批量模型调用或正式实现授权。

## 2026-11-30登录后Scholar Labs英文实测

用户手动完成Google登录，随后指示复用登录状态、自行处理检索，并明确要求“用英文来问”。仅复用BrowserOS登录状态，不读取或导出密码、Cookie、令牌，不将凭证写入文档或记忆。

### 实际提交与结果

1. 首次提交较长中文问题，同时包含两种分组及多项输出约束。页面最终显示0条并说明该服务目前不适合此类查询。这不是没有文献的证据。
2. 拆分为下面两条简短英文问题，两次分别返回10条候选。没有按同样长度和内容做中英对照，不能将成功仅归因于语言，也未测定性能提升。两批可能重复，不能相加成20篇独立支持文献。

A：`Which studies using GSE167363 compared baseline T0 sepsis samples with healthy controls while excluding T6 repeated samples?`

会话： https://scholar.google.com/scholar_labs/search/session/10120431303850166810?hl=zh-CN

B：`Which studies using GSE167363 compared six survivor samples with four non-survivor samples?`

会话： https://scholar.google.com/scholar_labs/search/session/8797481783032558502?hl=zh-CN

两页均真实打开、提交并读取完成结果。A页已目视截图，原始图像位于本次会话工具结果目录；未因截图输出索引异常而把未返回的图像当证据。BrowserOS页面保持打开。

### 新核实：A有分组设计匹配的正文

Labs返回论文 *A high-risk sepsis subtype identified by regulated cell death signatures and MAD2L2 validation*。

正式全文： https://www.frontiersin.org/journals/immunology/articles/10.3389/fimmu.2026.1846661/full

主会话独立打开出版商正文，在方法的 **Single-cell processing and cell-type-resolved analysis of the RCD.score** 部分读到：

> Single-cell RNA-sequencing data from GSE167363, comprising two healthy control samples and paired baseline and 6-h samples from five patients with sepsis ...

> For the sample-level comparison, two healthy controls and five baseline sepsis samples were retained.

论文结果还明确在七条样本上进行样本层面比较。这与A的初始时点病例5条、健康对照2条的分组设计相符；不再沿用前一阶段“未核到完整比较方案”的状态。未逐一匹配论文补充材料中的GSM，所以仍不是成员级完全复现认证。

Labs首先列出的Springer论文仍只有摘要可读，不能用其Labs摘要冒充主会话读过方法全文。

### B的交叉印证及候选噪声

B返回包含此前已独立核读的 *A novel, rapid, and practical prognostic model for sepsis patients based on dysregulated immune cell lactylation*，正文已明确健康对照2条、存活6条、未存活4条。来源： https://www.frontiersin.org/journals/immunology/articles/10.3389/fimmu.2025.1625311/full 。论文包含健康对照，不等于只取6/4两组的全部分析都原样复现；样本成员未核对。

B结果也包含只取六条的不同方案，以及摘要写5/5的候选。这些不能算6/4支持证据；因此“10条相关结果”绝不等于10篇匹配论文。

### 当前结论

- 登录后，英文短问题的逐组候选检索实际可用；两个方向都找到了正文层面的分组方法依据。
- 有效路径为逐组英文问句取得候选，再回到出版商或PMC独立核对方法、结果、表格及必要补充资料。
- 不把Labs摘要当最终证据，不保证检索穷尽，不保证任意自定义组有文献。
- 当前是检索可行性核证，不是正式方案台集成。正式服务、数据库和HTML均未在本轮修改。
