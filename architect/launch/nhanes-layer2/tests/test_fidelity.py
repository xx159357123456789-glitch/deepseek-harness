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


class TestCompareTableMultiPage(unittest.TestCase):
    """Direct compare_table tests: multi-column, multi-page, positive +
    negative + decoder-bounded-iteration. These call the real
    verify.compare_table and read_source_with_pyreadstat, not a self-built
    comparison loop.
    """

    def setUp(self):
        import tempfile
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        # 5 columns x 2500 rows: chunk_rows=2000 forces >= 2 pages;
        # every column carries a distinct value pattern so column-level
        # offset bugs cannot accidentally match.
        import pandas as pd
        import pyreadstat
        n = 2500
        df = pd.DataFrame({
            "SEQN": [float(i) for i in range(1, n + 1)],
            "COL_A": [float(i * 10) for i in range(n)],
            "COL_B": [float(i * 100 + 7) for i in range(n)],
            "COL_C": [f"S{i%500:04d}" for i in range(n)],
            "COL_D": [0.0 if i % 3 == 0 else float(i) for i in range(n)],
        })
        self.xpt = self.tmp / "MULTI.xpt"
        pyreadstat.write_xport(df, str(self.xpt), file_format_version=5)
        self.db = self.tmp / "multi.duckdb"
        from store import connect, import_file
        con = connect(self.db)
        import_file(con, self.xpt, "MULTI", chunk_rows=2000)
        con.close()
        self.n_rows = n
        self.n_cols = 5  # SEQN + COL_A..COL_D (excludes _source_row)

    def tearDown(self):
        self._tmp.cleanup()

    def _compare(self):
        import duckdb
        from verify import compare_table
        con = duckdb.connect(str(self.db), read_only=True)
        report = {"tables": []}
        compare_table(con, "MULTI", self.xpt, report, chunk_rows=2000)
        con.close()
        return report["tables"][0]

    def test_multi_page_multi_column_pass(self):
        tb = self._compare()
        c = tb["checks"]
        self.assertEqual(tb["status"], "pass")
        # cells_compared == cells_expected == source rows x non-manage cols
        expected_cells = self.n_rows * self.n_cols
        self.assertEqual(c["cells_expected"], expected_cells)
        self.assertEqual(c["cells_compared"], expected_cells)
        self.assertTrue(c["cells_full_coverage"])
        self.assertEqual(c["value_mismatch_count"], 0)

    def test_corrupt_second_page_cell_fails_with_location(self):
        import duckdb
        # Corrupt exactly one cell in page 2 (rows 2000..2499). RETURNING
        # proves the UPDATE hit exactly 1 row; a silent 0-row UPDATE would
        # let the test pass without injecting any fault.
        con = duckdb.connect(str(self.db))
        hit = con.execute(
            'UPDATE MULTI SET COL_B = 99999.0 WHERE _source_row = 2000 RETURNING _source_row'
        ).fetchall()
        con.close()
        self.assertEqual(len(hit), 1)
        self.assertEqual(hit[0][0], 2000)
        tb = self._compare()
        self.assertEqual(tb["status"], "fail")
        self.assertEqual(tb["checks"]["value_mismatch_count"], 1)
        self.assertEqual(len(tb["checks"]["value_mismatches"]), 1)
        m = tb["checks"]["value_mismatches"][0]
        self.assertEqual(m["row"], 2000)
        self.assertEqual(m["col"], "COL_B")

    def test_corrupt_late_column_cell_fails_with_location(self):
        import duckdb
        # Corrupt a cell in the LAST column (COL_D) on page 2 to prove the
        # offset fix covers every column, not just the first. RETURNING
        # asserts the fault was actually injected.
        con = duckdb.connect(str(self.db))
        hit = con.execute(
            'UPDATE MULTI SET COL_D = 424242.0 WHERE _source_row = 2100 RETURNING _source_row'
        ).fetchall()
        con.close()
        self.assertEqual(len(hit), 1)
        self.assertEqual(hit[0][0], 2100)
        tb = self._compare()
        self.assertEqual(tb["status"], "fail")
        self.assertEqual(tb["checks"]["value_mismatch_count"], 1)
        m = tb["checks"]["value_mismatches"][0]
        self.assertEqual(m["row"], 2100)
        self.assertEqual(m["col"], "COL_D")

    def test_pandas_latin1_decoder_bounded_all_pages(self):
        from verify import read_source_with_pyreadstat
        # 2500 rows / 2000 per page = exactly 2 pages; allow +1 so that a
        # regression which re-yields page 1 forever fails fast on the bound
        # instead of hanging the test runner.
        max_pages = (self.n_rows + 1999) // 2000 + 1  # 2 + 1 = 3
        chunks = []
        source_rows_seen = []
        pages = 0
        for df, meta in read_source_with_pyreadstat(
            self.xpt, chunk_rows=2000, decoder="pandas-latin1"
        ):
            pages += 1
            self.assertLessEqual(pages, max_pages,
                f"iterator exceeded {max_pages} pages; page-1 repeat bug regression")
            chunks.append(len(df))
            source_rows_seen.extend(df["SEQN"].tolist())
        # Full coverage: all source rows, no repeats, no gaps.
        self.assertEqual(total_seen := len(source_rows_seen), self.n_rows)
        self.assertEqual(sorted(source_rows_seen)[0], 1.0)
        self.assertEqual(sorted(source_rows_seen)[-1], float(self.n_rows))
        self.assertEqual(len(set(source_rows_seen)), self.n_rows)
        # Page shape: full pages except the last.
        self.assertGreaterEqual(pages, 2)
        for c in chunks[:-1]:
            self.assertEqual(c, 2000)
        self.assertLess(chunks[-1], 2000)
        self.assertEqual(sum(chunks), self.n_rows)


class TestDBMissingColumnFails(unittest.TestCase):
    """NEG-5 regression: DB DROP COLUMN must fail compare_table with
    coverage=False, not silently shrink the expected-cell denominator.
    Source column list comes from XPT metadata; DB-side deletion cannot
    hide the loss.
    """

    def setUp(self):
        import tempfile
        import pandas as pd
        import pyreadstat
        from store import connect, import_file
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        n = 30
        df = pd.DataFrame({
            "SEQN": [float(i) for i in range(1, n + 1)],
            "VAL_A": [float(i) for i in range(n)],
            "VAL_B": [float(i * 2) for i in range(n)],
        })
        self.xpt = self.tmp / "NEG5.xpt"
        pyreadstat.write_xport(df, str(self.xpt), file_format_version=5)
        self.db = self.tmp / "neg5.duckdb"
        con = connect(self.db)
        import_file(con, self.xpt, "NEG5", chunk_rows=10)
        con.close()
        # Drop VAL_B from the DB to simulate the silent-loss scenario.
        import duckdb
        con = duckdb.connect(str(self.db))
        con.execute('ALTER TABLE NEG5 DROP COLUMN VAL_B')
        con.close()

    def tearDown(self):
        self._tmp.cleanup()

    def test_db_missing_column_fails_not_passes(self):
        import duckdb  # noqa: F401 - needed for ALTER TABLE in setUp
        from verify import compare_table
        con = duckdb.connect(str(self.db), read_only=True)
        report = {"tables": []}
        try:
            compare_table(con, "NEG5", self.xpt, report, chunk_rows=10)
            status = report["tables"][0]["status"]
            checks = report["tables"][0]["checks"]
        finally:
            con.close()
        self.assertEqual(status, "fail",
            "DB DROP COLUMN must fail, not pass with shrunken denominator")
        self.assertFalse(checks.get("cells_full_coverage", True),
            "coverage must be False when a source column is missing from DB")
        # Schema mismatch aborts before the value loop, so cells_expected
        # stays 0 (never computed from a shrunken DB denominator). The
        # missing column is still identified by name in schema_missing_in_db.
        self.assertEqual(checks.get("cells_expected"), 0)
        self.assertEqual(len(checks.get("schema_missing_in_db", [])), 1)
        self.assertIn("VAL_B", checks.get("schema_missing_in_db", []))


if __name__ == "__main__":
    unittest.main()
