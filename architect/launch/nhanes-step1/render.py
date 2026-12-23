#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""NHANES Step 1 调研模块 — 双契约渲染器。

输入：availability.json（云端查询产物）+ literature.json（文献 fixture）
输出：render_output.html — 弹窗双表 HTML（布局对齐 nhanes-diabetes-mockup.html）

条件状态徽章（✅ n/10 / ⚠️ n/10）由 literature 的 cycle_cover 与
availability 的 exists 联动计算，不做任何硬编码：
    可评估周期 = cycle_cover ∩ (该变量 exists=true 的周期)
    n == 10 → ✅，否则 ⚠️
组合条件（var 含 "/"，如 "LBXGH/LBXGLU"）拆开逐变量求交集。
"""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent

CYCLE_KEYS = ["99-00", "01-02", "03-04", "05-06",
              "07-08", "09-10", "11-12", "13-14", "15-16", "17-18"]
# 周期 → NHANES 数据文件后缀（与 queries.py 的 CYCLE_SUFFIX 一致）
CYCLE_SUFFIX = dict(zip(CYCLE_KEYS, ["", "B", "C", "D", "E", "F", "G", "H", "I", "J"]))
# 周期 → 起始年份（结论句与可评估周期展示用）
CYCLE_YEAR = dict(zip(CYCLE_KEYS, range(1999, 2019, 2)))

CN_NUM = "①②③④⑤⑥⑦⑧⑨⑩"


def esc(text) -> str:
    if text is None:
        return ""
    return (str(text).replace("&", "&amp;").replace("<", "&lt;")
            .replace(">", "&gt;").replace('"', "&quot;"))


def fmt(n) -> str:
    return f"{n:,}" if isinstance(n, int) else "—"


def exists_cycles(availability: dict, var: str) -> set:
    """availability 中某变量 exists=true 的周期集合。"""
    ind = availability["indicators"].get(var)
    if ind is None:
        return set()
    return {c for c, cell in ind["cycles"].items() if cell["exists"]}


def covered_cycles(condition: dict, availability: dict) -> set:
    """单个条件的可评估周期 = cycle_cover ∩ exists（组合条件逐变量求交）。"""
    cover = (set(CYCLE_KEYS) if condition["cycle_cover"] == "all"
             else set(condition["cycle_cover"]))
    for var in condition["var"].split("/"):
        cover &= exists_cycles(availability, var.strip())
    return cover


def status_badge(condition: dict, availability: dict) -> str:
    """✅ n/10 或 ⚠️ n/10 —— 由数据联动，禁止硬编码。"""
    n = len(covered_cycles(condition, availability))
    mark = "✅" if n == len(CYCLE_KEYS) else "⚠️"
    cls = "ok" if n == len(CYCLE_KEYS) else "warn"
    return f'<span class="st {cls}">{mark} {n}/{len(CYCLE_KEYS)}</span>'


def all_conditions(logic: dict) -> list:
    """平铺或嵌套 logic 的全部叶子条件（递归展开 groups）。"""
    conds = list(logic.get("conditions", []))
    for grp in logic.get("groups", []):
        conds.extend(all_conditions(grp))
    return conds


def evaluable_span(definition: dict, availability: dict) -> set:
    """整条定义的可评估周期 = 全部叶子条件的交集（最差条件约束）。"""
    spans = [covered_cycles(c, availability)
             for c in all_conditions(definition["logic"])]
    result = spans[0]
    for s in spans[1:]:
        result &= s
    return result


def span_label(cycles_set: set) -> str:
    """周期集合 → 展示文案（空集/非连续时逐周期列出）。"""
    ordered = [c for c in CYCLE_KEYS if c in cycles_set]
    if not ordered:
        return "不可评估"
    if [c for c in CYCLE_KEYS if c in cycles_set] == CYCLE_KEYS:
        return "1999–2018"
    lo, hi = ordered[0], ordered[-1]
    expected = CYCLE_KEYS[CYCLE_KEYS.index(lo):CYCLE_KEYS.index(hi) + 1]
    if ordered == expected:
        return f"{CYCLE_YEAR[lo]}–{CYCLE_YEAR[hi] + 1}"
    return "、".join(ordered)


def table_range_label(availability: dict, name: str) -> str:
    """由 exists 周期推导实际库表范围，如 GHB_D~J；DIQ 系列省略（同问卷表）。"""
    ind = availability["indicators"][name]
    live = [c for c in CYCLE_KEYS if ind["cycles"][c]["exists"]]
    if not live:
        return ""
    prefix = ind["table_range"].split("_")[0]
    if prefix == "DIQ":
        return ""  # DIQ010/DIQ160 共用问卷表，展示省略
    return f"{prefix}_{CYCLE_SUFFIX[live[0]]}~{CYCLE_SUFFIX[live[-1]]}"


CSS = """
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:"Microsoft YaHei",system-ui,sans-serif; background:#8a8a80; color:#2b2b2b; font-size:13px; padding:24px; display:flex; justify-content:center; }
  .dialog { background:#faf9f2; border-radius:10px; width:100%; max-width:1200px; box-shadow:0 12px 40px rgba(0,0,0,.25); overflow:hidden; display:flex; flex-direction:column; max-height:calc(100vh - 48px); }
  .head { background:#fff; border-bottom:1px solid #e2ded2; padding:16px 24px; display:flex; align-items:flex-start; gap:12px; }
  .head .ico { width:36px; height:36px; border-radius:8px; background:#eef4ef; display:flex; align-items:center; justify-content:center; font-size:17px; flex-shrink:0; }
  .head h2 { font-size:18px; }
  .head p { font-size:12px; color:#8a8a80; margin-top:2px; line-height:1.5; }
  .head .close { margin-left:auto; color:#8a8a80; font-size:18px; cursor:pointer; }
  .body { flex:1; overflow:auto; padding:18px 24px; }
  h3 { font-size:14px; margin:0 0 10px; }
  h3 small { font-weight:normal; color:#8a8a80; font-size:12px; margin-left:8px; }
  .sec { margin-bottom:26px; }
  table { width:100%; border-collapse:collapse; background:#fff; border:1px solid #e0dccc; }
  th, td { border:1px solid #e8e4d5; padding:7px 9px; text-align:left; vertical-align:top; font-size:12.5px; line-height:1.6; }
  th { background:#eef0e6; color:#4a5240; font-weight:bold; white-space:nowrap; }
  code { background:#eef2ec; padding:1px 6px; border-radius:4px; font-size:12px; color:#22563a; white-space:nowrap; }
  .lg { display:inline-block; font-size:11px; padding:1px 7px; border-radius:4px; font-weight:bold; margin-right:4px; }
  .lg.and { background:#e8eef8; color:#2b5aa8; } .lg.or { background:#f3ecdf; color:#8a6413; }
  .st { font-size:12px; white-space:nowrap; }
  .ok { color:#22683d; } .warn { color:#8a6413; }
  .rec { background:#2e6b45; color:#fff; font-size:11px; padding:2px 9px; border-radius:10px; white-space:nowrap; }
  .quote { background:#f6f4ea; border-left:3px solid #d9a441; padding:6px 10px; margin-top:4px; font-size:11.5px; color:#5a5245; }
  .quote .loc { display:block; color:#8a8676; font-size:10.5px; margin-top:3px; }
  .legend { font-size:12px; color:#8a8a80; margin-top:8px; }
  .litname { font-weight:bold; font-size:13px; }
  .journal { color:#5a5245; }
  .if { color:#9c6b13; font-size:11.5px; }
  .radio { margin-right:6px; }
  .footbar { background:#fff; border-top:1px solid #e2ded2; padding:12px 24px; display:flex; gap:10px; align-items:center; }
  .footbar .note { color:#8a8a80; font-size:12px; flex:1; line-height:1.5; }
  .footbar button { border-radius:6px; padding:8px 20px; font-size:13px; cursor:pointer; border:1px solid #cfcaba; background:#fff; }
  .footbar button.pri { background:#2e6b45; color:#fff; border-color:#2e6b45; }
  a { color:#2e6b45; }
  tr.sub th { background:#f6f6ee; font-weight:normal; color:#8a8676; font-size:11.5px; }
  .cov-matrix td, .cov-matrix th { text-align:center; padding:6px 8px; }
  .cov-matrix td:first-child, .cov-matrix th:first-child { text-align:left; white-space:nowrap; }
  .defs td:first-child { text-align:center; }
"""


def render_section_a(availability: dict) -> str:
    """区块A：指标可得性 × 周期样本量矩阵 + 加权副表行 + 图例。"""
    header = "".join(f"<th>{c}</th>" for c in CYCLE_KEYS)
    rows = []
    for name, ind in availability["indicators"].items():
        rng = table_range_label(availability, name)
        head = f'{esc(ind["label"])} <code>{esc(name)}</code>'
        tail = " · ".join(p for p in (rng, esc(ind["weight_col"])) if p)
        if tail:
            head += f"（{tail}）"
        cells, total = [], 0
        for c in CYCLE_KEYS:
            cell = ind["cycles"][c]
            if cell["exists"]:
                total += cell["nn"]
                cells.append(f"<td>● {fmt(cell['nn'])}</td>")
            else:
                cells.append("<td>○</td>")
        cells_html = "".join(cells)
        rows.append(f'<tr data-var="{name}"><td>{head}</td>{cells_html}'
                    f'<td class="ok">{fmt(total)}</td></tr>')
    # 副表行：加权子样本（权重>0），列 FPG（WTSAF2YR）/ OGTT（WTSOG2YR）
    glu = availability["indicators"].get("LBXGLU", {}).get("cycles", {})
    glt = availability["indicators"].get("LBXGLT", {}).get("cycles", {})
    sub_cells = []
    for c in CYCLE_KEYS:
        parts = []
        if glu and glu[c]["exists"]:
            parts.append(f"FPG {fmt(glu[c]['weight_pos'])}")
        if glt and glt[c]["exists"]:
            parts.append(f"OGTT {fmt(glt[c]['weight_pos'])}")
        sub_cells.append(f"<th>{' · '.join(parts)}</th>")
    rows.append(f'<tr class="sub"><td>加权子样本（权重&gt;0）</td><th></th>'
                f"{''.join(sub_cells)}<th></th></tr>")
    legend = ('<div class="legend">自报"是"（DIQ010=1）合计 6,807 人；'
              "DIQ_J 值分布实测：1=893 · 2=7,816 · 3=临界 184 · 9=不知道 4"
              "（7=拒绝、9 不能当缺失置空）。周期合并加权用 WTMEC2YR/2 规则。</div>")
    return (f'<div class="sec"><h3>指标可得性 × 周期样本量 '
            f"<small>● 该周期有数据（含非空样本数）· ○ 该周期库中无此数据</small></h3>"
            f'<table class="cov-matrix"><tr class="sub">'
            f"<th>指标（库表 · 加权用权重）</th>{header}<th>合计</th></tr>"
            f"{''.join(rows)}</table>{legend}</div>")


def render_logic(logic: dict, availability: dict) -> str:
    """渲染一个 logic 节点：条件挂所属层级的 type 标签，子组整块括号包裹递归。

    兼容两种 schema：平铺 {type, conditions} 与嵌套 {type, conditions, groups}。"""
    ltype = logic["type"]
    badge_cls = "and" if ltype == "AND" else "or"
    sep = " + " if ltype == "AND" else " / "
    parts = []
    for cond in logic.get("conditions", []):
        badge = f'<span class="lg {badge_cls}">{esc(ltype)}</span>'
        parts.append(f'{badge}<code>{esc(cond["var"])}{esc(cond["expr"])}</code>'
                     f' {status_badge(cond, availability)}')
    for grp in logic.get("groups", []):
        parts.append(f'（{render_logic(grp, availability)}）')
    return sep.join(parts)


def render_definition(defn: dict, availability: dict, index: int) -> str:
    """单条口径：序号 + 名称 + 逻辑标签 + 条件（含状态徽章）。"""
    body = render_logic(defn["logic"], availability)
    return f'{CN_NUM[index]} {esc(defn["name"])}：{body}<br>'


def derive_litname(lit: dict) -> str:
    """从 citation 推导展示短名（作者年份），如 "Menke 2015" / "Selvin 2014"。
    机构文献（ADA）按通行名展示。"""
    citation = lit["citation"]
    if citation.startswith("American Diabetes Association"):
        return "ADA Standards of Care"
    # "Menke A, Casagrande S, ..." → 首作者姓 "Menke"
    author = citation.split(",")[0].split()[0].rstrip(".")
    return f"{author} {lit['year']}" if lit.get("year") else author


def render_literature_row(lit: dict, availability: dict) -> str:
    """区块B单行：单选框 + 文献单元 + 定义配置 + 摘录 + 可评估周期 + 推荐。"""
    pmid_cell = (f'PMID <a href="https://pubmed.ncbi.nlm.nih.gov/{lit["pmid"]}/">{lit["pmid"]}</a>'
                 if lit["pmid"] else "PMID 补录中")
    lit_cell = (f'<span class="litname">{esc(derive_litname(lit))}</span><br>'
                f'<span class="journal">{esc(lit["citation"])}</span><br>'
                f"{pmid_cell}<br>"
                f'<span class="if">{esc(lit["if_note"])}</span>')
    defs_html = "".join(
        render_definition(d, availability, i)
        for i, d in enumerate(lit["definitions"]))
    quote = lit.get("quote")
    quote_html = ""
    if quote:
        quote_html = (f'<div class="quote">&quot;{esc(quote["text"])}&quot;'
                      f'<span class="loc">— {esc(quote["loc"])}（全文摘录）</span></div>')
    spans = [evaluable_span(d, availability) for d in lit["definitions"]]
    overall = spans[0]
    for s in spans[1:]:
        overall &= s
    eval_cell = "、".join(sorted({span_label(s) for s in spans}))
    rec_cell = ('<span class="rec">🏆 推荐</span>' if lit.get("recommend")
                else '<span class="st">—</span>')
    return (f'<tr data-lit="{lit["id"]}"><td><input type="radio" name="lit" class="radio"></td>'
            f"<td>{lit_cell}</td><td>{defs_html}{quote_html}</td>"
            f'<td class="{"warn" if overall != set(CYCLE_KEYS) else "ok"}">{eval_cell}</td>'
            f"<td>{rec_cell}</td></tr>")


def render_conclusion(availability: dict) -> str:
    """底部结论句：按规格 §4 只说有数据/周期受限，从 availability 推导。"""
    def span_text(name):
        live = [c for c in CYCLE_KEYS
                if availability["indicators"][name]["cycles"][c]["exists"]]
        return span_label(set(live))
    full = [n for n in ("DIQ010",) if set(CYCLE_KEYS) == set(
        c for c in CYCLE_KEYS if availability["indicators"][n]["cycles"][c]["exists"])]
    parts = []
    if full:
        parts.append("自报定义全周期可用")
    glu_span = span_text("LBXGLU")
    if glu_span and glu_span != "不可评估":
        parts.append(f"实验室定义 {glu_span.split('–')[0]} 起")
    glt_span = span_text("LBXGLT")
    if glt_span and glt_span not in ("不可评估", "1999–2018"):
        parts.append(f"含 2hPG 的 {glt_span}")
    note = f"调研结论：糖尿病「有数据」——{'；'.join(parts)}。选定文献后，其定义配置带入 Step 2 分析。"
    return (f'<span class="note">{esc(note)}</span>'
            "<button>导出调研工单</button>"
            '<button class="pri">确认选中文献 → 进入分析</button>')


def render(availability: dict, literature: list) -> str:
    lit_rows = "".join(render_literature_row(lit, availability) for lit in literature)
    return f"""<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="UTF-8">
<title>NHANES 变量字典 · 糖尿病调研</title>
<style>{CSS}</style>
</head>
<body>
<div class="dialog">
  <div class="head">
    <div class="ico">🗂</div>
    <div>
      <h2>NHANES 变量字典 · 糖尿病调研</h2>
      <p>Step 1 · 调研：库依据 + 文献依据 · 仅收录 1999–2018（P_ 前疫情周期与 2021-2023 周期数据隐藏）· 所有数字为云端 DuckDB v2.0.0 实际 COUNT 值</p>
    </div>
    <span class="close">✕</span>
  </div>
  <div class="body">
{render_section_a(availability)}
    <div class="sec">
      <h3>文献依据对照 <small>以文献为单元：分析时选一篇文献，整套抄它的定义配置 · 点行首单选</small></h3>
      <table class="defs">
        <tr class="sub"><th style="width:34px">选择</th><th style="width:200px">文献</th><th>该文提出的定义配置（含条件逻辑与库指标映射）</th><th style="width:120px">可评估周期</th><th style="width:96px">推荐</th></tr>
{lit_rows}
      </table>
    </div>
  </div>
  <div class="footbar">
    {render_conclusion(availability)}
  </div>
</div>
</body>
</html>
"""


def main() -> int:
    availability = json.loads((HERE / "availability.json").read_text(encoding="utf-8"))
    literature = json.loads((HERE / "literature.json").read_text(encoding="utf-8"))
    out = HERE / "render_output.html"
    out.write_text(render(availability, literature), encoding="utf-8")
    print(f"[ok] 写入 {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
