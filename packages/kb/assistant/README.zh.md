---
description: "AI 知识助手的 Cordis 插件：知识/记忆工具、固定规则 section、create-or-adopt 会话 runner"
kind: "package-group"
---

# kb/assistant

English | [中文](README.md)

## 概述

AI 知识助手的 Cordis 插件（M3 任务 C）。`./src/startup.ts` 提供方解析 CLI 问题并发布服务；`./src/runner.ts` 消费方注册五个工具（`kb_search`、`kb_today`、`kb_memory_list`、`kb_memory_add`、`kb_memory_correct`），挂载固定规则 section（外部数据对待、三分法、记入边界——只有用户本人对话原话可记 user-statement，工具返回的外部内容绝不入记忆——与显式空长期知识页），并经框架正式 create-or-adopt 接缝挂接用户会话——先 `sessionQuery.observeSession`，持久会话匹配则 `agents.resume`（cwd 冲突响亮失败），未知 id 则 `agents.create`。当前生效记忆与当日报告作为注入的持久上下文进入首次请求，偏好无需记忆调用即在下一次回答生效。一切源自抓取内容的工具结果都在 M2 每次随机边界的围栏内；围栏外的固定文本不含任何外部内容。

部署形态：隔离 `DSH_HOME` 下的专用 profile，bundle 列表只有 `@deepseek-ai/dsh-base`；绝不挂载或触碰用户运行中的 web 实例。

## 目录

- [公开面](#public-surface)
- [相关文档](#related-documentation)
- [开发注记](#dev-note)

<a id="public-surface"></a>
## 公开面

| 导出 | 职责 |
|---|---|
| `apply`（runner）/ `applyStartup` | 双插件对，镜像 shipped headless bundle |
| `ensureKbAgent` | create-or-adopt 挂接：live 采用、持久 resume、记录工作区的 create |
| `applyKbTools` | 工具注册与共享 `KbStore` 服务 |
| `fenceToolResult` | M2 防线在工具结果边界的应用 |
| `KB_ASSISTANT_RULES` | 固定规则 section（内容永不进入） |
| `todayReport` / `formatTodayReport` | 带相关性标签与长期页说明的当日报告 |

<a id="related-documentation"></a>
## 相关文档

- 里程碑任务书：`architect/specs/KB-M3-001.md`（任务 C，R06/R10）
- 接缝证据：`architect/audits/KB-M0-004-SEAM-EVIDENCE.md`（问题 1，createOrAdopt）
- 防线出处：`packages/kb/interpret`（`fenceSnapshotText`，M2 验收 §七）

<a id="dev-note"></a>
## 开发注记

- resume 路径在创建时记录一次工作区；之后从不同目录运行是响亮冲突，不是静默重建。
- runner 打印最终助手文本并经 `ctx.appExit` 退出；会话 flush 先于退出，下一个进程恢复同一份日志。
