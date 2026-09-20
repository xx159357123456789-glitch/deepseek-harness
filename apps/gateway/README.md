# @deepseek-ai/dsh-gateway — 知识库网关

> **交付状态（2026-09-20，用户裁定）**：单服务交付形态落地后，本网关独立进程**退出交付路径**——更新分发（`/api/version` + `/api/download` + 安装包三件套）由 `packages/host/desktop-update-feed` 插件在产品进程（**0.0.0.0:3180 单端口直达**，经 taolu-web patch 的 webserver 行声明）内提供，安装包发布目录为 `architect/launch/installers/`；lan-proxy 转发门一并退役。本 README 描述的检索端点与启动方式保留：业务端点暂无调用方，待桌面端工具改造为调网关 API 时复活（`architect/plans/CLIENT-GATEWAY-ARCHITECTURE.md`）。

售前方案 Agent 的企业资产节点：skill、目录检索、版本与更新分发都在这里，**不进客户端安装包**。

## 启动

仓库根执行（守护式，推荐）：

```powershell
architect\launch\start-gateway.ps1           # 启动（分离进程，日志在 architect/launch/gateway-3181.log*）
architect\launch\start-gateway.ps1 -Stop     # 停止
```

或前台直接运行：

```sh
node --import tsx/esm apps/gateway/src/gateway.ts
```

监听 `0.0.0.0:3181`（局域网同事可直达；产品客户端本身在 `127.0.0.1:3180`，两者是不同进程）。注意：在子代理会话内直接启动的进程会随该会话清理而消亡，必须用上面的守护式脚本。

## 端点

| 端点 | 方法 | 业务来源 |
|---|---|---|
| `/api/version` | GET | 版本 + 模块清单 + skill 清单 + installer 段（同时是客户端更新检查对接点） |
| `/api/download/:file` | GET | `installers/` 下的安装包产物（exe/blockmap/通道 yml），供 electron-updater 与人工下载 |
| `/api/skills`、`/api/skills/:module` | GET | `assets/taolu/skills/*.md` |
| `/api/nhanes/search` | GET | `packages/taolu/nhanes-dictionary` |
| `/api/mr/search` | GET | `packages/taolu/tool-mr` |
| `/api/netpharm/search` | GET | `packages/taolu/tool-network-pharmacology` |
| `/api/geo/gse/:gseId` | GET | `packages/taolu/tool-geo` |
| `/api/gbd/check` | GET | `packages/taolu/tool-gbd` |
| `/api/cohort/search` | GET | `packages/taolu/tool-cohort-dictionary` |
| `/api/mimic/check` | POST | `tool-mimic` 输入校验 + `MIMIC_PG_*`（未配置 → `503 DB_NOT_CONFIGURED`） |
| `/api/faers/search` | GET | `tool-faers` 输入校验 + `FAERS_PG_*`（未配置 → `503 DB_NOT_CONFIGURED`） |
| `/api/tcga/availability` | GET | `tool-gbd` 有界读取器（行数 ≠ 样本量，限制随结果走） |

诚实不变量：`没查成`（503/错误态）与`没有`（空结果）必须形态可区分，失败态永不与空结果同形。

### 调用约定

- 除 `/api/version`、`/api/skills*`、`/api/geo/gse/:gseId`、`/api/mimic/check` 外，检索端点都要求 `q` 查询参数；缺失 → `400 MISSING_PARAM`。
- `/api/mr/search?q=`（空值）返回三目录行数汇总；含中日韩字符的查询返回 `need_english_query`（要求英文名），绝不伪装成「无数据」。
- `/api/geo/gse/:gseId` 可带 `?gplId=` 指定多平台 series 的平台。
- 错误响应统一为 `{ "error": string, "code": string }`：请求问题 `400`（`INVALID_INPUT` / `INVALID_JSON` / `MISSING_PARAM`），skill 不存在 `404 SKILL_NOT_FOUND`，数据源缺失或损坏 `500`（各包稳定 code），数据库未注入 `503 DB_NOT_CONFIGURED`，调用超预算 `504 UPSTREAM_TIMEOUT`（NHANES/队列 30s、MR 120s、网药 90s、GBD 90s、GEO 60s、TCGA 30s）。
- CORS：`Access-Control-Allow-Origin: *`（局域网同事跨域直达）。

## 环境变量（网关侧注入，非客户端）

- `MIMIC_PG_HOST/PORT/DB/USER/PASSWORD` — 配置后 `/api/mimic/check` 走真实预检
- `FAERS_PG_*` — 同上

当前网关构建不含数据库读取路径：未注入时两端点返回 `503 DB_NOT_CONFIGURED`（输入校验先行，坏参数仍为 `400`）；已注入但构建未接读取路径时显式返回 `501 DB_NOT_WIRED`，绝不静默降级。

## 自动更新（策略 C：一步到位，用户裁定 2026-09-15）

客户端侧 electron-updater 的 generic feed 指向本网关，更新闭环全部走 HTTP：

1. 打包（`pnpm run package:desktop:win:x64:unsigned`，带 `DSH_DESKTOP_AUTO_UPDATE_ENV=test` + `DOWNLOAD_TEST_ORIGIN=http://192.168.90.77:3181`）把 generic feed 烘焙进 `resources/app-update.yml`。
2. 发布：`pnpm --filter @deepseek-ai/dsh-desktop run publish:gateway` 校验 exe/blockmap/通道 yml 三件套（sha512 对 exe 复算）后拷入 `apps/gateway/installers/`，并最后写 `installers/version.json`（提交点）。
3. 分发：`GET /api/download/:file` 按 `basename` 防穿越流式回源（yml 为 `text/yaml`，其余二进制）；`GET /api/version` 附 `installer` 段（version + file + sha512，`version.json` 缺失时诚实省略，损坏时 `500 INSTALLER_METADATA_INVALID`）。
4. 网关代码变更后需重启生效：`architect\launch\start-gateway.ps1 -Stop` 后再启动。

## 资产位置（企业资产，不在安装包内）

- Skill：`assets/taolu/skills/`
- 数据根：`D:/claude/taolu/assets`（源仓库，只读）
- 方案模板：`assets/scheme/`
