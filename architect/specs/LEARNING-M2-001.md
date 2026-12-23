# 三节示范微课与配套资料

## 用户已确认的范围

用户先要求“补3节”，随后纠正章节映射并回复“确认3节”。本任务只修改本地 `D:\sqtl`，不部署，不改16章名称、研究工具范围、Session事件或模型工具。

| 章节 | 新微课 id | 标题 |
|---|---|---|
| ch-04 提示词上下文Memory | `dsh-minimal-usage` | DSH 最小使用：工作区、会话与最小任务 |
| ch-05 工具调用与Agent最小闭环 | `tool-safety-practice` | 工具调用与安全实践：先读后改与变更验收 |
| ch-06 协议与能力扩展 | `skills-reusable-workflow` | Skills 与可复用工作流：从任务步骤到 Skill |

## 每节交付物

- 完整讲义：可检验的学习目标、核心概念、有依据的操作步骤、常见失败。
- 课件：可独立阅读和下载的 Markdown 摘要，不是只有链接。
- 练习与验收清单：输入材料、操作任务、可观察的通过标准；本批手动验收，不在线评分。
- 参考解答：与练习对应，不宣称用户或模型已经执行。
- 配套 Skill 样例：明确标为“参考样例，未安装”，不自动注册、执行或改变用户配置。
- 资料出处：官方文档路径、适用版本和证据边界；不虚构视频片段或运行结果。

## 资料依据

- DSH 用户指南：`D:\deepseek-harness\docs\user\guide\index.zh.md`。
- 文件工具行为：`D:\deepseek-harness\packages\fs\tool-fs\README.zh.md`。
- Skill 格式与发现：`D:\deepseek-harness\docs\subsystems\skills.zh.md`。
- Skill 工具与显式调用：`D:\deepseek-harness\packages\skill\tool-skill\README.zh.md`。
- 已验证的本地学习中心、右侧栏播放行为；B站视频只作辅助，不证明课程正确性。

## 最小技术实现

- 现有 lesson JSON 扩展 `materials` 分区：类型、标题、正文和可选 `assetId`；兼容现有 `dsh-intro`。
- `assets` 保存资料元数据；新增 Remote `asset({ lessonId, assetId })` 只返回文本内容、mediaType 和 downloadName。
- Host 只按 lesson id 与 asset id 从课程元数据解析文件，拒绝非法id、越界和超限，不接收路径、不泄露绝对路径。
- 页面以标签分区查看讲义、课件、练习与 Skill；文本下载使用 Blob，不依赖任意文件系统访问。
- 同一编码员完成内容和实现，避免共享格式的假并行；独立 GLM 复审后由架构师做真实浏览器验收。

## 验收

1. 三节只在上述三个已有章节下新增，章名和既有微课归属不变。
2. 每节资料完整、练习可操作，明确“未执行”和“未安装”边界。
3. 页面可切换资料、阅读并下载，原目录/视频/研究scope行为不回退。
4. 真实 Gateway 能返回资料；非法双id、越界和超限被拒绝。
5. 相关测试和受影响构建通过；范围外并行工作不回滚、不部署。
