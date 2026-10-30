# Open-Science（D:\opsc）组件评估：哪些可以直接植入售前方案 Agent

评估时间：2026-10-29。许可证：Apache 2.0（可自由使用、修改、整合，需保留版权声明）。以下按对售前业务的价值排序。

## 高价值：直接能增强现有模块

### 1. 文献综述 skill（literature-review）
- 来源：`resources/skills/literature-review/`（SKILL.md + kernel.py）
- 做什么：DOI 验证（CrossRef）、撤稿检测（retracted 标记）、引用图谱展开（OpenAlex 前向+后向引用）、综述写作方法
- 对我们：现有 tool-literature 只做 PubMed 检索计数；这个 skill 补上**引用核查与撤稿检测**，直接提升报告可信度
- 植入方式：把 kernel.py 的 verify_dois / crossref_lookup / expand_citations 函数移植为 DSH 工具；SKILL.md 的综述写作方法论可合并进现有 skills/literature.md
- 依赖：OpenAlex API key（免费注册）+ CrossRef（无需 key）

### 2. 临床试验连接器（clinical-trials）
- 来源：`packages/connector-builtins/src/clinical-trials.ts`（~800 行，完整 API v2 封装）
- 做什么：搜索试验（按疾病/干预/分期/状态/地点）、查入排标准、查研究者、查终点、查结果
- 对我们：售前场景"这个适应症有哪些在做的临床试验"是高频需求；当前产品完全没有 ClinicalTrials.gov 能力
- 植入方式：把该 connector 的 API 调用逻辑移植为一个 `taolu_clinical_trials_search` 工具包（仿 tool-faers 结构：config + schema + tool + wire）
- 依赖：无 key，公共 API

### 3. 文献引用格式化包（literature-citations）
- 来源：`packages/literature-citations/src/`（citation-formatter + CSL 样式库 + 文档导出）
- 做什么：把 DOI 列表格式化为各种引用格式（AMA、APA、Vancouver 等），支持导出带引用的文档
- 对我们：方案生成（taolu_scheme_generate）产出的 docx 草稿目前无自动引用格式化；接入后可自动生成参考文献页
- 植入方式：提取 citation-formatter.ts + csl.ts 核心逻辑，作为 tool-scheme-generate 的后处理步骤

### 4. 文献计量 skill（bibliometrics）
- 来源：`resources/skills/bibliometrics/` + `business-components/skills/bibliometrics/`
- 做什么：比我们现有文献计量模块更完整的方法论（H-index、期刊分析、趋势、研究前沿识别）
- 对我们：直接对标现有"文献计量"模块；可对照检漏或替换

## 中等价值：按需选用

| 组件 | 来源 | 对我们的意义 |
|---|---|---|
| indication-dossier | skills/indication-dossier | 适应症档案——售前方案的核心输出物之一 |
| figure-composer + figure-style | skills/figure-* | 方案配图自动生成（流程序、机制图）；需 Python 绘图环境 |
| OpenAlex connector | connector-builtins/literature-openalex | 学术搜索补充源（比 PubMed 覆盖面广） |
| ChEMBL / ZINC | connector-builtins/chembl, zinc | 药物化学数据查询（分子量/靶点/活性），配合网药模块 |
| KEGG / Reactome | connector-builtins/kegg, reactome | 通路查询，配合网络药理学模块 |
| gnomAD / ClinVar | connector-builtins/variants-* | 遗传变异频率数据，配合 MR 模块 |

## 低价值（对售前场景）

蛋白质结构预测（AlphaFold2/Boltz/DiffDock 等 11 个 skill）、单细胞基础模型（scGPT/scVI）、基因组比对（BLAST/Clustal）——这些是计算生物学研究工具，与售前方案业务距离较远。

## 架构适配说明

| | Open-Science | 我们的 DSH |
|---|---|---|
| 工具框架 | 自研 connector-core（ToolDescriptor + ToolContext） | Cordis `ctx.tools`（defineTool） |
| 运行时 | Electron + Python notebook | Node.js + DSH agent loop |
| skill 格式 | SKILL.md + kernel.py（确定性 Python 辅助函数） | 四段式 markdown + DSH tool |

**不能直接 npm install 引用**——两边框架不同。移植方式：

1. **连接器移植**：把 connector 的 HTTP 调用 + 参数校验 + 结果裁剪逻辑抄进一个新的 `packages/taolu/tool-<name>/` 包，用 `defineTool` 注册。工作量每个约 200-400 行。
2. **skill 移植**：SKILL.md 的方法论合并进现有四段式 skill；kernel.py 如有确定性函数（如 DOI 验证），改为 TypeScript 实现放进对应工具包。

## 建议植入顺序

| 批次 | 组件 | 增强哪个模块 | 预估工作量 |
|---|---|---|---|
| 1 | clinical-trials 连接器 | 新增"临床试验调研"能力 | 1 张 L1 卡 |
| 2 | literature-review skill 的 DOI 验证 + 撤稿检测 | 增强 tool-literature | 1 张 L1 卡 |
| 3 | literature-citations 引用格式化 | 增强 tool-scheme-generate | 1 张 L1 卡 |
| 4 | indication-dossier skill | 新增"适应症档案"能力 | 1 张 L1 卡 |

## 许可证义务

Apache 2.0：植入代码需在 THIRD_PARTY_NOTICES.md 中声明来源与许可证；修改后的文件建议在文件头注明原始来源。
