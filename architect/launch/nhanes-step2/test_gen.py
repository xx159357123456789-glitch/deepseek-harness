"""NHANES Step 2 生成器离线断言（不联网、不连库）。

覆盖计划 NHANES-STEP2-GEN-001 的 S1/S2 场景：
1. Menke 口径② SQL 含 DIQ010 IN (2, 3)（等价形式）与 7/9 分析内缺失 CASE
2. AND/OR 嵌套布尔正确（OR 子组括号包裹）
3. 含 GHB/GLU 周期表的 SEQN JOIN
4. 01_analysis.R 含 WTSAF2YR / WTSOG2YR（由 availability weight_col 派生）、
   subset() 声明、SDMVSTRA / SDMVPSU、svydesign
5. config fixture（Menke）产出 config.yml 且校验通过
6. 顶层 OR 定义（ada）生成括号包裹的 OR；OGTT_I 表映射

运行：py -3.11 test_gen.py   （退出码 0 = 全部通过）
"""

import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import sql_gen
from config_schema import MENKE_DEFAULT_CONFIG, render_yaml, validate_config
import r_gen

RESULTS = []


def check(name, cond, detail=""):
    RESULTS.append(bool(cond))
    tag = "PASS" if cond else "FAIL"
    suffix = "  << " + detail if (detail and not cond) else ""
    print(f"{tag}  {name}{suffix}")


lit = sql_gen.load_json(sql_gen.LITERATURE_PATH)
avail = sql_gen.load_json(sql_gen.AVAILABILITY_PATH)
cfg = MENKE_DEFAULT_CONFIG

# ---- 1-3. Menke 取数 SQL ----
sql = sql_gen.gen_extract_sql(cfg, lit, avail)
check("口径②含 DIQ010 IN (2, 3)",
      "IN (2, 3)" in sql, sql[:400])
check("DIQ010 7/9 分析内缺失 CASE（原值列不改）",
      "(CASE WHEN t_diq.DIQ010 IN (7, 9) THEN NULL ELSE t_diq.DIQ010 END)" in sql)
check("OR 子组括号包裹", "((t_ghb.LBXGH >= 6.5) OR (t_glu.LBXGLU >= 126))" in sql)
check("GHB_D 经 SEQN JOIN", "LEFT JOIN GHB_D AS t_ghb ON t_ghb.SEQN = d.SEQN" in sql)
check("GLU_D 经 SEQN JOIN", "LEFT JOIN GLU_D AS t_glu ON t_glu.SEQN = d.SEQN" in sql)
check("def_2 不可评估周期置 NULL", "CAST(NULL AS INTEGER) AS def_2" in sql)
check("草稿诚实标注（未验证前不标已验证）", "草稿" in sql and "已验证" in sql)
for c in avail["cycle_keys"]:
    check(f"周期 {c} 在 UNION ALL 中", f"'{c}' AS cycle" in sql)

# ---- 冒烟/估算 SQL 生成 ----
smoke = sql_gen.gen_smoke_criterion_sql(avail)
check("冒烟判据含十周期 DIQ 非空计数",
      "FROM DIQ WHERE DIQ010 IS NOT NULL" in smoke and "FROM DIQ_J WHERE DIQ010 IS NOT NULL" in smoke)
check("冒烟判据含 TOTAL 合计行", "SELECT 'TOTAL', SUM(n_nonnull) FROM per_cycle" in smoke)
est = sql_gen.gen_estimation_sql(cfg, lit, avail)
check("估算另列 SQL 含 n_pop_filtered", "n_pop_filtered" in est)

# ---- 顶层 OR（ada）生成 ----
cfg_ada = {**cfg, "literature": {"id": "ada-standards", "pmid": None, "definitions": ["糖尿病前期"]}}
sql_ada = sql_gen.gen_extract_sql(cfg_ada, lit, avail)
check("顶层 OR 三条件括号包裹",
      "((t_ghb.LBXGH BETWEEN 5.7 AND 6.4) OR (t_glu.LBXGLU BETWEEN 100 AND 125) "
      "OR (t_ogtt.LBXGLT BETWEEN 140 AND 199))" in sql_ada)
check("OGTT_I 表映射（15-16）", "LEFT JOIN OGTT_I AS t_ogtt ON t_ogtt.SEQN = d.SEQN" in sql_ada)
check("ada OR 语义：17-18 靠 HbA1c/FPG 仍可评估", "'17-18' AS cycle" in sql_ada)
check("ada 不可评估周期（99-04）未纳入并注明", "'99-00' AS cycle" not in sql_ada and "未纳入周期" in sql_ada)
check("口径② AND 语义：99-04 周期 def_2 置 NULL（子组不可评估）",
      "CAST(NULL AS INTEGER) AS def_2" in sql)

# ---- 4-5. R 项目包 ----
with tempfile.TemporaryDirectory() as td:
    written = r_gen.gen_r_project(cfg, sql, lit, avail, td)
    for rel in ("config.yml", "sql/extract.sql", "00_extract.R", "01_analysis.R", "02_tables.R", "README.md"):
        check(f"包内文件 {rel} 已生成", rel in written)
    r01 = Path(written["01_analysis.R"]).read_text(encoding="utf-8")
    check("WTSAF2YR 由 weight_col 派生进 01_analysis.R", "WTSAF2YR" in r01)
    check("WTSOG2YR 由 weight_col 派生进 01_analysis.R", "WTSOG2YR" in r01)
    check("权重派生声明（weight_col 字样）", "weight_col" in r01)
    check("分支覆盖赋值（WTSOG2YR / k_cycles）", "df$WTSOG2YR / k_cycles" in r01)
    check("subset() subpopulation 声明", "subset(design" in r01)
    check("不删行注释", "不删行" in r01)
    check("SDMVSTRA / SDMVPSU 进 svydesign",
          "~SDMVPSU" in r01 and "~SDMVSTRA" in r01 and "svydesign(data = df" in r01)
    check("跨周期权重除以周期数（K=10）", "k_cycles <- 10" in r01)
    r02 = Path(written["02_tables.R"]).read_text(encoding="utf-8")
    check("02_tables.R 含 tbl_svysummary", "tbl_svysummary" in r02)
    pkg_cfg = Path(written["config.yml"]).read_text(encoding="utf-8")
    check("config.yml = render_yaml(fixture)", pkg_cfg == render_yaml(cfg))
    check("config fixture 校验通过", validate_config(cfg) == [])

print()
print(f"{sum(RESULTS)}/{len(RESULTS)} checks passed")
sys.exit(0 if all(RESULTS) else 1)
