---
description: "授权浏览器本机文件夹，按次确认分段读取和新文本导出，不整份上传文件，也不把本机路径当作服务器路径。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-browser-files

[English](README.md) | 中文

## 概述

在安全的 Chrome 或 Edge 浏览器中，分别选择本机读取和写入文件夹，逐次核对操作，并随时撤销。文件句柄只留在该浏览器，刷新或断线后失效。确认返回的读取片段会发送到服务器和模型，并保存在当前会话；这不是完全本机计算，也不是多用户账号隔离系统。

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

taolu 组合包只挂载一次服务，各预设挂载单独的[工具消费者](../../taolu/tool-browser-files/README.zh.md)。通过**添加工作区**选择浏览器本机文件夹。浏览器在创建并选中目标工作区会话期间保留目录句柄，然后把读写授权绑定到准确的存活会话和工作区身份。目录名称只作显示，不作为权限标识。选择目录不读取内容，也不发送问题。独立的读取、写入授权按钮及显式授权说明流程继续保留；不要分享私有连接凭据。

浏览器展示每次请求的路径、读取字节范围或完整写入文本，并要求一次性确认。拒绝不执行文件操作。普通工作区写入在请求的相对路径新建文本，或明确失败，不把改名后的文件冒充请求路径。显式导出工具继续生成带新 UUID 后缀的报告副本。支持的文本扩展名为 txt、md、csv、tsv、json、log。撤销、刷新、私有流终止和 Agent 释放会使对应权限失效；重连后必须重新授权。

| 字段 | 默认值 | 含义 |
|---|---|---|
| `maxReadBytes` | 65536 | 单次最大字节范围，不加载整份文件。 |
| `maxWriteBytes` | 1048576 | UTF-8 文本报告的字节上限。 |
| `maxEntries` | 100 | 单层目录项上限，省略会明确报告。 |
| `maxPathChars` | 1024 | 相对路径字符上限。 |
| `requestTimeoutMs` | 120000 | 用户确认和操作完成期限。 |
| `maxChannels` | 64 | 同时存在的浏览器连接上限。 |
| `maxPendingPerChannel` | 4 | 待处理请求与排队取消通知的总上限。 |
| `channelOpenTimeoutMs` | 30000 | 新建连接接入私有流的期限。 |

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

Host broker 持有短期连接凭据、精确绑定存活根 Agent 的授权和有界待处理操作。浏览器自行挂载生成的 Remote 定义，通过专用私有流与回复通信，不使用通用的广播、重放交互事件。只有浏览器运行时持有目录句柄，每次 I/O 前重新核验权限，并只发布展示快照。详见 [broker](src/broker.ts)、[浏览器运行时](src/client/runtime.ts)与[有界文件操作](src/client/filesystem.ts)。

不发布运行时 invariant 伴随项：操作准入和回复落定直接核对同一个 broker 注册表，而浏览器句柄是独立的远端权限，不是需要同步的耐久投影。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [Web 客户端架构](../../../docs/subsystems/web-client.zh.md)——展示和传输的职责。
- [工具消费者](../../taolu/tool-browser-files/README.zh.md)——模型可见调用和结果。
- [决策记录](../../../.agents/notes/implemented/feature/2026-10-29-browser-local-folder-authorization.zh.md)——私有路由与逐次确认的权衡。

<a id="model-experience"></a>
## 模型体验

无，因为本服务不注册模型工具或提示词段落；预设级工具消费者拥有被记录的工具定义和结果。

#### KV Cache 影响

无；选择浏览器文件夹不会改变工具目录，也不会注入提示词。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- 需要 HTTPS 和支持该功能的 Chrome/Edge；不支持的浏览器不会被转到服务器文件访问。
- 共用网站账号和会话不等于个人隐私隔离。撤销后，已确认返回的读取内容仍保存在服务器、模型和会话历史中。
- 浏览器没有跨所有本机程序的原子新建操作。存在性检查和浏览器独占写入用于避免主动替换，但不能排除所有外部进程竞争；随机导出后缀也不是原子性保证。中断写入可能留下新空文件；已经提交的文件不能撤回，写入不会自动重试。
- 本功能提供有界文本检查和文本新建，不执行本机程序、不生成二进制报告，也不分析整份 10GB 测序数据。不支持的大文件或流式读取必须明确失败，不得访问宿主文件系统。目标浏览器的真实目录选择和权限弹窗需要手动验证。

<a id="dev-note"></a>
### 开发备注

浏览器工作区集成测试通过 `tests/tsconfig.json` 同时检查主机端代理和客户端运行时。客户端聚合项目引用该项目，避免主机端会话注册表影响其他客户端测试。

无。
