# W0 来源审计结论（MR / NHANES / MIMIC）

状态：只读审计结论，已归档。审计者：DeepSeek Flash（只读；仅在系统临时目录建过探针并全部删除，未动三个仓库任何文件）。日期：2026-09-12。

## 最重要的一条：迁移源的工作树不是它的 HEAD

- `D:\claude\taolu` HEAD = `10c3e2c`（"wip: 新版开发中存档（未完工）"），工作树 **244 条 porcelain 改动**。
- 让 NHANES / MR / MIMIC 路由返回 410 的整个退役层 `src/lib/taolu-legacy/retired-route.ts` **未被 git 跟踪**；`git show HEAD:` 实测这些路由在 HEAD **都是真实实现**（NHANES 变量检索 + PubMed 复核、MR 目录检索 + LLM 复核、本地可行性执行端点）。8 个关键文件相对 HEAD 为 **-1747 / +343**。
- 因此 `architect/requirements.md` 与总计划里此前记的「NHANES 未找到可迁移实现」「MR/NHANES 不可达」只对**工作树**成立，不是 HEAD 事实。
- 对照：`D:\claude\gongzuotai` 的 `server/modules/mimic/index.ts` 只脏 1 行（dotenv 路径），因此该文件的静默降级**是已提交的基线代码**，可以直接作为禁止项写入 ADR。

**影响**：任何 W1+ 任务卡的基线必须区分两者；对迁移源只能引用 HEAD 内容作为「迁移证据」，工作树内容只是「当前观察」。

## MR（孟德尔随机化）

| 项 | 结论 |
|---|---|
| 数据来源 | Gongzuotai `server/modules/mr/data/`：`ebi-250523.xlsx` 96,245 行、`ukb.xlsx` 11,930 行、`R12_manifest` 2,469 行、`ao.csv` 50,037 行、`SNP大于等于3.csv` 314,804 行（唯一 exposure 13,013）。全部 git 已跟踪 |
| 下载 | **模块内无任何下载实现**；但有真实下载数据 ≈20 GB 在仓库外（`MR_DATA_DIR` 指向用户桌面），含 18 个 FinnGen `.gz`、EBI 汇总统计等 |
| taolu 侧资产 | `assets/孟德尔随机化/{UKB,Finngen-R12,EBI}.xlsx` 已被**裁剪**：UKB 只剩 3 列、FinnGen 只剩 2 列、EBI 缺 `summaryStatistics`。**只有候选目录，没有下载地址** |
| 许可 | EBI 目录中 `agreedToCc0`：yes 69,464 / **no 18,100** / 空 8,681 |
| 测试 | `tests/taolu-local-feasibility-provider.test.ts` 第 2 例真跑本地 xlsx（实测 3 pass，MR 例 31.7 s），但**不被任何脚本或门禁引用**；3 个 Playwright 用例打的是已退役路由且不被任何 project 收集 |
| 真实跑通记录 | **有**：`gongzuotai/server/results/mr/` 2026-06-21 与 06-25 批量产物（最大 712 KB JSON、3.5 MB SSE 日志） |
| 高危 | `POST /api/mr/run` 的 `outcomeFile` 直接取自请求体并交给 R 进程（任意文件读取）；`GET /results/:sessionId` 未做白名单；整个服务**无鉴权**、监听 `0.0.0.0`；`xlsx@0.18.5` 带 CVE-2023-30533 且直接解析用户上传 |
| 最小切片 | 只读本地目录按疾病名检索候选结局 GWAS，返回 accession/表型/人群/样本量 + 来源文件与 mtime。**不得**声称满足 MR 条件、存在工具变量、样本重叠已核验或给出因果结论；中文病名未映射时明确要求英文名，不能回答 0 条 |

## NHANES

| 项 | 结论 |
|---|---|
| 唯一真实资产 | `public/nhanes-variables.json` 6.4 MB：14,395 条、变量名去重 12,667、450 个数据模块、**字段恰好 7 个** |
| 决定性缺口 | **无周期/年份字段、无数据集文件名、无 CDC URL**；含年份字样的记录仅 38/14,395 |
| 实现 | Gongzuotai 侧只有 `GET /health`（9 行）；taolu 侧 HEAD 有「变量名子串检索 + PubMed 复核」真实实现，工作树为 410；**两个仓库都没有**周期、合并、下载或 CDC/NCHS API（专有词表 0 命中） |
| 测试 | 2 个 Playwright 用例打的是退役路由且不被收集；`nhanesResult` **零单测**；capabilities 与 presales-real 测试断言的是「NHANES 不可用」 |
| 真实跑通记录 | 有运行时产物（`.taolu-data/presales-state.json` 33 处 nhanes 记录，2026-08-15~18），无测试记录 |
| 高危 | HEAD 的 feasibility 路由在异常时返回 `canDoStudy:false` +「评估过程中出现错误」→ **网络抖动会被渲染成"不可行"**；UI 已过度承诺"涵盖 14395 个变量"与统计分析能力 |
| 最小切片 | 必须显式指定周期 + 组件文件 + 变量，返回该变量的未加权 n 与加权统计 + 来源 URL/时间/哈希。当前**完全缺失** 5 件基础设施（周期列表、文件映射、XPT 读取器、逐周期权重元数据、provenance）。`matchCount` 永远不能当作"该主题有 NHANES 数据" |

## MIMIC

| 项 | 结论 |
|---|---|
| 配置 | `MIMIC_PG_*` 五个变量在两个仓库的 `.env.local` 均存在且一致，指向同一实例；代码要求全部存在、无回退，且 `TAOLU_MIMIC_*` 系列是带只读事务的正规实现 |
| **安全事件** | `gongzuotai/server/shared/db.ts:15` 与 `faers/index.ts:20` 含**已提交的明文口令字面量**，测试与脚本再复制两份；两个仓库的 pg 池**均未启用 TLS**。该凭据必须视为已泄露并轮换 |
| 可用实例 | 只验证了配置存在，**未连接、未查询**；但 `server/results/` 有 81 个真实产物（2026-06-19~07-16，最大 4.23 MB 患者选择 JSON），证明曾经成功跑通 |
| 实现对比 | Gongzuotai `server/modules/mimic/index.ts` 4,161 行 / 26 路由（其中 4 条因未定义标识符恒失败、`/api/engines` 因未导入 `spawn` 挂起）；taolu 侧 `mimic-cohort-count.ts` + `mimic-postgres-provider.ts` 606+243 行，参数化、只读事务、单调性校验、有界并发、错误分类 —— **质量相反，taolu 侧是正确的形状** |
| 静默降级 | Gongzuotai `:1216-1218` 已核实且更糟：pipeline 仍把未执行的剔除步骤展示为「已完成、剔除 0 人」（`:1243-1245`），响应无降级标记；同类吞错至少 30 处，含 `:2452` 静默截断 5 万 id、`:1822-1825` 零患者数据仍返回 200 |
| 测试 | taolu 39 个 MIMIC 用例，**没有任何一个被门禁执行**（14 个文件对 package scripts、presales gates、4 个 playwright config、workflows 逐一核对均为 NONE）；唯一真实 provider 测试默认 skip |
| 高危 | 两仓库**零鉴权**，Gongzuotai 把 mimicRouter 挂在根路径并监听 `0.0.0.0`；taolu `/api/mimic-query` 接受任意客户端 SELECT/WITH（多语句绕过为推断，未实测）；`/api/session/export-patient-data` 可导出患者级行 |
| 最小切片 | 唯一实现所有者选 **taolu 的两个文件**，Gongzuotai 模块整体不迁。只读返回逐步骤漏斗计数（单调不增）+ 来源快照。**必须在架构上无法表达** `:1216` 的行为：筛选失败只能失败或显式降级 |

## 共同结论

1. **「矩阵里有一列」不等于「已接入」**——MR / NHANES / MIMIC 在证据矩阵里都是 PMID 文献证据列，无任何代码读取。
2. **迁移源的活路径与硬化路径并存时，只允许保留一条**；MIMIC 的两个仓库对同一契约给出相反答案。
3. **测试不被门禁执行等于没有测试**；W1+ 任务卡必须指定 runner 与 script 才能把「测试通过」当证据。
4. **凭据与隐私**：已提交的明文口令须轮换；TCGA 患者级行、MIMIC 患者级行、任意 SQL 与无鉴权接口是独立的三个必须处理项。
