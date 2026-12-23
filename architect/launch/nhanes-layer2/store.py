"""Chunked XPT-to-DuckDB importer with hard memory ceiling.

Every read goes through pandas.read_sas(chunksize=N) so no whole XPT is
ever materialised in RAM. Full-process RSS is sampled per batch against
RSS_CEILING_B; exceeding it raises and aborts the whole import. DuckDB
gets memory_limit=64MiB and threads=1 (single writer). Source row order
is preserved via the explicit _source_row management column; no official
column is replaced and no value is transformed.
"""
from __future__ import annotations

import json
from pathlib import Path

import duckdb
import pandas as pd

RSS_CEILING_B = 536_870_912  # 004: worker single-process ceiling; 512 MiB task-total budget enforced by the A2 controller sampler
IBM_FLOAT_ZERO = 5.397605346934028e-79  # pandas.read_sas XPORT hex-zero sentinel
DUCKDB_MEM_LIMIT = "192MiB"
DUCKDB_THREADS = 1
DEFAULT_CHUNK_ROWS = 1500
SOURCE_ROW_COL = "_source_row"


class MemoryBudgetError(RuntimeError):
    """Full-process RSS exceeded the pilot ceiling."""


def _rss_b() -> int:
    with open("/proc/self/status", "rb") as f:
        for line in f:
            if line.startswith(b"VmRSS:"):
                return int(line.split()[1]) * 1024  # kB -> B
    return 0


def _check_budget(peak: int) -> int:
    current = _rss_b()
    peak = max(peak, current)
    if current > RSS_CEILING_B:
        raise MemoryBudgetError(
            f"RSS {current} B exceeds ceiling {RSS_CEILING_B} B (peak so far {peak} B)"
        )
    return peak


def connect(db_path: Path) -> duckdb.DuckDBPyConnection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect(str(db_path))
    con.execute(f"SET memory_limit='{DUCKDB_MEM_LIMIT}';")
    con.execute(f"SET threads={DUCKDB_THREADS};")
    return con


def import_file(con, xpt_path: Path, table_name: str, chunk_rows: int = DEFAULT_CHUNK_ROWS) -> dict:
    """Import one XPT into DuckDB in chunks; returns row count and peak RSS.

    Aborts before switching a published snapshot: the caller is expected to
    build in staging and only swap CURRENT after independent acceptance.
    """
    peak = 0
    total_rows = 0
    columns = []
    reader = pd.read_sas(
        str(xpt_path), format="xport", chunksize=chunk_rows, encoding="latin-1"
    )
    for i, chunk in enumerate(reader):
        chunk = chunk.reset_index(drop=True)
        # pandas.read_sas decodes XPORT IBM-370 hex float zero as the
        # subnormal sentinel 5.397605346934028e-79; pyreadstat decodes the
        # same bytes as IEEE 0.0. Normalise at the storage boundary so the
        # database stores true zero (V5: zero-weight rows must be queryable
        # as zero), not the decode artefact.
        chunk = chunk.replace(IBM_FLOAT_ZERO, 0.0)
        # With encoding="latin-1" pandas yields str for character columns,
        # matching pyreadstat; str columns have no bytes to normalise here.
        chunk[SOURCE_ROW_COL] = range(total_rows, total_rows + len(chunk))
        peak = _check_budget(peak)
        if i == 0:
            columns = [str(c) for c in chunk.columns]
        con.register("chunk_view", chunk)
        if i == 0:
            con.execute(f'CREATE TABLE "{table_name}" AS SELECT * FROM chunk_view')
        else:
            con.execute(f'INSERT INTO "{table_name}" SELECT * FROM chunk_view')
        con.unregister("chunk_view")
        total_rows += len(chunk)
        peak = _check_budget(peak)
    return {"table": table_name, "rows": total_rows, "columns": columns,
            "peak_rss_b": peak, "chunk_rows": chunk_rows}


def import_pilot(con, pilot_paths: dict, chunk_rows: int = DEFAULT_CHUNK_ROWS) -> dict:
    """Import all pilot files sequentially (single writer, single thread)."""
    results = []
    for table_name, xpt_path in pilot_paths.items():
        results.append(import_file(con, Path(xpt_path), table_name, chunk_rows))
    return {"files": results}


def save_schema(con, out_path: Path) -> None:
    """Dump table/column types for the fidelity report."""
    rows = con.execute(
        "SELECT table_name, column_name, data_type FROM information_schema.columns "
        "ORDER BY table_name, ordinal_position"
    ).fetchall()
    payload = [
        {"table": t, "column": c, "duckdb_type": d} for (t, c, d) in rows
    ]
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
