# FIX-QA-UI-002 — 删除错误的并发提示

状态：授权整改，未验收。来源：用户要求先做MVP；FIX-QA-UI-001复核发现R7仍未修复。原基线与报告保留。本卡仅做删除，不新增业务机制。

## 问题与预期

`tool-qa/src/projection.ts:45-49,74-87,99-109`：pending统计全部未落定调用，包括latest自己；新call更新latest，旧call结果不替换latest。`qa-view.ts:153-160`把单次running错误显示为有较早调用；`:188`把latest已settled时剩余的较早调用说成较新调用。删除这两种额外提示和派生字段，页面仅呈现latest自己的状态/结果。原始Host投影不变。

## 文件、所有者与目的

唯一写入者：原实现者59b788bc（DeepSeek Flash）。路径相对 `packages/client/ui-taolu-research/`。

| 文件 | 操作 | 唯一目的 |
|---|---|---|
| src/client/qa-view.ts | 删除对应字段/计算/注释 | 不再读取pending或推断其他调用的状态 |
| src/client/QaWorkspace.tsx | 删除两处提示及注释 | 只展示latest状态，不新增替代提示 |
| src/client/locales.ts | 删除中英两组无用键 | 删除qa.earlierPending与qa.superseded |
| tests/qa-view.client.spec.ts | 修改 | 删除错误期望；验证同一latest在不同合法pending计数下展示一致 |
| tests/qa-workspace.client.spec.tsx | 修改 | 单调用running、B已settled而A未settled场景中没有伪造其他调用提示 |
| README.md | 删除错误说明 | 仅呈现latest；删除“pending两侧”能力宣称 |
| README.zh.md | 同义同步 | 与英文一致 |
| README.i18n.yaml | 生成 | 重录以上配对 |

只读：Host projection及其测试、上一任务其他文件。禁止全部未列文件、生成器源码、manifest/lock、服务与数据操作。

## DAG与预算

FIX-QA-UI-002（消费本卡/前次diff；绑定后单实现者写）→ REVIEW-QA-UI-MVP-001（fe1339d0只读复审；实现停止后解锁）→ 架构师受控QA浏览器核验。与其他实现串行，不改变正在运行的3180，不重建发布产物。

预算：最多3个生产文件原地修改；新增生产文件、状态、公共接口、store、模型调用、持久工件和Scheduler全部0。实现者1、独立审查者1。没有新的可调参数或算法。

## 验收与停止条件

1. 一个A call：latest running、pending=1，只显示本次等待，不宣称还有其他调用。
2. A call→B call→B result：显示B的真实结果；A仍pending时不提示有更新调用。
3. A result抵达：latest B的显示保持，正常失败/取消/中断仍按latest处理。
4. 无两个错误字段/词典键的生产残留；R1-R5的修复不回退。

只跑qa-view/qa-workspace/qa-copy相关测试、包typecheck、client-ui-i18n、该README配对与diff-check。报告原始退出码，完成即停写；不得删除正常断言掩盖失败。生产源码与浏览器未独立验证前不接受交付。
