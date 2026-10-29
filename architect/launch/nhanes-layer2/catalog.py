"""Official catalog and doc parsing for NHANES L2 pilot.

Real official HTML structure (confirmed by parent agent from DIQ_J.htm):
  per variable = div.pagebreak
    -> h3.vartitle[id="DIQ010"]
    -> dl with dt/dd pairs: Variable Name, SAS Label, English Text, Target, ...
    -> optional table.values (Code or Value / Value Description / Count /
       Cumulative / Skip to Item)
  SEQN-like variables may have no values table; they still get a dict entry.

Nothing here invents medical meaning: every value is either taken from the
page or explicitly marked. parse_failure must block the pipeline.
"""
from __future__ import annotations

import hashlib
import json
import datetime
import os
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlparse, urljoin

import requests
from bs4 import BeautifulSoup

MANIFEST_COLUMNS = ("component", "file_code", "xpt_url", "htm_url", "is_reference")
LINK_SET_SHA256_EXPECTED = "80466a2f6bc49ed1982c259846071e83ccdafdb6825c120b2fc4fb77ff3e0385"
OFFICIAL_DIR_URLS = (
    "https://wwwn.cdc.gov/nchs/nhanes/search/datapage.aspx?Component=Demographics&Cycle=2017-2018",
    "https://wwwn.cdc.gov/nchs/nhanes/search/datapage.aspx?Component=Dietary&Cycle=2017-2018",
    "https://wwwn.cdc.gov/nchs/nhanes/search/datapage.aspx?Component=Examination&Cycle=2017-2018",
    "https://wwwn.cdc.gov/nchs/nhanes/search/datapage.aspx?Component=Laboratory&Cycle=2017-2018",
    "https://wwwn.cdc.gov/nchs/nhanes/search/datapage.aspx?Component=Questionnaire&Cycle=2017-2018",
)


class CatalogError(RuntimeError):
    """Raised on manifest/link-set/catalog-shape mismatches."""


@dataclass
class ManifestEntry:
    component: str
    file_code: str
    xpt_url: str
    htm_url: str
    is_reference: bool

    @property
    def table_name(self) -> str:
        return self.file_code


@dataclass
class VarDoc:
    name: str
    sas_label: str = ""
    english_text: str = ""
    target: str = ""
    encoded_values: list = field(default_factory=list)
    provenance: str = "parsed"


@dataclass
class FileDoc:
    file_code: str
    component: str
    doc_url: str
    doc_bytes: int = 0
    doc_sha256: str = ""
    fetched_at: str = ""
    vars: list = field(default_factory=list)
    parse_status: str = "pending"


def load_manifest(path: Path) -> list:
    if not path.is_file():
        raise CatalogError(f"manifest not found: {path}")
    entries = []
    for i, raw in enumerate(path.read_text(encoding="utf-8").splitlines()):
        if not raw.strip():
            continue
        parts = raw.split("|")
        if len(parts) != len(MANIFEST_COLUMNS):
            raise CatalogError(
                f"manifest line {i + 1}: expected {len(MANIFEST_COLUMNS)} fields, got {len(parts)}"
            )
        entries.append(ManifestEntry(
            component=parts[0].strip(),
            file_code=parts[1].strip(),
            xpt_url=parts[2].strip(),
            htm_url=parts[3].strip(),
            is_reference=parts[4].strip().lower() == "true",
        ))
    if not entries:
        raise CatalogError("manifest is empty")
    return entries


def link_set_sha256(entries: list) -> str:
    """Frozen spec: first 4 cols joined by pipe, ASCII-sorted, LF-terminated."""
    h = hashlib.sha256()
    for line in sorted(
        f"{e.component}|{e.file_code}|{e.xpt_url}|{e.htm_url}".encode("utf-8")
        for e in entries
    ):
        h.update(line + b"\n")
    return h.hexdigest()


def check_link_set(entries: list, expected: str = LINK_SET_SHA256_EXPECTED) -> None:
    actual = link_set_sha256(entries)
    if actual != expected:
        raise CatalogError(f"link-set digest mismatch: got {actual}, expected {expected}")


def parse_dir_page(html: bytes, source_url: str) -> list:
    """Extract file_code + XPT href pairs from one official directory page.

    Real link-by-href extraction; not inferred from naming patterns. Each
    row is kept only if the href really points to an XPT on the official host.
    """
    soup = BeautifulSoup(html, "html.parser")
    rows = []
    seen = set()
    for a in soup.find_all("a", href=True):
        href = a["href"]
        if not href or not href.lower().rstrip("?#").endswith(".xpt"):
            continue
        absolute = urljoin(source_url, href)
        p = urlparse(absolute)
        if p.scheme != "https" or p.hostname != "wwwn.cdc.gov":
            continue
        file_code = Path(p.path).stem
        if file_code in seen:
            continue
        seen.add(file_code)
        rows.append({"file_code": file_code, "xpt_url": absolute})
    return rows


def fetch_dir_pages(session: requests.Session, cache_dir: Path) -> list:
    """Fetch each official dir page and extract actual link pairs."""
    all_pairs = []
    cache_dir.mkdir(parents=True, exist_ok=True)
    for url in OFFICIAL_DIR_URLS:
        p = urlparse(url)
        comp = "unknown"
        for part in p.query.split("&"):
            if part.startswith("Component="):
                comp = part.split("=", 1)[1]
        cache_file = cache_dir / f"dir_{comp}.html"
        if cache_file.is_file():
            html = cache_file.read_bytes()
        else:
            resp = session.get(url, timeout=(10, 60))
            resp.raise_for_status()
            html = resp.content
            cache_file.write_bytes(html)
        for row in parse_dir_page(html, url):
            row["component"] = comp
            all_pairs.append(row)
    return all_pairs


def is_withdrawn(html: bytes) -> bool:
    """Official withdrawal is a real reason to exclude, not a naming pattern."""
    soup = BeautifulSoup(html, "html.parser")
    text = soup.get_text(" ", strip=True).lower()
    return "withdrawn" in text


REFERENCE_FILE_CODES = frozenset({"DSBI", "DSII", "DSPI", "RXQ_DRUG"})


def entries_from_dir_pairs(pairs: list, withdrawn_codes: frozenset) -> list:
    """Build ManifestEntry list from dir-parsed pairs, classifying references.

    Reference classification is by official parent manifest marking, not by
    URL year; files with an official Withdrawn marker are excluded entirely.
    """
    entries = []
    for row in pairs:
        code = row["file_code"]
        if code in withdrawn_codes:
            continue
        is_ref = code in REFERENCE_FILE_CODES
        htm_url = row["xpt_url"].replace(".xpt", ".htm")
        entries.append(ManifestEntry(
            component=row["component"],
            file_code=code,
            xpt_url=row["xpt_url"],
            htm_url=htm_url,
            is_reference=is_ref,
        ))
    return entries


def write_manifest_atomic(entries: list, out_path: Path) -> None:
    """Write manifest via staging file then atomic os.replace."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    lines = []
    for e in sorted(entries, key=lambda x: (x.component, x.file_code, x.xpt_url, x.htm_url)):
        ref = "true" if e.is_reference else "false"
        lines.append(f"{e.component}|{e.file_code}|{e.xpt_url}|{e.htm_url}|{ref}")
    content = "\n".join(lines) + "\n"
    fd, tmp = tempfile.mkstemp(prefix="manifest_", suffix=".tmp", dir=str(out_path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(content)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, out_path)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)


def fetch_doc_page(url: str, session: requests.Session, out_dir: Path) -> FileDoc:
    """Fetch and parse one doc page using the real div.pagebreak structure."""
    fd = FileDoc(
        file_code="",
        component="",
        doc_url=url,
        fetched_at=datetime.datetime.utcnow().isoformat(timespec="seconds") + "Z",
    )
    cached = out_dir / (urlparse(url).path.rsplit("/", 1)[-1] or "index.html")
    out_dir.mkdir(parents=True, exist_ok=True)
    if cached.is_file():
        html = cached.read_bytes()
    else:
        resp = session.get(url, timeout=(10, 60))
        resp.raise_for_status()
        html = resp.content
        cached.write_bytes(html)
    fd.doc_bytes = len(html)
    fd.doc_sha256 = hashlib.sha256(html).hexdigest()

    soup = BeautifulSoup(html, "html.parser")
    title_el = soup.find("h2", class_="title") or soup.find("h2")
    if title_el:
        text = title_el.get_text(strip=True)
        fd.file_code = text.split()[0] if text else ""
    if not fd.file_code:
        fd.file_code = cached.stem

    for block in soup.find_all("div", class_="pagebreak"):
        title_tag = block.find("h3", class_="vartitle")
        if not title_tag:
            continue
        var_name = title_tag.get_text(strip=True)
        if not var_name:
            continue
        vd = VarDoc(name=var_name)
        dl = block.find("dl")
        if dl:
            current_key = ""
            for el in dl.find_all(["dt", "dd"]):
                if el.name == "dt":
                    current_key = el.get_text(strip=True).lower()
                elif el.name == "dd":
                    val = el.get_text(" ", strip=True)
                    if current_key.startswith("variable name"):
                        vd.name = val or vd.name
                    elif current_key.startswith("sas label"):
                        vd.sas_label = val
                    elif current_key.startswith("english text"):
                        vd.english_text = val
                    elif current_key.startswith("target"):
                        vd.target = val
        values_table = block.find("table", class_="values")
        if values_table:
            codes = []
            for tr in values_table.find_all("tr"):
                tds = tr.find_all("td")
                if tds:
                    first = tds[0].get_text(strip=True)
                    if first and first.replace(".", "").replace("-", "").isdigit():
                        codes.append(first)
            vd.encoded_values = codes
        fd.vars.append(vd)

    fd.parse_status = "parsed" if fd.vars else "parse_failure"
    return fd


def write_catalog(out_path: Path, entries: list, docs: list) -> None:
    payload = {
        "link_set_sha256": link_set_sha256(entries),
        "files": [
            {
                "component": e.component,
                "file_code": e.file_code,
                "xpt_url": e.xpt_url,
                "htm_url": e.htm_url,
                "is_reference": e.is_reference,
                "doc": {
                    "url": d.doc_url,
                    "bytes": d.doc_bytes,
                    "sha256": d.doc_sha256,
                    "fetched_at": d.fetched_at,
                    "parse_status": d.parse_status,
                    "vars": [
                        {
                            "name": v.name,
                            "sas_label": v.sas_label,
                            "english_text": v.english_text,
                            "target": v.target,
                            "encoded_values": v.encoded_values,
                            "provenance": v.provenance,
                        }
                        for v in d.vars
                    ],
                },
            }
            for e, d in zip(entries, docs)
        ],
    }
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
