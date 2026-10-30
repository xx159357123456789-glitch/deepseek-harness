# taolu scheme-answer business skill tree

English | [中文](README.zh.md)

This directory is the single root of record for every business skill of the taolu product. The skill-filesystem of all four entry profiles (presales / scheme / after-sales / operations) mounts it through `TAOLU_SKILL_ROOT` — current decision: **read the whole directory** (the project is small, so start whole; per-entry layering is reserved, see the end of this page).

## Skill tree

```
scheme-qa-workflow（总调度：定顺序、定分派）
├── qa 答疑流水线（按执行序）
│   ├── question-extraction      ①问题提取（5 形态 + 批注分流）
│   ├── intent-triage            ②七类分流 + G 类假定阳性
│   ├── knowledge-base-qa        ③A 类 → qa_answer → 飞书答疑库(43)
│   ├── research-ticket          ③B 类 → 研究模块工具
│   └── phenotype-gene-source    表型溯源 → qa_phenotype_source → 飞书表型库(181)
├── phenotype 表型选型
│   └── phenotype-recommendation 选型/答辩 → 表型查重快照(data/)
├── scheme 方案设计
│   └── scheme-design 模板库与变量核对 → 右栏「方案设计」页（assets/scheme/templates/，本轮不生成）
├── research 全库调研编排
│   └── full-library-research    整轮多库调研：定范围 → 逐库调用 → 四态判定 → 终态一次 taolu_research_report
├── presales-methodology 售前方法论（源自 Open-Science skills，四段式：何时用/怎么解读/绝不说什么/示例问句）
│   ├── literature-review        文献综述：先检索后写作、DOI 核实、撤稿检查、对比式组织
│   ├── indication-dossier       适应症档案：人群/流行病学/治疗/监管/试验 五阶段
│   ├── bibliometrics            文献计量赛道初筛：确认检索式 → N → share=B/N 三档提示
│   ├── figure-composer          单张多面板图：主张 → 面板骨架 → 合成 → 对抗评审
│   └── paper-narrative          整篇图表叙事：简报 → 编辑评审 → 弧线收敛
└── research-tools 数据工具（七件套，各有对应工具）
    cohort-dictionary / faers / geo / mimic / mr / network-pharmacology / nhanes
    gbd GBD 数据库分类核验 → 右栏「GBD 数据库」页（taolu_gbd_feasibility）
    literature 文献计量赛道评估 → 右栏「文献计量」页（拆词 → 扩展 → 执行：taolu_literature_decompose_topic、taolu_literature_expand_plan、taolu_literature_execute_query）
    geo-dataset-research GEO 数据集索引调研 → taolu_geo_dataset_search（部署索引 2026-05-07 快照）；单系列样本结构核验仍用 geo → taolu_geo_feasibility
```

## Hit map (question type → skill → library or tool)

| Question type | Load first | Execute | Authoritative data |
|---|---|---|---|
| Any question (fixes the order) | scheme-qa-workflow | — | — |
| What did the customer ask in a scheme or document | question-extraction | — | — |
| Who owns this question and what happens to it | intent-triage | — | — |
| The knowledge base answers directly (class A) | knowledge-base-qa | qa_answer / qa_knowledge | 飞书答疑库(43) |
| Data volume, feasibility, or literature recency (class B) | research-ticket | research module tools | 各数据库 |
| One topic that needs several libraries at once / full-library research | full-library-research | per-library taolu_* research tools → one terminal taolu_research_report | 各数据库 |
| "Gene source or PMID of phenotype XX" | phenotype-gene-source | qa_phenotype_source | 飞书表型库(181) |
| Which phenotype to choose, and why this one | phenotype-recommendation | 表型查重快照 data/ | 飞书表型查重 |
| Which scheme templates exist, and which variables one still needs | scheme-design | right-column 「方案设计」 page | `assets/scheme/templates/` 46 份模板 |
| Whether this disease is in GBD and can carry a GBD analysis | gbd | taolu_gbd_feasibility | GBD 分类工作簿（TAOLU_GBD_DATA_PATH）+ PubMed 核验 |
| Whether this direction is crowded or has a bibliometric map | literature | taolu_literature_decompose_topic → taolu_literature_expand_plan → taolu_literature_execute_query | PubMed |
| Which public GEO datasets exist for this disease or direction | geo-dataset-research | taolu_geo_dataset_search | 部署 GEO 数据集索引（2026-05-07 快照，146,258 条 GSE） |
| Whether a GEO series sample structure is feasible | geo | taolu_geo_feasibility | NCBI GEO 实时查询 |
| Whether a MIMIC cohort is feasible, and its per-step sample sizes | mimic | taolu_mimic_cohort_feasibility | 部署 MIMIC-IV PostgreSQL（MIMIC_PG_*） |
| Whether FAERS carries a signal | faers | taolu_faers_signal_precheck | 部署 FAERS PostgreSQL（FAERS_PG_*） |
| Whether a candidate outcome GWAS exists | mr | taolu_mr_catalog_search | 候选结局 GWAS 目录（TAOLU_MR_CATALOG_DIR） |
| How to find a CHARLS/CLHLS variable | cohort-dictionary | taolu_cohort_variable_search | CHARLS/CLHLS 变量字典目录（TAOLU_COHORT_DICT_DIR） |
| Whether a herb or compound is in the asset directory | network-pharmacology | taolu_network_pharmacology_feasibility | 部署网络药理资产（TAOLU_NETPHARM_DATA_ROOT） |
| What does the literature establish / where is the seminal paper | literature-review | CrossRef/doi.org DOI 核验（taolu_literature 工具链） | PubMed + CrossRef |
| An indication's population, standard of care, and landmark trials | indication-dossier | PubMed / ClinicalTrials.gov / FDA（web） | 各公共来源 |
| A methodology for one multi-panel figure or the whole-figure narrative | figure-composer / paper-narrative | figure-composer（单图）/ paper-narrative（整篇） | 方案模板与真实数据 |
| How to read or restate a tool result | the matching research-tools skill | the matching tool | 该模块的权威数据（见上表对应行） |

## Session-level selection gating

A session picks research modules with `/modules <all|id,id,…>`: the command replaces the current selection with one complete set, `@deepseek-ai/dsh-taolu-module-selection` records that selection in the session log, and resume or fork keeps the same scope.

- **Mapped skills follow the selection**: a skill whose module is not selected leaves the model catalog and the `skill` loader at the same time — visibility contributions combine with AND and both surfaces receive the same view, so a skill cannot disappear from the catalog and still load, or the reverse.
- **Unmapped skills ignore the selection**: a skill that belongs to no module in the table below (nhanes or tcga, for example) stays visible and loadable under every selection.
- **A session that never ran `/modules` counts as fully selected**: it renders no `taolu:modules` prompt section and filters no skill; a consumer without an agent (a cold-session skill catalog) is admitted in full as well.

Module → skill mapping:

| Module id | Skills |
|---|---|
| gbd | gbd |
| qa | scheme-qa-workflow / question-extraction / intent-triage / knowledge-base-qa / research-ticket / phenotype-gene-source / phenotype-recommendation |
| bibliometrics | literature / bibliometrics |
| scheme-design | scheme-design |
| network-pharmacology | network-pharmacology |
| geo | geo / geo-dataset-research |
| mimic | mimic |
| faers | faers |
| mr | mr |
| cohort-dictionary | cohort-dictionary |

**`phenotype-recommendation` belongs to qa by product decision**: the standalone phenotype branch in the skill tree is a presentation axis — it records where phenotype selection and defense sit in the tree, not a gating axis. Selection is decided per module rather than per tree branch, so deselecting qa also hides the phenotype-selection skill.

## frontmatter conventions

- `name`: kebab-case, identical to the file name (the discoverer requires it)
- `description`: **the only routing signal on the model's card** — the model catalog renders name and description alone (≤500 characters, `catalogDescriptionMaxLength`), so it must state when to use this skill and when not to
- `whenToUse`: the usage hint of the user-facing list (`/` commands); the model catalog does not render it
- `metadata`: reserved (the tree-shaped domain/order lands here later; passed through to the tool face but not into the model catalog)

## Maintenance rules

1. **One root of record**: new skills and edits land in this directory first, then sync to `.agents/skills/` (the session-side derived copy).
   - **Exemption: `scheme-design`** is registered in this directory only and gets no `.agents/skills/` copy: the taolu workbench's own sessions load it through `TAOLU_SKILL_ROOT`, and a second copy would make "an archived skill has exactly one file" false. The judgement and its alternatives are recorded in `.agents/notes/implemented/feature/2026-09-15-scheme-design-module.md` (§ Decision / § Alternatives considered).
2. **Upstream sync**: question-extraction, intent-triage, knowledge-base-qa, research-ticket, and phenotype-gene-source come from `D:\fady\qa-service\.dsh\skills\` — pull upstream changes into this directory.
3. **Registration**: a new skill = its file (with frontmatter) + one row in this README's skill tree and one row in the hit map; anything less is not registered.
4. **Verification**: the discoverer silently drops a skill whose frontmatter is missing or whose name is invalid — after a change, check the skill catalog in a real session instead of trusting that the file exists.

## Runtime wiring

- Each of the four entry presets configures its skill-filesystem with `customSkillDirs: [TAOLU_SKILL_ROOT]`; both launchers point `TAOLU_SKILL_ROOT` at this directory (an absolute path in production, the in-repository path by default in dev)
- Editing a skill body takes effect immediately (watcher hot reload); **wiring changes and new roots need a product restart**, and only sessions created afterwards see them
- Layering reserve: to split visibility per entry later, point each preset's `customSkillDirs` at its own root or manifest; this README's tree and hit map stay unchanged
