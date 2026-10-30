# Code Map — 文件落位规范与代码地图

**地位：新文件落位的唯一依据。** 任何新文件（含测试、文档、脚本、资产）落盘前必须能在本表找到归属；找不到归属 = 先改本表，再落盘。
**同步责任人：架构师。** 每次任务验收时对照本图核对 `git -c core.quotepath=false status --porcelain` 输出；结构变化（新增目录类型、新模块包、新资产分类）在验收的同一动作里更新本文件。
**依据：** 用户指令 2026-09-15（文档管理是架构师职责）+ DEC-045（四工作线定点）+ DEC-046（本文件为落位权威）。现状普查基准：2026-09-15。

---

## 1. 总地图（现状，普查核实）

```
D:\sqtl\                                 ← DSH 上游骨架（根 63 项不可动，DEC-045）+ 产品增量
├─ packages\
│  ├─ taolu\                             ← 【后端·业务模块】一个模块 = 一个独立包，形态统一
│  │  └─ tool-<name>\ 或 <name>\         ← 现有 12 包：tool-nhanes / tool-mr / tool-network-pharmacology /
│  │        ├─ src\                      │   tool-geo / tool-gbd / tool-mimic / tool-faers / tool-cohort-dictionary /
│  │        │                            │   tool-literature / tool-qa / disease-taxonomy / research-rules
│  │        ├─ tests\                    │   业务逻辑（纯函数）+ 工具适配同包分层
│  │        │   └─ fixtures\             │   同包测试用相对导入 ../src/，禁止包名自导入
│  │        └─ README.md + .zh.md + .i18n.yaml   ← 三件套，含 Model Experience 节
│  └─ client\
│     └─ ui-taolu-research\              ← 【前端·产品 UI】唯一客户端包
│        ├─ src\client\                  ← 组件 .tsx + 样式 .module.css + views + locales.ts + *.generated.ts
│        └─ tests\                       ← 客户端脸测试 *.client.spec.tsx
├─ apps\
│  ├─ gateway\                           ← 【后端·知识库网关】端口 3181（DEC-045 迁入）
│  │  ├─ src\gateway.ts                  ← 现单文件；增长后拆 src\routes\ + src\lib\
│  │  └─ package.json + README.md
│  ├─ desktop\                           ← 【桌面端】Electron 打包 + electron-updater（自动更新客户端半边）
│  │  └─ src\ renderer\ scripts\ tests\
│  └─ cli\ web\ desktop-host\            ← DSH 骨架（产品经 profile 复用；改动须走门禁，勿随手改）
├─ assets\                               ← 【知识库·企业资产】不进安装包
│  ├─ taolu\skills\<module>.md           ← 各模块 skill（现有 7 份）
│  ├─ taolu\evidence-matrix\             ← 证据矩阵（4 份）
│  └─ scheme\templates\<分类>\*.docx     ← 方案模板（46 份，按 14DAY/单细胞/转录组/孟德尔+转录组/网络药理学 分类）
│     └─ manifest.json                   ← 必须可由 scripts\gen-scheme-manifest.ts 复算
├─ scripts\                              ← 【生成器·门禁】client 脸生成器配同位 *.client.spec.ts
├─ architect\                            ← 【架构师工作区】
│  ├─ codemap.md                         ← 本文件
│  ├─ ARCHITECT.md · requirements.md · decisions.md · tasks.md   ← L0 导航 + 三账本
│  ├─ plans\ · baselines\                ← 计划注册与冻结基线（机制管理，勿手改）
│  ├─ tasks\                             ← 任务卡（派发契约）
│  ├─ specs\                             ← 用户可见设计规格
│  ├─ audits\                            ← 审查报告 / 源仓库审计
│  ├─ snapshots\                         ← 会话快照
│  └─ launch\                            ← 启动运维：start-*.ps1 · lan-proxy.js · *.patch.yml · gateway-3181.log*
│     └─ attic\                          ← 退役脚本 + 历史日志
├─ .agents\notes\implemented\<kind>\     ← Agent Notes（kind：architecture/feature/bug-fix/process/simplification/testing）
└─ docs\ benchmarks\ vendor\ native\ python\ website\ examples\ patches\   ← DSH 骨架，产品不在此落盘
```

## 2. 落位规则表（按文件种类）

| 新文件种类 | 唯一落位 | 规则与标记 |
|---|---|---|
| 业务逻辑（纯函数） | `packages/taolu/<模块>/src/` | 一个模块一个包；禁止跨包复制逻辑 |
| 工具适配（config+schema+projection） | 同模块包 `src/` | thin adapter，与业务逻辑同包分层 |
| 模块测试（Host/Node 脸） | 同模块包 `tests/*.spec.ts` | 相对导入 `../src/`；夹具 `tests/fixtures/`；**测试不入 src/** |
| 前端组件 / 样式 / 状态 | `packages/client/ui-taolu-research/src/client/` | 组件 `.tsx`；样式 `.module.css`；文案一律进 `locales.ts`（i18n 门禁拒硬编码） |
| 前端测试 | 同包 `tests/*.client.spec.tsx` | 客户端脸后缀不可省 |
| 网关路由 / 逻辑 | `apps/gateway/src/` | 增长后拆 `routes/` `lib/`，拆分动作记入本图 |
| 桌面端（主进程 / 渲染 / 打包脚本） | `apps/desktop/src|renderer|scripts/` | 自动更新（electron-updater）代码同源 |
| 浏览器 e2e | `apps/web/tests/*.e2e.ts` | 产品级浏览器证据由架构师步执行（DEC-042/043） |
| skill | `assets/taolu/skills/<module>.md` | 四段式：何时用 / 怎么解读 / 绝不说什么 / 示例问句 |
| 知识库原始数据 | **不进仓库**：留在源仓库 `D:\claude\*`（只读），网关就地读取 | 派生索引/清单入 `assets/**` 且必须带 SHA-256 溯源 |
| 方案模板 | `assets/scheme/templates/<分类>/` | 新模板入清单须重跑生成器复算 `manifest.json` |
| 生成物 | 使用点旁 + `.generated.` 标记（如 `scheme-manifest.generated.ts`） | 必须可由 `scripts/` 生成器重建；禁止手改生成物 |
| 生成器 / 门禁脚本 | `scripts/` | client 脸生成器配同位 `*.client.spec.ts` |
| 架构文档 | 规格→`architect/specs/`；审查→`architect/audits/`；计划/基线→机制目录 | 三账本（requirements/decisions/tasks）在 `architect/` 根 |
| 任务卡 | `architect/tasks/<任务ID>.md` | fileLedger 逐条可落到 §2 本表 |
| 启动运维脚本 | `architect/launch/` | 运行日志 `*.log` / `*.log.err` 同目录；退役进 `attic/` |
| Agent Notes | `.agents/notes/implemented/<kind>/` | 非平凡变更必须（仓库规则）；三语对齐 |
| 临时文件 / 调试输出 | **禁止入库** | 证据贴报告正文；确需落盘放 %TEMP% 且交付前删除并在报告披露 |

## 3. 执行机制（怎么保证不乱）

1. **派发前**：任务卡的 fileLedger 按本表填；落位不符 = 计划复审直接拒绝（架构师职责）。
2. **交付时**：架构师 `git -c core.quotepath=false status --porcelain` 逐条核对——既核越界，也核落位；乱放 = 验收阻断项，退回整改。
3. **同步**：验收通过的动作里，若出现新目录类型 / 新模块包 / 新资产分类，架构师**当场更新本图**（codemap 与现实永不脱节）。长期不更新视为架构师失职。
4. **禁区**：DEC-045 的根骨架 63 项永远不是落位选项；DSH 骨架目录（docs/vendor/benchmarks/native/python/website/examples/patches）不落产品文件。

## Open-Science 连接器桥接导航

- 入口：packages/taolu/connector-bridge/src/index.ts（Cordis 插件，export apply）；131 个工具以 taolu_<module>_<id> 注册，模块 id 消解上游重名。首批 20 个连接器（临床试验/药物/通路/变异/文献等），enabledConnectors 可扩展到 80。
- vendor/：connector-core（引擎+注册表）和 connector-builtins（80 连接器编译产物）的 Apache-2.0 vendored 副本，经 file: 依赖 + createRequire 加载。上游源码 D:/opsc/（只读）。
- schema 窄化（src/schema.ts）：注册表 JSON Schema 子集剔 anyOf/allOf 后由引擎 ajv 全量校验原始 schema，只放宽模型侧提示不放宽执行约束。
- 独立审查（GLM-5.3-flash）：[CONNECTOR-BRIDGE-TEST-REPORT.md](audits/CONNECTOR-BRIDGE-TEST-REPORT.md)——结论可接受，P2-1 mountConnectors 死代码导出待整改，P2-2 默认 REAL-composition 测试待补。
- 四预设已接线（agent.cordis.yml 各加 connector-bridge 行）；组合测试 entry-composition.spec.ts 18/18 绿。

## Open-Science 四阶段并行植入导航

### 阶段1 领域 Know-how
- 5 个四段式 skill：assets/taolu/skills/{literature-review,indication-dossier,bibliometrics,figure-composer,paper-narrative}.md（README 三处已登记）
- DOI 验证 + 撤稿检测：packages/taolu/tool-literature/src/doi-verify.ts（verifyDois/crossrefLookup，移植 opsc kernel.py）；11 新测试

### 阶段2 R/Python 执行环境
- packages/taolu/tool-code-exec/：taolu_code_run({language:'python'|'r',code}) → {stdout,stderr,exitCode,durationMs}
- 沙箱：临时目录 cwd、POSIX ulimit -v 内存上限、超时 SIGKILL、env 剥离代理与凭据、输出截断 100KB、缺解释器响亮失败；20 测试

### 阶段3 溯源 provenance
- MIMIC/FAERS/GBD 三包结果与 output schema 统一加 provenance {sourceId,query,queriedAt,dataVersion,toolName}；字段复用已有值；每包 provenance.spec.ts

### 阶段4 .science 研究包
- packages/taolu/science-package/：exportSciencePackage（version=1 JSON + SHA-256 产物清单）与 importSciencePackage（版本校验）；taolu_science_export / taolu_science_import 两工具；6 roundtrip 测试

### 集成验收
- 四阶段合并测试 48 files / 664 tests 全绿
- scope check 6 个范围外文件均为并行会话遗留（NHANES 层2、UI settings、vitest 临时 json），非本任务四编码员产物
- 待后续：四包接入 cordis.yml 预设行 + Loader REAL-composition 测试（需另行卡）
