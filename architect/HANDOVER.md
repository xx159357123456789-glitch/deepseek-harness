# 售前方案 Agent · 项目交接文档（云端部署）

生成：2026-10-29。依据：对云服务器 47.116.177.58 的 SSH 只读核查（systemd 状态、端口、目录、配置文件、日志尾部）、本地仓库 `git` 状态核对、既有验收报告。凡未实测的一律标注"未验证/预期"，不冒充已验收。

## 一、系统现状一句话

**产品只有一个部署：阿里云服务器。** 同事打开 `https://47.116.177.58:8443`、输入公共账号密码即可使用。管理员办公机不是部署，它只承担两个角色：放源代码（开发用）和放数据库（MIMIC/FAERS 数据在内网 `192.168.100.134`）。

```
同事浏览器 ──HTTPS 8443──> Caddy 门卫（账号密码）──同机转发──> Agent 服务（127.0.0.1:3180）
                                                 没有通往内网数据库的线路（MIMIC/FAERS 用不了）
管理员办公机（不跑对外服务）：源代码仓库 + 内网 PostgreSQL 192.168.100.134（MIMIC/FAERS 数据在内网）
```

## 二、访问入口

| 入口 | 地址 | 认证 | 说明 |
|---|---|---|---|
| 公网页面 | `https://47.116.177.58:8443` | Basic Auth，账号 `sqtl`，密码由管理员持有（配置在服务器 `/home/admin/sqtl/config/Caddyfile`，不写入本文档） | 实测未认证访问返回 401（含 `/api/model-key`） |
| 管理员本机 3180 | `http://192.168.90.77:3180` | 历史开发实例 | **不是交付入口**；[launch/README.md](launch/README.md) 是它的旧手册，当前是否仍在运行未验证 |
| 云服务器 SSH | `ssh admin@47.116.177.58` | 专用密钥 `C:\Users\xiaozhan\.ssh\sqtl-47.116.177.58-admin-20261107`（known_hosts 指纹已于 2026-10-29 双向核对） | root 需另行提权；Workbench 网页终端亦可用 |

## 三、云端部署（2026-10-29 实测）

两个 systemd 服务均 `active (running)`，`Restart=on-failure`，自建 unit 文件在 `/home/admin/sqtl/config/`（部署副本）与 `/etc/systemd/system/`（生效副本）：

| 服务 | 作用 | 关键配置 |
|---|---|---|
| `sqtl-agent.service` | 产品本体（node 运行 `releases/20261029/node_modules/@deepseek-ai/dsh/lib/bin.js --profile taolu --port 3180`） | 仅绑 `127.0.0.1:3180`；`DSH_HOME=/home/admin/sqtl/state`；资源限额 MemoryMax=900M / CPUQuota=75% / TasksMax=128；日志 append 到 `logs/agent.log`、`agent.err.log` |
| `sqtl-https.service` | Caddy 2.11.7 公网网关，监听 `*:8443` | 全站 Basic Auth；反代 3180 且**剥除上游 Authorization 头**；TLS 用 ACME shortlived 证书；日志 `logs/https.log`、`https.err.log` |

目录结构（根 `/home/admin/sqtl`，权限 700）：

| 路径 | 内容 |
|---|---|
| `releases/20261029/` | 当前唯一发布：完整 node_modules 安装树（代码来源见第四节，未对应仓库干净提交） |
| `runtime/` | node v24.14.1、caddy 2.11.7、pnpm 及 store（自包含，不依赖系统 node） |
| `config/` | `service.env`（22 个变量，含资产路径与 NCBI 邮箱；**无任何数据库凭据**）、`Caddyfile`、两个 unit 文件、`public-backend.patch.yml`（webserver 绑回环 + trustedHosts=`47.116.177.58:8443` + browserAuth=open + 预设默认 shouqian + 只信任发布包内 preset 根）、`private-access.patch.backup.yml` |
| `state/` | DSH_HOME：会话、`.credentials.yaml`（模型密钥，0600）、方案草稿、Caddy 证书数据。**无备份** |
| `logs/` | 上述四个日志文件，**无轮转** |
| `assets/、workspace/、taolu-workspace/` | 数据资产副本与工作目录 |
| `backups/、updates/、downloads/、.cache/` | 手工备份与传输中转（`backups/browser-files-20261029` 存有 10-29 改动前的副本） |
| 顶层脚本 | `configure-cloud-20261029.sh`、`configure-public-https.py`、`deploy-browser-files.py` —— **仅存于服务器，未入仓库** |

端口实测：22/8443 对外监听；3180 仅回环；8888 与 4273 亦在监听但**用途未核实**（非上述两个 unit 声明）。

## 四、代码与仓库状态

- 本地仓库 `D:\sqtl`：HEAD `8778e06c69`，工作树脏 **375 条**。
- 其中 **24 个文件为范围外未归属改动**（browser-files 客户端/工具模块、NHANES 清洗文档等）——云端 20261029 发布里已含这些代码（服务器上有 `deploy-browser-files.py` 与对应备份），但本地无对应验收记录。**"当前云端运行的代码 = 仓库某次干净提交"这一等式不成立**，重建发布前必须先清账。
- 架构导航与验收证据入口：[codemap.md](codemap.md)、[ARCHITECT.md](ARCHITECT.md)、[launch/README.md](launch/README.md)（内网形态手册，云端部署后其"唯一部署"表述已被本文档补充）。

## 五、模块可用性（云端）

| 模块 | 云端状态 | 依据 |
|---|---|---|
| GBD / 网络药理学 / MR / GEO 检索 / NHANES 字典 / TCGA / 队列字典 / 方案答疑 / 方案模板 | **预期可用，未逐一实测** | `service.env` 已配置对应资产路径，`assets/` 已同步 |
| MIMIC、FAERS | **可用（经内网隧道）** | 2026-10-29 起走 [launch/cloud-tunnel/](launch/cloud-tunnel/README.md) 常驻隧道；依赖管理员机在线 |
| NHANES 原始数据提取（layer2 独立脚本） | 未验收 | 见 codemap §"NHANES 查询与提取库评估导航" |
| SEER | 未接入 | 冻结规格 P11 |

数据源唯一权威在管理员机内网；云端通道方案已验证（[specs/mimic-cloud-poc.md](specs/mimic-cloud-poc.md)：SSH 反向转发 + 回环限定查询实测通过）但**未产品化**。

## 六、账号与安全现状

1. **单一共享账号**：公网 Basic Auth 只有一个 `sqtl` 账号，过门后无个人身份；所有人共享同一会话空间，与"个人材料互不可见"的目标不符。
2. `agent.log` 首行**明文记录产品启动 token**（回环 token，当前被 Basic Auth 门挡在外网之前，风险有限但属泄漏面，建议清理该行并阻止再写）。
3. 模型密钥在 `state/.credentials.yaml`（0600 明文，产品原生机制）；数据库凭据完全没有进入云服务器。
4. 浏览器本地文件工具（browser_local_list/read/write）：仅在用户浏览器侧授权 + 逐次确认后可读写用户本机文件，服务器不落盘；2026-10-29 部署但未走完仓库验收。

## 七、已验证能力（有证据链）

- **双库真实业务问答**（本地环境）：自然语言 → 正确选库/传参 → 真实聚合结果，MIMIC 144,937 人 / FAERS 1,862 报告；原始回答的口径问题与事实版结果见 [audits/AGENT-DB-BUSINESS-REPORT.md](audits/AGENT-DB-BUSINESS-REPORT.md)。
- **云→内网数据通道**：固定查询经 SSH 隧道实测往返成功（见 [specs/mimic-cloud-poc.md](specs/mimic-cloud-poc.md)）。
- **FAERS 性能事实**：现行检索式单次全量预检约 117 秒可完成；慢因与等价改写证据见 [audits/FAERS-READONLY-DIAG.md](audits/FAERS-READONLY-DIAG.md) 与 [audits/FAERS-SQL-PLAN-COMPARE.md](audits/FAERS-SQL-PLAN-COMPARE.md)（改写未上线）。
- **公网已有真实使用痕迹**：`https.err.log` 记录外部 IP 经认证访问 `/api/remote.mux`（websocket），其间 agent 服务重启窗口产生过 502。

## 八、当前卡点（交接必读，按优先级）

1. ~~云端数据库断供~~ **已于 2026-10-29 补上**：常驻 SSH 反向隧道上线（[launch/cloud-tunnel/README.md](launch/cloud-tunnel/README.md)），云端实测 MIMIC 可查；代价是管理员机需保持开机在线，FAERS 慢查询（约 2 分钟）依旧
2. **无个人账号体系**：共享 Basic Auth，会话/材料不隔离；换按人凭据前不宜扩大用户面。
3. **部署不可重建**：部署脚本只在服务器；本地 375 条脏改 + 24 个未归属文件使发布来源不唯一。
4. **运维缺口**：`state/` 无备份；日志无轮转；agent.log 含明文 token；MemoryMax=900M 下两人并发 FAERS 查询（单次即 117s）大概率触顶。
5. **待确认**：ACME shortlived 证书在仅监听 8443 的机器上如何完成验证/续期（80/443 未监听）——若依赖防火墙临时放行，续期窗口需排入日历；8888/4273 端口归属未核实。

## 九、常用运维

```bash
# 状态与重启（云服务器，admin 可直接执行）
systemctl status sqtl-agent.service sqtl-https.service
sudo systemctl restart sqtl-agent.service    # 网关有 Requires=agent，会连带重启
tail -n 50 /home/admin/sqtl/logs/agent.log /home/admin/sqtl/logs/https.err.log

# 端口健康
ss -ltn | grep -E '3180|8443'
curl -sk -o /dev/null -w '%{http_code}\n' https://127.0.0.1:8443/   # 预期 401
```

发布更新（**建议流程，尚未脚本化**）：本地构建安装树 → 上传 `releases/<新日期>/` → 修改 `sqtl-agent.service` 的 ExecStart 指向新目录 → `systemctl daemon-reload && systemctl restart sqtl-agent`；旧目录保留作回滚。内网 3180 的看门狗/发布手册见 [launch/README.md](launch/README.md)，与云端相互独立。

## 十、交接后建议处理顺序

1. 常驻数据隧道 + `service.env` 补 DB 键（先恢复业务能力）
2. 部署脚本归档进仓库、清理 375 条脏改与 24 个未归属文件（恢复可重建）
3. Basic Auth 换个人凭据（恢复隔离）
4. 日志轮转 + 清 token 明文 + `state/` 备份 + 确认证书续期路径（消除运维隐患）

## 附：未验证清单

云端各业务模块逐个实测；8443 防火墙与证书续期；8888/4273 归属；云端真实模型会话端到端；多用户并发资源表现；browser-files 模块的仓库级验收。
