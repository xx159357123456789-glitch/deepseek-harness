---
description: "把 taolu 研究工作台、其四个入口预设及其 taolu 工具组合与本产品的默认模型路由作为一个 patch 层加入 Web profile。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-taolu-web

[English](README.md) | 中文

## 概述

`dsh-taolu-web` 是 `dsh --profile taolu` 背后的产品层：[taolu 研究工作台](../../client/ui-taolu-research/README.zh.md)、其组合携带 taolu 工具的四个入口预设，以及本产品默认的智谱 GLM 路由。它在 `@deepseek-ai/dsh-web-app` 之后应用，重述 profile 的默认模型并插入浏览器名录行；工具行随附在预设里——预设私有的 GBD、文献与方案答疑行，加上 REQ-W3-005 对全部入口共享的六个研究模块行。部署输入全部来自环境，因为不存在机器级或仓库级默认值；`ZHIPU_API_KEY` 携带模型凭据。未设置或不可读取的输入会让其所在行在会话创建时失败，而不会转去读取别的东西。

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

### 启动产品

随附的 `taolu` profile 把该层叠在浏览器表层之上：

```sh
dsh --profile taolu
```

把该层加入已初始化的 `web` profile，可在你已有的 profile 上得到同一套表层：

```sh
dsh plugin --profile web add @deepseek-ai/dsh-taolu-web
```

用 `dsh plugin --profile web remove @deepseek-ai/dsh-taolu-web` 移除它，会整层撤回：预设组合、浏览器名录行与模型覆写。

### 配置工作簿

启动 profile 前导出 `TAOLU_GBD_DATA_PATH`：

```sh
TAOLU_GBD_DATA_PATH=/srv/taolu/assets/GBD.xlsx dsh --profile taolu
```

该变量在解析 patch 时读取。值为空或不可读时，该行激活失败，整个 profile 组合也随之失败：工具在加载时直接拒绝空 `dataPath`，而不会退回到某个备选工作簿。

### 配置模型凭据

默认路由按请求通过 `ZHIPU_API_KEY` 解析其密钥，来源是继承的环境或部署的凭据文档：

```sh
ZHIPU_API_KEY=... dsh --profile taolu
```

缺少密钥不会阻止表层启动；在提供之前每次请求都会失败。通用设置中的模型页面也可以把该路由指向其他提供方，用户设置文档里的 `llm-pi-ai:` 段落会实时覆写本层。

### 你将获得

每个入口的会话组合其预设点名的 taolu 工具——六个共享研究模块处处可见，GBD 与文献在 `shouqian` 和 `fangan`，方案答疑在 `fangan`——并默认使用 `glm-5.3-flash`；右侧栏获得 taolu 研究工作台。[taolu 工具包](../../taolu/README.zh.md)拥有各自的工具、边界与投影键；[`@deepseek-ai/dsh-client-ui-taolu-research`](../../client/ui-taolu-research/README.zh.md) 拥有浏览器导航、GBD 工作区、产品品牌与产品配色。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

本包的运行时内容就是 [`cordis.patch.yml`](cordis.patch.yml)。它在 `dsh-web-app` 之后应用，包含三个部分。

两条按 id 定位的覆写重述 `dsh-base` 插入的配置行，每条都重述 patch 所替换的每个键：

| 配置行 | 它设置的内容 |
|---|---|
| `llm-pi-ai` | `zai-coding-cn` 提供方路由：显示名、`ZHIPU_API_KEY`、端点，以及唯一的模型 `glm-5.3-flash` |
| `agent-default-model` | `provider: zai-coding-cn`、`model: glm-5.3-flash` |

一个 `insert` 加入一条配置行：

| 配置行 | 插件 |
|---|---|
| `ui-taolu-research` | `@deepseek-ai/dsh-client-ui-taolu-research`——浏览器名录行 |

工具随附在 [`presets/`](presets/) 下的四个入口预设里：`shouqian` 与 `fangan` 点名 GBD 与文献行，`fangan` 点名方案答疑行，四个预设都挂载同一组六个研究模块行（REQ-W3-005），各自从环境解析其部署输入。

这个静态组合包不持有可变状态，也不安装运行时 invariant。

| 文件 | 职责 |
|---|---|
| [`cordis.patch.yml`](cordis.patch.yml) | 有序 Web patch：两条模型覆写与名录行的 insert |
| [`src/index.ts`](src/index.ts) | 空模块入口；patch 才是运行时内容 |
| — | 不发布运行时 invariant 伴随项；被挂载的工具与 Client 插件各自拥有其激活要求与 invariant。 |

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [GBD Host 工具](../../taolu/tool-gbd/README.zh.md)——工具、其配置边界，以及页面渲染的投影。
- [Taolu 研究工作台](../../client/ui-taolu-research/README.zh.md)——浏览器导航、GBD 工作区、产品品牌与配色。
- [Web 组合包](../web-app/README.zh.md)——本 patch 扩展的稳定浏览器层。

-----

<a id="model-experience"></a>
## 模型体验

间接地，通过随附预设挂载的 taolu 工具行与本层选定的模型路由。

#### KV Cache 影响

本组合包不添加自己的模型请求内容；被插入的工具行拥有 prompt、schema 与缓存影响，模型覆写改变的是由哪个提供方服务请求，而不是请求的内容。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **有序组合**——`dsh-base`、`dsh-web-app` 与本包必须保持该顺序：本层重绘下方两层插入的配置行。
- **默认只有一个模型**——该路由只交付 `glm-5.3-flash`。换用其他模型是用户设置层的改动，而不是第二个随附默认值。
- **三个有页面的模块**——工作台以页面呈现 GBD、方案答疑与文献计量；其余六个研究模块是已接入的会话能力，暂无专属页面。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
