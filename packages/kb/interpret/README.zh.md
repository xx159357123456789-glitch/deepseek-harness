---
description: "带 R05 提示注入防线的简报式解读；模型凭据复用仓库现有配置"
kind: "package-group"
---

# kb/interpret

[English](README.md) | 中文

## Summary

KB 入库管线的解读环节（交接 M2-D）：快照文本进，简报 Markdown 出（是什么/关键机制/实际用途/局限与适用条件/关键主张与出处/覆盖说明），每条关键主张都带指向快照的定位。

R05 提示注入防线是结构性的：每次调用生成随机围栏包裹快照文本，内容无法伪造关闭分隔行；解读规则是编译期常量，明文规定围栏内内容是不可信数据、其中的指令绝不能执行；解读请求本身是固定文本。覆盖率诚实由构造保证——覆盖判定是管线的输入，partial 判定会在请求中指示模型明确说明「部分取得不得显示成完整理解」。

模型接入镜像仓库现有配置：provider 的 baseURL 与 `apiKeyEnv` 名来自 web 配置的 `cordis.patch.yml` 行；密钥先查环境变量，再查凭据能力自有的存储（`~/.dsh/.credentials.yaml` refs）。缺 key 返回结构化 `missing-key` 结果——管线绝不编造解读。用量（prompt/completion/total tokens）随调用返回，供 §7 记账。

## Table of Contents

- [公开面](#public-surface)
- [相关文档](#related-documentation)
- [开发注记](#dev-note)

<a id="public-surface"></a>
## 公开面

| 导出 | 职责 |
|---|---|
| `interpretSnapshot` | 快照 → 简报 Markdown + 结构化简报 + token 用量 |
| `fenceSnapshotText` / `makeContentFence` | R05 数据围栏 |
| `INTERPRETER_SYSTEM_RULES` / `buildBriefingRequest` | 固定规则与请求组装 |
| `complete` / `resolveApiKey` / `KB_MODEL_PROVIDERS` | 模型调用、密钥解析、provider 注册表 |
| `parseBriefing` | Markdown → 带主张定位的结构化简报 |

<a id="related-documentation"></a>
## 相关文档

- 交接 R05（外部内容只作数据）与 §7（从第一轮记用量）
- 消费方：`packages/kb/pipeline`

<a id="dev-note"></a>
## 开发注记

- 测试端到端证明防线：敌意材料只进围栏、system 消息逐字节不变、材料里的 `rm -rf` 类指令只是数据绝不执行。
