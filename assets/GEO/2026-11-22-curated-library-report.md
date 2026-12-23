# 精选数据集库加工报告（DS-GEO-CURATED-001 数据线）

- 日期：2026-11-22
- 输入：疾病GSE合并表.xlsx「合并去重」3514 行（GSE 号全部格式合法、无重复、疾病标签非空——S1 实测 badFormat=0 dup=0 noDisease=0）
- 全量索引：D:\claude\taolu\assets\GEO\geo-datasets.jsonl（146,258 行，流式扫描）
- NCBI 补全：eutils esearch(db=gds, term=GSE…[ACCN]) + esummary(JSON)，直连（本机代理 127.0.0.1:7890 对 eutils 握手被重置，按任务预案改直连），限速 0.35 s/请求

## 一、总量与去向

| 去向 | 条数 |
|---|---|
| 入正库 curated-library.jsonl（verified=true） | **3250** |
| 进隔离区 curated-quarantine.jsonl（verified=false） | **264** |
| 合计 | 3514 |

正库构成：索引补全 3250 条（fieldSource=index）+ NCBI 补全通过门禁 0 条（fieldSource=ncbi）。

## 二、索引命中与 NCBI 在线补全

- 索引命中：3,250 / 3514（92.49%）
- 索引未命中（走 NCBI）：264 条
- NCBI 官方在线补全成功率：**261/264 = 98.9%**（分母=完成官方查询的条数；官方返回 GSE 层级结构化字段即算补全成功）
- NCBI 状态分布：{'no-query': 3250, 'ok': 261, 'notfound': 3}

**结构性说明（重要）**：NCBI esummary(db=gds) 在 GSE 层级只结构化提供 物种(taxon)/测序类型(gdstype)/测序平台(platformtitle 或 gpl) 三件；组织来源、分组不在其返回中。按用户硬门禁「五件套至少四件非空」，官方有档的 261 条**全部**因字段缺失超限（仅 3/5 件，缺组织来源+分组）进隔离区——字段原文已保留在隔离区记录中（fieldSource=ncbi），如后续放宽口径可直接晋升，无需重查。这是「宁缺毋造」口径下的如实结果。

## 三、隔离原因分布

- 字段缺失超限：261 条
- 编号官方查无/查询失败：3 条

## 四、字段缺失率

### 正库（3250 条）

| 字段 | 缺失条数 | 缺失率 |
|---|---|---|
| 物种 | 1 | 0.03% |
| 组织来源 | 0 | 0.00% |
| 分组 | 0 | 0.00% |
| 测序类型 | 0 | 0.00% |
| 测序平台 | 0 | 0.00% |

### 隔离区（264 条）

| 字段 | 缺失条数 | 缺失率 |
|---|---|---|
| 物种 | 3 | 1.14% |
| 组织来源 | 264 | 100.00% |
| 分组 | 264 | 100.00% |
| 测序类型 | 3 | 1.14% |
| 测序平台 | 4 | 1.52% |

## 五、一致性抽查（随机 10 条，落库字段与来源原文并排）

> 抽查方式：固定随机种子 20261122，从正库抽样。索引来源条目并列展示索引行原文五件套；NCBI 来源条目并列展示 esummary 返回原文（taxon/gdstype/platformtitle/gpl/accession）。

### 抽查 1：GSE151839（fieldSource=index）

```
索引原文 : species='人' tissue='人皮肤、人脂肪' groups='皮肤：10例肥胖绝经后女性，10例正常体重绝经后女性；脂肪：10例肥胖绝经后女性，10例正常体重绝经后女性' seqType='转录组' seqTech='芯片'
落库字段 : species='人' tissue='人皮肤、人脂肪' groups='皮肤：10例肥胖绝经后女性，10例正常体重绝经后女性；脂肪：10例肥胖绝经后女性，10例正常体重绝经后女性' seqType='转录组' seqTech='芯片'
疾病标签 : ['绝经后肥胖', '肥胖', '阻塞性睡眠呼吸暂停']
链接     : geo=https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE151839
```

### 抽查 2：GSE205769（fieldSource=index）

```
索引原文 : species='小鼠' tissue='小鼠脑皮质脊髓运动神经元、小鼠脑运动皮层' groups='分为3组，123例再生皮质脊髓运动神经元绿红标记，203例再生皮质脊髓运动神经元仅红标记，4例小鼠脑运动皮层' seqType='单细胞转录组' seqTech='高通量测序'
落库字段 : species='小鼠' tissue='小鼠脑皮质脊髓运动神经元、小鼠脑运动皮层' groups='分为3组，123例再生皮质脊髓运动神经元绿红标记，203例再生皮质脊髓运动神经元仅红标记，4例小鼠脑运动皮层' seqType='单细胞转录组' seqTech='高通量测序'
疾病标签 : ['神经损伤']
链接     : geo=https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE205769
```

### 抽查 3：GSE81448（fieldSource=index）

```
索引原文 : species='小鼠' tissue='小鼠心肌' groups='分为3组，5例“PBS处理小鼠”、5例“多柔比星处理小鼠”、5例“9型腺相关病毒介导血管内皮生长因子B预处理后多柔比星处理小鼠”' seqType='转录组' seqTech='芯片'
落库字段 : species='小鼠' tissue='小鼠心肌' groups='分为3组，5例“PBS处理小鼠”、5例“多柔比星处理小鼠”、5例“9型腺相关病毒介导血管内皮生长因子B预处理后多柔比星处理小鼠”' seqType='转录组' seqTech='芯片'
疾病标签 : ['多柔比星诱导的心脏毒性', '阿霉素心肌病']
链接     : geo=https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE81448
```

### 抽查 4：GSE73403（fieldSource=index）

```
索引原文 : species='人' tissue='人肺鳞状细胞癌组织' groups='分为3组，25例“肺鳞状细胞癌1期患者”、21例“肺鳞状细胞癌2期患者”和23例“肺鳞状细胞癌3期患者”' seqType='转录组' seqTech='芯片'
落库字段 : species='人' tissue='人肺鳞状细胞癌组织' groups='分为3组，25例“肺鳞状细胞癌1期患者”、21例“肺鳞状细胞癌2期患者”和23例“肺鳞状细胞癌3期患者”' seqType='转录组' seqTech='芯片'
疾病标签 : ['肺鳞癌', '非小细胞肺癌']
链接     : geo=https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE73403
```

### 抽查 5：GSE108754（fieldSource=index）

```
索引原文 : species='人' tissue='人外周血' groups='分为2组，5例“支气管肺发育不良早产儿”和6例“正常早产儿”' seqType='转录组' seqTech='芯片'
落库字段 : species='人' tissue='人外周血' groups='分为2组，5例“支气管肺发育不良早产儿”和6例“正常早产儿”' seqType='转录组' seqTech='芯片'
疾病标签 : ['支气管肺发育不良', '新生儿支气管肺发育不良', '早产儿支气管肺发育不良']
链接     : geo=https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE108754
```

### 抽查 6：GSE218106（fieldSource=index）

```
索引原文 : species='大鼠' tissue='大鼠脊髓' groups='分为5组，1例"假手术对照大鼠"，1例"硬膜外挤压后2周脊髓空洞症大鼠"，1例"硬膜外挤压后4周脊髓空洞症大鼠"，3例"硬膜外挤压后6周脊髓空洞症大鼠"，3例"' seqType='单细胞转录组 | 空间转录组' seqTech='高通量测序'
落库字段 : species='大鼠' tissue='大鼠脊髓' groups='分为5组，1例"假手术对照大鼠"，1例"硬膜外挤压后2周脊髓空洞症大鼠"，1例"硬膜外挤压后4周脊髓空洞症大鼠"，3例"硬膜外挤压后6周脊髓空洞症大鼠"，3例"' seqType='单细胞转录组 | 空间转录组' seqTech='高通量测序'
疾病标签 : ['脊髓空洞']
链接     : geo=https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE218106
```

### 抽查 7：GSE293807（fieldSource=index）

```
索引原文 : species='人' tissue='人外周血单个核细胞' groups='分为2组，40例结核病患者，8例结核分枝杆菌致敏健康个体' seqType='空间转录组 | 单细胞转录组' seqTech='混合'
落库字段 : species='人' tissue='人外周血单个核细胞' groups='分为2组，40例结核病患者，8例结核分枝杆菌致敏健康个体' seqType='空间转录组 | 单细胞转录组' seqTech='混合'
疾病标签 : ['肺结核淋巴结肉芽肿']
链接     : geo=https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE293807
```

### 抽查 8：GSE153434（fieldSource=index）

```
索引原文 : species='人' tissue='人升主动脉平滑肌' groups='分为2组，10例A型主动脉夹层患者和10例正常人' seqType='转录组' seqTech='高通量测序'
落库字段 : species='人' tissue='人升主动脉平滑肌' groups='分为2组，10例A型主动脉夹层患者和10例正常人' seqType='转录组' seqTech='高通量测序'
疾病标签 : ['主动脉夹层']
链接     : geo=https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE153434
```

### 抽查 9：GSE183904（fieldSource=index）

```
索引原文 : species='人' tissue='人胃组织、人腹膜组织' groups='人胃组织：26例胃癌患者，10例正常对照；人腹膜组织：3例胃癌患者，1例正常对照' seqType='单细胞转录组' seqTech='高通量测序'
落库字段 : species='人' tissue='人胃组织、人腹膜组织' groups='人胃组织：26例胃癌患者，10例正常对照；人腹膜组织：3例胃癌患者，1例正常对照' seqType='单细胞转录组' seqTech='高通量测序'
疾病标签 : ['代谢功能障碍相关脂肪肝病', '胃腺癌', '非酒精性脂肪肝']
链接     : geo=https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE183904
```

### 抽查 10：GSE1563（fieldSource=index）

```
索引原文 : species='人' tissue='人外周血淋巴细胞、人肾组织' groups='人外周血淋巴细胞：8例健康对照，6例急性肾移植排斥反应患者，9例肾移植术后功能良好患者，8例肾移植术后肾功能异常无排斥患者；人肾组织：9例健康供肾，7例急性肾移' seqType='转录组' seqTech='芯片'
落库字段 : species='人' tissue='人外周血淋巴细胞、人肾组织' groups='人外周血淋巴细胞：8例健康对照，6例急性肾移植排斥反应患者，9例肾移植术后功能良好患者，8例肾移植术后肾功能异常无排斥患者；人肾组织：9例健康供肾，7例急性肾移' seqType='转录组' seqTech='芯片'
疾病标签 : ['肾移植', '肾移植急性排斥']
链接     : geo=https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=GSE1563
```

## 六、NCBI 来源补充抽查（隔离区随机 3 条，esummary 原文 vs 落库字段）

### 补查 1：GSE32861（fieldSource=ncbi, verified=false）

```
NCBI原文 : taxon='Homo sapiens' gdstype='Methylation profiling by array' platformtitle='' gpl='8490' accession='GSE32861' pubmedids=['22613842']
落库字段 : species='Homo sapiens' tissue='' groups='' seqType='Methylation profiling by array' seqTech='GPL8490'
疾病标签 : ['肺腺癌肿瘤']（来自精选表人工标注）
隔离原因 : 字段缺失超限:五件套仅3件,缺组织来源,分组
```

### 补查 2：GSE75968（fieldSource=ncbi, verified=false）

```
NCBI原文 : taxon='synthetic construct; Homo sapiens' gdstype='Non-coding RNA profiling by array' platformtitle='' gpl='19117' accession='GSE75968' pubmedids=[]
落库字段 : species='synthetic construct; Homo sapiens' tissue='' groups='' seqType='Non-coding RNA profiling by array' seqTech='GPL19117'
疾病标签 : ['个淋巴转移宫内膜癌']（来自精选表人工标注）
隔离原因 : 字段缺失超限:五件套仅3件,缺组织来源,分组
```

### 补查 3：GSE242921（fieldSource=ncbi, verified=false）

```
NCBI原文 : taxon='Homo sapiens' gdstype='Expression profiling by array; Non-coding RNA profiling by array' platformtitle='' gpl='26963' accession='GSE242921' pubmedids=[]
落库字段 : species='Homo sapiens' tissue='' groups='' seqType='Expression profiling by array; Non-coding RNA profiling by array' seqTech='GPL26963'
疾病标签 : ['小耳畸形']（来自精选表人工标注）
隔离原因 : 字段缺失超限:五件套仅3件,缺组织来源,分组
```
