# ENTRY-001 独立审查记录（2026-09-12）

任务：ENTRY-001（四个入口预设）。基线 `architect/baselines/ENTRY-001.json`，HEAD `c291e7961a` 未移动。
实现者：`1969d604`（绑定期内交付）。独立审查者：`9b9850ba`（未绑定，只读）。
**裁决：可接受（acceptable）**，附四条非阻断行动项。

## 审查者自己复现的内容

- **行保真**：`git diff --no-index --unified=0` 对照 `standard`（blob `b2c26e4ef0`）——yunying/shouhou 仅 2 处改动（标题行、persona 行），shouqian/fangan 仅 3 处（+ 一段 42/55 行连续插入）。**无删除、无重排、无静默编辑**；平台门控表达式与 persona suffix 逐字节保留。
- **独立解析**：用 YAML 解析器扁平化三个 group，得到 standard = 28 个叶子行；四个预设的**非 taolu 叶子行 id+name 序列与 standard 完全相同**。
- **配置等价**：5 个 taolu 行与 `packages/bundle/taolu-web/cordis.patch.yml:49-93` 的键集合与值**全等**，含三个 `!!js process.env.* ?? ''` 与全部数值上界。
- **矩阵**：yunying 0 / shouqian {gbd, literature} / fangan {gbd, literature, qa} / shouhou 0，与冻结矩阵逐行相符；无越权，也无反向漏带。
- **挂载静态分析**：`mount.ts:379-385` 的作用域拒绝针对**调用方**，与这 8 个文件无关；三插件 `inject` 均为 `['tools', 'web', 'sessionProjections']`，宿主均已提供（`packages/bundle/base/cordis.patch.yml:139`、`:437`、core `tools` 注册表），无 `inactiveRows`；三包**均不发布服务**，故 `leakedServices`（`mount.ts:210-224`）为空，`standard:11-18` 要求的 `isolate` realm 不适用。
- **文案**：四条 persona 逐字核对，均明确否认矩阵未授予的能力（运营/售后否认知识库；售前明确"不写方案文本"），均恰为 2 句。
- **门禁字节级**：8/8 无 BOM、纯 LF、恰好一个尾换行。
- **`standard` 四份复制**：确认是机制文档化的既定做法。`packages/preset/agent-presets/README.md:180` 原文承认该代价；`specifier.ts:43-48` 只有 builtin/preset/file/package 四类，**无跨预设引用**，故不存在更小的等价表达。不记缺陷。

## 审查者纠正的三件事

### 1. 「重复注册」定性错误——不是崩溃，是能力泄漏

我原先在 W2 卡写作"重复注册的注册表行为尚未实测"。实测结论相反：

- 投影注册表是**按 key 引用计数**的，专为"N 个会话注册同一 key"设计（`packages/session/session-projection/src/index.ts:158-174`、`:273-293`）；只有 stateVersion 不一致才抛（`:280`）。
- 工具注册表是**分层遮蔽**，只在同层内重复时抛错，scoped 层遮蔽 global（`packages/core/tools/src/index.ts:707-722`）。

**所以宿主行与预设行并存不会崩。真正的后果是能力泄漏**：宿主行若保留，`taolu_*` 工具是全局的，`yunying` 与 `shouhou` 也会拿到，**直接推翻验收③**。修法不变（W2 移除宿主行），但理由必须写对。

### 2. 平面分离门禁存在盲区——W2 不得据此判绿

- `verify-cordis-config` 的主循环**确实扫描**这 4 个新文件（`scripts/cordis-config-files.ts:14` 用 `**/*cordis*.yml`）；审查者实跑该门禁，4 个新文件 **0 报错**。
- 但真正该抓"preset 行同时活跃在宿主面"的 plane-separation 检查（`scripts/verify-cordis-config.ts:151`）与闭包检查（`scripts/verify-runtime-closure.ts:33`）的 glob **都锚定在 `packages/preset/agent-presets/presets/*/`**，覆盖不到 bundle 内预设。
- 更糟：plane-separation 比较的是**行 id**，而实现者按计划用了 `taolu-gbd` vs 宿主 `taolu-gbd-host`，**id 本就不同**——即使把 glob 修好也不会报。
- 因此**没有任何门禁证明这些行的包名能从某个自有 manifest 解析**，目前只靠人工核对成立（`packages/bundle/taolu-web/package.json:36-38` 已声明三个工具包）。

### 3. `verify-cordis-config` 在本检出上必然退出 1

`apps/cli/tests/profiles/acp/cordis.yml` 在索引里是 mode `120000`（符号链接），而本检出 `git config core.symlinks = false`，被物化成含目标路径的普通文本文件 → 门禁报 `root must be a Loader entry array`。**非仓库缺陷、非本任务改动，但它使"该门禁通过"在本检出上不可观测为绿。** 我原先把它写进 W2 验收是错的。

## 审查者未能复现的

**一次真实的 `mountPreset` 执行。** 原因：`packages/bundle/taolu-web/` 尚未接线（`packages/bundle/web-app/cordis.patch.yml` 的 `agent-presets` 只有 `{ default: standard }`、无 `roots`），且 W1 按计划不产测试。故验收②③目前**只有静态证据**。

## 四条非阻断行动项及归属

| ID | 行动 | 归属 | 状态 |
|---|---|---|---|
| A | 为验收证据指定落盘位置并收集原始输出 | 架构师 | **已关闭**：围栏本就禁止实现者写 repo 外路径，而审查者已独立复现全部实质内容，独立证据强于实现者自述。落点即本文件 |
| B | 记录 plane-separation 门禁对 bundle 内预设置的盲区，W2 不得据此判绿 | 架构师 | **已关闭**：DEC-031，并写入 W2 卡 |
| C | W2 必须补**执行级** mount／解析工具集测试，并处理 `TAOLU_*` 环境变量缺失时的行为 | W2 | 待办，已入卡 |
| D | 构建侧补齐 `packages/taolu/tool-literature/lib/index.js`，或明确产品只走源码启动 | 构建／MOD-LITERATURE-001 | 待办 |

## 条件性风险（设计使然，非缺陷）

`tool-qa` 的 `apply` 在空 `qaServiceRoot` 下抛 `SERVICE_ROOT_MISSING`（`packages/taolu/tool-qa/src/service.ts:93-108`）；`tool-gbd` 对空 `dataPath` 抛 `SOURCE_MISSING`。故未设 `TAOLU_GBD_DATA_PATH` / `TAOLU_QA_SERVICE_ROOT` 时，shouqian 与 fangan **挂载即失败**。这与现宿主行完全同构（`cordis.patch.yml:52`、`:88`），符合"配置与现宿主行等效"，但**验收②"可挂载"必须记为依赖环境变量**。

## 架构师假设

`preset.yml` 的 `order` 字段不在 §4 表格中，实现者自行加上。`order` 是合法文档化字段（`packages/preset/agent-presets/src/preset.ts:33`，排序见 `src/discovery.ts:320`），记录为**架构师假设**，不记缺陷。
