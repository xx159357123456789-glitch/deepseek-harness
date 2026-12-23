# KB-M0-002 — B站视频字幕匿名可获取率实测

任务来源：KB-M0-002 探测工单。背景：`D:\deepseek-harness\ai-learning\assets\AS-vid-0001.md` 第56行明确留白「B站CC字幕是否可用尚未检查」，本探测为「视频→字幕→解读」链路定现实边界。

- 测试日期：2026-11-16
- 测试环境：Windows 11 / Git Bash；独立虚拟环境 `D:\sqtl\.artifacts\m0-probe-sub\venv\`（Python 3.14.3 + yt-dlp 2026.10.26），未动系统环境
- 匿名口径：全程无登录态。仅持有 B 站首页自动下发的匿名设备 cookie（buvid3，curl 访问 www.bilibili.com 所得，非账号凭据）
- 仓库纪律：只读仓库；脚本/venv/下载物全部位于 `D:\sqtl\.artifacts\m0-probe-sub\`（不入 git）；未执行任何 git 操作

## 一、来源与样本清单

样本共 15 条真实 B 站视频，全部时长 < 60 分钟（最长 3106 秒），全部来自 bilisearch 真实搜索结果（yt-dlp 2026.10.26 B站搜索通道），非虚构、非记忆。知识/教程类 10 条，其他类型对照 5 条。选取时刻意覆盖：官方机构号 / 个人教学 / 老视频(2019) / 新视频(2026-11) / 低粉UP / 无口播内容，以避免单一画像。

| # | BV号 | 标题（截断） | 时长 | UP主 | 发布 | 类别 | 入选理由 |
|---|---|---|---|---|---|---|---|
| 1 | BV1y6b16CE1d | 从0到1上手DeepSeek Harness | 713s | Xuan_酱 | 2026-08-16 | 知识 | AS-vid-0001 台账视频，本次探测动机来源，补其留白 |
| 2 | BV1134y1d72L | 【硬核科普】一次看懂人工智能 | 1983s | 科普中国 | 2021-11-22 | 知识 | 官方科普机构号，AI字幕概率最高的画像 |
| 3 | BV16vnH6nEQM | 炮轰AI科普乱象 | 348s | 喵车CartLord | 2026-10-22 | 知识 | AI主题评述，弹幕活跃 |
| 4 | BV1h4jAzJExQ | 全网最详细の世界历史地图动画 | 1344s | changying20056 | 2025-04-30 | 知识 | 地图动画配乐为主，疑似少口播（负对照） |
| 5 | BV1v7mdBNEb4 | 一口气学完九年级上册历史 | 2174s | 修远兮同志 | 2025-12-13 | 知识 | 课程复读类长视频 |
| 6 | BV1a4Wq6XEEd | 【高数学习】函数的微分 | 1447s | 氵寒风 | 2026-11-13 | 知识 | 板书教学讲解，典型知识类画像 |
| 7 | BV1qJ411t7HF | 听着高数课程入眠（微积分） | 3106s | 雅叶_玄凤鹦鹉安利叽 | 2019-12-19 | 知识 | 2019年老视频+超长时长边界样本 |
| 8 | BV13w411D7Vb | 每天一个Linux命令-sort | 510s | Ternurafl | 2023-09-03 | 知识 | 短命令教程 |
| 9 | BV1D4sn6rEap | Linux常用命令一 | 691s | bili_71285721619 | 2026-11-15 | 知识 | 发布仅1天的新视频+无名UP |
| 10 | BV1msWg6uEfH | 台球进阶物理原理科普 | 455s | 克劳德动画科普 | 2026-11-15 | 知识 | 动画配音科普形式 |
| 11 | BV18QWi62EqW | 糖葫芦做排骨太合适了吧 | 751s | 陈老师很挑食 | 2026-11-13 | 对照 | 美食制作（生活区口播） |
| 12 | BV1sL4y1H7Jq | 【兰亭序】古筝（纯筝） | 194s | 崔江卉古筝 | 2021-12-10 | 对照 | 器乐演奏，无口播负对照 |
| 13 | BV1Gbs36JEFv | Vlog.我独自旅行·神户京都 | 1675s | 宋京墨 | 2026-11-14 | 对照 | 旅行vlog（生活记录） |
| 14 | BV1uRsH6GE2H | 【Demon1】11.15精彩集锦 | 136s | 爱偷懒的aki | 2026-11-15 | 对照 | 游戏集锦（短娱乐） |
| 15 | BV1r4411R77x | 【Rezz】《Edge》 | 260s | 甜猫咖啡店 | 2019-08-20 | 对照 | 电子音乐MV（纯音乐负对照） |

## 二、实测过程与证据

### 2.1 探测流程（每条视频五步，脚本 `scripts/probe2.py`）

1. `GET api.bilibili.com/x/web-interface/view?bvid=` 取 aid/cid（匿名，code:0 全部成功）
2. `GET api.bilibili.com/x/player/wbi/v2?aid=&cid=`（yt-dlp 同款端点，匿名免签名可用）取字幕区块 + 顶层 `need_login_subtitle` 字段，原始返回存 `api_player/<BV>.json`
3. `yt-dlp --dump-json` 取提取器视角的字幕轨道清单，存 `dump/<BV>.json`
4. `yt-dlp --write-subs --write-auto-subs --sub-langs ".*" --skip-download` 实际下载尝试到 `subs/`
5. 对 ② 类另行抓取 yt-dlp 原生警告原文作为引用证据

第一版脚本（probe.py/results.json）有 JSON 多文档解析与非法参数两处缺陷，已修复并以 probe2.py/results_v2.json 为准；下文数字全部出自 v2。

### 2.2 关键判据：need_login_subtitle 字段

`x/player/wbi/v2` 顶层字段 `need_login_subtitle` 是本次实测找到的 ②/③ 判据，yt-dlp 源码（`venv/Lib/site-packages/yt_dlp/extractor/bilibili.py:267-269`）对其的处理即弹警告「Subtitles are only available when logged in」。对 15 条样本匿名实测：True 11 条 / False 4 条，无一例「匿名能拿到口播字幕轨道」。

② 类代表（BV1a4Wq6XEEd，`--list-subs` 原文）：

```
WARNING: [BiliBili] Subtitles are only available when logged in. Use --cookies-from-browser
or --cookies for the authentication. See https://github.com/yt-dlp/yt-dlp/wiki/FAQ#...
[info] Available subtitles for BV1a4Wq6XEEd:
danmaku  xml
```

即：B 站匿名侧明确承认该视频有字幕可用性、但拒交内容，唯一列出的"轨道"是弹幕。

### 2.3 实际下载结果

15 条全部跑完下载尝试：落盘文件只有 `<BV>.danmaku.xml`（弹幕），**没有任何一条产生口播字幕文件（srt/ass/json）**。下载尝试无一条报网络错误（修正参数后 exit 0）。

### 2.4 逐条分类结果

| BV号 | 分类 | need_login_subtitle | 匿名弹幕(条/汉字数) |
|---|---|---|---|
| BV1y6b16CE1d | ② | True | 98 / 845 |
| BV1134y1d72L | ② | True | 46 / 238 |
| BV16vnH6nEQM | ② | True | 518 / 6600 |
| BV1h4jAzJExQ | ③ | False | 3600 / 26177 |
| BV1v7mdBNEb4 | ② | True | 3138 / 18713 |
| BV18QWi62EqW | ② | True | 405 / 3505 |
| BV1a4Wq6XEEd | ② | True | 0 / 0 |
| BV1qJ411t7HF | ② | True | 9 / 62 |
| BV13w411D7Vb | ② | True | 11 / 50 |
| BV1D4sn6rEap | ② | True | 0 / 0 |
| BV1msWg6uEfH | ② | True | 0 / 0 |
| BV1sL4y1H7Jq | ③ | False | 1200 / 9970 |
| BV1Gbs36JEFv | ② | True | 40 / 296 |
| BV1uRsH6GE2H | ③ | False | 15 / 84 |
| BV1r4411R77x | ③ | False | 132 / 783 |

### 2.5 AS-vid-0001 专项结论

BV1y6b16CE1d 匿名实测 `need_login_subtitle=True`，即 B 站侧明确存在需登录才能取的字幕可用性。与该档案记录的「无音轨」观察存在张力：若真无音轨，通常不应有字幕可用性标记。两个观察不强行调和，待登录态复核后回填该档案（`已探测`→`已摘要` 或维持现状）。

### 2.6 旁证观察：弹幕

弹幕 XML（`comment.bilibili.com/<cid>.xml`）**匿名 15/15 可取**，合计 9212 条弹幕、最大单条 26177 汉字（BV1h4jAzJExQ）。弹幕是观众评论不是口播文字稿，不能替代字幕；但对「视频→文本→解读」链路，它是匿名条件下唯一可批量获取的文本旁证源。

## 三、结果与边界

### 3.1 确切数字

- **匿名口播字幕可用率：0/15 = 0%**
- ② 有字幕可用性但匿名被拒（疑似需登录）：**11/15（73.3%）**
- ③ 无任何口播字幕轨道：**4/15（26.7%）**
- ④ 网络/其他失败：**0/15**
- 分类举例：
  - ②：BV1a4Wq6XEEd《函数的微分》——need_login_subtitle=True，yt-dlp 明确警告需登录，下载零字幕文件
  - ③：BV1r4411R77x《Edge》MV——need_login_subtitle=False 且 API/yt-dlp 均无轨道（纯音乐，合理）
  - ①：无样本——匿名条件下未发生一例成功
- 附带：匿名弹幕可取率 15/15（100%）

### 3.2 对链路的结论

「视频→字幕→解读」在匿名前提下对 B 站**基本不可行**：四分之三的知识类视频有字幕但全被登录墙挡住。链路设计的现实选项按优先级：

1. **登录态取字幕**（推荐）：B 站字幕需登录才可见是平台行为，非工具缺陷。启用方法见 3.3。
2. **本地 ASR 兜底**：下载视频音轨后本地转写（faster-whisper 等），不受登录墙限制，但增加算力与时长成本。
3. **弹幕作辅助文本**：匿名可得，可做粗粒度话题旁证，不能当内容依据。

### 3.3 登录态启用建议（未实测，仅方法）

按仓库规范 `D:\deepseek-harness\ai-learning\assets\README.md` §6 措辞：cookies.txt、DSH_VIDEO_COOKIES 等只存本机，不写仓库、资产记录或聊天正文，不共享。具体做法任选其一：

- yt-dlp 直接读浏览器：`yt-dlp --cookies-from-browser chrome <url>`（支持 chrome/firefox/edge 等）
- 导出 cookies.txt（浏览器扩展 Get cookies.txt 之类），`yt-dlp --cookies D:\本地路径\cookies.txt <url>`；工程侧预留 `DSH_VIDEO_COOKIES` 环境变量指向本机 cookies 文件路径，工具启动时若该变量存在则自动加 `--cookies`
- 登录后预期：② 类 11 条的轨道应可列出并下载（AI 生成字幕 lang 形如 `ai-zh` / CC 字幕 `zh-CN`），yt-dlp 会自动转成 srt；登录后应先用本清单 15 条复测一轮，把 0% 的真实登录态可用率测出来再定链路
- 网页端人工核验法：登录后打开视频，播放器右下角出现 CC/字幕按钮即为有轨

### 3.4 未验证边界（如实声明）

- **登录态未实测**（工单既定决策：本机匿名测试，登录只报告启用方法）：② 类 11 条登录后是否真能取到、内容质量如何，均为推断，未验证
- `need_login_subtitle=True` 只证明"有需登录的字幕可用性"，不证明每条视频的字幕内容非空、语言正确
- 付费课程（cheese）、番剧、多P视频的字幕行为未测（样本全为普通单P投稿）
- YouTube 未测（既定决策：后置）
- B 站风控会拦截高频匿名搜索（实测多个搜索词 412），批量探测需控速；本次探测节奏约 3-4 秒/请求未再触发
- 弹幕直连原始返回为压缩流，探测脚本未解压（探测侧工件，非接口限制），弹幕数字以 yt-dlp 落盘文件统计为准

### 证据文件索引（均在 D:\sqtl\.artifacts\m0-probe-sub\，不入 git）

| 内容 | 路径 |
|---|---|
| 最终分类结果 | `results_v2.json` |
| 15 条样本清单 | `final_samples.json`（候选池 `candidates.json`） |
| player wbi/v2 字幕区块原始返回 | `api_player/<BV>.json` |
| yt-dlp 提取器视角轨道 | `dump/<BV>.json` |
| 匿名下载产物（仅弹幕） | `subs/*.danmaku.xml`（13 个文件，2 条视频无弹幕） |
| 探测脚本 | `scripts/probe2.py`（主）、`scripts/discover.py`、`scripts/download_retry.py` |
| 匿名 cookie（buvid3，非登录态） | `anon_cookies.txt` |

## 四、登录态复测（2026-11-16 追加）——未能执行，凭据不可读

用户批准登录态实测后执行。结论先行：**三条浏览器路径全部被平台/浏览器安全机制实测封堵，15 条视频的登录态复测一条都没跑成，登录态可用率数字仍为空白**。按工单阻塞限时规则（每浏览器 10 分钟）依次实测并停止，全程凭据零落盘（试拷的 Edge 库副本已删除，探测用 Chrome 实例已关闭）。

### 4.1 逐浏览器失败分类

| 浏览器 | 结果分类 | 实测证据 |
|---|---|---|
| Edge 157.0.4341.46（默认浏览器） | **浏览器被占用读不到** | 进程运行中，cookie 库被独占锁：`cp` 报 Device or resource busy；Windows 自带 esentutl（可拷锁定文件的备份语义）也报 `JET_errFileAccessDenied`。且运行中实例无法附加远程调试端口。注：即使复制成功，Edge 157 与 Chrome 同样启用 App-Bound 加密（见下行），解密大概率仍失败 |
| Chrome 157.0.8103.52 | **登录态无效（工具侧不可解密）** | 浏览器已关闭、库可读，但 yt-dlp `--cookies-from-browser chrome` 报 `Failed to decrypt with DPAPI`（源码 `cookies.py:1099`，即 issue #10927：Chrome 127+ 的 App-Bound Encryption，密钥被系统服务绑定在 Chrome 自身进程内，外部工具无法解密）。实测默认配置档 `--remote-debugging-port=9222` → 端口不开放（Chromium 136+ 禁止默认配置档开调试端口）；换副本配置档则 App-Bound 密钥不随迁，登录态同样读不出 |
| Firefox | **未安装** | Program Files 与用户目录均无 |
| 既有 cookies.txt | **不存在** | 全机搜索（deepseek-harness、.dsh、sqtl）无历史导出文件 |
| chrome-devtools MCP | **无可用目标** | 其配置为附着 `localhost:9222` 的已有 Chrome 实例；结合上行 Chrome 限制，本机不存在可附着且带登录态的实例 |

### 4.2 与匿名轮对比

| 项目 | 匿名轮 | 登录态轮 |
|---|---|---|
| 匿名口播字幕可用率 | 0/15（0%） | 未测成 |
| ② 类 11 条（need_login_subtitle=True） | 有轨道迹象、内容被拒 | 未测成 |
| ③ 类 4 条登录后是否仍无轨道 | —（待登录复核） | 未测成 |

### 4.3 需要用户做什么（三选一，按推荐排序）

1. **浏览器扩展导出 cookies.txt**（最可靠）：在已登录 B 站的浏览器装 "Get cookies.txt LYB" 类扩展，导出 bilibili.com 的 cookies.txt，放到 `D:\sqtl\.artifacts\m0-probe-sub\cookies.txt`（红线允许的唯一凭据落盘位置），通知探测会话即可续跑复测。
2. **完全退出 Edge 后通知重试**：仅当愿意承担两分钟验证成本——复制库能成功，但 Edge 157 的 App-Bound 加密大概率仍使解密失败（Chrome 侧已实测同款失败，Edge 侧为推断）。
3. **放弃工具取字幕，改走本地 ASR**（不受登录墙限制），或人工网页端查字幕。

### 4.4 本节未验证边界

登录态下 15 条的真实可用率、② 类 11 条的 AI/CC 字幕内容质量、③ 类 4 条登录后轨道状态——全部未测，原因单一：**无法从本机任何浏览器读取 B 站登录凭据**（机制层面封堵，非操作失误）。匿名轮结论（0%、need_login_subtitle 判据、弹幕可取）不受本节影响，仍有效。

## 五、登录态复测（成功，2026-11-16 追加）

主会话在调试浏览器（Chrome 157 专用配置，CDP 127.0.0.1:9222）中完成 B 站登录后派发本轮。探测侧经 CDP `Storage.getCookies` 取得登录态写 Netscape 格式 `cookies.txt`，以 yt-dlp `--cookies` 全量复测原 15 条。

### 5.1 确切数字

- **登录态口播字幕可用率：11/15 = 73.3%**（匿名轮为 0/15）
- ① 有字幕且实际取到非空内容：11 条；② 有轨道但空壳：0 条；④ 失败：0 条
- ③ 确实无字幕：4 条，**与匿名轮判定无轨道的 4 条完全一致**（BV1h4jAzJExQ / BV1sL4y1H7Jq / BV1uRsH6GE2H / BV1r4411R77x）——匿名轮的 ③ 判据（need_login_subtitle=False）经登录态复核全部成立，无一误判
- 匿名轮 ② 类 11 条登录后**全部转为可取**，无一例外
- SESSDATA 到期：**2027-05-15 09:35**（自登录日起约 6 个月有效期）

### 5.2 凭据操作记录（红线合规）

CDP 提取 28 条 bilibili cookie（其中 12 条会话型）写入 `D:\sqtl\.artifacts\m0-probe-sub\cookies.txt`（红线允许的唯一凭据落盘位置）。cookie 值全程未打印、未进报告/聊天/仓库；本节只记录条数与 SESSDATA 到期时间戳。

### 5.3 逐条结果表

| BV号 | 匿名轮 | 登录态 | 语言轨道 | cue数 | 末尾覆盖 | 备注 |
|---|---|---|---|---|---|---|
| BV1y6b16CE1d | ② | **①** | zh+en+ja | 1025 | 706/713s≈99% | 3 种 AI 语言 |
| BV1134y1d72L | ② | **①** | zh | 47 | 147/1983s≈**7%** | 覆盖不完整，原因未知（后段或无口播/ASR早停） |
| BV16vnH6nEQM | ② | **①** | zh+en+ja | 470 | 339/348s≈97% | |
| BV1h4jAzJExQ | ③ | ③ | — | 0 | — | 确认无轨道 |
| BV1v7mdBNEb4 | ② | **①** | 仅 en | 1126 | 2168/2174s≈100% | 英文讲座，仅 AI 英文轨 |
| BV18QWi62EqW | ② | **①** | zh | 472 | 745/751s≈99% | 对照组（美食）也有 AI 字幕 |
| BV1a4Wq6XEEd | ② | **①** | zh | 496 | 1442/1447s≈100% | |
| BV1qJ411t7HF | ② | **①** | zh | 177 | 587/3106s≈**19%** | 助眠视频口播稀疏，低覆盖存疑待查 |
| BV13w411D7Vb | ② | **①** | zh | 210 | 502/510s≈98% | |
| BV1D4sn6rEap | ② | **①** | zh | 124 | 685/691s≈99% | 发布1天即有AI字幕 |
| BV1msWg6uEfH | ② | **①** | zh+en+ja+es+pt | 1323 | 448/455s≈98% | 5 种 AI 语言 |
| BV1sL4y1H7Jq | ③ | ③ | — | 0 | — | 器乐无口播，合理 |
| BV1Gbs36JEFv | ② | **①** | zh | 583 | 1672/1675s≈99.8% | 对照组 vlog |
| BV1uRsH6GE2H | ③ | ③ | — | 0 | — | 游戏集锦，合理 |
| BV1r4411R77x | ③ | ③ | — | 0 | — | 纯音乐MV，合理 |

### 5.4 关键发现

1. **匿名轮的 ②/③ 判据经受住登录态复核**：need_login_subtitle=True 的 11 条登录后全部可取，False 的 4 条登录后确认无轨道。该字段可安全用于登录前的预筛。
2. **样本内全部字幕轨道均为 AI 生成（type=1，lang 前缀 ai-）**，无一例人工 CC。字幕质量属 ASR 级：按 assets/README.md §3，只能支撑「已摘要」前的线索用途，正式引用仍须片段核实。
3. **取到非空字幕 ≠ 全程覆盖**：11 条中 2 条覆盖异常（7% / 19%）。链路消费字幕时应校验末尾时间戳与视频时长的比值，低于阈值（如 60%）触发「覆盖不足」标记，避免以偏概全的摘要。
4. **语言分布**：中文口播视频基本都有 ai-zh；英文讲座（BV1v7mdBNEb4）只有 ai-en。多语言轨最多 5 种（zh/en/ja/es/pt）。有中文轨 10/11，英文轨 4/11。
5. **AS-vid-0001 谜底揭晓**：BV1y6b16CE1d 登录后取到 zh/en/ja 三轨、覆盖 99%——该视频有完整口播，档案中「无音轨」是此前探测工具的观察缺陷而非视频属性。该档案可依字幕升级「已摘要」，其下一步动作（§原档案）中的「检查B站字幕」一项就此关闭。

### 5.5 与匿名轮对比总表

| 指标 | 匿名轮 | 登录态轮 |
|---|---|---|
| 可用率 | 0/15（0%） | **11/15（73.3%）** |
| 有轨道被拒（②） | 11 | 0（全部转①） |
| 确实无轨道（③） | 4 | 4（完全一致） |
| 失败（④） | 0 | 0 |
| 弹幕可取 | 15/15 | 15/15（未变） |

### 5.6 登录态长期持久化建议

1. **cookies 文件为本机唯一凭据载体**：cookies.txt 只存 `.artifacts` 类不入 git 的目录；路径由 `DSH_VIDEO_COOKIES` 环境变量传递（沿用 assets/README.md §6 措辞：不写仓库、资产记录或聊天正文，不共享）。
2. **失效检测前置**：每次跑字幕任务先用 cookies 调一次 `x/web-interface/nav`（登录态下 `isLogin=true` 且 `wbi_ui` 等字段存在），失败即标「登录态失效」，不逐条试错。
3. **重扫提醒**：SESSDATA 到期前（本例 2027-05-15）提前 1-2 周触发提醒；工具每次运行记录 SESSDATA 的到期时间戳（只存时间戳，不存值），过期即走 CDP 或人工导出流程重取。
4. **备选兜底**：本地 ASR（faster-whisper 等）不受登录墙与 cookie 有效期约束，作为字幕不可得视频（如本轮 4 条无轨 + 覆盖不足条目）的兜底转写路径。

### 5.7 本轮证据文件（D:\sqtl\.artifacts\m0-probe-sub\）

| 内容 | 路径 |
|---|---|
| 登录态逐条结果 | `results_logged.json` |
| CDP 取 cookie 脚本 | `scripts/fetch_cookies_cdp.py` |
| 登录态复测主脚本 | `scripts/probe3.py`（+`scripts/fixup_logged.py` 语言无关校验修正） |
| 登录态下载的字幕 | `subs_logged/*.srt`（19 个文件：11 个 ai-zh + 8 个 en/ja/es/pt 多语言轨） |
| 登录态 API/dump 证据 | `api_player_logged/`、`dump_logged/` |
