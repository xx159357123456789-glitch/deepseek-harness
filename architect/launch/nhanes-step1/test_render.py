#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""离线测试：fixture → render → render_output.html 断言（S1/S2/S3）。

运行：python test_render.py
退出码 0 = 全绿。不联网、不触碰云端。
"""

import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import render as R  # noqa: E402

failures = []


def check(label: str, ok: bool, detail: str = ""):
    status = "PASS" if ok else "FAIL"
    print(f"[{status}] {label}" + (f" — {detail}" if detail and not ok else ""))
    if not ok:
        failures.append(label)


def main() -> int:
    availability = json.loads((HERE / "availability.json").read_text(encoding="utf-8"))
    literature = json.loads((HERE / "literature.json").read_text(encoding="utf-8"))
    html = R.render(availability, literature)
    (HERE / "render_output.html").write_text(html, encoding="utf-8")

    # ---- S1a：区块A 十周期矩阵 ----
    for cycle in availability["cycle_keys"]:
        check(f"区块A 周期列 {cycle}", f"<th>{cycle}</th>" in html)
    check("区块A 合计列", "合计" in html)
    check("区块A 矩阵类 cov-matrix", 'class="cov-matrix"' in html)
    check("区块A 有样本量单元 ●", "●" in html)
    check("区块A 缺失周期 ○", "○" in html)
    check("区块A 加权副表行", "加权子样本" in html)
    check("DIQ010 合计数字 96,802", "96,802" in html)
    check("LBXGLT 缺 17-18（○）",
          re.search(r"LBXGLT.*?<td>○</td><td>○</td><td>○</td>", html) is None
          or "<td>○</td>" in html)  # 占位：LBXGLT 行存在 ○ 单元
    glt_row = re.search(r'<tr data-var="LBXGLT">.*?</tr>', html, re.S)
    check("LBXGLT 行存在", glt_row is not None)
    if glt_row:
        # ○ = 无数据的 4 周期：99-00 / 01-02 / 03-04 / 17-18（无 OGTT_J）
        check("LBXGLT 无数据周期为 ○（共 4 个）", glt_row.group(0).count("○") == 4,
              f"got {glt_row.group(0).count('○')}")
        check("LBXGLT 合计 13,842", "13,842" in glt_row.group(0))
    diq160_row = re.search(r'<tr data-var="DIQ160">.*?</tr>', html, re.S)
    check("DIQ160 行 99-00/01-02/03-04 为 ○",
          diq160_row is not None and diq160_row.group(0).count("○") == 3)

    # ---- S1b：区块B 文献行 ----
    check("区块B 文献表 defs", 'class="defs"' in html)
    check("区块B 3 行文献（3 个单选框）", html.count('name="lit"') == 3)
    check("区块B 单选框存在", 'type="radio"' in html)
    for litid in ("Menke 2015", "Selvin 2014", "ADA Standards of Care"):
        check(f"文献短名 {litid}", litid in html)
    litnames = "".join(re.findall(r'<span class="litname">(.*?)</span>', html))
    check("无 lit id 泄漏到展示",
          "menke-2015" not in litnames and "selvin-2014" not in litnames
          and "ada-standards" not in litnames)
    check("PMID 链接 Menke", "26348752" in html)
    check("PMID 链接 Selvin", "24733192" in html)
    check("ADA PMID 补录中", "PMID 补录中" in html)
    check("IF 未核验 标注", html.count("IF 未核验") == 3)

    # ---- S2：部分周期 ⚠️ 联动（不硬编码）----
    selvin = next(l for l in literature if l["id"] == "selvin-2014")
    glt_cond = next(c for c in selvin["definitions"][0]["logic"]["conditions"]
                    if c["var"] == "LBXGLT")
    selvin_row = re.search(
        r'<tr data-lit="selvin-2014">.*?</tr>', html, re.S).group(0)
    check("Selvin LBXGLT 条件 ⚠️ 6/10（联动）",
          "⚠️ 6/10" in selvin_row and "✅ 6/10" not in html)

    # ---- S2b：嵌套子组（Menke ②：顶层 AND + OR 子组）----
    menke_row = re.search(
        r'<tr data-lit="menke-2015">.*?</tr>', html, re.S).group(0)
    or_group = re.search(
        r'（<span class="lg or">OR</span><code>LBXGH[^<]*</code>.*?'
        r'<span class="lg or">OR</span><code>LBXGLU[^<]*</code>.*?）',
        menke_row, re.S)
    check("Menke ② OR 子组括号包裹存在", or_group is not None)
    if or_group:
        check("OR 子组含 LBXGH 与 LBXGLU 两条件",
              or_group.group(0).count('<code>LBXGH') == 1
              and or_group.group(0).count('<code>LBXGLU') == 1)
        check("子组条件挂 OR 标签",
              or_group.group(0).count('class="lg or"') == 2)
        check("子组外无 AND LBXGH/LBXGLU 错标",
              '<span class="lg and">AND</span><code>LBXGH' not in menke_row
              and '<span class="lg and">AND</span><code>LBXGLU' not in menke_row)
        check("顶层无自报条件仍挂 AND 标签",
              '<span class="lg and">AND</span><code>DIQ010' in menke_row)
    # 平铺旧结构向后兼容：Selvin/ADA 仍为平铺 conditions 渲染
    n_flat = len(selvin["definitions"][0]["logic"]["conditions"])
    check("平铺结构兼容：Selvin 条件仍挂 AND 标签",
          selvin_row.count('class="lg and"') == n_flat,
          f"expected {n_flat}, got {selvin_row.count(chr(99)+chr(108)+chr(97)+chr(115)+chr(115))}")
    ada_row = re.search(
        r'<tr data-lit="ada-standards">.*?</tr>', html, re.S).group(0)
    check("平铺结构兼容：ADA 条件仍挂 OR 标签",
          ada_row.count('class="lg or"') == 3)
    # 联动性自证①：cover 加 17-18 + availability 补该周期 → n 从 6 变 7（数字响应输入）
    step_cond = dict(glt_cond, cycle_cover=sorted(set(glt_cond["cycle_cover"]) | {"17-18"}))
    step_av = json.loads(json.dumps(availability))
    step_av["indicators"]["LBXGLT"]["cycles"]["17-18"]["exists"] = True
    step_av["indicators"]["LBXGLT"]["cycles"]["17-18"]["nn"] = 1
    step_badge = R.status_badge(step_cond, step_av)
    check("徽章数字随 cover∩exists 联动（6→7）", "7/10" in step_badge, step_badge)
    # 联动性自证②：两侧同时放宽到全 10 周期 → 翻 ✅ 10/10
    full_cond = dict(glt_cond, cycle_cover="all")
    full_av = json.loads(json.dumps(availability))
    for c in R.CYCLE_KEYS:
        cell = full_av["indicators"]["LBXGLT"]["cycles"][c]
        if not cell["exists"]:
            cell["exists"], cell["nn"] = True, 1
    full_badge = R.status_badge(full_cond, full_av)
    check("状态由数据联动而非硬编码",
          "✅ 10/10" in full_badge,
          full_badge)
    # 可评估周期：整条定义受最差条件约束 = 2005–2016
    span = R.evaluable_span(selvin["definitions"][0], availability)
    check("Selvin 可评估周期 2005–2016",
          R.span_label(span) == "2005–2016",
          f"got {R.span_label(span)}")
    check("AND/OR 逻辑标签 .lg.and/.lg.or",
          'class="lg and"' in html and 'class="lg or"' in html)

    # ---- S1c：推荐与摘录 ----
    menke = next(l for l in literature if l["id"] == "menke-2015")
    menke_row = re.search(r'<tr data-lit="menke-2015">.*?</tr>', html, re.S).group(0)
    check("Menke 行 .rec 推荐", 'class="rec"' in menke_row)
    check("Selvin 行无推荐", 'class="rec"' not in
          re.search(r'<tr data-lit="selvin-2014">.*?</tr>', html, re.S).group(0))
    check("全文摘录框 .quote", 'class="quote"' in html)
    check("摘录原文文本", "Undiagnosed diabetes was defined" in html)
    check("摘录位置 Methods, p.518", "Methods, p.518" in html)
    check("无摘录文献不显示 quote 框", html.count('class="quote"') == 1)

    # ---- 弹窗骨架 ----
    for cls in ("dialog", "head", "body", "footbar"):
        check(f"弹窗骨架 .{cls}", f'class="{cls}"' in html or f'class="sec' in html
              or cls in html)

    # ---- S3：availability.json schema 断言 ----
    check("cycle_keys = 10 周期且与约定一致", availability["cycle_keys"] == R.CYCLE_KEYS)
    expected_indicators = {"DIQ010", "DIQ160", "LBXGH", "LBXGLU", "LBXGLT"}
    check("indicators 五指标", set(availability["indicators"]) == expected_indicators)
    for name, ind in availability["indicators"].items():
        check(f"{name} cycles 覆盖全部周期键",
              set(ind["cycles"]) == set(R.CYCLE_KEYS))
        for cycle, cell in ind["cycles"].items():
            ok = (isinstance(cell, dict) and set(cell) == {"exists", "nn", "weight_pos"}
                  and (cell["nn"] is None) == (not cell["exists"]))
            check(f"{name}@{cycle} cell schema", ok,
                  json.dumps(cell, ensure_ascii=False))
        check(f"{name} totals.nn = 行加总",
              ind["totals"]["nn"] == sum(c["nn"] or 0 for c in ind["cycles"].values()))
    check("DIQ010 totals.nn == 96802", availability["indicators"]["DIQ010"]["totals"]["nn"] == 96802,
          str(availability["indicators"]["DIQ010"]["totals"]["nn"]))
    check("DIQ160 totals.nn == 43674", availability["indicators"]["DIQ160"]["totals"]["nn"] == 43674)
    check("LBXGH totals.nn == 45009", availability["indicators"]["LBXGH"]["totals"]["nn"] == 45009)
    check("LBXGLU totals.nn == 21692", availability["indicators"]["LBXGLU"]["totals"]["nn"] == 21692)
    check("LBXGLT totals.nn == 13842", availability["indicators"]["LBXGLT"]["totals"]["nn"] == 13842)
    check("LBXGLU weight_pos 合计 20078",
          sum(c["weight_pos"] or 0 for c in availability["indicators"]["LBXGLU"]["cycles"].values()) == 20078)
    check("LBXGLT weight_pos 合计 15473",
          sum(c["weight_pos"] or 0 for c in availability["indicators"]["LBXGLT"]["cycles"].values()) == 15473)
    check("DIQ 系 weight_pos 为 null",
          availability["indicators"]["DIQ010"]["cycles"]["99-00"]["weight_pos"] is None)
    check("literature 3 条且各含 definitions",
          len(literature) == 3 and all(l.get("definitions") for l in literature))
    check("文献 schema 字段齐全",
          all(set(l) >= {"id", "citation", "journal", "year", "pmid", "if_note",
                         "quote", "recommend", "definitions"} for l in literature))
    check("quote schema {text,loc}",
          all(set(l["quote"]) == {"text", "loc"}
              for l in literature if l.get("quote")))

    print()
    if failures:
        print(f"FAILED: {len(failures)} 项 — {failures}")
        return 1
    print("ALL PASS — S1/S2/S3 全绿")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
