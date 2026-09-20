# 方案答疑 MVP 收尾计划

状态：提案，等待用户批准恢复执行。来源：REQ-QA-001～003、用户“不要过度工程化，先实现mvp”、REVIEW-QA-UI-001 与 FIX-QA-UI-001 复审。

## 交付结果

内部方案人员可以打开“方案答疑”，只填方案正文、只填客户问题或同时填写两项；系统经标准会话路径调用真实 `qa_answer`，在右栏展示答复、转办去向、依据、边界和限制。MVP 不新增模型路由、HTTP 服务、数据库、持久草稿、跨模块调度或导出。

## 当前事实与缺口

- 已确认：Host 包有 `qa_answer`、`qa_triage`、`qa_phenotype_source`、`qa_knowledge` 和 `taoluQa` 投影；本地规则结果与 qa-service CLI 的 demo-plan 逐项一致。
- 已确认：QA 页面及左右栏入口已有实现，独立审查判定 R1～R5 修复成立。
- 当前观察：R7 的错误并发提示已从三个生产文件删除；实现者随后损坏了 `tests/qa-workspace.client.spec.tsx` 的 UTF-8 内容，类型检查未通过，因此整改没有完成。
- 未知：真实浏览器中模型是否稳定选择 `qa_answer`，两种单一入口及 A/B 会话结果是否隔离。没有运行证据就不接受 UI。
- 已知缺口：当前 QA Host 只接受 qa-service 的 `engine=local`；REQ-QA-001 中 `ctx.llm` 模型路径尚未实现，MVP 必须明确显示本地规则引擎，不能把本次交付说成模型路径完成。

## 任务 DAG

| ID | 前置与消费产物 | 写入者 | 解锁与产物 | 独立审查与最终验收 |
|---|---|---|---|---|
| QA-MVP-REPAIR-001 | 当前 FIX-QA-UI-002 基线；损坏前测试语义；R1～R7报告 | 原实现者 59b788bc（DeepSeek Flash） | 用户批准后绑定；只恢复一个测试文件的 UTF-8、保留中英边界场景、完成 R7 删除；产物为可测试源码 | 完成后停写并 scope check；不得自验收 |
| QA-MVP-REVIEW-001 | REPAIR 实际 diff、两份冻结基线、风险测试输出 | fe1339d0（DeepSeek Flash，只读） | REPAIR 停写后解锁；给出可接受/需修改/阻塞 | 复核 R1～R7 无回退；测试不能把缺陷固化为期望 |
| QA-MVP-BROWSER-001 | REVIEW 可接受；当前 Client 构建；隔离 taolu profile | DeepSeek Flash 写测试；架构师托管构建/服务 | 冻结浏览器测试文件后：打开 QA、仅方案、仅问题、结果/依据、A/B 会话结果隔离；记录真实截图/GIF | 独立审查浏览器输出与服务端投影；架构师核总 diff、范围和实际页面后验收 |

共享工作树串行执行。REPAIR、REVIEW、BROWSER 不并行写。当前扩展模块任务不能修改 QA 文件。

## 逐文件计划

### QA-MVP-REPAIR-001

| 文件 | 操作 | 唯一目的 |
|---|---|---|
| `packages/client/ui-taolu-research/tests/qa-workspace.client.spec.tsx` | 修复 | 原地恢复合法 UTF-8 和原测试语义；保留仅方案、仅问题、双空、zh/en 30000/30001、真实错误码及 R7 无伪提示场景 |
| `packages/client/ui-taolu-research/src/client/qa-view.ts` | 核查/必要时删除残留 | 不读取 `pending` 推断调用先后 |
| `packages/client/ui-taolu-research/src/client/QaWorkspace.tsx` | 核查/必要时删除残留 | 不显示错误并发提示；计数、守卫、提交使用同一最终字符串 |
| `packages/client/ui-taolu-research/src/client/locales.ts` | 核查/必要时删除残留 | 只保留真实 `qa_answer` 和 MVP 文案 |
| `packages/client/ui-taolu-research/tests/qa-view.client.spec.ts` | 修改 | 同一 latest 在合法 pending 计数下展示一致，不断言不存在的顺序 |
| `packages/client/ui-taolu-research/README.md`、`.zh.md`、`.i18n.yaml` | 修改/重录 | 删除并发能力误述；说明本地草稿易失、Host 上限最终生效、模型路径未完成 |

禁止新增生产文件、store、公共接口、Host 改动、lockfile、数据库或启动逻辑。

### QA-MVP-BROWSER-001

| 文件 | 操作 | 唯一目的 |
|---|---|---|
| `apps/web/tests/taolu-qa-workbench.e2e.ts` | 新增 | 在组装后的 taolu profile 验证 QA 页打开、两种输入、结果、依据和会话隔离 |
| 所属 expected/snapshot 文件 | 新增或重录 | 固定用户可见 QA 状态；不存真实客户资料或凭据 |
| `packages/client/ui-taolu-research/README*` | 仅测试证明现有说法不准时修改 | 文档只陈述已运行的行为 |

浏览器脚本使用合成方案与既有 qa-service fixture，不截图真实客户数据。产品可见 UI 需要优化 GIF；调用 `record-browser-gif` 工作流后产物存于测试/PR证据位置，不进 Session 事实。

## 接口、不变量与停止条件

- 输入：正文与问题至少一项非空；完整提交字符串不超过 UI 预检 30000 字符。更低部署上限仍由 Host 明确拒绝。
- 输出：UI 只呈现 `taoluQa` 的真实 record；无 revision 就不显示；失败码原样展示，不制造错误码。
- 生命周期：沿用标准 tool call/result；取消、失败、中断、完成不同。MVP 不显示投影无法证明的其他调用顺序。
- 草稿：组件本地状态；切页或重挂载可能丢失，界面明确提示。本轮不持久化。
- 全部代表性场景满足即停止，不实现“以后可能需要”。

## 复杂度预算

- REPAIR：生产文件新增 0；业务状态新增 0；模型调用新增 0；持久工件/DB字段/Scheduler/公共接口新增 0；最多 6 个已有生产文件原地修改。
- BROWSER：生产代码新增 0；测试场景 1 份；子代理总数为 1 个写入者 + 1 个独立审查者。
- 删除草稿 store、跨模块调度、导出、历史列表和并发提示的提案；若 MVP 场景不需要，停止。

## 验收场景

1. 仅方案、仅问题、两者都有可提交；双空拒绝；消息精确命名 `qa_answer`，无 `taolu_qa_answer`。
2. 中文和英文最终字符串恰好 30000 放行、30001 拒绝；计数与提交同一字符串。
3. composer 已有草稿、附件或提交占用时不覆盖；草稿易失提示可见。
4. 真实 `PMID_OVER_BOUND`、取消、中断和失败原样显示；不制造 `PMID_LIMIT_EXCEEDED`；不解释 `pending` 顺序。
5. 浏览器中 A/B 会话结果不串线；右栏证据来自投影；无真实浏览器证据即未验收。
