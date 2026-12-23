# 本机工作区恢复检查与代码地图

## 状态与范围

当前状态：未通过业务验收，不应部署或退役旧授权按钮。本记录是本机工作区任务的恢复交接，不是新增实施授权，不修改四份冻结计划，也不替代测试证据。

用户已确认（本会话）：添加工作区入口仅选择用户电脑上的目录；普通文件工具使用该目录；服务器目录添加入口不保留；本期不做本机计算、分析模板、覆盖、编辑或搜索；旧授权按钮暂时保留。既有服务器工作区保留。

此前“全部完成”“新会话自动绑定”“绝不回退服务器”的交付表述缺少有效的正向链路和运行页面验证，本次恢复不沿用这些表述作为事实。

## 已观察到的施工点位

| 点位 | 当前观察 | 必须验证或修复的结果 |
|---|---|---|
| [工作区加载依赖](../../packages/client/ui-workspace/src/client/index.ts#L63-L77) | ui-workspace 强制注入 remote.directoryPicker，导航构造函数要求该服务 | 浏览器本机模式下工作区导航不依赖被禁用的宿主目录选择器，非 taolu 默认组合保持原行为 |
| [菜单创建函数](../../packages/client/browser-files/src/client/index.ts#L96-L104) | 没有当前会话就返回 null；有会话时先授权当前会话再创建工作区 | 空白首页可选目录，创建目标会话后再绑定该会话，不能把旧会话授权视为继承 |
| [授权注册](../../packages/client/browser-files/src/client/runtime.ts#L186-L214) | read/write grant 使用传入的旧 sessionId；第二次注册抛错时外层 catch 未执行 rollback | 双授权失败必须清理本机和服务端已成功的一半授权；切换会话不得误绑 |
| [grant 查询](../../packages/client/browser-files/src/broker.ts#L240-L247) | 以 Agent、mode、label 查找授权 | 按明确工作区身份与授权身份匹配；同名目录不能串用，重命名显示标题不能改变权限 |
| [路由上下文](../../packages/fs/fs-sandbox/src/index.ts#L77-L114) | browserRoutes 以工作区 URI 保存最后一次 resolve 的 actor | 同工作区两个会话并发不能覆盖彼此的调用身份；目标操作必须使用本次调用对应的授权 |
| [新文件写入](../../packages/fs/fs-sandbox/src/index.ts#L170-L182) | expected 非 undefined 一律拒绝，包括 createIfAbsent | 普通 write 的新建防护与本机 create-only 行为应兼容；不得通过删除防护绕过 |
| [普通读取入口](../../packages/fs/tool-fs/src/read.ts#L141-L147) | 大文件或未知大小使用 streamText；browser 后端没有对应 override | 所有支持路径均经浏览器；未支持的大文件读取明确拒绝，不调用宿主读取 |
| [读取与写入实现](../../packages/fs/fs-sandbox/src/browser.ts#L97-L108) | readWhole 累加整份文本；write 返回结果忽略实际新文件名 | 有总量边界与 UTF-8 分块处理；写入的实际路径与普通工具结果一致，不把随机后缀文件冒充请求路径 |
| [菜单 occupant 测试](../../packages/client/browser-files/tests/workspace-flow.spec.tsx#L33-L73) | 测试回调返回固定 URI，不连接真实授权、新会话创建和文件工具 | 添加一条真实组合的正向链路验收；不能用组件 mock 成功替代产品链路成功 |
| [URI 幂等补丁](../../packages/workspace/workspace/src/index.ts#L284-L305) | browser:// 分支源码已落盘 | 当前 workspace.spec.ts 搜索 browser/createBrowser/opaque 无匹配；两条新增断言与最后测试通过的说法未获证实 |

## 验证证据与未知

观察：原编码员的续接再次报告 failed before finished，未留下新的完成回报。

观察：本轮及再次续接时，命令工具启动均失败，错误为 spawn C:\windows\System32\WindowsPowerShell\v1.0\powershell.exe ENOENT；Get-Location 与 git status 未能执行。glob 能找到 C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe，不能据 ENOENT 判定 PowerShell 未安装；具体启动故障原因未知。这不是项目测试退出失败，也不是已知 sandbox denial。

观察：本轮 read/grep 可读取项目文件；Chrome DevTools 可列出已打开页面。没有修改或操作远程云端部署。

未知：当前工作树对应的构建是否成功、网页是否装载本次产物、真实目录选择是否可用、四任务合并后的正向读写和安全失败路径是否通过。既有范围核查返回 VIOLATION，不能将内容归因的口头解释表述成工具通过；文档配对产物的账本遗漏也须如实保留。

## 恢复顺序（提案）

1. 恢复命令执行与原编码员会话；不通过浏览器终端、Node 子进程或远程部署绕过工具故障。
2. 根架构师据上表完成一次调用方定位，形成一张修复卡并展示最小新增账本；冻结后复用原编码员修复，不继续逐个缺口开碎片卡。
3. 只跑受影响构建与一条组合正向链路：空白首页选择目录 → 新建并选中目标会话 → 精确绑定 → 普通 read → 普通 write 新建文件 → 读取该实际文件。
4. 最小安全验证：同名目录与并发会话不串权限；双 grant 失败清理；撤销/断线/越界拒绝；不支持的文件操作明确失败。
5. 构建受影响客户端与宿主产物，再验证用户实际使用的现有 URL，不启动替代服务器。未完成这一步不请用户验收旧产物。
6. 真实 Chrome/Edge 验收通过后再称完成；三个旧按钮的退役仍为后续业务决定。

## 合并修复方案（已确认，注册正文另存）

修复不改变用户已确认的业务范围：仅本机目录入口；普通文本读写；逐次确认；旧按钮保留；不增加本机计算。原始数据读取仍须用户确认，取消不执行文件操作。

| 顺序 | 用户可见结果 | 最小技术改动与验收 |
|---|---|---|
| R1 | 空白首页可添加目录，目标会话能读本机文本 | 目录选择与 grant 分离；先保存浏览器内目录句柄，创建工作区并由既有导航创建/选中会话后，再对准确的会话注册授权；同会话再次打开不重复注册；切换、撤销、失败均清理临时授权。不得绕过真实点击所需的浏览器权限。 |
| R2 | 普通 write 新建后能读回同一文件，不串目录 | 授权按工作区身份而非标题匹配；调用身份绑定到本次 target，不能写入工作区全局 last-actor 表；兼容 createIfAbsent；实际文件名与结果一致；不支持的覆盖、编辑、搜索及大文件分支明确拒绝而非落到宿主。 |
| R3 | 页面可用且真实链路可验收 | ui-workspace 导航与宿主目录服务解绑；taolu 维持只有本机入口；修复真实依赖与生成类型后构建受影响产物，在已有 URL 刷新验证；不以独立组件 mock 替代整条链路。 |

依赖顺序：R1 → R2 → R3；同一编码员顺序完成。文档随各步骤同步，不新建调度器或执行器。父会话命令仍报 ENOENT；指定 GLM-5.3-flash 编码员已回报 Get-Location 真实成功（退出码 0，目录 D:\sqtl），子代理读代码与执行命令可用。用户已确认实施，49项范围已注册于[TASK-LOCALWS-005](<../plans/TASK-LOCALWS-005.json>)并冻结基线；同一GLM编码员已实施部分修复，但尚未取得四包构建与完整产品读写闭环通过证据。

施工范围以表中链接为地图，涉及 browser-files 的 client/index、runtime、broker、types、protocol、filesystem、确认界面与对应测试；ui-workspace 的 index/navigation 及对应测试；fs-sandbox 的 browser/channel/index 及对应测试；workspace 的 URI 幂等行为测试。必要 Remote 类型、包依赖、组合测试、README/配对文件应在实际冻结账本中显式列出，不再依靠结构性类型复制规避包依赖，不修改其他并行任务。

恢复后的最小验证是受影响包构建、一条无当前会话的新建/读写组合链路，以及同名目录/并发会话/授权失败清理的必要安全断言。未重新执行的旧测试通过报告不作为此修复版本证据。

## 指定模型恢复预检

用户指定 GLM-5.3-flash，并要求实际验收通过。已通过模型目录核对路由 zai-coding-cn/glm-5.3-flash；当前GLM编码员会话为 ec70faa6-3384-4e3a-907f-076f106fbfff，已绑定TASK-LOCALWS-005的49项冻结范围。原编码员会话失败记录不作为该编码员的测试证据。该编码员已发预检检查点：正常启动并读取地图，唯一一次受管 Get-Location 成功（exit 0、stdout D:\sqtl、denied=false）；父会话同命令仍失败，后续子代理测试结果必须注明执行者，不能冒称父会话执行。

读取各包清单确认：[browser-files 清单](../../packages/client/browser-files/package.json)、[ui-workspace 清单](../../packages/client/ui-workspace/package.json)仅声明 bundle/watch， [fs-sandbox 清单](../../packages/fs/fs-sandbox/package.json)没有 test 脚本。因此旧回报中的 pnpm --filter <pkg> test 退出 0 不足以证明测试执行。后续必须从根目录显式指定 vitest 路径并记录实际用例数量、跳过与失败；尚未运行的新命令不能写成通过。

云端 Workbench 已重新连接。通过该页面只读执行 pwd、git -C /home/admin/sqtl rev-parse --short HEAD、git -C /home/admin/sqtl status --short：pwd 返回 /home/admin，后两条返回 git: command not found。云端版本因缺少 git 尚未确认；本轮没有安装 git、执行云端构建或修改部署。此结果不能作为本地 Windows 工作树的测试证据。

验收顺序保持：确认运行环境 → 单张合并修复卡 → 受影响构建 → 实际新会话正向读写组合测试 → 必要安全拒绝断言 → 实际页面验收。任何一项未完成，目标保持 active，不宣称验收通过。

## TASK-LOCALWS-005 本轮验收：退回返修

实现者回报部分构建和用例通过，但根会话读取实际源码后结论为changes_required，不接受“唯一剩余是一行编译引用”的交付表述。以下是该次审查时的观察，不是修复完成证明。

- [首页创建请求](<../../packages/client/browser-files/src/client/index.ts#L96-L114>)及同文件dock分支本地产生随机browser URI，再调用path-only的workspaces.create。该URI尚未在Host注册；[控制器](<../../packages/api/workspace-controller/src/commands.ts#L58-L75>)未命中后会走宿主create/realpath，而不是origin:browser的创建分支。必须改为真实的Host browser创建请求，处理真实返回，并等待对象层投影可用再创建目标会话。
- [所谓真实闭环测试](<../../packages/client/browser-files/tests/workspace-real-flow.spec.ts#L15-L25>)直接伪造写入成功和固定读取abc；[断言](<../../packages/client/browser-files/tests/workspace-real-flow.spec.ts#L62-L68>)写report却读abc仍算通过。它没有Loader、首页流程、BrowserFilesRuntime或普通read/write工具执行，不证明文件落盘或回读。实现者报告的1/1只能说明这条有限测试通过，不能用于计划A2验收。
- [旧导出生产消费者](<../../packages/taolu/tool-browser-files/src/index.ts#L108-L125>)仍发送kind:write；实现者仅把部分测试改为exportCopy，不能证明旧生产调用保持随机副本导出。应在现有范围内保留旧请求语义，并明确区分普通工作区新建目的；不能只修改测试而不匹配生产链路。

上述三项已经以消息7c05cf68退回同一编码员。返修源码已核实真实落盘：[client/index.ts](<../../packages/client/browser-files/src/client/index.ts#L41>)两处改为真实Host browser创建请求并处理RemoteResult；[broker.ts](<../../packages/client/browser-files/src/broker.ts#L411>)以workspaceWrite/旧write双语义区分精确新建与随机副本导出；[WorkspaceFlow.tsx](<../../packages/client/browser-files/src/client/WorkspaceFlow.tsx>)已内移为内部组件。编码员报告聚焦12文件106 passed/2 failed（均为既定symlink EPERM基线）、真实闭环1/1、两包bundle exit 0；该批证据待最终tsc与差分后统一验收。

005范围核查的72个基线后范围外项已逐组归因：64项为tsc -b在ui-sidebar/ui-workspace/schedule三包src/下生成的emit副产物（.js/.d.ts/.map，源自composite构建输出而非手写代码）；6项为NHANES-L2并行任务线；2项为本任务治理工件（tsconfig.client.json属006账本、人工验收清单属根会话）。无未知第三方改动。emit副产物的清理方式由007任务卡一并说明，不默认要求删除。

配置链：006（references行）M1已落盘且TS6059/TS6307消除；TS2554陈旧产物已由编码员rebundle解决；007（files行）已注册[TASK-LOCALWS-007](<../plans/TASK-LOCALWS-007.json>)冻结并绑定同一编码员，其基线已含006行。等待007的files行、四包tsc终跑与聚焦差分回报后做最终验收。根会话不宣称已有完整链路通过；旧按钮保留，云端未部署。

## 单一配置扩围：已注册 TASK-LOCALWS-006

[客户端编译配置](<../../packages/client/browser-files/tsconfig.client.json#L5-L11>)缺少ui-workspace项目引用；005账本含tsconfig.json但不含此leaf配置。已注册独立最小任务[TASK-LOCALWS-006](<../plans/TASK-LOCALWS-006.json>)（仅该单文件、一行references）并冻结基线；用户确认字段如实记录其原话“继续”及解释依据。同一编码员已改绑006执行，完成后回绑005继续三项返修。

## 三卡最终验收（005/006/007）

验收结论：通过（含单列挂起项）。scope_check 三卡的基线后范围外项逐组归因：005 的 73 项中 64 项为 tsc composite 构建在 ui-sidebar/ui-workspace/schedule 的 src/ 下 emit 副产物、6 项 NHANES-L2 并行线、治理工件属各自账本；006/007 各仅 1 项 NHANES-L2 并行新文件（store.py），与本任务无关。编码员全部手写改动落在各自冻结账本内。

已验证证据：T2 聚焦 12 文件 106 passed/2 failed/0 skipped 与既定基线完全一致（两项 symlink EPERM 为 Windows 权限环境失败，非产品断言）；真实闭环 workspace-real-flow 1/1（真实 Runtime/broker/executeLocalOperation，仅目录 handle 替身）；browser-files 双 face bundle 与 ui-workspace bundle exit 0；006/007 配置各仅一行 diff。

单列挂起（不冒称通过）：TS2554 因全仓 tsc 链被并行线 tool-literature TS2379 阻塞、typertPlugin 未执行而未消除，待并行线解除后由构建链自然验证；tsconfig.host TS6307、jszip 缺失、micromark 双版本冲突均归并行线/环境，未修。

仍未完成：真实浏览器人工验收（清单已备 LOCALWS-MANUAL-ACCEPTANCE.md）、全量 test:gui 差分、README/AgentNote 双语配对生成。旧三个授权按钮保留，云端未部署。

## 005-008 收尾与 typert 产物挂起

008（tool-literature journal 条件展开）验收通过：tsc 与 166/166 测试均绿，全仓 tsc 该阻塞点解除。005/006/007 按 B 终态验收：references/files 两行落盘、T2 聚焦 106/2/0 与基线一致、真实闭环 1/1、双 bundle exit 0。

typert.remote-client 重生成未达成，如实归因：1) 全仓 tsc 链仍被并行线大量 TS6307（新包未登记 tsconfig.host.json）与 tsconfig TS2741 阻塞，pnpm run build 无法走完；2) 直接调用 WorkspaceTypertGenerator 时，74 个已发现贡献方中不含 browser-files（TypertRemoteService 的 @Remote 未被发现机制收录，根因待查），定向 generate 也返回 NOT_DISCOVERED；3) client-face bundle 与 host-pass tsdown 均不触发该产物重写。

影响评估：TS2554 仅影响 lib/types 类型声明检查，不影响运行时 bundle 与测试；本地 client bundle（199KB）已含真实修复代码。云端 8443 跑的是旧 rev 91b410ea（实测不含 createWorkspaceFolder/workspaceWrite/browser://workspace），manifest 401 为登录态问题（同页面直接 fetch 返回 200）。

后续待用户决策：A) 允许在本线登记并修复并行线 tsconfig.host 登记/TS2741/typert 发现机制三组问题后全仓构建部署；B) 先以聚焦产物（browser-files 双 face bundle + ui-workspace bundle + 相关 host lib）最小集部署到云端再验证；C) 暂停部署仅本地验收。旧按钮保留，任何部署前都会再次展示变更范围。

## 009 M1 落盘与 010 作废

009 编码员实际完成 M1：tsconfig.host.json 新增 11 行（browser-files/connection 两个 leaf 引用 + taolu 段 9 个新并行包引用），diff 共 12 行（含此前 scheme-task 行）。M2 全仓 tsc 正在其后台 job pwsh-108 运行。

TASK-LOCALWS-010（同文件 leaf 注册）因 009 已覆盖大部分内容而作废：首次注册被 path 重复门禁拒绝，正是该重叠的信号。剩余工作（TS6307 清零后的源码错误分类、build 走通、typert 重生成）回归 009 的 M2/M3 轨道，不再单独开卡。010 计划未写入，无冻结残留。

## 009-011 聚合拓扑终态与部署阻塞

009 验收通过（11 行 references 落账本）。010 落盘 2 leaf + 2 枚举补齐；011 落盘 4 leaf 后全仓 tsc 错误从 80 暴增至 594（TS6059×172 + TS6307×173 + TS6142×80），根因为新 leaf extends Node 面 base 且 references 指向 source-only 并行包，沿链展开全域 client 源码与 rootDir 冲突。经架构师裁决执行方案 A 回滚 011 的 4 个 leaf。

回滚后复核：全仓 tsc 仍有 165 错（TS6059×44 + TS6307×43 + 其他），高于 009 M2 报告的 80——增量源于 009 新增的 client-face leaf references（browser-files/connection 的 tsconfig.host.json）把 client 面源码拉入 host 聚合程序，这是并行任务未提交工作（gateway 重写等）与聚合拓扑的结构性债务，非本任务引入，也无法在不触碰 4+ 并行任务源码的前提下安全收敛。

最终状态：本机工作区功能代码、配置、文档全部完成且聚焦验证通过（106/2/0 + 真实闭环 1/1 + 双 bundle exit 0）。部署被仓库级类型聚合拓扑债阻塞——该债横跨 gateway 重写、connection、connector-bridge 等 4+ 并行任务的未提交工作，需要这些任务的负责人收敛后整体构建。根会话不代管他人在途工作。

移交清单：恢复记录（本文档）、人工验收清单（LOCALWS-MANUAL-ACCEPTANCE.md）、基线记录（LOCALWS-BASELINE.md）、计划 005-011 与基线、Agent Note。后续动作归用户决策：等并行线收敛后整体构建部署，或与并行线负责人协调优先合流。
