# 云端 MIMIC/FAERS 常驻隧道

## 它是什么

云服务器上无法直连内网数据库（192.168.100.134）。本目录的三个文件在管理员办公机上架一条**由内网主动外连**的 SSH 反向隧道，让云端 Agent 能查 MIMIC/FAERS：

```
云端 Agent → 127.0.0.1:43181(服务器回环) ==SSH 加密隧道(本机主动外连,自动重连)==
→ 本机适配器 127.0.0.1:43182(只放行两个查询接口) → 本机产品网关 3180 → 内网数据库
```

- `adapter.mjs`：限定适配器。只放行 `/api/mimic/check` 与 `/api/faers/search`，其余一律 404（含 `/api/model-key`）；不读任何凭据。
- `start-tunnel.ps1`：拉起适配器 + 前台阻塞式 `ssh -R`，断线 5 秒后自动重连。`-Stop` 一键停止全部。
- `register-tunnel.ps1`：用 HKCU Run 键注册登录自启（无需管理员；Register-ScheduledTask/schtasks 在非交互会话会被拒绝）。`-Unregister` 撤销。

## 当前状态（2026-10-29 实测）

- 已注册 HKCU Run 自启（SqtlCloudTunnel），已在本机运行。
- 云端 `service.env` 已加 `TAOLU_PG_GATEWAY_URL=http://127.0.0.1:43181`（改动前备份于 `backups/service.env.pre-tunnel-20261029`），`sqtl-agent` 已重启生效。
- 云端实测经隧道查 MIMIC 返回 223,452（与基线一致）；`/api/model-key` 经隧道返回 404（被适配器拦截）。

## 日常运维

```powershell
# 本机重启后若未自动起来（或手动拉起）
powershell -NoProfile -ExecutionPolicy Bypass -File D:\sqtl\architect\launch\cloud-tunnel\start-tunnel.ps1

# 停止
... start-tunnel.ps1 -Stop

# 撤销/恢复开机自启
... register-tunnel.ps1 -Unregister
... register-tunnel.ps1
```

云端侧健康检查：`ssh admin@47.116.177.58 'ss -ltn sport = :43181'` 有 LISTEN 行即隧道在。

## 边界与代价

- **管理员办公机必须开机在线**：关机/断网期间，云端 MIMIC/FAERS 查询会失败（其余模块不受影响，走云端本地资产）。
- 云端同机进程（同为 admin）理论上可访问 43181 查这两个聚合接口；接口本身只出聚合计数，不返回患者级数据。
- 隧道不传输数据库凭据：凭据只存在于本机 3180 进程环境。
