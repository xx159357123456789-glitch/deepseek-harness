"""NHANES Step 2 取数 SQL 生成器。

读上游契约（只读，勿改）：
- architect/launch/nhanes-step1/literature.json  文献定义（嵌套 logic schema）
- architect/launch/nhanes-step1/availability.json 周期键 / 指标可用性 / weight_col

生成规则（对照 architect/specs/nhanes-step2-analysis-spec.md §1/§3/§4）：
- 嵌套布尔：顶层 conditions 按 logic.type 连接，groups 子组内部 OR、整体括号包裹
- 各条件按 cycle_cover JOIN 对应周期表于 SEQN；跨周期 UNION ALL，列结构固定
- DIQ010 的 7/9 → CASE WHEN 生成分析列 DIQ010_an（NULL），不改原值列（spec §4）
- 表名映射：99-00→DIQ, 01-02→DIQ_B, ..., 17-18→DIQ_J；
  GHB_D..J / GLU_D..J / OGTT_D..I 同构（OGTT 无 J：17-18 无 LBXGLT）

仅 Python 标准库。`python sql_gen.py` 打印 Menke 默认配置的取数 SQL 草稿
与冒烟 SQL。
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

from config_schema import MENKE_DEFAULT_CONFIG

HERE = Path(__file__).resolve().parent
UPSTREAM = HERE.parent / "nhanes-step1"
LITERATURE_PATH = UPSTREAM / "literature.json"
AVAILABILITY_PATH = UPSTREAM / "availability.json"

# 周期 → 表后缀字母（99-00 无后缀）
CYCLE_SUFFIX = {
    "99-00": "", "01-02": "B", "03-04": "C", "05-06": "D", "07-08": "E",
    "09-10": "F", "11-12": "G", "13-14": "H", "15-16": "I", "17-18": "J",
}

FAMILY_ALIAS = {"DEMO": "d", "DIQ": "t_diq", "GHB": "t_ghb", "GLU": "t_glu", "OGTT": "t_ogtt"}
FAMILY_ORDER = ["DIQ", "GHB", "GLU", "OGTT"]

# DEMO 表直取变量（年龄/性别/种族/妊娠状态）
DEMO_VARS = ("RIDAGEYR", "RIAGENDR", "RIDRETH1", "RIDEXPRG")
# 权重列 → 所在表族（WTMEC2YR 在 DEMO；WTSAF2YR 在 GLU；WTSOG2YR 在 OGTT）
WEIGHT_FAMILY = {"WTMEC2YR": "DEMO", "WTSAF2YR": "GLU", "WTSOG2YR": "OGTT"}
# 分析内缺失（spec §4）：DIQ010 的 7=拒绝 / 9=不知道 → 分析值 NULL，不改原值列
ANALYSIS_MISSING = {"DIQ010": (7, 9)}

_VAR_RE = re.compile(r"[A-Za-z][A-Za-z0-9_]*")
_EXPR_RE = re.compile(r"[A-Za-z0-9 (),.<>=!+\-*]+")


def load_json(path):
    import json
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def family_of(var, availability):
    """变量 → 表族。指标走 availability.table_range；其余限 DEMO 白名单与权重列。"""
    ind = availability["indicators"].get(var)
    if ind is not None:
        return ind["table_range"].replace("_*", "")
    if var in WEIGHT_FAMILY:
        return WEIGHT_FAMILY[var]
    if var in DEMO_VARS:
        return "DEMO"
    raise ValueError(f"未知变量 {var!r}：不在 availability.json 指标、DEMO 白名单或权重列内")


def table_ref(family, cycle):
    suffix = CYCLE_SUFFIX[cycle]
    return family + ("_" + suffix if suffix else "")


def cover_set(cond, availability):
    cc = cond.get("cycle_cover", "all")
    keys = set(availability["cycle_keys"])
    if cc == "all":
        return set(keys)
    unknown = [c for c in cc if c not in keys]
    if unknown:
        raise ValueError(f"cycle_cover 含未知周期 {unknown}")
    return set(cc)


def check_atomic(cond):
    """原子条件检查：复合/自然语言条件（如 literature.json 里『总患病率』的
    LBXGH/LBXGLU 伪变量）不可机翻，显式报错而不是生成错误 SQL。"""
    if not _VAR_RE.fullmatch(cond.get("var", "")):
        raise ValueError(f"复合条件不可机翻（需在分析层组合）: {cond!r}")
    if not _EXPR_RE.fullmatch(cond.get("expr", "").strip()):
        raise ValueError(f"expr 含不支持字符: {cond!r}")


def analysis_expr(alias, var):
    """条件/守卫用的变量表达式；DIQ010 走 7/9→NULL 的 CASE（分析内缺失）。"""
    if var in ANALYSIS_MISSING:
        vals = ", ".join(str(v) for v in ANALYSIS_MISSING[var])
        return f"(CASE WHEN {alias}.{var} IN ({vals}) THEN NULL ELSE {alias}.{var} END)"
    return f"{alias}.{var}"


def cond_sql(cond, availability):
    """原子条件 → SQL 片段。返回 (sql, family, var)。"""
    check_atomic(cond)
    var, expr = cond["var"], cond["expr"].strip()
    family = family_of(var, availability)
    alias = FAMILY_ALIAS[family]
    return f"{analysis_expr(alias, var)} {expr}", family, var


def def_cycles(defn, availability):
    """定义可评估周期：布尔单元 = 顶层条件与每个 group。
    AND 定义取单元 cover 交集；OR 定义取并集。单元 cover：
    条件 = 自身 cycle_cover；group = 成员 cover 并集（OR 子组至少一个成员可评估）。"""
    logic = defn["logic"]
    units = [cover_set(c, availability) for c in logic["conditions"]]
    for g in logic.get("groups", []):
        units.append(set().union(*(cover_set(c, availability) for c in g["conditions"])))
    if not units:
        return set()
    if logic.get("type", "AND") == "AND":
        return set.intersection(*units)
    return set.union(*units)


def _term(cond, availability, cycle):
    if cycle not in cover_set(cond, availability):
        return None
    return cond_sql(cond, availability)


def def_parts(defn, availability, cycle):
    """cycle 上定义的布尔部件。不可评估返回 None。
    返回 dict(pred, guard_whens, terms)；guard_whens 为 CASE 前置 WHEN 行。"""
    if cycle not in def_cycles(defn, availability):
        return None
    logic = defn["logic"]
    ltype = logic.get("type", "AND")
    top = [t for t in (_term(c, availability, cycle) for c in logic["conditions"]) if t]
    groups = []
    for g in logic.get("groups", []):
        members = [t for t in (_term(c, availability, cycle) for c in g["conditions"]) if t]
        if members:
            groups.append(members)
    if not top and not groups:
        return None

    def _group_sql(members):
        gtype = " OR "  # groups 子组为 OR（literature.json 嵌套 schema）
        return "(" + gtype.join(f"({m[0]})" for m in members) + ")"

    parts = [f"({t[0]})" for t in top] + [_group_sql(g) for g in groups]
    pred = f" {ltype} ".join(parts) if len(parts) > 1 else parts[0]
    if ltype == "OR" and len(parts) > 1:
        pred = f"({pred})"

    # 可评估性守卫（CASE WHEN 前置）：AND 角色的每个条件缺失即不可评估；
    # OR 角色（顶层 OR / group）全部成员缺失才不可评估。
    guard_whens = []
    if ltype == "AND":
        for sql, family, var in top:
            guard_whens.append(f"WHEN {analysis_expr(FAMILY_ALIAS[family], var)} IS NULL THEN CAST(NULL AS INTEGER)")
        for members in groups:
            nulls = " AND ".join(
                f"{FAMILY_ALIAS[m[1]]}.{m[2]} IS NULL" for m in members
            )
            guard_whens.append(f"WHEN {nulls} THEN CAST(NULL AS INTEGER)")
    else:
        all_terms = list(top) + [m for g in groups for m in g]
        nulls = " AND ".join(f"{FAMILY_ALIAS[t[1]]}.{t[2]} IS NULL" for t in all_terms)
        guard_whens.append(f"WHEN {nulls} THEN CAST(NULL AS INTEGER)")

    terms = list(top) + [m for g in groups for m in g]
    return {"pred": pred, "guard_whens": guard_whens, "terms": terms}


def selected_definitions(cfg, literature):
    lit = next((x for x in literature if x["id"] == cfg["literature"]["id"]), None)
    if lit is None:
        raise ValueError(f"literature.json 中找不到 {cfg['literature']['id']!r}")
    defs = [d for d in lit["definitions"] if d["name"] in cfg["literature"]["definitions"]]
    missing = set(cfg["literature"]["definitions"]) - {d["name"] for d in defs}
    if missing:
        raise ValueError(f"文献 {lit['id']} 下找不到定义 {missing}")
    return lit, defs


def population_where(cfg):
    """人群过滤 → SQL WHERE（成人 20+ 默认排除妊娠：RIDEXPRG=1 剔除，
    男性/未应答为 NULL 自然保留）。"""
    p = cfg["population"]
    preset = p["preset"]
    if preset == "custom":
        frag = p["custom_filter"].strip()
        return f"WHERE {frag}" if frag else "-- 无人群过滤（custom 为空）"
    conds = []
    if preset == "adults_20plus":
        conds.append(f"d.RIDAGEYR >= {int(p['age_min'])}")
        if p.get("age_max") is not None:
            conds.append(f"d.RIDAGEYR <= {int(p['age_max'])}")
    if p.get("exclude_pregnant"):
        conds.append("(d.RIDEXPRG IS NULL OR d.RIDEXPRG <> 1)")
    if not conds:
        return "-- 无人群过滤（all_ages）"
    return "WHERE " + " AND ".join(f"({c})" for c in conds)


def _cycle_block(defs, cfg, availability, cycle):
    """单个周期的 SELECT 块。列结构跨周期固定，缺失表族以 NULL 占位。"""
    parts = [(d, def_parts(d, availability, cycle)) for d in defs]
    used = []  # 本 cycle 用到的表族（DEMO 除外，按 FAMILY_ORDER）
    for _, p in parts:
        if p is None:
            continue
        for _, family, _ in p["terms"]:
            if family != "DEMO" and family not in used:
                used.append(family)
    used = [f for f in FAMILY_ORDER if f in used]
    has = {f: (f in used) for f in FAMILY_ORDER}

    def _nul(kind):
        return f"CAST(NULL AS {kind})"

    cols = [f"  '{cycle}' AS cycle", "  d.SEQN"]
    for var in ("RIDAGEYR",):
        cols.append(f"  CAST(d.{var} AS DOUBLE) AS {var}")
    for var in ("RIAGENDR", "RIDRETH1", "RIDEXPRG", "SDMVSTRA", "SDMVPSU"):
        cols.append(f"  CAST(d.{var} AS INTEGER) AS {var}")
    cols.append(f"  CAST(d.WTMEC2YR AS DOUBLE) AS WTMEC2YR")
    # 子样本权重与化验列：表族未 JOIN 的周期以 NULL 占位（列结构恒定）
    cols.append(f"  {'CAST(t_glu.WTSAF2YR AS DOUBLE)' if has['GLU'] else _nul('DOUBLE')} AS WTSAF2YR")
    cols.append(f"  {'CAST(t_ogtt.WTSOG2YR AS DOUBLE)' if has['OGTT'] else _nul('DOUBLE')} AS WTSOG2YR")
    cols.append(f"  {'CAST(t_diq.DIQ010 AS DOUBLE)' if has['DIQ'] else _nul('DOUBLE')} AS DIQ010")
    an = analysis_expr("t_diq", "DIQ010") if has["DIQ"] else _nul("DOUBLE")
    cols.append(f"  CAST({an} AS DOUBLE) AS DIQ010_an")
    cols.append(f"  {'CAST(t_ghb.LBXGH AS DOUBLE)' if has['GHB'] else _nul('DOUBLE')} AS LBXGH")
    cols.append(f"  {'CAST(t_glu.LBXGLU AS DOUBLE)' if has['GLU'] else _nul('DOUBLE')} AS LBXGLU")
    cols.append(f"  {'CAST(t_ogtt.LBXGLT AS DOUBLE)' if has['OGTT'] else _nul('DOUBLE')} AS LBXGLT")
    for i, (d, p) in enumerate(parts, start=1):
        if p is None:
            cols.append(f"  {_nul('INTEGER')} AS def_{i}")
            continue
        whens = p["guard_whens"] + [f"WHEN {p['pred']} THEN 1", "  ELSE 0"]
        case = "  CASE\n    " + "\n    ".join(whens) + f"\n  END AS def_{i}"
        cols.append(case)

    joins = [f"FROM {table_ref('DEMO', cycle)} AS d"]
    for family in used:
        alias = FAMILY_ALIAS[family]
        joins.append(f"LEFT JOIN {table_ref(family, cycle)} AS {alias} ON {alias}.SEQN = d.SEQN")
    return (
        "SELECT\n" + ",\n".join(cols) + "\n" + "\n".join(joins)
        + "\n" + population_where(cfg)
    )


def gen_extract_sql(cfg, literature, availability):
    """取数 SQL 草稿：跨周期 UNION ALL。产出列含分析列 DIQ010_an 与 def_k 布尔。"""
    lit, defs = selected_definitions(cfg, literature)
    cycles = list(availability["cycle_keys"]) if cfg["cycles"] == "all" else list(cfg["cycles"])
    blocks = []
    skipped = []
    for cycle in cycles:
        evaluable = [bool(def_cycles(d, availability)) and cycle in def_cycles(d, availability) for d in defs]
        if not any(evaluable):
            skipped.append(cycle)
            continue
        blocks.append(_cycle_block(defs, cfg, availability, cycle))
    if not blocks:
        raise ValueError("所选定义在所选周期内无一可评估")

    header = ["-- NHANES Step 2 取数 SQL 草稿（sql_gen.py 自动生成，勿手改）"]
    header.append(f"-- 文献：{lit['id']} (PMID {lit.get('pmid')}) {lit.get('citation', '')}")
    for i, d in enumerate(defs, start=1):
        cy = sorted(def_cycles(d, availability))
        header.append(f"-- 定义 def_{i} = {d['name']}（可评估周期: {', '.join(cy)}）")
    header.append("-- 嵌套布尔：顶层 conditions 按类型连接；groups 子组 OR 并括号包裹")
    header.append("-- 条件按 cycle_cover JOIN 周期表于 SEQN；跨周期 UNION ALL")
    header.append("-- 特殊值：DIQ010 的 7/9 → 分析列 DIQ010_an 为 NULL，原值列不改（spec §4）")
    header.append("-- 表名映射：99-00→DIQ, 01-02→DIQ_B, ..., 17-18→DIQ_J；GHB_D..J / GLU_D..J / OGTT_D..I 同构")
    if skipped:
        header.append(f"-- 未纳入周期（所选定义均不可评估）：{', '.join(skipped)}")
    header.append("-- 诚实规则：本 SQL 为草稿，经真实试跑验证后才可标「已验证」（spec §4）")
    return "\n".join(header) + "\n" + "\nUNION ALL\n\n".join(blocks) + ";\n"


def gen_smoke_criterion_sql(availability, var="DIQ010"):
    """冒烟判据（口径①）：未加人群过滤的十周期 DIQ010 非空合计。"""
    family = family_of(var, availability)
    lines = []
    for cycle in availability["cycle_keys"]:
        lines.append(f"  SELECT '{cycle}' AS cycle, COUNT(*) AS n_nonnull "
                     f"FROM {table_ref(family, cycle)} WHERE {var} IS NOT NULL")
    inner = "\n  UNION ALL\n".join(lines)
    return (
        "-- 冒烟判据（口径①）：未加人群过滤，各周期 DIQ010 非空计数 + 合计\n"
        "WITH per_cycle AS (\n" + inner + "\n)\n"
        "SELECT cycle, n_nonnull FROM per_cycle\n"
        "UNION ALL\n"
        "SELECT 'TOTAL', SUM(n_nonnull) FROM per_cycle\n"
        "ORDER BY cycle;\n"
    )


def gen_estimation_sql(cfg, literature, availability):
    """人群过滤行数（仅作估算另列，不混入冒烟判据）：按周期列过滤后行数与 def 计数。"""
    extract = gen_extract_sql(cfg, literature, availability).rstrip().rstrip(";")
    flag_cols = ", ".join(
        f"SUM(COALESCE(def_{i}, 0)) AS n_def_{i}"
        for i in range(1, len(cfg["literature"]["definitions"]) + 1)
    )
    return (
        "-- 估算（另列，不混入冒烟判据）：人群过滤后的行数与定义命中数（未加权）\n"
        "SELECT cycle, COUNT(*) AS n_pop_filtered, " + flag_cols + "\n"
        "FROM (\n" + extract + "\n) t\n"
        "GROUP BY cycle ORDER BY cycle;\n"
    )


def _menke_input():
    literature = load_json(LITERATURE_PATH)
    availability = load_json(AVAILABILITY_PATH)
    return literature, availability


def main():
    literature, availability = _menke_input()
    cfg = MENKE_DEFAULT_CONFIG
    print(gen_extract_sql(cfg, literature, availability))
    print()
    print(gen_smoke_criterion_sql(availability))
    print()
    print(gen_estimation_sql(cfg, literature, availability))


if __name__ == "__main__":
    main()
