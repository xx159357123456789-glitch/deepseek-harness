---
description: "网关宿主插件：把已退役独立网关的全部 taolu 检索端点，以匿名 webServer 路由的形式挂进常开产品进程。"
---

# @deepseek-ai/dsh-host-taolu-gateway

## 概述

在常开产品组合（仅服务器侧）挂载 `dsh-host-taolu-gateway`，把全部 taolu 检索端点改由产品进程自身的 webServer 提供，替代已退役的 3181 独立网关进程（`architect/plans/PRESALES-DESKTOP-FULL-002.json`，GA-1）。每条路由只是某个 taolu 工具包业务函数之上的 HTTP 薄封装；本包不重写任何检索、匹配或结论文本。

挂载的路由（GA-2 工具侧调用）：

| 路由 | 方法 | 业务函数 |
|---|---|---|
| `/api/nhanes/search?q=` | GET | `dsh-nhanes-dictionary` `lookupNhanesVariables` |
| `/api/mr/search?q=` | GET | `dsh-tool-mr` `runCatalogSearch`（附加 `results` + `totalCatalogRows`） |
| `/api/netpharm/search?q=` | GET | `dsh-tool-network-pharmacology` `runNetworkPharmacologyFeasibility` |
| `/api/mimic/check` | POST | `dsh-tool-mimic` `parseCohortDefinitionInput`，随后数据库门 |
| `/api/faers/search?q=` | GET | `dsh-tool-faers` `parseFaersKeyword`，随后数据库门 |
| `/api/tcga/availability?q=` | GET | 文件名匹配 + `dsh-tool-gbd` 有界工作簿读取 |
| `/api/cohort/search?q=` | GET | `dsh-tool-cohort-dictionary` `runSearch` |
| `/api/geo/gse/:gseId?gplId=` | GET | `dsh-tool-geo` `runSampleMapping`（NCBI 网络） |
| `/api/gbd/check?q=` | GET | `dsh-tool-gbd` `runFeasibility`（PubMed 网络） |
| `/api/qa` | POST | `dsh-tool-qa` `loadService(...).answerPackage` |
| `/api/geo-datasets/search?q=t1,t2` | GET | `dsh-tool-geo-datasets` `runGeoDatasetSearch` |

错误体为 `{ error, code }`，沿用退役网关的稳定错误码：`400 MISSING_PARAM`（缺 `q`）、`400 INVALID_INPUT`、`413 BODY_OVER_BOUND`、`400 INVALID_JSON`、方法不符 `405`、`503 DB_NOT_CONFIGURED`（未注入 `MIMIC_PG_HOST`/`FAERS_PG_HOST`）、`501 DB_NOT_WIRED`（有凭据但本构建无读取路径）、`504 UPSTREAM_TIMEOUT`。数据源缺失是响亮的 `500 SOURCE_MISSING`，绝不伪装成空结果。

未从退役网关移植：`/api/version` 与 `/api/download`（同组合中由 `dsh-host-desktop-update-feed` 持有，重复注册会以重复路由使启动失败）以及 `/api/skills`（桌面包自带 skills，见 GA-4）。`tool-research-report` 不需要任何服务端资产——它是纯校验器——因此没有路由，GA-2 保持其完全本地。

## 配置

所有字段必填；已验证可用的部署取值即退役网关的常量（见 `tests/gateway.spec.ts` 与各 taolu 包自身的 `assertConfigBounds` 上限）。

| 字段 | 含义 |
|---|---|
| `dataRoot` | 绝对数据根；插件在其下派生 `孟德尔随机化/`、`网络药理学/`、`GEO-TCGA/TCGA临床/`、`CLHLS-CHARLS/`、`GBD/GBD.xlsx`。挂载时必须存在。 |
| `nhanesDataPath` | NHANES 变量字典 JSON 的绝对路径；挂载时必须是文件。 |
| `qaServiceRoot` | qa-service checkout 的绝对目录；挂载时经 `inspectServiceRoot` 校验。 |
| `geoLibraryPath` | 已构建 GEO 数据集 JSONL 索引的绝对路径；挂载时必须是文件。 |
| `nhanes` … `geoDatasets` | 各端点的读取上限，与各 taolu 包自身配置字段同名同义。 |

PostgreSQL 凭据不是配置字段：由部署方注入 `MIMIC_PG_*` / `FAERS_PG_*` 进程环境变量。

## 信任故事

这些路由不访问组合的 `connection` 服务：桌面调研工具是局域网内服务器到服务器的调用方，没有浏览器会话（与 `desktop-update-feed` 同一论证）。暴露面由构造限定——只读检索、部署方拥有的资产目录、两个有界的 POST 请求体（1 MiB）、每次调用独立的中止预算，路由背后没有会话、工具或模型可见状态。本插件只在服务器侧挂载；桌面组合不列出它。

## 已知限制与遗留事项

- 嵌套的上限字段由各 taolu 包自身读取路径校验，网关侧不做独立的 `assertConfigBounds`；按已知可用取值部署是经过测试的配置。
- MIMIC/FAERS 的数据库读取路径仍未接入（有凭据时 `501 DB_NOT_WIRED`），与退役网关一致。
