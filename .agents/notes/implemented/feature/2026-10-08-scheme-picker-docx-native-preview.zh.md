# Agent Note：选模板弹窗预览渲染模板 docx 原件

Status: implemented

[English](2026-10-08-scheme-picker-docx-native-preview.md) | 中文

## 问题

[2026-10-08-scheme-picker-document-text-preview](2026-10-08-scheme-picker-document-text-preview.zh.md) 把选模板弹窗右栏做成了候选卡片的纯文本读本：正文每段一个 `<p>`，以 `paragraphs` 字段随清单下发。验收时用户否决的是保真度而非交互：预览必须是 Word 画出来的文档本身——标题样式、表格、技术路线图等图片——而不是它的文本骨架。为这一要求估价的三条路线中，用户拍板了库路线：docx-preview 渲染 docx 原件，文档作为静态资产按需取回。

## 决策

右栏现在就地渲染候选模板的 docx 原件。点选卡片后，页面按条目的 `relativePath` 向 `/scheme-templates/` 发起 GET——路径各段经百分号编码，归档的中文目录名因此存活——把字节交给 docx-preview 的 `renderAsync`，由它在卡片标题下方的只读滚动区里画出标题、表格与图片。右栏自带加载中与失败文案，失败态提供重试，点击重跑整个取回-渲染流程。重选卡片开启新流程；流程被取代后才落定的响应不写入任何内容，因此卡 A 的迟到响应永远不会覆盖卡 B 的渲染。

### 文档是静态资产，不进 bundle

`apps/web/vite.config.ts` 新增一个构建插件，在 `closeBundle` 时把 `assets/scheme/templates` 拷进 `dist/scheme-templates`，先清空目标目录再拷，使目标永远不会留下归档已删除的模板。在线 GUI 无需任何额外接线即可服务它们：`frontend-static` 每次请求实时从 dist 目录树读盘，未知扩展名按 octet-stream 应答，对 dist 根之外的路径穿越拒绝 403。46 份文档含约 7.5 MB 图片与 XML，这正是它们走按需 fetch 而非 bundle 的原因；docx-preview 本身（Apache-2.0）是本包 `devDependencies` 里的浏览器输入，随 `lib/client.js` 内联。

### `paragraphs` 字段撤出清单

右栏渲染原件之后，纯文本投影没有了消费方——仓库自己的规则是字段只在有当前拥有者需要时才下发，而生成清单里的死数据是每个读者都要付费下载的负担。`scripts/gen-scheme-manifest.ts` 因此撤掉条目的 `paragraphs`，两个投影重新只承载标记载荷；`paragraphTexts` 保留，因为标记提取消费它。`gen-scheme-manifest.client.spec.ts` 的路径表与标记两条 golden 指纹原值通过，证明这次撤出未动任何标记。这逆转了文本预览笔记的字段决策，该笔记留作纯文本那一轮的历史。

### 请求边界的新口径

页面的不变量原为「零 `fetch`」，现在重述为「只允许对静态 `/scheme-templates/` 文档的 GET，其余一律没有」：无 POST、无业务端点、无提交，生成动词保持禁用。组件 spec 的边界用例读取 fetch stub 的调用日志，断言的正是这个形态。

## 否决过的方案

**自研结构化渲染（解析 OOXML，自画标题/表格/图片）。** 否决于成本：这等于重建一个生态已有维护者的渲染器，模板以后用到的每个 Word 特性都会变成我们的缺陷。

**mammoth（docx → HTML）。** 否决于保真度：它转换出的是干净的 HTML 子集，丢掉的恰是用户点名要看的东西——页面版式、画出来的表格、图片的位置。

**保留段落文本并夹显抽出的图片。** 最小的替代方案，但仍是文本骨架：呈现不了标题样式与表格，满足不了明示的要求。

## 后果

bundle 增加了渲染器的体积（docx-preview 加 jszip，`lib/client.js` 内约 300 kB 压缩后），每次点卡的预览代价是一次静态 GET。`THIRD_PARTY_NOTICES.md` 经机械重生成新增 docx-preview 一行。文本预览笔记的其余命题——双栏交互与其测试姿态——仍然成立；被本笔记取代的是它的纯文本决策与「不做运行时 fetch」的论证。

## 测试

`tests/scheme-workspace.client.spec.tsx` 在模块边界 mock docx-preview——stub 记录参数并植入标记节点——并 stub `fetch`，任何非 `/scheme-templates/` 的请求直接抛错。预览用例断言接线：所点卡片的 URL（中文段已百分号编码）、交给 `renderAsync` 的字节与容器、fetch 在途时的加载文案；双卡竞态中第二张卡的响应先落定、第一张卡的迟到响应永不渲染；404 与渲染器抛错都进入失败文案且重试重跑流程；预览内无任何输入控件；中文字典的走查。边界用例保留二级表单走查，断言全程发出的每个请求都是无方法覆盖的 `/scheme-templates/` GET。catalog spec 的合成条目删掉 `paragraphs`，清单一致性用例只比对标记字段。
