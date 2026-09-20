# 客户端-网关分离架构设计

## 1. 目标

同事电脑安装客户端（Agent + 工具代码），知识库和 Skill 放在网关服务器上。
企业资产（Skill/知识库/静态数据）不进安装包。更新 = 改网关，同事无感。

## 2. 架构

```
┌───────────────────────────┐         ┌────────────────────────────┐
│  客户端（同事电脑）          │         │  网关（你的电脑/服务器）       │
│                           │  HTTP   │                            │
│  Agent 运行时 (DSH)        │────────▶│  GET /api/version          │
│  工具（代码，读网关 API）     │         │  GET /api/skills/:module    │
│  Skill 加载器（启动时拉取）   │         │  GET /api/skills            │
│  UI（导航器+对话）           │         │  POST /api/:module/query    │
│                           │         │  GET /api/:module/manifest  │
└───────────────────────────┘         │                            │
                                      │  数据资产（网关本地文件）       │
                                      │  GBD.xlsx / CTD.csv / ...   │
                                      └────────────────────────────┘
```

## 3. 客户端 vs 网关

| 层 | 客户端（安装包含有） | 网关（不进安装包） |
|---|---|---|
| Agent 运行时 | ✅ DSH + agent-loop | — |
| 工具代码 | ✅ 类型 + 调用器 | — |
| 工具业务逻辑 | ❌ 不进包 | ✅ 网关上执行 |
| 知识库数据 | ❌ | ✅ |
| Skill | ❌ | ✅ |
| UI | ✅ 导航器 + 对话 | — |
| 路由目录 / 规则 | ❌ | ✅ |

## 4. 网关 API 设计

| 端点 | 方法 | 作用 |
|---|---|---|
| `/api/version` | GET | 客户端版本检查 |
| `/api/skills` | GET | 全部 skill 清单 |
| `/api/skills/:module` | GET | 单模块 skill 内容（Markdown） |
| `/api/nhanes/search?q=` | GET | NHANES 变量查询 |
| `/api/mr/search?q=` | GET | MR 目录检索 |
| `/api/netpharm/search?q=` | GET | 网药两级命中 |
| `/api/mimic/check` | POST | MIMIC 队列预检 |
| `/api/faers/search?q=` | GET | FAERS 药物预检 |
| `/api/tcga/search?q=` | GET | TCGA 临床可用性 |
| `/api/cohort/search?q=` | GET | CHARLS/CLHLS 字典检索 |
| `/api/geo/gse/:gseId` | GET | GEO 样本分组 |
| `/api/gbd/check?q=` | GET | GBD 可行性 |

## 5. 客户端工具改造模式

每个工具从「读本地文件」改为「调网关 API」：

```
改造前：tool → 读 D:\claude\taolu\assets\... → 业务逻辑 → 结果
改造后：tool → GET http://gateway:3181/api/nhanes/search?q=bp → 业务逻辑在网关 → 结果 JSON → 客户端透传
```

工具的 config 从：
```
{ dataPath: "D:\claude\taolu\assets\..." }
```
改为：
```
{ gatewayUrl: "http://192.168.90.77:3181", module: "nhanes" }
```

## 6. 更新机制

1. 客户端启动时 `GET /api/version`
2. 如果网关版本 > 客户端版本 → 显示"数据已更新"提示
3. 数据更新 = 网关侧替换数据文件 + 更新 version —— 同事无感
4. 代码更新 = 重新打包客户端 + 分发新安装包

## 7. 打包

安装包含有：agent 运行时 + 工具代码（调网关）+ UI。
安装包不含：skill、知识库数据、路由目录、规则。
打包命令：`pnpm run package:desktop:win:x64:unsigned`（Electron 既有基础设施）。
