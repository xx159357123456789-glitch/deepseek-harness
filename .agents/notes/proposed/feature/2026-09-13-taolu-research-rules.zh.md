# Agent Note：把研究路线做成数据

Status: proposed

[English](2026-09-13-taolu-research-rules.md) | 中文

## 问题

taolu 的各工具各自把它所服务的研究路线写死在代码里。`tool-gbd` 只认 GBD，`tool-literature` 只算文献量、并不知道文献量究竟能判定哪些路线。因此增加一条路线意味着往某个工具里加代码，而两个都需要回答「这条路线在这些文章里有没有证据」的工具无法共享同一个答案。

本仓库移植所依据的上游 Python 系统已经把路线本身做成了数据。`config/snowball_routes.yaml` 声明十四条路线，每条给出一个证据检索式与五个筛选规则之一；`core/snowball_screening.py` 按该规则分派。这套机制正是让其余路线变得廉价的原因：十四条路线共用四个代码分支，于是新增一条路线是一条配置项，而不是一种新行为。

两处诚实性缺口位于同一份上游代码中，且在此前移植的每个模块里都不存在。筛选必须拒绝把检索命中当作证据，报告渲染必须拒绝呈现没有任何事实支撑的数字。第二条——红线——是更强的保证：它把「生成叙述里的每个数字都能溯源」从一条约定变成一项可执行的检查。

## 提案

新增 `packages/taolu/research-rules`，一个持有路线目录、筛选分派与红线检查的纯库。

目录是编译进包的 TypeScript 数据模块，而不是运行时解析的 YAML 文件。上游的 `core/snowball_catalog` 加载器被刻意不移植：保留加载器会为一个在部署期永不变化的数据引入 YAML 依赖与一次运行时文件读取，还会把路线表置于类型系统之外。`manual_requirements` 与 `regular_delivery_months` 随路线一同迁移，因为 `is_manual_snowball_requirement` 与 `standard_delivery_months` 会读取它们，且移植版沿用同一名称。

筛选声明它自己的最小输入。上游读取 `core.pubmed.Article` 与 `SearchResult`，但规则只触及 `count`、`pmid`、`title` 与 `abstract`；没有任何地方读取 `journal` 或 `pubdate`。因此移植版定义一个小的文章与检索结果配対，不依赖任何 PubMed 客户端。`packages/taolu/tool-literature` 已经拥有 PubMed 客户端，第二个客户端会是同一个外部 API 的重复实现。

红线检查接收一个最小结构化 section——叙述、facts 与缺失原因——而不是上游的 `core.report.Section`。只有这三个字段被读取；外围的 Streamlit 报告契约拥有这项检查并不具备的关切。

明确不在范围内：`product_matcher.py` 与 `product_relevance.py`（产品决策树与报价，更广的售前计划将其列为非目标）、`pubmed.py` 与 `public_evidence.py`（已在 `tool-literature` 中实现）、`validator.py`（依赖 LLM 翻译器）、`evidence.py`、飞书集成、以及 Streamlit 界面。

## 行为保真

移植版复现四处上游怪癖而非修正它们，因为夹具由原版生成，而任何「修正」都会让两者不一致：

- 合并后的 `direct_literature`／`database_literature` 分支对 `count >= threshold` 判定两次，因此其 `state` 变量恒为 `green`，`yellow` 备选不可达。
- `green_minimum` 的默认值 1 适用于每条未声明该值的路线，因此多数路线在一篇幸存文章上即转绿。
- `ROUTE_USAGE_BEFORE` 与 `ROUTE_USAGE_AFTER` 按数据库词周围的固定字符窗口判定，而非按语法结构。
- `clinical_ml` 被列入 `DATABASE_ROUTES` 却未声明任何证据词，因此其筛选仅依靠标题-疾病规则。

## 验证

等价性是相对原版证明的，而不是相对它的转写。`tests/fixtures/generate_fixtures.py` 通过 `sys.path` 就地导入上游模块，在构造的输入集上运行它们，并把每个答案记录进 `tests/fixtures/equivalence.json`。各 spec 文件据此断言移植版；出现不一致意味着移植版错了。

记录集覆盖五个 `screening_rule` 取值各至少三次、每个已声明的 `green_minimum` 的阈值之下/恰好/之上、位于与不位于 `_DATABASE_ROUTES` 的路线、主疾病上下文规则的两个方向、以及一个被否定的路线用法用例。生成器在写出夹具之前先断言该覆盖，因此丢掉一个分支的夹具会在生成阶段失败，而不是作为更弱的证明通过。

## 考虑过的替代方案

**发布 `./invariant`。** 否决。伴随文件的存在是为了检查一项独立的观察可能产生分歧的自有关系。本库不注册任何东西、不持有可变状态、且其返回值只是参数的函数，因此没有第二个观察可比、也没有关系可拥有。检查服务是否存在或检查固定示例都会是无效的。

**保留 YAML 文件并在运行时解析。** 否决。它为一个没有部署差异的数据引入 YAML 依赖与一次文件读取，且路线表会失去编译期类型与枚举。需要不同路线的部署，与配置输入的部署是两件不同的关切。

**把 `core.snowball_catalog` 作为加载器移植。** 出于同一理由否决；移植版保留那两个访问函数，并去掉那个只是为了把 YAML 变得可读而存在的读取器。

**依赖 `tool-literature` 提供文章。** 否决：它会建立一个方向错误的包依赖（一个规则库依赖一个工具），而筛选规则需要的是四个字段，不是一个客户端。

**移植 `core.report.Section`。** 否决：该报告契约承载着本检查从不读取的 Streamlit 渲染关切、profile 与产品推荐。

**把本库做成带服务与 provider 的能力接缝。** 否决。只有当角色独立演进时，接缝才成立。此处目录是数据，规则是该数据的纯函数，没有 provider 可替换。

## 验收标准

- 每个路线计数、路线字段与路线集合常量都等于上游目录所声明的内容，差异为零。
- 对每个记录用例，`classifyRoute` 返回与原本相同的 `status`、`reason`、`count` 与证据 PMID，且未知规则错误携带原本的消息。
- 对每个记录用例，`filterRelevantArticles` 保留相同的 PMID，`extractQueryPhrases` 返回相同的短语。
- 对数字全部有出处、部分有出处、无出处的叙述，以及一个被标记为缺失的 section，`checkSection` 与 `checkReportSections` 返回与原本相同的违规。
- 夹具证明上述覆盖，且生成器拒绝写出不满足该覆盖的夹具。
- `src/` 不含 HTTP 客户端、不含 `fetch`、不新增依赖。
- `tsc -b` 与 `pnpm vitest run packages/taolu/research-rules` 均以 0 退出。

## 风险

本库的判定停留在摘要层级。绿色判定意味着被检索文章的标题与摘要提及该疾病与该路线，并不意味着研究设计支持该路线；理由文本如此说明，但只读 `status` 的消费方会夸大它。

上游目录是一份按自身节奏变化的业务产物。把它钉为编译期数据意味着一次路线或价格变更需要一次代码变更与一次发布，这是放弃运行时加载器的代价。数据模块被单独隔离，正是为了让该变更保持机械。

红线检查按子串把数字与事实的取值、`ref` 与 `label` 比对。这是刻意宽松的——一个标注为 `2025IF` 的事实会为叙述里的数字 `2025` 提供正当性——因此它抓的是编造的数字，而不是归属错误的数字。

四处上游怪癖被有意保留。发现其中之一的读者应当把夹具当作权威，因为在此处改动它会破坏与一个仍在上游生产运行的系统之间的等价性。
