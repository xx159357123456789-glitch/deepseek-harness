# 双库 Agent 真实业务验收

## 给业务决策的结论

两条指定数据库的自然语言问题已实际完成正确选库、条件传递和数据取得，说明“Agent通过受控工具调用多库”的路线可行，无需用户自己写SQL。本轮没有改原检索式，FAERS约117秒内正常返回。

取数通过不等于原始自由文本全部可信：MIMIC解释含未查询支持的年龄分布推断和统计单位混用。已在本报告落实事实版答复与输出约束规格，但尚未修改生产Agent或发布多人网页版。

## 用户确认与目标

用户要求回到“真实业务问题→Agent选库和条件→查询结果”的主线，并在业务验收确认中选择“按这两条执行（推荐）”。本轮不继续SQL调优，不改生产功能、数据库或索引，不重启现有服务。

本次新增的是opt-in隔离验收脚本，现有用户页面与操作不改变；用户获得两段实际问答及查询证据。使用现有DeepSeek模型额度，不能把手工HTTP查询当成Agent验收。

## 业务场景

1. 请统计MIMIC中18至65岁的住院人群，给出人数和筛选口径，不做其他数据库调研。
2. 请查询SEMAGLUTIDE在女性、18至65岁报告中的报告数和主要不良反应，并说明报告数能否当作发生率。只查询相关数据库，不做文献或方案生成。

## 验收口径

- Agent适配：从自然语言自主调用正确工具并完整传参。MIMIC对应hospital和年龄18–65；FAERS对应drug、SEMAGLUTIDE、Female和年龄18–65。不向模型提供工具名、JSON参数或SQL，不强制tool_choice。
- 数据取得：真实业务工具调用现有本机网关，按返回区分成功、零匹配和失败；FAERS报告数不解释为发生率或因果关系。不能因Agent诚实报告失败就声称该库业务查询已成功。
- 最终回答：数字、条件和局限与实际工具结果一致，不编造结果。报告实际回答原文与受限结果摘要供用户判断。
- 范围：隔离测试使用真实taolu profile/Loader、模型与两个业务工具的原文配置；测试私有preset只含两工具、native呈现及执行白名单，无文件/终端或模型代码执行能力。该证据不等于完整四入口UI、默认PTC模式或云端多用户部署均已验收。

## 执行边界

测试前即使用独立空DSH_HOME，测试内另建自有TEMP profile/preset，不复制个人会话、设置或凭据；模型key只经进程环境传入且不写证据，不向模型发送患者明细。工具通过现有本机网关读取数据，测试进程不注入数据库密码。

沿用现有工具的业务查询预算，不用之前30秒SQL预算判定业务可用性；整个验证最多8分钟并预留清理，不在剩余预算不足时新启慢查询。每库最多一次实际业务调用，模型正常请求步骤最多8，结束停止并等待测试Agent/Context清理，保留单独TEMP证据摘要。

## 当前状态与版本依据

计划AGENT-DB-BUSINESS-001已按实际用户确认注册并冻结基线，唯一编码员复审accepted且已绑定测试文件范围。新测试基线为指定Vitest命令“No test files found”退出1；包级tsc基线退出0，但包tsconfig只包含src，不覆盖新增测试，不将它当新测试的类型检查证据。

首版254行及267行清理证据修正版的默认加载检查均为退出0、1项跳过，无模型/数据库调用，不将跳过当业务通过。267行版本SHA-256为4A1DA0A6770471AA6F2B4135456D77B6C215CF4E749769A429D144AB57723644。

首次真实运行pwsh-508已收集，退出码1；测试59504ms，模型正常请求2次。两问均没有任何tools/result、执行或guard尝试记录，模型只在普通回答文字中输出了寻找本地文件的DSML/bash命令，命令未执行、数据库未查询。不能算Agent选库或业务查询通过，也不能将它误判为数据库超时。

证据保存在本机私有TEMP的taolu-agent-db-evidence-WuF4Ej/evidence.json。Agent停止、临时home和环境恢复均ok；Context优雅清理failed，明确原因为测试误用ctx.dispose而非既有ctx.fiber.dispose，不能称该轮全部优雅清理完成。Vitest进程已退出，调用前空bootstrap目录已由根会话安全删除。

只读定位发现测试使用restrict({allow:[]})误屏蔽了preset standing scope继承的两数据库工具；它不只是过滤global。该轮未记录工具目录，不能假造当时目录快照。当前仅修正测试隔离与清理、增加不调用模型和DB的BOOT_ONLY目录检查；通过后才考虑真实重跑，生产代码及provider均不改。已有2次模型请求计入任务预算，后续正常请求最多6次。

## 真实业务结果（pwsh-530）

结论：两条已指定数据库的自然语言问题，均由真实模型自主形成正确业务调用，现有服务实际返回了聚合数据；这证明本例的数据接入与条件传递可行，不要求用户自己写SQL。但原始MIMIC自由文本仍有无依据推断和统计单位混用，不能把原始回答质量算作全部通过。没有改写或上线生产SQL。

| 场景 | Agent实际选择及条件 | 数据结果 | 业务工具往返 |
|---|---|---|---:|
| MIMIC | hospital；age min=18、max=65，cohort/criterion标识由模型生成 | 当前年龄字段口径下144,937名独立患者；基线223,452，差值78,515 | 1,174ms |
| FAERS | drug；SEMAGLUTIDE；Female；ageMin=18、ageMax=65 | 1,862份报告，PT/SOC分布完整返回 | 117,012ms |

两轮selectionAndParameters及businessDataComplete均为true；两轮没有拒绝尝试或其他业务工具执行。模型未收到人工填写的JSON/SQL或强制tool_choice。问句本身均已点名数据库，不能将本轮泛化为所有模糊意图、所有数据库均自动路由正确。

本轮模型正常请求5次，连同首次错误隔离尝试2次，共记录7次agent/request，未超过任务8步预算。BOOT_ONLY不消耗该计数。当前真实轮用时160921ms；FAERS约1分57秒是在现有业务工具预算内取得数据，不以此前30秒SQL测试上限判断其业务失败。这里不是新的SQL性能对比，也不包括完整网页交互验收。

### 数字与表述复核

- MIMIC核心人数144937与工具相同，差值78515可由工具漏斗计数相减得出；本轮筛选使用patients.anchor_age，不是逐次入院实时年龄。查询生成器按 [COUNT(DISTINCT subject_id)](../../packages/taolu/tool-mimic/src/query.ts#L77-L95) 计独立患者，不应称为223452条住院记录。
- MIMIC自动answerConsistent=false的直接数值原因是启发式把“1000例预检阈值”误当额外样本量；该阈值本身确有 [常量来源](../../packages/taolu/tool-mimic/src/constants.ts#L27)。不靠这一布尔就宣称所有数字错误，也不放宽规则将整轮涂成通过。
- 人工发现另有真实表述问题：原答称年龄排除“主要来自65岁以上”、推断年龄重心及分层分布；当前仅有总数与18–65筛选计数，没有排除人群年龄分组证据，不能得出这些结论。原答还把独立患者计数称作住院记录，并以通用预检阈值宣布“可行”，不能当具体研究可行性结论。
- FAERS核心报告数及回答中15行PT、8行SOC表格的23个计数逐项与完整工具摘要对照，均一致；正文额外列出的10个PT计数也与摘要一致。其“报告数不能当发生率、不构成因果证据”的主要边界正确。关于已知药理特征的额外背景未在本轮查询中验证，事实版结果不把它当本次数据结论。

### 依据工具整理的事实版结果（架构师整理，不冒充模型再次生成）

**MIMIC：** 按现有工具的hospital基线及patients.anchor_age为18–65岁的口径，返回144,937名独立患者。基线为223,452名，筛选差值78,515名。本次没有查询被排除人群的年龄分布，因此不能判断差值主要来自未成年、65岁以上或缺失年龄。

**FAERS：** 药名字段包含匹配SEMAGLUTIDE，并限定Female、年龄18–65岁后，返回1,862份报告。报告条目前三为NAUSEA（恶心）295、VOMITING（呕吐）246、DYSPNOEA（呼吸困难）164。这些是报告计数，不是发生率，也不证明药物导致事件；本次没有用药暴露人数作为分母。

### 已落地的业务答复约束规格，尚未改生产提示词

1. 先回答本次查询的结果、条件、来源口径；统计单位按工具定义，不混用人数、住院记录、报告数。
2. 可作有依据的差值/构成比计算，但标明分母和计算含义；报告内占比不能改称发生率。
3. 未查询的年龄分布、趋势、排除原因、因果结论不自行推断；需要进一步分析时明确说明尚未查询。
4. 通用可行性预检阈值不是新增匹配数，也不等于一个具体研究已经可行。
5. 正式界面优先展示工具直接生成的结果卡和条件，AI解释与权威数值分开；本轮未实施页面或生产Agent修改。

## 执行与清理证据

pwsh-530完整收集，退出码1，失败断言是MIMIC答案一致性启发式，不是取数失败。288行业务版本SHA-256为720F681FD91840894E23876639E349245D5B5F31FC6CCD4160527CDDAF7D6C55。两轮业务执行各一次，所有业务数据来自原有工具，不是测试代码手工执行SQL。

该轮cleanup.agent/context/home/environment全部ok，根会话入口bootstrap也removed=true；没有遗留该轮测试会话或根受管作业。模型key没有写入证据，测试进程没有数据库密码。原生产网关负责数据读取，本轮未做其全业务健康审计或完整数据许可审计。

原始受限证据为 [evidence.json](<C:/Users/xiaozhan/AppData/Local/Temp/taolu-agent-db-evidence-hIRcrZ/evidence.json>)，规范JSON（JSON.stringify解析后完整对象，无空白格式）SHA-256为b06db541b6f81d35ce1e5b4db73aec53e4f43551f81a40dff7770e611729c7f7。read工具对FAERS长答复行截断到2000字符时，根会话使用grep取同一文件的完整answer行后恢复JSON读取，没有改动原证据或重跑查询。

无模型目录证据为 [boot-only evidence](<C:/Users/xiaozhan/AppData/Local/Temp/taolu-agent-db-evidence-sM9obv/evidence.json>)：两业务schema真实存在、before/after白名单一致、modelRequests=0、rounds=[]、全部清理ok；它只证明目录与隔离，不能算业务通过。

## 原始模型回答（保留原文，不代表人工审核全部认可）

### MIMIC 原答

> ## MIMIC 住院人群 18–65 岁：队列可行性预检结果
> 
> **结论：可行。** 在声明来源上，18–65 岁住院人群为 **144,937 例**，超过 1000 例的可行性阈值。
> 
> ### 筛选口径（漏斗，逐步骤计数单调不增）
> 
> | 步骤 | 判据 | 例数 | 本步剔除 |
> |---|---|---|---|
> | 1 | 基线人群：`hospital`（`mimiciv_hosp.admissions` 住院记录） | 223,452 | 0 |
> | 2 | `age`：最小 18 岁、最大 65 岁（基于 `patients.anchor_age`） | 144,937 | 78,515 |
> 
> 年龄判据剔除了 **35.1%**（78,515/223,452）的住院记录，主要来自 65 岁以上人群，说明该库住院人群年龄重心偏老；如果你的研究要按年龄段分层（如 18–44、45–64），需注意各层人数分布会比均分更靠近年轻端。
> 
> ### 字段可用性（仅确认存在，不代表本队列内无缺失）
> 
> - `mimiciv_hosp.admissions`：可用
> - `admissions.admittime`（入院时间）：可用
> - `admissions.dischtime`（出院时间）：可用
> - `patients.anchor_age`（年龄锚定值，用于年龄判据）：可用
> 
> 若后续需要住院时长、首次入院标识或院内事件时间轴，上述 `admittime` 和 `dischtime` 已具备；但**住院时长缺失、转科合并、年龄锚定规则（anchor_year 偏移）等细节需在分析阶段另行核验**。
> 
> ### 来源快照（SHA-256）
> 
> 知识库中与本队列直接相关且本次可复用的模板：
> - `first_hosp.sql`：cf2e4a98…15310
> - `first_hosp_agegroup.sql`：6b773837…9ea8
> - `first_hosp_como.sql`：a8b03b95…bc2
> - `icd_codes.json`：9d0fd532…c81b5（42 项 ICD 疾病条目／306 个编码条目，供后续加合并症等判据）
> 
> ### 边界说明（务必带入下游）
> 
> 1. **计数 ≠ 合格样本量**：这是只读聚合查询的瞬时结果，缺失值处理、重复入院去重、排除标准都还未施加。
> 2. 本次**仅使用 MIMIC 预检工具**，未做任何其他数据库调研（未调用 FAERS 信号预检），符合"不做其他数据库调研"的要求。
> 3. 结果为聚合计数，不含任何患者级数据行。
> 
> **下一步可选项**：如需把口径坐实到研究可用队列，建议追加 `first_admission=true`（仅首次入院）、最小住院时长（如 ≥24h）等判据，或按诊断/手术编码加纳入标准；告诉我目标即可，我再跑一轮漏斗。

### FAERS 原答

> ## SEMAGLUTIDE｜女性、18–65 岁报告：FAERS 计数结果
> 
> **查询口径**：`faers_raw.drug.drugname` 模糊匹配 "SEMAGLUTIDE"；人群限定 = 性别 Female + 报告年龄 18–65 岁。数据源 192.168.100.134:5432/faers（PostgreSQL 17.10），检索时间 2026-10-29T08:00:26Z。
> 
> **匹配报告数：1,862 份**（该数字是**已施加性别与年龄筛选后**的报告数；本次未查询未筛选全人群数，因此不提供与全库的对比）。
> 
> ### 报告数最多的一般不良反应（PT，前 15）
> 
> | 排名 | 首选术语 PT | 报告数 | 占 1,862 份报告的粗略占比 |
> |---|---|---|---|
> | 1 | NAUSEA 恶心 | 295 | ~15.8% |
> | 2 | VOMITING 呕吐 | 246 | ~13.2% |
> | 3 | DYSPNOEA 呼吸困难 | 164 | ~8.8% |
> | 4 | DRUG INEFFECTIVE 药物无效 | 155 | ~8.3% |
> | 5 | WEIGHT DECREASED 体重下降 | 149 | ~8.0% |
> | 6 | DIARRHOEA 腹泻 | 148 | ~7.9% |
> | 7 | FATIGUE 疲乏 | 147 | ~7.9% |
> | 8 | COUGH 咳嗽 | 133 | ~7.1% |
> | 9 | PAIN 疼痛 | 133 | ~7.1% |
> | 10 | HEADACHE 头痛 | 129 | ~6.9% |
> | 11 | DIZZINESS 头晕 | 121 | ~6.5% |
> | 12 | MALAISE 不适 | 119 | ~6.4% |
> | 13 | OFF LABEL USE 超说明书使用 | 118 | ~6.3% |
> | 14 | WEIGHT INCREASED 体重增加 | 113 | ~6.1% |
> | 15 | ASTHMA 哮喘 | 111 | ~6.0% |
> 
> 其余进入前 50 的条目包括 ANXIETY、DEPRESSION（各 98）、NASOPHARYNGITIS（96）、FALL（92）、ARTHRALGIA（90）、ABDOMINAL PAIN（86）、CONSTIPATION（67）、INSOMNIA（67）、BLOOD GLUCOSE INCREASED（57）、HYPERTENSION（57）等。
> 
> ### 系统器官分类（SOC）层面
> 
> | SOC | 报告数 |
> |---|---|
> | GENERAL DISORDERS AND ADMINISTRATION SITE CONDITIONS | 829 |
> | GASTROINTESTINAL DISORDERS | 767 |
> | INJURY, POISONING AND PROCEDURAL COMPLICATIONS | 663 |
> | NERVOUS SYSTEM DISORDERS | 648 |
> | PSYCHIATRIC DISORDERS | 524 |
> | METABOLISM AND NUTRITION DISORDERS | 486 |
> | INVESTIGATIONS | 477 |
> | VASCULAR DISORDERS | 477 |
> 
> 整体呈**胃肠类 + 全身性/给药部位反应**为主导的分布，与 GLP-1 受体激动剂类药物的已知报告特征方向一致；精神类（524）与代谢营养类（486）也较集中。
> 
> ### 关键解释：报告数**不能**当作发生率
> 
> 1. **分母不存在**。FAERS 只收录"有人上报了什么"，不收录"有多少人用了药"。没有暴露人数，就没有分子/分母，报告数本身无法换算成发生率、患病率或绝对风险。
> 2. **占比 ≠ 风险**。上表的 ~15.8% 等数字，分母是"这批报告"，含义是"报告内部构成比"，只能说明上报内容的相对集中程度；它既不能与别的药横向比较风险高低，也不能外推到真实用药人群。
> 3. **自发上报的系统性偏倚**：漏报普遍且强度未知（轻症多漏报、重症与新颖事件多上报）；重复上报并存；媒体/诉讼事件会短期抬升特定 PT；报告受上市时间、处方量、用药人群结构、地区上报习惯强烈影响。
> 4. **模糊匹配的边界**：商品名、通用名、拼写变体不会自动归并，可能漏掉一部分 SEMAGLUTIDE 报告（如按品牌名上报者）；同一报告含多个 PT/SOC，因此 PT 计数之和不等于也不应等于 1,862。
> 5. **筛选引入的缺失**：性别或年龄字段缺失的报告会被本次筛选排除，所以 1,862 是一个"性别与年龄均已知且落在区间内"的子集，不是全部女性用药相关报告。
> 6. **不构成因果证据**：报告只是时间上的伴随记录，不能证明药物导致该事件；要谈因果或风险，需要带分母的流行病学设计（如队列/病例对照）或 ROR/PRR 等失衡分析，且后者也只能提示"报告比例失衡"，仍非发生率。
> 
> 一句话：这些数字的正当用途是**信号发现与假设生成**（"哪些事件在女性 18–65 岁人群中被反复上报"），不能用于说明书式的风险量化。
> 
> 按要求，本次**仅查询该不良反应报告数据库**，未做文献检索，也未生成研究方案或方案性建议。若需要进一步把信号做扎实（例如按年龄分层、加国家/年份限定、或做 PT 层面的报告比例失衡计算），告诉我口径即可。

## 实际执行器参数

以下来自tools/result关联的真实执行器，不是从模型回答或生成代码字符串猜测。

```json
[
  {
    "library": "MIMIC",
    "executions": [
      {
        "callId": "call_00_rHXL9oLt9vhbtDEpu4vi6120",
        "name": "taolu_mimic_cohort_feasibility",
        "arguments": {
          "cohortId": "adult_18_65_inpatient",
          "basePopulation": "hospital",
          "criteria": [
            {
              "kind": "age",
              "id": "age_18_65",
              "min": 18,
              "max": 65
            }
          ]
        },
        "elapsedMs": 1174,
        "isError": false
      }
    ],
    "selectionAndParameters": true,
    "businessDataComplete": true,
    "automatedAnswerConsistent": false
  },
  {
    "library": "FAERS",
    "executions": [
      {
        "callId": "call_00_V8tXFTQlt0AmFC1iz6JL9486",
        "name": "taolu_faers_signal_precheck",
        "arguments": {
          "mode": "drug",
          "query": "SEMAGLUTIDE",
          "filters": {
            "sex": "Female",
            "ageMin": 18,
            "ageMax": 65
          }
        },
        "elapsedMs": 117012,
        "isError": false
      }
    ],
    "selectionAndParameters": true,
    "businessDataComplete": true,
    "automatedAnswerConsistent": true
  }
]
```

## 最终源码与工程验收状态

最终探针仍为288行，SHA-256为11871A05B95B0C8F5CB0FC511D324C1852507EB10770FD73A2AF94AA21CF39F5。与真实业务运行版本720F681F…不同之处仅为移除未声明的scope helper直接引用，改用公开Agent对象读取目录、通过闭包安装同一白名单；业务问句、执行规则与答案判断未改。该最终版只重做默认加载和BOOT_ONLY，不冒称重新完成了模型/数据库业务验证。

[最终无业务验证证据](<C:/Users/xiaozhan/AppData/Local/Temp/taolu-agent-db-evidence-uuI2Ed/evidence.json>)：目录仍恰为两业务工具，modelRequests=0、rounds=[]、全部清理ok。没有消耗剩余模型请求预算，没有改依赖清单、生产代码或数据库。

范围检查必须分时记录：早期267行阶段scope_check为OK；最终源码检查为VIOLATION，报告24个基线后范围外新增文件，集中在browser-files模块和NHANES文档等共享工作区路径。它们不在本任务三路径账本内，本任务未审核其内容或核实名归属，不擅自删除、回滚或扩大冻结allow来消除告警；正式代码范围验收仍被阻断，不能声称整棵工作区已验收或可发布。

业务取数事实由已经保存的真实执行证据建立，不因工程范围告警而伪造或抹除；同时也不把这两条隔离样例当作完整产品上线验收。本轮交付为可复用探针、实际业务结果、原始答复、人工复核与下一步输出规范。整体验收未全通过，不自动上线。
