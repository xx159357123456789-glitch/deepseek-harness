# 售前方案台 · 方案设计（独立前端）

照设计稿 `architect/prototypes/2026-11-17-scheme-design-saas-form.html` 实现的独立前端外壳。
数据来自 `assets/scheme/manifest.json`（52 条真实清单，只读；2026-11-18 入库 6 份标准化新模板）。默认方案设计页使用原生 JS。

## Pi 答疑与工作台

按 [Pi 说明](../apps/qa-pi/README.md) 安装独立依赖并配置答疑所需的 TEAM_* 环境变量。将 SQTL_PI_CONFIG 设为工作台 JSON 配置的绝对路径，再启动 serve.mjs。publicOrigin 必须与 TEAM_EXPECTED_ORIGIN 相同并使用 HTTPS。配置独立持久 root 和授权工具。默认配置账号 digest。单账号由网关认证时按 [Pi 启动说明](../apps/qa-pi/README.md#启动) 设置 browserAuth 和 gatewayAuth。反向代理需保留 Host、Origin、Cookie、查询字符串、流式响应及 /api/remote.mux 的 WebSocket 升级。未设置 SQTL_PI_CONFIG 时主站隐藏两个入口，无需加载 Pi。

员工从 /hermes-qa/ 进入，未登录时跳转至飞书授权页，回调路径为 /hermes-qa/team/callback。工作台从 /workbench/ 进入，默认使用独立的 /login 和 /logout。/api/qa/me、/api/qa/sessions、/api/qa/sessions/{id}/chat 以及 team/、relay/ 别名通过 307 跳转到原 Cookie 路径。客户端须跟随同源跳转，写请求携带 CSRF 令牌。未登录的会话 API 返回 401。旧版文档答疑接口仍未挂载。

## 数据集调研

调研结果的归类目标来自当前方案表单的数据集字段。结果是离线粗筛登记，不代表在线核实；疾病、临床、预后、组织及测序类型条件在配额前共同过滤。选中数据集后逐项在线复核，用户查看文献、来源、风险和样本分组并确认或编辑 GSM 成员后才回填。部分或失败结果需明确知情，离线分组不冒充文献证实。模板清单在服务启动时加载，修改清单后需重启服务。

再次确认同一目标下的数据集时，已确认行及分组记录会一起更新；若该行已手动改写或不是此前确认的行，系统提示先处理原行，不静默覆盖。

最终确认的分组随生成请求发送，服务端核对模板目标、核验记录、样本成员和表单文本。历史采用的分组仅在成员仍属于当前核验样本时可选用；用户也可自行建立、增加或删除分组。弹窗可展开样本标题和原始特征；正文只显示组名和 GSM 记录数，不将记录数视作独立受试者数。DOCX 落盘后才保存用户采用记录；保存失败时保留文档并提示未保存。表单内容与确认快照不一致时需撤销失配记录或重新核验。优选库默认位于 `scheme-studio/data/dataset-preferred.sqlite`，其中的用户采用记录不等同于文献认证。

同一页面内，调研关键词、实际检索类型及疾病、肿瘤、代谢性疾病、表型、研究焦点、药物、中药、毒物、临床、预后和组织类字段共同决定结果缓存；数据集、英文名和其他生成字段不参与。真实需求不变时，关闭后重新打开或回填数据集均不重新调研，点击「重新调研」才刷新；真实需求变化则重新检索。成功保存采用记录后仅失效该 GSE 的在线核验缓存，下次选择时重新向服务端读取历史。实际调研请求相同时结果可跨方案复用，勾选仅在同一方案及目标内恢复；刷新页面后缓存不保留。

## 字段归属

`field-contracts.js` 按模板 ID 与原始标记登记字段含义、来源、提示、AI 起草和 GEO 调研资格。TCGA 与 MR 编号不走 GEO 调研。FAERS 将药物英文名、商品名和通用名分为三个手填槽；两份 14DAY 网药模板将 `[英文名]` 明确为 `[疾病英文名]`。不明 `[id]` / `[pmid]` 保持原标记、手填和 HOLD，不编造实体或编号。

`field-template-checklist.json` 覆盖 54 个模板和每个实际标记的正文上下文、表单显示、来源及生成用途。它标记可供独立复核或 HOLD，不改变台账准入，也不表示科学有效性已通过。

## 7+转录组MR：结局弹窗、GTEx多选与独立GEO

仅7+模板迁移为三个显式用户标记：`[MR结局数据集]`、`[GTEx组织]`、`[转录组数据集]`。MR弹窗和GTEx组织不会参与GEO需求或回填组。其余五个同族模板未迁移，10+概述38种与原表48项的差异未作裁定。

- `mr-fields.js` 定义选择事务与统一文本。MR弹窗检索、切来源、翻页不清空草选；恰好两个不同结局确认后才回填。取消、关闭或Escape不修改已确认值。UKB不同性别保留各自记录键，但同一来源同ID不能用性别变体凑两个结局。
- 确认值统一四段格式：`来源，ID，表型原文，人种`（两个结局「；」分隔）。EBI人种保留原表人群原文（去前导样本量，多人群串原样）；EBI无人群值如实「未提供」；FinnGen/UKB原表无人群列，`European` 为 owner-set default（2026-12-02 业主裁定）。性别仅非both_sexes分层时加尾注`（female）`/`（male）`；表型用目录原文不翻译。
- `mr-ui.js` 提供与GEO相同视觉的弹窗、GTEx表单多选，以及生成预览重新绑定。全血固定保留一次，额外组织可检索、勾选和移除。组织ID为原表英文名，中文按原表原样展示；13个细分脑组织不合并，不再由AI自由起草。
- `mr-catalog.mjs` 从独立 `data/mr-catalog/` 快照读取。`GET /api/mr-catalog?source=ebi|ukb|finngen&query=...&page=1&pageSize=25` 按疾病英文名或编号检索，页上限100条；`GET /api/gtex-tissues` 返回48项组织。空结果、缺失元信息与目录读取失败均明确反馈，不访问旧MR服务、不运行MR、不下载GWAS。
- `mr-recommend.mjs` 提供弹窗内AI推荐：`POST /api/mr-recommend {disease}`。仅用户点击触发；一次点击最多两个模型请求（检索词转译、候选排序，失败或无候选时提前结束；接线同GEO调研 llmFactory，缺省 defaultLlm）；服务端先本地三目录真实检索，模型把中文转英文检索词并重排逐条给理由，返回≤5条；每条key必须过 `catalog.lookup` 防幻觉闸，编造丢弃并在界面明示丢弃数，全部编造降级本地规则排序。模型失败/超时/关闭诚实降级为本地规则排序（权重来自检索实验），中文输入降级时明示「需模型转译，当前英文检索」；欧洲默认过滤（EBI population含European，FinnGen/UKB按业主默认）。
- 生成请求新增 `mrSelections`（两个稳定记录键）与 `gtexTissues`（英文组织ID数组）。服务端按本地目录重新解析并生成MR/GTEx正文，忽略客户端伪造显示文本；GEO继续沿用 `datasets` 和 `datasetSelections`。预览与Word分别填入三个标记，pQTL的decode冰岛队列保持原文。

离线导入只在维护时执行：`node scheme-studio/scripts/build-mr-catalog.mjs <已安装xlsx模块绝对路径> <三张原表目录> <GTEx原工作簿> <快照输出目录>`。工具不安装依赖、不修改原表、不保存下载URL。`coverage.json` 记录原表摘要、有效条数、无效ID、重复ID分层及元信息缺失；快照随应用提供，正常运行不依赖桌面或旧工作台路径。

聚焦测试为 `tests/mr-fields.test.mjs`、`mr-catalog.test.mjs`、`mr-ui.test.mjs`、`mr-routes.test.mjs`。DOM测试使用现有jsdom，可通过 `MR_TEST_JSDOM_MODULE` 指向已安装模块；HTTP测试可通过 `MR_EVIDENCE_DIR` 保存合成Word及值一致性记录。这些测试不代替BrowserOS和WPS可见验收。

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
