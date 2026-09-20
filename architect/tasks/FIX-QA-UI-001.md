# FIX-QA-UI-001 — 方案答疑 MVP 整改

状态：待绑定后执行，未验收。来源：用户“不要过度工程化，先实现mvp”，以及 REVIEW-QA-UI-001 的独立整改报告。本卡取代尚未分派的完整整改方案；保留 QA-UI-001 原始冻结基线，不用新基线追认旧缺陷。

## MVP 结果

用户能打开方案答疑页，提交一个问题或一段方案，经既有会话工具路径获得真实答复/转办与依据。不新增Host功能、模型路由、通用模块引擎、草稿store或持久化。

## 必须修的缺陷

| 问题 | 证据锚点（整改前） | 最小修复 |
|---|---|---|
| 不存在的工具名（P1） | locales.ts:132,343；qa-copy.client.spec.ts:30 | 使用qa_answer精确token；禁止taolu_qa_answer；测试不使用包含关系证明正确 |
| 正文和问题双必填（P1） | QaWorkspace.tsx:149-165 | 沿用现有两输入框，至少一项trim后非空即可；省略缺失一方的空标签，不增加表单模式 |
| 默认页冒充本轮范围（P1） | ModuleNavigator.tsx:70-83；modules.ts:35-36 | TAOLU_CONNECTED_MODULE改名TAOLU_DEFAULT_MODULE；显示“默认工作页：GBD”，移除无效“调整范围”按钮；不新增当前页/执行范围store |
| 字数计量错误（P2） | QaWorkspace.tsx:148,159-164 | 生成一个最终提交串，计数/守卫/提交共用它；30000可提交，30001拒绝；文档不再承诺任意Host部署上限都被UI自动同步 |
| 编造Host错误码（P2） | QaWorkspace.tsx:474,490 | 删除PMID_LIMIT_EXCEEDED死分支和专属常量/测试；真实失败PMID_OVER_BOUND照实展示 |
| pending顺序提示相反（P3） | qa-view.ts:145；QaWorkspace.tsx:252；locales.ts:150,361 | 更名为hasEarlierPendingCall或同义内部标记；显示“更早的一次调用仍在进行”，不改Host投影 |

## 明确暂缓

- 草稿跨页/跨会话保留（R6）：本MVP不加store；继续组件本地state，在输入区显示“未提交内容仅保留在当前面板，切换或关闭前请先复制保存。”中英提示。该需求记为未完成，不冒称实现、不称用户已风险接受。
- 非qa_knowledge结果的知识库revision：没有就不显示，不扩Host。
- QA的ctx.llm模型路径是已知后续缺口，本次仅如实呈现现有local引擎，不以UI交付关闭该需求。
- 不重做GBD视觉，不迁移MR/NHANES/MIMIC等新模块，不做跨模块自动调度、统计分析、报价、导出。

## 冻结接口与状态

输入scheme/question沿用当前局部控件；两项均空拒绝，否则生成本地化请求，命名现有qa_answer。完整提交串上限30000；Host可配置的更低限制仍由Host最终拒绝，本任务不增加配置传输。已有composer草稿、附件和提交占用不被覆盖。结果/依据/错误只读taoluQa；默认页不等于本轮执行范围。取消、重试与终态不改。无新业务状态、无网络/模型调用、无localStorage、无新的持久数据。

## 执行 DAG 与所有者

1. FIX-QA-UI-001：消费QA-UI-001实际交付和独立审查；本卡及新基线冻结、绑定后解锁。唯一写入者59b788bc（DeepSeek Flash），完成即停写。只运行针对性包检查，不重建或重启3180。
2. REVIEW-QA-UI-MVP-001：依赖整改完成与scope check；fe1339d0（DeepSeek Flash）只读复审实际diff与测试。不得采信实现者摘要代替验证。
3. MVP浏览器核验：依赖复审可接受；架构师协调受控构建和现有3180更新，验证打开QA、单输入提交、结果/依据和A/B会话结果隔离。不会用截图中的假答案替代真实返回。最终接受仍由架构师依据实际diff/范围/运行证据决定。

共享工作树串行写，不启动并行实现者；生成物随本任务一起收尾，避免为小修再拆多个任务。

## 逐文件授权

下列相对 packages/client/ui-taolu-research/；唯一写入者59b788bc。

| 文件 | 操作 | 唯一目的 |
|---|---|---|
| src/client/QaWorkspace.tsx | 修改 | 单入口可用、完整串计数、去伪错误码、输入区草稿提示及pending措辞 |
| src/client/qa-view.ts | 修改 | 修正较早pending调用标记与注释 |
| src/client/modules.ts | 修改 | 校正默认模块常量名 |
| src/client/ModuleNavigator.tsx | 修改 | 默认工作页标签、移除无效范围操作 |
| src/client/TaoluResearchPanel.tsx | 修改 | 同步常量引用，保持GBD行为 |
| src/client/locales.ts | 修改 | 修复以上中英文文案，清理无用键 |
| tests/qa-copy.client.spec.ts | 修改 | 精确工具token、文案与边界断言 |
| tests/qa-workspace.client.spec.tsx | 修改 | 单入口/空输入/完整串边界/真实错误/草稿提示 |
| tests/qa-view.client.spec.ts | 修改 | 真实可达pending顺序 |
| tests/taolu-research-panel.client.spec.tsx | 修改 | 默认页文案与GBD兼容 |
| tests/panel-copy.client.spec.ts | 修改（若直接受影响） | 字典契约同步 |
| README.md | 修改 | MVP输入、上限、草稿限制与默认页事实 |
| README.zh.md | 修改 | 与英文同义 |
| README.i18n.yaml | 生成 | 重录该配对 |

额外允许生成：docs/module-graph.md、docs/module-graph.zh.md、docs/module-graph.i18n.yaml，只用既有生成器收尾本工作树包图谱欠账，不改生成器或引入新节点。禁止所有未列文件，尤其Host、shell、index.ts/manifest/lock、旧项目、数据/凭据/启动脚本。没有新增/删除生产文件的授权。

## 复杂度预算

生产文件最多6（全为既有文件修改），文档与现有测试如上。实现子代理1、独立审查者1。新增业务状态、model calls、持久工件/DB字段、Scheduler、公共服务/slot接口、store均为0。若需要突破，立即停手并给出更小方案，不滚动扩展。

## 代表性验收（5组）

1. 仅方案、仅问题、两者都有可提交；双空拒绝；请求token为qa_answer且无taolu_qa_answer。
2. zh/en含中文的最终提交串分别恰好30000通过、30001拒绝；计数与回调得到同一串；已有composer草稿/附件/占用不被覆盖。
3. 左栏说明默认工作页GBD但不宣称本轮范围；输入区明确提示本地草稿的生命周期；不声称跨页保留。
4. 真实失败PMID_OVER_BOUND照实显示；不制造PMID_LIMIT_EXCEEDED；最新settled与较早pending组合提示不说反；缺revision不编造。
5. 独立复审后真实浏览器验证QA可打开、两种单入口、结果与依据、会话A/B结果隔离。没有浏览器证据仍保持未验收。

针对性检查：包vitest/tsc、client-ui-i18n、client-packages、client-catalog freshness、module-graph freshness、README配对、git diff --check。不得把顺序依赖测试失败叫噪声，或者仅修改期望值让缺陷通过。
