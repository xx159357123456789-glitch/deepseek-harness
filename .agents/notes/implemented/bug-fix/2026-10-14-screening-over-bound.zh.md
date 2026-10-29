# Agent Note：路线筛查曾经由上限低于其读取界的 fetch 提供方读 PubMed

状态：已实现

[English](2026-10-14-screening-over-bound.md) | 中文

## 问题

生产实例的一次全库调研回合中，路线筛查 14 行里有 12 行定居为 `PUBMED_RESPONSE_OVER_BOUND`。筛查工具经共享的 `ctx.web` fetch 提供方读取 PubMed，两侧对单次响应允许多大口径不一：每个 taolu 入口预设都给 `taolu-route-screening` 配置 `pubmedMaxResponseChars: 1048576`，而 `web-fetch-http` 提供方行——由 `dsh-base` 挂载、不带 config——按模式默认值把解码正文截在 100,000 字符。2026-10-14 实测一次真实的 5 篇摘要 `efetch` 响应为 139,339 字符，提供方因而截断（`truncated: true`），工具拒绝解析残缺正文，路线随之报超界而非给出判定。`taolu-gbd` 与 `taolu-literature` 行在其 524,288 字符的读取界上背着同样的潜伏错位。

## 决定

修复落在组合层，不改代码。taolu-web bundle 补丁（`packages/bundle/taolu-web/cordis.patch.yml`）重述 `web-fetch-http` 行的整份 `config`——补丁替换目标行的整份 config，与本文件对 `webserver`、`connection` 两行的既有用法同一机制——`maxBodyChars` 提至 2,000,000，高于最宽消费方界并留有余量，其余字段保持模式默认值。`packages/bundle/taolu-web/tests/entry-composition.spec.ts` 新增执行级断言钉住该对应关系：组合出的 Loader 行 `maxBodyChars` 必须达到筛查读取界 1,048,576 字符。包 README 记录部署前提：组合出的提供方 `maxBodyChars` 必须达到工具配置的 `pubmedMaxResponseChars`。一次宿主层重述覆盖共享提供方的全部消费方，GBD 与文献工具的 524,288 字符界由同一行顺带覆盖。

## 备选方案

- **经 web seam 做逐请求上限**——让 `ctx.web.fetch` 接受单次调用的正文上限，既能保持页面抓取的提供方默认值收紧，又能给 PubMed 读取方自己的界。但它要改动每个 fetch 提供方都实现的 `WebFetchRequest`/提供方契约——为一个部署配置缺陷改动共享 seam——故拒绝。若未来确有消费方需要逐请求控制，那是另一次 seam 决策。
- **把工具的读取界降到 100,000**——按设计读取 5 篇文章的 PubMed 响应实测约 14 万字符，工具在每条非平凡查询上都会读不到自己的证据；该界存在正是因为证据就有这么大。
- **上调 `dsh-web-fetch-http` 的模式默认值**——100,000 字符默认值是共享 base 对匿名页面抓取的网络与内存姿态；为一个产品的 PubMed 读取方挪动所有部署的默认值，颠倒了 bundle 补丁层存在所本的归属关系。

## 后果

路线筛查在大 PubMed 响应上定居真实判定，同一行顺带消除了 GBD 与文献工具下的潜伏截断。产品的通用 `web_fetch` 工具也经 2,000,000 字符上限作答：提供方上限保护的是网络、内存与解码工作，不是面向模型的预算——这一职责分离仍归[工具输出溢写文件](../architecture/2026-07-08-tool-output-spill-files.zh.md)所有，而「把提供方资源界配到工具预算之上」的写法与[工具调用超时策略](../architecture/2026-07-07-tool-call-timeout-policy.zh.md)同型。同一改动还把全库名册的文献计量行修正为真实的三步链（`taolu_literature_decompose_topic` → `taolu_literature_expand_plan` → `taolu_literature_execute_query`），并记录整轮授权口径：用户发起的整轮调研指令即视为对三步链的一次性授权，三步顺序执行、不在步间逐一确认，最终检索式随 verdict 行的证据锚点给出。

## 测试

`entry-composition.spec.ts` 的新断言在补丁前红——`TypeError: actual value must be number or bigint, received "undefined"`，因为该行不带 config——补丁后转绿（19/19）。实测的 efetch 大小与提供方默认值记录在修复改动的交付报告中。
