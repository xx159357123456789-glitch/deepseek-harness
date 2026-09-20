# ENTRY-WIRE-001 接线与设置移除（任务卡）

状态：已冻结，待派发。来源：[ENTRY-MVP-PLAN.md](../plans/ENTRY-MVP-PLAN.md) W2、DEC-024/DEC-025/DEC-026/DEC-030/DEC-031/DEC-032、[ENTRY-001 审查记录](../audits/ENTRY-001-REVIEW.md)。
前置：ENTRY-001 已接受（审查者 `9b9850ba`）；`MOD-LITERATURE-001` 与 `FIX-LIT-001` 均已接受，`packages/taolu/tool-literature/**` 不再被改写。

## 目标

让四个预设真正生效，并把设置从产品里移除。**本卡是本轮唯一一次改动产品组合层的授权。**

## 逐文件授权（唯一写入者：待分派实现者）

| 文件 | 操作 | 唯一目的 |
|---|---|---|
| `packages/bundle/taolu-web/cordis.patch.yml` | 修改 | ①删除宿主面三行 `taolu-gbd-host` / `taolu-literature-host` / `taolu-qa-host`；②`agent-presets` 行：重述 `default` 并加 `roots`、`includeShippedRoot: false`；③设置移除：五行 `disabled: true` |
| `packages/bundle/taolu-web/package.json` | 修改 | `files` 增加 `presets/`（否则发布态丢预设）；声明新测试所需依赖 |
| `packages/bundle/taolu-web/tests/**` | 新增 | 执行级组合测试 |

禁止：`packages/client/**`、`packages/settings/**`、`packages/preset/**`、`packages/taolu/**`、`packages/bundle/web-app/**`、`packages/boot/**`、任何 tsconfig、`architect/**`、`docs/**`、`D:\claude\*`。

## 接口契约（冻结）

### ① 工具所有权迁移
删除宿主面三行。理由不是"重复注册会崩"（不会：投影注册表按 key 引用计数 `packages/session/session-projection/src/index.ts:158-174`、`:273-293`；工具注册表分层遮蔽 `packages/core/tools/src/index.ts:707-722`），**而是能力泄漏**：宿主行保留则 `taolu_*` 是全局工具，`yunying` 与 `shouhou` 也会拿到（DEC-032）。

### ② 预设名单
`packages/bundle/web-app/cordis.patch.yml:480-484` 已插入 `agent-presets`，配置为 `{ default: standard }` 且无 `roots`。**补丁整体替换目标行的 `config`**，所以本层必须重述全部键：产品只提供四个入口预设（DEC-030）。

预设根路径由环境变量给出绝对路径。**不得使用 `?? ''` 兜底**（架构师更正，见下）：`scanRoot` 做 `resolve(expandHomePath(root.path))`（`packages/preset/agent-presets/src/discovery.ts:293`），而 `path.resolve('')` 是 **`process.cwd()`**——空串不是"没有根"，而是把进程的工作目录当成一个 `system` 信任根来扫描。正确形式是让表达式在变量未设时产出**空根列表**：

```yaml
roots: !!js process.env.TAOLU_PRESET_ROOT ? [{ path: process.env.TAOLU_PRESET_ROOT, trust: 'system' }] : []
```

未设变量时 `roots` 为空 → 预设名单为空 → `default` 解析失败并**在解析点响亮失败**，不会静默降级，也不会读 cwd。

### ②-补 架构裁决：`includeUserRoot` 保持默认 `true`（2026-09-12）

实现者提出"名单恰为四个"只在用户根为空时成立，请架构师裁定。**裁决：保持默认 `true`，不放 `includeUserRoot: false`。**

理由：REQ-ENTRY-005 的意图是**不提供编码预设**（标准/极简/ptc/cordis），不是"永远不允许第五个预设存在"。用户根是部署方的手工逃生口，而 DEC-025 明确保留了 `ui-agent-preset`；把它关掉会连带砍掉该包唯一剩下的非设置能力。**代价与边界**：验收②"名单恰为四个"的适用范围是**产品自带的隔离主目录**（`DSH_HOME` 为空/仅含产品内容时成立，测试即在临时主目录上断言）；交付给用户后，若有人手工往 `$DSH_HOME/.agent-presets` 放预设，名单会多于四个——这是有意保留的逃生口，不是缺陷。不追加任何代码或配置。

### ③ 设置移除（DEC-025 / DEC-026）
`disabled: true` 关掉恰好五行：`ui-settings-general`、`ui-settings-models`、`ui-settings-plugin-inventory`、`ui-settings-plugins`，以及设置 provider 行（`packages/bundle/base/cordis.patch.yml:90-91` 的 `@deepseek-ai/dsh-settings-file`）。

**必须保留 `ui-settings`**（它是 `settingsScope`/`settingsSchema` 的唯一提供者；关掉会让 theme、locale、chat、conversation、permission 五个包永久 PENDING 且无报错），**必须保留 `ui-agent-preset`**（选择器与会话头标签不是设置功能）。机制：更晚的层可以关掉更早层的行（`packages/bundle/web-app/cordis.patch.yml:368-434` 已有先例），loader 支持（`vendor/loader/src/config/entry.ts:84-107`）。

## 验收（全部为可观测条件）

1. **执行级组合测试**（本卡的核心证据）：经真实 Loader 启动并 mount 每个预设，断言**每入口的解析工具集恰为其矩阵行**：yunying 与 shouhou 无任何 `taolu_*` 工具；shouqian 恰有 GBD + 文献计量；fangan 三个全有。这是能力隔离的**唯一**证明。
2. 预设名单恰为四个（yunying/shouqian/fangan/shouhou），标准/极简/ptc/cordis 不可选。
3. 设置移除后：产品里没有可达的设置入口；且聊天区、主题、本地化、输入框照常渲染（**无 PENDING 白屏**）。
4. `TAOLU_GBD_DATA_PATH` / `TAOLU_QA_SERVICE_ROOT` 缺失时的行为必须明确并写入验收。**架构师原卡对此的归因是错的**（实现者实测更正）：**变量缺席**产出的是**空串路径**，两个插件在 `assertConfigBounds` 阶段就拒绝，早于任何文件系统检查——`packages/taolu/tool-gbd/src/config.ts:110` 抛 `dataPath must not be blank`，`packages/taolu/tool-qa/src/config.ts:77` 抛 `qaServiceRoot must not be blank`。`SOURCE_MISSING`（`tool-gbd/src/workbook.ts:263`）与 `SERVICE_ROOT_MISSING`（`tool-qa/src/service.ts:106`）要求**非空但不可用**的路径。因此测试必须断言三种可观测行为：未设 → 指名行与键的配置失败；已配置但工作簿不存在 → `SOURCE_MISSING`；checkout 缺模块 → `SERVICE_ROOT_MISSING`。注意稳定错误码只存在于 `error.cause` 链上，不出现在被压平的报文里。
5. `packages/bundle/taolu-web/package.json` 的 `files` 覆盖 `presets/`。

## 不得据以判绿

- **`verify-cordis-config` 的 plane-separation 检查与闭包检查覆盖不到本改动**（glob 锚定在 `packages/preset/agent-presets/presets/*/`），且它比较的是**行 id**，而本项目用 `taolu-gbd` vs 宿主 `taolu-gbd-host`，id 本就不同——它对本改动永远是绿灯，**不构成证据**（DEC-031）。
- 本检出上 `verify-cordis-config` **必然退出 1**（`apps/cli/tests/profiles/acp/cordis.yml` 索引 mode `120000` 被 `core.symlinks=false` 物化成文本文件，非本任务引起）。不得把它写成绿条件。
- discovery 的健康检查**看不见**缺构建产物（README:179 "it never imports one"），所以"健康"不等于可启动。

## 已知残留（不在本卡范围，但必须记录）

`packages/taolu/tool-literature` **没有 `lib/index.js`**（只有 `lib/types/**`；tool-gbd 与 tool-qa 都有）。源码面测试经 tsconfig `paths` 正常解析，**构建产物面启动会失败**。产品发布前必须补齐，或明确产品只走源码启动。

## 预算

生产文件上限 3（`cordis.patch.yml`、`package.json`、测试文件 ≤2）。子代理：1 实现者 + 1 独立审查者。新增业务状态/模型调用/持久字段/后台调度 **均为 0**。

## 清单缺口：已闭合（架构师复核，2026-09-12）

spec 为构造真实执行器调用，从 brand 属主引入 `ToolCallId`：`import { ToolCallId } from '@deepseek-ai/dsh-llm'`（属主锚点 `packages/llm/llm/src/brand.ts:38`）。**该声明现已补齐并自洽。**

处置经过（架构师已逐项独立复核，非采信实现者）：
1. 补 `packages/bundle/taolu-web/package.json:50` 的 `"@deepseek-ai/dsh-llm": "workspace:^"`。
2. 首查锁文件无该 importer 条目 → 只读探测 `pnpm install --frozen-lockfile --lockfile-only` exit 1（`ERR_PNPM_OUTDATED_LOCKFILE`）。
3. **并行会话在此期间跑了一次 `pnpm install`**，把该条目写进了 `pnpm-lock.yaml`（锁文件 sha256 由 `7EA8DC8A…` 变为 `B81578CD…`，mtime `23:54:07`）。证据：退回清单行后探测方向**反转**为"1 dependencies were removed"——只有锁文件先有了条目才会如此。
4. 因此恢复清单行。架构师复核：`package.json:50` 存在该行；importer 含 `'@deepseek-ai/dsh-llm'`；`pnpm install --frozen-lockfile --lockfile-only` → **exit 0 / Already up to date**，探测前后锁文件哈希均为 `B81578CD…`（未写）。

**裁定：保持现状。** 此时退回清单行会让状态更糟——变成"锁文件有、清单无"，任何人跑 `--frozen-lockfile` 都会红。

**残留风险（显式记录，不可追溯消除）**：那次并行 `install` 是全量重写锁文件，是否顺带写入了该会话以外的其它改动**无法回溯验证**（旧内容未留存，只有旧哈希）。锁文件自此属于并行线的写入责任；本任务只证明"当前清单与当前锁文件互相一致、`--frozen-lockfile` 为 0"。

**范围影响**：`pnpm-lock.yaml` 会在范围核查中显示为"基线后改动·范围外"。归属为并行会话，**不记为本实现者越界**（见下节裁定理由）。

## 验收结论（架构师，2026-09-12）

**接受。** 独立审查者 `8fc04d39`（未绑定只读）裁决"可接受"：自跑 spec 15/15；负向对照在 `%TEMP%` 镜像中复现（注入一行宿主行 → `3 failed | 12 passed`，恰好隔离出三处）；执行器锚点逐条核实；**7 条替代可达路径全部排查为不可达**（scoped `view()` 分层、无 agent 走 global 层、`tools/execute` 监听器无法伪造成功、PTC `parent` token 非 scope 授权、直达注册表唯一消费者只查 `'read'`、子 agent 经 `composeFrom` 继承**父的**预设）；设置移除恰好 5 行且 `ui-settings`/`ui-agent-preset` 为 ACTIVE；`roots` 表达式经 loader 求值路径核实永不落回 cwd。

### 审查者的偏离声明（如实记录）

其写入被机制围栏拒绝，故负向对照在 `%TEMP%` 镜像进行，且镜像中 bundle 的 `cordis.patch.yml` 实际不被读取（根 `node_modules` junction 把 bundle 行解析回仓库），对照行走的是**镜像 profile 的 patch 层**。因此"把宿主行放回 bundle 文件本身也会红"**没有被独立复现**——但**实现者本人已在仓库内做过同一对照**（其报告：重新插入 `taolu-literature-host` → 2 条失败，随后撤回）。两次独立复现 + 一次仓库内原始路径，证据充分。

### 接受的残留缺口（已转交，不阻断）

1. **浏览器级证据缺失**：只验证到组合层（5 行 disabled、fiber ACTIVE），**没有浏览器/E2E 证据**证明"设置入口不可达且界面不白屏"。**转交 W3 验收**——W3 本就需要浏览器运行来验证入口阻断面，届时一并断言。
2. **F2 弱判别式**：反向对照的 `info?.code !== 'UNKNOWN_TOOL'` 对任何非 ToolNotFoundError 都成立；真正承重的是消息子串 `not readable as a workbook`（全仓仅 `packages/taolu/tool-gbd/src/workbook.ts:307` 抛出），因此"工具体确实执行到读工作簿那一步"**已被证明**，对照对本裁决充分。加固路径（令 `TaoluGbdError extends HarnessError`）即台账既有 open defect，属 `packages/taolu/**`，**不在本任务**。

### F1 裁定：范围核查工具的局限（按证据强度重新校准）

审查者称基线指纹已过期、且 `package.json` 指纹"只有 35 个 hex 字符"。**架构师复核后部分更正**：
- `package.json` 基线指纹实为 **40 个 hex 字符**（`b6e52f96571688c28009213dc439f74588dbb3ea`），长度合法；审查者报的"当前 hash"（`ed44b25f…`/`1210ac45…`/`d85f2696…`）与架构师实测（`f8d292ca…`/`c0ee8c0f…`/`208b4273…`）**不一致**，故**其哈希测量不可采信**。
- 架构师的决定性试验**推翻了"指纹=内容 SHA1"这一假设**：连**无人改动**的文件（`README.md`、`tsconfig.json`、`src/index.ts`、四个预设）指纹同样对不上 SHA1。因此"指纹过期"**无法由 SHA1 比对确立**。
- **但实质成立且以标签本身为证**：`cordis.patch.yml` 与 `package.json`（实现者改过）与 README、tsconfig（无人改动）拿到**同一个标签**「基线前已有（有指纹）」，只有基线后**新建**的文件才标「基线后改动」。**该标签记录的是基线时的状态，不是"自基线以来是否变更"的判定。**

**由此确立的验证规程（写入 DEC-033）**：范围核查是**归属与围栏**工具，不是内容 diff 工具。对基线前已脏的文件，它不区分"未变"与"已变"。因此**每次验收必须由审查者读取范围内文件的实际内容并逐项核对**，不得以范围核查的标签代替。本任务与 ENTRY-001 的两次审查都实际这样做了（均为逐文件读取 + 字节级门禁），结论不受影响。

## 已登记的后续项（不属于本任务）

1. **陈旧文档**：`packages/bundle/taolu-web/README.md` 的 "it holds three parts" 与仍写 `taolu-gbd-host` 的两行插入表（约 76–98 行）、其 `.zh.md` 与 `.i18n.yaml`；`packages/bundle/README.md:31` 与 `.zh.md`（"mounts `taolu-gbd-host` and `ui-taolu-research`"）；`scripts/verify-package-readme-model-experience.ts:142` 的允许清单理由仍在引用已删除的 GBD 宿主行；bundle `package.json` 的 `description` 也仍写着 "the GBD and literature Host tools … as one patch layer"。
2. **上面那条依赖声明 + 锁文件刷新。**

## 范围核查裁定（架构师，2026-09-12）

`architect_scope_check ENTRY-WIRE-001` 报 VIOLATION：10 个基线后改动落在允许范围外。**逐条核实后裁定为并行会话的污染，不是本任务越界，不阻断验收。**

依据：
1. 这 10 个文件是 `architect/tasks/LIT-UI-001.md`、`architect/audits/ACCEPT-QA-LIT-2026-09-12.md`，以及 `packages/client/ui-taolu-research/**` 下的文献 UI 实现与测试——全部属于 `architect/tasks.md` 中 ARCH-PARTITION-NOTE 所述的**并行售前研究线**，与本卡产物无关。
2. 本实现者的围栏在机制上只允许写三个路径，越界写入会被拒绝；其报告也恰好只列这三个文件。
3. 本卡的**范围内**改动恰好三项：`cordis.patch.yml`、`package.json`、`tests/entry-composition.spec.ts`，均正确。

不重新冻结基线：HEAD 未移动，范围内三个文件的内容正确，重冻结只会丢失可比对的基线。已把该归属信息同步给独立审查者，要求在裁决中不把这 10 个文件记为越界或缺陷。

**记录理由**：共享工作树中的兄弟改动会污染范围核查。此例外显式记录，不静默放行；若将来同一核查里出现**作用域内文件**的未授权改动，仍然照常阻断。

## 暂停条件

- 发现需要改本卡未列的文件 → 停止并回报，不自行扩范围。
- 组合测试需要改 `packages/taolu/**` 或 `packages/preset/**` 才能通过 → 停止并回报，那是设计问题不是实现问题。
