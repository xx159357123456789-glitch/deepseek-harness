# MOD-LITERATURE-001 — 文献计量学可行性模块（Host）

状态：已冻结待分派。来源：REQ-PRESALES-001、REQ-PRESALES-005、`architect/plans/PRESALES-PLATFORM-PLAN.md` W1、W0/迁移勘查证据。用户已批准「QA 验收 + 文献计量学并行」。

## 交付结果

模型可用一个工具回答：某疾病或主题在 PubMed 中的文献量、是否已有大量文献计量类研究（重复性初判）、以及最相关的少量候选文献。方案人员据此判断选题可行性，并看到检索式、来源、检索时间与限制。

## 与旧实现的关系（迁移而非重写）

旧实现可复用且已被测试覆盖，权威事实：
- `D:\claude\taolu\packages\taolu-integrations\src\literature-provider.ts`（606 行）：`createTaoluLiteratureProvider` L577；`defaultSearchPubMed` L250（esearch 计数）；`defaultFetchArticles` L302（Top 文章，retmax 被 `Math.min(10, retmax)` 夹在 L173）；`duplicateQuery` L363（9 个文献计量术语）；`buildCandidateSeeds` L414 与 `measureCandidateTopics` L439（相似选题，最多 3 个，比值/覆盖率启发式 L475-481）。
- 业务规则 `D:\claude\taolu\packages\taolu-business\src\literature.ts`：`runLiteratureSearch` L167、`dedupeTerms` L47、`removeSubsetTerms` L62、`detectLiteratureTopicWarnings` L83、`createLiteratureQuery` L127；阈值 `totalResults > 300` 触发重复性检查（L202/L217）。
- 旧测试 `tests/taolu-literature-provider.test.ts`（10 例）等。
- 已知缺口（旧文档自述）：无真实模型路径、无浏览器 E2E、Top 候选的人工阅读未验收。

**本任务不复制旧代码**，而是按已验收的 `tool-gbd` / `tool-qa` 形态在本仓库重建同一契约，并只取上述真实规则，不新增算法。

## 冻结的接口

工具名：`taolu_literature_feasibility`

输入：`{ diseaseOrTopic: string }`（trim 后非空，上限 300 字符）

输出（成功终态之一，全部字段闭合）：
- `outcome`: `completed` | `no_results` | `conditional`
- `topic`: 规范化后的输入
- `query`: 实际使用的 PubMed 检索式
- `volume`: `{ totalResults: number, source: 'pubmed', retrievedAt: string }`
- `duplicateCheck`: `{ query: string, totalResults: number, evidenceLevel: 'no_coverage_found' | 'possible_coverage' | 'clear_coverage' | 'indeterminate' }`
- `topArticles`: 最多 10 条 `{ pmid, title, journal, year }`
- `similarTopics`: 最多 3 条 `{ topic, totalResults, ratio }`
- `conclusion`: 中文结论句（固定模板，可追溯到 volume 与 duplicateCheck）
- `limitations`: 至少一条，必须包含「文献量或数量接近不构成重复的充分证据」
- `source`: `{ id, locator, version }`，locator 含实际检索式与日期范围

错误与终态：
- 缺 `web` 服务 → 激活期 fail loud（不注册工具）
- 中文（CJK）输入且无策展译名 → `conditional`，原因码 `TRANSLATION_UNAVAILABLE`，**不得**把原始中文直接丢给 PubMed
- 瞬时失败（429/5xx/超时）→ 唯一重试所有者最多自动重试一次，仍失败则稳定错误码
- 取消 → 工具失败态 `cancelled`，与失败区分
- `no_results` 只声明「所配置来源无命中」，不得声明现实中不存在研究

不变量：
- 全部网络访问经 `ctx.web.fetch`，无自带 HTTP 客户端、无密钥入库
- 只读；不写文件、不建数据库、不发邮件
- `NCBI_API_KEY` 仅作可选环境变量提高速率；缺失时如实按未认证速率运行并记录

## 逐文件授权（唯一写入者：待分派实现者）

| 文件 | 操作 | 唯一目的 |
|---|---|---|
| `packages/taolu/tool-literature/package.json` | 新增 | 包清单，`@deepseek-ai/dsh-tool-literature`，依赖与 `./types` 导出 |
| `packages/taolu/tool-literature/tsconfig.json` | 新增 | 继承 `tsconfig.base.json` 的 Host 面 |
| `packages/taolu/tool-literature/src/{index,config,constants,errors,wire,types,pubmed,analyze,result,tool,projection}.ts` | 新增 | 插件入口、配置边界、检索、契约转换、`tool/result` meta 与 `taoluLit` 投影 |
| `packages/taolu/tool-literature/tests/*.spec.ts` + `tests/fixtures/*` | 新增 | 单测、边界、schema 漂移、投影、真实 Loader 组合、夹具 |
| `packages/taolu/tool-literature/README.md/.zh.md/.i18n.yaml` | 新增 | 包契约三件套 |
| `packages/taolu/README.md/.zh.md/.i18n.yaml` | 修改 | 组 README 增加该包行 |
| `packages/bundle/taolu-web/cordis.patch.yml` | 修改 | 增加一行 Host 行，含边界配置与 `!!js process.env.NCBI_API_KEY` 语义（密钥不入库） |
| `packages/bundle/taolu-web/package.json` | 修改 | 声明对该包的依赖 |
| `tsconfig.host.json`、`packages/bundle/taolu-web/tsconfig.json` | 修改 | 引用新包 |
| `tsconfig.base.json` | 生成 | 由 `gen-tsconfig-paths` 生成的 alias 行 |
| `scripts/gen-tool-catalog.ts` | 修改 | TOOL_PACKAGES 条目，使目录收录该工具 |
| `docs/tool-catalog.md/.zh.md/.i18n.yaml`、`docs/config-catalog.*`、`docs/module-graph.*` | 生成 | 运行既有生成器后提交 |
| `pnpm-lock.yaml` | 生成 | 新 importer |

只读：`D:\claude\taolu` 全部（迁移证据，不得修改）、`packages/taolu/tool-gbd`、`packages/taolu/tool-qa`、所有 shell 包。
禁止：任何未列文件；尤其 Host 核心、客户端 UI（本任务不含 UI）、数据库、旧仓库、凭据。

## 复杂度预算

- 生产源文件上限 11（上表 src 项）；测试文件上限 8。
- 新增业务状态 0（无新状态机，只在既有 tool call/result 生命周期内）、新模型调用 0（不调 `ctx.llm`）、持久工件/DB 字段 0、后台 Scheduler 0、公共 slot/服务接口 0。
- 若需要新增配置项之外的机制、或必须改 Host 核心，停止并回报更小方案。
- 子代理：1 个实现者 + 1 个独立审查者。

## 验收场景（全部满足即停止）

1. 英文主题（如 `breast cancer`）→ `completed`，`totalResults > 0`，`query` 为可读 PubMed 检索式，`limitations` 非空。
2. 中文主题（如 `乳腺癌`）→ 命中策展译名并给出英文检索式；无译名时 `conditional` + `TRANSLATION_UNAVAILABLE`，且**未向 PubMed 发送原始中文**。
3. 高文献量主题（>300）→ `duplicateCheck.evidenceLevel` 非 `indeterminate`，且结论句与限制不宣称「已确认重复」。
4. `web` 服务缺失 → 插件不注册该工具（激活期 fail loud），不静默降级。
5. 取消与失败可区分；失败带稳定错误码；瞬时失败最多重试一次。
6. 真实 Loader 组合测试：经测试用 `cordis.yml` 启动并完成一次真实调用（外部服务可替换为夹具，断言模型可见输出与投影）。
7. 投影 `taoluLit` 在 `tool/call` 与 `tool/result` 后给出 `latest/status/record`，中断呈现与既有包一致。

## 验证命令

包级 `tsc`、包 `vitest`、`tsc -b tsconfig.host.json`、`verify-export-jsdoc`、`verify-package-dependencies`、`verify-tool-catalog`、`verify-config-catalog`、`verify-module-graph`、`verify-package-readme-*`、`verify-translation-pairing`、`verify-md-links`、`verify-md-wrap`、`git diff --check`。

## 明确不做

- 不做客户端 UI（另立 UI 卡）
- 不做 `ctx.llm` 模型路径（另立卡）
- 不做方案推荐、报价、导出
- 不实现旧仓库的 two-stage 人工批准检查点（MVP 只读查询不需要执行批准；本差异已在卡内声明）
