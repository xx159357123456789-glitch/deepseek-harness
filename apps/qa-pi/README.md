# SQTL Pi

答疑和工作台共用 pi.mjs 的 drivePi，基于候选 9c5f9be0eb318784f744f7cc6fcc9d60dc04b3e5。使用 Node 24.14 或更高版本、npm、Windows py -3.11 或 Linux python3。Pi 使用独立的 npm 锁文件，主仓 pnpm 安装不改动其依赖。

## 构建与复核

从仓库根目录执行以下命令。集成验证还依赖主仓的 Playwright 和 Chromium。

```powershell
npm ci --prefix apps/qa-pi --workspaces=false --no-audit --no-fund
Push-Location apps/qa-pi
node build.mjs
node --test
Pop-Location
node .agents/skills/verify-qa-bot/run.mjs
```

主站配置见 [方案台](../../scheme-studio/README.md#pi-答疑与工作台)。集成模式使用主站监听端口，忽略工作台配置的 port，无需 TEAM_PORT。下方独立启动示例中的 open 模式仅限单账号隔离回环，主站拒绝该模式。

host.test.mjs 启动两个产物进程，使用合成配置、回环模型 HTTP SSE 和临时双帧 zstd。pi.test.mjs 通过原 HTTP 处理器、Python 资产进程和 Pi 运行，身份、设备中继、Hindsight 传输和飞书为替身。tools.test.mjs 为原授权测试。taolu.test.mjs 检查包依赖、业务工具、分页方向、技能和草稿。均无真实模型、真实数据库或云端浏览器验证。

## 启动

工作台运行 `node dist/taolu/index.js <隔离配置.json>`，默认 127.0.0.1:3180，测试 port 为 0。配置由操作者管理，禁止提交真实凭据。以下仅给出字段示例，模型和端口需对应授权的原传输。多账号由各自 Bearer 令牌的 SHA256 十六进制 digest 区分，网页通过 POST /login 换取签名 Cookie，303 跳回工作台。保留 root 下的 .auth 以便重启后恢复有效登录。cookieSeconds 默认 86400。POST /logout、换号或过期会撤销旧票并关闭对应连接。

`"browserAuth": "open"` 只允许一个账号，默认仅用于无 publicOrigin 的独立回环根页面。挂载到主站或设置 publicOrigin 时还须显式配置 `"gatewayAuth": true`。仅当网关对全部工作台路径（含会话 API 和 WebSocket）执行 IP 白名单和身份认证、剥离 Authorization 且上游仅监听回环地址时才能启用。所有获准访问者共享该账号的历史和工具权限。GET /login 以 303 跳回工作台，登录和退出由网关管理。代理须保留 Host、Origin 和 Sec-Fetch-Site，POST 和 WebSocket 必须携带匹配的 Origin。

```json
{
  "root": "./isolated-data",
  "browserAuth": "open",
  "port": 3180,
  "accounts": [{"id":"isolated","tools":["read","taolu_literature_decompose_topic","taolu_literature_expand_plan"],"history":{},"skills":{}}],
  "systemPrompt":"SQTL",
  "apiKey":"fixture",
  "model":{"id":"fixture","name":"Fixture","provider":"fixture","api":"openai-completions","baseUrl":"http://127.0.0.1:19000/v1","input":["text"],"reasoning":false,"cost":{"input":0,"output":0,"cacheRead":0,"cacheWrite":0},"contextWindow":32000,"maxTokens":1024}
}
```

模型只走所配的 OpenAI 兼容 chat completions。每个账号的 history 映射会话 ID 到已授权的只读 .jsonl.zstd 副本，支持 0 和 3 号头、连续 seq 和至多 64 MiB 解压结果。附件可在该账号 attachments 下按会话 ID、附件 ID 映射到该账号 attachmentRoot 下的隔离文件。旧 SHA256 标识按原始字节核对，新 UUID 引用需要 sha256 或可信的账号 attachmentHashes[会话][标识]。新日志只追加至 root 下账号哈希目录。上传上限 8 MiB，read 只读本会话已引用的 UTF-8 文本，至多 1 MiB。skills 是技能名到授权文件绝对路径的映射。/modules 按原模块表限制技能。未实现旧日志所有事件的投影、跨版本迁移、完整图像解码、持久队列或完整控制流。禁止指向在线库。

答疑运行 `node dist/formal/module/backend/start.mjs`。沿用 TEAM_PORT、TEAM_EMPLOYEE_ROLES_FILE、TEAM_EXPECTED_ORIGIN、TEAM_FEISHU_APP_SECRET、TEAM_FEISHU_TENANT_KEY、TEAM_FEISHU_CALLBACK_URL、TEAM_FEISHU_GROUP_ID、TEAM_STORE_PATH、TEAM_RUNTIME_PYTHON、TEAM_ENGINE_DATA_DIR、TEAM_ENGINE_TOOLS、TEAM_HINDSIGHT_BASE_URL。目录及文件使用绝对路径，Hindsight 为 http://127.0.0.1:18889。角色、支持技能、记忆读取器、检索工具默认来自 dist/assets。知识库授权还需 TEAM_KB_PATH。PubMed 默认直连，可通过 HTTPS_PROXY 或 https_proxy 指定 HTTP 或 HTTPS 代理。沿用原设备签名配置。/hermes-qa/ 仅为既有 URL。登录重定向后的实际飞书及设备授权未验证。

飞书群检索覆盖近 31 天，每页 50 条，读完 50 页仍有下一页时返回 GROUP_QUERY_LIMIT。检索范围包括文本、富文本标题与可见文字、文件名。中文连续汉字按相邻两字匹配，任一词命中即计数，每条消息只计一次。普通检索只返回数量。`latest:3` 按时间倒序读取最近三条可展示消息，正文只送当前页面临时卡片，不进入模型请求或 store.json。

答疑引擎接受纯 JSON 和 Markdown 代码块中的 JSON 提案。每次模型回复最多包含三个工具调用。因长度限制截断时保留已有文本，丢弃工具调用。

## 工具与限制

以云端 shouqian 为准，账号 tools 明确列出权限。未接入的名称会阻断启动。gateway 为原有业务网关地址，assets 为已审批本地数据位置，按工具选择一个来源，失败不切换。禁止把 gateway 指向旧 Agent。以下是源码接入范围，真实数据均未验。

|预设能力|候选条件和缺口|
|---|---|
|GBD|taolu_gbd_feasibility 使用 assets.dataPath 和 pubmed=true，或网关|
|文献|拆题与扩展本地可用，执行查询需 assets.pubmed=true|
|QA|qa_answer 使用本地 assets.qaServiceRoot 或网关，qa_triage、qa_phenotype_source、qa_knowledge 仅支持该独立业务服务。未打包该服务，未接入 QA 文件路径参数|
|网络药理|assets.dataRoot 或网关|
|GEO 样本、数据集|分别用 assets.ncbiEmail、assets.libraryPath 或网关|
|MIMIC|assets.icdCodesPath、sqlTemplateDir 和原 MIMIC_PG 配置，或网关|
|FAERS|assets.faers=true 和原 FAERS_PG 配置，或网关|
|MR、队列|assets.catalogDir、dataDir 或网关|
|研究报告|原 reportSchema 校验，未接旧卡片|
|模块、技能|模块选择和账号指定技能，未读取全局或随包技能根|
|方案草稿|assets.templates 的 id、curlyVars、userMarkers 校验后记录草稿，未联动原设计页|
|科学包|taolu_science_export、taolu_science_import 本地导入导出|
|代码执行|云端存在 taolu-code-exec，本候选未接入，未赋予 shell 权限|
|通用工具|会话文本 read 已接入。目录检索、图像、目标、计划、压缩、询问、待办、Web 检索与展示等原宿主功能未完整接入|

工作台按 /api/session/{list,create,prompt,page,cancel} 的 client-request 和 server-response 信封、/api/session/uploadFileBinary 和 /api/remote.mux 的 session/follow 工作。尚缺原页面的其他 Remote、事件流和布局。session/page 默认每页 50 条，仅按追加的用户和助手消息计数。页首扩展至最早关联源事件，系统消息和工具结果随页返回。

## 发布和回退

本轮不部署。另获授权后先停止写入，离线冻结两端版本、实际配置、账号映射、会话、附件、角色、知识技能及 Hindsight 同期快照，核对哈希和权限。只在新卷验证复制数据，按账号逐项复核后才可单次切换。禁止双写或运行时回落。回退先停候选，封存候选新增数据，恢复旧版本和同期快照，核对重开与权限。新增内容另行受控核对，不覆盖原件。

## 队列与工具权限

工作台支持会话内存队列，停止会取消当前轮，已展示的回复前缀记为 interrupted，排队消息按先进先出顺序继续执行。/compact 后跟用户提供的摘要，/goal 设置会话目标，/plan 开启只读计划，/plan off 退出。用户确认后可提交计划或变更目标，未实现自动续轮。按账号 tools 显式授予 get_goal、create_goal、update_goal、exit_plan_mode、ask_user_question、todo_write、grep、present。grep 和 present 只访问本会话引用的文本附件。无独立隔离执行服务，禁止授予 taolu_code_run。页面协议只在受限回环服务验证，未获准接入线上站点。
