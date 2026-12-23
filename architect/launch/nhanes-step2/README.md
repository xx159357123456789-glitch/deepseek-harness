# NHANES Step 2 分析生成器（architect/launch/nhanes-step2/）

把 Step 1 选定的文献定义（口径、嵌套布尔逻辑、周期约束）翻译成可执行分析包：
取数 SQL 草稿 + 一键生成的完整 R 脚本项目包（survey 抽样设计 + gtsummary 表格）。
规格：[nhanes-step2-analysis-spec.md](../../specs/nhanes-step2-analysis-spec.md)（方案 B）。
计划：[NHANES-STEP2-GEN-001.json](../../plans/NHANES-STEP2-GEN-001.json)。

## 文件

| 文件 | 作用 |
| --- | --- |
| config_schema.py | 分析配置 schema（人群/周期/抽样设计/输出指标）→ config.yml 文本；内嵌 Menke 默认 fixture |
| sql_gen.py | literature.json + availability.json → 取数 SQL（嵌套布尔 / SEQN JOIN / 周期约束 / DIQ010 7-9 分析内缺失）与冒烟、估算 SQL |
| r_gen.py | 生成 R 项目包：config.yml + sql/extract.sql + 00/01/02 R 脚本 + 包内 README |
| test_gen.py | 离线断言（不联网、不连库） |
| README.md | 本文件 |

## 运行方式

```bat
:: 离线测试（验收 S1/S2）
py -3.11 test_gen.py

:: 打印 Menke 默认配置的 config.yml / 取数 SQL 草稿 + 冒烟 + 估算 SQL
py -3.11 config_schema.py
py -3.11 sql_gen.py

:: 生成 R 项目包（写入 <out>/nhanes-step2-menke-2015/）
py -3.11 r_gen.py --out <目录>
```

R 包运行顺序（工作目录 = 包根目录，依赖 DBI/duckdb/yaml/survey/gtsummary/flextable）：

    Rscript 00_extract.R    # DuckDB 只读取数
    Rscript 01_analysis.R   # survey 设计 + 患病率/95%CI/趋势/亚组
    Rscript 02_tables.R     # gtsummary 表格

## 设计要点

- 嵌套布尔：顶层 conditions 按 logic.type 连接，groups 子组 OR 并括号包裹；
  定义可评估周期按布尔单元推导（AND 取交集 / OR 取并集，单元 = 条件或 group）。
- 条件按 cycle_cover JOIN 对应周期表于 SEQN，跨周期 UNION ALL、列结构固定，
  不可评估的定义-周期组合以 NULL 占位并在表头注明。
- 表名映射（与云端仓库 main schema 实测一致）：
  99-00→DIQ、01-02→DIQ_B、…、17-18→DIQ_J；GHB_D..J / GLU_D..J / OGTT_D..I 同构。
- DIQ010 的 7/9：仅生成分析列 DIQ010_an（CASE WHEN 置 NULL），不改原值列（spec §4）。
- survey 设计：WTMEC2YR ÷ 周期数跨周期合并，id=~SDMVPSU、strata=~SDMVSTRA、nest=TRUE；
  FPG 分支 WTSAF2YR、OGTT 分支 WTSOG2YR 从 availability.json 的 weight_col 字段派生
  （子样本深度按样本量合计推导，并校验分支周期嵌套），不硬编码。
- subpopulation 用 subset()（domain analysis）声明，不删行——删行会破坏层/PSU 结构。

## 冒烟结果（云端只读，DuckDB：/home/admin/NHANES/releases/v2.0.0/nhanes.duckdb）

云端执行时间：2026-06-09（SSH 只读，DuckDB read_only 连接）。

**冒烟判据（口径①，复审修正口径）：十周期 DIQ010 非空合计 = 96,802 → PASS**

| 周期 | 表 | DIQ010 非空计数 |
| --- | --- | --- |
| 99-00 | DIQ | 9,488 |
| 01-02 | DIQ_B | 10,468 |
| 03-04 | DIQ_C | 9,645 |
| 05-06 | DIQ_D | 9,822 |
| 07-08 | DIQ_E | 9,666 |
| 09-10 | DIQ_F | 10,109 |
| 11-12 | DIQ_G | 9,363 |
| 13-14 | DIQ_H | 9,769 |
| 15-16 | DIQ_I | 9,575 |
| 17-18 | DIQ_J | 8,897 |
| **合计** | | **96,802** |

各周期数字与 availability.json 的 cycles.nn 字段逐一吻合。

**人群过滤行数（估算另列，不混入冒烟判据）**：成人 20+（RIDAGEYR>=20，剔除 RIDEXPRG=1）
十周期合计 53,540 行；其中 def_1（自报 DIQ010_an=1）合计 6,653 行。
def_2（未诊断·口径一）生成器 SQL 实跑结果为 0，原因见下节「歧义」。

**离线测试**：py -3.11 test_gen.py → 42/42 通过，退出码 0。

## codex 只读声明

D:/codex/nhanes/data/reproduction/ 两个 R 项目仅作只读参考（svydesign 形态、
WTMEC2YR*1/周期数 权重习惯、tbl_svysummary→as_flex_table→save_as_docx 链路、
SEQN join 方式），本次任务未对 D:/codex 任何文件做修改。

## 已知限制与歧义

**【已裁定并修缮】def_2（未诊断·口径一）条件语义修正：NOT IN (1, 2, 3) → IN (2, 3)**

- 缘起：按原上游契约（DIQ010 NOT IN (1, 2, 3)）生成的 def_2 在云端实测恒为 0 行命中——
  DIQ_D 实测分布为 1.0=521 / 2.0=9,189 / 3.0=103 / 9.0=9、无 NULL，NOT IN (1,2,3)
  只会被 DIQ010=9（"不知道"）命中，且这 9 行按 spec §4 还要 7/9→分析缺失置 NULL。
- 裁定：架构师确认为 literature.json 上游契约错误；通行流行病学口径为
  DIQ010 IN (2, 3)（自报"否"/"临界"）+ 化验超阈值，批准作为文献语义修正。
- 落盘：literature.json 的 Menke ② 与 Selvin「未诊断」条件已改为 IN (2, 3)，
  条件级 note 同步（7=拒绝/9=不知道按规格在分析内置缺失，不进入该口径）。
- 影响面：sql_gen.py 零改动（表达式来自上游契约透传）；test_gen.py 断言期望同步为
  IN (2, 3)，修缮后 42/42 通过（退出码 0）。
- 云端复跑实测（gen_estimation_sql 按修正契约重新生成，DuckDB 只读实跑）：
  def_2（成人 20+ 未加权命中）合计 **1,620 行**，分周期：05-06=141、07-08=275、
  09-10=264、11-12=234、13-14=215、15-16=232、17-18=259；99-04 为 0（HbA1c/FPG
  子组在该周期不可评估，按设计置缺失而非 0 命中）。对照：同口径 def_1 合计 6,653 行。


- literature.json 中「总患病率」定义含复合伪变量条件（LBXGH/LBXGLU，自然语言 expr），
  不可机翻：sql_gen 显式报错而非生成错误 SQL；总患病率在分析层由 def 自报 ∪ def 未诊断
  组合（R 端 OR 两列布尔），README/交付中注明。
- 成人 20+ 排除妊娠：SQL/R 均按 RIDEXPRG=1 剔除、NULL（男性/未应答）保留；
  若需同时剔除「未知妊娠(3)」属口径决定，改 config.population 后重生成。
- OGTT 仅 05-06..15-16（6 周期，OGTT 无 J/L）；HbA1c/FPG 仅 05-06 起（7 周期）——
  生成器按 cycle_cover 自动收缩定义可评估周期，而不是报错。
- 自定义人群（preset=custom）需同时提供 custom_filter（SQL）与 custom_filter_r（R），
  两端片段由使用者负责保持一致。
