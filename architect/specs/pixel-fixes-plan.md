# 像素差距整改计划（PIXEL-003）

Status: 待用户批准后执行。证据基线：用户三张截图（1920×1032 主界面 / 设置弹窗 / 研究工作台面）+ 源码查证 2026-09-11。

## 错误清单（截图 → 源码证据 → 影响）

### I1 · 右栏默认页是“文件”而不是研究工作台
- 截图 1：右栏打开的是 `文件` 标签（D:\fady 文件列表）。
- 证据：`ui-sidebar-right/src/client/contract/seed.ts:26-33` — 恰好一个 guide 条目时默认页就是它（当前只有 `ui-sidebar-files` 注册）；我们的工作台刻意未注册 guide，所以永远不会成为默认页。
- 影响：用户每次进入都要手动点左栏 GBD 才看到研究工作台，违背预览图“右栏即工作区”。

### I2 · 中栏首屏仍是 DSH 品牌口号
- 截图 1：居中显示“探索未至之境 · 预览版”。
- 证据：`ui-conversation/src/client/locales.ts:79-80`（`hero.headline`/`hero.preview` 共享键）。
- 影响：新产品首屏不像售前调研产品。

### I3 · 首屏输入框占位仍是编码产品文案
- 截图 1：“描述你想要构建的内容, / 调用指令, @ 文件或对话”。
- 证据：同文件 `:19`（`placeholder.hero` 共享键）。
- 影响：与产品定位不符。

### I4 · 设置弹窗控件几乎不可见（对比度缺陷）
- 截图 2：通用设置的权限模式、字号、开关等控件呈空白/近白。
- 证据：`ui-taolu-research/src/client/theme.ts:30-34` 把 `--dsw-alias-bg-layer-1/2/3` 与 `--dsw-alias-bg-overlay` 覆写为 247–255 近白的暖色系，层间对比不足；设置弹窗（surface=overlay、控件=layer）在其上失去可见边界。
- 影响：设置不可用；属真实缺陷，非审美分歧。

### I5 · 左栏模块按钮文字被截断
- 截图 1：按钮只显示“G…”“文…”。
- 证据：`ModuleNavigator.module.css:66-80,107-113` — 单行 flex + ellipsis；270px 侧栏 2 列时单格 ~121px 装不下图标+名称+状态。
- 影响：模块名不可读。

### I6 · 空白新会话显示“已完成”
- 截图 1：“已完成 新会话”带勾选图标。
- 证据：ui-workspace 会话行状态推导把无事件会话也标完成。
- 影响：空会话谎报完成，违背“不伪造状态”。

### I7 · 右栏顶部模块标签/研究页非默认（同 I1 的呈现层）
- 截图 3：研究工作台已能打开且内容基本符合规格（控件区/锁定行/证据分组/产出物空态均在），但靠手动点击且与“文件”并存为并列标签。

## 逐文件改进计划

### A. 右栏默认页 = 研究模块工作台
1. `packages/client/ui-sidebar-right/src/client/tab-registry.ts`：`SidebarRightTabDefinition` 新增可选 `defaultPage?: boolean`；注册第二个 `defaultPage: true` 的类型时报错（至多一个）；JSDoc 写明默认页契约。
2. `packages/client/ui-sidebar-right/src/client/contract/seed.ts`：`defaultSeed` 优先返回声明 `defaultPage` 的类型；无声明时保持现有 guide 规则；新增单元测试（声明优先 / 无声明回退 / 双声明拒绝）。
3. `packages/client/ui-sidebar-right/src/client/stores.ts`：播种路径无需改（已按 seed）。
4. `packages/client/ui-taolu-research/src/client/index.ts`：page type 注册加 `defaultPage: true`。
5. `packages/client/ui-sidebar-right/README.md`(+zh+i18n)：Default pages 段落更新；配对重录。
6. 既有断言默认页为 Files 的包内测试改为新默认或显式种子。

### B. 中栏首屏文案
7. `packages/client/ui-conversation/src/client/locales.ts`：`hero.headline` → “售前方案 Agent”（zh）/“Presales Solution Agent”（en）；删除 `hero.preview` 键及其全部消费点（同步 Skeleton 与 skeleton.client.spec.tsx:478-544 断言）；`placeholder.hero` → “请输入问题，或粘贴相关内容…” / “Ask a question or paste relevant content…”。
8. `packages/client/ui-conversation/README.md`(+zh)：Model Experience/文案契约处若提到 hero 文案则同步；配对重录。

### C. 设置弹窗对比度修复
9. `packages/client/ui-taolu-research/src/client/theme.ts`：暖白层级改为有可见落差的值（bg-base `rgb(253,251,246)`；layer-1 `rgb(255,255,255)`；layer-2 `rgb(246,243,235)`；layer-3 `rgb(238,234,223)`；overlay `rgb(255,255,255)`），保证弹窗 surface 与控件有明暗差；dark 值保持近黑层级。
10. 新增回归测试（真实 ThemeRuntime）：断言 light 方案下 `bg-overlay` 与 `bg-layer-2` 的亮度差 ≥ 阈值（用相对亮度公式），防再次趋同。
11. 验收方式：设置弹窗真实浏览器截图人工复核（控件边框、开关、下拉可见）。

### D. 左栏模块按钮两行布局
12. `packages/client/ui-taolu-research/src/client/ModuleNavigator.module.css`：`.module` 改两行（图标+名称上行、状态下文下行），min-height 56px，名称不 ellipsis（允许两行换行）；状态字号 11px。
13. `packages/client/ui-taolu-research/src/client/ModuleNavigator.tsx`：结构调整为名称块+状态块两行；locales 复用现有键。
14. 组件测试：断言宽态下名称完整渲染（“文献计量”不被截断——用 DOM 文本断言而非布局测量）。

### E. 空白会话不显示“已完成”
15. `packages/client/ui-workspace/src/client/rows/Rows.tsx`（状态呈现处）：无事件（blank）会话不渲染状态芯片；测试断言 blank 行无 status 节点。

### F. 复核与门禁
16. 全量客户端门禁：tsc client、相关包 vitest、ui-i18n、md-links、配对。
17. 重建前端（`DSH_CLIENT_TITLE='售前方案agent'; pnpm run build`）→ 重启 3180 → 两张对照截图（1672×941 与 1366×768）逐区核对预览图。

## 范围与依赖
- 涉及包：ui-sidebar-right、ui-taolu-research、ui-conversation、ui-workspace。
- 不新增 slot；A 项是对右栏既有 seed 契约的受控扩展（一个事实一个来源：默认页仍由 ui-sidebar-right 拥有）。
- I7 不做额外动作（随 A 解决）。

## 验收证据
- 每项 A–E 对应测试或截图；设置弹窗截图证明控件可读；主界面截图与预览图逐区对照。
