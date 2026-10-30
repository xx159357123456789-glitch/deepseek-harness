"""Pipeline tests: manifest handling, link-set digest, downloader limits.

Runs against the frozen manifest in the project root. These tests only
exercise real code paths against the actual manifest file; they do not
download anything and do not touch DuckDB.
"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

# Tests run from /home/admin/NHANES/app; the package modules live next door.
HERE = Path(__file__).resolve().parent
APP_DIR = HERE.parent
REPO_DIR = APP_DIR.parent  # /home/admin/NHANES/app -> nhanes-layer2 layout
for p in (str(APP_DIR), str(APP_DIR / "nhanes-layer2")):
    if p not in sys.path:
        sys.path.insert(0, p)

from catalog import (  # noqa: E402
    CatalogError,
    ManifestEntry,
    load_manifest,
    link_set_sha256,
    check_link_set,
    mark_dedups,
)
from download import DownloadError, _check_url, _check_redirect  # noqa: E402

# Remote layout: /home/admin/NHANES/app/tests/test_pipeline.py
# parents[0]=tests, [1]=app, [2]=NHANES root.
REPO_ROOT = Path(__file__).resolve().parents[2]
MANIFEST_CANDIDATES = [
    REPO_ROOT / "catalog" / "manifest.txt",
]


def find_manifest() -> Path:
    for p in MANIFEST_CANDIDATES:
        if p.is_file():
            return p
    raise FileNotFoundError(f"no manifest found in {MANIFEST_CANDIDATES}")


class TestManifest(unittest.TestCase):
    def test_manifest_loads_and_has_133_entries(self):
        entries = load_manifest(find_manifest())
        self.assertEqual(len(entries), 133)

    def test_link_set_digest_matches_frozen_value(self):
        entries = load_manifest(find_manifest())
        check_link_set(entries)  # raises CatalogError on mismatch

    def test_pilot_files_present(self):
        entries = load_manifest(find_manifest())
        codes = {e.file_code for e in entries}
        for c in ("DEMO_J", "BMX_J", "DIQ_J", "GLU_J", "COT_J", "DR1IFF_J"):
            self.assertIn(c, codes)

    def test_rejects_malformed_line_count(self):
        import tempfile, os
        with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as f:
            f.write("Demographics|DEMO_J|https://x|https://y\n")
            f.write("bad-line\n")
            path = f.name
        try:
            with self.assertRaises(CatalogError):
                load_manifest(Path(path))
        finally:
            os.unlink(path)


class TestMultiGroup(unittest.TestCase):
    """Synthetic multi-cycle manifest tests; no network access."""

    def _write(self, tmpdir, lines):
        import tempfile, os
        fd, path = tempfile.mkstemp(suffix=".txt", dir=str(tmpdir))
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write("\n".join(lines) + "\n")
        return Path(path)

    def test_legacy_5col_still_loads(self):
        import tempfile
        with tempfile.TemporaryDirectory() as td:
            p = self._write(td, [
                "Demographics|DEMO_J|https://a/DEMO_J.xpt|https://a/DEMO_J.htm|false",
            ])
            entries = load_manifest(p)
            self.assertEqual(len(entries), 1)
            self.assertEqual(entries[0].group, "")
            self.assertEqual(entries[0].table_name, "DEMO_J")

    def test_7col_multi_group_loads(self):
        import tempfile
        with tempfile.TemporaryDirectory() as td:
            p = self._write(td, [
                "Demographics|DEMO_J|https://a/DEMO_J.xpt|https://a/DEMO_J.htm|false|2017-2018|",
                "Demographics|P_DEMO|https://b/P_DEMO.xpt|https://b/P_DEMO.htm|false|PREPANDEMIC2020|",
            ])
            entries = load_manifest(p)
            self.assertEqual(len(entries), 2)
            self.assertEqual({e.group for e in entries}, {"2017-2018", "PREPANDEMIC2020"})
            # P_ prefix file codes stay distinct table names, never merged.
            self.assertEqual({e.table_name for e in entries}, {"DEMO_J", "P_DEMO"})

    def test_by_group_digest_preserves_legacy_value(self):
        # A single-group set must produce the same digest via both modes.
        import tempfile
        with tempfile.TemporaryDirectory() as td:
            p = self._write(td, [
                "Demographics|DEMO_J|https://a/DEMO_J.xpt|https://a/DEMO_J.htm|false|2017-2018|",
            ])
            entries = load_manifest(p)
            legacy = link_set_sha256([ManifestEntry(
                component="Demographics", file_code="DEMO_J",
                xpt_url="https://a/DEMO_J.xpt", htm_url="https://a/DEMO_J.htm",
                is_reference=False,
            )])
            per_group = link_set_sha256(entries, by_group=True)
            self.assertEqual(per_group["2017-2018"], legacy)

    def test_mark_dedups_shared_reference(self):
        entries = [
            ManifestEntry(component="Dietary", file_code="DSII",
                          xpt_url="https://a/DSII.xpt", htm_url="https://a/DSII.htm",
                          is_reference=True, group="2017-2018"),
            ManifestEntry(component="Dietary", file_code="DSII",
                          xpt_url="https://a/DSII.xpt", htm_url="https://a/DSII.htm",
                          is_reference=True, group="2015-2016"),
        ]
        out = mark_dedups(entries)
        deduped = [e for e in out if e.dedup_of]
        self.assertEqual(len(deduped), 1)
        self.assertEqual(deduped[0].dedup_of, "2017-2018")
        self.assertEqual(deduped[0].group, "2015-2016")

    def test_write_roundtrip_multigroup(self):
        import tempfile
        from catalog import write_manifest_atomic
        with tempfile.TemporaryDirectory() as td:
            entries = [
                ManifestEntry(component="Dietary", file_code="DSII",
                              xpt_url="https://a/DSII.xpt", htm_url="https://a/DSII.htm",
                              is_reference=True, group="2017-2018"),
                ManifestEntry(component="Dietary", file_code="DSII",
                              xpt_url="https://a/DSII.xpt", htm_url="https://a/DSII.htm",
                              is_reference=True, group="2015-2016", dedup_of="2017-2018"),
            ]
            out = Path(td) / "m.txt"
            write_manifest_atomic(entries, out)
            back = load_manifest(out)
            self.assertEqual(len(back), 2)
            self.assertEqual({e.dedup_of for e in back}, {"", "2017-2018"})


class TestDownloadGuards(unittest.TestCase):
    def test_rejects_non_official_host(self):
        with self.assertRaises(DownloadError):
            _check_url("http://example.com/foo.xpt")

    def test_rejects_redirect_off_domain(self):
        with self.assertRaises(DownloadError):
            _check_redirect("https://wwwn.cdc.gov/x", "https://evil.example.com/y")

    def test_accepts_official_xpt(self):
        _check_url("https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/DEMO_J.xpt")


if __name__ == "__main__":
    unittest.main()
