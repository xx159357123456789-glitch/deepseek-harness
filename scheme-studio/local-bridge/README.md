# 本机桥 · B 路线

客户机上的本机桥接服务：只读列出白名单目录，按客户逐次允许读取文件正文。
零依赖、单文件服务，只绑定 `127.0.0.1`，不对外网开放。

## 启动

```powershell
# 必须指定白名单根目录；缺 --dir 会拒绝启动
powershell -ExecutionPolicy Bypass -File start-bridge.ps1 -Dir "D:\客户资料\2026 基金申报"

# 等价直启
node bridge.mjs --dir "D:\客户资料\2026 基金申报" --port 3181
```

默认端口 `3181`，可用 `--port` 或环境变量 `PORT` 覆盖（`PORT=0` 由系统分配空闲端口，测试用）。

## 接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/bridge/status` | `{ok, version, root, files, maxReadBytes, maxEntries, maxDepth}` |
| GET | `/bridge/list` | 目录树 + 扁平清单；≤3 层、≤500 条；只含 `name/path/kind/size` |
| POST | `/bridge/read` | 入参 `{path}`；只读；返回 `text/content/readChars/totalChars/truncated` |

`/bridge/list` 同时返回：
- `tree`：嵌套树（供后续扩展）；
- `items`：扁平数组 `{path, name, kind:'dir'|'file', size}`（方案答疑页用）。

## 安全边界

- **只绑定 127.0.0.1**，不接受外部连接。
- **白名单根前缀校验**：`path.resolve` 后必须仍在根内；`../`、绝对路径、盘符路径、UNC 路径一律 403。
- **符号链接**：解析真实路径后再校验；指向根外一律 403；目录遍历跳过符号链接。
- **CORS**：默认只放行 `http://127.0.0.1:8143`、`http://localhost:8143`、`http://192.168.90.77:8143`；
  生产方案台域名用环境变量 `BRIDGE_ALLOWED_ORIGINS=https://你的域名` 追加（逗号分隔）。
- **日志**：只记请求方法、路径、状态码、耗时；不记文件内容。

## 读取口径

- 单文件正文上限 **200 KB（204,800 字节）**，按 UTF-8 编码后的正文字节数计算。
- 支持：纯文本扩展名（`.txt/.md/.csv/.json/.log/.xml/...`）与 `.docx`（零依赖解析 zip 提取 `word/document.xml` 正文）。
- `.pdf`、图片等二进制格式返回 415，明确提示「暂不支持读取该格式正文」。
- 超过 200 KB：截断到不超过 200 KB 的完整字符边界，返回 `readChars / totalChars` 与 `truncated:true`。
- 源文件 >32 MB：413。

## 测试

```powershell
cd D:\sqtl
node --test scheme-studio/local-bridge/bridge.spec.mjs   # 验收四例：越界 / 超 200KB / >500 条 / 无 --dir
node --test scheme-studio/local-bridge/bridge.test.mjs   # 扩展：status、CORS、3 层、docx、415 等
```

## 方案答疑接入

- `qa.js` 顶部显示「本机目录」徽标：探测 `/bridge/status`；连不上灰标「未连接，点击重试」并隐藏选目录按钮。
- 连接后点「选择工作目录」：列出白名单根下的目录；点行选中 → 点「使用此目录」单一确认。
- 选中后显示边界路径、只读、边界内文件数；目录树只显示名称、大小、类型，不读内容。
- 点文件生成「请求读取」卡；允许后才 `POST /bridge/read`，正文作为补充材料走既有 `/api/qa/upload` 进入当前版上下文。
- 越界请求（手填 `../`）返回 403，卡片转红显示「越界，已拒绝」；超 200 KB 显示「已截断」与已读/总字符数。

## 目录

```
local-bridge/
  bridge.mjs        本机桥服务（单文件、零依赖）
  bridge.spec.mjs   验收四例
  bridge.test.mjs   扩展测试
  start-bridge.ps1  Windows 启动脚本
  work/demo-root/   演示用虚构工作目录（不含真实数据）
  work/shots/       六状态验收截图
```
