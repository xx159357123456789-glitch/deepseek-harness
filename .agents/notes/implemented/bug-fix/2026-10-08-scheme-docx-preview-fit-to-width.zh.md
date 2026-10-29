# Agent Note：docx 预览按所在栏宽等比缩放

Status: implemented

[English](2026-10-08-scheme-docx-preview-fit-to-width.md) | 中文

## 问题

[docx 原件预览](../feature/2026-10-08-scheme-picker-docx-native-preview.zh.md)上线后，验收截图显示渲染结果被裁切：docx-preview 按 Word 自然页宽排版每一页——归档模板的 `w:pgSz w:w="11906"`（A4，96dpi 下约 794px）——而弹窗预览栏只有约 380px 宽，库又把页面在包装层里居中，于是页面两侧边缘一起被裁出栏外。截图还显示首页上方有一条通栏灰带。

## 决策

**按容器宽度等比缩放。** 每次渲染完成后，`CandidateDocument` 用宿主元素的 `clientWidth` 对照渲染文档的测量宽度（宿主的 `scrollWidth`，即未缩放的页面几何——transform 不改变布局），施加 `transform: scale(栏宽 / 文档宽)`，`transform-origin: top left`。随后把宿主的盒子高度显式设为 `文档高 × scale`：只做 transform 会留下未缩放的布局高度，栏内会出现巨大的空白尾段。宿主上的 `ResizeObserver` 在弹窗栏尺寸变化时重算（jsdom 没有该 API；测试在 `globalThis` 上 stub，生产代码不做能力分支）。重选卡片随新一轮渲染重置缩放并断开 observer。缩放上限 1.5：把渲染页放大超过这个数只会变糊，不会让文档多露出任何内容。测量为零的渲染——被打断的一轮、尚无布局的宿主——保持自然布局。

### 灰带是库的"台面"样式，不是文档内容

解开被举报的模板（`14DAY/3+肿瘤转录组+AlphaFold 3方案-14DAY.docx`）：其 `document.xml` 中 `w:shd` 为零、无页眉页脚引用、无图片（`word/media/` 不存在），文档本身画不出灰带。灰带来自 docx-preview 注入的默认样式 `.docx-wrapper { background: gray; padding: 30px }`——库给页面垫的桌面。调用侧可以且已经规避：`renderAsync(..., { inWrapper: false })` 直接不渲染包装层元素，宽度测量也因此读到页面本身，而不是一个居中包装层——它的左侧溢出永远不会进 `scrollWidth`。

## 考虑过的替代方案

**栏内加横向滚动条。** 改动最小，也是计划否掉的方案：它把阅读成本转嫁给售前读者，每页都得横向拖。

**在包装层内缩放（保留灰色台面）。** 以包装层为测量基准不可靠——它把页面居中，flex 容器左侧溢出永远不进 `scrollWidth`，而且灰带还在。

**用 CSS 覆盖 `.docx-wrapper`（透明背景、起点对齐）。** 能藏住灰带，但包装层盒子仍是栏宽，页面几何依旧测不到；`inWrapper: false` 把包装层连同两个问题一起删掉。

## 后果

预览在任意弹窗宽度下都显示整页，弹窗缩放时跟随，竖向滚动量按缩放后高度计算。库的页面 box-shadow 挂在包装层的子选择器上，随包装层一起消失；页面直接落在栏的背景上。[docx 原件预览的笔记](../feature/2026-10-08-scheme-picker-docx-native-preview.zh.md)对其全部决策仍然成立——渲染路线、静态资源树、fetch 边界；缩放与包装层选项是对它的增补。

## 测试

`tests/scheme-workspace.client.spec.tsx` 为每个用例在 `globalThis` 上 stub `ResizeObserver`，缩放用例在渲染桩内部把测得的页面与栏尺寸钉在宿主 div 上：断言宿主内联样式上的缩放值与回收高度、`{ inWrapper: false }` 选项、经 observer 回调的重算（含 1.5 上限）、新渲染落定前重选即重置，以及任一测量为零时保持未缩放的自然布局。
