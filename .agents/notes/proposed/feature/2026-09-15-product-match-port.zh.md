# Agent Note: 把产品匹配决策树移植为数据编译型 TypeScript

Status: proposed

[English](2026-09-15-product-match-port.md) | 中文

## Problem

`D:\claude\yunying` 的售前产品推荐是 Python 实现：决策树（`core/product_matcher.py` 的 `match_products`）、客户版相关性边界（`core/product_relevance.py`）、基金路径查询（`fund_path`），外加两次运行时 YAML 读取（含报价的 `config/products.yaml` 与 `config/fund_rules.yaml`）。Harness 部署需要同一行为以纯 TypeScript 库的形态落在 `packages/taolu/product-matching`；其骨架（`MIG-RECO-SCAFFOLD-001`，见 [2026-09-15-migration-scaffold-topic-product](2026-09-15-migration-scaffold-topic-product.zh.md)）刻意只交付类型，其余全部留给 `architect/plans/MIG-PRODUCT-MATCH-001.json`。直接照抄有两类风险不可信：中文业务文案静默漂移（推荐理由差一个字，会员读到的就是另一句话），以及运行时读取上游 YAML——那会把 harness 耦合到外部检出目录的文件布局上。

## Proposal

按 `research-rules/src/routes.ts` 范式，把三个函数 1:1 移植进 `packages/taolu/product-matching`，数据编译为模块：`src/products-data.ts` 与 `src/fund-rules-data.ts` 逐字保留 YAML 的每个取值（名称、报价、约束、客户文案、申报条件），使本包零运行时 IO、零 YAML 依赖、零新依赖。`matchProducts`、`relevantProductIds`/`productRelevanceReason`、`fundPath` 逐分支、逐守卫、逐字符镜像上游的理由与约束文案；`ClientProfile` 保留上游 snake_case 字段名，因为 fixture 数据以这些键取值。

等价性由预言机钉住，而不是靠人工誊写校对：`tests/oracle/run_oracle.py` 在 `PYTHONDONTWRITEBYTECODE=1` 下通过 `sys.path` 注入导入上游包（对只读检出零写入），把 37 个覆盖全部分支的画像 fixture 的 `match_products`/`relevant_product_ids`/`product_relevance_reason`/`fund_path` 输出落盘为 `tests/fixtures/oracle/expected.json`；`tests/oracle.spec.ts` 用同一组画像回放本移植，逐字段断言相等并打印首个不等字段两侧值。CI 既不需要 Python 也不需要上游检出；重生成 fixture 是 README Dev Note 里记录的维护者命令。

上游两处防御性检查被折叠而非照抄，各自可证明不可达：`_append` 的去重守卫（上游每个分支至多追加一次不同产品，`product_id in matches` 恒假），以及基金路径的类别过滤（`if category_id in by_id`——编译后的路径 id 全部指向编译后的类别，spec 断言该不变式）。移植保留了 `_append` 内部可达的范围门，两处折叠都在 JSDoc 说明。

## Verification

`pnpm vitest run packages/taolu/product-matching` 全绿（85 个用例：37 个预言机画像加行为测试）；`tsc -b tsconfig.host.json` 退出 0 且 `src/` 无 emit 残留；文档门禁（摘要、模型体验、已知限制、md-wrap、翻译配对、Agent Note 格式/分类）全部通过；本包达到 per-file 100% 覆盖率，且未为覆盖率为移植逻辑放水。在提交的 fixture 之外，另做了一次种子化的 4000 画像随机扫描（维度：身份 × 目标 × 时间线 × 学习偏好 × 每周投入 × 研究基础信号 × 评估范围 × 申报截止天数；脚本位于 `%TEMP%`，同一 Python 预言机落盘，移植端回放），全部画像逐字段相等，含折叠检查的路径；该扫描是临时目录里的取证工具，不是仓库资产。`git -C D:\claude\yunying status --porcelain` 前后各留集合，无任何可归因于本移植的新增项。

## Acceptance criteria

- `packages/taolu/product-matching` 导出 `matchProducts`、`relevantProductIds`、`productRelevanceReason`、`fundPath`、编译数据 `PRODUCTS`/`FUND_CATEGORIES`/`FUND_PATHS` 及移植类型；`src/**` grep 无 YAML 解析、无文件 IO、无 env 读取、无模型调用；`package.json` 不新增依赖。
- `tests/oracle.spec.ts` 对全部 37 个画像逐字段断言与 `expected.json` 相等——matches（含 constraint 文案与 capabilities）、`DISPLAY_ORDER` 顺序的相关性 id、六产品各一条 reason 文案、基金路径——首字段不等即失败并打印两侧值。
- README 写明编译时快照限制：上游 YAML 改动只有重新编译数据模块才会到达本包，这正是「报价与商务承诺以业务负责人更新为准」的落点。
- 上游工作树的 `git status --porcelain` 集合不因本工作改变：复制，不是剪切。

## Risks

数据漂移：上游可能在不通知本仓的情况下调整报价或基金规则，移植端随即以过期报价作答——README 已知限制写明重编译是更新路径，快照本身记录业务版本（`2026-07-31`）。fixture 之外的分歧风险由随机扫描收窄但未消除（枚举维度之外的输入形态；全部自由文本字段对决策树不透明，只对枚举答案做成员判断）。上游若新增读取某个画像字段的分支，`ClientProfile` 必须同步补字段，且预言机 fixture 必须先覆盖新分支，移植才可再次声明等价。

## Alternatives considered

- 运行时 YAML 加载 + 注入快照路径（`topic-recommendation` 的形态）：否决，因为产品数据小且版本稳定，编译模块直接删掉加载器、config 校验与部署耦合，而不是管理它们；两个姊妹包的刻意的不对称已在骨架笔记记录。
- 只靠人工誊写加单元测试、不做 Python 预言机：否决，因为它掩盖的失败模式——几十条业务文案里漂移一个字——恰恰是预言机能机械拦截的。
- 原样保留两处不可达守卫：否决，因为本仓 per-file 100% 分支门禁把可证明的死分支视为无法覆盖的欠账；改为文档说明加行为证明。
