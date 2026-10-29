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

from catalog import CatalogError, load_manifest, link_set_sha256, check_link_set  # noqa: E402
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
