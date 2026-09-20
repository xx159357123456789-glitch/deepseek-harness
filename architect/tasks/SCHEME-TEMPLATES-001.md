# SCHEME-TEMPLATES-001：方案设计模板迁移入库（46 份 .docx + 可复算清单）

状态：**待用户批准**，未派发、未冻结基线、未绑定实现者。日期：2026-09-15。

本卡是「方案设计」轻量 SaaS 增量的**第一张卡**，只做资产迁移，不做任何界面与行为。第二张卡是 [SCHEME-MODULE-001](SCHEME-MODULE-001.md)（侧边栏「方案设计」入口 + skill）。两张卡同属一个增量，可分别验收；本卡先做，因为它零行为风险且是第二张卡的数据来源。

用户已确认：模块名「方案设计」；模板按原五类目录分组；入库路径 `assets/scheme/templates/`。

## 1. 侦察结论（决定了本卡的范围）

| 事实 | 证据 |
|---|---|
| 源是本会话附件 `scheme-design-main.zip`（只读，SHA-256 前缀 `4dc2098c`），**不是任何本地仓库** | 附件路径 `.dsh/attachments/v1/files/4d/4dc2098c…/scheme-design-main.zip` |
| 已解压到仓库外临时副本 `D:\sqtl\.artifacts\scheme-design-review\scheme-design-main`；`.artifacts/` 被根 `.gitignore` 忽略，未提交任何内容 | `git check-ignore -v .artifacts` → `.gitignore:38:.artifacts/` |
| `.docx` 恰 **46** 份，分布 7 个目录 | 架构师实测：`14DAY` 13、`转录组/肿瘤` 8、`转录组/非肿瘤` 5、`单细胞/肿瘤` 4、`单细胞/非肿瘤` 4、`网络药理学` 6、`孟德尔+转录组` 6 |
| 文件名是中文，且**跨目录重名**（`单细胞/肿瘤/2+单细胞方案.docx` 与 `单细胞/非肿瘤/2+单细胞方案.docx`） | 目录列表；这决定清单必须用相对路径做唯一键，不能用文件名 |
| 模板内有三类标记：`{{变量}}`（用户表单填）、`[训练集 N个] [验证集 N个] [数据集] [N个]`（用户表单填）、其余 `[X]`（原设计中 AI 生成） | 源项目 `PROJECT.md` 标记系统表；`template_parser.py:18`（`CURLY_PATTERN`）、`:21`（`BRACKET_PATTERN`）、`:27`（`BRACKET_USER_PATTERN`） |
| 解析只需解压 + 读 `word/document.xml` + 正则，**无需第三方库** | 同上的三个正则；源项目也是先剥标签取纯文本再匹配（`template_parser.py:66`） |

源项目的两个已实测缺陷（**本卡不继承**，因为不移植它的入库逻辑）：子类按子串匹配且顺序为 `["肿瘤","非肿瘤"]`，导致 13 份转录组模板全判为「肿瘤」（`seed.py:265-286`，架构师复刻验证）；入库文件名只精确到秒，导致 46 份模板只有 42 个唯一 `file_path`、单细胞 4 对互相覆盖（`seed.py:155`，架构师实测）。**本卡的归类以目录结构为准，文件名用相对路径做唯一键。**

## 2. 目标

46 份方案模板成为产品内可复算、可引用的资产：逐字节入库，并随仓库提交一份**由模板本身推导出来**的清单。

**诚实边界**：清单是模板的静态解析结果，不是"这些字段可用"或"这个方向已接入"的断言（与 `REQ-PRESALES-005` 同一条不变量）。

## 3. 源与迁移边界

- 只迁移附件里的 `.docx` 模板文件本身。
- 只额外迁移一个事实：「每个模板里有哪些标记」，且必须由**本仓库自己的脚本**重新算出，不采信源项目的任何输出。

## 4. 明确不迁移

`backend/`（FastAPI、SQLAlchemy、SQLite、`seed.py`、`ai_client.py`、`generation_service.py`、`docx_generator.py`、`template_preprocessor.py`）、`frontend/`（Vue）、源项目的 4 个脚本式测试与 `e2e_results.json`、任何运行时或端口。

## 5. 目标形状

**S1 模板入库**：`assets/scheme/templates/<大类>/<子类>/<原文件名>.docx`

- 46 份逐字节复制，保留原中文文件名。
- 目录名用模板自身的分类，不用源项目脚本推断的结果：
  - `转录组/肿瘤/`、`转录组/非肿瘤/`、`单细胞/肿瘤/`、`单细胞/非肿瘤/`、`网络药理学/`、`孟德尔+转录组/`、`14DAY/`
  - `网络药理学` 与 `14DAY` 是单层目录（原目录就是单层）。
- `.gitattributes` 若需要把 `.docx` 标为 binary，属本卡范围（待实现前确认是否已默认 binary）。

**S2 清单**：`assets/scheme/manifest.json`

每条至少含：`id`、`level1`、`level2`（单层目录时为 `null`）、`relativePath`、`fileName`、`sha256`、`bytes`、`curlyVars[]`、`userMarkers[]`、`aiMarkers[]`。数组按首次出现顺序、去重。

**S3 生成脚本**：`scripts/gen-scheme-manifest.ts`（构建期、Node 内置能力，零新依赖）。

- 脚本与产物**同一次提交**。
- 禁止人工维护清单：验收 V2 要求重跑脚本零差异。

## 6. 硬性约束

- 不新增任何依赖（只用 `node:fs`、`node:zlib` 与正则）。
- 不动 `packages/taolu/**`、不动 Host 核心、不动 `apps/**`、不动 `assets/taolu/**`。
  **例外（由[计划](../plans/SCHEME-SAAS-MVP-PLAN.md) D1 行的 allow 取代本卡 §6 的"不动 packages/**"）**：D1 需产出客户端数据面 `packages/client/ui-taolu-research/src/client/scheme-manifest.generated.ts`（清单要到达浏览器，而客户端包 `rootDir: src` 不能引 `assets/`）。基线账本须记这条 supersede。
- 不触碰 `D:\claude\**`；不触碰源副本 `D:\sqtl\.artifacts\**`（只读来源）。
- 脚本与清单符合仓库既有脚本规范（`scripts/` 下的既有形态；若脚本需要注册进任何聚合/门禁，先报告再改）。

## 7. 验收（可机械判定）

**V1 — 模板完整**：`assets/scheme/templates/**/*.docx` 计数 = 46；每个文件的 SHA-256 与源副本逐一相等（报告给出重算命令与逐文件输出）；按目录分组计数与 §1 一致。

**V2 — 清单可由模板复算（核心）**：`manifest.json` 条数 = 46；每条 `sha256`/`bytes` 与文件实测相等；**重跑生成脚本后零差异**（报告给出原始输出与退出码）。这是"清单不是人写的"的唯一证明。

**V3 — 唯一键正确**：`manifest.json` 中 `relativePath` 无重复；断言 46 个 `relativePath` 互不相同（直接覆盖源项目"42/46"那类缺陷）。

**V4 — 解析结果非空且有界**：每个模板的 `curlyVars`/`userMarkers`/`aiMarkers` 三个数组都存在（可为空数组）；报告给出三类标记的实际分布（各有多少模板带、总数多少），数字与清单一致。

**V5 — 无越界**：`git status --porcelain` 中属于本卡的新增路径全部落在 `assets/scheme/**` 与 `scripts/gen-scheme-manifest.ts` 内。

**V6 — 脚本可重跑**：连续运行两次，第二次仍零差异（幂等）。

## 8. 停止条件

1. 发现模板内含第三方数据、患者级数据或来源不明内容（本卡假设它们都是产品自有的方案文本）→ 停止并报告。
2. 发现清单无法由模板复算（需要人工维护）→ 停止并报告。
3. 发现必须引入依赖或改动 `assets/scheme/**`、`scripts/gen-scheme-manifest.ts` 以外的文件 → 停止并报告。
4. 发现需要解压/解析 `.docx` 之外的工作（例如要迁移生成逻辑）→ 停止并报告（那是下一张卡或更后面的决定）。

## 9. 报告要求

V1 的逐文件 SHA-256 与重算命令；V2/V6 的重跑输出与退出码；V3 的 `relativePath` 唯一性断言结果；V4 的三类标记分布数字；全部改动文件清单（`git status --porcelain` 原文）；未达成项如实标注。

## 10. 待确认

1. `网络药理学` 与 `14DAY` 是否保持单层目录（提议：保持，与原目录一致）。
2. 清单文件名 `assets/scheme/manifest.json`（提议）与脚本名 `scripts/gen-scheme-manifest.ts`（提议）。
