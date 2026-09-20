# Wave 0：四源迁移输入快照与溯源基线

状态：**已完成**（架构师执行，2026-09-13）。只读源仓库；未修改任何源文件。

## 1. 目的与结论

四个源仓库中承担迁移输入的核心代码大量处于 git 未跟踪状态，一旦源被改动或损坏，迁移将失去可追溯的证据基线。本波次在不修改任何源仓库的前提下，为全部迁移输入建立可验证的快照与哈希清单。

**核心修正（相对前两版被拒的计划）**：范围由**规则派生**，不由手写白名单派生。前两版白名单分别漏掉了 `src/lib/taolu-legacy/retired-route.ts`（W0 审计点名的决定性证据）与整个 `geoai_audit/`，并把 gongzuotai 整源贡献算成 0。规则派生后 taolu 从 7 文件升至 275，gongzuotai 从 0 升至 16。

## 2. 快照口径

| 集合 | 规则 |
|---|---|
| **Set A**（归档 + 哈希） | 未跟踪（`git ls-files --others --exclude-standard`）+ 已修改的跟踪文件（`git diff --name-only HEAD`）∩ 源码扩展名 ∩ 非排除前缀 |
| **Set B**（仅哈希，不复制） | 资产根目录扫描 ∩ 数据扩展名。**不依赖 git**——大量资产被 `.gitignore` 遮蔽（如 GEOAI 的 `*.pkl`/`*.index`） |
| **跟踪文件** | 被 HEAD 钉住者不进 Set A/B，其迁移依据是 manifest 中记录的 HEAD SHA |
| **排除前缀** | `node_modules`、`.venv`、`.git`、`.next*`、`.runtime`、`engine`、`outputs`、`output`、`backups`、`.artifact_work`、`.artifact_tool_work`、`.geoai_audit_cache`、`.matrix_cache`、`__pycache__`、`.pytest_cache`、`dist`、`build`、`tmp` |
| **taolu 枚举禁令** | 禁用 `--ignored`，不下降进 `.runtime` / `engine` / `.next*`（本机实测 120s 超时并刷出数千条 `Filename too long`） |

Set B 只记哈希不复制，遵守已批准总计划 `PRESALES-PLATFORM-PLAN.md:63`「数据不复制进仓库，一律原位只读 + 来源版本字段」。

## 3. 四源实测

| 源 | HEAD | 未跟踪 | 已修改跟踪 | Set A（归档） | Set B（仅哈希） |
|---|---|---|---|---|---|
| `D:\claude\taolu` | `10c3e2c5` | 6,879 | 147 | **275** | 61 |
| `D:\claude\GEOAI` | `14abcb7a` | 503 | 2 | **62** | 106 |
| `D:\claude\gongzuotai` | `2cdd46bf` | 29 | 5 | **16** | 0 |
| `D:\claude\yunying` | `cccbf323` | 21,223 | 1 | **85** | 3 |

前版计划声称"gongzuotai `server/modules/` 未跟踪"——**实测该目录 36 个文件全部已跟踪，未跟踪数为 0**；本轮 gongzuotai 的 16 个文件全部来自 `git diff --name-only HEAD`。该源此前被列为四源之一却贡献为 0，属名不副实，本记录更正。

## 4. 产物

| 路径 | 大小 | SHA-256 |
|---|---|---|
| `architect/snapshots/manifest.json` | 210,407 B | `BBFC327B2F5166249E2853D61D16ECCF53C817D9CEAB5D30A359C6E6AF9926F2` |
| `.artifacts/source-snapshots/manifest.json` | 同上（逐字节相同） | 同上 |
| `.artifacts/source-snapshots/taolu.tar` | 4,114,432 B | `89BED2C1DFE2B87BFF15BC06BF21D569760E9F70CCE93B08D97F4DF6EA468FD8` |
| `.artifacts/source-snapshots/GEOAI.tar` | 1,261,568 B | `E4F8A375B108EA901C1A093592E0DB2F9F6AE4CDFD2E694297F7B513E224A91C` |
| `.artifacts/source-snapshots/gongzuotai.tar` | 688,128 B | `B2EA4129CC2A19E1052C4F490A6ADC2D3867D75A48E3B91847EFED8591800731` |
| `.artifacts/source-snapshots/yunying.tar` | 930,816 B | `B086E5A23CC4E5F2B1C3CE668047FD43104C9371E93D20E4D01338B8A80565D1` |
| `.artifacts/source-snapshots/{build-snapshot,build-archives,patch-manifest}.mjs` | 建快照的三个脚本，可重跑 | — |

合计归档 **438 个文件 / 6,994,944 字节**。

manifest 把路径记在 `architect/snapshots/`，因为该目录出现在 `git status --porcelain`（`?? architect/snapshots/`）而 `.artifacts/` 被 `.gitignore:38` 完全遮蔽——前一版把两者都称为不可见，是错的。

## 5. 验收证据

| 检查 | 方法 | 结果 |
|---|---|---|
| **三方哈希一致** | 源文件 / manifest / 归档解包成员 逐个重算 SHA-256 比对 | taolu 275、GEOAI 62、gongzuotai 16、yunying 85，**不一致数全部为 0** |
| **源零改动** | 四源 `git rev-parse HEAD` + 完整 `status --porcelain` 文本前后逐字节比对 | `headSame=true`、`porcelainSame=true`（四源全部） |
| **凭据文件名断言** | 归档成员名匹配 `.env*` / `*.credentials.yaml` / `*.pem` / `*.key` | **命中 0** |
| **凭据内容断言** | 逐成员扫描密钥字面量正则 | **命中 3**（见 §6） |
| **关键文件必须命中** | 显式断言清单 | `retired-route.ts` ✓、`geoai_audit/orchestrator.py` ✓、4 个 `packages/taolu-dsh-plugin-*/src/index.ts` ✓、`topic_recommender/models.py` ✓、`assets/GEO/geo_verified_full_v2.xlsx` ✓、36 个 TCGA 临床 xlsx ✓ |
| **产品仓库影响** | `git status --porcelain -- .artifacts architect/snapshots` | 仅 1 行 `?? architect/snapshots/`；`.artifacts/` 不出现（已被忽略） |

前版验收的两个致命缺陷已消除：(a)「双向集合相等」曾是白名单自证，现改为**源/manifest/归档三方独立复算**；(b) 空集也能通过的问题由「关键文件必须命中」断言堵住。

## 6. 凭据发现（需用户处置）

本次内容级扫描命中 **3 处硬编码 API 密钥**：

| 文件 | 行 | 符号 |
|---|---|---|
| `gongzuotai/server/llm-service.ts` | 12 | `GLM_API_KEY` |
| `gongzuotai/server/shared/llm-service.ts` | 12 | `GLM_API_KEY` |
| `gongzuotai/scripts/translate-procedure-codes.ts` | 18 | `GLM_API_KEY` |

三处同值，与 `W0-SOURCE-AUDIT-A.md:44` 记录的明文数据库口令是**两处不同暴露**。

**归档按逐字节原样保留**——改写会破坏溯源保证。因此 **`.artifacts/source-snapshots/` 本身含有泄露凭据，不得提交、分享或纳入分发**。

规则评估：文件名级 DENY 实测命中 0，内容级命中 3。**文件名规则不足以覆盖「源码内硬编码字面量」，只能作第一道闸。**

### 四源凭据轮换总清单

| 源 | 项 | 位置 |
|---|---|---|
| `GEOAI` | 飞书 `app_secret` | `.env.example`（**已入库**）、`app.py:731-734`、`app.py:855-856`、`batch_quality_review.py:28-31`、`tests/test_feishu_write.py:11-14`；`app.py:751` 明文打日志 |
| `gongzuotai` | 数据库口令 | `server/shared/db.ts:15`、`faers/index.ts:20`（W0-A 已记） |
| `gongzuotai` | `GLM_API_KEY` ×3 | 见上表（**本次新发现**） |
| `yunying` | — | 审计确认全仓无硬编码密钥 |
| `taolu` | — | 本次扫描未命中 |

## 7. 不可重建资产（只哈希，未复制）

以下资产无法从代码重建、且不在版本控制内，manifest `irreplaceableAssets` 记录其 SHA-256：

| 资产 | 大小 |
|---|---|
| `taolu/assets/网络药理学/CTD-Drug-Target.csv` | 42,330,155 |
| `taolu/assets/孟德尔随机化/UKB.xlsx` | 7,045,842 |
| `taolu/public/nhanes-variables.json` | 6,430,642 |
| `taolu/assets/孟德尔随机化/EBI.xlsx` | 5,536,384 |
| `taolu/assets/网络药理学/网药药物名称-BATMAN2.0-20260217.xlsx` | 5,111,776 |
| `taolu/assets/网络药理学/cache/compound_cache.json` | 2,177,958 |
| `taolu/assets/GEO-TCGA/TCGA临床/乳腺浸润癌TCGA-BRCA.xlsx` | 1,399,535 |
| `taolu/assets/NHANES/Nhanes变量表.xlsx` | 1,015,977 |
| `taolu/assets/GEO/geo_verified_full_v2.xlsx` | 689,693 |
| 其余 51 项（含 36 个 TCGA 临床表） | 见 manifest |

### 未消除的风险（如实记录）

1. **`git clean -xfd` 可同时销毁本波次全部产物**——`.artifacts/` 被忽略、`architect/` 整体未跟踪，两者都不随任何提交留存。
2. **Set B 只留哈希，对丢失零恢复能力。** 总计划 `:21` 自认核心证据矩阵「未纳入版本控制（仅本机存在）」。该文件已按 DEC-017 vendored 到产品仓库 `assets/taolu/evidence-matrix/`，故实际已受保护；**其余资产不受保护**。
3. **GEOAI 的 `*.pkl` / `*.index` 合计约 613MB**（`disease_faiss.index` 312MB、`geo_segments.pkl` 166MB、`geo_data_cleaned.pkl` 116MB 等）是「疾病库」本体，丢失后**无法从代码重建**，本波次只记哈希。
4. **与四源同处 `D:` 卷**，只防误删/误改，不防卷故障。

## 8. 与总计划政策的关系

`PRESALES-PLATFORM-PLAN.md` 指定的 W0 前置 `PRESALES-POLICY-001`（数据存放与许可政策：入库／原位只读／禁止；凭据注入方式）**尚待用户确认**。本波次的处置与已批准口径一致：

- 数据资产**不复制进仓库**，原位只读 + 记录来源版本（SHA-256 + HEAD）
- 只对源码类输入做归档（438 文件 / 7MB），不含任何数据表
- TCGA 患者级行（36 个 xlsx）**只哈希、未复制**，符合 `REQ-PRESALES-006` 的阻断状态；患者级数据准入仍待用户裁决

## 9. 复算方法

```powershell
# 重建清单与归档（幂等，只读源仓库）
node D:\sqtl\.artifacts\source-snapshots\build-snapshot.mjs
node D:\sqtl\.artifacts\source-snapshots\build-archives.mjs

# 独立核验单个归档
tar -xf D:\sqtl\.artifacts\source-snapshots\taolu.tar -C <临时目录>
# 对每个成员重算 SHA-256，与 architect/snapshots/manifest.json 的 sources.taolu.setA[].sha256 比对
```
