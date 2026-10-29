# Agent Note: The scheme-draft engine fills manifest slots run-aware and gates the product before delivery

Status: implemented

[English](2026-10-14-scheme-generate.md) | 中文

## Problem

方案设计页此前能引导用户选定 46 份清单模板之一（[引导式模板流程](2026-10-08-scheme-design-guided-template-flow.zh.md)），却无法产出草稿：业务范式的第三步——AI 标准化模板、AI 调研、AI 生成方案——背后没有引擎。填充模板不是文本替换：Word 会把标记拆进多个 `<w:t>` run（扫描全部交付模板证实，正文 199 个标记中 110 个被拆分），朴素的字符串替换会静默漏掉它们。而且注入的值来自模型：可能携带 XML 特殊字符、换行、超长文本、模板词表外的槽名，或者——业务上最要命的失败——只为让文档显得完整而虚构的物料（PMID、数据集编号）。计划复审钉死了纪律：值先 XML 转义、换行转 `<w:br/>`、长度有界（F1）；欠料槽位填显式待定占位、草稿标「含待定项」，绝不虚构（F2）；残留检查只覆盖正文，批注标记写进报告（F3）；页面经 `taoluScheme` Session 投影读取运行状态（F4）。

## Decision

新增包 `@deepseek-ai/dsh-tool-scheme-generate`（`packages/taolu/tool-scheme-generate/`），注册一个工具 `taolu_scheme_generate` 与 `taoluScheme` 投影，沿用 `tool-mr` 包先例（必填字段 `Config`、激活期资产检查、失败到稳定代码的映射、带协议上界的 wire schema）。

### 填充是 run-aware 的，算法是移植

`src/engine.ts` 的替换引擎移植了 `scripts/template-standardize.ts` 的 `replaceInParagraph`/`applyMapping`/`repackDocx`（该脚本的所有者是[标准化引擎 note](2026-10-08-template-standardize-skill.zh.md)）。scripts 不是包、不能跨界 import，因此验证过的算法以包内模块落在这里，行为逐字节忠实：匹配在段落拼接文本上定位，覆盖的 span 原位改写，替换内容骑在第一个被覆盖 run 的格式上，槽位之外的每个字符保持逐字节不变。移植新增的是 F1 的值纪律：`escapeXmlText`（`&` `<` `>`）与 `valueToRunXml`——把换行转成 `</w:t><w:br/><w:t xml:space="preserve">`，即同一 run 内的同级 break 元素，合法 OOXML 且继承 run 格式。

### 清单即槽位词表，且清单是被校验的数据

`src/templates.ts` 先用 zod 形状 schema 解析清单，再强制填充所依赖的语义不变量：id 唯一、路径不越界、每模板至少一个槽位、花括号变量名不含花括号、方括号标记恰为 `[…]` 形态、values 侧键不冲突、标记互不包含——最后一条使同一模板内的顺序替换与次序无关。激活时加载清单并核对每个模板文件的存在性与字节数；逐次调用的读取重新证明 SHA-256，因此激活后被替换的模板以 `TEMPLATE_INTEGRITY` 失败，而不是填充漂移的字节。

### 四道门，围绕本工具的契约重新设计

脚本的六道门证明「只有映射被应用」；本工具故意改变内容（槽位）与标签（`<w:br/>`），因此 `src/generate.ts` 改评四道门：**structure**（重打包的 docx 可回读、`document.xml` 逐字节一致、段落数不变、`w:t` 配平）、**zero_residue**（正文无存活声明标记、无 `{{`/`}}`）、**slot_closure**（应用集合与提供的键恰为清单条目）、**count_alignment**（每个声明标记至少出现一次且替换数恰好相等，原文通用标记集合恰为声明集合）。门红抛 `SELF_CHECK_FAILED`，不写任何文件。按 F3，`word/comments.xml` 不参与填充与残留检查；其存活标记列入报告的 `commentsResidue` 与限制声明——交付语料中有一个模板（`转录组/肿瘤/肿瘤10+方案`）携带此类标记，由语料横扫固定。

### 待定策略即诚实机制

值为缺失、空白或恰为规范占位文本「待定——需人工补充」的槽位，以该占位填充、在报告中记 `pending: true`、列入 `pendingSlots`；结果状态变为 `generated_with_pending`，结论与限制声明点名这些槽位。引擎不存在任何虚构值的代码路径。这正是零残留门可以安全地在每次调用运行的原因：门永远不必面对虚构的诱惑。

### 零残留之所以能在填充后证明，是因为语料先做前置检查

PubMed 检索式合法地包含 `[MeSH Terms]`，填充后的通用方括号扫描会对真实内容误报。因此设计把证明拆开：填充前，计数对齐门要求原文的通用 token（`{{…}}` 与 `[…]`）恰为声明标记——对全部 46 份交付模板成立，由语料横扫验证——于是模板漂移响亮失败；填充后，零残留门要求声明标记与所有花括号对消失，值无法偷渡，因为输入校验已拒绝含花括号对或任一声明标记的值。

## Alternatives considered

- **直接 import 脚本的函数。** 否决：`scripts/` 不是包、不能跨界；移植把验证过的算法重新安家，其行为由语料横扫固定。
- **有槽未填就拒绝调用。** 按 F2 否决：模型只填调研上下文支撑的内容，欠料槽位的诚实状态是可见占位，而不是硬性中止——也绝不是虚构值。
- **填充后的通用方括号扫描。** 否决：它与值内合法方括号内容（`[MeSH Terms]`、`[Title/Abstract]`）不能共存；前置对齐加声明标记残留的拆分才是精确证明。
- **移植脚本的六道门（含 G5 等价性）。** 放弃：等价性证明的是「只有映射被应用」的改写，而本工具的契约故意改变内容与标签；四道门断言的是本工具的实际义务。
- **Word 级 docx 库。** 被计划的停止条件否决：JSZip 是唯一的 docx 依赖，run-aware 文本手术不需要更多。

## Consequences

- 模型得以闭合调研到方案的接力：一次调用产出草稿 docx，其来源（模板 SHA-256）、填充计数、待定槽位与门判定以校验过的信封传输；`taoluScheme` 投影把最近一次运行的状态（含「含待定项」）、产物路径与自检摘要交给页面。
- 诚实在决策处强制执行：词表外槽名与不合纪律的值在工具边界以 `INVALID_INPUT` 结算，漂移的资产以 `TEMPLATE_INTEGRITY` 失败，门红不写任何文件。
- 草稿的商务文本（价格、周期、承诺）按构造就是模板原文逐字措辞——本工具既不生成也不修改——且产物绝不外发；两个事实在每个结果上写明。
- 四预设挂载、注册面（paths、references、锁文件、目录）与组合断言扩展属于 `SCHEME-GEN-001` 的架构师行；UI 行（生成按钮、投影读取、结果卡）归 [UI note](2026-10-14-scheme-generate-ui.zh.md) 落地后的范围。
- 不取代任何既有 note：本包把 `tool-mr` 的投影/配置先例与[模板标准化算法](2026-10-08-template-standardize-skill.zh.md)应用到生成面。

## Testing

spec 先于实现编写，并在模块缺席时红（7 个文件，`Cannot find module '../src/…'`）；实现后本包 76 个 spec 全绿：纯引擎及其 run 拆分（`tests/engine.spec.ts`）、清单与资产边界（`tests/templates.spec.ts`）、填充编排与每道门的直接红路径驱动（`tests/generate.spec.ts`）、经真实注册表的已注册工具及其失败身份与展示器（`tests/tool.spec.ts`）、投影折叠（`tests/projection.spec.ts`）、以及含卸载的真实 Loader 启动（`tests/loader-composition.spec.ts`）。`tests/real-templates.spec.ts` 固定乳腺癌填充 `14DAY/14天文献计量学1档2.8w` 的用例（断言模板 SHA-256），并以待定占位横扫全部 46 份模板，对照语料 110 个拆分标记证明 run-aware 填充、并证明 `转录组/肿瘤/肿瘤10+方案` 的批注残留报告。包级 `tsc -b` 退出码 0，`src/` 的 oxlint 退出码 0，包 `src/` 保持逐文件 100% 语句/分支/函数/行覆盖，另有三处带注释的 `v8 ignore`——防御性非 `Error` 格式化分支不可达（Node fs 与 JSZip 只抛 `Error` 实例）。测试的类型感知 lint 待架构师注册行（`tsconfig.base.json` paths / `tsconfig.host.json` references）落地后复验，每个姊妹包走的都是同一机制。
