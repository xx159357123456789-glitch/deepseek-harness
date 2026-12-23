---
description: "AI 推荐与人工编辑共享一份由模板清单校验的方案草稿。"
kind: "package-reference"
---
# @deepseek-ai/dsh-taolu-scheme-task
[English](README.md) | 中文
## 概要
AI 推荐与人工编辑共享一份由 Session 保存的方案模板草稿。Host 在记录前按配置的模板清单校验每个模板 id 和人工槽位。浏览器从 Session 投影恢复当前模板和参数。文档生成仍是独立的人工确认操作，由 `taolu_scheme_generate` 执行。
## 使用本包
Host 入口只挂载一次，agent 入口挂载到每个获授权的预设。两者使用同一份模板清单。
```yaml
- name: '@deepseek-ai/dsh-taolu-scheme-task/host'
  config:
    manifestPath: /srv/taolu/assets/scheme/manifest.json
```
```yaml
- name: '@deepseek-ai/dsh-taolu-scheme-task/agent'
```
Host 通过生成的 Remote 提供 `startMatch`、`selectTemplate` 和 `cancel`。模型用 `taolu_scheme_draft` 提交真实模板 id、已确认参数和可选的推荐理由。AI 与人工更新替换同一份草稿，不再分别维护路线任务和模板任务。更新成功后追加 `taolu/scheme-task/drafted`，并在确认前 flush Session。
## 理解实现
Host 在激活时加载模板清单，负责校验、Session 写入和 Remote。预设只注册面向模型的草稿工具并调用 Host 服务。投影恢复最近的需求和模板草稿。已发布的路线事件仍可读取；旧路线候选不会被当成模板。
## 模型体验
模型看到一个草稿工具。缺少信息时先询问，不编造参数，也不直接生成 docx。请求只携带模板 id、人工参数和推荐理由。Host 拒绝未知模板和槽位名。工具不贡献 system-prompt 段；启用它会改变工具目录。
## 已知限制与延期工作
- 最近一次有效草稿生效；AI 与人工的并发修改不逐字段合并。
- 选中模板不证明数据可行性或研究质量。表型查重属于表型模块，不能用文献计量替代。
- 草稿持久化取决于配置的 DSH Session 提供方。
- 不发布 invariant 附属入口：校验、事件折叠与工具释放由聚焦测试和真实 Loader 测试覆盖。
