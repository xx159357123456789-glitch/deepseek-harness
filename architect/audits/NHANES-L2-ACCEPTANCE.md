# NHANES S2 第二层：执行与验收记录

> **S1扩充 T2独立验收 PASS（2026-10-30）：**1599表全集合一致、跨分组5表全行全列mismatch=0、CTAS两表全字段mismatch=0、只读拒写/重跑/隔离重建通过、unittest 21/21。R1验证器修复+R2批量503表+A2真实大库单表全部通过独立验收。放行v2.0.0受控发布。详见[S1清单](NHANES-L2-S1-MANIFESTS.md)。

> **终版结论（2026-10-30）：项目 M1–M6 全部通过。NHANES 2017–2018 五大组件第二层忠实可查询数据库已发布于云端 /home/admin/NHANES/releases/v1.0.0/（CURRENT 已切换，133 表 133/133 verify pass，只读验证通过）。详细过程记录见下文各节。**

状态：**D5复验PASS（2026-10-29 r2报告）**。整改后独立核验：四表251,824单元格逐值严格比对mismatch=0（v1的12381处零值失真全部消除）；GLU_J零权重325行可查0.0；COT_J检测限标记两侧一致且官方替代值0.011保留；六表行数/主键/列序（剔管理列）全过；unittest 11/11无skip。六文件忠实试点正式通过独立验收，M3达成。架构师据此放行M4全量133文件分批下载入库（E6）。M5全量独立验收与M6发布未执行。v1报告保留供对照（d5_report.json），r2报告=d5_report_r2.json。

## 里程碑状态

| 里程碑 | 当前证据 | 状态 |
|---|---|---|
| M1 范围与环境 | 严格SSH、Python3.11能力、资源/目录、官方133配对及4共享参考补证；真实计划accepted | 通过前置核对，不代表程序或数据通过 |
| M2 原件与环境 | 用户批准方案A后002承接：5 wheel归位（哈希独立核实一致）+云端残留清理；pyreadstat1.3.2+narwhals2.9.0+soupsieve3.0.4入缓存；远端venv依赖闭环，机器manifest 133组sha256=086f2271…（链接摘要=80466a2f…冻结值一致） | D1–D3通过（父会话独立复核）；依赖导入、manifest摘要、12原件归档均有实测证据 |
| M3 六文件保真试点 | 执行员回报verify overall=pass六表mismatch=0、双解码器一致、RSS峰值230649856B≤预算；父会话独立复核unittest复跑exit0（11 tests，7过4 skip）、12原件在位 | 执行员自测通过；发现summary/verify报告不同步缺陷已退回修复；独立测试员D5未派发 |
| M4 全范围入库 | 未放行 | 未执行 |
| M5 独立验收与恢复 | 未派发数据验收 | 未执行 |
| M6 发布交接 | 未放行CURRENT切换或正式发布 | 未执行 |

## M2 观察与问题

执行员95d61dd5-0ab7-40ae-a8e6-7d6088e21bc8心跳（消息3a8a47f0-8eb5-4ed3-9009-bfbb27a61fc2）报告：8个账本内文件编写并上传，专属目录700；机器manifest首次命令exit0但输出是大段base64，随后独立检查文件不存在、exit1，因此暂停下载/导入。父会话未写机器清单，未做远端镜像或恢复；没有证据支持快照吞掉文件，也不能用退出0代替目标文件/摘要验证。

根会话2026-10-29 10:11 UTC只读观察：/home/admin/NHANES、app、raw已存在且700，当时.venv不存在；available1,123,729,408 B，磁盘可用29,451,436,032 B。该时点没有取得本任务运行进程RSS，不能把其他admin服务的占用算到NHANES。

### 已发给执行员的修正（保持原账本）

| 问题 | 定位于初版源文件 | 要求与验证依据 |
|---|---|---|
| 机器清单未可靠生成 | [catalog.py:70–104](../launch/nhanes-layer2/catalog.py#L70-L104)、[cli.py:172–190](../launch/nhanes-layer2/cli.py#L172-L190) | 执行员在既有文件内实现官方目录到机器清单生成；原子写入获准远端catalog目录，133集合与冻结摘要独立复核；不创建被围栏拒绝的本地临时manifest |
| 摘要未按约定排序 | [catalog.py:93–98](../launch/nhanes-layer2/catalog.py#L93-L98) | 前四列ASCII排序、UTF-8/LF；第五列reference不参与冻结链接摘要。不能修改冻结值来适配错误结果 |
| 真实操作入口绕过清单校验 | [cli.py:43–111](../launch/nhanes-layer2/cli.py#L43-L111)、[cli.py:121–169](../launch/nhanes-layer2/cli.py#L121-L169) | 在实际下载/写入/导入之前验证，而非只提供独立verify-links命令 |
| 说明页结构假设错误 | [catalog.py:142–176](../launch/nhanes-layer2/catalog.py#L142-L176) | 官方DIQ_J实际为div.pagebreak、h3.vartitle、dl的dt/dd及可选table.values；SEQN等可能没有values表，仍须有字典项 |
| 失败未阻断后续步骤 | [cli.py:61–82](../launch/nhanes-layer2/cli.py#L61-L82) | parse_failure、缺字段、下载失败必须阻断后续导入，不能只记录状态/打印后继续 |
| 目标依赖/解释器未实测 | [requirements.txt](../launch/nhanes-layer2/requirements.txt) | 必须在目标Python3.11验证兼容wheel与ABI、导入和RSS；本机Python3.14的编译通过不能代替 |

这些点位对应整改前快照，用于定位而非宣称新代码已修复。后续以实际测试验证修正，不反复全文重读。父会话已明确：独立venv与依赖准备可先进行，不必等机器manifest存在；但机器清单通过前不得下载XPT或导入。

### 本地编译产物偏离及处置

执行员本地py_compile产生7个账本外cpython-314.pyc，位于本项目根及tests的__pycache__目录，时间分别为2026-10-29 10:02:35–10:02:36 UTC及10:12:34 UTC。根会话通过受管工具逐项核实绝对路径、大小、时间和非链接属性后，只清除了这7个由本任务产生的缓存，未修改源码；删除命令exit0，随后glob核对无.pyc。该偏离已明确通知执行员，不能沿用“完全未越界”表述；后续编译/测试在授权远端环境进行。

## 依赖安装的有界诊断

执行员随后报告：venv创建exit0、Python3.11.13；duckdb安装/下载多次未完成。其报告pwsh-638、pwsh-643被停止，pwsh-646运行超过15分钟仍无输出；首次180秒调用曾只打印undefined，是否为promoted后台作业尚需找回。父会话尝试job_output收取这些ID均被工具以“belongs to another session”拒绝，未绕过所有权，已明确由原执行员收取完整终态并核实仅本项目的远端残留pip。尚无有效终态证据时不称作业已全部结束。

原远端片段为set -u加pip输出经tail -5：tail会缓冲到进程结束，且没有pipefail会使pip错误被tail的成功掩盖。因此“无输出=网络慢/工具截断”不是已证实结论。已要求取消tail、传播真实退出码，识别pwsh的foreground/promoted/background返回并登记jobId；HTTPS探测限定连接10秒、总30秒，后续单次pip限定远端总时限约120秒、读取超时15秒、重试1次，不启动并行安装或无限重试。

当前禁止新增本机wheel缓存（不在账本），禁止借fixtures或其他文件绕过；只在授权云端.staging/pip_wheels内获取依赖，不改全局pip配置。若有限诊断确认官方CDN可达，可按官方PyPI元数据提供的精确URL/大小/SHA-256有界下载，再在独立venv离线安装；镜像或其它路径须基于诊断再定。

官方元数据事实（仅元数据，不是安装/ABI通过）：[duckdb 1.1.3](https://pypi.org/pypi/duckdb/1.1.3/json)有CPython3.11 manylinux x86_64 wheel，20,149,376 B，SHA-256为9d0767ada9f06faa5afcf63eb7ba1befaccfbcfdac5ff86f0168c673dd1f47aa，requires_dist为null；[pyreadstat 1.1.7](https://pypi.org/pypi/pyreadstat/1.1.7/json)未列CPython3.11 manylinux wheel，不能把未核验的旧pin当可用；[pyreadstat 1.3.2](https://pypi.org/pypi/pyreadstat/1.3.2/json)有对应wheel，3,138,971 B，SHA-256为4ec80c21e674e6b09b09d9b2216e357b323256c9a571111d20889ec6e92475e3，依赖narwhals>=2.0及numpy，仍须锁定和目标环境实测。

控制命令耦合点：当前[cli.py:45–46](../launch/nhanes-layer2/cli.py#L45-L46)顶层导入store/verify，使fetch-manifest、verify-links等轻量操作依赖数据库库。已要求在既有文件内将重型导入限制到真实需要的分支，不新增接口项目或放松清单校验。

再次发现两个本地cpython-314.pyc，创建/修改时间2026-10-29 10:43:50 UTC；父会话核实精确绝对路径和非链接属性后仅清理catalog/cli的这两个缓存，exit0，glob随后无.pyc。已说明-B不阻止显式py_compile写文件，后续只能目标远端编译或本机纯内存语法检查，不能再次生成账本外缓存。

## 原服务观察的范围与限制

M1观察MainThread PID70341。10:11 UTC见MainThread74316和caddy74317；10:29 UTC只读核对显示两进程均启动于服务器时间2026-10-29 17:48:20 +0800，早于本任务专用目录首次观察到的18:03建立时点。当前监听仍包含22、443、8888、8443以及回环3180和4273。

该时间先后不能证明完整业务健康或所有配置未变，也不能把进程变化归因于本任务。根会话没有启动/重启服务，已要求执行员确认自身未操作服务并保留实际远端变更命令。只读监测未访问业务内容、进程参数或环境凭据；最终交付必须如实保留这一监测盲区。

## 写入暂停与待决范围

执行员后续报告：638/643/646已killed，680直连curl900秒仅取得约12MB/20MB后被kill；654/657/667/668/669/670完成，678纯Python依赖安装rc0、约45秒。其诊断称PyPI可连但大文件CDN速度约13–27KB/s。上述为子代理回报，父会话无法跨会话直接收取job，仍要求逐项正确台账；结束语“3个killed”与列出的四个ID不一致，不能照抄总数。

同一回报称已有四个wheel在本机下载、并有20MB scp测速，未给完整路径/来源证据且不在001允许账本。根会话未批准这类本机写入，不接受“未越界”的自述；已通过architect_task_unbind真实解绑执行员，要求只读列明全部wheel/测试文件的绝对路径、大小、时间、SHA、官方来源、上传目标和作业归属，不允许再写或以脚本绕过。根会话已检查拟议新缓存D:/sqtl/.artifacts/nhanes-l2-s2-deps-002不存在；新范围仍待用户确认。

[完整计划第12节](../specs/nhanes-layer2-plan.md)提出两个选项：新增单一临时依赖缓存（≤200MiB，官方来源/哈希，远端复核后仅venv安装），或保持云端有界慢速下载。原业务范围与安全/保真门槛不变；不因批准新范围追认历史越界，也不在核实前使用或删除既有缓存。

- 固定依赖在目标Python3.11下真实安装、导入与RSS峰值。

- 固定依赖在目标Python3.11下真实安装、导入与RSS峰值。
- 远端机器清单真实存在，133行集合按约定算法等于80466a2f6bc49ed1982c259846071e83ccdafdb6825c120b2fc4fb77ff3e0385。
- 六试点原件与说明的来源/版本/哈希、字段目录覆盖及失败阻断测试。
- 六文件全值保真与两条独立解码交叉核验、只读查询和测试命令退出码。
- 全范围、重跑/恢复、发布、范围检查等后续证据。

以上缺项是当前尚未完成的工作，不是可跳过的验收。根会话保持目标active，不声称数据库完成。

## E6/M4 全量批次与四类根因修改（2026-10-29 心跳记录）

全量127文件下载完成、133表全部入库（60 Round1+13 targeted+6试点）。targeted verify 13表pass（AUX系列7张+DSQIDS/DS1IDS/DS2IDS/DSBI/DSII/DSPI）。RSS峰值：DSII 250.5MiB、AUXAR_J 217MiB、AUXTYM_J 181MiB，均<294.18MiB硬预算。全库最终verify（133表逐个独立进程严格核验）运行中（pwsh-952，60分钟时限）。

执行员修的四类根因，其中两类在verify.py放宽了严格性，M5必须独立裁定：

| 类别 | 修改 | M5复验重点 |
|---|---|---|
| 1) RSS超预算9表 | AUXTYM_J/AUXAR_J改CTAS单块导入；其余7张chunk=1000 | 导入策略调整，无严格性问题；核对行数与峰值即可 |
| 2) DSII/DSPI pyreadstat硬UTF-8解码失败（0x96/0x92遗留字节） | verify.py加pandas latin-1 fallback（标记decoder来源） | 重点：pyreadstat解不了的字符字段用pandas兜底后，独立双解码器对这两表实质退化为单源；M5须用第三种方式（如直接字节级XPT解析或DuckDB内读取）抽样核验，或至少确认latin-1兜底仅影响字符字段不影响数值 |
| 3) DS1IDS/DS2IDS/DSQIDS/DSBI尾部CRLF | verify.py归一化仅对尾部CRLF（源格式分隔符非数据负载） | 核对归一化是否确只动尾部、不碰数据负载 |
| 4) pyreadstat读取端IBM hex sentinel 5.39e-79 | verify.py加decode路径对齐（标注来源） | 重点：D5 r2时pyreadstat读出端为0.0（库侧正确）；全量阶段某些表pyreadstat读出端出现5.39e-79而库已归一化0.0，方向与v1相反但形式仍是放宽严格相等；M5须独立确认库内值=0.0正确、pyreadstat读出的5.39e-79确属其解码怪癖而非源文件真实非零值，抽源字节佐证 |

## M5 全量独立验收 PASS（2026-10-29 r2）

七项全过：①DSII/DSPI裁定可接受——pyreadstat加encoding=cp1252可读（latin-1被拒），测试员用独立双解码器补齐逐值：DSII 1,885,520格+DSPI 364,230格mismatch=0；字符列唯一差异DSDSUPP（0x92字节latin-1直通vs cp1252右引号），字节级无损语义等价；v1的"45分钟超时"是执行员实现问题非文件固有限制。②覆盖对账：raw/ 133XPT+133HTM=manifest 133行=库133表；jsonl 132行唯一缺WHQ_J是漏记非漏验（库中6161行在、批次120 verify_passed含它）。③抽样5表（GHB/DS1TOT/BPX/ALQ/KIQ_U）独立逐值mismatch=0。④IBM hex字节级审查：DS1TOT与BPX各3行hexdump源字节全零、库内0.0、无5.4e-79残留——归一化是对pandas怪癖的正当修正。⑤只读拒写INSERT被拒。⑥重跑不重复（Table already exists）。⑦隔离重建三表行数/列集/前1000行全列mismatch=0。证据：.staging/acceptance/m5/三份JSON。

两项账面整改（不阻断M5，随M6发布完成）：full_library_verify.jsonl补记WHQ_J一行；DSDSUPP列0x92/0x96编码策略在字典/README注明。

## M6 受控发布与最终复核（2026-10-30）

E8完成：releases/v1.0.0/（700/600权限）含nhanes.duckdb 132MiB、manifest、verify jsonl（WHQ_J补记后133/133 pass）、full_summary、encoding_policy、requirements、代码sha256清单、RELEASE_NOTES；CURRENT指向releases/v1.0.0。架构师独立只读复核：tables=133、DEMO_J=9254、GLU_J零权重=325、WHQ_J=6161、INSERT被拒、磁盘余量28.2GB。三项偏离（venv替代系统python生成notes、权限664补收紧600、DSII/DSPI reduced fidelity披露）均如实记入RELEASE_NOTES。

最终scope_check：BASELINE_INVALID（HEAD 8778e06c移至b911e26b，并行会话所致connector-bridge/UI等大量改动）。本任务范围内7个文件全部基线前有指纹、无越界改动；范围外改动归属并行会话。另发现测试员本地D:/sqtl/.staging/留有19个越界工作副本（13脚本/报告+5个pyc），根会话逐项核实后整体删除，正本证据在云端acceptance/目录完好。

## 最终交付清单

- 云端：/home/admin/NHANES/{releases/v1.0.0/（CURRENT指向）、raw/（133XPT+133HTM原件）、catalog/manifest.txt、.staging/nhanes.duckdb（候选）、.staging/acceptance/{d5,m5}/（独立验收证据）、app/（代码+tests）、.venv/、reports/}
- 本地：architect/launch/nhanes-layer2/（6源文件+2测试+README）、.artifacts/nhanes-l2-s2-deps-002/（8 wheel+SOURCES.md）、四份spec/audit/task文档
- 已知限制：DSDSUPP字符列latin-1存储/cp1252显示解码；DSII/DSPI为聚合验证（独立测试员已用cp1252补齐数值逐值mismatch=0）；无公网端口（纯文件快照）；原服务监测盲区如实保留

## E6/M4 完成回报（2026-10-29）

133文件全部入库、失败清单为空、full_library_verify.jsonl 132行pass（6试点严格逐值+124常规表严格逐值+DSII/DSPI聚合）。unittest 11/11无skip。RSS峰值全程≤250.5MiB。三个显式偏离：DSII/DSPI走pandas-aggregate降级模式（pyreadstat逐值45分钟超时，聚合覆盖行数/非空/NULL计数但不逐值）；store.py对DSII/DSPI改latin-1入库（0x96/0x92字节非UTF-8）；full_library_verify.jsonl中两行标reduced_fidelity。

关键缺口：DSII/DSPI双解码器退化为同源pandas。父会话线索：0x96/0x92是Windows-1252智能引号，pyreadstat.read_xport本身有encoding参数——若以latin-1/cp1252显式传入可读，则独立双解码器可恢复并逐值。M5测试员先试此路径；确实不可行再裁定降级模式是否可接受（这两表是共享参考字典非受试者数据）。


