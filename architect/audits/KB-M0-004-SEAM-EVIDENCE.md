# KB-M0-004：业务层 ↔ 框架四接缝源码证据

- 探测代理：KB-M0-004
- 仓库：D:\sqtl（DeepSeek Harness，版本 0.1.5-rc.3，见 `package.json` 与 `packages/schedule/schedule/package.json` 的 `version` 字段）
- 方法：纯只读源码检索；每条结论附 `file:line` 证据；文档仅作印证，冲突以代码为准。
- 未验证边界统一见文末。

---

## 问题 1：无头调用与会话挂接

**结论：能，但分三条入口，能力不同。**
- 一次性 CLI（headless profile）：**能无头调用，不能挂接已有会话**（每次运行强制新建随机会话）。
- SDK（TypeScript + Python，stdio JSON-RPC）：**能无头调用；同一运行进程内多次调用指定同一 sessionId 即共享会话上下文；跨进程重启不能恢复旧会话**（服务端只会 create，持久层对已存在 id 直接抛错）。
- 程序化/网关层：**能**。`AgentRegistry.resume({ resumeSessionId })` 与 `session-controller.ensureSession()`（createOrAdopt：已持久化则 resume）是挂接既有会话的正式接缝。

### 证据

**入口 A：CLI 一次性任务（headless profile）**
- `apps/cli/src/args.ts:80` — 帮助示例 `dsh --profile headless "run the tests"     answer one task, print the result, and exit`；launcher 把自身 flag 之后的所有参数原样交给被启动的 profile（`apps/cli/src/args.ts:5-15`）。
- `packages/bundle/headless/src/startup.ts:39-46` — headless 命令语法只有 `[task...]` 位置参数与 `--help`，没有 `--resume`/`--session` 类选项。
- `packages/bundle/headless/src/index.ts:185-193` — 每次 run 强制新建会话：
  ```ts
  const { agent } = await agents.create({
    sessionId: brandString<SessionId>(`session-${randomUUID()}`),
    ...
  })
  ```
- `packages/bundle/headless/src/index.ts:198-212` — `agent.followup(用户任务)` → `await agent.whenIdle()` → `sessions.flush(...)` → 打印最后一条 assistant 文本 → `io.exit(...)`。单条任务进出，纯无头。

**入口 B：SDK 运行时（stdio JSON-RPC，`dsh --profile sdk`）**
- `packages/bundle/sdk-app/src/index.ts:44-45` — `dsh --profile sdk`：`serve one SDK runtime until its client disconnects`。
- `packages/sdk/client/src/client.ts:286-298` — TS 客户端 `prompt(sessionId, contentBlocks)`，注释明确 "target session; **an unknown id creates it**"：
  ```ts
  async prompt(sessionId: string, contentBlocks: SdkPromptContentBlock[]): Promise<string> {
    const params: SessionPromptParams = { sessionId, contentBlocks }
    const result = await this.request('session/prompt', { ...params })
  ```
- `packages/sdk/server/src/server.ts:259-272` — 服务端 `getOrCreateSession(sessionId)` 用**进程内 Map** 复用同一 sessionId 的 agent：`const existing = this.sessions.get(sessionId); if (existing) return existing`。同一运行进程内，多次 `prompt` 同一 sessionId → 同一 agent/会话 → 共享上下文。**成立**。
- 跨重启**不成立**：服务端只有 `initialize / session/prompt / shutdown` 三个方法（`packages/sdk/server/src/server.ts:246-257`），从不调用 `agents.resume`；`createSession` 走 `ctx.agents.create`（server.ts:279-288），而 `create` 落到持久层 `persistence.create(header)`，对已持久化 id 直接抛错：`packages/session/session-persistence-jsonl/src/index.ts:317-319`：
  ```ts
  if (this.tracker.hasPending(snapshot.id) || await this.findLog(snapshot.id, ...) !== undefined) {
    throw new SessionAlreadyExistsError(snapshot.id)
  }
  ```
  即：运行进程重启后再用旧 sessionId prompt，会话**不会**被恢复，而是报"已存在"错误。
- Python 同构客户端：`python/sdk/src/deepseek_harness/api.py:120-131` — `start_session(session_id)` 接受调用方指定 id（缺省才生成 uuid），同一 runtime 内同 id 复用。

**入口 C：程序化挂接既有会话（框架正式接缝）**
- `packages/core/agent/src/index.ts:122-127` — `ResumeAgentOptions.resumeSessionId`："The persisted session id to load and use as the live agent/session identity"。
- `packages/core/agent/src/index.ts:407-413` — `AgentRegistry.resume(options)`："Load a persisted session and resume an agent on it … the factory rejects if session persistence is not configured"。
- `packages/core/agent-loop/src/index.ts:844-849, 853-900` — 实现：无持久化后端直接拒绝（`'cannot resume: session persistence is not configured'`）；`resumeWith` 冷读持久日志、对被打断的 turn 补闭合事件、`sessions.prepare(id, { seed: [...persisted, ...closers] })` 重建会话。
- HTTP/API 侧的成品封装：`packages/api/session-controller/src/agent.ts:437-492` — `ensureSession(sessionId, cwd, checkPersistedIdentity, ...)` 即 createOrAdopt：先用 `sessionQuery.observeSession` 查持久层，查到就 `agents.resume({ resumeSessionId: sessionId })`（agent.ts:462-466），查不到才 `agents.create`（agent.ts:483-491）；纯 resume 入口 `resolveAgent`（agent.ts:170-172, 400-435）。

### 对本产品的含义

「同一用户跨会话记忆」的挂接方案：
1. 若业务进程常驻一个 SDK runtime：直接复用 sessionId（如 `session-user-123`）即可共享上下文；但 runtime 重启即断，且旧 id 无法再 create —— 需要自管生命周期。
2. 要"跨进程/跨重启继续一个会话"，框架正道是 `agents.resume`（自建 Cordis 组合时）或走 `session-controller.ensureSession` 这层成品封装；**shipped headless CLI 与 shipped SDK 服务端都不提供这条路径**，业务层需要自己包一层（或者给 SDK server 加 resume 方法，属框架改动）。
3. 另注意：resume 需要 cwd 匹配（ensureSession 校验 `header.cwd !== cwd` 抛 `ApiSessionCwdConflict`，agent.ts:456-458、265-267），跨工作目录复用会话会被拒。

---

## 问题 2：检索结果注入模型

**结论：能，两条路径都真实可行，各有落点；推荐"自定义工具"为主、"pre-step/systemPrompt 注入"为辅（小而稳的上下文）。**

### 路径 A：注册自定义工具，让模型自己调用取知识 —— 落点 `ctx.tools.register()` / `defineTool`

- `packages/core/tools/src/index.ts:1021-1052` — `register(definition: ToolDefinition)`："Register globally or in the calling agent scope. Scoped tools shadow globals"；要求 `output { schema, render }`，返回卸载 disposer。
- `packages/core/tools/src/schema.ts:545-575` — `defineTool(options)`：类型化助手，校验 `parameters` JSON Schema、包装 execute/render。
- 工具 schema 自动进请求：`packages/core/agent-loop/src/agent.ts:245` 每个前步执行 `systemPrompt.assemble(...)`，`PromptAssembly.tools: ToolSchema[]`（`packages/core/system-prompt/src/index.ts:114-119`）；工具表变化触发请求头更新（agent.ts:262-266 `toolsChanged`）。
- 模型侧调用与执行管线：`docs/cookbook/extension-cookbook.md:9`（"Raw JSON-Schema `ToolDefinition`s are also accepted by `ctx.tools.register()` directly (that is how MCP-sourced tools arrive)"）与 `:115`（"Built-in tools | `ctx.tools.register()`; schemas flow into the assembly automatically"）。MCP 每服务器一插件、发现后注册工具（cookbook :124），证明外部数据源接成工具是被框架本身使用的一等路径。
- 扩展注册点：业务代码写成普通 Cordis 插件 `apply(ctx)` 里 `ctx.tools.register(defineTool({ name: 'knowledge_search', parameters: {...}, execute: async (args) => 检索结果, output: {...} }))`；或经 patch 层挂进 profile（`apps/cli/config/examples/schedule/cordis.yml` 的 `- insert: - id: schedule - name: '@deepseek-ai/dsh-schedule'` 就是现成样例）。

### 路径 B：构造请求时把检索结果拼进上下文 —— 三个真实落点

1. **`agent/pre-step` 瀑布追加消息**（每步、可带业务状态）：
   - `packages/core/agent/src/runtime-types.ts:318-330` — `agent/pre-step` waterfall，返回 `PreStepDecision` 可替换进入本步的 messages。
   - 现成实现范本：`packages/context/time-context/src/index.ts:181-221` — 监听 `agent/pre-step`，`return { ...decision, messages: [...decision.messages, createUserMessage({ content: [{type:'text', text}], source: { kind: 'plugin', plugin: name, form: 'snapshot', ... } })] }`。把 `text` 换成检索结果即是"每步注入知识快照"。
2. **`agent.inject(message)`**（不唤醒驱动的排队上下文）：
   - `packages/core/agent/src/runtime-types.ts:233-241` — "Queue model-facing context for the next pre-step without waking the driver."；`agent/session-start` 事件注释（:306-316）明确 "Use `agent.inject()` to seed model-facing context"。适合业务侧异步检索完成后投喂。
3. **`ctx.systemPrompt.section()` / `systemPrompt.context()`**（装配期文本）：
   - `packages/core/system-prompt/src/index.ts:52-74` — `PromptSection`：`text: string | ((context) => string)`，每次装配求值；`:77-84` — `PromptContext`："Dynamic model context materialized as a durable user-role snapshot"，同样支持函数提供者。装配消费点即 agent.ts:245-254（`renderContextSections` → 拼进请求消息）。
   - `docs/cookbook/extension-cookbook.md:112-114` — "System prompt configurability | `ctx.systemPrompt.section()`"、"AGENTS.md (root) | a section provider reading the file"、"AGENTS.md (subdir, on-touch) + file-change notices | `agent.inject()` from a watcher / tool-result listener"——文档与代码互相印证。

### 推荐

- **知识检索主路径用 A（自定义工具）**：知识库大、更新频繁、按需查询时，工具调用按需取数，不占每步 token；`session_query` 等框架自带模型工具（见问题 4）就是同一模式的官方实现。
- **B 作为补充**：只注入小而稳定的上下文（用户画像摘要、当前时间/工作区状态类），用 `systemPrompt.context()` 或 `pre-step` 注入；大段检索结果走 B 会在每步重复付费并挤占上下文。
- 两者可组合：pre-step 注入"知识库索引提示"（告诉模型有什么、何时查），工具负责实际取数。

---

## 问题 3：调度实现与交接文档 S3 逐条核对

**总结论：交接文档 S3 对 packages/schedule 的"Host 级任务"定性不成立；其余五条成立或部分成立，均附代码证据。**

| S3 声称 | 判定 | 代码证据 |
|---|---|---|
| Host 级任务 | **不成立**（是 Session/Agent 级） | `packages/schedule/schedule/src/index.ts:42-54`："Install Schedule only for **root agents** published after this plugin loads"；`agent/created` 时 `if (... !ctx.agents.roots().includes(agent)) return` 然后 `new ScheduleRuntime(ctx, agent)` —— runtime 是**每个 root agent 一个、进程内**的（`runtime.ts:92-95` 构造函数注释 "Disposable live timer projection for **one exact root agent**"）。无任何跨会话/Host 级任务表。`docs/subsystems/schedule.md:1` 也自述 "Session-local Schedule"。 |
| 支持时区 | **成立**（输入边界） | `packages/schedule/schedule/src/domain.ts:248-271` — `time_zone` 接受 `UTC` 或 IANA Area/Location 并经 `Intl...resolvedOptions().timeZone` 规范化；`:213-244` 接受显式数值偏移的 RFC 3339 串；`:333-383` `resolveLocalInstant` — DST 重叠取最早实例（`:372` 排序取 first），DST 空洞直接拒绝（`:380` `'The local at time does not exist in the selected time zone.'`）。存储统一规范为 UTC（`types.ts` / `domain.ts:135-142` `scheduledAt` 必须是 canonical UTC instant）。 |
| 持久化 | **成立**（依赖挂载的 session 持久化后端） | 唯一持久权威是 `schedule/change` 会话事件：派发后 `agent.session.append('schedule/change', {...})`（`runtime.ts:281-296`）；插件 `inject = ['agents','sessions','tools','sessionPersistence']`（`index.ts:38`）；每次决策前等持久化屏障 `flushSchedulePersistence` → `ctx.sessions.flush(session)`（`persistence.ts:24-31`，`runtime.ts:233, 313`）。 |
| 重启后补投 | **部分成立**（仅当会话被重新打开） | 过期判定按墙钟：`runtime.ts:43-47` — one-shot 过期条件 `Date.parse(record.scheduledAt) <= now`，`start()` 在 agent 创建/恢复时即跑 preflight（`index.ts:63`，`runtime.ts:97-100`）；重启测试断言 "resumes one overdue reminder exactly once across fresh runtime mounts"（`packages/schedule/schedule/tests/jsonl-restart.spec.ts:97-98`）。但冷会话**不做任何事**：runtime 只在 `agent/created` 后存在，进程死了定时器就没了，必须等会话被 reopen 才补投（`docs/subsystems/schedule.md:188` "Cold Sessions do no work; reopening one reconstructs timers and makes past targets overdue"）。每类记录只补**最新一次**到期，不逐次补（`domain.ts:520-552` `resolveEveryOccurrence`：`Math.floor((acceptedAt-target)/interval)` 直接跳到最近对齐点）。 |
| 主机停机时任务不执行 | **成立**（且是设计使然） | 执行体是进程内 `setTimeout` + idle 时的 `agent.followup`（`runtime.ts:178-184` 定时器；`:273` `this.agent.followup(message)`；`:254` 先 `agent.runMaintenance` 要求 agent 完全空闲）。主机停机 → 进程没了 → 定时器与 runtime 都不存在 → 无任何执行；也没有外部通知通道（`docs/subsystems/schedule.md:156` "no external notification channel or cold-session scheduler exists"）。 |
| 存在崩溃后重复投递窗口 | **成立**（at-least-once） | 关键顺序：先 `followup` 入队（`runtime.ts:273`）**再** append 派发事件（`:281-296`）**再** flush 持久化（`:313`）。在 followup 成功之后、dispatch 事件落盘之前崩溃 → 恢复重放时记录仍 active → 内容会再次投递。`docs/subsystems/schedule.md:192` 明文承认："The narrow crash interval after admission but before durable dispatch can repeat reminder content after recovery … best-effort **at-least-once** rather than exactly-once"。 |

### 对本产品的含义

- 想要"Host 级定时任务"（与具体会话无关、主机活着就跑，例如每天 02:00 自动抓取资料）：packages/schedule **不是**这个东西，不能直接拿来当业务调度器。要么业务层自建 Node 定时器/系统 cron，要么按 cookbook 的模式自写插件（`docs/cookbook/extension-cookbook.md:127` 把 cron 定位为"插件注册模型可调用调度工具"的模式，不是现成 Host 调度器）。
- 会话内提醒（挂接在某个用户会话上、会话活着才触发）用 schedule 是对的，且持久化/补投/时区语义都有代码背书；但要接受"停机期间不执行、恢复后只补最新一次、at-least-once"三个边界。

---

## 问题 4：会话查询能力边界

**结论：能但需适配。** packages/session-query 直接支撑的是**"会话/会话内事件"的检索**（含按创建时间过滤、按事件时间过滤、全文搜索）；"当日新增资料可查"若"资料"指业务文档，则**不直接支撑**——语料仅限会话事件日志，且语义文本提取是硬编码白名单，业务自定义事件类型不扩展框架就搜不到。差在语料边界与提取扩展点；业务层要么把资料写进会话事件（以 `user/message` 文本形式），要么自建资料存储与索引。

### 证据

**时间维度查询已具备：**
- `packages/session-query/session-query/src/types.ts:203-208` — `SessionResultFilter` 含 `{ kind: 'created-at' } & SessionResultRange`（含 from/to 闭区间，`:189-194`）；实现于 `src/filters.ts:126-128`（`record => matchesRange(record.header.createdAt, range)`）。
- `types.ts:214-219` — `SessionEventResultFilter` 含 `{ kind: 'time' } & SessionResultRange`、`seq`/`type`/`surface`/`text`。
- 全文搜索接口也吃这些过滤器：`types.ts:255-257` — `SessionSearchRequest.sessionFilters: readonly SessionResultFilter[]`（可传 created-at=今日）、`eventFilters: readonly SessionEventMetadataFilter[]`（可传 time=今日区间；注意 metadata 过滤器排除 text，`:222`）。
- 编程入口全景：`docs/subsystems/session-query.md:375-508`（`ctx.sessionQuery` seam：`listSessions / filterSessions / filterEvents / searchSessions / searchEvents / readSession / readSurface / readEvent / traceSession / traceEvent`）。
- 模型侧成品工具：`packages/session-query/tool-session-query/src/index.ts:66-109` 注册 5 个模型工具 `session_search / session_event_search / session_trace / session_event_trace / session_event_read`，并挂系统提示引导段（index.ts:60-64）。

**语料边界（这是主要差距）：**
- 可搜索的语料 = 会话事件日志。`docs/subsystems/session-query.md:145`："Messages, tool calls/results, todos, and failure/status detail contribute semantic text; reasoning blocks, blocked prompts, structural events, and stream chunks do not."
- 提取是**硬编码 switch，无插件扩展点**：`packages/session-query/session-query/src/extraction.ts:15-50` — `extractSessionEventText` 仅覆盖 `user/message / assistant/message / tool/call / tool/result / todo/write / turn/end`，其余（含自定义事件）走 `default: return ''`，注释明说 "Unknown events remain non-searchable until a concrete first-party consumer defines semantics"。全文索引与 text 扫描都建在这些文档上（`src/documents.ts:7,42`）。
- SQLite 全文后端只索引这些文档：`packages/session-query/session-query-sqlite/src/schema.ts` / `query.ts`（FTS 生命周期归该 provider，见 `docs/subsystems/session-query.md:5`）。

### 业务层要补什么

1. **资料入会话**：若业务文档以 `user/message` 文本块（或 tool/result 文本）写入某会话，则 created-at/time 过滤 + FTS 立即可用，"当日新增"= `filterSessions([{kind:'created-at', from: 今日0点}])` 或 `searchSessions({ query, sessionFilters: [{kind:'created-at', ...}] })`。零框架改动。
2. **自定义事件类型不可搜**：若资料以自定义 `SessionEventType` 记录，需改 `extraction.ts` 的 switch（框架改动，非扩展点）才有语义文本。
3. **独立资料库不走此包**：session-query 的语料与索引边界就是会话日志；业务知识库（文档、向量、结构化条目）应自建存储/索引，再用问题 2 的工具路径暴露给模型。
4. 附带边界：`searchEvents` 结果带 snippet（`docs/subsystems/session-query.md:209-214`），但没有语义/向量检索——只有字面全文与正则式 text 扫描（`session-query.md:109` "literal Unicode case-insensitive, whitespace-flexible regular-expression scan"）；按"意思"找资料不够。

---

## 未验证边界（推断 vs 运行验证）

全部结论基于**源码静态阅读**，未运行任何测试或应用（遵守只读纪律）。具体推断点：
1. 问题 1 中"SDK runtime 重启后 prompt 旧 sessionId 必然失败"由 `agents.create → persistence.create → SessionAlreadyExistsError` 的调用链推得（server.ts:279-288 → agent-loop index.ts:700-701,730-737 → jsonl index.ts:317-319），未实际起 runtime 复现。
2. 问题 3 的"重启后补投"引用了测试断言文本（jsonl-restart.spec.ts:97-98）但未执行该测试。
3. 问题 2 的注入路径有效性由 time-context 这一官方插件的实现形态推得；未用业务检索数据实际跑通端到端。
4. Python SDK（api.py）仅读签名，未验证其与 TS 服务端的运行期兼容性。
5. 交接文档 S3 原文未在仓库内找到，六条声称按工单转述核对；若 S3 原文措辞与转述有出入，逐条判定需按原文重对。
