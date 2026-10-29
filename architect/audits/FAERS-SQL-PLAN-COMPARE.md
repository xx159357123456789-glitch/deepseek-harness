# FAERS 原SQL与候选改写：只读执行计划比较

## 用户确认与范围

用户明确纠正忽略Dify误发消息，并选择上一轮A：先比较保持业务口径的等价SQL改写，不改生产。此报告只针对SEMAGLUTIDE、Female、年龄18–65和分面上限50；不是通用查询功能上线，不验证完整Agent选库，不修改数据库或服务。

基线来源为现有 [planFaersStatements](../../packages/taolu/tool-faers/src/sql.ts#L201-L223) 生成的count/PT/SOC三条语句；候选只在诊断进程内生成，不修改源文件。先前真实请求的超时及表规模证据见 [只读诊断](FAERS-READONLY-DIAG.md)。

## 不可改变的业务口径

- 药名保持同一个ILIKE包含匹配参数，保留现有通配字符转义；不改成精确或前缀匹配。
- 性别与年龄仍是两个独立的demo EXISTS；不能擅自要求同一demo行同时满足二者，因为未证明primaryid唯一。
- 年龄数字正则、整数转换和18/65包含边界保持一致；候选仅移除本例已经确定真假的空参数包装和未启用过滤。
- 报告去重键、PT/SOC关联、UPPER、聚合、排序及上限不变；绑定参数重编号不改变绑定值，不能将值拼接进SQL。

上述是候选的逻辑设计约束，不能代替真实数据结果一致性或脏值/转换边界验证。本轮不执行原业务查询，不宣称已证明所有数据和参数组合的等价性。

## 验证方式

同一只读连接按count原/候选、PT原/候选、SOC原/候选交替执行六条EXPLAIN (FORMAT JSON)，不带ANALYZE。会话statement_timeout最多5秒、lock_timeout最多1秒，整连接最多35秒；先确认transaction_read_only=on，结束finally关闭。禁止改索引、统计、planner开关、work_mem或服务配置。

比较drug扫描、demo子计划或semi-join、关联节点、输出估计和estimated total cost。规划器cost不是毫秒，不能把cost比值宣称为实际提速倍数；EXPLAIN命令耗时也不是业务耗时。

## 比较结果

本例候选计划具有明显改善，但仍保留药品表顺序扫描。当前仅完成只读方案比较，没有将候选应用到生产，没有完整业务查询耗时或匹配结果。

| 语句 | 原estimated total cost | 候选estimated total cost | 顶层估计输出行数（原→候选） | 完整数字来源 |
|---|---:|---:|---|---|
| count | 1,635,127,083.97 | 1,962,330.44 | 1→1 | 首次六条比较保留输出 |
| PT | 1,636,010,654.94 | 1,964,839.64 | 50→50 | 仅缺失四条计划的补采 |
| SOC | 1,638,376,564.87 | 1,966,421.45 | 27→27 | 仅缺失四条计划的补采 |

三类规划器估算成本均下降约99.88%，不是实际提速百分比或倍数。原drug节点为非并行Seq Scan，估计输出1,481行、cost1,635,126,998.56；候选为parallel-aware Seq Scan，节点估计输出2,468行、cost1,940,495。上述rows是节点输出估计，不能当全表实际扫描量或真实匹配数；先前表规模估计仍约9502万行。

三类原计划有两个demo相关SubPlan；候选均为0个相关SubPlan，转为两个独立Nested Loop Semi，保留分别检查性别/年龄的语义，使用idx_demo_primaryid。count候选Gather计划2个worker；计划worker数不代表运行时一定能取得这些worker。

PT候选连接reac后的估计行数由242,005降至610，仍采用idx_reac_primaryid。SOC原计划两次Nested Loop估计242,005及398,328行；候选先Nested Loop估计610，再Hash Join估计1,005，未采用原计划中的idx_pt_name。候选并没有引入药名trigram索引，也未消除ILIKE包含匹配的全药品表扫描。

### 执行与补采批次

首轮在同一只读连接完成六条EXPLAIN，认证20ms，工具返回foreground exit0、timedOut=false、aborted=false、stderr为空，并finally关闭连接。会话同时收到异常通知，其原因未知；不能把会话异常通知当作数据库执行失败。

首轮完整stdout约16205字符，工具本身报告truncated=false、无spillPath，但外层console输出整个对象时被Node inspect在10000字符处折叠，未保留后半计划数字。首轮保留的count原/候选EXPLAIN往返为28/30ms。原变量随run_code结束释放，未找到可直接读取的原始输出文件，不补造缺失数据。

根会话随后只授权补采PT原/候选及SOC原/候选四条EXPLAIN，没有重跑count。四条SQL与参数组合哈希执行前与交接值全部一致；新的只读连接总预算25秒、单语句5秒、锁等待1秒，独立确认只读on。补采exit0、timedOut=false、aborted=false、stdoutTruncated=false、stderr为空，finally关闭连接，无遗留作业。PT原/候选往返29/5ms、SOC原/候选4/4ms，都是规划命令往返，不是业务耗时。不把两批数字冒充同一轮完整原始输出。

## 判断与后续边界

**已观察**：本输入下，移除已确定真假的OR-null包装及未启用过滤后，相关SubPlan消失、出现独立Semi Join与并行药品扫描，估算成本明显下降；药名扫描仍存在。

**逻辑依据**：性别与年龄参数均非null，相应null分支恒false；其他可选参数均null，相应可选过滤恒true。候选保留两个独立EXISTS和相同ILIKE模式、数字正则、整数转换、包含边界、COUNT DISTINCT primaryid、PT/SOC关联与排序；仅连续重编号分面limit参数。六条文本/参数完整交接值及根会话复算结果见下方附录。

**未验证**：真实结果相等、实际业务耗时、所有其他参数组合、坏年龄数据/整数溢出及求值次序异常、缓存与I/O、运行时并行worker是否可用、真实负载下是否满足60秒。不能称性能修复完成。

生产改写与索引均未实施，不静默改变药名匹配或去重口径。用户已批准后续有界真实验证，执行状态及结果以 [FAERS-SQL-LIVE-VALIDATION.md](FAERS-SQL-LIVE-VALIDATION.md) 为准；本报告仍只作为计划比较证据，不将后续结果混入本轮规划器估算。

## 已执行SQL文本与绑定值

以下为子会话已执行并交接的文本，不在此执行。根会话在落盘前逐项复算六个哈希，均与交接值一致。算法为 SHA256(UTF8(JSON.stringify({text,values})))，对象键按text、values排列；文本按下方单行保留，无额外换行。

### count baseline

SHA-256: `c1b932903fadea46dde0d574cf40b711118769c973105b4454cf90ebb3313c30`

```sql
SELECT COUNT(DISTINCT d.primaryid) AS report_count FROM faers_raw.drug d WHERE d.drugname ILIKE $1 AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM faers_raw.demo fs WHERE fs.primaryid = d.primaryid AND fs.sex = $2)) AND (($3::text IS NULL AND $4::text IS NULL) OR EXISTS (SELECT 1 FROM faers_raw.demo fa WHERE fa.primaryid = d.primaryid AND fa.age_in_years ~ '^[0-9]+$' AND ($3::text IS NULL OR CAST(fa.age_in_years AS integer) >= CAST($3 AS integer)) AND ($4::text IS NULL OR CAST(fa.age_in_years AS integer) <= CAST($4 AS integer)))) AND ($5::json IS NULL OR EXISTS (SELECT 1 FROM faers_raw.demo fy WHERE fy.primaryid = d.primaryid AND fy.year IN (SELECT v.value FROM json_array_elements_text($5::json) AS v))) AND ($6::json IS NULL OR EXISTS (SELECT 1 FROM faers_raw.demo fc WHERE fc.primaryid = d.primaryid AND UPPER(fc.reporter_country) IN (SELECT UPPER(v.value) FROM json_array_elements_text($6::json) AS v))) AND ($7::json IS NULL OR UPPER(d.route) IN (SELECT UPPER(v.value) FROM json_array_elements_text($7::json) AS v)) AND ($8::json IS NULL OR UPPER(d.dose_form) IN (SELECT UPPER(v.value) FROM json_array_elements_text($8::json) AS v)) AND ($9::text IS NULL OR EXISTS (SELECT 1 FROM faers_raw.indi fi WHERE fi.primaryid = d.primaryid AND fi.indi_drug_seq = d.drug_seq AND fi.indi_pt ILIKE $9))
```

绑定值：

```json
["%SEMAGLUTIDE%","Female","18","65",null,null,null,null,null]
```

### count candidate

SHA-256: `8c5d7b94130aa5636fb67c81008a5893365b50b2357ef5e267cacefae54661e6`

```sql
SELECT COUNT(DISTINCT d.primaryid) AS report_count FROM faers_raw.drug d WHERE d.drugname ILIKE $1 AND EXISTS (SELECT 1 FROM faers_raw.demo fs WHERE fs.primaryid = d.primaryid AND fs.sex = $2::text) AND EXISTS (SELECT 1 FROM faers_raw.demo fa WHERE fa.primaryid = d.primaryid AND fa.age_in_years ~ '^[0-9]+$' AND CAST(fa.age_in_years AS integer) >= CAST($3::text AS integer) AND CAST(fa.age_in_years AS integer) <= CAST($4::text AS integer))
```

绑定值：

```json
["%SEMAGLUTIDE%","Female","18","65"]
```

### PT baseline

SHA-256: `3f9d6df5e47dc48dc90ed16fc09c4055b0b569a83ac65970c60267bb0d962f31`

```sql
SELECT UPPER(r.meddra_pt) AS label, COUNT(DISTINCT d.primaryid) AS report_count FROM faers_raw.drug d JOIN faers_raw.reac r ON d.primaryid = r.primaryid WHERE d.drugname ILIKE $1 AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM faers_raw.demo fs WHERE fs.primaryid = d.primaryid AND fs.sex = $2)) AND (($3::text IS NULL AND $4::text IS NULL) OR EXISTS (SELECT 1 FROM faers_raw.demo fa WHERE fa.primaryid = d.primaryid AND fa.age_in_years ~ '^[0-9]+$' AND ($3::text IS NULL OR CAST(fa.age_in_years AS integer) >= CAST($3 AS integer)) AND ($4::text IS NULL OR CAST(fa.age_in_years AS integer) <= CAST($4 AS integer)))) AND ($5::json IS NULL OR EXISTS (SELECT 1 FROM faers_raw.demo fy WHERE fy.primaryid = d.primaryid AND fy.year IN (SELECT v.value FROM json_array_elements_text($5::json) AS v))) AND ($6::json IS NULL OR EXISTS (SELECT 1 FROM faers_raw.demo fc WHERE fc.primaryid = d.primaryid AND UPPER(fc.reporter_country) IN (SELECT UPPER(v.value) FROM json_array_elements_text($6::json) AS v))) AND ($7::json IS NULL OR UPPER(d.route) IN (SELECT UPPER(v.value) FROM json_array_elements_text($7::json) AS v)) AND ($8::json IS NULL OR UPPER(d.dose_form) IN (SELECT UPPER(v.value) FROM json_array_elements_text($8::json) AS v)) AND ($9::text IS NULL OR EXISTS (SELECT 1 FROM faers_raw.indi fi WHERE fi.primaryid = d.primaryid AND fi.indi_drug_seq = d.drug_seq AND fi.indi_pt ILIKE $9)) GROUP BY UPPER(r.meddra_pt) ORDER BY report_count DESC, label ASC LIMIT $10
```

绑定值：

```json
["%SEMAGLUTIDE%","Female","18","65",null,null,null,null,null,"50"]
```

### PT candidate

SHA-256: `11264dc69aa7494090f2118d5ee729bb791f12543cd5adf7011691c5ee8af3d4`

```sql
SELECT UPPER(r.meddra_pt) AS label, COUNT(DISTINCT d.primaryid) AS report_count FROM faers_raw.drug d JOIN faers_raw.reac r ON d.primaryid = r.primaryid WHERE d.drugname ILIKE $1 AND EXISTS (SELECT 1 FROM faers_raw.demo fs WHERE fs.primaryid = d.primaryid AND fs.sex = $2::text) AND EXISTS (SELECT 1 FROM faers_raw.demo fa WHERE fa.primaryid = d.primaryid AND fa.age_in_years ~ '^[0-9]+$' AND CAST(fa.age_in_years AS integer) >= CAST($3::text AS integer) AND CAST(fa.age_in_years AS integer) <= CAST($4::text AS integer)) GROUP BY UPPER(r.meddra_pt) ORDER BY report_count DESC, label ASC LIMIT $5
```

绑定值：

```json
["%SEMAGLUTIDE%","Female","18","65","50"]
```

### SOC baseline

SHA-256: `09519c4b72a55451a665abdb3e6cd79660e51499a4ac9def5d37d039b3b19d62`

```sql
SELECT UPPER(m.soc_name) AS label, COUNT(DISTINCT d.primaryid) AS report_count FROM faers_raw.drug d JOIN faers_raw.reac r ON d.primaryid = r.primaryid JOIN faers_raw.meddra_pt2soc m ON r.meddra_pt = m.pt_name WHERE d.drugname ILIKE $1 AND ($2::text IS NULL OR EXISTS (SELECT 1 FROM faers_raw.demo fs WHERE fs.primaryid = d.primaryid AND fs.sex = $2)) AND (($3::text IS NULL AND $4::text IS NULL) OR EXISTS (SELECT 1 FROM faers_raw.demo fa WHERE fa.primaryid = d.primaryid AND fa.age_in_years ~ '^[0-9]+$' AND ($3::text IS NULL OR CAST(fa.age_in_years AS integer) >= CAST($3 AS integer)) AND ($4::text IS NULL OR CAST(fa.age_in_years AS integer) <= CAST($4 AS integer)))) AND ($5::json IS NULL OR EXISTS (SELECT 1 FROM faers_raw.demo fy WHERE fy.primaryid = d.primaryid AND fy.year IN (SELECT v.value FROM json_array_elements_text($5::json) AS v))) AND ($6::json IS NULL OR EXISTS (SELECT 1 FROM faers_raw.demo fc WHERE fc.primaryid = d.primaryid AND UPPER(fc.reporter_country) IN (SELECT UPPER(v.value) FROM json_array_elements_text($6::json) AS v))) AND ($7::json IS NULL OR UPPER(d.route) IN (SELECT UPPER(v.value) FROM json_array_elements_text($7::json) AS v)) AND ($8::json IS NULL OR UPPER(d.dose_form) IN (SELECT UPPER(v.value) FROM json_array_elements_text($8::json) AS v)) AND ($9::text IS NULL OR EXISTS (SELECT 1 FROM faers_raw.indi fi WHERE fi.primaryid = d.primaryid AND fi.indi_drug_seq = d.drug_seq AND fi.indi_pt ILIKE $9)) GROUP BY UPPER(m.soc_name) ORDER BY report_count DESC, label ASC LIMIT $10
```

绑定值：

```json
["%SEMAGLUTIDE%","Female","18","65",null,null,null,null,null,"50"]
```

### SOC candidate

SHA-256: `1b65a5202741620f61944f6cf73acd19fa4a37a2b44d57a38f3f6fbec2e1ce94`

```sql
SELECT UPPER(m.soc_name) AS label, COUNT(DISTINCT d.primaryid) AS report_count FROM faers_raw.drug d JOIN faers_raw.reac r ON d.primaryid = r.primaryid JOIN faers_raw.meddra_pt2soc m ON r.meddra_pt = m.pt_name WHERE d.drugname ILIKE $1 AND EXISTS (SELECT 1 FROM faers_raw.demo fs WHERE fs.primaryid = d.primaryid AND fs.sex = $2::text) AND EXISTS (SELECT 1 FROM faers_raw.demo fa WHERE fa.primaryid = d.primaryid AND fa.age_in_years ~ '^[0-9]+$' AND CAST(fa.age_in_years AS integer) >= CAST($3::text AS integer) AND CAST(fa.age_in_years AS integer) <= CAST($4::text AS integer)) GROUP BY UPPER(m.soc_name) ORDER BY report_count DESC, label ASC LIMIT $5
```

绑定值：

```json
["%SEMAGLUTIDE%","Female","18","65","50"]
```
