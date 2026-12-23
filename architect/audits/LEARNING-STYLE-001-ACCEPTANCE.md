# LEARNING-STYLE-001 风格样稿与原型验收

## 目标

只制作一节“候选 · 风格预览”，用固定示例项目完成只读总结与证据核对，检验小白友好的内容与页面方向，不批量扩课、不部署。

## 与原方案的区别

- 以真实任务和可观察结果组织课程，不按文档目录复述。
- 以学习步骤组织页面，不默认展示课件摘要、Skill 样例等资产分类。
- 结果示例必须有真实文件来源或明确标为示意，不能伪装成 Agent 运行记录。
- 子代理审查不等于用户学会；功能测试不等于课程质量验收。

## 改前基线

`pnpm exec vitest run packages/client/ui-taolu-research/tests/learning-workspace.client.spec.tsx packages/taolu/learning/tests/learning-materials.spec.ts`：退出码 0，2 个文件、19 条用例通过。

## 规格复审

独立 GLM 对 `architect/specs/LEARNING-STYLE-001.md` 复审 accepted：证据来源、可观察成功标志、candidate 预览标识、zh/en 文案同步四项均满足。

## 验收结果

- 独立内容审查：无规格阻断项；指出工具记录位置、工作区判据和示例获取方式需要改进，已修正。
- 页面从“目标→三步跟做→文件依据→独立练习→术语→示例项目”组织，无“课件摘要/Skill 样例”分类；仅 prototype id 走新版，其他课程保持旧版。
- 示例项目从单个合并说明文档改为三个真实文件下载；目录显示 `README.md`、`src/greet.js`、`src/main.js`。
- 真实浏览器验证：预览显示 candidate；步骤可切换；独立检查项可勾选；证据明确标为非真实 Agent 运行记录。
- 下载探针逐一验证 `README.md`、`greet.js`、`main.js` 的文件名和真实文本内容，与固定示例项目一致。
- 架构师独立聚焦回归：11 个文件、102 条用例通过；learning、Remote 客户端与学习页面构建通过。
- 本轮诊断日志已清理。范围核查另含架构师验收记录与其他并行任务文件，不删除或混入这些工作。
- 结论：候选风格原型可供用户审查，未部署。尚未由真实小白完成独立试用，不声称用户已经学会，也不把子代理审查等同于最终课程验收。
