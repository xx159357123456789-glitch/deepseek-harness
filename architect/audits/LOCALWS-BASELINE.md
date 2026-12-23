# 本机工作区修复前测试基线

## 结论

实际执行的测试没有全绿：4个文件中3个通过、1个失败；58个用例中56个通过、2个失败、0个跳过。此记录是修复前基线，不是产品验收通过证明。

## 执行者与版本

执行者：用户指定模型 GLM-5.3-flash 的独立只读测试员；运行凭证 runId 为 21e4cbec-a234-4a63-a325-b728f5e34970。父会话未冒称在自己的命令通道运行这些测试。

测试目录：D:\sqtl。测试员读取的 git HEAD 为 f9a06b6f8e，Vitest版本4.1.8，耗时5.60秒。工作树存在大量未提交改动，HEAD不等于完整源码版本指纹；测试员未保存全部文件hash，也未能严格比较被截断的前后git status，因此不能据此证明工作树字节完全未变。

## 实际命令

在项目根目录执行，受管pwsh，timeoutMs=300000；未使用stash、reset、clean或远程终端替代。

```powershell
pnpm exec vitest run packages/client/browser-files/tests/runtime.client.spec.ts packages/client/browser-files/tests/workspace-flow.spec.tsx packages/fs/fs-sandbox/tests/browser-routing.spec.ts packages/workspace/workspace/tests/workspace.spec.ts
```

被测Vitest真实退出码为1。包裹脚本退出码0只表明脚本正常结束，不能当作测试成功。

```text
Test Files  1 failed | 3 passed (4)
     Tests  2 failed | 56 passed (58)
```

## 两个实际失败

- [workspace.spec.ts:212](<../../packages/workspace/workspace/tests/workspace.spec.ts#L212>)：bootstraps once from list headers only…，创建older-link符号链接时返回EPERM。
- [workspace.spec.ts:382](<../../packages/workspace/workspace/tests/workspace.spec.ts#L382>)：creates newest-first and idempotently reuses…，创建first-link符号链接时返回EPERM。

这两项在操作系统创建符号链接处失败，尚未到达相应产品断言。它们不能证明产品断言通过，也不能靠删除测试或新增skip来消除。测试员没有开启Windows开发者模式、提权或更改系统配置。

## 后续验收要求

修复后必须记录新的实际构建与测试命令、退出码、用例数和跳过数。新增的真实组合正向链路必须执行且通过，不能引用本次基线或mock成功作为新会话授权/普通文件写入成功的证据。

本次没有执行受影响包构建、完整GUI测试或真实Chrome/Edge目录选择；不能在交付时写成这些步骤已通过。详细修复范围见[合并修复计划](<../plans/TASK-LOCALWS-005-PROPOSAL.md>)，当前仅草案，尚待用户确认。

## 补充：修改前全量 GUI 基线（实现者回报）

指定编码员 ec70faa6-3384-4e3a-907f-076f106fbfff 在开始源码修改前执行 test:gui，回报后台作业 pwsh-276 已结束、真实退出码1、耗时267.83秒。此处记录该回报，不冒称由父会话执行；完整命令原文与job_output收集凭证待实现者最终报告补齐。

```text
Test Files  15 failed | 412 passed (427)
     Tests  82 failed | 6054 passed | 1 skipped
Unhandled Errors  59
```

实现者举出的失败样例为ui-settings-models的document is not defined，但这不能归因全部82个失败和59个未处理错误。全量GUI没有通过。它与前述4文件聚焦基线是两个不同的检查，计数和结论不能混用。

本次修复的验收仍必须实际覆盖受影响包的改动测试、真实新会话授权及普通文件读写闭环；新增正向链路必须不跳过且通过。不能以全量基线已有失败为由忽略修改包内的新错误，也不能为消除无关基线失败扩大代码范围。

## 实施中检查：导航解绑未通过

独立只读GLM测试员（runId 9e704b8c-f5be-4cdc-abc1-dee5ef3012cc）运行下列四个明确测试文件，Vitest真实退出1，耗时14.28秒，Test Files为2 passed/2 failed；Tests为8 passed/19 failed/0 skipped。这是R1a中间状态检查，不是修改前基线或最终验收。

```powershell
pnpm exec vitest run packages/client/ui-workspace/tests/apply.client.spec.ts packages/client/ui-workspace/tests/workspaces-service.client.spec.ts packages/client/ui-workspace/tests/rename-assembly.client.spec.tsx packages/client/ui-workspace/tests/host-home-staleness.client.spec.tsx
```

测试员比较了这四份测试及ui-workspace源码index/navigation的前后SHA256，回报六项均一致。父会话没有取得完整64位哈希原文，因此此处记录测试员的比较结论，不冒称父会话独立复算。

失败定位：[apply断言](<../../packages/client/ui-workspace/tests/apply.client.spec.ts#L94-L103>)仍要求remote.directoryPicker，另有组件注册断言失败；[workspaces-service共享fixture](<../../packages/client/ui-workspace/tests/workspaces-service.client.spec.ts#L203-L211>)仍使用带directoryPicker的四参数构造，17项失败都经过此fixture。完整错误正文未被测试员保留，不能推断每个失败都已找到根因。rename-assembly和host-home-staleness两文件通过。

这些是受影响范围内的失败，已经原样发回实现者（消息1f07e000）；不归为无关环境问题，不删测试或放宽断言来消除。完成其余R1/R2后必须修复并重跑，且正向会话读写闭环仍需独立通过。
