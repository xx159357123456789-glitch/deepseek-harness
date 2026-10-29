"""Batch entry point for the NHANES L2 pilot pipeline.

Every sub-command reads an already-validated root path; nothing here invents
URLs or widens scope. Sub-commands:

  fetch-manifest  build manifest from the five official dir pages
                  (real href extraction, atomic write, digest check)
  fetch-docs      parse official doc pages into catalog.json
  verify-links    recompute link-set digest against the frozen value
  catalog         parse doc pages into catalog.json (no XPT download)
  download        download pilot originals only
  import          build the pilot candidate database in staging
  verify          run fidelity checks against an existing candidate db
  pilot           end-to-end: catalog -> download -> import -> verify

Hard gates enforced here (parent-mandated):
  - pilot and any data-writing/download entry MUST pass check_link_set first
  - any parse_failure in doc pages blocks downstream import (exit 2)
  - any download failure blocks downstream import (exit 3)
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import requests

from catalog import (
    CatalogError,
    ManifestEntry,
    check_link_set,
    entries_from_dir_pairs,
    fetch_dir_pages,
    fetch_doc_page,
    is_withdrawn,
    link_set_sha256,
    load_manifest,
    write_catalog,
    write_manifest_atomic,
)
from download import download_pilot
# Heavy imports (duckdb/pandas via store, pyreadstat via verify) are done
# lazily inside the subcommands that need them, so manifest/doc/digest
# commands work without the database stack installed.

PILOT_CODES = ("DEMO_J", "BMX_J", "DIQ_J", "GLU_J", "COT_J", "DR1IFF_J")


def _pilot_entries(entries: list) -> list:
    wanted = set(PILOT_CODES)
    return [e for e in entries if e.file_code in wanted]


def _load_and_check(manifest_path: Path) -> list:
    """Load manifest and enforce link-set digest before any data operation."""
    entries = load_manifest(manifest_path)
    check_link_set(entries)
    return entries


def cmd_fetch_manifest(args: argparse.Namespace) -> int:
    """Build manifest from real official dir hrefs; atomic write + digest check."""
    root = Path(args.root).resolve()
    session = requests.Session()
    cache_dir = root / "catalog" / "dir_cache"
    pairs = fetch_dir_pages(session, cache_dir)
    if not pairs:
        print("no XPT hrefs extracted from official dir pages", file=sys.stderr)
        return 2
    # Withdrawn files are excluded on the basis of official text, not name.
    withdrawn = frozenset({"SSEVD_J"})
    entries = entries_from_dir_pairs(pairs, withdrawn)
    out_path = root / "catalog" / "manifest.txt"
    write_manifest_atomic(entries, out_path)
    check_link_set(entries)  # raises on mismatch with the frozen value
    print(f"manifest entries={len(entries)} written atomically to {out_path}")
    print(f"link_set_sha256={link_set_sha256(entries)}")
    return 0


def cmd_fetch_docs(args: argparse.Namespace) -> int:
    """Parse official doc pages (div.pagebreak) into catalog.json."""
    root = Path(args.root).resolve()
    entries = _load_and_check(Path(args.manifest))
    pilot = _pilot_entries(entries)
    session = requests.Session()
    docs = []
    failures = []
    for e in pilot:
        fd = fetch_doc_page(e.htm_url, session, root / "raw")
        docs.append(fd)
        if fd.parse_status != "parsed":
            failures.append(fd.file_code)
    if failures:
        print(f"parse_failure for: {sorted(failures)}; blocking", file=sys.stderr)
        return 2
    write_catalog(root / ".staging" / "pilot_catalog.json", pilot, docs)
    print(f"docs parsed ok for {len(pilot)} files")
    return 0


def cmd_pilot(args: argparse.Namespace) -> int:
    root = Path(args.root).resolve()
    manifest_path = Path(args.manifest)
    raw_dir = root / "raw"
    staging_dir = root / ".staging"
    reports_dir = root / "reports"
    staging_dir.mkdir(parents=True, exist_ok=True)
    reports_dir.mkdir(parents=True, exist_ok=True)

    entries = _load_and_check(manifest_path)
    pilot = _pilot_entries(entries)
    if len(pilot) != len(PILOT_CODES):
        missing = set(PILOT_CODES) - {e.file_code for e in pilot}
        print(f"pilot manifest incomplete, missing: {sorted(missing)}", file=sys.stderr)
        return 2

    summary = {"pilot_files": len(pilot), "steps": {}}

    # 1) catalog with real pagebreak structure.
    t0 = time.monotonic()
    session = requests.Session()
    docs = []
    parse_failures = []
    for e in pilot:
        fd = fetch_doc_page(e.htm_url, session, raw_dir)
        docs.append(fd)
        if fd.parse_status != "parsed":
            parse_failures.append(fd.file_code)
    write_catalog(staging_dir / "pilot_catalog.json", pilot, docs)
    summary["steps"]["catalog"] = {
        "seconds": round(time.monotonic() - t0, 2),
        "parse_failures": sorted(parse_failures),
    }
    if parse_failures:
        print(f"parse_failure for {sorted(parse_failures)}; blocking import", file=sys.stderr)
        return 2

    # 2) download originals.
    t0 = time.monotonic()
    dl = download_pilot(session, pilot, raw_dir, reports_dir / "pilot_receipts.json")
    summary["steps"]["download"] = {
        "seconds": round(time.monotonic() - t0, 2),
        "ok": dl["ok"],
        "failed": dl["failed"],
    }
    if dl["failed"] > 0:
        failed_names = [
            r["url"] for r in dl["receipts"] if r["status"] != "ok"
        ]
        print(f"download failed for {sorted(failed_names)}; blocking import", file=sys.stderr)
        return 3

    # 3) import into staging candidate db (single writer).
    from store import connect, import_pilot, save_schema
    t0 = time.monotonic()
    db_path = staging_dir / "nhanes.duckdb"
    con = connect(db_path)
    pilot_paths = {}
    for e in pilot:
        xpt_name = Path(e.xpt_url.rstrip("/").split("/")[-1])
        pilot_paths[e.table_name] = raw_dir / xpt_name
    imp = import_pilot(con, pilot_paths)
    save_schema(con, reports_dir / "pilot_schema.json")
    con.close()
    summary["steps"]["import"] = {
        "seconds": round(time.monotonic() - t0, 2),
        "files": imp["files"],
    }

    # 4) fidelity verification with the independent decoder.
    from verify import verify_pilot
    t0 = time.monotonic()
    rep = verify_pilot(db_path, pilot_paths, reports_dir / "pilot_verify.json")
    summary["steps"]["verify"] = {
        "seconds": round(time.monotonic() - t0, 2),
        "overall": rep["overall"],
    }

    summary_path = reports_dir / "pilot_summary.json"
    summary_path.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, indent=2))
    return 0 if rep["overall"] == "pass" else 1


def cmd_verify_links(args: argparse.Namespace) -> int:
    entries = load_manifest(Path(args.manifest))
    check_link_set(entries)
    print(f"link-set sha256 OK: {link_set_sha256(entries)}; entries: {len(entries)}")
    return 0


def cmd_catalog(args: argparse.Namespace) -> int:
    root = Path(args.root).resolve()
    entries = _load_and_check(Path(args.manifest))
    pilot = _pilot_entries(entries)
    session = requests.Session()
    docs = []
    for e in pilot:
        fd = fetch_doc_page(e.htm_url, session, root / "raw")
        if fd.parse_status != "parsed":
            print(f"parse_failure for {fd.file_code}; blocking", file=sys.stderr)
            return 2
        docs.append(fd)
    write_catalog(root / ".staging" / "pilot_catalog.json", pilot, docs)
    print(f"catalog written for {len(pilot)} files")
    return 0


def cmd_download(args: argparse.Namespace) -> int:
    root = Path(args.root).resolve()
    entries = _pilot_entries(_load_and_check(Path(args.manifest)))
    session = requests.Session()
    dl = download_pilot(session, entries, root / "raw", root / "reports" / "pilot_receipts.json")
    print(f"downloaded ok={dl['ok']} failed={dl['failed']}")
    return 0 if dl["failed"] == 0 else 3


def cmd_import(args: argparse.Namespace) -> int:
    from store import connect, import_pilot, save_schema
    root = Path(args.root).resolve()
    entries = _pilot_entries(_load_and_check(Path(args.manifest)))
    con = connect(root / ".staging" / "nhanes.duckdb")
    pilot_paths = {}
    for e in entries:
        xpt_name = Path(e.xpt_url.rstrip("/").split("/")[-1])
        pilot_paths[e.table_name] = root / "raw" / xpt_name
    imp = import_pilot(con, pilot_paths)
    save_schema(con, root / "reports" / "pilot_schema.json")
    con.close()
    print(json.dumps(imp, indent=2))
    return 0


def cmd_verify(args: argparse.Namespace) -> int:
    from verify import verify_pilot
    root = Path(args.root).resolve()
    entries = _pilot_entries(_load_and_check(Path(args.manifest)))
    pilot_paths = {}
    for e in entries:
        xpt_name = Path(e.xpt_url.rstrip("/").split("/")[-1])
        pilot_paths[e.table_name] = root / "raw" / xpt_name
    rep = verify_pilot(
        root / ".staging" / "nhanes.duckdb",
        pilot_paths,
        root / "reports" / "pilot_verify.json",
    )
    # Summary sync: pilot_summary.json holds a snapshot of the verify step
    # from the last full pilot run. A standalone verify rerun must refresh
    # that snapshot, otherwise the summary misreports stale results.
    summary_path = root / "reports" / "pilot_summary.json"
    if summary_path.is_file():
        summary = json.loads(summary_path.read_text(encoding="utf-8"))
        summary["steps"]["verify"] = {
            "overall": rep["overall"],
            "verify_report": "reports/pilot_verify.json",
        }
        summary_path.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"overall": rep["overall"], "tables": len(rep["tables"])}))
    return 0 if rep["overall"] == "pass" else 1


def main() -> int:
    p = argparse.ArgumentParser(description="NHANES L2 pilot pipeline")
    sub = p.add_subparsers(dest="cmd", required=True)

    fetch_m = sub.add_parser("fetch-manifest")
    fetch_m.add_argument("--root", required=True)

    for name in ("fetch-docs", "pilot", "verify-links", "catalog", "download", "import", "verify"):
        sp = sub.add_parser(name)
        sp.add_argument("--root", required=True, help="project root, e.g. /home/admin/NHANES")
        sp.add_argument("--manifest", required=False, help="frozen manifest path")

    args = p.parse_args()
    handler = {
        "fetch-manifest": cmd_fetch_manifest,
        "fetch-docs": cmd_fetch_docs,
        "pilot": cmd_pilot,
        "verify-links": cmd_verify_links,
        "catalog": cmd_catalog,
        "download": cmd_download,
        "import": cmd_import,
        "verify": cmd_verify,
    }[args.cmd]
    return handler(args)


if __name__ == "__main__":
    raise SystemExit(main())
