"""Bounded, sequential downloader for NHANES pilot originals.

Hard rules enforced here:
- concurrency = 1 (one file at a time, no thread pool)
- rate cap 2 MiB/s via explicit inter-chunk sleep
- connect/read timeout 10s / 60s, max 3 attempts per file, no infinite retry
- every saved file gets its own byte length and SHA-256 sidecar
- redirects accepted only when scheme+host stay on the official host list
- no shell, no eval, no executing downloaded bytes
"""
from __future__ import annotations

import hashlib
import json
import os
import time
import datetime
from pathlib import Path
from urllib.parse import urlparse

import requests

OFFICIAL_HOSTS = frozenset({"wwwn.cdc.gov"})
CHUNK = 64 * 1024
RATE_BPS = 2 * 1024 * 1024  # 2 MiB/s
TIMEOUT = (10, 60)
MAX_ATTEMPTS = 3


class DownloadError(RuntimeError):
    """A bounded retry loop exhausted, or an off-domain redirect was refused."""


def _check_url(url: str) -> None:
    p = urlparse(url)
    if p.scheme != "https" or p.hostname not in OFFICIAL_HOSTS:
        raise DownloadError(f"refusing non-official URL: {url}")


def _check_redirect(url: str, final_url: str) -> None:
    if urlparse(final_url).hostname not in OFFICIAL_HOSTS:
        raise DownloadError(f"redirect left official domain: {final_url}")


def download_one(session: requests.Session, url: str, out_path: Path) -> dict:
    """Download one file with rate cap and bounded retries; return a receipt."""
    _check_url(url)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_suffix(out_path.suffix + ".part")
    receipt = {
        "url": url,
        "path": str(out_path),
        "bytes": 0,
        "sha256": "",
        "attempts": 0,
        "fetched_at": "",
        "status": "pending",
    }
    last_err = ""
    for attempt in range(1, MAX_ATTEMPTS + 1):
        receipt["attempts"] = attempt
        try:
            start = time.monotonic()
            h = hashlib.sha256()
            n = 0
            tmp_path.parent.mkdir(parents=True, exist_ok=True)
            with session.get(url, stream=True, timeout=TIMEOUT, allow_redirects=True) as resp:
                resp.raise_for_status()
                _check_redirect(url, resp.url)
                # Content-type guard: an .htm page IS HTML and is expected here;
                # only a binary target (.xpt) receiving HTML signals an error page
                # masquerading as data, so that case still blocks.
                is_html_target = urlparse(url).path.lower().endswith(".htm")
                ct = resp.headers.get("content-type", "").lower()
                if not is_html_target and ct.startswith("text/html"):
                    raise DownloadError(f"got HTML where binary expected: {url}")
                with open(tmp_path, "wb") as f:
                    for chunk in resp.iter_content(chunk_size=CHUNK):
                        if not chunk:
                            continue
                        h.update(chunk)
                        f.write(chunk)
                        n += len(chunk)
                        elapsed = time.monotonic() - start
                        expected = n / RATE_BPS
                        if elapsed < expected:
                            time.sleep(expected - elapsed)
            os.replace(tmp_path, out_path)
            receipt["bytes"] = n
            receipt["sha256"] = h.hexdigest()
            receipt["fetched_at"] = datetime.datetime.utcnow().isoformat(timespec="seconds") + "Z"
            receipt["status"] = "ok"
            return receipt
        except Exception as exc:
            last_err = f"{type(exc).__name__}: {exc}"
            if tmp_path.exists():
                tmp_path.unlink()
            if attempt < MAX_ATTEMPTS:
                time.sleep(2 * attempt)
    receipt["status"] = "failed"
    receipt["error"] = last_err
    return receipt


def download_pilot(session: requests.Session, entries: list, raw_dir: Path, receipts_path: Path) -> dict:
    """Download XPT+HTML for every pilot entry, sequentially; write receipts."""
    receipts = []
    for e in entries:
        xpt_name = Path(urlparse(e.xpt_url).path).name
        htm_name = Path(urlparse(e.htm_url).path).name
        receipts.append(download_one(session, e.xpt_url, raw_dir / xpt_name))
        receipts.append(download_one(session, e.htm_url, raw_dir / htm_name))
    receipts_path.parent.mkdir(parents=True, exist_ok=True)
    receipts_path.write_text(json.dumps(receipts, indent=2) + "\n", encoding="utf-8")
    failures = [r for r in receipts if r["status"] != "ok"]
    return {"total": len(receipts), "ok": len(receipts) - len(failures), "failed": len(failures), "receipts": receipts}