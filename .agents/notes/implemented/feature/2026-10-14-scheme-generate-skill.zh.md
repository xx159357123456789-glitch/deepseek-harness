# Agent Note: The scheme-design skill speaks generation — research-anchored materials, honest placeholders

Status: implemented

[English](2026-10-14-scheme-generate-skill.md) | 中文

## Problem

`scheme-design` 技能写于它服务的页面还是只读的时代：frontmatter 与每一节都断言本技能不生成方案、不导出文档、不校验或保存任何输入值。任务 SCHEME-GEN-001（`architect/plans/SCHEME-GEN-001.json`）开闸生成路径——`taolu_scheme_generate` 引擎、页面生成按钮解禁、预设挂载都是同一任务的行——旧文本会在按钮生效的那一刻变成假的：一边告诉模型没有生成路径，一边工具目录里躺着这个工具。生成流程还需要一批只有技能正文能为规划本轮动作的模型承载的边界：AI 物料从哪来（本会话的调研上下文）；物料推不出时怎么办（写显式占位「待定——需人工补充」，绝不为让零残留门变绿而虚构）；哪些文字模型永远不许写（价格、承诺、发表保证——只许模板原文）；产物是什么（内部评审草稿，绝不自动外发）。full-library-research 的接力——每库 verdict 行的证据锚点是 AI 物料的首选来源——也需要一个成文的接收方。

## Decision

`assets/taolu/skills/scheme-design.md` 全文改写。四段制保持不变（何时用 / 怎么做 / 绝不说什么 / 示例问句，含一条越界反例），只读时代的「怎么解读」段变成面向动作的「怎么做」：按生成清单选模板 → 收齐全部人填变量（值的责任在填写人，模型不改写、不"顺手补全"）→ AI 物料按本会话调研上下文逐段生成，调研报告 verdict 行的证据锚点（GSE / PMID / 工作簿文件名+行号 / 快照 SHA-256）优先，推不出的写显式占位「待定——需人工补充」→ 以 `templateId` + `values` + `aiMaterials` 调一次 `taolu_scheme_generate` → 交付草稿落盘路径，并如实转述自检报告——报告带「含待定项」标记时须原样转述给用户。工具引用带与调研技能终态工具相同的目录存在性口径：本轮工具目录里没有 `taolu_scheme_generate` 的会话，如实告知生成链路未接入；假装生成过列入「绝不说什么」。

边界一节收入计划停止条件与复审发现要求的生成专属禁令：绝不虚构价格、交付承诺或发表保证——这类文字进草稿只能逐字来自模板原文或用户自己填的人填变量；绝不自动外发客户——导出只到显示落盘路径，草稿是内部评审件；绝不声称读过批注、修订记录、页眉页脚——标记提取与残留检查只覆盖正文 `document.xml`，comments.xml 残留是自检报告里声明的豁免口径，不是模型读过的内容；绝不为让零残留门变绿而虚构物料（PMID、GSE 号、数据编号）。frontmatter 的 `description` 与 `whenToUse` 现在写明生成场景，并保留三个邻居技能的归属（scheme-qa-workflow、template-standardize、full-library-research）。

技能树 README 双语对随之更新：技能树行删掉已失实的「本轮不生成」并点名工具；命中映射表在原有模板事实行旁新增一行生成场景（调研→方案接力）；`README.i18n.yaml` 重记。技能仍是挂载根下的唯一正本——[scheme-design 模块 note](2026-09-15-scheme-design-module.zh.md) 记录的豁免不变，不派生 `.agents/skills/` 副本。

## Alternatives considered

**等引擎、页面、挂载三行落地后再改技能。** SCHEME-GEN-001 的各行是一起验收的，而目录存在性口径——[verdict 格式 note](2026-10-14-research-report-verdict.zh.md) 在判断层工具接线前先落地格式时用的同一手法——让文本在两种状态下都诚实：工具缺席时技能明说链路未接入；工具挂载后流程按文本执行。

**把生成拆成第二个技能。** 只读场景与生成流程共享同一个页面、同一份清单、同一组三类标记；拆两个技能会复制模板事实契约，还会迫使路由在两条描述近乎相同的技能之间为同一段用户旅程做选择。

**让工具的参数描述承载全部生成边界。** verdict 行的先例把编排规约分给技能、把最后一个模型可见点的复述分给工具描述；只住在技能里的边界够不到从不加载技能的模型，只住在工具里的边界等触及那个模型时已来不及塑造它的计划。

## Consequences

选定了模板并交齐人填变量的会话，现在有了一条从调研证据到落盘草稿的成文路径；计划停止条件点名的每一种虚构，都在模型路由时加载的同一份文本里被禁止。缺口按构造诚实浮现：推不出的物料是一个可见的「待定」占位，自检报告会计数、答复必须转述；工具缺席是一则写明的限制，而不是悄悄的即兴发挥。

2026-09-15 note 的页面级事实（生成按钮禁用、不提交）与引导流程 note 的零 fetch 不变量，由同一任务的页面行超越，交叉链接是该行的职责；它们的技能级事实——唯一正本、不派生副本、四段制——仍然成立，本次改写全部保留。没有测试钉住技能正文；entry-composition spec 断言目录继续发布 `scheme-design`，未改动的 `name` 保持了这一点。

## Testing

本次改动跑过的门禁：`verify-agent-note-format`、`verify-md-links`、`verify-translation-pairing`（覆盖 README 对与本 note 对）。
