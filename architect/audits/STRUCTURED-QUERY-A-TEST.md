# 结构化查询方案 A：首次真实后端测试

## 范围与结论

来源：用户选择“Agent 理解条件，后端生成 SQL”的方案 A，并要求“测试测试”。本轮只读调用现有本机产品网关，不改业务代码，不开放任意 SQL，不新建穿透通道，不重启服务，不调用模型。参数由根会话手工构造，不能算作产品 Agent 自动选库或提取条件的成功证据。

结论：MIMIC 年龄条件查询通过；FAERS 带药名、性别和年龄的查询在客户端 60 秒预算内未取得结果，不能验收通过，也不能解释为零匹配。两库完整 Agent 适配尚未验证。

## 真实执行证据

受管作业 pwsh-357 已收集，退出码 1；它包含两项串行查询，失败项未被隐去。

| 项目 | 输入 | 结果 |
|---|---|---|
| MIMIC | hospital 基础人群，age 条件 min=18、max=65 | status=observed；基础计数223452，筛选后144937，排除78515；耗时1139 ms；patients.anchor_age字段可用 |
| FAERS | mode=drug，query=SEMAGLUTIDE，filters={sex:Female,ageMin:18,ageMax:65} | 客户端60秒内无响应；记录http=null、REQUEST_FAILED、elapsedMs=60035；没有报告计数或分布可供验收 |

MIMIC 年龄按现有实现的 patients.anchor_age 字段筛选，不擅自解释为每次入院时精确年龄。FAERS 药名采用现有模糊匹配；本次没有取得结果，不能判断该药是否存在、是否匹配为零、或筛选结果是否正确。

## 观察与未知

- FAERS 当前业务路径先校验输入，再生成参数化语句，并在同一连接逐条执行计数与分面查询，见 [tool.ts:130–159](../../packages/taolu/tool-faers/src/tool.ts#L130-L159)。这说明结果可能等待多个语句完成，但尚不能据此确认本次超时根因。
- [预设配置:198–207](../../packages/bundle/taolu-web/presets/fangan/agent.cordis.yml#L198-L207) 声明本地请求300000 ms、网关请求310000 ms；本轮手工HTTP客户端预算60秒。代码配置不等于已核实当前运行进程的实际配置，不通过盲目加长等待掩盖性能问题。
- 未取得数据库执行计划、索引情况或活动查询状态；未确认客户端断开后后端查询是否仍执行。不重复提交同一慢查询，避免叠加负载。
- 本机PATH未找到psql；本轮检查的 `C:/Program Files/PostgreSQL` 目录不存在，没有据此排除其他位置的客户端。没有为诊断安装软件或读取pgAdmin密码。
- 现有 [全库模型探针](../../packages/bundle/taolu-web/tests/full-library-probe.spec.ts) 会执行全库调研并接力生成方案，不适合本次双库小范围测试，因此没有运行。

## 后续进展与未实施提案

用户已选择先做FAERS只读诊断；诊断过程及证据见 [FAERS-READONLY-DIAG.md](FAERS-READONLY-DIAG.md)。范围仅核实连接、状态、统计、索引和不带ANALYZE的EXPLAIN；诊断授权不包含性能修复、新建索引或修改数据库。实际是否取得执行计划以诊断报告为准。

真实Agent验证应使用新的轻量独立探针：真实产品组合和模型，一次自然语言请求，核对MIMIC/FAERS工具调用及参数；只向模型返回允许的聚合数据，隔离DSH_HOME，在执行器拒绝非授权工具，不修改生产配置。新增测试代码或性能修复须另行展示最小计划并确认；不得冒称本轮已完成。
