验证：2次最小接口对比。当前错误路径未产生有效流式回复；官方Responses路径1次完整成功。另以只读方式确认用户提供的密钥与现有GLM条目密钥一致，报告不含密钥。
改动：仅本诊断记录及全量任务启动回执中的故障归因；未改CC Switch、Codex、正式应用或用户Excel。
未验证边界：未修配置，未重新通过Codex完整客户端或BrowserOS工具调用验收，未恢复4240个GSE全量核证。

# Codex使用GLM的连接故障诊断

日期：2026-11-30。
范围：用户询问是否为CC Switch配置问题，并提供该服务密钥用于诊断。只读检查本机配置、日志和官方文档，执行2次无用户资料的最小连通性对比；不改全局配置、不切换模型、不更改其他会话的提供方。

## 结论

已确认CC Switch的该GLM条目存在协议与上游地址不匹配。不是“GLM-5.3-flash服务不可用”或“密钥失效”的证据。同一用户密钥直接调用官方正确Responses入口，指定glm-5.3-flash及reasoning.effort=high，返回完整response.completed和文本OK。

错误条目的基础地址用于Anthropic Messages兼容协议，但其CC Switch apiFormat被设成openai_chat。CC Switch因而把OpenAI Chat Completions请求拼到Anthropic基础地址，形成不属于官方该协议的路径。该路径返回HTTP 200但并非有效SSE模型响应；客户端读不到finish_reason，故不断重连。HTTP状态成功不等于模型调用完成。

## 副本与实际请求链

1. Codex当前客户端配置的本机转发地址：`http://127.0.0.1:15721/v1`。
2. CC Switch的Codex代理监听同一端口。实际转发日志是判断本次请求读了哪个条目的依据，不以数据库is_current单一标志代替运行态。
3. 实际命中的GLM条目ID：`420bbe9b-8d2c-49bd-a678-20f40338e99c`，名称`Zhipu GLM`。
4. 该条目配置：base_url=`https://open.bigmodel.cn/api/anthropic`，apiFormat=`openai_chat`。
5. 2026-11-30本地时间16:13、16:17及16:21多次Codex测试的实际转发目标均为：`https://open.bigmodel.cn/api/anthropic/chat/completions`，模型`glm-5.3-flash`。
6. 这是正在被读到的配置；不能只修改另一个同名/英文GLM条目，或仅修改Codex显示模型名，而不确认实际运行态目标。

## 官方说明

以下页面经BrowserOS实际核读，研究页保存证据后关闭。

- `https://docs.bigmodel.cn/cn/guide/develop/openai/introduction`
  - OpenAI Chat Completions基础地址为`https://open.bigmodel.cn/api/paas/v4/`。
- `https://docs.bigmodel.cn/cn/guide/develop/claude/introduction`
  - Claude兼容基础地址为`https://open.bigmodel.cn/api/anthropic`，官方示例请求`/api/anthropic/v1/messages`。
- `https://docs.bigmodel.cn/cn/guide/develop/responses/introduction`
  - 原文：“Response API 的基址是 https://open.bigmodel.cn/api/v1，不是对话补全使用的 https://open.bigmodel.cn/api/paas/v4。”
- `https://docs.bigmodel.cn/cn/coding-plan/tool/codex`
  - 原文：“Codex 需要配置专属的 OpenAI Response 协议端点 https://open.bigmodel.cn/api/v1。”
  - 官方要求wire_api为responses。
  - 官方另说明个人/团队编程套餐与标准API密钥分开管理，不能不经验证就互换。本次用户密钥已实际通过Responses最小调用，不据名称猜其账号产品类型。

## 最小接口对比的实际结果

密钥只在诊断进程内存中使用，未放进参数、报告或诊断文件。仅发送“Reply only OK.”，不发送GEO数据、论文、用户项目代码或其他资料；未跟随重定向，未改变TLS校验。

| 对比项 | 当前CC Switch所用错误路径 | 官方原生Responses路径 |
| --- | --- | --- |
| 路径 | `/api/anthropic/chat/completions` | `/api/v1/responses` |
| 模型 | glm-5.3-flash | glm-5.3-flash |
| HTTP状态 | 200 | 200 |
| Content-Type | application/json | text/event-stream |
| 有效完整流式结束 | 未取得 | response.completed |
| 最终状态 | 非有效Chat Completions流 | completed |
| 文本回复 | 未取得 | OK |
| 思考强度 | 本对比项未另加参数 | high |
| 用时 | 0.11秒 | 1.35秒 |

正确路径的事件包括response.created、response.in_progress、response.reasoning_text.delta、response.output_text.delta及response.completed。不是只看到HTTP 200就判通过。

当前错误路径的JSON完整正文未作为报告证据输出；不推测其内部业务错误码。已足以确认它未提供客户端期待的流式模型事件。

## 应修位置与约束

配置修复任务：只修实际被GLM请求命中的CC Switch条目，使请求协议与官方上游地址配套。对Codex建议采用官方原生Responses接入方式，避免当前错误的Chat到Anthropic拼接。保留glm-5.3-flash和high，不需要以换模型或降低强度掩盖连接问题。

用户本轮要求的是原因调查，尚未要求实际改配置，所以未应用修复。不改其他提供方、全局当前提供方标志或其他并行会话。恢复后必须以新的Codex完整回复、一次实际只读工具调用和运行态转发目标共同核验；单个直连HTTP成功不能替代客户端修复验收。随后再按原4240项队列恢复科研核证。

## 对先前判断的更正

先前只能确认“现有调用链断流”，尚不能归因到模型本身。现在通过正确入口的同模型、同用户密钥、high实测，明确故障位于现有CC Switch接入配置。不能再把本次故障报告为已确认的智谱模型服务中断。

用户Excel未改，仍79种分组、74个GSE；全量科研核证仍未完成。本诊断不是模型配置修复或全量研究完成回执。
