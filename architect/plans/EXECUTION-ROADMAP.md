# 架构师计划：Wave 2 → Wave 3 执行路线图

Status: **Active**。创建日期：2026-09-14。本文件是下一会话接力执行的唯一权威路线图。

---

## 0. 当前基线（已交付并验证）

| 交付物 | 验证方式 |
|---|---|
| Wave 0 源快照（438 文件 / 7MB） | 三方哈希 0 不一致 |
| Wave 1 疾病名称规范化（`tool-nhanes` 同级纯库） | 11,340 例对预言机逐例相等 |
| Wave 1 规则与核验内核（14 路线 / 65 例） | 41/41 测试 + 预言机比对 |
| Wave 2 六工具源码（网药/GEO/NHANES/MIMIC/FAERS/MR） | 各包 vitest 全绿 |
| Wave 2 CHARLS/CLHLS 字典工具 | 50/50 测试 |
| 产品接线（6 工具 × 4 入口） | 执行器级 15/15 + 前端 259/259 |
| 网关 API 骨架（端口 3181） | `/api/version` + `/api/skills` 验证通过 |
| 桌面快捷方式 | 已创建 |

## 1. 当前欠账（必须先修）

| # | 事项 | 影响 | 估计工作量 |
|---|---|---|---|
| D1 | 三个交付包的 `tests/*.spec.ts` 在 `tsc -b tsconfig.host.json` 下约 30 个类型错误 | `build:lib:host` 红 blocks CI | 中 |
| D2 | `verify-package-readme-model-experience` 4 条红 | 门禁不绿 | 小 |
| D3 | `verify-cordis-config` acp 夹具 | 既有问题，非本次引入 | 小 |
| D4 | TCGA 实现者失败，需重派 | TCGA 模块缺位 | 小 |
| D5 | 部分包缺 Agent Note 双语三件套 | 合规 | 小 |

## 2. Wave 2 收尾（优先级从高到低）

### P0：验收已交付的六个包

每个包需要架构师逐包验收：重跑行为等价断言（有 Python 预言机者）+ grep 禁止面 + vitest + 范围核查。

| 包 | 已由实现者自验 | 架构师独立验收 |
|---|---|---|
| tool-nhanes | ✅ 25/25 + 禁词递归断言 | ⏳ |
| tool-cohort-dictionary | ✅ 50/50 + 许可/证据声明 | ⏳ |
| tool-network-pharmacology | ✅ 36/36 + 两级命中分离 | ⏳ |
| tool-mr | ✅ 33/33 + 三目录 110k 行 | ⏳ |
| tool-mimic | ✅ src 15 / specs 13 | ⏳ 未收到完成报告 |
| tool-faers | ✅ 117/117 + SCRAM 自研 | ⏳ |
| tool-geo | ✅ 91/91 + 100% 覆盖 + 真实 NCBI | ⏳ |

### P1：TCGA 重派

任务卡已写好：`architect/tasks/WAVE2-NHANES-001.md` 旁边需要新增 TCGA 卡。简报要点已在派发 GEO/NHANES 时确认：文件级元数据（零患者行）+ 三态错误 + 隐私分级声明随结果。

### P2：运营入口（BioTopic）

来源：`D:\claude\yunying\topic_recommender\` + `server_skills/bio-topic-business/SKILL.md`。
**前置**：上游契约 bug（`models.py:307-316` 缺 `catalog_unavailable`）——在网关侧修正后暴露 API。

### P3：qa 评测集

来源：`D:\claude\GEOAI\protocol_test\plans\*.txt`（10 份真实客户方案）。
**前置**：客户 PII 脱敏（含姓名、机构路径）。

## 3. Wave 3：网关 API 完善 + 客户端改造

架构设计见：`architect/plans/CLIENT-GATEWAY-ARCHITECTURE.md`

### 网关 API 端点完善

当前骨架只有 version/skills/tcga/cohort 四个实际实现。需要把其余端点的**业务逻辑**接进来：

| 端点 | 业务逻辑来源 | 状态 |
|---|---|---|
| `/api/nhanes/search` | `tool-nhanes` 的 `lookupNhanesVariables` | 骨架（需接真实实现） |
| `/api/mr/search` | `tool-mr` 的目录检索逻辑 | 骨架 |
| `/api/netpharm/search` | `tool-network-pharmacology` 的两级命中 | 骨架 |
| `/api/mimic/check` | `tool-mimic` 的漏斗逻辑（需 MIMIC_PG_* 凭据） | 骨架 |
| `/api/faers/search` | `tool-faers` 的药物匹配 | 骨架 |
| `/api/gbd/check` | `tool-gbd` 的 GBD 可行性 | 骨架 |
| `/api/geo/gse/:gseId` | `tool-geo` 的样本分组 | 骨架 |
| `/api/skills/:module` | ✅ 已实现 | — |
| `/api/version` | ✅ 已实现 | — |

### 客户端工具改造

每个工具从「读本地文件」改为「调网关 API」。业务逻辑不变，数据来源变了。config 从 `dataPath` 改为 `gatewayUrl`。

## 4. Wave 3 凭据与合规

| 项 | 状态 | 责任人 |
|---|---|---|
| GEOAI 飞书 `app_secret` | 已入库 + 4 处硬编码 | **用户轮换** |
| gongzuotai 数据库口令 | `server/shared/db.ts:15`、`faers/index.ts:20` | **用户轮换** |
| gongzuotai `GLM_API_KEY` ×3 | `llm-service.ts:12`、`shared/llm-service.ts:12`、`translate-procedure-codes.ts:18` | **用户轮换** |
| TCGA 隐私分级 | 准入已授权，分级记录待做 | **用户 + 架构师共同** |
| CHARLS 许可 | 禁商用，owner-accepted risk 已入台账 | **用户确认** |

## 5. 执行原则（本会话验证过的经验）

1. **先写文件再完善**——三个实现者都栽在「侦察不落库」上；派发时把第一个要写的文件名写清楚
2. **核验失败先怀疑核验器**——独立验证抓出 4 个实现者自检遗漏的缺陷
3. **行数统计不要用 `Measure-Object -Line`**——系统性少计
4. **同包测试用相对路径导入**，不用包名
5. **Model Experience 段恰 3 行非空**，锚点放标题之后
6. **中文 README 代码块与英文逐字节相同**
7. **账本不要写 glob**——范围核查不展开
8. **改实现必须对预言机重验**——不能只看测试通过

---

## 6. 依赖关系图

```
D1-D3（修类型/门禁）
  ↓
P0（逐包架构师验收）
  ↓
P1（TCGA 重派 + 运营 BioTopic + qa 评测集）
  ↓
Wave 3 网关 API 完善（逐端点接业务逻辑）
  ↓
Wave 3 客户端工具改造（读本地 → 调网关）
  ↓
Wave 3 Electron 打包 → 分发同事
```

---

## 8. Wave 3 状态快照（2026-09-18 前最后一次更新：2026-09-15 晚）

**已完成**：网关全量 11 端点（`apps/gateway`，GATEWAY-IMPL-001 已验收，3181 运行中，`architect/launch/start-gateway.ps1` 守护启停）；类型债 36 错清零（FIX-TYPE-DEBT-001 已验收）；私有 bundle 分发通道（DESKTOP-BUNDLE-PACK-001 的 BT-1/2 已验收：`scripts/release/pack-local-bundles.ts` 按 `dsh.bundle` 标记打包 private 包到独立目录，桌面链三处接线 + 声明面 `.d.mts` 由架构师补行）。

**当前状态（2026-09-15 晚二次更新：fs-ext 阻塞已修复，全链冲击安装包中）**：
五连障已全清：类型债✓ → bundle 分发通道✓ → 并行线收敛✓ → 依赖物化✓ → **fs-ext✓**。
fs-ext 根因（实查修正此前推测）：BUILD_ROOT 实为 `mkdtempSync` 临时目录（prepare-dsh.ts:33，非 targets/win-x64），载荷 node_modules 由包集 tarball 在临时目录 `pnpm install --prod` 装出（nodeLinker: hoisted，registry 强制 npmjs.org）；冒烟要求 fs-ext/koffi/sharp/turndown/gfm/node-pty 六件套，但**全仓无任何 manifest 声明 fs-ext**（上游初始提交的 Windows 桌面管线缺口：allowBuilds 白名单与文件策略都预留了它，唯独依赖声明缺失；node-pty/koffi 是 subprocess-local 等六包的常规依赖故随闭包装上）。
**修复（架构师所属，一行）**：`apps/desktop/src/project-manager.ts` createRuntimeProjectMetadata 的载荷 dependencies 增加 `'fs-ext': '^2.1.1'`（registry 实查最新版；MSVC 工具链在位，node-gyp 编译成功）；prepare-dsh.ts 曾加 DSH_PROBE_KEEP 探针开关用于现场解剖，已还原。
**验证**：prepare:dsh 单跑退出 0，冒烟输出 `{"fsExt":true,"koffi":true,"sharp":true,"html":true,"pty":true}`。
**其后**：全链 `package:desktop:win:x64:unsigned` 冲击 NSIS 安装包（后台 pwsh-63）→ 自动更新机制两端（客户端 electron-updater 集成 + 网关 `/api/download` 发布流程）。网关 3181 与产品 3180 运行中；`MIMIC_PG_*`/`FAERS_PG_*` 凭据与服务器部署仍等用户。

---

## 旧版第 7 节（交接提示，部分条目已被上方第 8 节更新）

1. **先读 `architect/tasks.md`**（全局台账，含所有偏差记录）
2. **再读 `architect/requirements.md`**（含 Wave 3 用户决定 REQ-W3-001..005）
3. **六张已有任务卡**在 `architect/tasks/WAVE2-*.md`
4. **网关 API 骨架**在 `apps/gateway/src/gateway.ts`（端口 3181；2026-09-15 从 `architect/launch/` 迁入）
5. **桌面快捷方式**已创建（`售前方案 Agent.lnk`）
6. **产品运行在 3180**（PID 会变，用 `Get-NetTCPConnection -LocalPort 3180` 查）
7. **源仓库 `D:\claude\**` 一律只读**
8. **三个实现者 ID**（如需唤醒继续）：网药 `ecb192d9`、GEO `a1f95af4`、CHARLS/CLHLS `cdfa13bf`（均已完成收工）
9. **MIMIC 实现者 `ef2e4de4`** 和 **FAERS 实现者 `e0c7630d`** 已交付但未收到最终完成报告——先检查其产出再决定是否重派
