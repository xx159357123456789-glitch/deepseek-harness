# SCHEME-MODULE-001：侧边栏「方案设计」轻量入口 + 方案设计 skill

状态：**已批准派发**（用户 2026-09-15「安排子agent 都干了吧」）。**R2 修订**：吸收独立复审 M1–M8 与 N1–N9 全部意见（复审记录见会话）；核心变化 = M2(a) 路线：**skill 单源放已挂载的 `assets/taolu/skills/`，零新增注册面**。日期：2026-09-15。

## 0. R2 前提更正（取代原 §1.3-1 与 §3-S3 旧根因段）

四个入口预设的 `skill-filesystem` 行**不是裸行**：yunying:176 / shouhou:176 / shouqian:213 / fangan:226 均已有 `config.customSkillDirs: !!js "process.env.TAOLU_SKILL_ROOT ? [process.env.TAOLU_SKILL_ROOT] : []"`（该接线 2026-09-15 22:48 落地，晚于本卡初版；架构师已收编该无主事实——见 tasks.md 收编行）。`architect/launch/start-taolu.ps1:130-134` 将 `TAOLU_SKILL_ROOT` 默认指向 `assets\taolu\skills`，生产启动器指绝对路径；`assets/taolu/skills/README.md` 声明该目录为 taolu 全部业务技能的唯一正本根，维护规则 3 本要求新技能在此登记。**因此：skill 放 `assets/taolu/skills/scheme-design.md` 即被四个出货入口原样发现，不需要任何 yml、环境变量或启动器改动。** 环境变量须在启动前设置（config 构造期读取，不能热生效）——这是既有接线语义，不是本卡新约束。

## 1. 目标形状

**S1 模块注册行**：`modules.ts` 增 id `scheme-design`、`TAOLU_MODULES` 行、`MODULE_LABEL_KEYS`/`MODULE_DESCRIPTION_KEYS` 键；中文名「方案设计」，英文名 `Scheme design`；**新增第五分组 `'design'`**（`TAOLU_MODULE_GROUPS` 末尾 + `GROUP_LABEL_KEYS` 键 + `navigator.group.design` 文案），并**同 PR 修订分组轴 JSDoc**（`modules.ts:27-42` 的"the research direction"表述改为如实描述：该轴是工作台的呈现分组，不只限研究方向——「方案设计」不是研究方向，入组即须修此契约）+ 补 `ModuleState.tsx:45-55` 的 `MODULE_GLYPHS`（`satisfies Record<TaoluModuleId,…>` 会强制）。

**S1 契约修订（同 PR，M5）**：`rowState` 对 `availability !== 'connected'` 一律禁用，故本模块取 `connected`；其成立理由与契约修订一并落 PR——`modules.ts:24-25/52-60` 的 connected JSDoc 扩充为「命名一个会话可调用的 Host 能力，或本工作台自己注册的常驻页面（页面-only 模块无需部署输入即在场）」；`README.md` 的「Ten registrations」「All three types are pages」等计数句同步更新（新增第四种 page kind 后失真）。`newBusinessStates=0` 不变：不新增第三态。

**S2 右栏只读页面**：新 page kind `TAOLU_SCHEME_KIND = 'taolu-scheme'`（经 `ctx.sidebarRightTabs.register` 注册，kind 为自由字符串，无外部登记点——N8）；页面组件（控件只用 ui-primitives catalog 内的 `Input`/`Button`/`Modal` 等）；`faces.ts` opener 动词照 `onOpenGbd/onOpenQa/onOpenLit` 形式。页面内容（用户已定）：46 份模板按 manifest 的 `level1` 五类分组（`level1` 恰 5 值：14DAY/单细胞/孟德尔+转录组/网络药理学/转录组；`level2` 仅 肿瘤/非肿瘤 作二级）；选中模板渲染变量面——`curlyVars` 与 `userMarkers` 给可编辑输入（不校验、不持久化、不提交），`aiMarkers` 只读并标注「AI 生成，本轮未接入」；底部禁用「生成方案」按钮写明禁用原因。「无提交路径」是行为断言：断言 composer 提交动作与 remote/fetch 调用次数为 0（`index.ts:21-23` 已声明不接 Remote 边），不是只查 DOM。

**S3 skill（M2(a)/M7）**：`assets/taolu/skills/scheme-design.md`，**单源，全仓仅此一份**；frontmatter 三键齐（`name: scheme-design` 与文件名一致、`description`、`whenToUse`——缺 name/description 会被 `skill-filesystem` 静默丢弃）+ 四段式（何时用/怎么解读/绝不说什么/示例问句含越界反例），§二/§三/§四与 `geo.md` 同构；不含本轮不具备的能力承诺。同步登记进 `assets/taolu/skills/README.md` 的技能清单/命中映射表（该目录维护规则 3）。本轮**不**建 `.agents/skills/` 派生副本（与「全仓唯一」断言冲突，此偏离在此记录，N7）。

**S4 零注册面改动**：`tsconfig.client.json` 聚合、`packages/bundle/web-app/cordis.patch.yml`、`web-app/package.json`、**四个预设 yml** 全部字节不变（以冻结基线指纹判定，非对 HEAD——N6，基线前架构师已给 tsconfig.client.json 加过一行 include）。

## 2. 明确不做

不生成、不导出、不调用模型、不做 AI 填空；输入不校验、不持久化、不提交。不新增任何 Host 工具、Cordis 服务、Session 事件、数据库表、依赖。不移植源项目 Python/FastAPI/docxtpl。不新开 client 插件包。不做上传/后台/历史/鉴权。不改 `assets/taolu/skills/` 既有 14 份技能的任何一字。不动 `TAOLU_SKILL_ROOT` 接线与两个启动器。

## 3. 硬性约束

不动 `packages/taolu/**`、Host 核心、`apps/**`、其它客户端包。每个导出有 JSDoc（含 `@param`/`@returns`），注释英文。产品文案只走本包 locale 字典（`verify-client-ui-i18n` 强制）。新文件单引号（D1 曾因双引号被 run-oxlint 判 450 处驳回）。

## 4. 验收（可机械判定）

- **V1 入口与空态**：`modules.ts` 新行出现在侧边栏模块选择器；`availability: 'connected'` 且 JSDoc/README 契约同 PR 修订；未选入口/Session 缺失时该行禁用与其它模块一致；打开后右栏渲染模板库页，不崩不白屏。
- **V2 页面数据与输入面**：46 条按 `level1` 五类分组；选中模板后 `curlyVars`/`userMarkers`/`aiMarkers` 与 `assets/scheme/manifest.json` 该模板三数组**逐项相等**（指名一个模板逐项比较）；输入初始为空、无校验无持久化；aiMarkers 只读带标注；生成按钮 `disabled` 且写明原因；composer 提交/remote/fetch 调用计数为 0（行为断言）。
- **V3 无生成无新工具**：diff 内无 defineTool/ctx.tools 注册、无服务、无 Session 事件、无生成/导出端点（搜索证据）。
- **V4 skill 真被发现**：`scheme-design.md` 全仓唯一（断言无第二副本）、frontmatter 三键齐、四段齐；`assets/taolu/skills/README.md` 清单已登记；`packages/bundle/taolu-web/tests/entry-composition.spec.ts` 扩展一条断言：既有四预设组合 + `TAOLU_SKILL_ROOT` 指向 `assets/taolu/skills` 时，会话 skill 目录含 `scheme-design`（该文件进账本/allow）。
- **V5 门禁与不越界**：`verify-client-ui-i18n` 0；client `tsc -b` 0；包 bundle 成功；`pnpm vitest run packages/client/ui-taolu-research` 0 且**新页面组件/CSS 被新 spec 覆盖（per-file 100%）**；`verify-translation-pairing`（README 三件套 + Agent Note 三件套）0；新文件 lint 0；`src/**` 无 emit 残留；S4 三处 + 四预设 yml 相对冻结基线指纹不变；本卡改动点名文件集：`modules.ts`、`faces.ts`、`index.ts`、`locales.ts`、`ModuleNavigator.tsx`、`ModuleState.tsx`、新页面组件+css、README 三件套、新页面 spec、`tests/browser-plugin.client.spec.tsx`（page type 名册与动词 inject 断言需加第四类型）、`tests/module-picker.client.spec.tsx`、`tests/taolu-research-panel.client.spec.tsx`。

## 5. 账本与 allow（恰等）

1. `packages/client/ui-taolu-research/`（production，包内全部改动，含 V5 点名文件集）
2. `assets/taolu/skills/scheme-design.md`（documentation，新增）
3. `assets/taolu/skills/README.md`（documentation，登记新技能）
4. `packages/bundle/taolu-web/tests/entry-composition.spec.ts`（test，扩展 V4 断言）
5. `.agents/notes/implemented/feature/2026-09-15-scheme-design-module.md` + `.zh.md` + `.i18n.yaml`（documentation，Agent Note 三件套）

复杂度预算（单位=账本条目，M8）：productionFiles=1（恰 production 条目数）、writingAgents=1（impl-scheme-module）、newPersistentArtifacts=1（skill 资产）、newPublicInterfaces=0（N1：page kind/opener 全在包内闭环，`TaoluNavigatorInjected` 为 workspace 共享类型，无模型可见或跨进程接口）、newBusinessStates=0、newModelCalls=0、newSchedulers=0。基线前包内既有 13 个脏文件属并行写入者（DEC-033 归因），验收按 V5 点名文件集判。入口条件：复审者已复核 `tsc --noEmit` 退出 0，阻塞不可复现。

## 6. 停止条件

1. 需要引入运行时/新依赖 → 停止并报告。2. 需要新增 Host 工具/服务/Session 事件 → 停止并报告。3. 需要新开 client 包或改 S4 任何一处注册面 → 停止并报告。4. 需要动 `TAOLU_SKILL_ROOT` 接线、两个启动器或既有 14 份技能 → 停止并报告。5. 需要改动账本/allow 之外的文件 → 停止并报告。

## 7. 报告要求

V1–V5 每项原始输出与退出码；改动文件清单（`git status --porcelain` 原文）+ 基线前脏文件逐条归因；skill 落点与 frontmatter 原文；未达成项如实标注。
