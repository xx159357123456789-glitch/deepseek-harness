# WAVE2-GEO-001：GEO 数据集可行性工具（新 tool）

状态：待实现。派发日期：2026-09-13。

## 1. 目标

产品已有 `tool-gbd`（疾病是否在 GBD 分类表里）与 `tool-literature`（该主题 PubMed 文献量），**唯独缺「有没有可用的 GEO 数据集」这一维度**。本卡交付该维度。

GEOAI 的 `geo_sample_mapper.py` 是现成的、**纯 HTTP + 正则、无 LLM 依赖**的确定性内核，正好符合 `tool-gbd` 的「回答一个有界问题」范式。

## 2. 源

| 源文件 | 行数 |
|---|---|
| `D:\claude\GEOAI\geo_sample_mapper.py` | 320 |
| `D:\claude\GEOAI\matrix_cache.py` | 100（MD5 键 + 7 天 TTL 缓存） |

源 HEAD：`14abcb7a22c399e3a644e080535294ebd1cfc255`；归档：`.artifacts/source-snapshots/GEOAI.tar`

**真实夹具**：`D:\claude\GEOAI\GSE31210_sample_mapping.json`（273KB / 246 样本 / 2 组）是 `extract_sample_mapping` 的真实输出，直接用作黄金夹具。

## 3. 有界问题与接口

**这个 GSE 有多少样本、按什么字段分组、每组多少例。**

输入：`{ gseId: string, gplId?: string }`，**必须校验 `^GSE\d+$`**（修掉原版 `app.py:2543` 缺校验的缺陷）。

输出：`{ gseId, gplId, totalSamples, groupingKey, groups: Record<string, {count, role}>, samples: Record<gsm, {group, role, title, sourceName}>, sourceUrl, retrievedAt }`。

## 4. 必须先修的缺陷（本卡的核心价值之一）

原版 `:63-64` 与 `:80`/`:86-93` 用 `except Exception: return []` 把**网络故障表述成「该数据集没有 matrix 文件」**——上层因此把「没查成」渲染成「不存在」。

迁移版**必须区分三态**并在结果中显式表达：
- `notFound` —— GEO 确实没有该 GSE/matrix
- `networkError` —— 请求失败（超时、连接、HTTP 非 2xx），可重试
- `parseError` —— 拿到了内容但解析失败

**不得**让任何失败路径返回与"确实没有样本"同形的结果。这是产品核心不变量「未命中只说明所配置来源无命中」的实现要求。

## 5. 明确不移植

- `pipeline.py` 的 stage1–5 LLM 编排（6962 行，审计结论：一行都不要搬）
- `deep_verify.py` 的 `bs4` 网页抓取（`_fetch_geo_page:77`，脆）
- 原版 `characteristics` 原始值原样透出——**隐私**。只保留分组判定所需的**派生标签**。

## 6. 目标形状

`packages/taolu/tool-geo/`，按 `packages/taolu/tool-gbd` 与 `tool-literature` 的既有形状：

```
src/{config,constants,types,wire,tool,projection,result,errors,index}.ts
tests/{tool,projection,schema-drift,loader-composition}.spec.ts
tests/fixtures/
README.md / README.zh.md / README.i18n.yaml
```

**配置全部必填**（对齐 `tool-gbd` 的「Every bound is required」，不设机器默认）：`ncbiEmail`、`requestTimeoutMs`、`cacheTtlMs`、`maxSamples`、`maxMatrixBytes`、`userAgent`。

**注册点**：`tsconfig.base.json` paths、`tsconfig.host.json` references、本包 `tsconfig.json`。

**入口归属**：本卡交付**工具包**。把它挂进哪些入口预设是独立决定——`REQ-ENTRY-004` 的矩阵 α 未给 GEO 分配入口（原文「No knowledge-source assignment ... is made in this increment」）。**建议默认给「售前」与「方案」**（GEO 是数据可得性判断，属售前能力），但**须在报告中标注为待用户确认**，不得当作已决。

## 7. 硬性约束

- 只读外部资源：**只允许 `https://ftp.ncbi.nlm.nih.gov` 与 `https://www.ncbi.nlm.nih.gov`**，显式校验 URL 前缀（原版 `pipeline.py` 对 GEO 记录里的 URL 直接 `urlopen` 且不校验 scheme，是本卡要避免的反面）。
- 不改动 `tool-gbd`/`tool-literature`/`tool-qa`。
- 不触碰 `D:\claude\**`。
- 每个导出有 JSDoc（含 `@param`/`@returns`），注释英文。
- 网络调用必须有界：超时、响应体字节上限、样本数上限。

## 8. 验收（可机械判定）

**V1 — 三态错误可区分**：对网络故障、404、解析失败各构造一次，断言返回三种**互不相同**的失败态；并断言**没有任何**失败路径产出与"0 样本"同形的结果。反向对照：真实夹具给出 `totalSamples=246`。

**V2 — 黄金夹具一致**：用 `GSE31210_sample_mapping.json` 作为输入源（打桩下载层），断言 `extractSampleMapping` 的分组键、各组计数、逐样本角色与原版输出逐一相等。

**V3 — 输入校验**：非法 `gseId`（空、`GSE`、`../etc`、超长）全部被拒且**不发起任何请求**。

**V4 — 出站域名白名单**：断言代码中所有出站 URL 均以两个允许前缀之一开头（grep + 运行时打桩拦截）。

**V5 — 隐私**：断言结果对象中不含原始 `characteristics` 字段（只含派生标签）。

**V6 — 缓存**：`matrix_cache` 的 MD5 键逻辑与 TTL 行为有测试；断言缓存命中时不重复请求。

**V7 — 类型与构建**：`tsc -b` 退出码 0，报告原始输出。

**V8 — 无 emit 残留**：`git status --porcelain -- vendor packages` 无与 `.ts` 同级的新 `.js`/`.d.ts`/`.d.ts.map`/`.js.map`。

**V9 — 测试通过**：`pnpm vitest run packages/taolu/tool-geo` 退出码 0。

**V10 — 真实来源验收（若无网络则如实标注未做）**：对 1 个真实 GSE 发起一次真实请求，记录 `sourceUrl` 与 `retrievedAt`。**未做必须标注为未做**，不得用夹具结果冒充。

## 9. 停止条件

- 需要访问白名单以外的域名 → 停止并报告。
- 无法在不引入新依赖的前提下解析 series matrix → 停止并报告（**不要**引入 Python 侧的 pandas/faiss）。
- 需要改动本卡第 6 节注册点以外的既有文件 → 停止并报告。
- V1 的三态无法在现有错误体系下表达 → 停止并报告，不得让失败与空结果同形。

## 10. 报告要求

每项验收的原始输出与退出码；实际改动的全部文件清单；夹具来源与用法；入口归属建议标注为待确认；未达成项如实标注。
