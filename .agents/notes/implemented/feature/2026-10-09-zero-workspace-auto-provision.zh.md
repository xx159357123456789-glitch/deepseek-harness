# Agent Note：零工作区部署在挂载时自动登记默认工作区

状态：已实现

[English](2026-10-09-zero-workspace-auto-provision.md) | 中文

## 问题

全新环境——同事的电脑、全新的 home 目录——无法通过入口门。没有登记工作区时，入口门给出目录步骤，其「选择目录」按钮调用 `uiWorkspace.pickDirectory()`，也就是目录选择器的 `pick` 动词。`pick` 硬性要求 `native` 能力（组合提供其他能力时，`workspace-controller/src/directory-picker.ts` 以 `directory-picker/unavailable` 拒绝），而网页组合只挂载 `browse` 后端。因此在网页上该按钮必然失败，加上入口门阻断整个应用，用户就是进不去。

## 决策

零工作区的部署在挂载时自行登记产品的默认工作区，走的是网页组合实际提供的能力：目录选择器 Remote 的 browse 动词（用户裁定 2026-09-26「向官方路径收敛」——与外壳自身流程使用同一 Remote 命名空间、同一 Workspace 登记机制，不搞平行机制）。

分层沿用该席位的既有分工：序列放在插件 `sidebar.settings` 的 inject 回调里，作为 `EntryRootInjected` 的新动词 `provisionWorkspace`；`EntryRoot.tsx` 只在每个应用生命周期点火一次（`useRef` 守卫，与上方自动进入同一模式），并显示该动词返回的失败文案。

### 登记序列与三种失败处置

`remote.directoryPicker.list(undefined)`（path 缺省即列主目录；清单的 `home` 字段作为默认位置的根）→ `createDirectory(home, 'taolu-workspace')` → `workspaces.create({ path })`。所有 Remote 返回一律按 `result.ok` 分支，不用 try/catch；`workspaces.create` 是 Client 服务面会抛错，其失败被捕获并措辞。三种线上应答各有处置：

| 应答 | 处置 |
|---|---|
| `createDirectory` 返回 `directory-picker/exists` | 忽略：默认目录已存在与新建同样是目标，拒绝的 `details.path` 携带该路径，且同路径的 Workspace 登记幂等。 |
| `list` 返回 `directory-picker/unavailable` 且 `details.capability === 'native'` | 静默返回：桌面 native 组合提供 pick 动词，手动目录步骤在那里可用且保留其角色；不显示错误。 |
| 其他任何失败（list、createDirectory 或登记） | 入口门显示字典文案 `entry.provisionFailed` 并原文附上线报文，目录步骤保留为回退。 |

目录步骤的「选择目录」按钮保持接 `pickDirectory()`——native 组合下它是正确的，browse 组合下属已知限制（改接应用内浏览对话框超出范围）。登记落地后工作区列表跟上，既有自动进入会连接新工作区并在其会话上选中默认入口（售前）：零点击路径止于对话之内。

## 考虑过的替代方案

**把「选择目录」指向应用内浏览对话框。** 用户否决：工作量更大，且同事仍需一次手动操作，与「双击即用」的目标相违。

**对 native 组合的 `unavailable` 应答显示错误。** 任务计划的停止条件直接点名：native 组合下手动步骤可用，报错就是误报。

**组件侧执行登记。** 从组件直接发 Remote 序列会把服务调用漏进展示层；该席位契约本就要求一切操作经 inject 面，故动词放在那里，组件只做守卫与一次 prop 调用。

## 后果

`inject` 增加 `remote.directoryPicker`（ui-workspace 惯例：子面随容器声明），因此所有挂载本包浏览器半区的测试台都要提供该命名空间——共享的 `entry-dependencies.client.ts` 桩为 browser-plugin、brand、picker-selection、theme 四个套件携带它，它们从不渲染入口门、只需 fiber 能挂载。失败文案是双语各一条参数化字典键，`verify-client-ui-i18n` 保持绿。未新增注册，README 的注册计数不受影响。

## 测试

entry-surface 组件测试翻转了零工作区用例：挂载即登记（每生命周期一次，经 store 的 choose/reset 翻转证明）、返回失败时渲染且目录步骤仍在、动词被拒时显示原因。entry-step 测试以记录型替身驱动真实注册走完整矩阵：`list(undefined)` → `createDirectory(home, 'taolu-workspace')` → `workspaces.create({ path })` 的顺序、`exists` 经 `details.path` 续跑、native `unavailable` 静默（无错误、无登记、手动步骤保留）、以及每条失败路径的字典文案。`pnpm vitest run packages/client/ui-taolu-research` 34 文件 617 通过，`pnpm run verify-client-ui-i18n` 报告 0 违规，两个被改源码的 scoped 覆盖增量为零。
