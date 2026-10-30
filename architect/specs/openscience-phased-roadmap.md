# Open-Science 能力分阶段植入路线图

## 用户确认的四阶段

用户从 Open-Science（D:\opsc，Apache-2.0）中选出四个能力方向，按"先补 Know-how、再建执行底座、再加溯源、最后打研究包"的依赖顺序分阶段。

```
阶段1 领域 Know-how          阶段2 R/Python 执行环境
（skill 方法论植入）          （代码执行底座）
        │                          │
        ▼                          ▼
阶段3 溯源 provenance        阶段4 .science 研究包
（每个结论可追溯来源）        （交付可复现的完整研究包）
```

## 阶段 1：领域 Know-how

把 Open-Science 的 26 个 skill 中对售前最有价值的方法论（literature-review 的综述与 DOI 验证、indication-dossier 的适应症档案、bibliometrics 的文献计量、figure-composer 的配图、paper-narrative 的论文叙事）提取为四段式 skill 放入 assets/taolu/skills/。有确定性辅助函数的（如 verify_dois）改写为 TypeScript 放进对应工具包。

依赖：无。预计 1 张 L2 卡。

## 阶段 2：R/Python 执行环境

让 Agent 能运行 R 和 Python 代码做统计分析。评估 DSH 的 code-runtime-python（experimental）；不可用则评估 Open-Science 的 notebook-analysis/notebook-network-sandbox 包移植。实现沙箱化执行工具（有界内存/时间/网络禁通），注册为 DSH 工具。安全审计凭据不泄露。

依赖：阶段 1。预计 1 张 L2 卡。

## 阶段 3：溯源 provenance

每次 Agent 得出结论时自动记录来源（哪个数据源、哪个查询、哪个版本）。参考 Open-Science 的 reproducibility 包（执行快照、SHA-256 内容寻址、产物血统图）为业务工具加 provenance 字段；会话结束时生成 provenance 报告；前端结论卡片可点"查看来源"。

依赖：阶段 1+2。预计 1 张 L2 卡。

## 阶段 4：.science 研究包

把一次完整调研打包成可分享、可复现的 `.science` 文件。定义包格式（JSON manifest + 会话事件 + 工具结果 + 产物 + provenance 图）；实现导出（会话→zip）和导入（打开可重建上下文）；集成到方案生成时附带 .science 作为证据链。

依赖：阶段 1+2+3。预计 1 张 L2 卡。

## 执行顺序

阶段1（约1周）→ 阶段2（约1-2周）→ 阶段3（约1周）→ 阶段4（约1周）。每阶段完成后用户可见一个新能力。

## 许可证

全部 Apache-2.0（Open-Science 开源），植入需在 THIRD_PARTY_NOTICES.md 声明。
