# 旧版需求归纳：2026-09 过程稿

归纳日期：2026-09-25。原文件在 `architect/plans/`，本档只记结论与去向；状态以各文档自述 + 任务账本为准，未逐卡复核。

| # | 文档 | 主题与目标 | 状态（文档自述） | 去向 |
|---|---|---|---|---|
| 1 | [PRESALES-PLATFORM-PLAN.md](../../plans/PRESALES-PLATFORM-PLAN.md) | 售前调研平台总规划：客户给疾病/药物/课题后，平台帮方案人判断数据、方向、缺口；已确认范围含方案答疑 + 12 个调研方向（GBD/文献/网药/GEO/MR/NHANES/MIMIC/FAERS/TCGA/CHARLS/CLHLS/SEER） | 提案（源头 REQ-PRESALES-001~04 等） | 范围被后续 Wave 路线图与各 MVP 卡分解承接；非目标（统计分析、报价商务等）仍有效 |
| 2 | [EXECUTION-ROADMAP.md](../../plans/EXECUTION-ROADMAP.md) | Wave 2 → Wave 3 执行路线图：当时唯一权威路线（2026-09-14 建） | **Active**（文档自述） | 未过期，继续作为执行顺序参照；不属旧版，列入本档仅因后续被任务账本逐卡取代趋势 |
| 3 | [ENTRY-MVP-PLAN.md](../../plans/ENTRY-MVP-PLAN.md) | 四入口 MVP（2026-09-12）：运营/售前/方案/售后四预设，能力差异矩阵 α，未选模式进不了页面 | 范围已冻结 | 已交付（taolu-web bundle 四预设 fangan/shouqian/shouhou/yunying 均在产） |
| 4 | [QA-MVP-PLAN.md](../../plans/QA-MVP-PLAN.md) | 方案答疑 MVP 收尾：只填方案正文/客户问题，调真实 qa_answer，右栏展示依据与边界；不新增模型路由 | 提案（等批准恢复执行） | 大部分已交付（qa_answer/qa_triage 等工具在产）；收尾卡状态见任务账本 QA-FILE-001~005 |
| 5 | [SCHEME-SAAS-MVP-PLAN.md](../../plans/SCHEME-SAAS-MVP-PLAN.md) | 方案设计轻量 SaaS MVP：右栏 46 份方案模板（五类分组），变量可编辑、AI 生成只读、生成按钮禁用，skill 接入 | 提案（逐行批注中） | 已交付（SCHEME-MODULE-001/002 Accepted，任务账本） |
| 6 | [UI-V4-PLAN.md](../../plans/UI-V4-PLAN.md) | UI V4：模块入口从侧栏底迁入 composer 工具行 chip；移除权限胶囊 | 计划稿 | 已交付（IMPL-UI-V4-A/B Accepted，任务账本） |
| 7 | [GEO-SEARCH-PLAN.md](../../plans/GEO-SEARCH-PLAN.md) | GEO 数据集调研（TASK-GEO-SEARCH-003）：17 万行整理表 → 索引文件；六筛选框 + 卡片结果；条件值界面显示与实际发送分离 | **实施中**（注册并冻结） | 进行中，不属旧版；列入仅为完整性 |
| 8 | [RESEARCH-CARD-PLAN.md](../../plans/RESEARCH-CARD-PLAN.md) | 全库调研结果卡片 + 右栏检索历史：聚合卡（逐库状态与证据计数以真实工具调用为准） | 提案（JSON 账本独立复审 accepted） | 交付状态见任务账本 RESEARCH-CARD-001 |
| 9 | [CLIENT-GATEWAY-ARCHITECTURE.md](../../plans/CLIENT-GATEWAY-ARCHITECTURE.md) | 客户端-网关分离架构（3181 独立网关进程版） | **已废弃**（2026-09-20 用户裁定单端口） | 被 [../frozen/deployment.md](../frozen/deployment.md) 取代；职责表/工具改造模式仍可参考 |

## 归纳结论

- **仍有效的骨架**：平台总规划的范围/非目标（#1）、四入口预设（#3）、Wave 路线图（#2）。
- **已交付固化进产品**：#3 #5 #6（及 #4 大部分），验收细节以 [../../tasks.md](../../tasks.md) 任务账本为准。
- **进行中**：#7；**被取代**：#9。
- 本档不承载任何"当前规格"职责；当前有效规格见 [../frozen/](../frozen/README.md)。
