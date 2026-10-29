---
description: "在 Agent 预设中请求用户逐次确认的浏览器本机目录查看、文件字节片段读取和新 UTF-8 报告导出。"
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-browser-files

[English](README.md) | 中文

## 概述

让 Agent 通过用户浏览器检查已明确授权的本机目录，或保存一份新的文本报告。每次操作都等待该浏览器里的一次性确认。它避免整份文件上传，但确认返回的读取片段仍会进入服务器、模型和会话历史；不执行本机程序，也不隔离共用的网站账号。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

taolu 组合包在四个 Agent 预设中分别挂载这些工具，而不是全局注册。[浏览器授权服务](../../client/browser-files/README.zh.md)在 Host 只挂载一次。用户选择读取目录或独立的写入目录，显式把安全授权说明加入输入框草稿，再发送问题。

`browser_local_list` 查看有界的单层目录。`browser_local_read` 读取逐次确认的字节范围，默认从零开始、最多 4096 字节，支持 UTF-8 或 base64。`browser_local_write_text` 导出有界的 UTF-8 txt/md/csv/tsv/json/log 报告；浏览器在确认前展示完整文本和带新 UUID 后缀的目标文件名。返回实际输出名称，不提供服务器文件位置或编辑器动作。

浏览器必须保持连接，并显示原根 Session。不同 Session、被委派的 Agent、撤销的句柄、断开的连接、超时、拒绝确认或不一致回复都会失败，而不是退回 Host 文件系统。写入不会自动重试。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

由 effect 管理的[工具注册](src/index.ts)验证操作后交给共享 broker。broker 核对存活连接和精确的 Agent 授权，再由所属浏览器逐次确认并执行。普通工具调用和结果构成耐久的模型证据；浏览器句柄和连接密钥不会进入 Session 状态。不发布 invariant 伴随项，因为这个无状态消费者不维护独立的授权账本。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [浏览器授权](../../client/browser-files/README.zh.md)——界面、上限、撤销和隐私。
- [工具子系统](../../../docs/subsystems/tools.zh.md)——注册和执行。
- [决策记录](../../../.agents/notes/implemented/feature/2026-10-29-browser-local-folder-authorization.zh.md)——私有流和逐次同意的原因。

<a id="model-experience"></a>
## 模型体验

### 浏览器本机工具

#### 模型看到什么

三个工具定义都要求用户明确提供的授权 ID。描述区分本机相对路径与服务器路径，要求逐次确认，说明内容会进入服务器、模型和会话历史，并拒绝整份多 GB 测序分析。结果为有界的 JSON 目录、字节范围元数据与内容，或实际导出文件名与字节数；通用卡片没有 Host 文件位置。

#### Token 影响

工具目录增加三个定义。目录和读取片段受服务配置限制，编码及 JSON 外壳会在原始字节之外增加 token。用户加入的授权说明是普通草稿文本，仅随下一次手动提交发送。

#### KV Cache 影响

插件不新增系统提示词段落。授权和撤销不会改变工具定义；挂载或卸载预设插件会改变工具目录。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- 已确认的内容会保存在共享服务器 Session 中。本包不提供个人账号或 Session 访问控制。
- 读取不会解压测序文件或执行质控。切断 UTF-8 字符的范围会明确失败；base64 用于有界二进制检查。
- 文本导出使用新文件名并检查存在性，但浏览器无法针对其他本机程序提供操作系统级原子新建保证。已提交文件不会随取消消失，结果不确定时需要先在本机检查，再决定是否重试。

<a id="dev-note"></a>
### 开发备注

无。
