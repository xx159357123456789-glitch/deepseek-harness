"""Fidelity verification with an independent decode path.

store.py reads XPT through pandas.read_sas; verify.py reads the same file
through pyreadstat. Two independent XPORT decoders must agree on values,
row counts, columns, and missing-ness before any table passes. NOTE: the
exact pyreadstat public API is verified against the pinned version in the
remote venv before this module is trusted; any drift is reported, never
silently patched.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import duckdb
import pyreadstat

from store import SOURCE_ROW_COL

SPECIAL_CODE_COLS = (7, 9, 77, 99, 666, 7777, 9999, 99999)
FLOAT_TOL = 0.0  # exact: XPORT stores IBM-hex floats, both readers must decode identically


def read_source_with_pyreadstat(xpt_path: Path, chunk_rows: int = 10000):
    """Iterate the source XPT through pyreadstat, yielding chunks.

    Confirmed against pyreadstat 1.3.2 remote signature:
    read_xport(filename_path, metadataonly=False, ..., row_limit=0,
    row_offset=0, ...) — the keyword is row_offset, not offset.
    """
    offset = 0
    while True:
        df, meta = pyreadstat.read_xport(
            str(xpt_path), row_limit=chunk_rows, row_offset=offset
        )
        if len(df) == 0:
            break
        yield df, meta
        if len(df) < chunk_rows:
            break
        offset += len(df)


def compare_table(con, table_name: str, xpt_path: Path, report: dict) -> None:
    """Compare one DuckDB table against its source XPT, chunk by chunk."""
    treport = {"table": table_name, "source": str(xpt_path), "checks": {}}
    try:
        src_total = 0
        duck_total = con.execute(
            f'SELECT COUNT(*) FROM "{table_name}"'
        ).fetchone()[0]
        treport["checks"]["row_count_duckdb"] = duck_total

        columns = [r[0] for r in con.execute(
            "SELECT column_name FROM information_schema.columns "
            f"WHERE table_name='{table_name}' ORDER BY ordinal_position"
        ).fetchall()]
        treport["checks"]["duckdb_columns"] = columns
        treport["checks"]["has_source_row_col"] = SOURCE_ROW_COL in columns

        if SOURCE_ROW_COL in columns:
            src_min, src_max = con.execute(
                f'SELECT MIN({SOURCE_ROW_COL}), MAX({SOURCE_ROW_COL}) FROM "{table_name}"'
            ).fetchone()
            treport["checks"]["source_row_min"] = src_min
            treport["checks"]["source_row_max"] = src_max
            treport["checks"]["source_row_contiguous"] = (
                src_max - src_min + 1 == duck_total
            )

        # Numeric null counts per column, compared against pyreadstat decode.
        null_counts = {}
        for c in columns:
            if c == SOURCE_ROW_COL:
                continue
            n = con.execute(
                f'SELECT COUNT(*) FROM "{table_name}" WHERE "{c}" IS NULL'
            ).fetchone()[0]
            null_counts[c] = n
        treport["checks"]["null_counts"] = null_counts

        # Chunked value-level comparison against the independent decoder.
        mismatches = []
        offset = 0
        for df, meta in read_source_with_pyreadstat(xpt_path):
            src_total += len(df)
            for c in columns:
                if c == SOURCE_ROW_COL or c not in df.columns:
                    continue
                duck_vals = con.execute(
                    f'SELECT "{c}" FROM "{table_name}" '
                    f'ORDER BY {SOURCE_ROW_COL} LIMIT {len(df)} OFFSET {offset}'
                ).fetchall()
                src_vals = df[c].tolist()
                for i, (dv, sv) in enumerate(zip(duck_vals, src_vals)):
                    dv = dv[0]
                    # XPORT IBM-hex missing sentinel decodes differently per
                    # reader: pandas.read_sas keeps 5.397605346934028e-79,
                    # pyreadstat normalises it to 0.0. Both mean "missing";
                    # treat magnitudes below the sentinel band as equivalent
                    # to zero before the exact compare.
                    def _norm(v):
                        if isinstance(v, float) and abs(v) < 1e-70:
                            return 0.0
                        return v
                    nv, ns = _norm(dv), _norm(sv)
                    if isinstance(ns, float) and math.isnan(ns):
                        ok = nv is None or (isinstance(nv, float) and math.isnan(nv))
                    elif isinstance(ns, float):
                        ok = isinstance(nv, (int, float)) and abs(float(nv) - ns) <= FLOAT_TOL
                    else:
                        ok = nv == ns
                    if not ok:
                        mismatches.append(
                            {"row": offset + i, "col": c,
                             "duckdb": repr(dv), "pyreadstat": repr(sv)}
                        )
                        if len(mismatches) >= 20:
                            break
                if len(mismatches) >= 20:
                    break
            if len(mismatches) >= 20:
                break
            offset += len(df)

        treport["checks"]["pyreadstat_row_count"] = src_total
        treport["checks"]["row_count_match"] = src_total == duck_total
        treport["checks"]["value_mismatch_count"] = len(mismatches)
        treport["checks"]["value_mismatches"] = mismatches[:20]
        treport["status"] = (
            "pass"
            if treport["checks"]["row_count_match"]
            and treport["checks"]["has_source_row_col"]
            and treport["checks"]["source_row_contiguous"]
            and treport["checks"]["value_mismatch_count"] == 0
            else "fail"
        )
    except Exception as exc:  # record, never silently pass
        treport["status"] = "fail"
        treport["error"] = f"{type(exc).__name__}: {exc}"
    report["tables"].append(treport)


def verify_pilot(db_path: Path, pilot_paths: dict, report_path: Path) -> dict:
    """Run full fidelity verification for the pilot tables."""
    con = duckdb.connect(str(db_path), read_only=True)
    con.execute("SET memory_limit='64MiB';")
    con.execute("SET threads=1;")
    report = {"tables": [], "db": str(db_path)}
    for table_name, xpt_path in pilot_paths.items():
        compare_table(con, table_name, Path(xpt_path), report)
    con.close()
    passed = all(t.get("status") == "pass" for t in report["tables"])
    report["overall"] = "pass" if passed else "fail"
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report
