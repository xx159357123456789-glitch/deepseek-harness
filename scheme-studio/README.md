# 售前方案台 · 方案设计（独立前端）

照设计稿 `architect/prototypes/2026-11-17-scheme-design-saas-form.html` 实现的独立前端外壳。
数据来自 `assets/scheme/manifest.json`（52 条真实清单，只读；2026-11-18 入库 6 份标准化新模板）。零 npm 依赖、无构建工具、原生 JS。

## 启动

```
node scheme-studio/serve.mjs
# → http://localhost:8137（可用 PORT 环境变量改端口）
```

服务用 `node:http` 提供：首页静态文件、`GET /api/manifest`、`POST /api/generate`（程序生成
成品 docx 落盘 `output/`）、`POST /api/save`（编辑器保存字节回写同一文件）、
`GET /output/*`（成品下载）、`/wordcraft/*` 与 `/fonts/*` 静态（MIME 补齐
`.wasm`→application/wasm、`.ttf/.otf/.ttc`→font 类型）。

## 迭代 6：界面铺满 + 中右栏可拖动分隔

用户反馈「界面铺满，左右侧还有位置……把 word 就不要压缩到一块，腾一点空间出来」：

- **铺满**：去掉 `.app` 的 max-width 限制，三栏（导航 212px / 表单弹性 / 预览 `--split-w`）
  占满视口，两侧无留白。
- **分隔条**：中右栏之间 6px 竖条（`#splitter`），按住左右拖实时调宽；预览区（含 Word
  编辑器 iframe，width:100%）随容器自适应。拖动中 `body.dragging` 禁止选字、iframe
  `pointer-events:none` 不吞拖动事件。
- **边界**：比例口径 = 预览px/视口px，`clampSplitRatio` 钳到 [360px, 70% 视口]；拖不出
  异常布局（另保表单列最小 430px，超出以表单优先）。窄视口下限超过上限时取上限。
- **默认宽度**：`DEFAULT_SPLIT_RATIO = 0.5`（1920 宽屏预览约 950px，Word 不再被压扁）。
- **记忆**：松手写 `localStorage['sqtl.scheme-studio.splitRatio']`，刷新保持；双击分隔条
  恢复默认并清记录（toast 提示）。窗口缩放（resize）重新钳制。
- **窄屏**：<1200px 媒体查询回落上下堆叠布局，分隔条隐藏，宽度变量不参与。

## 迭代 7：点选即达 + 模板原文预览 + 滚动到底修复

用户反馈「点方案之后自动 step2 刷新，方案预览出现对应方案。『下一步』按钮取消掉。
有一个 bug，当太长的时候，我的下拉框拉不到最底下」：

- **点选即达**：「下一步 ↓」按钮移除；点选模板卡即选中 → STEP 2 按该模板刷新 →
  平滑滚动至 STEP 2 可见（附高亮闪动）。
- **模板原文预览**：点选模板后右栏以 WordCraft 打开该模板原 docx
  （`GET /api/template-file?id=…` 服务端读 `assets/scheme/templates/` 返回字节，清单仍只读）。
  区顶标注「模板原文预览 · 填写参数生成后可编辑」；此态下编辑器保存回传被页面忽略并提示
  「模板预览不保存」（防覆盖生成产物语义），下载按钮隐藏；点「生成方案」后切换为生成文档
  （标注隐藏、下载/保存回传恢复，生成后直接进入编辑态）。
- **滚动到底 bug（根因修复）**：复现确认——滚轮落在 WordCraft iframe 上时页面纹丝不动
  （实测 scrollY 0/1807），大面积常驻编辑器吞掉滚轮，指针经过它页面就「拉不到底」。
  修复：编辑器加**激活遮罩**（业界标准做法，同 Google Docs/PDF 嵌入）——未激活时透明遮罩
  让滚轮穿透滚动页面（实测 1746/1746 到底），hover 显示「点击进入编辑 · 滚轮滚动页面」；
  点击遮罩进入编辑（编辑器内滚文档，滚到底后按浏览器标准 scroll chaining 链回页面）；
  点击页面其他区域自动退出激活恢复遮罩。生成动作直接进入激活态，不多一步点击。
  注意 `#editorCapture` 的作者 `display:flex` 会覆盖 `[hidden]` 默认值，故显式补
  `#editorCapture[hidden]{display:none}`。
- **右栏视口粘滞**：桌面布局右栏 `position:sticky; top:14px; max-height:calc(100vh-28px);
  overflow:auto`——无论滚到 STEP 1 还是 STEP 2，编辑器始终在眼前（实测 1366×768 滚到
  STEP 2 时 rect.top=54）；右栏内容超高时内部自行滚动（调研预览卡）。窄屏堆叠布局还原文档流。

## 测试

```
node --test scheme-studio/tests/studio.spec.mjs
```

27 例全绿（迭代 5 前为 20 例；迭代 6 增至 29 例；迭代 7 增至 32 例，新增 ⑭ 组：模板预览入口/预览态保存判定/模板文件路由）。注意：工单原文写的是 `node --test scheme-studio/tests/`（目录式）。
Node 24 的默认测试发现规则不识别 `*.spec.mjs` 命名（目录扫描找 0 个文件后把目录当模块运行而报错）。
按工单指定保留文件名 `studio.spec.mjs`，请用上面的点文件名命令；若偏好目录式命令，把文件改名为
`studio.test.mjs` 即可，两者任选其一。

## 迭代 5：填参数 → 程序生成 Word → 在线编辑 → 保存回传 → 下载留档

零 AI 全程序链路（规格 `architect/specs/scheme-generation-spec.md`）：

1. **生成门槛**（迭代 5 调整）：必填格（非 AI 项）填满即可生成；AI 项格可留空。
   计数提示区分为「必填 n/m · AI 项 k（可留空）」；缺项时提示还差哪些必填格（`gateState`）。
2. **生成器**（`generate.mjs`，零依赖 node:zlib）：docx=zip，EOCD→central directory 精确解包
   （按 CD 尺寸取数，规避数据描述符位；跳过目录条目；保留 UTF-8 文件名标志）→ 占位符替换 →
   全部条目 deflateRaw 重打包。替换范围仅 `word/document.xml` 与 word 下的 header/footer 部件：
   必填项（`{{}}` 项与 `[]` 项）填表单值（XML 转义），AI 项有值替换、无值保留原样标记（诚实原则）；
   只替换清单登记的标记串，正文普通方括号文字不误伤。Word 把 `{{疾病}}` 拆进多个文本片段的
   情况先做跨片段合并（占位符整体归首个涉及片段，其余片段移除对应部分、保留后缀与全部
   run/段落标记），三个 fixture 覆盖碎片在句中/跨样式/连续多个。
3. **在线编辑**：右栏切入 WordCraft v0.18.1 iframe（`?host=parent&author=售前方案台`）。
   `wordcraft:ready` 后逐个 fetch 字体 → base64 → `font.add` 注入（已内建的字体自动跳过，
   不阻塞）→ fetch 生成品字节 → `wordcraft:open` 送入编辑器。编辑器提供原生 Word 能力：
   批注/修订/接受拒绝/样式/表格/页眉页脚/导出 PDF。`wordcraft:save`（编辑器内 Ctrl+S）回传
   字节 → `POST /api/save` 落盘同一 output 文件并刷新下载链接；`wordcraft:dirty` 显示未保存提示；
   `wordcraft:failed` 显示启动失败（需 WebGPU/WebGL2）。
4. **下载**：右栏「下载」= 生成品的直接下载链接（`<a download>`，保存后带时间参数绕缓存）。

### WordCraft 来源与授权

- [storytold/wordcraft](https://github.com/storytold/wordcraft) v0.18.1 官方 release 原样拷入
  `wordcraft/`（未改一字，含其 MIT / Apache-2.0 双许可与第三方 OFL 字体许可文件）。
  排除了 lead 验收用的 test-host.html 与 sample.docx。
- `fonts/`（simsun.ttc/msyh.ttc/Deng.ttf/times.ttf）取自本机 Windows 系统字体，仅用于本轮
  链路验证。**微软字体随 Windows 授权，不宜随服务分发——正式部署前必须换开源中文字体**
  （思源宋体/黑体等），见规格 §6；仓库内字体文件暂不入提交。

## 本轮边界（未接通清单）

- 参数格的「✦ AI 起草」按钮（AI 参数格才有）：点击后短暂显示进行中并恢复，
  随后给出灰色说明「AI 能力待接通：本轮只交付前端，按钮不产生真实结果」，不伪造任何内容。
- 左栏「数据调研」「文献调研」「AI 自由问」：点击只弹页面内提示「未接通」。
- 研究类型下拉由 52 条真实清单的模块词推导；数据方向下拉的清单本身无数据集字段，
  未命中的值（NHANES/GBD/SEER/GEO/GWAS）在页面上标注「(0)」，MIMIC 命中 1 条，TCGA 命中 2 条。
- 部分项目符号字符仍缺符号字体（编辑器状态栏提示 fonts not installed），不影响正文阅读；
  正式部署换开源字体时按 `font.missing` 清单补齐。

## STEP 2：模板是唯一出题人（迭代 3）

固定「疾病/表型/数据集下拉」三格已删。STEP 2 的格子 = 所选模板的全部待填参数
（curlyVars + userMarkers + aiMarkers）逐一成格，一一对应：无遗漏、无自创。
唯一例外（STEP 2 工单 2026-11-25）：数据集个数键 `[1个]`/`[2个]`/`[3个]`
（`DATASET_COUNT_PARAMS`）不再成格——不渲染、不计必填、不计数；生成时若模板
仍含这些键，用「训练集条数+验证集条数」自动填（`trainValTotalOf`），算不出则
诚实保留占位标记并如实提示。
每格下方说明行显示参数原名；AI 标记参数（aiMarkers）成格后带「AI 起草」chip 与 ✦AI 起草按钮。

字段名友好映射（`app.js` 的 `PARAM_NAME_MAP`）：疾病/肿瘤/代谢性疾病→疾病；
疾病1/疾病2→疾病 1/疾病 2；表型→表型/研究焦点；[数据集]→数据集（编号）；
[训练集 1个]→训练集；[验证集 1个]→验证集；
[TCGA-疾病]→肿瘤类型；药物→药物名称；中药→中药名；毒物→毒物来源；
[英文检索式]/[英文检索词]→英文检索式（AI 起草）；[英文名]/[英文]→英文名（AI 起草）；
[某一组织]/[组织]→组织；[id]→文献编号（AI 起草）；[pmid]→PMID（AI 起草）；未知参数按原名兜底。

分组（`PARAM_GROUP_OWNERS`）：疾病类/表型归「通用需求」组置顶；其余参数按
`ANALYSIS_METHODS`（编号 1–11，仅作分组标题，match 沿用网药吸收规则）归入
「分析方法 · X」小节；无格子的方法组不渲染；参数无更精确归属时归模板首个命中方法组。

计数（迭代 5 起按必填/AI 分开口径）：必填 n/m = 非空必填格/必填格总数，AI 项 k（可留空）；
生成按钮按 `gateState(cells, values)`：必填全满即亮，AI 项留空不拦（文档保留占位标记）。

## 纯函数（供测试 import）

`app.js` 导出（浏览器与测试共用同一实现）：
- 筛选/解析：`filterTemplates(list, {type, source, query})`、`parsePrice(fileName)`、
  `countFilled(values)`、`parseTier(fileName)`、`optionLabels(options, manifest)`、
  常量 `TYPE_CATEGORIES`、`SOURCE_OPTIONS`
- 标记工具（历史交付，保留）：`markersOf(template)`、`markerMatches(name, fieldKey)`、
  `computeFillCount(template, values)`
- 参数成格（迭代 3）：`ANALYSIS_METHODS`、`paramCellsOf(template)`、
  `computeParamCount(template, values)`、`DATASET_COUNT_PARAMS`、
  `isDatasetCountParam(param)`（STEP 2 工单 2026-11-25：数据集个数键排除）
- 数据集个数补偿（STEP 2 工单 2026-11-25）：`isTrainOrValGroupKey(groupKey)`、
  `trainValTotalOf(groupValues)`（训练集+验证集条数；一条没有 → null）
- 生成门槛（迭代 5）：`gateState(cells, values)` → `{requiredTotal, requiredFilled, aiCount,
  missing, canGenerate}`

`generate.mjs` 导出（零依赖，node:zlib）：
`parseZip(buffer)`、`buildZip(entries)`、`mergePlaceholdersInXml(xml, markers, resolve)`、
`generateDocx(templateBuffer, meta, values)`（values 以参数原名为键，AI 项同键）。
