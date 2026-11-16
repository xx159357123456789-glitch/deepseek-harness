---
description: "个人记忆存储：三种认识论来源分字段、主题键生命周期、重启稳定的更正"
kind: "package-group"
---

# kb/memory

English | [中文](README.md)

## 概述

个人记忆层（M3 任务 B）。每个 `memories` 行带条目类型（preference/correction/fact/goal）、认识论来源（user-statement / author-view / model-inference，独立字段永不合并）、主题替换键、出处证据、生效时间与 current/superseded 生命周期。`addMemory` 在同一事务里替代全部同主题 current 条目，更正对下一次读取立即生效且跨重启不回退——SQLite 是唯一权威，读取从不查进程内存。被替代行保留作证据，永不删除。用户陈述在模型侧格式化中标注「未经核实」；作为偏好执行，但绝不自动升格为已核实事实。

**来源组合守卫**：跨认识论来源的替代被拒绝，除非以 `correction` 记入且 evidence 非空——模型推断条目不能悄悄顶掉用户陈述（反之亦然），topic 路径与 `correctMemory` 的精确条目路径同受约束。

## 目录

- [公开面](#public-surface)
- [相关文档](#related-documentation)
- [开发注记](#dev-note)

<a id="public-surface"></a>
## 公开面

| 导出 | 职责 |
|---|---|
| `KbMemoryStore.addMemory` | 记入一条；同主题 current 在同一事务内被替代 |
| `KbMemoryStore.correctMemory` | 按条目 id 显式更正 |
| `KbMemoryStore.listActive` / `listAll` / `getMemory` | 当前条目（下一次回答必须遵守）与保留的证据 |
| `KbMemoryStore.formatActiveMemories` | 模型侧文本块，逐条带来源标注 |

<a id="related-documentation"></a>
## 相关文档

- 里程碑任务书：`architect/specs/KB-M3-001.md`（任务 B，R10）
- 交接文档原则：§6/§7（用户陈述不是自动核实的事实）

<a id="dev-note"></a>
## 开发注记

- 重启稳定性测试通过全新 store 句柄重开数据根，证明的是持久化而非进程内存。
- `topic` 匹配是精确字符串；主题词汇表由调用方维护（如 `briefing-style`、`fact:vector-db`）。
