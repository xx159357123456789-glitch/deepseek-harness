"""Fidelity tests: chunked import preserves values, row order, special codes.

Builds a tiny synthetic XPORT V5 fixture via pyreadstat.write_xport (no
scipy dependency, no real NHANES data), imports it through
store.import_file, and cross-checks every value against pyreadstat.
"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
APP_DIR = HERE.parent
for p in (str(APP_DIR),):
    if p not in sys.path:
        sys.path.insert(0, p)

import pandas as pd  # noqa: E402
import pyreadstat  # noqa: E402

from store import connect, import_file, SOURCE_ROW_COL  # noqa: E402


def make_fixture(path: Path) -> None:
    """Write a minimal XPORT V5 file: 3 rows x 2 cols (SEQN, SPECIAL).

    pyreadstat.write_xport defaults to format version 8, which pandas cannot
    read; version 5 round-trips through both decoders identically.
    """
    df = pd.DataFrame({
        "SEQN": [1.0, 2.0, 3.0],
        "SPECIAL": [7.0, 9.0, 666.0],  # official NHANES special codes stay raw
    })
    pyreadstat.write_xport(df, str(path), file_format_version=5)


class TestFidelity(unittest.TestCase):
    def setUp(self):
        import tempfile
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.xpt = self.tmp / "FIXTURE.xpt"
        make_fixture(self.xpt)
        self.db = self.tmp / "fixture.duckdb"

    def tearDown(self):
        self._tmp.cleanup()

    def test_chunked_import_preserves_rows_columns_values(self):
        con = connect(self.db)
        res = import_file(con, self.xpt, "FIXTURE", chunk_rows=2)  # forces 2 chunks
        self.assertEqual(res["rows"], 3)
        self.assertEqual(res["columns"], ["SEQN", "SPECIAL", SOURCE_ROW_COL])
        rows = con.execute(
            f'SELECT SEQN, SPECIAL, {SOURCE_ROW_COL} FROM FIXTURE ORDER BY {SOURCE_ROW_COL}'
        ).fetchall()
        self.assertEqual(
            [(r[0], r[1], r[2]) for r in rows],
            [(1.0, 7.0, 0), (2.0, 9.0, 1), (3.0, 666.0, 2)],
        )
        con.close()

    def test_pyreadstat_independent_decode_agrees(self):
        con = connect(self.db)
        import_file(con, self.xpt, "FIXTURE", chunk_rows=2)
        df, _ = pyreadstat.read_xport(str(self.xpt))
        duck_rows = con.execute(
            f'SELECT SEQN, SPECIAL FROM FIXTURE ORDER BY {SOURCE_ROW_COL}'
        ).fetchall()
        for (dv1, dv2), (sv1, sv2) in zip(duck_rows, df.values.tolist()):
            self.assertEqual((dv1, dv2), (sv1, sv2))
        con.close()

    def test_special_codes_not_replaced(self):
        con = connect(self.db)
        import_file(con, self.xpt, "FIXTURE", chunk_rows=2)
        raw = con.execute(
            'SELECT COUNT(*) FROM FIXTURE WHERE SPECIAL IN (7, 9, 666)'
        ).fetchone()[0]
        self.assertEqual(raw, 3)
        con.close()

    def test_rerun_does_not_append(self):
        con = connect(self.db)
        import_file(con, self.xpt, "FIXTURE", chunk_rows=2)
        with self.assertRaises(Exception):
            # Re-import into an existing table must fail loudly, not duplicate rows.
            import_file(con, self.xpt, "FIXTURE", chunk_rows=2)
        n = con.execute('SELECT COUNT(*) FROM FIXTURE').fetchone()[0]
        self.assertEqual(n, 3)
        con.close()


if __name__ == "__main__":
    unittest.main()
