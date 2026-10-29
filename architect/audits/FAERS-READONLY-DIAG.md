# FAERS 结构化查询超时：只读诊断

## 授权与范围

用户在结构化查询首次测试后选择先排查FAERS超时（回复“A”）。仅诊断连接、活动、统计、索引与不带ANALYZE的EXPLAIN，不运行原完整慢查询，不改代码、索引、数据库对象、全局配置或现有服务，不安装客户端。

原失败输入、60秒客户端预算和MIMIC对照结果见 [首次测试记录](STRUCTURED-QUERY-A-TEST.md)。本报告不将原FAERS请求视为零匹配，也不把诊断请求不符合客户端支持范围解释为业务SQL根因。

## 已取得的事实

- 两次初始诊断认证分别为15ms、16ms；第二次返回PostgreSQL 17.10。只能说明诊断时连接认证快，不能还原原请求的连接时间。
- 第二次连接通过SELECT设置本会话statement_timeout=5s、lock_timeout=1s及default_transaction_read_only=on；再次SELECT核实transaction_read_only=on。该连接在83ms内因诊断活动查询结果检查失败而关闭，退出码1；没有继续执行索引或EXPLAIN。
- 第一轮使用BEGIN READ ONLY，而既有 [query方法](../../packages/taolu/tool-faers/src/postgres-client.ts#L401-L444) 要求有行描述，不是通用事务控制接口；关闭异常连接后改用本次会话默认只读设置，没有修改客户端。
- 第二轮活动查询投影10列，超过 [WIRE_BOUNDS.columns=8](../../packages/taolu/tool-faers/src/wire.ts#L45-L46)，与 [列数检查](../../packages/taolu/tool-faers/src/postgres-client.ts#L602-L606) 的INVALID_RESULT分类吻合。原始异常消息没有保留，不补造完整运行消息，也不据此宣布驱动缺陷。后续诊断只减少字段，不扩大安全上限或通过JSON打包绕过它。
- 本机3180进程为41124，运行node+tsx及 [apps/cli/src/bin.ts](../../apps/cli/src/bin.ts)，实际启动参数profile=taolu、port=3180；未执行重启。
- [部署覆盖配置](../../.dsh-taolu-home/profiles/taolu/cordis.patch.yml#L25) 声明faers.requestTimeoutMs=300000。网关的 [FAERS_CONFIG](../../packages/host/taolu-gateway/src/index.ts#L372-L377) 读取该组合配置，客户端上轮只等60秒；未直接读取当前运行进程的已解析配置值，不能把配置文件值当成内存取证结果。

## 完成的只读诊断

将活动查询投影减少为8列、表元数据8列、索引3列、EXPLAIN1列后，沿用同一客户端及凭据导入器的诊断成功，退出码0、无超时或中断；连接认证17ms，全连接及诊断285ms，finally已关闭连接。这个285ms是诊断时间，不是完整业务查询时间。没有扩大客户端安全上限；诊断命令未生成脚本或数据文件，也未新增客户端依赖或数据库对象。根会话仅更新诊断文档。

会话独立确认transaction_read_only=on，statement_timeout=5s、lock_timeout=1s；只使用SELECT和不带ANALYZE的EXPLAIN。最初两次失败属于诊断调用不符合现有客户端支持范围，不是本次业务超时根因证据。

### 活动与表规模

活动快照耗时5ms，当前账号可见且符合本数据库活动/旧FAERS语句过滤条件的结果为空。没有看到上轮残留FAERS查询或锁等待；不能据此断言所有账号会话均可见，或重建上轮客户端断开后的执行情况。

| 表 | pg_class.reltuples估计行数 | relpages |
|---|---:|---:|
| drug | 95,022,912 | 1,445,584 |
| demo | 19,693,364 | 546,752 |
| reac | 58,889,832 | 851,288 |
| indi | 47,095,592 | 746,840 |
| meddra_pt2soc | 41,838 | 551 |

表元数据往返168ms。这些是目录估计，不是本轮COUNT精确计数。五表的pg_stat_user_tables记录中n_live_tup/n_dead_tup/n_mod_since_analyze均为0，last_analyze/last_autoanalyze均为null；不能据此认为表为空或从未ANALYZE，统计重置与导入历史未核实。

### 相关索引

索引元数据往返35ms。本次查询列出的相关索引为：demo的primaryid普通B-tree；drug的upper(drugname)及primaryid普通B-tree；indi与reac各自的primaryid普通B-tree；meddra_pt2soc的pt_code、pt_name、soc_name普通B-tree。本次列表未发现支持药名包含匹配的trigram索引，不将该观察扩大为所有库/分区的索引审计。

### 现有三条业务SQL的执行计划

直接使用现有builder生成的语句和绑定参数，未改写SQL。药名绑定为包含匹配模式，性别Female、年龄18–65，其余可选筛选为null；PT与SOC的结果上限为50。只执行EXPLAIN (FORMAT JSON)，没有执行业务COUNT或EXPLAIN ANALYZE。

| 语句 | EXPLAIN往返 | 顶层estimated total cost | 主要计划 |
|---|---:|---:|---|
| count | 42ms | 1,635,127,083.97 | drug Seq Scan，输出估计1,481行；两个demo相关EXISTS子计划使用idx_demo_primaryid，分别过滤性别和年龄 |
| PT | 7ms | 1,636,010,654.94 | 相同drug扫描与两个demo子计划；Nested Loop连接reac的idx_reac_primaryid；连接估计242,005行，聚合估计4,064组，再排序并取50 |
| SOC | 6ms | 1,638,376,564.87 | 相同drug子树并连接reac，再通过idx_pt_name连接meddra_pt2soc；第二次连接估计398,328行，聚合估计27组，再排序并取上限 |

共同drug子树的estimated total cost为1,635,126,998.56，占三条计划的大部分估算成本。两个demo子计划分别估算每次返回1行、cost8.58和8.60。规划器cost是相对单位，不是毫秒；没有测真实扫描行数、循环次数、I/O或实际耗时，不能把估算直接当成执行事实。

## 诊断判断与边界

**观察**：认证快；当前可见活动快照为空；现有三条计划均选择drug顺序扫描，并带两个demo相关子计划；本次ILIKE包含匹配计划未采用现有upper(drugname)普通B-tree。

**推断**：优先性能嫌疑是大表包含匹配扫描及相关筛选计划，而不是当前无法连接数据库；计数本身已经有高成本计划，不仅是返回分面多。三条语句按顺序执行且重复该子树，有累计开销风险。尚未证明这是上轮60秒等待的唯一根因。

**未知**：完整业务实际耗时、匹配数、各阶段真实时间、真实循环和buffer/IO；上轮是否曾有锁等待；当前运行进程已解析的超时值；统计重置历史。既有源码注释约100秒只作历史材料，不当本轮测量。

## 后续进展与未实施建议

1. 用户已确认进行只读等价SQL方案对比，进展与结果见 [FAERS-SQL-PLAN-COMPARE.md](FAERS-SQL-PLAN-COMPARE.md)。范围保持药名包含匹配、独立性别/年龄EXISTS、报告去重及上限不变，仅比较移除本例未启用筛选和OR-null包装后的计划。估算成本降低不是实际性能验收，不直接替换生产SQL。
2. 如果仍需大量扫描，再评估pg_trgm及匹配索引。新增索引会占磁盘并产生构建负载，需另行确认扩展、容量、并发建索引方式与回滚；本轮未检查扩展可用性或执行任何DDL。

不推荐只把客户端60秒延长当成优化；不需要为本次诊断扩大8列上限或修改客户端。未经后续确认，不进行性能修复、建索引、重跑完整业务查询或Agent模型测试。

## 相关施工点位

- [tool.ts:130–159](../../packages/taolu/tool-faers/src/tool.ts#L130-L159)：连接、三条业务语句按顺序执行及最终关闭。
- [sql.ts:201–223](../../packages/taolu/tool-faers/src/sql.ts#L201-L223)：drug模式下计数、PT、SOC三条参数化语句；本轮参数与首次测试相同，maxRows=50。
- [postgres-client.ts:579–598](../../packages/taolu/tool-faers/src/postgres-client.ts#L579-L598)：服务端SQLSTATE错误映射为SOURCE_UNAVAILABLE；不能把本地INVALID_RESULT误作服务端SQLSTATE。
