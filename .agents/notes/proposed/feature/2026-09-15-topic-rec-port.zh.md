# Agent Note: 把套路推荐内核 1:1 移植为纯 TypeScript 库

Status: proposed

[English](2026-09-15-topic-rec-port.md) | 中文

## 问题

yunying 套路推荐的业务内核——基于疾病证据与路线目录的 Top3 套路推荐——只存在于一个绑定本地 Windows SQLite 文件与飞书在线同步的 Python 应用里。`D:\sqtl` 网关需要用 TypeScript 做出同样的推荐决策，但源工程的本地路径、凭据表与客户 PII 表绝不能跟过来，两套实现也不允许悄悄漂移。

## 提案

在 `packages/taolu/topic-recommendation` 下按严格的 1:1 文件映射移植内核——`models.py` → `src/types.ts`，`CatalogDatabase` 读路径 → `src/catalog.ts`，`recommendation.py` → `src/engine.ts`，外加 `src/loader.ts` 承担文件边界——让每个移植方法都能与 Python 原始实现逐行 diff。

四个决策塑造这次移植：

1. **仅限快照的数据契约。** 本库只消费架构师导出的 `assets/topic/catalog-snapshot.json`（`dsh-taolu/catalog-snapshot@1`），且必须与其 manifest 一起消费：loader 在解析前校验文件 SHA-256 与三表计数，不存在跳过校验的代码路径。这是上游「读不到在线数据时拒绝回退旧快照」规则的移植形态：把运行时保证变成加载时保证，后续接线 API 的网关卡直接继承。
2. **忠实性规则。** 分支结构、判断顺序、全部业务文案逐字复制（中文文案是业务数据）；引擎代码保留上游 snake_case 命名（`_normalized_text`、`_score_range`、`quality_flag_label`）以便审计；Python 的 `{value:g}` 格式化由专门助手复现；两个上游全树零调用的助手（`_formal_route_focus_score`、`_mvp_route_order`）被省略，而不是作为死代码发布。
3. **预言机 fixture，而非活体导入。** `tests/oracle/run_oracle.py` 在 `%TEMP%` 的 sqlite 副本上运行上游引擎——配合 `PYTHONDONTWRITEBYTECODE=1` 与 `sys.dont_write_bytecode`，源仓保持逐字节不变——并把请求/期望 fixture 对写进仓库。vitest spec 将 fixture 回放到 TypeScript 引擎上逐字段比对；没有源仓 checkout 的机器上 Python 一侧自行跳过，fixture 比对本身永远运行。
4. **词表放在引擎模块。** 标签映射与关键词表是运行时数据，置于 `src/engine.ts`、与其唯一消费者同处，因为 packages 规则要求 `types.ts` 只放类型；包根原样再导出它们，消费方导入路径零变化。首选本是独立的 `vocabularies.ts` 模块，但任务围栏冻结了文件账本、拒绝新建文件；若日后账本重绑，拆分是一次机械移动。

## 覆盖率与折叠守卫

R1 覆盖率整改把 `src/**` 驱动到 per-file 100% 语句/分支/函数/行。凡合成测试不可达、而移植自身的准入与守卫代码可证其已死的守卫，按 product-matching 移植的先例折叠而非照抄：结构化输出蕴含有预算、结构化预算过滤蕴含选中价非空；Top3 切片蕴含名次 1–3；路线准入蕴含评分非空、交付周期非空；MVP 准入蕴含 `score_band` 与 `data_type` 非空；正式渲染时请求疾病为空蕴含科室非空；`scoreRange` 第三个捕获组在模式中不可缺省；`formatG` 指数尾数必带小数点。每个折叠点内联写着证明；预言机 fixture 钉住一切可达输入上的行为；README 列出全部折叠。凡经调用方可信输入可达的守卫（NaN、无穷、可通过准入的空白串）一律保留并由测试钉住。

## 预言机协议

runner 的零写入协议是硬性要求，不是客套：源仓对本移植只读。`PYTHONDONTWRITEBYTECODE=1` 加 `sys.dont_write_bytecode = True` 阻止 `__pycache__` 写入；sqlite 文件先拷贝到 `%TEMP%\oracle-topic.sqlite3`（或调用方指定路径），只有副本被打开，引擎的建表初始化写入落在副本上。预言机运行前后对源仓执行 `git status --porcelain` 必须得到相同集合。

## 备选方案考虑

- **地道化重写**（camelCase、重构模块）——失去对 1295 行决策文件逐行审计的能力，并招致悄悄漂移；否决。
- **直连在线 sqlite 移植**（引入 Node sqlite 驱动）——新增依赖，且要读这次迁移本想摆脱的本地应用数据路径；在计划层面否决。
- **每次跑测试都在 spec 里运行 Python** 重新生成期望——让共享门禁依赖源仓 venv 与在线 sqlite；提交 fixture、Python 一侧自行跳过，把密闭比对与可复现的再生成分开。
- **连两个死代码也移植**以追求字面完整——死代码过不了仓库的卫生标准，也没有可钉住的可观察行为；省略，并在本文与 README 记录省略。

## 验收标准

- 预言机 spec 回放 16 个请求场景（要求 ≥ 8）——正常 Top3、无证据 guidance、预算档位匹配、活动/同分排序、停售排除、MVP测试状态、数据质量标注、方向标签过滤——每个 TypeScript 输出与 Python fixture 逐字段相等。
- loader 断言三表计数与 manifest 相等（142 / 1167 / 7888），sqlite 副本每表抽样 ≥ 20 行与 loader 解析结果逐字段相等（含解码后的 `*_json` 列）。
- `src/**` 无网络调用、无隐式文件 IO、无进程环境读取；快照路径与内容全部经显式参数到达。
- `pnpm vitest run packages/taolu/topic-recommendation` 全绿；聚焦覆盖率命令在 `src/**` 上保持 per-file 100% 语句/分支/函数/行；`tsc -b tsconfig.host.json` 退出 0；六道共享门禁（tsconfig 路径、模块图、README 模型体验、README 摘要、翻译配对、导出 JSDoc）退出 0。
- 所有预言机运行前后，源仓 `git status --porcelain` 集合不变；本任务任何 diff 不含 `access_keys`、`consultation_logs`、`recommendation_audit` 的任何内容。

## 风险

- **快照漂移**——导出快照可能落后于在线目录。manifest 钉住让过期显式化（再导出会改变哈希、fixture 可能需要再生成），但网关必须有意识地再导出；本移植无法察觉一份「过期但未被修改」的快照。
- **不可达的 guidance 分支**——当前快照上每个有 approved 证据的疾病都匹配至少一条零要求路线，纯目录数据无法触发 `needs_data_confirmation`。合成测试钉住该分支，预言机经文档化的 `live_routes` 参数覆盖它，但未来的目录变化可能改变覆盖它的场景。
- **Python/JavaScript 空白语义分歧**——空白判断使用 `String.trim()`，其空白集合与 `str.strip()` 在奇异控制字符上不同。今天的导出行与业务文案都不会触到；未来的数据变化可能触到。
- **折叠守卫以可证性论证替代字面照抄**——每个折叠的证明都建立在移植自身的准入与守卫代码之上，单元套件钉住了这些代码。若未来改动削弱了某条准入检查，必须重新审视证明，折叠分支才可能重新变得可达；各折叠点的内联证明注释写明了它依赖的确切保证。
