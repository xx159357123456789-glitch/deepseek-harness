# 方案答疑业务技能树

[English](README.md) | 中文

本目录是 taolu 产品全部业务技能的**唯一正本根**。四个入口（售前/方案/售后/运营）的 skill-filesystem 通过 `TAOLU_SKILL_ROOT` 挂载本目录——当前决策：**全量读**（项目小，先全量；按入口分层为未来预留，见文末）。

## 技能树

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
└── research-tools 数据工具（七件套，各有对应工具）
    cohort-dictionary / faers / geo / mimic / mr / network-pharmacology / nhanes
    gbd GBD 数据库分类核验 → 右栏「GBD 数据库」页（taolu_gbd_feasibility）
    literature 文献计量赛道评估 → 右栏「文献计量」页（拆词 → 扩展 → 执行：taolu_literature_decompose_topic、taolu_literature_expand_plan、taolu_literature_execute_query）
    geo-dataset-research GEO 数据集索引调研 → taolu_geo_dataset_search（部署索引 2026-05-07 快照）；单系列样本结构核验仍用 geo → taolu_geo_feasibility
```

## 命中映射表（问题类型 → 技能 → 库/工具）

| 问题类型 | 先加载 | 执行 | 权威数据 |
|---|---|---|---|
| 任何答疑（定顺序） | scheme-qa-workflow | — | — |
| 方案/文档里客户问了什么 | question-extraction | — | — |
| 这问题归谁、怎么处理 | intent-triage | — | — |
| 知识可直接答（A 类） | knowledge-base-qa | qa_answer / qa_knowledge | 飞书答疑库(43) |
| 数据量/可行性/文献时效（B 类） | research-ticket | 研究模块工具 | 各数据库 |
| 一个主题要同时查多个库 / 全库调研 | full-library-research | 逐库 taolu_* 调研工具 → 终态一次 taolu_research_report | 各数据库 |
| "XX 表型的基因来源/PMID" | phenotype-gene-source | qa_phenotype_source | 飞书表型库(181) |
| 选什么表型/为什么选这个表型 | phenotype-recommendation | 表型查重快照 data/ | 飞书表型查重 |
| 有哪些方案模板 / 某模板还缺哪些待填变量 | scheme-design | 右栏「方案设计」页 | `assets/scheme/templates/` 46 份模板 |
| 这个病在 GBD 里有没有、能不能做 GBD 分析 | gbd | taolu_gbd_feasibility | GBD 分类工作簿（TAOLU_GBD_DATA_PATH）+ PubMed 核验 |
| 这个方向挤不挤 / 有没有人做过文献计量图谱 | literature | taolu_literature_decompose_topic → taolu_literature_expand_plan → taolu_literature_execute_query | PubMed |
| 这个病/方向上有哪些公开 GEO 数据集 | geo-dataset-research | taolu_geo_dataset_search | 部署 GEO 数据集索引（2026-05-07 快照，146,258 条 GSE） |
| GEO 数据集样本结构能不能做 | geo | taolu_geo_feasibility | NCBI GEO 实时查询 |
| MIMIC 队列能不能做、各步骤样本量 | mimic | taolu_mimic_cohort_feasibility | 部署 MIMIC-IV PostgreSQL（MIMIC_PG_*） |
| FAERS 有没有信号 | faers | taolu_faers_signal_precheck | 部署 FAERS PostgreSQL（FAERS_PG_*） |
| 候选结局 GWAS 有没有 | mr | taolu_mr_catalog_search | 候选结局 GWAS 目录（TAOLU_MR_CATALOG_DIR） |
| CHARLS/CLHLS 变量怎么找 | cohort-dictionary | taolu_cohort_variable_search | CHARLS/CLHLS 变量字典目录（TAOLU_COHORT_DICT_DIR） |
| 药材/化合物在资产库里有没有 | network-pharmacology | taolu_network_pharmacology_feasibility | 部署网络药理资产（TAOLU_NETPHARM_DATA_ROOT） |
| 工具结果怎么解读/转述 | 对应 research-tools 技能 | 对应工具 | 该模块的权威数据（见上表对应行） |

## 会话级勾选门控规则

会话用 `/modules <all|id,id,…>` 勾选研究模块：命令用一整份集合替换当前勾选，选择由 `@deepseek-ai/dsh-taolu-module-selection` 写入会话日志，resume 与 fork 后同一范围继续生效。

- **映射内技能受勾选过滤**：未勾选模块对应的技能会从模型目录与 `skill` 加载器同时消失——可见性贡献按 AND 求值，两个面传入同一份视图，不会出现「目录里没有、却能加载」或反之。
- **映射外技能不受勾选影响**：不在下表任何模块中的技能（如 nhanes、tcga）在任何勾选组合下都可见、可加载。
- **从未执行 `/modules` 的会话等于全勾**：既不渲染 `taolu:modules` 提示段，也不过滤任何技能；没有 agent 的消费者（冷会话技能目录）同样放行。

模块 → 技能映射：

| 模块 id | 技能 |
|---|---|
| gbd | gbd |
| qa | scheme-qa-workflow / question-extraction / intent-triage / knowledge-base-qa / research-ticket / phenotype-gene-source / phenotype-recommendation |
| bibliometrics | literature |
| scheme-design | scheme-design |
| network-pharmacology | network-pharmacology |
| geo | geo / geo-dataset-research |
| mimic | mimic |
| faers | faers |
| mr | mr |
| cohort-dictionary | cohort-dictionary |

**`phenotype-recommendation` 归 qa 是产品决策**：技能树里的 phenotype 独立分支是展示轴——它记录表型选型与答辩在树上的位置，不是门控轴。勾选按模块而不是按树分支判定，因此取消勾选 qa 会同时隐藏表型选型技能。

## frontmatter 约定

- `name`：kebab-case，与文件名一致（发现器要求）
- `description`：**模型名片的唯一路由信号**——模型目录只渲染 name + description（≤500 字符，`catalogDescriptionMaxLength`），必须写清"什么时候用我、不用我"
- `whenToUse`：用户侧清单（/命令）的使用提示；模型目录不渲染
- `metadata`：预留（树形 domain/order 未来加在这里，透传给工具面但不进模型目录）

## 维护规则

1. **正本根唯一**：新技能/修改先进本目录，再同步 `.agents/skills/`（会话侧派生副本）。
   - **豁免：`scheme-design`** 只登记在本目录，不派生 `.agents/skills/` 副本：它由 taolu 工作台自己的会话经 `TAOLU_SKILL_ROOT` 加载，第二份副本会让「归档的技能只有一份文件」变成假的。判断与备选方案记录在 `.agents/notes/implemented/feature/2026-09-15-scheme-design-module.md`（§ Decision / § Alternatives considered）。
2. **上游同步**：question-extraction、intent-triage、knowledge-base-qa、research-ticket、phenotype-gene-source 五份的上游是 `D:\fady\qa-service\.dsh\skills\`——上游变更后拉入本目录。
3. **登记**：新技能 = 文件（含 frontmatter）+ 在本 README 的技能树与命中映射表各登记一行，缺一不算登记。
4. **验证**：frontmatter 缺失或 name 非法会被发现器静默丢弃——改动后用真实会话核对技能目录，不要只看文件存在。

## 运行接线

- 四个入口预设的 skill-filesystem 各配 `customSkillDirs: [TAOLU_SKILL_ROOT]`；两个启动器把 `TAOLU_SKILL_ROOT` 指到本目录（生产为绝对路径，dev 默认仓库内路径）
- 改技能正文即时生效（watcher 热更新）；**接线与新增根需重启产品**，之后新建的会话才能看到
- 分层预留：未来按入口切分可见性时，把各预设的 `customSkillDirs` 改成各自的根/清单即可，本 README 的树与命中映射表不变
