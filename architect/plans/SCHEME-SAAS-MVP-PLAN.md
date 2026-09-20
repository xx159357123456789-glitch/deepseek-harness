# 方案设计轻量 SaaS MVP 计划（派工单，2026-09-15）

状态：**提案，等待用户批准**（逐行批注中）。来源：用户要求「在侧边栏加一个轻量 saas，skill，模板迁移，边界」，并确认模块名**方案设计**、模板按原五类目录分组、入库路径 `assets/scheme/templates/`、同意拆两张卡；用户授权"生成暂不接"，并选择"把变量输入做出来，但生成按钮禁用"。

格式遵循 [`ARCHITECT.md` §计划格式](../ARCHITECT.md)：**一行 = 一次派发 = 一个子 agent**，整份计划是一张派工单。需求条目见 [REQ-SCHEME-001..004](../requirements.md)。

## 1. 目标

在「售前方案agent」产品的侧边栏模块导航与模块选择器里出现一个名为**方案设计**的模块，点开在右栏浏览 46 份方案设计模板（按原五类目录分组）及每个模板的三类标记：`{{变量}}` 与用户填写标记渲染为**可编辑输入**，AI 生成类标记**只读**并标注未接入，页面底部一个**禁用**的「生成方案」按钮并写明禁用原因；同时交付一份四段式 skill。**本轮不接入生成与导出**——输入不校验、不持久化、不提交。

## 2. 计划与预期结果

| # | 子 agent | 本次负责的任务 | 限定改动的文件（越界由代码拦截） | 预期实现的功能 | 上游依赖 | 验收（TDD） | 批注 |
|---|---|---|---|---|---|---|---|
| D1 | `impl-templates` | 把 46 份方案设计模板迁进仓库，并交付一份**由模板本身复算**的标记清单 | `assets/scheme/templates/14DAY/`<br>`assets/scheme/templates/转录组/肿瘤/`<br>`assets/scheme/templates/转录组/非肿瘤/`<br>`assets/scheme/templates/单细胞/肿瘤/`<br>`assets/scheme/templates/单细胞/非肿瘤/`<br>`assets/scheme/templates/网络药理学/`<br>`assets/scheme/templates/孟德尔+转录组/`<br>`scripts/gen-scheme-manifest.ts`<br>`scripts/gen-scheme-manifest.client.spec.ts`<br>`assets/scheme/manifest.json`（生成物）<br>`packages/client/ui-taolu-research/src/client/scheme-manifest.generated.ts`（生成物） | 仓库内 46 份模板、按 7 个目录分组计数正确；`manifest.json` 46 条、`relativePath` 唯一、三类标记数组的**黄金事实被钉住**（不是"字段存在即过"）；生成脚本零新依赖、导出纯函数供 spec 调用；幂等=真的重新读盘并重新序列化两次后逐字节相同；客户端数据面被 spec 加载（同时满足覆盖率门禁对"被 include 的 src 文件必须被加载"的要求） | **立即** | 先写 `scripts/gen-scheme-manifest.client.spec.ts` 并贴失败输出，再实现到 `pnpm vitest run scripts/gen-scheme-manifest.client.spec.ts` 退出 0。断言**只读仓库内的 `assets/scheme/templates/**`**（不得依赖被 gitignore 的源副本，否则干净 clone 必红或假绿）：①计数 46 与 7 组分组计数；②对排序后的 `relativePath`+`sha256` 列表取一个**黄金 SHA-256 常量**整表比对，并逐条比对 `bytes`；③`relativePath` 46 个互不相同；④**指名一个模板**逐项比对 `curlyVars`/`userMarkers`/`aiMarkers` 三个数组，并断言带这两类标记的模板数下限；⑤`import` 生成物 `scheme-manifest.generated.ts` 并对它本身断言（导出的常量名必须是 `SCHEME_MANIFEST`，不得用 `…Labels`/`…Text` 这类会触发 i18n 硬编码检查的命名）；⑥幂等断言必须重新读盘并重新序列化两次再比字节。与只读源副本的逐文件哈希比对写在实现者报告里，不进 spec；⑦标记提取**先按段落拼接 `<w:t>` 再匹配**（Word 会把标记拆到多个 run，源项目 46 份里 33 份触发），spec 至少断言其中一个被拆分的模板能提取出非空标记（该模板由实现者在报告里指名并给证据）；⑧生成物文件头带 JSDoc（`verify-export-jsdoc` 会跑） | — |
| D2 | `impl-module` | 在侧边栏加「方案设计」轻量入口（模板库 + 变量输入面，生成按钮禁用），交付方案设计 skill **并把 skill 接上** | `assets/scheme/skills/scheme-design.md`<br>`packages/bundle/taolu-web/presets/yunying/agent.cordis.yml`<br>`packages/bundle/taolu-web/presets/shouqian/agent.cordis.yml`<br>`packages/bundle/taolu-web/presets/fangan/agent.cordis.yml`<br>`packages/bundle/taolu-web/presets/shouhou/agent.cordis.yml`<br>`packages/client/ui-taolu-research/src/client/modules.ts`<br>`packages/client/ui-taolu-research/src/client/faces.ts`<br>`packages/client/ui-taolu-research/src/client/index.ts`<br>`packages/client/ui-taolu-research/src/client/locales.ts`<br>`packages/client/ui-taolu-research/src/client/SchemeWorkspace.tsx`<br>`packages/client/ui-taolu-research/src/client/SchemeWorkspace.module.css`<br>`packages/client/ui-taolu-research/tests/scheme-workspace.client.spec.tsx`<br>`packages/client/ui-taolu-research/tests/module-picker.client.spec.tsx`<br>`packages/client/ui-taolu-research/tests/taolu-research-panel.client.spec.tsx` | 模块选择器出现「方案设计」；点开右栏渲染模板库与变量输入面：46 条按五类分组；`{{变量}}` 与用户填写标记渲染为**可编辑输入**（不校验、不持久化、不提交），AI 生成类标记**只读**并标注未接入；底部一个**禁用**的「生成方案」按钮并写明禁用原因；**页面不发起任何生成/导出请求**；skill 四段齐且不含本轮不具备的能力承诺；**四个入口预设的 `skill-filesystem` 行都带上逐字相同的 `customSkillDirs` 表达式，指向 `TAOLU_SCHEME_SKILLS_DIR`**；该变量未设时的行为显式定义并写进 README；无新增工具/服务/事件/表/依赖 | **等 D1 完成**（页面数据面是 D1 的 `scheme-manifest.generated.ts`），**且等 `packages/client/ui-taolu-research/**` 的在飞写入者收敛**（2026-09-15 实测该包 13 个脏文件，其中 4 个是本行账本内文件：`index.ts`、`locales.ts`、`module-picker.client.spec.tsx`、`taolu-research-panel.client.spec.tsx`；`tsc -b tsconfig.client.json` 因他人中途状态退出 2） | 先写 `tests/scheme-workspace.client.spec.tsx` 与 `module-picker` / `taolu-research-panel` 的新断言（五类分组计数与总数 46；用户标记渲染为可编辑输入且初始为空；AI 标记只读并带未接入标注；「生成方案」按钮存在且 `disabled`；页面不发起任何生成/导出请求）→ 贴失败输出 → 实现到 `pnpm vitest run packages/client/ui-taolu-research` 退出 0、`pnpm run verify-client-ui-i18n` 退出 0；另断言四个预设的 `customSkillDirs` 表达式逐字相同，并在设好 `TAOLU_SCHEME_SKILLS_DIR` 后确认会话 skill 目录里出现 `scheme-design` | — |
| D3 | `review-P1` | 独立审查 D1：资产完整性与清单可复算 | —（只读） | 结论：可接受 / 需修改 / 阻塞。审查者独立重算哈希与清单，不采信实现者报告 | **等 D1 交付** | 独立复现 D1 的全部断言并给原始输出；与 D2 **并行**（不改 D2 的文件） | — |
| D4 | `review-P2` | 独立审查 D2：入口可用、输入面就位而生成未接、无多余东西 | —（只读） | 结论：可接受 / 需修改 / 阻塞。审查者独立驱动页面断言（含"输入可编辑但不提交"与禁用按钮），并核对 diff 内无工具/服务/事件/表 | **等 D2 交付** | 独立复现 D2 的全部断言；核对 `git status --porcelain` 全部落在 D2 的文件列内 | — |

**并行关系**：D1 → （D3 ∥ D2）→ D4。除 D3 与 D2 这一处外没有真并行；D1 与 D2 串行，因为 D2 的数据面由 D1 产出。

**批注怎么用**：你在「批注」列逐行写意见（直接说"某行批注：…"即可，我落进表里）。批准后该行的任务、限定文件、验收不再变更；要改就出一份新计划，批注只作留痕。

## 3. 边界（代码拦截）

上表「限定改动的文件」列 4 行的并集 = 冻结基线的 `allow`，逐条如下：

```
assets/scheme/templates/14DAY/
assets/scheme/templates/转录组/肿瘤/
assets/scheme/templates/转录组/非肿瘤/
assets/scheme/templates/单细胞/肿瘤/
assets/scheme/templates/单细胞/非肿瘤/
assets/scheme/templates/网络药理学/
assets/scheme/templates/孟德尔+转录组/
assets/scheme/manifest.json
assets/scheme/skills/scheme-design.md
scripts/gen-scheme-manifest.ts
scripts/gen-scheme-manifest.client.spec.ts
packages/client/ui-taolu-research/src/client/scheme-manifest.generated.ts
packages/client/ui-taolu-research/src/client/modules.ts
packages/client/ui-taolu-research/src/client/faces.ts
packages/client/ui-taolu-research/src/client/index.ts
packages/client/ui-taolu-research/src/client/locales.ts
packages/client/ui-taolu-research/src/client/SchemeWorkspace.tsx
packages/client/ui-taolu-research/src/client/SchemeWorkspace.module.css
packages/client/ui-taolu-research/tests/scheme-workspace.client.spec.tsx
packages/client/ui-taolu-research/tests/module-picker.client.spec.tsx
packages/client/ui-taolu-research/tests/taolu-research-panel.client.spec.tsx
```

- 绑定 D1 时其 `allow` 只含 D1 那一列；绑定 D2 时只含 D2 那一列。**越界写入被机制直接拒绝**，不靠自觉。
- 实现者需要越界时**停下打报告**，不得自行扩大范围。
- **禁止清单**：`packages/taolu/**`、其它 `packages/client/**` 包、Host 核心、`apps/**`、`assets/taolu/**`（含既有 7 份 skill 的任何一字）、`tsconfig.client.json`、`packages/bundle/**`、`D:\claude\**`、源副本 `D:\sqtl\.artifacts\**`（只读来源）。
- **不新增**：依赖、Host 工具、Cordis 服务、Session 事件、数据库表、client 插件包。

**派发前必须先钉住的两件事**（否则上表要改）：

1. **清单如何到达浏览器**（**已钉住**）：D1 一次运行同时产出 `assets/scheme/manifest.json`（人读与复算）与客户端包 `src` 内的 `packages/client/ui-taolu-research/src/client/scheme-manifest.generated.ts`（打包数据面）。依据：客户端包 `rootDir: src`，不能引 `assets/` 下的文件；"数据文件放在客户端 src"有既有同款（`packages/client/connection/src/client/fixture.ts`）。覆盖率门禁（`vitest.config.ts:206`：`include: ['packages/*/*/src/**/*.{ts,tsx}']`，`perFile: true` 且四项 100%）对该文件成立的前提是它被 `SchemeWorkspace.tsx` 引入、从而被 D2 的页面 spec 执行——这份责任记在 D2。
2. **选择器分组**（**不阻塞 D1**）：本模块进 `TAOLU_MODULE_GROUPS` 的哪个分组（复用现有四个之一，或新增一个）。两种走法的改动都只落在 D2 的 `modules.ts` 与 `locales.ts` 内，不新增文件；在派发 D2 之前钉住即可。

## 4. 验收（TDD）

| 派发 | 先写的失败测试 | 先红（贴失败输出） | 后绿（贴通过输出） |
|---|---|---|---|
| D1 | `scripts/gen-scheme-manifest.client.spec.ts` | 模板与清单都不存在 → 失败 | `pnpm vitest run scripts/gen-scheme-manifest.client.spec.ts` 退出 0 |
| D2 | `tests/scheme-workspace.client.spec.tsx` + `module-picker`/`taolu-research-panel` 的新断言 | 模块行与页面都不存在 → 失败 | `pnpm vitest run packages/client/ui-taolu-research` 退出 0；`pnpm run verify-client-ui-i18n` 退出 0 |

功能验收（用户可见，全部满足即本增量完成）：

1. 侧边栏模块选择器里出现「方案设计」；点开右栏渲染模板库。
2. 模板库渲染 46 条，按 转录组 / 单细胞 / 网络药理学 / 孟德尔+转录组 / 14DAY 五类分组。
3. 选中一个模板：`{{变量}}` 与用户填写标记渲染为可编辑输入（初始为空，刷新即丢），AI 生成类标记只读并标注未接入；三类标记与 `manifest.json` 逐项相等；「生成方案」按钮存在但 `disabled` 并写明原因；页面不发起任何生成/导出请求。
4. 增量 diff 内无新工具、无新服务、无新事件、无新表、无新依赖、无新插件包。
5. skill 文件存在于 `assets/scheme/skills/scheme-design.md`，四段齐，且不含本轮不具备的能力承诺。

**诚实标注**：现有 7 份 `assets/taolu/skills/*.md` 经全仓检索**没有任何代码引用**，说明它们与本次新增的 skill 一样是"已入库、尚未接线"的资产。本轮 skill 交付**不会立刻被会话里的 agent 看到**；接线是另一张卡，不在本计划内。
