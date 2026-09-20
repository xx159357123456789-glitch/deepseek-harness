# Agent Note：工作台里的方案设计模块

状态：implemented

[English](2026-09-15-scheme-design-module.md) | 中文

## 问题

taolu 工作台此前有十个注册模块与三个页面，而它们无一例外要么拿研究问题去核对某个 Host 能力，要么从已审核知识库回答一个问题。产品自己的方案归档——`assets/scheme/templates` 下的 46 份 `.docx` 模板，每份都带有 `{{变量}}`、方案作者要填的方括号标记，以及留给 AI 生成物料的方括号标记——完全没有界面。售前读者看不到有哪些模板、哪一份适合这个选题、选中的模板还缺什么。

在定下这个形状之前考虑过两个候选。只做一个 `.agents/skills/` 风格的技能，会让归档对模型可达、对正在读方案的人不可见。做成能生成的页面，则需要一次模型调用、一条导出路径或一个 `.docx` 写入器，而本次增量三者都没有。

注册表自身的契约也没有描述这次改动需要的东西。`modules.ts` 说一个模块之所以是「已接入」，是因为它命名了一个会话可以调用的 Host 能力，而它的分组轴被写成「研究方向」——方案设计既不是能力，也不是研究方向。

## 决定

新增一行注册、第五个分组、一个页面与一份技能，并且完全不接生成路径。

### `scheme-design` 以常驻页面的身份标记为已接入

`modules.ts` 新增 `{ id: 'scheme-design', availability: 'connected', group: 'design' }` 一行，并在同一次改动里放宽可用性契约：`connected` 现在的含义是「命名一个会话可调用的 Host 能力，**或本工作台自己注册的常驻页面**」。这正是 `rowState` 一直想要的——它禁用任何可用性不是 `connected` 的行——而放宽后的说法才是「只有页面的模块为什么可以打开」的如实描述。这里不引入第三种可用性状态，判定也不读任何 Session、投影或 store。

### 分组轴是呈现分组，不是研究方向

`TAOLU_MODULE_GROUPS` 末尾新增 `'design'`，`GROUP_LABEL_KEYS` 新增 `navigator.group.design`（方案设计 / Scheme design），分组轴的 JSDoc 现在说明该轴命名的是读者在找什么，且不只限研究方向。加第五个分组标题比给某一行加一个「呈现分组」标志更小：面板本来就按 `TAOLU_MODULE_GROUPS` 的顺序渲染它持有的每一项。

### 面板里过时的计数注释不属于本次改动

`ModulePicker.tsx` 的文件头与两处块注释至今仍写着「four directions」与「nine modules」。它们现在不准确，但它们是注释而不是行为，而且该文件足够大，动它应当属于一次有独立评审注意力的小改动。这是有意推迟，不是遗漏。

### 页面读取生成清单，并且不提交任何内容

`SchemeWorkspace.tsx` 渲染 `scheme-manifest.generated.ts`；后者由 `scripts/gen-scheme-manifest.ts` 从模板本身写出（同一次运行还写出供人查阅的 `assets/scheme/manifest.json`）。模板库按清单自身的一级目录名分组、沿用清单顺序；模板的 `level2`（肿瘤 / 非肿瘤）由字典给出标签。选中一份模板会为它的 `curlyVars` 与 `userMarkers` 各播种一个空值，并为每一项渲染一个 `Input`；`aiMarkers` 按只读渲染，旁边标注 **AI 生成，本轮未接入**。生成动词以禁用呈现并写明原因。页面不接受提交动词、不读投影、不读服务：它不组装请求、不写草稿、不触达任何端点。

### 技能在已挂载正本根下只有一份

`assets/taolu/skills/scheme-design.md` 带齐三个 frontmatter 键（`name: scheme-design`、`description`、`whenToUse`）以及 `geo.md` 使用的四个段落——何时用、怎么解读、绝不说什么、示例问句含一条越界反例。它是全仓唯一的一份：`assets/taolu/skills/README.md` 声明该目录为唯一正本根，且不存在 `.agents/skills/` 派生副本。四个出货入口预设已经通过 `TAOLU_SKILL_ROOT` 挂载它，因此该文件不需要任何新注册面——不需要预设行、启动器或环境变量改动——即可被发现。

## 备选方案

**只交付技能。** 业主要求的是变量输入面，而技能无法向读者展示归档：模型目录渲染的是名称与描述，而不是 46 份模板及其标记。

**把页面写成能生成，再用能力检查把动词关掉。** 没有可检查的能力。一个写明原因的禁用动词，比一个需要新 Host 工具、模型调用或 `.docx` 写入器的控件更小、更诚实。

**把技能同时放到 `.agents/skills/` 下。** 仓库的会话侧派生约定允许这样做，但产品自己的 README（维护规则 1 与规则 3）把 `assets/taolu/skills/` 定为唯一正本，第二份副本会让「归档的技能只有一份文件」这句话变成假的。四个入口预设读的就是挂载的根，因此发现它并不需要派生副本。

**翻译 `level1` 目录名。** 它们是归档真实持有的文件夹名——`14DAY`、`单细胞`、`孟德尔+转录组`、`网络药理学`、`转录组`——而旁边的模板文件名也是中文。它们作为数据原样渲染，而清单确实携带的两个 `level2` 子分组则进入字典。一个翻译过的标题压在中文件名之上，等于声称归档拥有一个它并不拥有的命名。

## 后果

侧栏面板现在以五个标题列出十个模块，方案设计打开第四种页面类型 `taolu-scheme`：它的类型与另外三个并列注册，主体注册在该类型自身的 id 下。它是唯一不与会话打交道的页面：它读取构建期清单，并把输入值留在自己的状态里，因此切换页面即丢弃，也没有任何校验、持久化或提交。

`README.md` 与 `README.zh.md` 随改动一并更新：概述现在命名四个页面，面板一节命名五个分组，注册段落读作十二而不是十，并新增三条限制，分别说明该页面不生成、不保留输入、只列出生成清单确实携带的内容。

本 Agent Note 与两份 README 都是双语配对，各自的 `.i18n.yaml` 记录了它们。

## 测试

`tests/scheme-workspace.client.spec.tsx` 直接喂 props 渲染页面。它把模板库与 `assets/scheme/manifest.json`（同一次读取的另一份投影）逐条对齐——id、`level1`、`level2`、校验值、大小与三个标记数组全部逐项比较——因此两份投影一旦漂移，就是一次待补的重新生成，而不是被悄悄放过的差异。它还钉住五个标题、每份模板一行、筛选、空库状态，以及选中模板的三组标记，其中包括一份有变量、没有 AI 标记的模板。唯一不是渲染的行为用计数断言：读者往输入框里打字期间 `fetch` 未被调用，且页面不持有表单、也没有可用的提交控件。`gbd` 的测试未作改动。

`tests/module-picker.client.spec.tsx`、`tests/browser-plugin.client.spec.tsx` 与 `tests/taolu-research-panel.client.spec.tsx` 补上了第五个分组、第十行、第四种页面类型、第四个主体与第四个注入动词。两处既有导航数组是扩展而不是放松：键盘行走现在按注册表顺序经过四个可打开的行，回绕断言改成新的最后一行而不是旧的那一行。

`packages/bundle/taolu-web/tests/entry-composition.spec.ts` 新增一棵命名 `TAOLU_SKILL_ROOT` 的测试树。它引导一次出货产品，把四个入口预设各挂到一个自己的会话上，并通过 `agentPresets.standingKeyFor` 读取每个预设的常驻作用域键：四份目录都发布了 `scheme-design`，都能通过 `skill` 工具所用的同一次作用域查询取到正文，并且都同时带有 `geo`——后者正是「这个断言说的是新文件，而不是一个解析不到任何东西的根」的证据。

本次改动跑过的门禁：`verify-client-ui-i18n` 为 0，client `tsc -b` 为 0，包 bundle 构建成功，`vitest run packages/client/ui-taolu-research` 为 0 且新组件 per-file 语句、分支、函数、行覆盖均为 100%，`verify-translation-pairing` 对被改动的 README 配对与本 Note 配对均报告一致。
