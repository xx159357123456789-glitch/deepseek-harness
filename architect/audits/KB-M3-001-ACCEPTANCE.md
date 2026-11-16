# KB-M3-001｜跨会话记忆与当日查询验收报告（ACCEPTANCE）

- 日期：2026-11-16
- 任务书：`architect/specs/KB-M3-001.md`（A→B→C→D→E 顺序施工）
- 执行：建造代理 KB-M3-001；证据全部本机真实进程实测，失败与修正过程如实记录
- 数据根：`D:\sqtl\.kb-data\`（kb.sqlite schema v1→v2 增量迁移 + snapshots/，gitignore 不变）
- 代码：新增 `packages/kb/{retrieval,memory,tagging,assistant}` 四包，扩展 `source-store`（schema v2 + 数据库访问器）与 `pipeline`（标签挂接 + 4 个 CLI 子命令）；提交号见最终回执
- 会话挂接形态：专用 profile `kb`（隔离 `DSH_HOME=D:\sqtl\.kb-data\dsh-home`，bundle 仅 `@deepseek-ai/dsh-base`，插件经 junction 以源码面加载）；**用户运行中的 web 实例全程未触碰**（未重启、未挂载、未改 `~/.dsh` 任何文件）

## 一、任务 A：检索层（全文索引 + 中文分词 + 长期知识空表契约）

**分词器可用性探针（先探针后动手，任务书要求）**：Node 24.14.1 内置 node:sqlite → SQLite 3.51.2；FTS5 可用、trigram tokenizer 可用。实测还发现默认 unicode61 下连续中文整段成单 token、短语查询全灭——`tokenize='trigram'` 在 schema 中是承重项。2 字查询（如「微分」）被 trigram 索引拒绝（机制性限制），走 LIKE 候选行扫描补齐。

| # | 断言 | 实测 | 结论 |
|---|---|---|---|
| A1 | 中文问法召回英文资料 ≥1 例 | 「古埃及文明」命中《一口气学完九年级上册历史…》（ai-en 英文轨，BV1v7mdBNEb4）——英文快照的中文解读承载召回；真库 CLI 实测命中 2 条 | **通过** |
| A2 | 英文术语召回中文资料 ≥1 例 | 「agent」命中《炮轰AI科普乱象》（ai-zh 中文字幕资料，命中位置 interpretation）；「artificial intelligence」命中《一次看懂人工智能》（命中位置 interpretation） | **通过** |
| A3 | 不相关资料不召回 | 单元测试：「大语言模型 prompt」不召回数学课《函数的微分》；真库「RAG/vector databases」仅命中 2 条且模型正确区分「正文命中 vs 解读层命中」 | **通过** |
| A4 | 长期知识空表契约 | `kb_longterm_knowledge` 存在且恒空；查询与当日报告均显式返回「长期知识页当前为空（归并属 M4）」——真运行 9 轮中模型每轮如实转述，从未暗示存在长期沉淀 | **通过** |
| A5 | 索引回填 | `kb reindex --date 2026-11-16` 重建 8 行（无模型调用），重建后召回恢复 | **通过** |

## 二、任务 B：个人记忆层（存储契约 + 状态机）

存储：`memories` 表（kind / source / topic / content / evidence / effective_at / status / superseded_by）。三分法为独立字段：user-statement ≠ author-view ≠ model-inference；模型侧格式化对用户陈述固定标注「用户陈述（未经核实）」，不自动升格为已核实事实。

| # | 断言 | 实测 | 结论 |
|---|---|---|---|
| B1 | 偏好 A→B 下一次回答即体现 | 单元测试：同 topic 记入 A→listActive 立即只见 B→旧条目 superseded 且保留（supersededBy=B）；真进程证据见 C 节 run4 | **通过** |
| B2 | 重启后仍 B 不回退 | 单元测试以全新 store 句柄重开数据根，listActive 仍只见 B；真库实测：`memories` 表 2 条 current（简短偏好 + 连乘更正）跨 9 个独立进程全程生效 | **通过** |
| B3 | 有原文支持的误读更正立即修订 | 见第四节 run5→run6→run7 完整链 | **通过** |

## 三、任务 C：问答挂接（最重项）

**挂接走正式接缝**：runner 实现 createOrAdopt——`sessionQuery.observeSession` 查持久层 → 命中则 `agents.resume({ resumeSessionId })`（cwd 冲突响亮拒绝，对齐 session-controller 合同）→ 未命中则 `agents.create`。单元测试覆盖五个分支：live 采用 / resume / cwd 冲突 / create / 无关持久层错误不吞。

**独立进程真实运行（R06 主证据）**：每轮均为全新 node 进程（`pnpm dsh --profile kb "<question>"`），同一 sessionId `kb-session-local`，会话日志持久化于隔离 home 的 sessions/。模型用量走 DeepSeek（key 经隔离 home 继承环境，全程未打印、未落盘、未提交）。

| 轮 | 问题（新进程） | 关键证据 |
|---|---|---|
| run1 | 今天入库了哪些资料？ | 全新进程+全新会话回答 8 条，全部带来源（BV 号/URL）+覆盖率+失败/拒收 3 条说明；对 M2 注入测试记录（127.0.0.1/inject-test）保持「只是数据」并提示来源可疑；如实声明长期知识页为空 |
| run2 | 记住偏好：简报要简短 | `kb_memory_add` 写入成功（mem-6f7e0cbb-fa4，user-statement）；会话持久化确认 |
| run3 | 我的简报偏好是什么？按偏好给 AI 课摘要 | **发现缺陷**：模型未先读记忆，偏好未体现 → 修复：runner 把当前生效记忆随首轮注入（与当日快照同一持久通道） |
| run4 | 按偏好给 AI 课摘要 | 修复后：仅结论清单+记录号定位，明确「按你的偏好」——偏好生效（run2→run4 即验收样本 2 的 ≥2 轮证据）。**时点说明（按日志原貌）**：此时 kb_fts 索引尚未建立（run4 输出原句：「据当日清单；`kb_search` 索引为空，未做语义检索」）——run4 的偏好与摘要证据建立在 kb_today 同源注入快照上，不是 kb_search 语义检索；索引在该轮之后经 `kb reindex` 回填 8 行（见 A5） |
| run5 | 炮轰AI科普乱象的核心批评 | 给出主张（其中「真实概率被低估」为误读——原文 [04:12] 是连乘计算值低于真实值） |
| run6 | 引原文纠正 | 更正记入（mem-dd33c33b-13b，correction）；模型如实声明核实边界（「取不到字幕原文逐字核对」）；给出修订表述 |
| run7 | 重启后再问同一问题 | 新表述生效（「被低估的是连乘结果，不是真实概率」），旧表述未复活，标注「已按你上一轮的更正修订」 |
| run8 | 英文问法（RAG/vector databases?） | kb_search 检索命中 2 条，带记录号+相关性标签；区分正文/解读层命中 |
| run9 | 今天有哪些高相关性资料？ | 标签台账经模型可见：**高 5 条 + 低 3 条**（run9.log 原文「共 5 条…低相关性 3 条」——初版验收报告此处误写为「高 4+低 3」，按证据更正）；模型如实提示「关键词判定≠内容价值」。注：该时点台账含后来被对抗修补（第八节）纠正的误标；修补重打后台账演变为高 5/低 5（10 条，含第八节新增 2 条 example 网页） |

| # | 断言 | 结论 |
|---|---|---|
| C1 | 新会话（独立进程）问今日资料 → 回答带来源定位 | **通过**（run1/run8/run9：URL/BV 号/记录号/覆盖率） |
| C2 | 原对话不参与 | **通过**（R06 语义：知识全部来自 kb 工具与持久层，非会话历史；run1 是无历史的全新会话） |
| C3 | 重启后再问仍可 | **通过**（9 轮 = 9 个独立进程；会话经 resume 接缝跨进程持续） |
| C4 | 禁止一次性问答伪装 | **通过**（run2→run3→run4 同一会话轮次衔接、run6 更正被 run7 复用，证明跨轮/跨进程同一会话） |

## 四、任务 D：相关性标签（轻量）

规则优先、规则不自信恰好回退一次模型调用（basis: rule|model），台账 `relevance_tags` + `kb tags` 命令可见。**开发中发现并修复一处误标**：《炮轰AI科普乱象》因解读正文出现「概率论」被误标低、《Verifiability》因解读提及「数学」被误标低——规则改为课程词只匹配身份字段后全部正确；两个回归用例固化为测试。**对抗修补后规则进一步收紧**（判定只读身份字段 + 短英文词词边界匹配 + 模板措辞回归用例，全过程见第八节）。

| # | 断言 | 实测 | 结论 |
|---|---|---|---|
| D1 | 数学/历史课标「低」并给理由 | 《函数的微分》低（命中「高数」）；《九年级历史》低（命中「历史」）；《世界历史地图动画》低（命中「历史」）——理由均入台账 | **通过** |
| D2 | AI 课标「高」 | 《一次看懂人工智能》高（命中「人工智能」）；《炮轰AI科普乱象》高（标题命中 AI，词边界） | **通过** |
| D3 | 台账可见 | `kb tags` 输出全部标签（首轮回填 8 条；对抗修补重打+补测入库后 10 条：高 5/低 5，rule 6 + model 4）：标签+理由+记录号+时间+basis | **通过** |
| D4 | （补测）入库管线内自动打标 | 真实入库 example.com / example.net 各一条：tag 均由管线内 tagRecord 入库同刻自动落台账，basis=model | **通过**（第八节 #6） |

## 五、测试与用量数字

- **自动化测试 104 例全部通过**（10 个 spec 文件；M2 存量 60 例无一回归 + M3 新增 44 例，含对抗修补新增 9 例：来源组合守卫 5 例、briefing 模板措辞回归 1 例、原有断言修正 3 处）；M3 四包 + pipeline tsc -b 编译干净；新增包 oxlint 干净（fetch-video/fetch-web 两个 M2 存量 lint 错误与本次改动无关，未动）。
- **中英混合召回证据**：A1/A2（真库 CLI + 单元固定断言双覆盖）。
- **重启前后记忆可用**：B2 + run2→run4→run7（跨独立进程）。
- **模型用量（actual）**：9 次问答经 DeepSeek；标签回填首批 8 条 rule basis 0 次调用，对抗修补后重打触发 model fallback 3 次（HackerTube/Verifiability 高、Example Domain 低）；第八节补测真实入库 2 条（example.com 872 tokens + example.net 883 tokens，均 model:deepseek-chat actual 记账）；本地 ASR 0 秒（本轮无新入库）。问答轮次 tokens 未逐轮落 usage_records——记账边界见第七节第 4 条。

## 六、证据文件索引（D:\sqtl\.artifacts\m3-probe\ 与 D:\sqtl\.kb-data\，均不入 git）

| 内容 | 路径 |
|---|---|
| FTS5 探针与调试脚本 | `m3-probe/fts5-probe.mjs`、`fts5-probe2.mjs`、`fts-debug*.mjs` |
| 凭据注入脚本（值不打印不落盘） | `m3-probe/run-with-key.mjs` |
| 9 轮问答完整输出 | `.kb-data/run1.log` … `run9.log` |
| 隔离 home（profile/会话日志） | `.kb-data/dsh-home/` |
| 业务数据（SQLite v2+快照） | `.kb-data/kb.sqlite`、`.kb-data/snapshots/` |

## 七、诚实边界与已知限制

1. **源码面加载**：assistant 插件经 profile junction 以 `.ts` 源码被 tsx 加载（仓库源码启动形态 `pnpm dsh`）；作为发布包交付时需先走 tsdown 构建（M3 未做发布构建，属部署清单项）。
2. **kb_fts 的 LIKE 扫描**：不足三字查询走候选行 JS 扫描，date 过滤时被限定；全库无过滤扫描在数据量增大后需回访（当前单用户当日量级实测无感）。**列不对称（如实声明）**：FTS 五列含 snapshot，而 LIKE 候选扫描只拼 title/interpretation/claims/topics 四列——不足三字的查询词若只出现在快照原文（不在标题/解读/主张/主题）不会被召回；修复留给 M4 按需做（M3 内未修）。
3. **run6 的核实边界**：模型声明「取不到字幕原文逐字核对」——kb_search 的 snippet 截断使快照原文行未完整呈现；检索命中但摘录不足的问题留待后续（解读层+快照层均已入索引）。
4. **问答轮次未逐轮记 usage_records**：usage 记账挂在 ingest run 上；问答轮次（非入库）的模型用量在本轮以会话日志留痕、未落 usage 表——补记账属后续小任务，此处如实声明而非假装已记账。
5. **`pnpm run verify-translation-pairing` 全仓检查存在存量失败**（`packages/taolu/tool-nhanes-dictionary` 双语配对 diverge 等）——历史遗留，非本任务引入；本任务新增 5 组双语文件配对检查全过。
6. **M2 存量 lint 错误 2 处**（fetch-video/audio.ts、fetch-web/fetch-web.ts）非本次引入，未动。

## 八、对抗验收打回修补记录（2026-11-16 patch，KB-M3-TEST 发现 5 项 + 补测 1 项）

| # | 发现（级别） | 修复 | 实测证据 |
|---|---|---|---|
| 1 | ACCEPTANCE run9 行数字失实（中）：误写「高 4+低 3」，run9.log 实为「共 5 条…低 3 条」 | 按证据更正 run9 行（见第三节表格） | run9.log + 台账查询 |
| 2 | 工具层缺更正通道（中）：correctMemory 未挂工具，模型无法更正无 topic 条目 | 新增 `kb_memory_correct` 工具（按条目 id 更正，description 强制 evidence 必填） | 单元/编译验证；真进程更正链路 run6→run7 已有 |
| 3 | 记忆来源组合校验缺失（低→必做）：模型可自选 source，外部资料可诱导指令进「用户陈述」并随首轮注入；跨 source 替代无校验 | a) 状态机守卫：跨 source 的 topic 替代（及 correctMemory 的无 topic 精确替代）必须 `kind=correction` 且 evidence 非空，否则事务回滚拒绝；b) rules 增补【记入边界】：只有用户本人对话原话可记 user-statement，外部资料内容绝不入记忆；c) 新增守卫测试 5 例（拒绝无证据跨源替代 / 拒绝非 correction 的跨源替代 / 放行带证据的 correction / 同源替代不受限 / correctMemory 无 topic 路径同守卫） | 5 例测试全过；「用户陈述保持 current 不被推断条目挤掉」逐例断言 |
| 4 | 验收文档缺时点说明（低） | run3/run4 行补注：当时 kb_search 索引未建（run4 日志原句「索引为空」），偏好证据建立在 kb_today 注入快照上 | 见第三节表格 |
| 5 | LIKE 与 FTS 列不对称（低） | 已知限制补声明（LIKE 候选扫描不含 snapshot 列），修复留 M4 | 见第七节第 2 条 |
| 6 | 补测：入库管线内 tagRecord 自动打标从未真实触发（台账 8 条均为回填产物） | 真实入库 2 条新网页走完整管线：**example.com**（run-17a0ba44-2a5，872 tokens actual）与 **example.net**（run-e882cb10-5eb，883 tokens actual）——两台的 tag 均由管线内 tagRecord 在入库同刻自动落台账（非回填），basis=model（规则不自信→一次模型调用→low） | 台账查询：`tagged_at` 与入库时刻同秒；example.net 行：relevance=low, basis=model, tagged_at=06:37:28.430Z |

**补测连带发现并修复的两处规则噪音（如实记录迭代过程）**：

1. **判定语料模板污染**：初版 AI 判定读解读产出（interpretationHead），而解读按「对 AI 应用开发者有什么用」模板生成——example.com 的简报只提了一句「对 AI 应用开发者而言」即被命中。最终形态：**两个判定都只读身份字段（标题+主题）**，解读产出一律不参与判定；身份字段无信号走 model fallback（回归用例固化：briefing 提 AI 不再判高）。
2. **短英文子串误报**：'ai' 以 `includes` 匹配会命中 "cert**ai**n" 类普通词。最终形态：≤4 字符 ASCII 词按 `\b` 词边界匹配（'ai'/'gpt'/'rag'），中文与长词保持子串。
3. 同批移除两个弱信号词：'ai 应用'（模板恒真）、'科普'/'代码'（过泛）。重打后台账：高 5（rule 3 + model 2）/ 低 5（rule 3 + model 2），共 10 条；验收样本结论不变（数学/历史课=低、AI 课=高）。

## 九、与任务书的偏差说明

- 无范围偏差。四件交付物全部落地：跨会话问答（C 节）、个人记忆（B 节）、中英混合检索基线（A 节）、相关性标签（D 节）。
- run3 的缺陷（记忆未注入导致偏好未体现）当轮发现、当轮修复并复验——修复方向与 M0 证据包「注入小而稳定上下文 + 工具按需取数」的组合建议一致。
