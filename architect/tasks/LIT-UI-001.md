# LIT-UI-001 — 文献计量学接入左右栏（与 GBD/答疑同形）

状态：已冻结待分派。来源：用户指出「文献计量学不都是和 GBD 那样在侧边栏吗」；`architect/tasks/MOD-LITERATURE-001.md`（Host 已验收）；`architect/audits/ACCEPT-QA-LIT-2026-09-12.md`。

## 交付结果

左栏「文献计量学」从「未接入」变为「已接入」，点击后右栏打开文献工作区：输入主题 → 调真实 `taolu_literature_feasibility` → 展示文献量、覆盖判定、候选文献、相似选题、结论与限制。形态与 GBD／方案答疑完全一致，**不新建独立界面、不新增客户端到 Host 的直连**。

## 现状（已确认事实）

- Host 工具已在真实组合中（`taolu-literature-host` 行，`--dump-config` 已验证）；真实 PubMed 调用已端到端验收。
- 客户端仍标记 `bibliometrics: 'not_connected'`（`modules.ts:30`），无页面类型、无工作区、无工具行；`tool.call.toolview` 未注册该工具（真实轮次里显示的是通用卡）。
- 已验收的投影：`taoluLit`，含 `status/outcome/topic/query/volume/duplicateCheck/topArticles/similarTopics/conclusion/limitations/source`（`packages/taolu/tool-literature/src/wire.ts`、`types.ts`）。

## 冻结的界面结构（照 GBD/QA 已验收形态）

- 左栏：`bibliometrics` → `connected`；点击 `openTab(TAOLU_LIT_KIND)`。
- 右栏页面类型 `taolu-lit`（非 defaultPage；默认页仍是 GBD）。顶部说明行；输入区（主题，上限照 Host 的 `maxQueryChars`）；主按钮「开始文献调研」；空态；结果区按序：本次运行状态徽章 → 文献量（含来源 locator 与检索时间）→ 覆盖判定（`evidenceLevel` 四值的**中文**标签，且明确「不是重复确认」）→ 候选文献列表（PMID／标题／期刊／年份，上限照 Host）→ 相似选题（topic／命中数／比值）→ 结论 → 限制。
- 提交路径必须复用既有会话输入通道（`useInput`/`inputActions`），组合一条**按词典本地化的**用户消息并点名 `taolu_literature_feasibility`（与 GBD／方案答疑同形；界面语言与请求语言是两件事）；**不得**新增 Remote/HTTP/直连。
- 中栏：`tool.call.toolview` 为 `taolu_literature_feasibility` 注册细进度行（形态照 `GbdToolRow`）。
- 页面通过 `useProjection('taoluLit')` 读结果；只呈现投影真实字段，缺字段如实留空。

## 必须遵守

- 类型只经 `@deepseek-ai/dsh-tool-literature/types` 以 `import type` 引入；客户端不得运行期 import Host 包（跨包运行时值禁止）。
- 全部文案走 typed 字典（zh 为键集真源），中英成对；颜色走既有 token/字面值规范；无新 slot 声明。
- 提交前保护：composer 有草稿、附件或提交中时不覆盖，并给出提示（沿用既有 `composerIsFree` 语义）。
- 计算器/上限：输入字符上限作为**面板副本**并与 Host 的 `maxQueryChars` 对齐（测试钉住）；不承诺适用于任意更低部署值。
- 结论段直接呈现 Host 返回的结论文本；**不做机器翻译**。

## 逐文件授权（唯一写入者：59b788bc）

| 文件 | 操作 | 唯一目的 |
|---|---|---|
| `packages/client/ui-taolu-research/src/client/modules.ts` | 修改 | `bibliometrics` 置 connected；新增 `TAOLU_LIT_KIND` |
| `packages/client/ui-taolu-research/src/client/lit-view.ts` | 新增 | 纯映射：投影 → 视图（状态、四值标签键、数目上限） |
| `packages/client/ui-taolu-research/src/client/LitWorkspace.tsx` | 新增 | 页面读取 + 纯工作区组件 |
| `packages/client/ui-taolu-research/src/client/LitWorkspace.module.css` | 新增 | 该工作区样式 |
| `packages/client/ui-taolu-research/src/client/LitToolRow.tsx` | 新增 | 中栏细进度行 |
| `packages/client/ui-taolu-research/src/client/index.ts` | 修改 | 注册第三个页面类型与页面体、工具行、导航动词 |
| `packages/client/ui-taolu-research/src/client/ModuleNavigator.tsx` | 修改 | 增加文献模块的打开动词 |
| `packages/client/ui-taolu-research/src/client/faces.ts` | 修改 | 注入面增加 `onOpenLit` |
| `packages/client/ui-taolu-research/src/client/locales.ts` | 修改 | 中英成对新增文案 |
| `packages/client/ui-taolu-research/tests/lit-view.client.spec.ts` | 新增 | 映射与四值标签 |
| `packages/client/ui-taolu-research/tests/lit-workspace.client.spec.tsx` | 新增 | 空态/运行/成功/无结果/conditional/失败/上限/保护 |
| `packages/client/ui-taolu-research/tests/lit-tool-row.client.spec.tsx` | 新增 | 四态细进度行 |
| `packages/client/ui-taolu-research/tests/browser-plugin.client.spec.tsx` | 修改 | 第三个页面类型与工具行的注册/释放 |
| `packages/client/ui-taolu-research/tests/taolu-research-panel.client.spec.tsx` | 修改 | 导航器现有一个模块从「未接入」变为可点 |
| `packages/client/ui-taolu-research/tests/panel-copy.client.spec.ts` | 修改（若受影响） | 字典契约同步 |
| `packages/client/ui-taolu-research/README.md` / `.zh.md` / `.i18n.yaml` | 修改/重录 | 记录第三个已接入模块与其页面类型 |
| `packages/extensions/cordis-client-runner/src/client/slot-catalog.ts` | 生成 | 仅以既有生成器重生成占用人 |

只读：`packages/taolu/tool-literature/**`（Host 已验收，不得改）、`ui-sidebar*`、`ui-conversation`、`ui-chat`。
禁止：所有未列文件；Host 核心；契约（wire/工具名/投影键）；`docs/*`（本卡不改契约）；服务重启。

## 复杂度预算

生产文件 ≤9（3 新增 + 6 修改）；测试 ≤6；文档 3；生成物 1。新增业务状态 0（只读既有投影）、模型调用 0、持久工件/DB 0、Scheduler 0、公共接口/新 slot 0。子代理：1 实现者 + 1 独立审查者。

## 验收场景（五组，全部满足即停止）

1. 左栏「文献计量学」显示已接入且可点；点击打开右栏文献工作区；GBD 仍是默认页；无「本轮模块」式范围宣称。
2. 输入英文主题提交 → 消息点名 `taolu_literature_feasibility`；composer 有草稿/附件/提交中时拒绝并提示。
3. 投影成功时渲染：状态徽章、文献量 + locator + 检索时间、覆盖判定中文标签（且文案明示不是重复确认）、候选文献（≤Host 上限，含 PMID/期刊/年份）、相似选题、结论、限制。
4. `no_results` 与 `conditional`（如未策展中文）各自有独立呈现且不显示为失败；失败显示稳定错误码原文；无伪造错误码。
5. 中栏该工具的细进度行在运行/完成/中止/失败四态正确；插件释放后注册项清空（HMR 安全）。

## 验证命令

包 `vitest`、包 `tsc -b`、`tsc -b tsconfig.client.json`、`tsc -b tsconfig.host.json`、`verify-client-ui-i18n`、`verify-client-packages`、`gen-client-catalog` + `--check`、`verify-md-links`、`verify-md-wrap`、`verify-translation-pairing`（README 对）、`git diff --check`。

完成后停写回报原始退出码；由独立审查者复审；真实验收由架构师在受控构建后用真实 PubMed 轮次验证（不是自验收）。
