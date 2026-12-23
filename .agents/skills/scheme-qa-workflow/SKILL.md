---
name: scheme-qa-workflow
description: 方案答疑总调度：问题提取 → 先查库再分类 → 七类分派（知识答疑/调研工单/表型溯源）的工作流顺序、多知识库映射与全部铁律。做任何方案答疑前先加载本技能定顺序。
whenToUse: 处理方案答疑、客户提问清单、答疑工单分派时必先加载；或在多条答疑技能（question-extraction/knowledge-base-qa/research-ticket/phenotype-gene-source/phenotype-recommendation）之间不知道先用哪个、按什么顺序用时。
---

# 方案答疑工作流（skill 总览）

> 副本说明：正本在 qa-service 仓库 `D:\fady\qa-service\.dsh\skills\README.md`（该处为无 frontmatter 的工作流总览）。修改工作流先改正本，再同步本副本；文末"taolu 仓库侧补充"一节为副本独有。

## 主工作流

```
输入（5 种形态）
  方案原文 / 疑问文档 / 混合文档 / 答了一半的文档 / 纯提问
  DOCX（含批注）/ TXT / MD / 粘贴
        │
        ▼
① 问题提取 ────────── skill: question-extraction
  从整份材料里拆出**每一个**问题，配好方案背景
  输出: [{ rawQuestion, background, sourceQuote }]
        │
        ▼
② 逐条判定"库里有没有依据" ── 先查库、再分类
  ├─ 有 approved 依据且可判定 ──▶ ③A 知识库答疑
  └─ 无依据 ──▶ 意图识别 ──▶ 七类分派
        │
        ├── ③A 知识库答疑 ──────── skill: knowledge-base-qa
        │     输出: 答复（受素材约束）+ 依据 + 边界提示
        │
        ├── ③B 调研工单 ────────── skill: research-ticket
        │     输出: 查什么库 / 查什么条件 / 要得出什么结论
        │
        ├── ③C 分析工单            （待沉淀）
        ├── ③D 确认回执 + 变更单    （待沉淀）
        ├── ③E 转商务              （待沉淀）
        ├── ③F 通用知识解释         （由模型直接答，需加护栏）
        └── ③G 方案体检             （待沉淀；G 类判据见 intent-triage）
        │
        ▼
④ 表型基因来源查询 ───────── skill: phenotype-gene-source
  独立入口：客户问"XX 表型的基因从哪来"时直接走这条
  查表型库 → 读附件文献题目 → PubMed 换 PMID → 只回 PMID
```

## 七类意图 → 由谁解决

| 代号 | 类型 | 占比（20 条实测） | 技能 |
|---|---|---|---|
| A | 知识可直接答 | ≈15% | `knowledge-base-qa` |
| B | 需调研 | ≈25% | `research-ticket` |
| C | 需分析 | ≈30% | 待沉淀 |
| D | 客户已定，只需确认 | ≈15% | 待沉淀 |
| E | 商务/服务边界 | ≈10% | 待沉淀 |
| F | 通用知识解释 | — | 模型直接答 + 护栏 |
| G | 方案体检/纠偏 | — | 判据已写入 `intent-triage` |

**关键数字**：**B + C ≈ 55%**——超过一半的问题答案不在知识库里。
**所以：这个系统的核心价值不是"答题"，是"分诊 + 派单"。**

## 贯穿全部 skill 的铁律

1. **受众是内部方案人员，不是客户**——他们自己会审核；系统要让**判断依据可见**，不追求机器绝不犯错。
2. **不硬答**——超出能力范围一律转人工。业务负责人原话：「超过自己能力范围之外就转人工，不要硬答」。
3. **不猜**——多条候选不挑选、笔误不自动纠正、查不到不编造。
4. **一个事实一个来源**——知识只在飞书答疑库、表型只在飞书表型库；本地不另存副本。
5. **宁少不错**——宁可少答一条，不可错配一条（实测教训：answered 从 3 涨到 7，其中 3 条是废的）。
6. **改完必须用真实材料复跑**——测试全绿不等于输出正确（60 项测试全绿时，检索仍全是平手、答不出东西）。

## 事实源

| 内容 | 位置 |
|---|---|
| 知识（43 条） | 飞书答疑库 `app_token=MeUWw8LjriR9kjkecW1cXuOjnad` / `table_id=tbll4uelZO4pazqk` |
| 表型（181 条） | 飞书表型库 同 app / `table_id=tblrbb66RlwRhigL` |
| 权威套路词表（47 个取值） | 飞书 `app_token=I6XzbLsdOasEoMs6Ev5cKUIjnQc` / `table_id=tblw7c5bPQEtoUZt`（167 条） |
| 本地运行时副本 | `knowledge/review-table.json`、`knowledge/phenotypes.json`、`knowledge/pattern-taxonomy.json` |

## 待沉淀的 skill（按价值排序）

1. **analysis-ticket**（C 类，占比最高）——核什么字段、算什么指标
2. **scheme-review**（G 类）——方案体检的完整流程（判据已在 `intent-triage`）
3. **change-confirm**（D 类）——客户已定，输出确认回执 + 变更单
4. **commercial-route**（E 类）——收费/合同/服务范围
5. **general-knowledge**（F 类）——通用知识解释 + 禁硬事实护栏

## taolu 仓库侧补充（qa-service 正本没有的部分）

- **表型查重快照**：`assets/taolu/phenotypes/data/*.json`（单表型/多表型 + 推荐等级 + 肿瘤专属表型 + 登记序号）——`phenotype-recommendation` 技能做选型与答辩时使用；飞书《表型查重》表仍为正本。
- **B 类调研的落点**：调研工单里的"查什么库"可直接落到产品已挂的研究模块工具——GBD 可行性、文献计量、GEO、MIMIC、FAERS、MR 目录、队列变量字典、网络药理学。
- **工具映射（DSH 产品内）**：`qa_answer` = POST /v1/answer；`qa_triage` = /v1/triage；`qa_phenotype_source` = /v1/phenotype-source；`qa_knowledge` = /v1/knowledge。技能文本里提到的 `scripts/answer.ts` 等 CLI 是 qa-service 侧的等价入口，产品会话内一律走 `qa_*` 工具。

---

> **已合并（2026-12-02）**：本技能内容已并入唯一答疑技能 C:/Users/xiaozhan/Desktop/答疑测试/方案答疑Skill/（主文件 SKILL.md 及 references/）。本文件保留作历史参照；新技能正式部署前，现行运行规则仍以本文件为准，部署后本文件退役。