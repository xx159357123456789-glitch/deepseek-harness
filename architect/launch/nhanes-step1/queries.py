#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""NHANES Step 1 调研模块 — 指标可得性查询层。

生成 availability.json：五个糖尿病相关指标在 1999–2018 十个周期的
非空样本量（nn）与加权子样本计数（weight_pos）。

数据源：云端 DuckDB v2.0.0（只读），经 SSH 在服务器上用其自带 venv
的 duckdb 执行本地生成的查询脚本（base64 传输，只读连接）。

用法：
    python queries.py            # SSH 实查云端，写 availability.json
    python queries.py --offline  # 不联网，用已核实基线写 fixture
                                 # （README 须标注冒烟状态）

基线数字来源：architect/specs/nhanes-step1-research-ui-spec.md §6
（会话内云端实测，与 nhanes-diabetes-mockup.html 一致）。
"""

import base64
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "availability.json"

# 与 availability.json / literature.json 共用的周期键（显式映射，勿改）
CYCLE_KEYS = ["99-00", "01-02", "03-04", "05-06",
              "07-08", "09-10", "11-12", "13-14", "15-16", "17-18"]

# 周期 → NHANES 数据文件后缀（99-00 无后缀，_B=01-02，…，_J=17-18）
CYCLE_SUFFIX = dict(zip(CYCLE_KEYS, ["", "B", "C", "D", "E", "F", "G", "H", "I", "J"]))

# 指标注册表：label 展示名；table_prefix 每周期表名 = prefix+后缀（空串周期的
# 表无后缀）；from_cycle 起才有该变量；weight_col 加权列（None → weight_pos=null）
INDICATORS = [
    {"name": "DIQ010", "label": "自报糖尿病", "table_prefix": "DIQ",
     "from_cycle": "99-00", "weight_col": "WTMEC2YR"},
    {"name": "DIQ160", "label": "自报糖尿病前期", "table_prefix": "DIQ",
     "from_cycle": "05-06", "weight_col": "WTMEC2YR"},
    {"name": "LBXGH", "label": "HbA1c (%)", "table_prefix": "GHB",
     "from_cycle": "05-06", "weight_col": "WTMEC2YR"},
    {"name": "LBXGLU", "label": "空腹血糖 (mg/dL)", "table_prefix": "GLU",
     "from_cycle": "05-06", "weight_col": "WTSAF2YR"},
    {"name": "LBXGLT", "label": "2hPG 口服糖耐量 (mg/dL)", "table_prefix": "OGTT",
     "from_cycle": "05-06", "to_cycle": "15-16", "weight_col": "WTSOG2YR"},
]

# ---- 已核实基线（fixture / 冒烟核对用，来源见模块 docstring）----------
# nn：每周期非空 COUNT；weight_pos：每周期权重>0 计数（MEC 权重未单列 → None）
BASELINE = {
    "DIQ010": {"nn": [9488, 10468, 9645, 9822, 9666, 10109, 9363, 9769, 9575, 8897],
               "weight_pos": [None] * 10},
    "DIQ160": {"nn": [None, None, None, 6651, 6305, 6692, 6000, 6287, 6045, 5694],
               "weight_pos": [None] * 10},
    "LBXGH":  {"nn": [None, None, None, 6493, 6427, 6930, 6145, 6643, 6326, 6045],
               "weight_pos": [None] * 10},
    "LBXGLU": {"nn": [None, None, None, 3128, 3110, 3386, 3033, 3172, 2972, 2891],
               "weight_pos": [None, None, None, 2870, 2800, 3185, 2842, 2927, 2743, 2711]},
    "LBXGLT": {"nn": [None, None, None, 2319, 2233, 2574, 2287, 2345, 2084, None],
               "weight_pos": [None, None, None, 2497, 2527, 2864, 2571, 2600, 2414, None]},
}
# 冒烟核对目标（规格 §6 真实性铁律：不等即停）
SMOKE_DIQ010_TOTAL = 96802   # 十周期非空合计
SMOKE_DIQ010_YES = 6807      # 自报"是"（DIQ010=1）合计

SSH_KEY = "C:/Users/xiaozhan/.ssh/sqtl-47.116.177.58-admin-20261107"
SSH_KNOWN_HOSTS = "C:/Users/xiaozhan/.ssh/sqtl-47.116.177.58-admin-1793242003751.known_hosts"
SSH_TARGET = "admin@47.116.177.58"
REMOTE_DB = "/home/admin/NHANES/releases/v2.0.0/nhanes.duckdb"
REMOTE_ENV = "source /home/admin/NHANES/.venv/bin/activate"


def table_for(indicator: dict, cycle: str) -> str:
    """周期 → 该指标的库表名；不在 [from_cycle, to_cycle] 区间返回 None。
    表名 = 前缀 + "_" + 后缀（99-00 无后缀段），如 DIQ / DIQ_B / GHB_J。"""
    start = CYCLE_KEYS.index(indicator["from_cycle"])
    end = CYCLE_KEYS.index(indicator.get("to_cycle", CYCLE_KEYS[-1]))
    i = CYCLE_KEYS.index(cycle)
    if i < start or i > end:
        return None
    suffix = CYCLE_SUFFIX[cycle]
    return f"{indicator['table_prefix']}_{suffix}" if suffix else indicator["table_prefix"]


def build_remote_script() -> str:
    """生成在服务器上执行的只读查询脚本（duckdb 连 REMOTE_DB）。"""
    parts = [
        "import duckdb, json",
        f"con = duckdb.connect({REMOTE_DB!r}, read_only=True)",
        "out = {}",
    ]
    for ind in INDICATORS:
        parts.append(f"out[{ind['name']!r}] = {{}}")
        for cycle in CYCLE_KEYS:
            table = table_for(ind, cycle)
            if table is None:
                parts.append(f"out[{ind['name']!r}][{cycle!r}] = None")
                continue
            var, weight = ind["name"], ind["weight_col"]
            nn = f"SELECT COUNT({var}) FROM {table} WHERE {var} IS NOT NULL"
            # 权重列随文件发布情况不一（DIQ 问卷表无 MEC 权重；GLU/OGTT 带子样本权重）：
            # 先探测列存在，缺列则 weight_pos=None
            has_w = (f"SELECT COUNT(*) FROM duckdb_columns() "
                     f"WHERE table_name={table!r} AND column_name={weight!r}")
            # 加权子样本口径 = 该表权重>0 的全体行（被抽中即计数，
            # 不要求指标非空），与规格 §6 / mockup 副表一致
            wp = f"SELECT COUNT(*) FROM {table} WHERE {weight} > 0"
            body = (f"{{'nn': con.execute({nn!r}).fetchone()[0], "
                    f"'weight_pos': con.execute({wp!r}).fetchone()[0] "
                    f"if con.execute({has_w!r}).fetchone()[0] else None}}")
            parts.append(f"out[{ind['name']!r}][{cycle!r}] = {body}")
    # 冒烟核对：DIQ010 十周期非空合计与自报"是"（=1）合计
    yes = ("SELECT COUNT(*) FROM (SELECT DIQ010 FROM DIQ WHERE DIQ010 IS NOT NULL "
           "UNION ALL SELECT DIQ010 FROM DIQ_B WHERE DIQ010 IS NOT NULL "
           "UNION ALL SELECT DIQ010 FROM DIQ_C WHERE DIQ010 IS NOT NULL "
           "UNION ALL SELECT DIQ010 FROM DIQ_D WHERE DIQ010 IS NOT NULL "
           "UNION ALL SELECT DIQ010 FROM DIQ_E WHERE DIQ010 IS NOT NULL "
           "UNION ALL SELECT DIQ010 FROM DIQ_F WHERE DIQ010 IS NOT NULL "
           "UNION ALL SELECT DIQ010 FROM DIQ_G WHERE DIQ010 IS NOT NULL "
           "UNION ALL SELECT DIQ010 FROM DIQ_H WHERE DIQ010 IS NOT NULL "
           "UNION ALL SELECT DIQ010 FROM DIQ_I WHERE DIQ010 IS NOT NULL "
           "UNION ALL SELECT DIQ010 FROM DIQ_J WHERE DIQ010 IS NOT NULL) "
           "WHERE TRY_CAST(DIQ010 AS INTEGER) = 1")
    parts.append(f"out['smoke_yes'] = con.execute({yes!r}).fetchone()[0]")
    parts.append("print(json.dumps(out))")
    return "\n".join(parts)


def query_cloud() -> dict:
    """SSH 只读查询云端库，返回 {indicator: {cycle: {...}}} + smoke_yes。"""
    script_b64 = base64.b64encode(build_remote_script().encode("utf-8")).decode("ascii")
    # b64 从本地 stdin 送入 ssh，远端固定管道执行，避免命令行长度截断
    cmd = ["ssh", "-i", SSH_KEY, "-o", f"UserKnownHostsFile={SSH_KNOWN_HOSTS}",
           SSH_TARGET, f"{REMOTE_ENV} && base64 -d | python3 -"]
    print("[ssh]", " ".join(cmd[:6]), "... (b64 载荷经 stdin，长度", len(script_b64), ")")
    proc = subprocess.run(cmd, input=script_b64,
                          capture_output=True, text=True, timeout=300)
    if proc.returncode != 0:
        raise RuntimeError(f"SSH 查询失败 exit={proc.returncode}\nstderr: {proc.stderr[:2000]}")
    try:
        return json.loads(proc.stdout)
    except json.JSONDecodeError:
        raise RuntimeError(
            f"远端 stdout 不是合法 JSON（长度 {len(proc.stdout)}）。\n"
            f"stdout 前 500 字符: {proc.stdout[:500]!r}\n"
            f"stderr 前 500 字符: {proc.stderr[:500]!r}")


def assemble(raw: dict | None) -> dict:
    """把查询结果（或基线）组装成 availability.json schema。"""
    indicators = {}
    for idx, ind in enumerate(INDICATORS):
        cycles, total = {}, 0
        for ci, cycle in enumerate(CYCLE_KEYS):
            if raw is not None:
                cell = raw[ind["name"]][cycle]
                if cell is None:  # 该周期库中无此表 → 不存在
                    exists, nn, wp = False, None, None
                else:
                    exists, nn, wp = True, cell["nn"], cell["weight_pos"]
            else:
                nn = BASELINE[ind["name"]]["nn"][ci]
                wp = BASELINE[ind["name"]]["weight_pos"][ci]
                exists = nn is not None
            nn = int(nn) if nn is not None else None
            wp = int(wp) if wp is not None else None
            total += nn or 0
            cycles[cycle] = {"exists": exists, "nn": nn, "weight_pos": wp}
        indicators[ind["name"]] = {
            "label": ind["label"],
            "table_range": f"{ind['table_prefix']}_*",
            "weight_col": ind["weight_col"],
            "cycles": cycles,
            "totals": {"nn": total},
        }
    return {"cycle_keys": CYCLE_KEYS, "indicators": indicators}


def main() -> int:
    raw, smoke_note = None, "冒烟未跑：--offline 模式，数字来自已核实基线"
    if "--offline" not in sys.argv:
        try:
            raw = query_cloud()
            yes = int(raw["smoke_yes"])
            diq_total = sum(
                (raw["DIQ010"][c] or {}).get("nn") or 0 for c in CYCLE_KEYS)
            smoke_note = f"冒烟通过：DIQ010 十周期非空合计={diq_total}，自报'是'={yes}"
            if diq_total != SMOKE_DIQ010_TOTAL or yes != SMOKE_DIQ010_YES:
                print(f"[SMOKE FAIL] 合计 {diq_total}!={SMOKE_DIQ010_TOTAL} "
                      f"或 自报'是' {yes}!={SMOKE_DIQ010_YES}，停止写入。", file=sys.stderr)
                return 2
        except Exception as exc:  # SSH 失败：如实记录，回退基线
            smoke_note = f"冒烟未跑：SSH 失败 —— {exc}"
            print(f"[SMOKE SKIPPED] {smoke_note}", file=sys.stderr)
    availability = assemble(raw)
    availability["smoke"] = smoke_note
    OUT.write_text(json.dumps(availability, ensure_ascii=False, indent=2) + "\n",
                   encoding="utf-8")
    print(f"[ok] 写入 {OUT}")
    print(f"[smoke] {smoke_note}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
