# Agent Note: Route screening tool wires research-rules to bounded PubMed reads

Status: implemented

[English](2026-10-14-tool-route-screening.md) | 中文

## Problem

售前调研漏斗的查重层此前只以已验收纯库 `dsh-research-rules` 的形式存在（路线目录、`classifyRoute`、红线检查——见其[提案](../../proposed/feature/2026-09-13-taolu-research-rules.zh.md)）：没有任何工具触达它，因此模型无法带着可溯源证据回答"这个疾病的这条路线有没有人做过"，成文判定也可能引用无出处的数字。

## Decision

`@deepseek-ai/dsh-tool-route-screening`（`packages/taolu/tool-route-screening`）注册 `taolu_route_screening`。一次调用接收一段英文疾病短语或带引号的扩展式、十四条目录路线 id 的可选子集（显式解析：省略即全目录，输出恒按目录序）、以及可选的成文稿。每条路线组合检索式 `(<疾病>)[Title/Abstract] AND (<路线证据检索式>)[Title/Abstract]`——疾病词逐字包裹，扩展式的引号与布尔运算符得以保留——经 `esearch` 读取计数与有界标识符，再经 `efetch` 读取至多 `pubmedMaxArticles`（上限 5，因为内核只读前五篇）篇有界摘要，然后把 `{count, articles}` 交给 `classifyRoute`。每一行都携带判定、理由、计数、已读 PMID、确切的检索式与检索时刻，因此报告中的每个数字都能溯源到它的查询。

诚实失败是结构性的：任何未定居的 PubMed 步骤（不可达、超过 `pubmedRequestTimeoutMs` 的超时、非 2xx、被提供器截断或超界的响应体、不可读或不一致的响应——包括计数为正却没有标识符）都使该路线定居为带稳定 `PUBMED_*` 码的 `failed` 行，绝不给出判定；而定居的零命中检索是真实的 `red`/`yellow` 判定。提供的成文稿由内核红线检查只按本次运行的事实评分（每条已筛查路线的计数与已读 PMID；失败路线不提供事实）；数字无出处即以 `REDLINE_VIOLATION` 拒绝整个调用。中日韩疾病词以 `INVALID_INPUT` 拒绝，绝不筛查成一块误导性的全红面板。

两处有意的减法：不做自动重试（失败的路线是数据；恢复方式是发起新调用，因此一次调用发出的请求绝不超出模型所点），不做 Session 投影（结果栖身于工具结果；投影键属于未来折叠它的研究工作台卡片，而该卡片尚不存在）。

## Alternatives considered

- **像 `dsh-tool-gbd` 那样复用 `fast-xml-parser`。** 本包接线时没有依赖安装步骤（计划把锁文件行分给架构师），因此文章响应由定向字段读取器读取，恰好保留 `PMID`、`ArticleTitle`、`AbstractText` 三类元素并按配置上限截断——零新增运行时依赖，代价是放弃完整 XML 覆盖（CDATA 与罕见编码按字面文本读入，绝不致崩溃）。
- **像 `dsh-tool-gbd` 那样对临时 PubMed 失败自动重试一次。** 本切片拒绝：重试会把每条路线的请求上限翻倍，并把一次暂时性故障藏进一个以溯源为全部意义的判定里；模型可以再次调用工具。
- **逐路线并行请求。** 拒绝：十四条路线已经发出二十八个串行请求，无凭证的 PubMed 速率限制会让并行变成自找的 429 来源。
- **像 `dsh-tool-gbd` 的 `quoteTopic` 那样清洗疾病检索词。** 拒绝：扩展式的引号与 `OR` 运算符是调用方自己的组合，必须原样抵达 PubMed；格式错误的检索式让其路线诚实失败，而不是被静默改写。

## Consequences

模型获得了逐路线的查重判定与证据锚点，红线拒绝在工具边界强制执行，而非依赖提示词自律。代价：全面板串行调用的耗时由最慢的一条路线决定；为 GSE 凭证判定而读的摘要绝不进入结果（只有 PMID 与计数进入）；一次暂时性 PubMed 抖动会以一条需要重调的失败路线行浮现。挂载进四个 taolu 预设与注册面（tsconfig paths、工具目录、组 README）是同一计划中架构师的行，不属于本包。

## Testing

五十条规格全部先于实现写成（首轮运行时两套件因模块不存在而全红），其后全绿；本包源码逐文件 100% 语句/分支/函数/行覆盖。`tests/screening.spec.ts` 以 `ctx.web` 桩替身钉住每条规则臂（volume、geo_gse、direct/database literature、duplicate_check）、efetch 的条数与字符上界、每个失败码、红线的通过与拒绝、以及调用方中止；`tests/loader-composition.spec.ts` 经 vendored Loader 装配包自带的 `cordis.yml`（只给 web 缝隙打桩），经真实注册表执行乳腺癌×gbd 调用，并钉住红线拒绝的持久错误标识与卸载行为。没有任何规格触网。
