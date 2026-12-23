# LEARNING-M2-001 三节微课验收记录

## 已确认范围

- 第4章：`dsh-minimal-usage`，DSH 最小使用：工作区、会话与最小任务。
- 第5章：`tool-safety-practice`，工具调用与安全实践：先读后改与变更验收。
- 第6章：`skills-reusable-workflow`，Skills 与可复用工作流：从任务步骤到 Skill。
- 每节包括讲义、课件、练习与验收清单、参考解答、Skill 样例和出处。
- 用户只审本地版本，未部署。Skill 为未安装的参考样例，不在线评分。

## 资料依据

使用 DSH 用户指南、tool-fs 行为说明、Skills 子系统与 tool-skill 文档。练习写明输入、任务和通过标准，不把参考解答说成已执行，不把视频当作课程正确性的证明。

## 已执行验证

- 规格独立复审 accepted；另一个独立新会话复审亦 accepted。
- 改前基线：6 个文件、30 条用例通过。
- 三节 JSON 已落盘；内容审查已修正权限条件、Skill 同层/跨层规则、watcher 条件、工具加载格式与专用练习目录边界。
- `pnpm exec vitest run packages/taolu/learning/tests/learning-materials.spec.ts`：退出码 0，1 个文件、7 条用例通过。覆盖三节映射、资料完整性、独立 Skill 样例、下载读取与非法编号拒绝。

## 最终验收

- 独立内容审查发现 Skill 练习仍要求工具结果与 SKILL.md 逐字一致，已改为核心指令与 `<skill_content>` 资源指引一致；两处断行残留已清理。
- 真实页面暴露新课双格式校验和目录元数据合并问题，已修复并补 `loadCatalog → loadLesson → loadAsset` 回归；legacy 微课正文保持可用。
- learning、Remote 客户端与学习页面 tsdown 均构建通过。
- 架构师独立运行聚焦回归：10 个文件、92 条用例通过。
- 真实浏览器验收：三节分别位于第4、5、6章；第4章讲义、第5章练习与第6章完整 Skill 均正常显示。
- 真实下载探针读取 Blob：`skills-reusable-workflow.skill.md`，包含 frontmatter、五段纪要步骤与未安装声明。此处验证下载内容，不声称写入用户磁盘。
- 独立 GLM 内容审查与本地内容整改闭环完成。
- 范围核查另报告并行任务文件与本轮诊断文件；本轮诊断日志仅清理已确认归属的文件，不删除其他工作。未部署。
