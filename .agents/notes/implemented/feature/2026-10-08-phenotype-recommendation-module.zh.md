# Agent Note：工作台的表型推荐模块

Status: implemented

[English](2026-10-08-phenotype-recommendation-module.md) | 中文

## 问题

表型推荐能力——选型方法论技能加上 `assets/taolu/phenotypes/` 下的表型查重快照——在产品里没有自己的门面。它被门控在 `qa` 模块名下（因为方案答疑流水线要加载它），于是工作台导航没有它的入口，会话无法单独把范围勾到表型选型，而注册表自己的 JSDoc 还记录着一个相反的决策：技能树的 `phenotype` 分支「是展示轴，不是第二条门控轴」。

## 决策

把 `phenotype` 注册为第 12 个研究模块，把该技能的门控从 `qa` 挪出，并给模块一个自己的页面（注册表的 page-only 模块先例见 [2026-09-15-scheme-design-module](2026-09-15-scheme-design-module.zh.md)）。

### 注册表行与门控迁移

两张模块表都在 `qa` 之后加行：Host 表携带 `{ id: 'phenotype', label: '表型推荐', knowledgeSource: '表型查重快照（assets/taolu/phenotypes/）+ 飞书表型库正本', skills: ['phenotype-recommendation'], tools: [] }`，客户端注册表在 `scheme` 组加对应的 connected 行。`TAOLU_SKILL_MODULES['phenotype-recommendation']` 现在是 `'phenotype'`；`qa` 保留 `phenotype-gene-source` 与四个工具不变。记录旧产品决策的注册表 JSDoc 已改写：技能树的 phenotype 分支现在是一条门控轴。

### 由此买到的行为变化，直说

被 `/modules` 全选的会话与从前一样：全选不渲染任何限制段、所有技能可见。只勾 `qa` 不勾 `phenotype` 的会话会在方案答疑流水线里失去表型选型技能——这正是模块范围的设计本意，两份 README 现在都这么写，取代原来「归入 qa 门控」的句子。

### 页面是跑在生成清单上的初筛工作台

`PhenotypeWorkspace.tsx` 读生成清单（`phenotype-manifest.generated.ts`，由 `scripts/gen-phenotype-manifest.ts` 从查重快照生成），对搜索的疾病只列阳性候选：表型的 `doneAt` 与该疾病的列集合相交——无论标记是 √、登记序号还是禁推 0——即排除；匹配列全是非肿瘤方向时排除肿瘤专属表型。清单是快照的精简投影（表型名、推荐等级、肿瘤专属标记、非空疾病列），不是快照全量浏览，所以前端包保持小、不需要 Host 端点。列表行只带表型名，每行一个选择框——单表型单选、多表型多选、切 tab 清空——筛选条的「核对 (n)」按钮把选中行的钉死中文请求经会话 composer 提交。选中两个及以上时，请求随带一个组合方式标签：交集（组合成一个方案表型，默认）或并集（各自独立候选），phenotype-recommendation 技能按标签在会话里作答（查重核实加推荐理由；交集选择按组合表型答复并含组合段）。「一键调研」照旧覆盖全部候选。文案走双语词典；图标复用 `IconSparkle16`。

## 考虑过的替代方案

**只挪门控不加页面。** 注册表拒绝列出没有页面的模块——「尚未交付」与「已接通」是两个不同的事实——无页面的模块根本进不了导航。被注册表自身规则排除。

**现在就上完整的快照浏览工作台。** 浏览查重快照要么要 Host 端点、要么把快照打进前端包，还要定与飞书正本的同步口径。那是独立的任务；混进来会让本次改动大两三倍而门控上毫无必要。

**维持 qa 门控。** 那是已交付的现状，而用户要求模块独立。

## 后果

工作台在调色板四个标题下列出 12 个模块，`scheme` 组现有三行（方案答疑、表型推荐、方案设计），`taolu-phenotype` 是第六种页面类型。`ModulePicker.tsx` 无需改代码：它的行与组都从注册表派生，这正是调色板不打补丁就带出新模块的原因。技能库 README 的命中映射行与产品决策句随变更一起挪动，文档正本与门控表保持一致。

两个包的 README 与技能库 README 都是双语配对，连同本篇一起在各自 `.i18n.yaml` 里重录。

## 测试

`modules.spec.ts` 钉住十二个 id 与客户端注册表的同序对照、标签与中文词典的恰等、新的门控归属、空工具元组，以及 `qa` 行改写后的恰等渲染文本。`phenotype-workspace.client.spec.tsx` 用合成清单驱动初筛函数——已做标记排除（含禁推 0）、肿瘤方向规则、肿瘤专属 toggle、两种排序——并逐字钉住四条提交请求文本（单表型核对、多表型核对、交集、并集）、选择交互（单选替换、多选累计、切 tab 清空、选中条三态、默认交集）、composer 占用时提交按钮禁用而选择框仍可操作，以及 Panel 层。`gen-phenotype-manifest.client.spec.ts` 把清单钉在快照上（黄金行、幂等、null 表头跳过、多表型无等级条目）。调色板、strip、面板与 browser-plugin 各 spec 携带导航动词与十二元素期望。`pnpm vitest run packages/taolu/module-selection` 51 通过，表型工作台 spec 27 通过；`verify-translation-pairing` 报告被触碰配对一致。
