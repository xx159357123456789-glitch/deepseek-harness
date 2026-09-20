# W0 来源审计结论（FAERS / TCGA / CHARLS / CLHLS / SEER）

状态：只读审计结论，已归档。审计者：DeepSeek Flash（只读，未写任何文件）。日期：2026-09-12。来源仓库 `D:\claude\taolu`（HEAD `10c3e2c`，脏工作树，**非验收基线**；全部结论为「当前脏工作树观察」）。

## 决定性的跨方向事实

**「矩阵里有一列」不等于「已接入」。** `assets/GEO/geo_verified_full_v2.xlsx` Sheet1 的 16 列中，`FAERS / GBD / NHANES / MIMIC / CHARLS / CLHLS / 孟德尔随机化 / SEER` 这 8 列全部是 **PMID 文献证据列**，且**没有任何代码读取它们**（GEO 插件只映射 bulk转录组 / 单细胞 / 空转 三列）。任何把这 8 列读成模块已接入的推断都是错误的。

## 五方向定性

| 方向 | 本地数据 | 实现 | 测试 | 结论 |
|---|---|---|---|---|
| FAERS | 无文件；需 PostgreSQL `faers_raw` | 2 套硬化实现（参数化 + 只读）+ 1 套**仍在使用的插值 SQL 旧路由** | 17 单测 + 5 E2E，真跑 smoke 默认跳过 | **活着的那条路是错的那条**；硬化路径被 410 挡死 |
| TCGA | 36 个 xlsx / 11.12 MiB / **13,937 患者级行**，已入 git | 1 处，只读文件名与行数 | **0 例** | catalog 标 planned 却可执行；读取不校验内容 |
| CHARLS | 176 行 GBK **变量字典** | 复用同一函数；另一路径 410 退役 | 0 单测 | **许可明文禁止商业用途与再分发**，而本平台是售前（商业）用途 |
| CLHLS | 4,023 条**变量字典** | 同上 | 0 单测 | **矩阵列 0/901 全空**，`证据审计` 也不含 CLHLS；连「有一列」都不成立 |
| SEER | **零** | **零** | **零** | 全部足迹 = 未纳入 git 的 xlsx 里 63 个 PMID；DUA 要求每个用户自行 initial，平台无法代理 |

## 高危实证（必须在任何接入前处理）

1. **SQL 注入**：`src/app/api/faers/search/route.ts:7,20,32,44,60-61` 把用户输入插值进 `ILIKE`，仅转义单引号；该路由是公开 POST，且是页面实际使用的那条（`src/app/faers/page.tsx:34`）。
2. **静默降级**：同文件 `:86-96` 在数据库连不上时返回 **HTTP 200 + `success:true`**，页面按成功分支渲染，把「连不上库」呈现为一次成功的空结果。
3. **凭据回落违反 ADR**：`src/storage/database/faers-postgres.ts:93-96` 依次回落 `FAERS_PG_*` → `MIMIC_PG_*` → `LOCAL_PG_*` → localhost，而 `ADR-003:35` 明确要求 FAERS 使用自己的只读配置、不复用 MIMIC。该 Pool 也未设只读，`executeQuery(sql)` 接受任意 SQL。
4. **重复引擎**：同一个 FAERS 事实存在两套 SQL 实现，安全属性相反。一个事实两个权威。
5. **患者级数据已在 git 中**：TCGA 36 个文件含 barcode、days_to_birth、days_to_death、vital_status、用药名，代码内无去标识步骤、无数据使用登记。
6. **测试把已退役路由当活路径**：`tests/clhls-charls-separate.spec.ts` 断言 410 路由；`survey-service.ts`（1134 行）零导入者，是孤岛代码。

## 本机环境事实

`D:\claude\taolu\.env.local` 的 key 集合中**没有任何 `FAERS_*` / `TAOLU_FAERS_*`**，即当前配置下未声明 FAERS 数据源。未读取任何值内容，也未连接任何数据库。

## 处置建议（待用户裁定）

- **SEER**：暂缓。零数据、零实现、零测试；合法路径是用户在本地自行申请并使用。
- **CLHLS**：暂缓。矩阵列为空且无任何已登记证据。
- **FAERS**：不得宣称「已接入」。若要做，必须先安全收口（只读、参数化、自己的凭据、失败不伪装成功），并明确报告数不等于发生率、不推因果、不出信号量。
- **TCGA**：可做最小切片，但须先决定「是否允许患者级临床行进入售前平台」，并补测试与隐私分级登记。
- **CHARLS**：在取得法务结论前不接入；本地只有变量字典，且许可禁止商业用途。

## 未验证事项（不得当作已知）

1. FAERS 另外 4 条 action 路由是否同样 410（只核了 6 条中的 2 条）。
2. `xlsxRows('CHARLS.csv')` 能否正确解析 GBK CSV（未执行 provider）。
3. CLHLS 现行访问与许可条款（未抓取）。
4. TCGA 临床的官方 access tier（仅搜索级证据）。
5. FDA FAERS 季度包的再分发条款。
6. 本机是否存在真实的 `faers_raw` 实例（未探测，无凭据）。
7. 退役路由是否真的不可达（未查 middleware/rewrite）。
8. 36 个 TCGA 文件的「行数 = rows-1」是否全部成立（只验 2 个）。
