# W1 设置移除影响审计（2026-09-12）

状态：已完成。执行者：DeepSeek Flash 只读审计子代理 `608fa43b`。未写任何文件、未跑构建或测试。
用途：冻结 DEC-025 的删除深度。所有行号对应当前工作树（`c291e7961a` + 122 条脏路径）。

## 结论（策略 A，收窄版）

在产品层只关掉设置的**表面行**，并保留两行看着像设置、实际不是设置的：

- **关闭**：`ui-settings-general`、`ui-settings-models`、`ui-settings-plugin-inventory`、`ui-settings-plugins`。
- **必须保留 `ui-settings`**：它是 `settingsScope` / `settingsSchema` 两个服务的唯一提供者，而 theme、locale、chat、conversation、permission 五个包**硬注入**它。丢掉它 → 这些 fiber **永久 PENDING 且无超时**（`packages/client/AGENTS.md:91`）→ 聊天区、主题、本地化、输入框、`/permission` 全部静默消失，**控制台无任何报错**。
- **必须保留 `ui-agent-preset`**：它的新会话选择器与会话头标签是非设置功能。它注入的 `remote.settings` 是**客户端无条件挂载**的命名空间服务（`packages/api/remotes/src/client/index.ts:154`），与宿主行无关，所以保留设置表面行不影响它。

排除的策略：B 与 C 不是"删得更干净"，而是重写约 8 个功能插件；任何漏掉的 inject 会以"白屏且无报错"的形式复活。

## 关键补充：残留的用户覆盖

只关表面行的话，`$DSH_HOME/settings.yaml` **仍然被组合、仍然覆盖出厂默认**（主题、语言、聊天、权限默认、agent-presets，以及它覆盖的 `llm-pi-ai:` 路由）。这就产生一个"没有任何界面能改的冻结用户覆盖"，与"产品就是它出厂的样子"直接冲突。

若产品必须严格等于出厂配置，**还要把设置 provider 行一起关掉**（`packages/bundle/base/cordis.patch.yml:90-91`，`@deepseek-ai/dsh-settings-file`）。仍然只改层文件。

## 宿主命名空间登记普查（15 处）

llm-pi-ai、llm-deepseek、agent-loop、agent-default-model、web-search-deepseek、bash-local、pwsh-local、permission-presets、tool-subagent、agent-presets、ui-chat(host)、ui-theme(host)、locale(host)、ui-conversation(host)、ui-settings-general(host)。

全部是 `ctx.inject(['settings'], …)` **可选服务门控**——无 provider 时回调不执行，各注册方保留其组合条目里的值（`packages/settings/settings/src/index.ts:461-496`，回退写入 `:487-489`）。因此**没有 provider 时没有任何东西失败或等待**，唯一响亮失败的是 RPC 面：`SettingsController.provider()` 抛出可操作的 "settings service is absent" 错误（`packages/api/settings-controller/src/index.ts:288-299`）。

## 客户端依赖分类

**关键事实：`packages/client/*/src` 里对 `@deepseek-ai/dsh-client-ui-settings` 的引用全是类型导入**，没有任何运行期值导入（值导入只出现在 `tests/`）。真正的耦合是服务注入：

| 包 | 类别 | 丢掉的后果 |
|---|---|---|
| `locale` | 硬注入 `settingsScope`（`src/client/index.ts:531`） | **插件永不激活**，`locale` 服务不再提供 |
| `ui-theme` | 硬注入（`src/client/index.ts:420`） | **插件永不激活**，无样式、无主题 |
| `ui-chat` | 硬注入（`src/client/apply.ts:50`） | **插件永不激活**，整个对话记录消失 |
| `ui-conversation` | 硬注入（`src/client/apply.ts:49`） | **插件 PENDING**，输入框与会话面消失 |
| `ui-permission-presets` | 硬注入（`src/client/index.ts:46-49`） | `/permission` 选择器 PENDING |
| `ui-agent-preset` | 需 `remote.settings`（客户端服务，非宿主） | 保留表面行即不受影响 |
| `ui-settings-plugin-inventory` | 无 `settingsScope` 依赖 | 只影响清单页 |

## UI 入口：只有一个

`sidebar.settings` 由 ui-sidebar 声明（`src/client/index.ts:79`），在侧栏底部渲染（`SidebarRoot.tsx:274`，HEAD `:273`），唯一占用者是 `ui-settings-general`。**未发现**任何命令面板入口、快捷键、hero 座位或独立欢迎入口。

因此"更换模式"占据原位只需要关掉那一行——位置自然空出，且**不需要**与加性槽 `sidebar.footer.action` 抢占。

## 会静默改变行为的隐藏依赖

1. **首次运行 API Key 引导是设置壳的子节点**：`DeepSeekOnboardingDialog` / `WelcomeNotice` 注册进 `settings.onboarding`（`ui-settings-models/src/client/index.ts:142,148`），只由 `SettingsRoot.tsx:217-221` 渲染。移除设置面即移除唯一的图形化填 key 路径。taolu 依赖 `ZHIPU_API_KEY` 环境变量，因此可接受，但不是自动成立。
2. **模型选择保存静默失效**：`agentDefaultModel.saveSelection` 无 settings 时是 no-op（`packages/core/agent-default-model/src/index.ts:100-106`），新会话回到组合条目（`packages/api/session-controller/src/agent.ts:491`）。
3. **权限偏好不再持久化**：停在组合默认（`packages/interaction/permission-presets/src/index.ts:205-223`），会话内选择器仍可用。
4. **插件卡片 ≠ 插件配置**：移除卡片只是移除可编辑性；四个宿主命名空间仍注册，cordis.yml 值继续生效。
5. **`agent-presets` 的开关失效（最重要的耦合）**：无 provider 时 `selectionPolicy()` 返回 `{ enabled: true, defaultId: config.default }`（`packages/preset/agent-presets/src/index.ts:252-258`），即**新会话预设选择器保持可见且无法关闭**。`modeSelectionEnabled` 只存在于 settings 域，配置里没有对应字段。

## 审计自陈的边界

纯静态推断，未跑构建或运行时探测；未审计 `apps/web/tests/models-settings.e2e.ts`，也未审计关闭行对快照与门禁的影响。
