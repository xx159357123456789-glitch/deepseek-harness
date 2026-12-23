---
kind: plan
description: "事项105修订版：SQTL 新版构建恢复短计划。本单只做构建恢复与真实启动验收；退役迁移 A1–A10 剩余事项保留原单。修订依据总管 msg_066d5ac84ad7。"
---

# SQTL 新版构建恢复短计划（事项105，修订版）

日期：2026-12-01。修订版次：2（按总管四点修订）。状态：实施暂停复盘；原编码员已关闭。P1/P2 历史通过结论保留；P3/P4 未完成。下方分工与步骤是历史记录，不作为当前执行指令；恢复需另行用户授权。
分工：sqtl 协调；编码员沿用 dispatch ctx_f4fa8c70f986（工位 sqtl-retire-legacy），不新开工人。
范围划分：本单只管构建恢复、真实启动和关键入口验收。旧方案台页面与本地目录服务退役迁移（A1–A10）留在原单 `2026-12-01-retire-legacy-sqtl.md`。本单不停任何旧服务，不把迁移并入。

## 一、目标产物与启动入口（逐项）

| # | 目标产物 | 当前状态 | 证据 |
|---|---|---|---|
| P1 | QA host 编译产物 92 个（`qa-host-build-v5`） | 已完成 | v5 回执 verify valid |
| P2 | QA host bundle：`qa-host-bundle-v2/lib/index.js`，122046B，sha256 `f836…71`，22 个业务模块 | 已完成 | bundle v2 回执 verify valid |
| P3 | bundle 接入固定新版工作台运行时 | 未完成：`loadedIntoFixedRuntime:false` | bundle v2 stdout |
| P4 | 固定工作台真实启动 + 浏览器关键入口操作 | 未完成 | 无 |

接入路径：`ui-taolu-research`（v0.1.5-rc.3）是注入工作台的 client 模块，QA host bundle 是其 tool-qa 工具宿主。工作台加载 client 模块，client 模块调用 QA host。
真实启动入口候选（来自仓库 package.json，未实测）：
- `dsh`：`node --import tsx/esm apps/cli/src/bin.ts`（CLI，事项48隔离服务即用 createApp 路径）。
- `dev:web`：`tsx scripts/dev-web.ts --poll`（Web 开发服务）。
S3 第一步：核对固定工作台实际用哪个入口，再真实启动。启动命令、端口、进程归属逐项落回执。
复用固定底座允许；不要求全仓绿。但局部编译+打包只等于 P1+P2；P3+P4 未完成前，整项不算完成。

## 二、失败链与根因（不再重查，结论保留）

- 首错 TS2883，`tool-scheme-qa/src/projection.ts`，zod 4.4.3 类型不可移植。v3（11 条诊断）→ v4（2 条）→ v5 类型注解后通过。证据：`fixed-host-qa-compile-v3/v4/v5-receipt.json.stdout`。
- 打包 v1 失败一次（exit 1）→ v2 通过（tsdown 0.22.2，524ms，峰值 117 MiB）。证据：`fixed-host-qa-bundle-v1/v2` 回执。
- v1/v3/v4 的 `invalid_receipt` 均为 exit 非零连带，非独立根因。

## 三、步骤与复用条件

- S1 编译（已完成）：复用条件——源码与构建输入未变（349 文件清单+哈希在 `fixed-host-qa-compile-result-v5.json`）。变更则重验受影响步骤：QA 源码变→重验 S1；构建配置或依赖变→重验 S1+P2。
- S2 打包（已完成）：复用条件同上；bundle 输入是 S1 产物与 `bundle-fixed-host-qa-v1.mjs` 脚本，任一变更即重跑。
- S3 接入与真实启动（下一步）：先核对固定工作台实际启动入口（候选见上表）；接入 P3；用该入口真实启动 P4；浏览器操作关键入口；截图+控制台+网络记录落回执。
- S4 关键入口验收（本单范围）：仅启动成功、页面可达、QA 入口可用、无新增控制台错误、旧接口退役请求为 0 五项。
- S5 合入准备：新包 `tool-scheme-qa` 未入 Git；差异清单与白名单另报范围，主检出写入前须批准。

第一检查点：S3 真实启动回执（下一步交付）。预计投入：1–2 轮编码回执；此为估计，不是预算限制。
同错两现动作：同一报错出现 2 次，禁第 3 次同法重试；换假设或上报总管（RULES 既定）。
工位用量归属：全部工作记在 dispatch ctx_f4fa8c70f986 / 工位 sqtl-retire-legacy；每步 run/verify 回执计数；模型请求与产物落 `D:/pm/tasks/2026-12-01-sqtl-retire-legacy/outputs/`。用量台账保留完整归属，不与原退役迁移单混计。

## 四、云端结论（修订，取代旧结论）

| 时点（UTC） | 事件 | 结论 |
|---|---|---|
| 05:36:27 | cloud-resource-limit-v1：用户级限额 enforced=false | 用户级路径不可行（旧证据） |
| 05:44:19 | cloud-admin-capability-v1：admin 具 `NOPASSWD: ALL`；cgroup v1 控制器存在 | 管理员能力具备 |
| 05:45:55 | cloud-system-limit-v1：系统级临时单元 enforced=true（384 MiB memsw、CPU 0.5、pids 32、childSameGroup、noNewPrivileges） | 一次性探针通过 |
| 05:45:55 后 | 单元已卸载（LoadState=not-found） | 限额随之撤销 |

修订结论：临时探针通过不等于当前环境持续受控。探针即建即撤，buildStarted=false、sourceUploaded=false，未做真实云构建。本单当前用本地构建（P1+P2 已过），不依赖云路径。若后续需云构建，前置条件是先建立受控构建单元并逐项核指针；临时探针结果只能证明可行路径存在，不能记为环境已受控。

## 五、已确认 / 待验证 / 未知

已确认：P1、P2 完成；TS2883 已修；云端一次性硬限额路径存在且已撤销；运行实例为主检出 cloud-tunnel adapter（PID 38248）+ 事项48隔离服务 6 进程。
待验证：固定工作台实际启动入口；bundle 接入运行时方式（P3）；启动后关键入口行为（P4）。
未知：新包合入路径（S5 另报）；云构建是否需要（本单暂不需要）。

## 六、复用资产（保留）

pm-exec run/verify 回执体系；`run-local-single-child.mjs` 资源观察器；`fixed-host-qa.tsconfig.json`；`fixed-host-sdk-manifest-v3.json`；`admin-build-limit-proposal.md`（云路径备用）；#77 三单经验。
