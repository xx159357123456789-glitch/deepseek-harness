"""NHANES Step 2 R 脚本项目包生成器（方案 B 交付形态）。

生成一键可复现 R 项目：config.yml + sql/extract.sql + 00_extract.R +
01_analysis.R + 02_tables.R + README.md。模板习惯对齐
D:/codex/nhanes/data/reproduction/ 两个既有 R 项目（只读参考，不改 codex）：
- svydesign(id = ~SDMVPSU, strata = ~SDMVSTRA, weights = ~weight, nest = TRUE)
- 跨周期合并权重 = 2 年权重 / 周期数（WTMEC2YR * 1/K）
- gtsummary tbl_svysummary → as_flex_table → save_as_docx

权重分支（FPG/OGTT）从 availability.json 的 weight_col 字段派生，不硬编码；
子样本深度按 availability 样本量合计升序推导，并校验分支周期嵌套。
subpopulation 一律 subset()（domain analysis），不删行。

仅 Python 标准库。python r_gen.py --out <目录> 生成 Menke 默认包。
"""

from __future__ import annotations

import argparse
import re
from pathlib import Path

import sql_gen
from config_schema import MENKE_DEFAULT_CONFIG, render_yaml, validate_config

HERE = Path(__file__).resolve().parent


def _sub(template, **tokens):
    out = template
    for k, v in tokens.items():
        out = out.replace("@@" + k + "@@", v)
    return out


def weight_branches(availability, base_weight):
    """权重分支派生（availability weight_col → 深度排序）。

    深度依据：携带该权重列的指标样本量合计（availability totals.nn 取各指标
    最大值）——样本量越小，子样本越深。返回按深度降序的
    (weight_col, size, [indicator...]) 列表，并校验深分支周期 ⊆ 浅分支周期
    （覆盖赋值成立的前提）。"""
    sizes = {}
    cycles = {}
    owners = {}
    for var, ind in availability["indicators"].items():
        wc = ind["weight_col"]
        nn = (ind.get("totals") or {}).get("nn") or 0
        sizes[wc] = max(sizes.get(wc, 0), nn)
        cycles.setdefault(wc, set()).update(
            c for c, x in ind["cycles"].items() if x.get("exists")
        )
        owners.setdefault(wc, []).append(var)
    if base_weight not in sizes:
        raise ValueError(f"base_weight {base_weight!r} 不在 availability.json weight_col 内")
    order = sorted(sizes, key=lambda w: (sizes[w], w))  # 深度降序（样本量升序）
    for shallow, deep in zip(order[1:], order):
        if not cycles[deep] <= cycles[shallow]:
            raise ValueError(
                f"权重分支周期不嵌套：{deep} 的周期 {sorted(cycles[deep])} "
                f"⊄ {shallow} 的周期 {sorted(cycles[shallow])}，覆盖赋值不成立"
            )
    return [(w, sizes[w], owners[w]) for w in order]


def def_branch_weight(defn, availability, branches):
    """定义的分支权重 = 其涉及指标的 weight_col 中深度最深者。"""
    logic = defn["logic"]
    vars_ = [c["var"] for c in logic["conditions"]]
    for g in logic.get("groups", []):
        vars_ += [c["var"] for c in g["conditions"]]
    wcs = [availability["indicators"][v]["weight_col"]
           for v in vars_ if v in availability["indicators"]]
    for wc, _size, _owners in branches:  # branches 深度降序，首个命中即最深
        if wc in wcs:
            return wc
    raise ValueError(f"定义 {defn['name']!r} 无已知 weight_col 分支")


def population_r(cfg):
    """人群过滤 → R subset 条件片段（与 sql_gen.population_where 同口径）。"""
    p = cfg["population"]
    preset = p["preset"]
    if preset == "custom":
        frag = p.get("custom_filter_r")
        if not isinstance(frag, str) or not frag.strip():
            raise ValueError('population.preset="custom" 需要 population.custom_filter_r（R 条件片段）')
        return frag.strip()
    conds = []
    if preset == "adults_20plus":
        conds.append(f"RIDAGEYR >= {int(p['age_min'])}")
        if p.get("age_max") is not None:
            conds.append(f"RIDAGEYR <= {int(p['age_max'])}")
    if p.get("exclude_pregnant"):
        conds.append("(is.na(RIDEXPRG) | RIDEXPRG != 1)")
    return " & ".join(conds) if conds else "TRUE"


def _r_cycles(cycles):
    return "c(" + ", ".join('"' + c + '"' for c in cycles) + ")"


def _def_block(k, defn, branch_wc, cfg):
    """单个定义的分析代码块。R 字符串内的换行转义用 R 的 \n。"""
    outs = cfg["outputs"]
    lines = []
    lines.append("## ---- def_" + str(k) + " = " + defn["name"] + " ----")
    lines.append("## 分支权重：" + branch_wc + "（availability.json weight_col 派生，非硬编码）")
    lines.append("## subpopulation 声明：subset() 做 domain analysis——保留完整设计结构、不删行")
    lines.append("## （删行会破坏层/PSU 结构，导致方差估计失真）")
    lines.append("sub_" + str(k) + " <- subset(design, !is.na(def_" + str(k) + ") & !is.na(weight) & "
                 + population_r(cfg) + ")")
    if outs.get("prevalence_ci", True):
        lines.append("p_" + str(k) + ' <- svyciprop(~def_' + str(k) + ', sub_' + str(k)
                     + ', method = "logit", level = 0.95)')
        lines.append("ci_" + str(k) + " <- suppressMessages(confint(p_" + str(k) + "))")
        lines.append('cat(sprintf("def_' + str(k) + ' 总患病率 = %.4f（95%%CI %.4f-%.4f，未加权 n=%%d）\\n", '
                     + "coef(p_" + str(k) + "), ci_" + str(k) + "[1], ci_" + str(k)
                     + "[2], nrow(sub_" + str(k) + "$variables)))")
    else:
        lines.append("p_" + str(k) + " <- svymean(~def_" + str(k) + ", sub_" + str(k) + ")")
        lines.append('cat(sprintf("def_' + str(k) + ' 总患病率 = %.4f（未加权 n=%%d）\\n", '
                     + "coef(p_" + str(k) + ")[1], nrow(sub_" + str(k) + "$variables)))")
    if outs.get("trend_by_cycle", True):
        lines.append("prev_" + str(k) + " <- svyby(~def_" + str(k) + ", ~cycle, sub_" + str(k)
                     + ', svyciprop, method = "logit", vartype = c("se", "ci"))')
        lines.append("write.csv(prev_" + str(k) + ', "results/prevalence_by_cycle_def_' + str(k)
                     + '.csv", row.names = FALSE, fileEncoding = "UTF-8")')
    for g in outs.get("subgroups", []):
        lines.append("prev_" + g + "_" + str(k) + " <- svyby(~def_" + str(k) + ", ~" + g + ", sub_"
                     + str(k) + ', svyciprop, method = "logit", vartype = c("se", "ci"))')
        lines.append("write.csv(prev_" + g + "_" + str(k) + ', "results/prevalence_by_' + g
                     + "_def_" + str(k) + '.csv", row.names = FALSE, fileEncoding = "UTF-8")')
    if outs.get("trend_test", True):
        lines.append("trend_" + str(k) + ' <- svychisq(~cycle_num + def_' + str(k) + ", sub_"
                     + str(k) + ', statistic = "Chisq")  # Rao-Scott 近似趋势检验')
        lines.append('cat("def_' + str(k) + ' 分周期趋势检验：\\n"); print(trend_' + str(k) + ")")
    return "\n".join(lines)


def _table_block(k, defn, cfg):
    """单个定义的 gtsummary 表格块（对齐 codex 项目调用形态）。"""
    label = defn["name"].replace('"', "").replace("'", "")
    includes = ", ".join(cfg["outputs"].get("subgroups", ["gender"]))
    return "\n".join([
        "## ---- def_" + str(k) + " = " + defn["name"] + " ----",
        'df$outcome <- factor(df$def_' + str(k) + ', levels = c(0, 1), labels = c("No", "Yes"))',
        "design_" + str(k) + " <- subset(design, !is.na(def_" + str(k) + ") & " + population_r(cfg) + ")",
        "tbl_" + str(k) + " <- tbl_svysummary(design_" + str(k) + ",",
        "                        by = outcome,",
        "                        include = c(" + includes + "),",
        '                        statistic = list(all_continuous() ~ "{median} ({p25}, {p75})",',
        '                                         all_categorical() ~ "{n_unweighted} ({p}%)"),',
        '                        missing = "no") %>%',
        "  add_overall() %>%",
        "  add_p() %>%",
        "  bold_p() %>%",
        '  modify_header(all_stat_cols() ~ "**{level}**, N = {n_unweighted}") %>%',
        '  modify_spanning_header(stat_0 ~ NA, update = all_stat_cols() ~ "**def_'
        + str(k) + " " + label + '**")',
        "tbl_" + str(k) + " %>% as_flex_table() %>% flextable::save_as_docx("
        'path = "tables/table1_def_' + str(k) + '.docx")',
    ])


R_00_EXTRACT = r"""# NHANES Step 2 · 00_extract.R（自动生成：r_gen.py，勿手改）
# 执行经云端试跑的取数 SQL 草稿（sql/extract.sql），结果写 data/analysis.rds
# 只读：duckdb 连接 read_only = TRUE，不写库。
suppressPackageStartupMessages({
  library(DBI)
  library(duckdb)
  library(yaml)
})

cfg <- yaml::read_yaml("config.yml")
sql_text <- paste(readLines("sql/extract.sql", warn = FALSE), collapse = "
")
cat("== NHANES Step 2 取数 ==
仓库:", cfg$warehouse$path, "
")

con <- dbConnect(duckdb(), dbdir = cfg$warehouse$path, read_only = cfg$warehouse$read_only)
on.exit(dbDisconnect(con, shutdown = TRUE), add = TRUE)
df <- dbGetQuery(con, sql_text)
cat(sprintf("取数完成：%d 行 × %d 列
", nrow(df), ncol(df)))
dir.create("data", showWarnings = FALSE)
saveRDS(df, "data/analysis.rds")
cat("已写出 data/analysis.rds
")
"""

R_01_ANALYSIS = r"""# NHANES Step 2 · 01_analysis.R（自动生成：r_gen.py，勿手改）
# survey 抽样设计 + 患病率/95%CI + 分周期趋势 + 亚组 + 趋势检验
# 运行前置：00_extract.R 已产出 data/analysis.rds
suppressPackageStartupMessages({
  library(survey)
  library(yaml)
})

options(survey.lonely.psu = "adjust")  # 孤立 PSU 调整（跨周期合并设计的常规处理）

cfg <- yaml::read_yaml("config.yml")
df <- readRDS("data/analysis.rds")

## ---- 抽样设计声明 ----
## 跨周期合并权重：2 年权重 ÷ 纳入周期数（对齐既有复现项目 WTMEC2YR * 1/周期数 的习惯）
k_cycles <- @@K_CYCLES@@   # 纳入周期数
df$cycle <- factor(df$cycle, levels = @@CYCLES_R@@)
df$cycle_num <- as.integer(df$cycle)

## 权重分支：由 availability.json 各指标 weight_col 字段派生（非硬编码）
## 主样本 @@BASE_WEIGHT@@（DEMO 表）；子样本按样本量升序为深分支：
@@BRANCH_COMMENT@@

## 覆盖赋值（浅分支在前，深分支在后覆盖；子样本嵌套已由生成器校验）：
@@BRANCH_ASSIGN@@
## 行权重 = 所属分支的子样本权重 ÷ 周期数；无子样本权重的行回落主样本权重

## 亚组变量
df$age_group <- cut(df$RIDAGEYR, breaks = c(19, 39, 59, Inf),
                    labels = c("20-39", "40-59", "60+"), right = TRUE)
df$gender <- factor(df$RIAGENDR, levels = c(1, 2), labels = c("Male", "Female"))
df$race_ethnicity <- factor(df$RIDRETH1, levels = c(1, 2, 3, 4, 5),
                            labels = c("Mexican American", "Other Hispanic",
                                       "NH White", "NH Black", "Other Race"))

## 总设计：跨周期合并（nest = TRUE 使层/PSU 在周期间嵌套对应）
design <- svydesign(data = df, id = ~@@PSU@@, strata = ~@@STRATA@@,
                    weights = ~weight, nest = TRUE)

dir.create("results", showWarnings = FALSE)

@@DEF_BLOCKS@@

saveRDS(list(design = design, df = df), "data/analysis_design.rds")
cat("01_analysis.R 完成：结果在 results/，设计对象在 data/analysis_design.rds
")
"""

R_02_TABLES = r"""# NHANES Step 2 · 02_tables.R（自动生成：r_gen.py，勿手改）
# gtsummary 表格，对齐既有复现项目 tbl_svysummary → as_flex_table → docx 的习惯
# 运行前置：01_analysis.R 已产出 data/analysis_design.rds
suppressPackageStartupMessages({
  library(survey)
  library(gtsummary)
  library(flextable)
  library(yaml)
})

obj <- readRDS("data/analysis_design.rds")
design <- obj$design
df <- obj$df

dir.create("tables", showWarnings = FALSE)

@@TABLE_BLOCKS@@

cat("02_tables.R 完成：表格在 tables/
")
"""

PKG_README = r"""# @@PROJECT@@ — NHANES Step 2 可复现分析包（r_gen.py 自动生成）

## 来源
@@LIT_LINES@@

## 分析定义
@@DEF_LINES@@

## 运行顺序（工作目录 = 本包根目录）

    Rscript 00_extract.R    # 执行 sql/extract.sql（DuckDB 只读），产出 data/analysis.rds
    Rscript 01_analysis.R   # survey 设计 + 患病率/95%CI/趋势/亚组，产出 results/*.csv
    Rscript 02_tables.R     # gtsummary 表格，产出 tables/*.docx

R 包依赖：DBI, duckdb, yaml, survey, gtsummary, flextable

## 配置（config.yml）
- literature：文献与定义名（来自 Step 1 literature.json）
- population：人群（preset=adults_20plus 时 RIDAGEYR >= age_min，exclude_pregnant 剔除 RIDEXPRG=1）
- cycles：纳入周期
- design：base_weight / weight_divisor=cycles / strata / psu / nest
- outputs：患病率+95%CI、分周期趋势、亚组、趋势检验开关
- warehouse：DuckDB 路径（read_only 必须为 true）

## 抽样设计与权重
- svydesign(id = ~@@PSU@@, strata = ~@@STRATA@@, weights = ~weight, nest = TRUE)
- 跨周期合并：2 年权重 ÷ 周期数（本包 K = @@K_CYCLES@@）
- 权重分支由 availability.json 的 weight_col 字段派生：
@@BRANCH_LINES@@
- subpopulation 用 subset()（domain analysis）声明分析域，**不删行**：
  删行会破坏层/PSU 结构，导致方差估计失真。

## 真实性与诚实规则
- 凡未经真实试跑验证的数字不得标注「已验证」
- DIQ010 的 7（拒绝）/9（不知道）只在分析层置缺失（DIQ010_an），不改原值列
- 可行性数字区分实测与估算；本包 README 不背书未运行的结果
"""


def gen_r_project(cfg, sql_text, literature, availability, out_dir):
    """生成 R 项目包到 out_dir/<slug>/，返回 {文件相对路径: 绝对路径}。"""
    errors = validate_config(cfg)
    if errors:
        raise ValueError("配置校验失败: " + "; ".join(errors))
    lit, defs = sql_gen.selected_definitions(cfg, literature)
    cycles = list(availability["cycle_keys"]) if cfg["cycles"] == "all" else list(cfg["cycles"])
    evaluable = [c for c in cycles if any(c in sql_gen.def_cycles(d, availability) for d in defs)]
    if not evaluable:
        raise ValueError("所选定义在所选周期内无一可评估")

    branches = weight_branches(availability, cfg["design"]["base_weight"])
    base = cfg["design"]["base_weight"]

    # 分支注释（深度降序）与覆盖赋值行（浅→深：先浅后深，深者覆盖）
    comment_lines = []
    assign_lines = ["df$weight <- df$" + base + " / k_cycles"]
    for wc, size, owners in branches:
        comment_lines.append(
            "##   " + wc + "（" + f"{size:,}" + " 人，availability 指标: " + "/".join(owners) + "）"
        )
    for wc, _size, _owners in reversed(branches):
        if wc == base:
            continue
        comment_lines.append("##     -> 携带 " + wc + " 的行走 " + wc + " 分支")
        assign_lines.append(
            "df$weight <- ifelse(!is.na(df$" + wc + "), df$" + wc
            + " / k_cycles, df$weight)  # " + wc + " 分支（weight_col 派生）"
        )

    def_blocks = []
    table_blocks = []
    def_lines = []
    for k, d in enumerate(defs, start=1):
        bwc = def_branch_weight(d, availability, branches)
        def_blocks.append(_def_block(k, d, bwc, cfg))
        table_blocks.append(_table_block(k, d, cfg))
        def_lines.append("- def_" + str(k) + " = " + d["name"]
                         + "（分支权重 " + bwc + "；可评估周期 " + "/".join(evaluable) + "）")

    lit_lines = ["- 文献 " + lit["id"] + "（PMID " + str(lit.get("pmid")) + "）",
                 "- " + str(lit.get("citation", ""))]
    slug = re.sub(r"[^A-Za-z0-9_.-]+", "-", cfg["project"])
    pkg = Path(out_dir) / slug
    pkg.mkdir(parents=True, exist_ok=True)
    (pkg / "sql").mkdir(exist_ok=True)

    written = {}

    def _put(rel, text):
        path = pkg / rel
        path.write_text(text, encoding="utf-8", newline="\n")
        written[rel] = str(path)

    _put("config.yml", render_yaml(cfg))
    _put("sql/extract.sql", sql_text)
    _put("00_extract.R", R_00_EXTRACT)
    _put("01_analysis.R", _sub(
        R_01_ANALYSIS,
        K_CYCLES=str(len(evaluable)),
        CYCLES_R=_r_cycles(evaluable),
        BASE_WEIGHT=base,
        STRATA=cfg["design"]["strata"],
        PSU=cfg["design"]["psu"],
        BRANCH_COMMENT="\n".join(comment_lines),
        BRANCH_ASSIGN="\n".join(assign_lines),
        DEF_BLOCKS="\n\n".join(def_blocks),
    ))
    _put("02_tables.R", _sub(R_02_TABLES, TABLE_BLOCKS="\n\n".join(table_blocks)))
    _put("README.md", _sub(
        PKG_README,
        PROJECT=cfg["project"],
        LIT_LINES="\n".join(lit_lines),
        DEF_LINES="\n".join(def_lines),
        PSU=cfg["design"]["psu"],
        STRATA=cfg["design"]["strata"],
        K_CYCLES=str(len(evaluable)),
        BRANCH_LINES="\n".join(comment_lines),
    ))
    return written


def main():
    ap = argparse.ArgumentParser(description="生成 NHANES Step 2 R 项目包（Menke 默认配置）")
    ap.add_argument("--out", required=True, help="输出目录（包写入 <out>/<project-slug>/）")
    args = ap.parse_args()
    literature = sql_gen.load_json(sql_gen.LITERATURE_PATH)
    availability = sql_gen.load_json(sql_gen.AVAILABILITY_PATH)
    cfg = MENKE_DEFAULT_CONFIG
    sql_text = sql_gen.gen_extract_sql(cfg, literature, availability)
    written = gen_r_project(cfg, sql_text, literature, availability, args.out)
    for rel in sorted(written):
        print("written:", written[rel])


if __name__ == "__main__":
    main()
