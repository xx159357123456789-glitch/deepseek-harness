# 阻断性发现：模块工具在默认入口下对模型不可见（2026-09-12/13）

状态：已确认（架构师实测）。影响：售前调研线全部模块（GBD／文献／方案答疑）在默认入口下不可用；产品面板仍显示「已接入」。来源：架构师浏览器验收（`architect/tasks/LIT-UI-001.md` 的验收环节）。

## 现象

1. 默认入口（`agent-presets.default = yunying`，运营）创建会话：`POST session/create → ok:true, agentPreset:"yunying"`。
2. 在该会话中从右栏「文献计量学」面板提交主题，组合消息正确（「请对以下主题做文献可行性调研（调用 taolu_literature_feasibility）：breast cancer」）。
3. **模型没有该工具**。持久会话日志显示它：
   - `skill {"name":"taolu_literature_feasibility"}` → `invalid skill name`；
   - 然后 `glob` / `grep` / `read` 去**读该工具自己的源码**（`tool-literature/src/{pubmed,analyze,constants,tool,wire,result,config}.ts`）；
   - 再用 `web_fetch` **手工复现整个算法**：esearch 得 591,234、文献计量式得 573、esummary 取 10 篇候选、3 个相似选题查询；
   - 最后 `write` 一份报告到 `D:\fady\breast-cancer-文献可行性调研.md` 并 `present`。
4. 右栏面板因此**始终为空**（无 `taoluLit` 投影）。
5. 切换入口 chip 到「售前」后**重新创建会话**，`session/create` 仍返回 `agentPreset:"yunying"`。

## 根因（两条线交叉）

- 并行线把三个 Host 工具行**从 bundle patch 迁进了 preset**：只有 `fangan`（方案）与 `shouqian`（售前）的 `agent.cordis.yml` 挂载 `taolu-gbd`／`taolu-literature`／`taolu-qa`；**`yunying`（运营，即默认入口）一个都不带**。
- 补丁的 `agent-presets` 行同时把 `default` 设为 `yunying`，且 roots 来自环境变量 `TAOLU_PRESET_ROOT`（缺省为空列表）。
- 因此：默认部署下**每个新会话都没有产品工具**，而左栏仍把三个模块显示为「已接入」。

## 我在自己一侧修的（部署侧）

`architect/launch/start-taolu.ps1` 未设 `TAOLU_PRESET_ROOT`，导致预设注册表为空、**连会话都创建不了**（`agent-preset/not-found … available: []`）。已补：

- 新增参数 `-PresetRoot`（默认 `packages/bundle/taolu-web/presets`），写入 `TAOLU_PRESET_ROOT`；路径不存在即 **fail loud**；
- 新增 `-QaServiceRoot` 参数并写 `TAOLU_QA_SERVICE_ROOT`，缺失时警告；
- 启动横幅打印 `TAOLU_PRESET_ROOT`。

修复后 `session/create` 恢复 `ok:true`。

## 尚未解决（需要用户裁决）

**模块可用性与会话组合不一致。** 左栏「已接入」描述的是**随发行版交付的能力**，而一个会话能否调用取决于**它被创建时所用入口**。当前默认入口不带工具，于是：

- 用户看到三个可用模块，点击、输入、提交，模型却拿不到工具；
- 面板永远为空，用户得不到任何结果或解释；
- 更糟：有能力的模型会**绕过工具自造流程**（本例中它读了源码并用 web_fetch 手工复现），产出看似正确的数字，却完全绕开了工具的边界、证据等级、来源出处与投影——这正是工具契约要防的事。

## 候选处置（择一，需用户裁定）

1. **默认入口挂载产品工具**（改动最小，最符合"产品核心能力应当开箱可用"）：把默认入口改为 `fangan` 或让 `yunying` 也挂载三行。属并行线的文件。
2. **面板按会话组合自检**：提交前确认该会话具备目标工具，不具备时禁用按钮并明确说明"当前入口未启用该模块，请切换到方案/售前入口"。需要客户端能读到会话的工具可用性（新信号）。
3. **导航器反映真实可用性**：模块的「已接入/未接入」按**当前会话**判定，而不是按发行版。架构最干净，但同样需要会话级信号。

我的建议：先做 1（立即恢复可用），并把 2 记为下一步的诚实性修复——因为即使默认入口带上工具，用户仍可能在无工具的入口里看到已接入的模块。

## 诚实性影响（必须记下）

本轮**不能**把文献模块的 UI 端到端判为通过：面板、输入、计数、提交消息、状态与空态都已实测正确，但**从未产生过一次真实的 `taoluLit` 读数**——因为工具在默认会话里不存在。此前 22:56 的成功轮次发生在工具行仍在 bundle patch 的构建上，不能用来证明当前组合。
