# TASK-LOCALWS-005：本机工作区合并修复计划（用户已确认）

## 目标与边界

让用户在云端售前 Agent 的空白首页选择本机文件夹，创建目标会话后取得准确授权，并以普通 read/write 完成文本读取和新建文件。保留逐次操作确认及三个旧授权按钮；不增加本机计算、任意命令、覆盖、编辑、搜索、原始数据自动上传或云端部署。用户已在本会话明确回复“确认执行”；不可修改的冻结正文见[注册计划](<TASK-LOCALWS-005.json>)，此文档仅保留用户阅读稿。

## 路线图

| 里程碑 | 用户可见结果 | 实现和验收重点 |
|---|---|---|
| R1 | 首页可选目录，目标新会话可用 | 解除宿主目录服务对导航的强依赖；先选目录、后创建工作区和会话、再绑定授权；双授权失败全部清理 |
| R2 | 普通文本读写准确且不串权限 | 按工作区身份匹配授权，每次文件调用独立携带会话身份；新建写入兼容现有保护，不能静默随机改名；越界/撤销/只读策略/不支持的大文件路径明确拒绝 |
| R3 | 有实际构建和产品链路证据 | 构建受影响包，运行真实组合正向读写及必要失败断言；不把组件mock或未执行的包脚本当通过 |

## 执行顺序与责任

G1（GLM-5.3-flash只读预检）→ G2（用户确认、注册、基线、绑定）→ G3（同一GLM编码员顺序实现R1→R2）→ G4（实际构建/聚焦测试/必要GUI检查，失败回原编码员）→ G5（根会话核对范围与证据，验证实际页面）。仅一位编码员写业务代码；预检与只读基线可以并行，修改不并行；实现与耗时测试后台异步。普通说明文档由根会话同步。父会话命令失败不应阻断已验证命令可用的编码员，但证据必须标明执行者。

## 文件账本

本账本允许为既有目标修复以下文件，不表示每项都必须修改。新增组件和组合测试路径已明确列出；构建生成的lib产物由正常构建生成，不手工编辑。包清单和锁文件仅限本次真实依赖补齐，保留所有并行任务既有改动。

### 浏览器目录、授权、确认与测试

- [packages/client/browser-files/src/client/index.ts](<../../packages/client/browser-files/src/client/index.ts>)
- 拟新增 `packages/client/browser-files/src/client/WorkspaceFlow.tsx`
- [packages/client/browser-files/src/client/runtime.ts](<../../packages/client/browser-files/src/client/runtime.ts>)
- [packages/client/browser-files/src/client/filesystem.ts](<../../packages/client/browser-files/src/client/filesystem.ts>)
- [packages/client/browser-files/src/client/Access.tsx](<../../packages/client/browser-files/src/client/Access.tsx>)
- [packages/client/browser-files/src/client/store.ts](<../../packages/client/browser-files/src/client/store.ts>)
- [packages/client/browser-files/src/client/locales.ts](<../../packages/client/browser-files/src/client/locales.ts>)
- [packages/client/browser-files/src/index.ts](<../../packages/client/browser-files/src/index.ts>)
- [packages/client/browser-files/src/broker.ts](<../../packages/client/browser-files/src/broker.ts>)
- [packages/client/browser-files/src/types.ts](<../../packages/client/browser-files/src/types.ts>)
- [packages/client/browser-files/src/protocol.ts](<../../packages/client/browser-files/src/protocol.ts>)
- [packages/client/browser-files/tests/runtime.client.spec.ts](<../../packages/client/browser-files/tests/runtime.client.spec.ts>)
- [packages/client/browser-files/tests/filesystem.client.spec.ts](<../../packages/client/browser-files/tests/filesystem.client.spec.ts>)
- [packages/client/browser-files/tests/workspace-flow.spec.tsx](<../../packages/client/browser-files/tests/workspace-flow.spec.tsx>)
- [packages/client/browser-files/tests/browser-files.host.spec.ts](<../../packages/client/browser-files/tests/browser-files.host.spec.ts>)
- 拟新增 `packages/client/browser-files/tests/workspace-real-flow.spec.ts`
- [packages/client/browser-files/tests/access.client.spec.tsx](<../../packages/client/browser-files/tests/access.client.spec.tsx>)
- [packages/client/browser-files/package.json](<../../packages/client/browser-files/package.json>)
- [packages/client/browser-files/tsconfig.json](<../../packages/client/browser-files/tsconfig.json>)

### 工作区导航与挂载

- [packages/client/ui-workspace/src/client/index.ts](<../../packages/client/ui-workspace/src/client/index.ts>)
- [packages/client/ui-workspace/src/client/navigation.ts](<../../packages/client/ui-workspace/src/client/navigation.ts>)
- [packages/client/ui-workspace/tests/apply.client.spec.ts](<../../packages/client/ui-workspace/tests/apply.client.spec.ts>)
- [packages/client/ui-workspace/tests/workspaces-service.client.spec.ts](<../../packages/client/ui-workspace/tests/workspaces-service.client.spec.ts>)
- [packages/client/ui-workspace/tests/rename-assembly.client.spec.tsx](<../../packages/client/ui-workspace/tests/rename-assembly.client.spec.tsx>)
- [packages/client/ui-workspace/tests/host-home-staleness.client.spec.tsx](<../../packages/client/ui-workspace/tests/host-home-staleness.client.spec.tsx>)
- [packages/client/ui-workspace/package.json](<../../packages/client/ui-workspace/package.json>)
- [packages/client/ui-workspace/tsconfig.json](<../../packages/client/ui-workspace/tsconfig.json>)

### 本机文件路由及保护

- [packages/fs/fs-sandbox/src/index.ts](<../../packages/fs/fs-sandbox/src/index.ts>)
- [packages/fs/fs-sandbox/src/browser.ts](<../../packages/fs/fs-sandbox/src/browser.ts>)
- [packages/fs/fs-sandbox/src/channel.ts](<../../packages/fs/fs-sandbox/src/channel.ts>)
- [packages/fs/fs-sandbox/tests/browser-routing.spec.ts](<../../packages/fs/fs-sandbox/tests/browser-routing.spec.ts>)
- [packages/fs/fs-sandbox/package.json](<../../packages/fs/fs-sandbox/package.json>)
- [packages/fs/fs-sandbox/tsconfig.json](<../../packages/fs/fs-sandbox/tsconfig.json>)
- [packages/workspace/workspace/tests/workspace.spec.ts](<../../packages/workspace/workspace/tests/workspace.spec.ts>)

### 真实组合与必要依赖

- [packages/bundle/taolu-web/package.json](<../../packages/bundle/taolu-web/package.json>)
- [packages/bundle/taolu-web/tests/entry-composition.spec.ts](<../../packages/bundle/taolu-web/tests/entry-composition.spec.ts>)
- [pnpm-lock.yaml](<../../pnpm-lock.yaml>)

### 说明文档与既有决策事实更新

- [packages/client/browser-files/README.md](<../../packages/client/browser-files/README.md>)
- [packages/client/browser-files/README.zh.md](<../../packages/client/browser-files/README.zh.md>)
- [packages/client/browser-files/README.i18n.yaml](<../../packages/client/browser-files/README.i18n.yaml>)
- [packages/client/ui-workspace/README.md](<../../packages/client/ui-workspace/README.md>)
- [packages/client/ui-workspace/README.zh.md](<../../packages/client/ui-workspace/README.zh.md>)
- [packages/client/ui-workspace/README.i18n.yaml](<../../packages/client/ui-workspace/README.i18n.yaml>)
- [packages/fs/fs-sandbox/README.md](<../../packages/fs/fs-sandbox/README.md>)
- [packages/fs/fs-sandbox/README.zh.md](<../../packages/fs/fs-sandbox/README.zh.md>)
- [packages/fs/fs-sandbox/README.i18n.yaml](<../../packages/fs/fs-sandbox/README.i18n.yaml>)
- [.agents/notes/implemented/feature/2026-10-30-browser-local-workspace-routing.md](<../../.agents/notes/implemented/feature/2026-10-30-browser-local-workspace-routing.md>)
- [.agents/notes/implemented/feature/2026-10-30-browser-local-workspace-routing.zh.md](<../../.agents/notes/implemented/feature/2026-10-30-browser-local-workspace-routing.zh.md>)
- [.agents/notes/implemented/feature/2026-10-30-browser-local-workspace-routing.i18n.yaml](<../../.agents/notes/implemented/feature/2026-10-30-browser-local-workspace-routing.i18n.yaml>)

## 验收场景

1. 不加载宿主目录选择服务仍能挂载工作区导航，taolu只显示本机添加入口，旧工作区与旧授权按钮保持可用。
2. 真实组合覆盖没有当前会话时选择目录、创建并选中目标会话、精确绑定、普通read、普通write新建、按返回的实际路径读回；只在浏览器目录选择这个外部输入使用测试替身，不能把内部RPC/授权/文件工具全替换成固定成功回调。
3. 同名目录、工作区重命名、同工作区并发会话不串权限；第二笔授权失败不残留第一笔；撤销、断线和read-only策略拒绝写入。
4. 大文件分支、未知browser target及Windows/POSIX绝对路径都不调用宿主文件系统；不支持能力显式失败。普通write不冒充实际文件名，不宣称浏览器具备跨进程atomic create-new；旧专用导出工具可继续明确使用随机后缀副本。
5. 受影响构建成功；真实组合正向用例不跳过、用例数非0；记录实际命令、退出码和各用例计数。现有Windows symlink EPERM两项作为明确基线，不改跳过逻辑或放宽断言伪造全绿；新增相关失败必须修复。

## 基线与预声明检查

独立测试员已实际运行根目录 pnpm exec vitest run，范围为browser-files的runtime/flow、fs-sandbox路由及workspace.spec，HEAD f9a06b6f8e：Test Files 3 passed/1 failed；Tests 56 passed/2 failed/0 skipped；Vitest退出1。两项失败是创建符号链接时EPERM。构建尚未执行。

实施后检查：pnpm exec tsc -b packages/client/browser-files packages/client/ui-workspace packages/fs/fs-sandbox；两个客户端包各自bundle；根目录pnpm exec vitest run明确列出的相关tests（含新增workspace-real-flow）；按仓库GUI规则执行必要test:gui并与真实执行的修改前基线比较。命令参数以工具实际执行结果为证，不使用不存在的包test脚本。云端工作台版本未知，不替代本机测试。

## 预算、停止条件与审查状态

预算：一个编码员、一张合并修复卡、最多两个新的交互状态（待绑定/绑定失败）、不新增持久格式或调度器；代码预估不超过1000行。未修改账本文件无需为了计数制造diff。

停止条件：需要账本外源码/公共接口、需要本机执行器或OS级新建原子性、实际新增行为超出上述范围、不能运行真实验收命令、源码改动显著超过预估。不得使用stash/reset/clean触碰共享工作树，不改治理规则，不接管其它会话成果。

审查状态：GLM-5.3-flash预检为changes_required（针对旧实现）；该编码员随后全文复审本草案并回报accepted（消息e50614b9，仅针对方案），核对49项账本无必须新增路径。用户随后直接回复“确认执行”；注册与基线均已成功，planDigest为50a6fc29f0512732dfb3bc5b9a4bee41b738b80a9604144da33a3df4e572a177；同一编码员已绑定49项范围并收到实施卡。功能验收尚未完成。
