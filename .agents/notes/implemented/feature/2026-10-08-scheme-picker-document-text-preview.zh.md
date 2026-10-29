# Agent Note: 选模板预览改为模板方案正文全文

Status: implemented

[English](2026-10-08-scheme-picker-document-text-preview.md) | 中文

## 问题

[2026-10-08-scheme-picker-structure-preview](2026-10-08-scheme-picker-structure-preview.zh.md) 给选模板弹窗加了右栏，复述候选卡片的结构：身份标签、三组标记清单与文件元信息。验收时所有者否决的正是这个内容：按「用这份模板」之前读者需要看到的是模板写出的完整方案——`.docx` 正文本身——而不是关于它的头信息。两栏交互本身此前已通过验收，予以保留。

## 决策

右栏现在渲染候选模板的完整正文：产品衬线字体的展示标题领头，随后按文档顺序每段一个 `<p>`，放在原来共享的 60vh 滚动行内，只读且不含任何输入控件。结构栏——标签、预算徽标、三组标记清单、元信息块及其 `PreviewMarkers` 组件——整体撤除，因此失去引用的字典键（`scheme.preview.meta`、`scheme.ai.title`、`scheme.ai.detail`）从两份字典中清除；`budgetBadge` 保留，因为卡片仍在佩戴它。

### 正文段落随清单落地

`scripts/gen-scheme-manifest.ts` 本已抽取每段正文——`paragraphTexts()` 在标记匹配前把每个 `<w:p>` 的 run 拼接成段——只是在 `extractMarkers` 消费后丢弃了结果。条目现在把这份输出原样携带为 `paragraphs: readonly string[]`，按文档顺序、空段原样保留；是否跳过空段由消费方决定（`SchemeWorkspace` 过滤 `trim() !== ''`），归档因此不丢任何事实。`extractMarkers` 收到的仍是原来那个数组，逻辑一字未改：`gen-scheme-manifest.client.spec.ts` 的 golden 标记指纹与 `manifest.json` 的 `git diff`（标记行仅有的变化是空 `aiMarkers` 后因紧跟 `paragraphs` 而补的一个尾逗号）共同证明 46 份模板的标记载荷逐字节一致。两个投影——`assets/scheme/manifest.json` 与客户端数据模块——都携带该字段，页面因此仍是一次导入、零请求。所有者本轮的明确指示授权重生成 `assets/scheme` 产物，取代此前任务冻结它们的停止条件。

## 备选方案

**在正文之上保留结构事实。** 被所有者的原话否决：右栏是用来读方案的，每一行头信息都在与正文争夺注意力；左栏卡片本已携带档位、价格、徽标与待填数。

**运行时抓取 `.docx` 并在浏览器里渲染。** 这是此前的延后项。对纯文本而言已无必要：46 份模板的段落合计约 6.1 万字符，bundle 在本次改动量定的体积停止条件内即可吸收；而运行时抓取会无谓地打破页面零 `fetch` 的不变量。

## 后果

生成的数据模块增加了整个模板库的正文；发布 bundle 保持在本轮量定的 1.5 倍红线之内。早前的结构预览笔记作为两栏交互的历史保留；本笔记取代其关于预览内容的决策，对读者的承诺从「模板要求填什么」转为「方案写了什么」。生成器 spec 新增一项全语料守卫，盯住这个字段绝不能交付的抽取失败：标记正常而正文为空。

## 测试

`tests/scheme-workspace.client.spec.tsx` 围绕正文重写预览 describe：空态提示与确认键保持禁用；被点卡片的段落对照页面自己运行的同一个 `matchSchemeEntries` 推导逐字断言，且栏内恰为每个非空段一个 `<p>`；点第二张卡的即时切换用只有一方正文才携带的段落区分；合成模板上的空段跳过与无任何输入控件；以及中文字典下的空态提示与正文呈现。清单一致性用例现在也比对 `paragraphs`，承接的边界——零 `fetch`、无表单、双语全流程——原样保留。`scripts/gen-scheme-manifest.client.spec.ts` 钉住两个投影中的段落、跨 run 拆分的标记文本完整落在其段落内，以及合成 XML 的空段保留用例。
