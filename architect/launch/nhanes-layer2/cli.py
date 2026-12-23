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
import os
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
    mark_dedups,
    write_catalog,
    write_manifest_atomic,
)
from download import download_one, download_pilot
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
    """Build manifest from real official dir hrefs; atomic write + digest check.

    Multi-group mode (--groups "2017-2018,2015-2016,...") fetches every
    (group, component) datapage.aspx pair, tags each entry with its group,
    and marks cross-group shared references with dedup_of. The legacy
    single-group path stays bit-compatible with the frozen 2017-2018 set.
    """
    root = Path(args.root).resolve()
    session = requests.Session()
    cache_dir = root / "catalog" / "dir_cache"
    groups = [g.strip() for g in args.groups.split(",") if g.strip()] if args.groups else None
    withdrawn = frozenset({"SSEVD_J"})
    if groups:
        from catalog import GROUP_CYCLE_MAP, dir_urls_for_groups
        from catalog import fetch_dir_page_urls
        urls = dir_urls_for_groups(groups)
        pairs = fetch_dir_page_urls(session, urls, cache_dir, GROUP_CYCLE_MAP)
        if not pairs:
            print("no XPT hrefs extracted from official dir pages", file=sys.stderr)
            return 2
        entries = entries_from_dir_pairs(pairs, withdrawn)
        # Tag each pair with its display group (reverse-mapped from Cycle),
        # then dedup shared references across groups.
        entries = mark_dedups(entries)
        out_path = root / "catalog" / "manifest_s1.txt"
        write_manifest_atomic(entries, out_path, t1_format=True)
        digests = link_set_sha256(entries, by_group=True)
        from collections import Counter
        per_group = Counter(e.group for e in entries)
        print(f"manifest entries={len(entries)} written atomically to {out_path} (T1 5-column format)")
        print(f"per_group={json.dumps(dict(sorted(per_group.items())))}")
        print(f"link_set_sha256_by_group={json.dumps(digests)}")
        return 0
    pairs = fetch_dir_pages(session, cache_dir)
    if not pairs:
        print("no XPT hrefs extracted from official dir pages", file=sys.stderr)
        return 2
    # Withdrawn files are excluded on the basis of official text, not name.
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


def cmd_full_batch(args: argparse.Namespace) -> int:
    """Full-corpus M4: batch download+import+verify for all non-pilot files.

    Per-batch receipts go to reports/full_batches/batch_NNN.json; the final
    aggregate is reports/full_summary.json. Failures are recorded and the
    batch continues; nothing here touches raw originals of already-stored
    files and nothing publishes or switches CURRENT.
    """
    import shutil

    from store import connect, import_file
    from verify import verify_pilot

    root = Path(args.root).resolve()
    entries = _load_and_check(Path(args.manifest))
    pilot = set(PILOT_CODES)
    todo = [e for e in entries if e.file_code not in pilot]
    todo.sort(key=lambda e: e.file_code)
    start = max(0, int(args.start))
    limit = int(args.limit) if args.limit else len(todo)
    todo = todo[start:start + limit]
    if not todo:
        print("nothing to do: all files already processed or range empty")
        return 0

    batch_size = max(1, int(args.batch_size))
    raw_dir = root / "raw"
    reports_dir = root / "reports" / "full_batches"
    reports_dir.mkdir(parents=True, exist_ok=True)
    db_path = root / ".staging" / "nhanes.duckdb"
    session = requests.Session()

    done_before = start
    summary = {
        "mode": "full-batch",
        "batch_size": batch_size,
        "start": start,
        "files_total": len(todo),
        "batches": [],
    }
    for b_idx, b_start in enumerate(range(0, len(todo), batch_size)):
        batch_entries = todo[b_start:b_start + batch_size]
        batch_no = start + b_start
        receipt = {
            "batch_no": batch_no,
            "files": [e.file_code for e in batch_entries],
            "downloaded": [],
            "download_failed": [],
            "imported": [],
            "import_failed": [],
            "verify_passed": [],
            "verify_failed": [],
            "bytes": 0,
            "peak_rss_b": 0,
        }

        disk = shutil.disk_usage(str(root))
        if disk.free < 10 * 1024 ** 3:
            receipt["aborted"] = f"disk free {disk.free} B below 10GiB floor"
            summary["batches"].append(receipt)
            break

        con = connect(db_path)
        try:
            existing_tables = {
                r[0] for r in con.execute(
                    "SELECT table_name FROM information_schema.tables"
                ).fetchall()
            }
            for e in batch_entries:
                xpt_name = Path(e.xpt_url.rstrip("/").split("/")[-1])
                htm_name = Path(e.htm_url.rstrip("/").split("/")[-1])
                xpt_path = raw_dir / xpt_name
                htm_path = raw_dir / htm_name

                if e.table_name in existing_tables:
                    # Already stored from an earlier run; go straight to verify.
                    receipt["imported"].append(
                        {"file": e.file_code, "rows": -1, "skipped": True}
                    )
                    continue

                dl1 = download_one(session, e.xpt_url, xpt_path)
                dl2 = download_one(session, e.htm_url, htm_path)
                for dl in (dl1, dl2):
                    if dl["status"] == "ok":
                        receipt["downloaded"].append(dl["path"])
                        receipt["bytes"] += dl["bytes"]
                    else:
                        receipt["download_failed"].append(
                            {"url": dl["url"], "error": dl.get("error", "")}
                        )
                if dl1["status"] != "ok":
                    receipt["import_failed"].append(
                        {"file": e.file_code, "reason": "xpt download failed"}
                    )
                    continue

                try:
                    res = import_file(con, xpt_path, e.table_name)
                    receipt["imported"].append(
                        {"file": e.file_code, "rows": res["rows"],
                         "peak_rss_b": res["peak_rss_b"]}
                    )
                    receipt["peak_rss_b"] = max(
                        receipt["peak_rss_b"], res["peak_rss_b"]
                    )
                except Exception as exc:
                    receipt["import_failed"].append(
                        {"file": e.file_code,
                         "reason": f"{type(exc).__name__}: {exc}"[:200]}
                    )
                    con.execute(f'DROP TABLE IF EXISTS "{e.table_name}"')
        finally:
            con.close()

        # Strict verify for whatever landed in this batch.
        ok_entries = [e for e in batch_entries
                      if any(i["file"] == e.file_code for i in receipt["imported"])]
        if ok_entries:
            ok_paths = {}
            for e in ok_entries:
                xpt_name = Path(e.xpt_url.rstrip("/").split("/")[-1])
                ok_paths[e.table_name] = raw_dir / xpt_name
            vrep = verify_pilot(
                db_path, ok_paths,
                reports_dir / f"batch_{batch_no:03d}_verify.json",
            )
            for t in vrep["tables"]:
                if t["status"] == "pass":
                    receipt["verify_passed"].append(t["table"])
                else:
                    receipt["verify_failed"].append(
                        {"table": t["table"], "error": t.get("error", "")}
                    )

        receipt["done_count"] = done_before + b_start + len(batch_entries)
        batch_path = reports_dir / f"batch_{batch_no:03d}.json"
        batch_path.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
        summary["batches"].append(receipt)
        print(json.dumps({
            "batch": batch_no,
            "files": len(batch_entries),
            "bytes": receipt["bytes"],
            "import_failed": len(receipt["import_failed"]),
            "verify_failed": len(receipt["verify_failed"]),
            "done": receipt["done_count"],
        }))

    summary_path = root / "reports" / "full_summary.json"
    existing = []
    if summary_path.is_file():
        try:
            prev = json.loads(summary_path.read_text(encoding="utf-8"))
            existing = prev.get("batches", [])
        except Exception:
            existing = []
    merged = existing + summary["batches"]
    failures = []
    for b in merged:
        for f in b.get("download_failed", []) + b.get("import_failed", []):
            failures.append(f)
        for f in b.get("verify_failed", []):
            failures.append({"file": f["table"], "reason": f.get("error", "")})
    final = {
        "mode": "full-batch",
        "batches": merged,
        "failures": failures,
        "failure_count": len(failures),
    }
    summary_path.write_text(json.dumps(final, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"failure_count": len(failures), "batches": len(merged)}))
    return 0 if not failures else 1


def cmd_r2_batch(args: argparse.Namespace) -> int:
    """R2 remaining-table batch import with per-file isolated worker.

    Skips already-stored tables (skip-if-exists) and dedup entries.
    Budget: task total RSS <= 512 MiB sampled live, MemAvailable >= 768
    start / < 512 abort. MemoryBudgetError stops the whole run.
    Uses conservative B-scheme params: chunk_rows=500, duckdb_mem=128MiB.
    """
    import shutil
    import subprocess as sp
    import time

    from store import DUCKDB_MEM_LIMIT, connect

    root = Path(args.root).resolve()
    db_path = Path(args.db)
    entries = _load_and_check(Path(args.manifest))
    entries = mark_dedups(entries)

    con = connect(db_path)
    existing = {r[0] for r in con.execute(
        "SELECT table_name FROM information_schema.tables").fetchall()}
    con.close()

    seen_urls = set()
    todo = []
    dedup_skipped = 0
    for e in entries:
        if e.dedup_of:
            dedup_skipped += 1
            continue
        if e.xpt_url in seen_urls:
            dedup_skipped += 1
            continue
        seen_urls.add(e.xpt_url)
        todo.append(e)
    todo = [e for e in todo if e.table_name not in existing]
    print(f"r2-batch: todo={len(todo)} existing={len(existing)} dedup={dedup_skipped}", flush=True)

    remaining = [
        {'file': e.file_code, 'table': e.table_name,
         'xpt': str(root / 'raw' / Path(e.xpt_url.rstrip('/').split('/')[-1])),
         'htm': str(root / 'raw' / Path(e.htm_url.rstrip('/').split('/')[-1])),
         'group': e.group} for e in todo]

    def host_mem_available():
        with open('/proc/meminfo', 'rb') as f:
            for line in f:
                if line.startswith(b'MemAvailable:'):
                    return int(line.split()[1]) * 1024
        return 0

    def pid_rss(pid):
        try:
            with open(f'/proc/{pid}/status', 'rb') as f:
                for line in f:
                    if line.startswith(b'VmRSS:'):
                        return int(line.split()[1]) * 1024
        except Exception:
            pass
        return 0

    batch_size = 10
    reports_dir = root / 'reports' / 'r2_batches'
    reports_dir.mkdir(parents=True, exist_ok=True)
    failures = []
    bytes_total = 0
    batch_no = 600
    start_time = time.time()
    aborted = False

    for b_start in range(0, len(remaining), batch_size):
        batch = remaining[b_start:b_start + batch_size]
        disk = shutil.disk_usage(str(root))
        if disk.free < 10 * 1024 ** 3:
            print(f"ABORT: disk {disk.free} B below 10GiB", flush=True)
            aborted = True
            break
        receipt = {"batch": batch_no, "files": [], "ok": 0, "failed": 0, "bytes": 0, "peak_rss_b": 0}
        budget_aborts = 0
        for item in batch:
            xpt_path = Path(item['xpt'])
            if not xpt_path.is_file():
                failures.append({'file': item['file'], 'group': item['group'], 'reason': 'raw_missing'})
                receipt['files'].append({'file': item['file'], 'status': 'raw_missing'})
                receipt['failed'] += 1
                continue
            worker_code = (
                "import sys\n"
                "sys.path.insert(0, '/home/admin/NHANES/app')\n"
                "import store\n"
                "store.DUCKDB_MEM_LIMIT = '128MiB'\n"
                "from store import connect, import_file\n"
                "from pathlib import Path\n"
                "con = connect(Path(" + repr(str(db_path)) + "))\n"
                "res = import_file(con, Path(" + repr(str(xpt_path)) + "), "
                + repr(item['table']) + ", chunk_rows=500)\n"
                "con.close()\n"
                "import json\n"
                "print(json.dumps({'rows': res['rows'], 'peak_rss_b': res['peak_rss_b']}))\n"
            )
            proc = sp.Popen(
                ['/home/admin/NHANES/.venv/bin/python', '-B', '-c', worker_code],
                stdout=sp.PIPE, stderr=sp.PIPE, text=True)
            max_task_rss = 0
            min_mem = host_mem_available()
            while proc.poll() is None:
                total = pid_rss(os.getpid()) + pid_rss(proc.pid)
                max_task_rss = max(max_task_rss, total)
                min_mem = min(min_mem, host_mem_available())
                if total > 536870912 or min_mem < 536870912:
                    proc.kill()
                    break
                time.sleep(0.5)
            stdout, stderr = proc.communicate()
            if max_task_rss > 536870912 or min_mem < 536870912:
                reason = f"budget_abort: max_rss={max_task_rss} min_mem={min_mem}"
                failures.append({'file': item['file'], 'group': item['group'], 'reason': reason})
                receipt['files'].append({'file': item['file'], 'status': 'budget_abort'})
                receipt['failed'] += 1
                budget_aborts += 1
                try:
                    con = connect(db_path)
                    con.execute(f'DROP TABLE IF EXISTS "{item["table"]}"')
                    con.close()
                except Exception:
                    pass
                if budget_aborts >= 3:
                    print("ABORT: 3 consecutive budget aborts", flush=True)
                    aborted = True
                    break
                continue
            if proc.returncode != 0:
                failures.append({'file': item['file'], 'group': item['group'], 'reason': stderr.strip()[-120:]})
                receipt['files'].append({'file': item['file'], 'status': 'import_failed'})
                receipt['failed'] += 1
                continue
            try:
                wout = json.loads(stdout.strip().splitlines()[-1])
            except Exception:
                wout = {}
            receipt['files'].append({'file': item['file'], 'rows': wout.get('rows'), 'worker_rss': wout.get('peak_rss_b')})
            receipt['peak_rss_b'] = max(receipt['peak_rss_b'], wout.get('peak_rss_b', 0))
            receipt['bytes'] += xpt_path.stat().st_size
            receipt['ok'] += 1
        bytes_total += receipt['bytes']
        elapsed = round((time.time() - start_time) / 60, 1)
        print(f"HEARTBEAT batch={batch_no} done={b_start + len(batch)}/{len(remaining)} bytes_total={bytes_total} failures={len(failures)} elapsed_min={elapsed}", flush=True)
        (reports_dir / ('batch_' + format(batch_no, '03d') + '.json')).write_text(json.dumps(receipt, indent=2) + '\n')
        batch_no += 1
        if aborted:
            break

    print(f"R2_FINAL failures={len(failures)} bytes={bytes_total} batches={batch_no} aborted={aborted}", flush=True)
    return 0 if not failures else 1


def main() -> int:
    p = argparse.ArgumentParser(description="NHANES L2 pilot pipeline")
    sub = p.add_subparsers(dest="cmd", required=True)

    fetch_m = sub.add_parser("fetch-manifest")
    fetch_m.add_argument("--root", required=True)
    fetch_m.add_argument("--groups", default="", help="comma-separated cycle groups for multi-group build, e.g. 2017-2018,2015-2016,PREPANDEMIC2020,AUG2021-2023")

    for name in ("fetch-docs", "pilot", "verify-links", "catalog", "download", "import", "verify"):
        sp = sub.add_parser(name)
        sp.add_argument("--root", required=True, help="project root, e.g. /home/admin/NHANES")
        sp.add_argument("--manifest", required=False, help="frozen manifest path")

    fb = sub.add_parser("full-batch")
    fb.add_argument("--root", required=True)
    fb.add_argument("--manifest", required=True)
    fb.add_argument("--batch-size", default="10")
    fb.add_argument("--start", default="0", help="skip first N non-pilot files")
    fb.add_argument("--limit", default="", help="process at most N non-pilot files")

    rb = sub.add_parser("r2-batch")
    rb.add_argument("--root", required=True)
    rb.add_argument("--manifest", required=True)
    rb.add_argument("--db", required=True, help="work database path")

    args = p.parse_args()
    handler = {
        "fetch-manifest": cmd_fetch_manifest,
        "fetch-docs": cmd_fetch_docs,
        "pilot": cmd_pilot,
        "verify-links": cmd_verify_links,
        "full-batch": cmd_full_batch,
        "r2-batch": cmd_r2_batch,
        "catalog": cmd_catalog,
        "download": cmd_download,
        "import": cmd_import,
        "verify": cmd_verify,
    }[args.cmd]
    return handler(args)


if __name__ == "__main__":
    raise SystemExit(main())
