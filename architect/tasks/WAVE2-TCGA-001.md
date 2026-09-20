# WAVE2-TCGA-001：TCGA 临床文件级可用性（重派）· R2

状态：**已批准重派**（用户 2026-09-15「安排子agent 都干了吧」）。R2 修订：吸收独立复审 F1–F8 与 N1–N5 全部意见（复审记录见会话）。日期：2026-09-15。

## 1. 源锚点与移植语义（1:1 面，逐条钉死）

唯一来源：`D:\claude\taolu\src\lib\taolu-modules\local-feasibility-provider.ts`。

| 语义 | 源锚点 | 移植要求 |
|---|---|---|
| 目录发现 | :284-290 读 `<rootDir>/assets/GEO-TCGA/` 第一个子目录的 `*.xlsx` | 同语义；数据根由本包 config 显式声明 |
| 匹配 | :291-293 **OR**：(疾病码已定义且 `fileName.toLocaleUpperCase('en-US')` 含码) 或 `textMatchesTerms(fileName, queryTerms)` | 同语义 |
| 行数 | :301 `Math.max(rows.length - 1, 0)` | 同语义 |
| 记录 | :306-314 id/title=文件名；data **恰四个字面量键**（临床数据文件/工作表/临床记录行数/主题匹配代码），全为字符串；`'工作表'` 是**硬编码字面量 `'Sheet 1'`**（:310），不是读到的 sheet 名——照抄，不做"真读 sheet 名"的偏离 | 同语义 |
| 截断 | :71 `MAX_RECORDS = 12`：**records 截断到 12，sources 与 matchCount 不截断**；`observedMatchCount` = 该文件的**临床行数**（非命中数） | 同语义，V1 用 >12 个命中文件的夹具判此关系 |
| abort | :298 每个命中文件处理前 `ensureNotAborted` | 保留 AbortSignal（工具执行取 `exec.signal`），每命中文件一次检查 |
| 疾病归一化 | :95-103 `uniqueTerms` 依赖 `disease-aliases.ts:7-16`：`breast-cancer`→englishName `Breast cancer` + aliases（含 `乳腺癌`、`breast neoplasms`）；`triple-negative-breast-cancer`（含 `三阴性乳腺癌`） | **移植最小子集**：归一化规则 + 这两条 canonicalId 的别名表字面量；V1 含"中文别名命中文件名"金标准用例 |
| rowCache | :72,:137 模块级缓存，无失效路径 | **明确不移植**（与"调用时原位读取"冲突；范式照 tool-nhanes 的 per-call 全量读） |

**新增要求（源中不存在，勿找对应物）**：三态错误、授权/隐私声明、结果窄化、稳定错误码——全部是本卡新增，源 :283-318 全是裸 `new Error`。

旧路由 `/api/geo-tcga/tcga-search` 已 410 退役——出处 W0-B 审计（`architect/audits/W0-SOURCE-AUDIT-B.md`），非源文件内容。

## 2. 交付形状（插件，仿 tool-mimic/tool-geo）

Cordis 插件包 `packages/taolu/tool-tcga/`：`index.ts` 导 `name/inject/Config/apply`；`tool.ts` 注册进 `ctx.tools`；纯函数内核（匹配/行数/组装）与工具面分离；config 全必填无默认（数据根部署显式声明，调用时原位读取，真实 TCGA xlsx 绝不入仓）。

**必需文件面**：`src/{constants,types,errors,config,dictionary(别名表),reader(原位读取),result,projection,tool,index,wire}.ts`（projection 与兄弟包同构，其断言随 loader-composition）+ `tests/loader-composition.spec.ts`（test-only cordis.yml 过真实 Loader，满足 REAL-composition 强制）+ 常规 spec + README 三件套（Model Experience 用**规范三块**形态、**不入** `SENTENCE_MODEL_EXPERIENCE` 清单——二者互斥见 §7；含 `## Known Limitations and Deferred Work` 节，空行语义偏离声明在该节）。合成 xlsx 写入器可复用 `tool-gbd/tests/fixtures/xlsx-writer.ts` 范式；`read-excel-file` 复用既存 ^9.3.10，**不引入新外部包**（锁文件仅新增本包 importer，见 §5）。空行语义：夹具**不含空行**并在 README 已知限制声明与源 `defval:''` 语义的偏离。

## 3. 硬性边界

- **零患者级行（机械断言）**：结果 data 恰含上述四个字面量字符串键；结果构造器按固定键构造，wire schema required 钉死，测试以 exactObject 式键集恰等断言（范式 `tool-mimic/src/funnel.ts:230-242`）；**不得以 schema 省略充当强制**。
- **声明拆两条、随每条结果同行**（缺失即构造失败）：①授权：「TCGA 临床数据准入已获用户授权（REQ-W3-001，患者级临床行可准入）；本工具按最小切片设计只报告文件级元数据，不返回患者级行」；②分级：「隐私分级尚未登记（REQ-PRESALES-006 待用户裁定）」。两述并置不得合并成"因未授权故不返回"。
- **源侧处置不在本卡范围**：源仓 git 中 13,937 患者级行（W0-B 高危 5）的处置由用户侧轮换/清理承担，本卡只管包侧不携带、不复制、不读取其内容（只数行数）。
- **三态错误码枚举**：`SOURCE_MISSING`（声明根/子目录不存在或不可读）、`SOURCE_INVALID`（目录内无可用 .xlsx / 目标文件不可读）、`INVALID_INPUT`（topic 空/归一化后为空）；结果侧 status ∈ {matched, no_match}；失败一律抛类型化错误，绝不返回 no_match 信封。
- 报告文件数 ≠ 可行样本量；skill 与结果文本都保留此限定。

## 4. Skill

`assets/taolu/skills/tcga.md`：frontmatter 三键（name: tcga、description、whenToUse）+ 四段式；「绝不说」含：绝不返回患者级行、绝不声称隐私分级已完成、绝不说报告文件数=样本量。

## 5. 验收场景（5 条，机械可判）

- **V1 语义等价（金标准）**：合成夹具 + 逐字段写死期望（文件名、四键字面量、行数、matchCount、sources 长度、observedMatchCount、>12 命中时的截断关系、中文别名命中），每条期望旁标源行号。等价面 = 命中集合、四键值、records/sources/matchCount 三者关系。不用"预言机式"措辞。
- **V2 零患者行 + 双声明**：exactObject 键集恰等断言；缺任一声明构造即失败。
- **V3 三态错误**：三个错误码 + 两个 status 各有测试；失败路径无成功信封。
- **V4 skill**：frontmatter 三键齐、四段齐、三条"绝不说"在文。
- **V5 门禁与不越界**：`pnpm vitest run packages/taolu/tool-tcga` 退出 0（含 loader-composition）；`pnpm vitest run packages/taolu/tool-tcga --coverage` 报告 src/** per-file 覆盖 100% 且阈值报错为空（该命令是覆盖数据的唯一来源）；无 emit 残留；`pnpm install --lockfile-only` 仅新增本包 importer（报告单列锁文件 diff）；实现者报告**只列自己本次执行新增/修改的文件**（`git status --porcelain -- packages/taolu/tool-tcga assets/taolu/skills/tcga.md pnpm-lock.yaml` 原文）——工作树既存脏改动（冻结基线快照，当前 128 条）不在实现者责任范围，由架构师按冻结基线核销。

## 6. 停止条件

1. 必须复制真实 TCGA 数据进仓才能测试 → 停止并报告。
2. 必须新增外部包或写共享注册面（§5 锁文件 importer 除外）→ 停止并报告。
3. 发现不做患者级查询就无法满足任何验收场景 → 停止并报告。
4. 本卡两个落点与锁文件之外**由本次执行新增**的改动 → 停止并报告（既存脏改动不算）。

## 7. 注册面收尾（架构师，非实现者；排在实现者报告之后、基线核销之前）

tsconfig.base.json / tsconfig.host.json、`gen-tool-catalog.ts` TOOL_PACKAGES + 目录重生成（重生成会一并写入已补入清单的 7 个 wave2 工具段，故必须在实现者 scope-check 窗口之外执行）、`SENTENCE_MODEL_EXPERIENCE` 面（**本包 README 用规范三块，不得加入该清单**——入清单则必须恰三行短式、不得用规范三块，二者互斥，收尾时不得踩反）、module-graph ×2（生成器）、`packages/taolu/README(.zh).md` 组表、`assets/taolu/skills/README.md` 技能清单、`packages/taolu/README.i18n.yaml`、pnpm-lock importer 复核。伞形基线处置：WAVE2-MVP-PARALLEL-001 收尾报告把 tcga 标注「重派至 WAVE2-TCGA-001」；本卡基线冻结在当前 HEAD，allow 与伞形重叠部分归因本卡。

## 8. 执行者与模型

实现者 `impl-tcga`，模型 `zai-coding-cn/glm-5.3-flash`（用户 2026-09-14 Wave 2 指派；派发前核对该 provider/model 路由存在，不可路由则回退台账默认并记录）。独立复审与架构师验收用 `deepseek-official/deepseek-flash`。
