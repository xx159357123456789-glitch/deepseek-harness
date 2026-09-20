# 四入口 MVP 计划与任务卡（2026-09-12）

状态：范围已冻结，等待派发。来源：REQ-ENTRY-001～006、REQ-SET-001、DEC-023～DEC-030、两份 W1 审计。
用户授权："先做mvp，一切都默认"——矩阵取草案 α，文案由架构师起草并标记为可覆盖。

## 一、MVP 是什么

用户提了三件事，MVP 就是这三件事都做到最小可用，不加任何"以后可能需要"的东西：

1. 进入页面前的四个入口，且**没选模式进不了页面**。
2. 每个入口一个预设，能力差异由组合决定。
3. 设置功能删掉。

## 二、非目标（本轮明确不做）

方案草稿产出（PRESALES-DRAFT-001）、模块扩展（文献计量之外的 W2–W8 方向）、报价与商务边界、桌面客户端、GEO 证据矩阵与药物资料的接入、任何运行时权限开关、任何新的会话事件或投影。

## 三、能力矩阵（REQ-ENTRY-004，默认冻结）

用户选择"只留四个入口预设"（DEC-030）。矩阵取草案 α：

| 入口 id | 方案答疑（qa-service 知识库） | GBD 可行性 | 文献计量 | 通用栈（文件/Shell/检索/Skills/计划） |
|---|---|---|---|---|
| `yunying` 运营 | ✗ | ✗ | ✗ | ✓ |
| `shouqian` 售前 | ✗ | ✓ | ✓ | ✓ |
| `fangan` 方案 | ✓ | ✓ | ✓ | ✓ |
| `shouhou` 售后 | ✗ | ✗ | ✗ | ✓ |

**诚实标注**：运营与售后在本轮**没有任何产品工具**，它们与通用助手的差异只有 persona 与"没有别人的工具"。仓库里不存在售后类工具，不虚构。知识库归属（GEO 证据矩阵、药物资料）保持未接入，不进本轮矩阵。

## 四、入口文案（架构师起草默认，用户可覆盖）

| 入口 | `preset.yml` name | description |
|---|---|---|
| 运营 | 运营 | 面向内部运营的通用助手：整理信息、查询资料、起草日常文本。不含方案与售后能力。 |
| 售前 | 售前 | 判断研究设想能不能做：查数据可行性、看文献体量，给出依据与限制。不产出方案文本。 |
| 方案 | 方案 | 基于知识库回答方案类问题：已入库的方案、边界与证据，并核验文献支撑。 |
| 售后 | 售后 | 面向售后场景的通用助手：整理问题、查询资料。不含方案与售前能力。 |

四份 persona 前缀由实现者按上表定位撰写，每条不超过两句，且**必须与矩阵一致**：售前不得声称能出方案，运营与售后不得暗示拥有方案或知识库能力。

## 五、代表性验收场景（全部满足即停止）

1. **阻断**：在已注册过工作区的机器上冷启动，只看到四入口，应用不可达（底层 inert）；点击"售前"后进入会话界面。
2. **能力隔离**：在"运营"会话里要求做方案答疑，方案答疑工具**不在该会话的解析工具集里**——经执行器验证，不是靠提示词；"方案"会话里同一请求可以到达工具。
3. **更换模式**：侧栏原设置位置是"更换模式"；点击回到四入口；原对话仍在历史里且带自己的模式标签；选另一个入口 → 新会话运行新预设。
4. **设置移除无副作用**：产品里没有任何设置入口可达，同时聊天区、主题、本地化、输入框照常渲染——**没有 PENDING 白屏**。
5. **刷新**：刷新后回到四入口。

## 六、复杂度预算（冻结）

| 项 | 预算 | 说明 |
|---|---|---|
| 新增业务状态 | 0 | 门控事实是"没有当前会话"（DEC-028） |
| 新增模型调用 | 0 | |
| 新增持久字段/工件 | 0 | |
| 新增后台调度 | 0 | |
| 新增公共接口 | **1** | `ui-workspace` 的一个已验证 `Config` 字段用于抑制自动连接（DEC-029）。这是唯一显式突破，理由：仓库规则要求部署相关的选择必须是 cordis.yml 可改的已验证字段；硬编码会同时破坏通用 Web profile |
| 每任务子代理 | 1 实现者 + 1 独立审查者 | |
| 生产文件 | 逐任务列出，见下 | |

## 七、串行约束（有证据，不是偏好）

- `architect/tasks/MOD-LITERATURE-001.md:59` 明确声明 `packages/bundle/taolu-web/cordis.patch.yml` 归其实施者修改，**该任务此刻仍在写**（2026-09-12 22:38 仍见 `packages/taolu/tool-literature/**` 落笔）。因此**在它收工前，任何任务不得把该文件纳入范围**。
- W1、W2、W3 都要写同一个补丁文件 → 三个任务全部串行，共享工作树，不做 worktree 分叉。
- W2 释放 `sidebar.settings` 槽位（single 占用，同优先级再注册会抛错），W3 才能占据该槽位 → W2 必须先于 W3。

## 八、任务卡

### W1 · ENTRY-001 预设定稿（接口与产物）

| 项 | 内容 |
|---|---|
| 前置 | 无（矩阵已默认冻结） |
| 唯一写入者 | 待分派实现者 |
| 产物 | 四个预设目录，每个含 `agent.cordis.yml` + `preset.yml` |
| 落点 | `packages/bundle/taolu-web/presets/{yunying,shouqian,fangan,shouhou}/` |
| 接口冻结 | 预设 id = 目录名，规则 `[a-z0-9][a-z0-9-]*`；`agent.cordis.yml` 是 agent-plane 组合，只命名该入口允许的插件行；工具行沿用 `@deepseek-ai/dsh-tool-gbd` / `dsh-tool-literature` / `dsh-tool-qa`，配置与现宿主行等价；不发布服务，因此不需要 `isolate` realm |
| 根路径契约 | `roots[].path` 经 `resolve(expandHomePath(...))` 解析（`packages/preset/agent-presets/src/discovery.ts:293`）。本轮沿用本 bundle 既有约定：由环境变量提供绝对路径，缺省为空串，空根不产出预设并**在解析时响亮失败**，不静默降级 |
| 验收 | ①四个 id 齐全且可被 `discovery.scanRoot` 发现（`path`/`trust`/`id` 正确）；②每个预设的组合可挂载（`mountPreset` 的三类拒绝都不触发：无未作用域目标、无等待服务的行、无根 realm 发布）；③**每个入口的解析工具集恰为其矩阵行**，运营与售后不含任何产品工具；④实现者必须给出可复现命令与原始输出，独立审查者独立复现 |
| 预算 | 生产文件上限 8（4 × 2 个文件）；本任务**不产测试文件**，真实 Loader 组合测试属于 W2（那时补丁文件已空闲，可在同一处做接线与组合测试） |
| 交付性质（诚实标注） | 本任务单独**不改变产品行为**：预设已定稿但尚未接线。它是 produce 步骤，验收针对"定义正确且可挂载"，不针对用户可见结果 |
| 禁止 | `packages/bundle/taolu-web/cordis.patch.yml`、`package.json`、tsconfig、任何 Host 核心、任何客户端 UI、在飞任务的 `packages/taolu/tool-literature/**` |

### W2 · SET-001 接线与设置移除

| 项 | 内容 |
|---|---|
| 前置 | W1 通过独立审查 **且** MOD-LITERATURE-001 收工 |
| 唯一写入者 | 待分派实现者（与 W1 同一人可，但必须新基线新卡片） |
| 产物 | ①三行 taolu 工具从宿主行移除、改为各预设拥有；②`agent-presets` 配置为 `includeShippedRoot: false` + 只指向四个入口预设；③设置移除五行 `disabled`；④`package.json` 的 `files` 覆盖预设目录 |
| 接口冻结 | 设置移除=关 `ui-settings-general`/`-models`/`-plugin-inventory`/`-plugins` + provider 行（DEC-025/DEC-026）。**保留** `ui-settings` 与 `ui-agent-preset`，不得关闭 |
| 实现者发现的契约补充（ENTRY-001 报告，架构师已核；③经独立审查更正） | ①`packages/bundle/web-app/cordis.patch.yml:480-484` 已插入 `agent-presets`，配置是 `{ default: standard }` 且**没有 `roots`**；补丁会**整体替换**目标行的 `config`，所以产品层必须重述 `default` 并加上 `roots`，否则四个预设是死文件。②`packages/bundle/taolu-web/package.json` 的 `files` 目前只含 `lib/index.js`、`cordis.patch.yml`、`lib/types/**/*.d.ts`，**不含 `presets/`**，发布态会丢掉预设。③宿主行 `cordis.patch.yml:49-93` 必须删除——**但理由不是"重复注册会崩"**：投影注册表按 key 引用计数（`packages/session/session-projection/src/index.ts:158-174`、`:273-293`，仅 stateVersion 不一致才抛），工具注册表分层遮蔽（`packages/core/tools/src/index.ts:707-722`，仅同层内重复才抛），两者并存不会崩。**真正的后果是能力泄漏**：宿主行保留则 `taolu_*` 是全局工具，`yunying` 与 `shouhou` 也会拿到，直接推翻验收③ |
| 排期依赖（有证据） | `@deepseek-ai/dsh-tool-literature` 当前**没有 `lib/index.js`**（只有 `lib/types/**`），所以该工具行在构建产物面无法解析。W2 的组合测试会因此失败。一个独立的整改卡 `FIX-LIT-001` 正在改 `packages/taolu/tool-literature/**`（同一实现者 `acb019bc`）。**W2 必须等 FIX-LIT-001 收工且该包构建产出后再开始**，否则会在一个正在被改写的包上做验收 |
| 验收 | ①产品预设名单恰为四个，无编码预设；②无任何设置入口可达，且聊天区/主题/本地化/输入框照常渲染（无 PENDING）；③**执行级组合测试**：真实 Loader 启动并 mount 每个预设，断言每入口的解析工具集恰为其矩阵行——这是 W1 审查明确指出的缺口（W1 只有静态证据）；④明确 `TAOLU_GBD_DATA_PATH` / `TAOLU_QA_SERVICE_ROOT` 缺失时的行为并写进验收（未设时 shouqian/fangan 挂载即失败，与现宿主行同构，属设计使然） |
| **不得据以判绿的门禁（DEC-031）** | `verify-cordis-config` 的 plane-separation 检查（`scripts/verify-cordis-config.ts:151`）与闭包检查（`scripts/verify-runtime-closure.ts:33`）的 glob **锚定在 `packages/preset/agent-presets/presets/*/`**，覆盖不到 bundle 内预设；且 plane-separation 比较的是**行 id**，而本项目按计划用 `taolu-gbd` vs 宿主 `taolu-gbd-host`，id 本就不同。**该门禁对本改动永远是绿灯，不构成证据。** 能力隔离只能由验收③执行级测试证明。另：`verify-cordis-config` 在本检出**必然退出 1**（`apps/cli/tests/profiles/acp/cordis.yml` 索引 mode `120000` 被 `core.symlinks=false` 物化成文本文件，非本任务引起），故不得把它写成绿条件 |
| 预算 | 生产文件上限 3（补丁 yml、bundle package.json、必要的 tsconfig 引用） |
| 禁止 | `packages/client/**` 源码、Host 核心、在飞任务文件 |

### W3 · ENTRY-002 阻断入口面与更换模式

| 项 | 内容 |
|---|---|
| 前置 | W2 通过独立审查（槽位已释放） |
| 唯一写入者 | 待分派实现者 |
| 产物 | ①新客户端插件承载四入口阻断面；②`ui-workspace` 的已验证 `Config` 字段（默认保持现有行为），产品层设为关闭；③"更换模式"占据 `sidebar.settings`；④相应测试与 e2e 重新基线 |
| 接口冻结 | 阻断形态复用 `packages/client/ui-primitives/src/OnboardingSurface.tsx`（body 端口 + `#root` inert）；门控事实=没有当前会话；点入口=连接工作区→创建会话→选定该入口预设；更换模式=`sessions.clear()` |
| 验收 | 第五节五个场景全过；冷启动 e2e 与 `assembly-surfaces.client.spec.tsx` 显式重新基线 |
| 预算 | 生产文件上限 8；子代理 1 实现者 + 1 独立审查者 |
| 禁止 | `packages/preset/**`、`packages/settings/**`、在飞任务文件 |

## 九、暂停条件

- MOD-LITERATURE-001 未收工时不得派发 W1/W2/W3（同文件竞争）。
- 发现需要突破复杂度预算 → 停止并重新申请授权，不在原任务里滚动扩张。
- 任一验收场景证伪 → 退回任务卡，不修改场景去迁就实现。
