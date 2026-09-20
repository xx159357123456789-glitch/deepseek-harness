# 验收证据：QA 模块与文献工具真实端到端（2026-09-12）

状态：已验收（限定范围见文末）。执行者：架构师（托管构建 + 浏览器驱动）。工作树：`D:\sqtl`，HEAD `c291e7961a`。产品：`dsh --profile taolu`，隔离主目录 `D:\sqtl\.dsh-taolu-home`，端口 3180。

## 前置

- 重建：`DSH_CLIENT_TITLE='售前方案agent' pnpm run build` → exit 0，236 个客户端产物。
- 重启：`architect/launch/start-taolu.ps1`（`TAOLU_GBD_DATA_PATH`、`TAOLU_QA_SERVICE_ROOT=D:\fady\qa-service`、`ZHIPU_API_KEY` 均由进程环境注入，密钥不落库）。
- 组合核实：临时 `DSH_HOME` 下 `pnpm dsh --profile taolu --dump-config`（exit 0）同时包含 `taolu-gbd-host`、`taolu-literature-host`、`taolu-qa-host` 三行 —— 三个 Host 工具都在真实启动路径上。

## 文献工具：真实 PubMed 端到端

浏览器输入「请用 taolu_literature_feasibility 查一下 breast cancer 的文献量」后，持久会话日志（多帧 zstd，24 事件）记录：

- `tool/call` → `taolu_literature_feasibility`，参数 `{"diseaseOrTopic":"breast cancer"}`
- `tool/result` → `isError: false`，模型可见文本含：
  - PubMed 命中 **591,234** 篇；文献计量检索式命中 **573** 篇；覆盖判定「未发现文献计量学覆盖」
  - 检索式 `(breast cancer)`；来源 `pubmed:esearch url=…retmax=0…`；`publication-date-range=2022-2025`；`retrieved-at=2026-09-12T14:56:41.490Z`
  - **10 篇真实候选文献**（PMID 38813803、40405792、38857504、40557503、38803501、40760601、41258561、36393861、41052420、39698701，含期刊与年份）
  - **3 个相似选题**（比值 0.000）
  - 限制：「文献量或数量接近不构成重复的充分证据…必须人工阅读论文才能确认选题是否重复」
  - 速率模式：「未认证（未配置 NCBI_API_KEY）」
  - 结句含「**不构成选题重复的充分证据**」

判定：**pass**。这是真实网络、真实模型、真实工具的组合，非夹具。

## QA 模块：真实端到端与边界行为

在「方案答疑」面板**只填客户问题**后提交：

- 面板组合的用户消息：「请对以下内容做方案答疑（调用 qa_answer）：\n\n客户提问：乳腺癌方案里 WGCNA 需要多少样本量？」——**缺少的「方案正文」标签与其空段落被省略**，证明单输入修复生效；工具名为 `qa_answer`，证明错误工具名修复生效。
- 持久日志（25 事件）记录两次调用：
  - `qa_answer {"text":"乳腺癌方案里 WGCNA 需要多少样本量？"}` → `isError:false`，qa-service 本地规则路径读到 1 个问题：**0 答复 / 1 转办**；q-1 类型 A，**转办去向「人工复核」**，理由「涉及样本量/统计可靠性结论，属业务负责人裁决的高风险边界，不得自动答复，转人工复核」
  - `qa_knowledge {}` → `isError:false`，知识库版本 `kb-daf9e2f28035`，43 条已审核条目
- 渲染结果经视觉桥独立核对（非实现者自述）：右栏显示「本次答疑 · 已完成」「调用工具：qa_answer」「分诊概览：条目总数 1 / 已答复 0 / 已转办 1，按类型 A=1，B–G=0」「答疑条目 · 1：A 转办 q-1 + 转办去向与理由」「结论」「限制」；输入区显示 `54 / 30000 字符` 与草稿易失提示；左栏显示「默认工作页：GBD 可行性」，**无「本轮模块」字样**（默认页不再冒充执行范围）。

判定：**pass**。转办而非硬答，正是交接文档要求的边界（分析量标准表未到手前不得对「需要多少量」作答）。

## 本轮新发现的差距（未修，记入待办）

**QA 结论段显示英文原文**：面板把 qa-service 自身的结论文本原样呈现——`qa-service's local rule path read 1 question(s) from this request: 0 answered and 1 routed.`——而受众是中文方案人员。当前做法**诚实**（逐字呈现服务输出，不伪造、不自译），但对使用者不友好。

处置建议（二选一，不自行机器翻译）：
1. UI 明确标注这是「服务原始结论（英文）」；或
2. 由 qa-service 所有者提供中文结论字段，UI 照实呈现。

属 P2，记入下一张 QA UI 卡。

## 未验收部分（限定语）

- **文献计量学 UI 未实现**：客户端对 `tool-literature` / `taoluLit` 引用为 0，无面板、无入口。
- **未验证**：A/B 会话结果隔离（本轮未构造双会话对照）、取消与中断的真实交互、单会话多 QA 页的草稿行为、QA 面板在窄布局下的表现。
- 文献模块的 `clear_coverage` 强档在真实 PubMed 上未出现正例（本轮为 573/591234，占比极低）；其边界行为仅有单位测试覆盖。
