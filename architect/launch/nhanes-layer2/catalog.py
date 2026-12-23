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
OFFICIAL_COMPONENTS = ("Demographics", "Dietary", "Examination", "Laboratory", "Questionnaire")
S2_GROUPS = ("2017-2018",)
# T1-frozen display group names -> actual datapage.aspx Cycle parameter.
# T1 measured: pre-pandemic release only responds to 2017-2020; the
# 2021-2023 release only to 2021-2023 (March/August display names do not
# work in the URL). All other groups use their raw year range.
GROUP_CYCLE_MAP = {
    "1999-2000": "1999-2000", "2001-2002": "2001-2002", "2003-2004": "2003-2004",
    "2005-2006": "2005-2006", "2007-2008": "2007-2008", "2009-2010": "2009-2010",
    "2011-2012": "2011-2012", "2013-2014": "2013-2014", "2015-2016": "2015-2016",
    "2017-2018": "2017-2018",
    "PREPANDEMIC2020": "2017-2020",
    "AUG2021-2023": "2021-2023",
}
S1_GROUPS = tuple(GROUP_CYCLE_MAP.keys())


def dir_urls_for_groups(groups) -> list:
    """Build one datapage.aspx URL per (group, component) pair.

    groups may be display names (resolved through GROUP_CYCLE_MAP) or raw
    Cycle strings already; unknown names pass through unchanged.
    """
    urls = []
    for g in groups:
        cycle = GROUP_CYCLE_MAP.get(g, g)
        for c in OFFICIAL_COMPONENTS:
            urls.append(
                f"https://wwwn.cdc.gov/nchs/nhanes/search/datapage.aspx?Component={c}&Cycle={cycle}"
            )
    return urls


OFFICIAL_DIR_URLS = dir_urls_for_groups(S2_GROUPS)


class CatalogError(RuntimeError):
    """Raised on manifest/link-set/catalog-shape mismatches."""


@dataclass
class ManifestEntry:
    component: str
    file_code: str
    xpt_url: str
    htm_url: str
    is_reference: bool
    group: str = ""  # release grouping, e.g. 2017-2018, PREPANDEMIC2020
    dedup_of: str = ""  # first group that stored this shared file, empty = not deduped

    @property
    def table_name(self) -> str:
        # P_ prefix and _L suffix file codes already disambiguate releases
        # (P_DEMO, DEMO_L vs DEMO_J); keep them as-is, never merge cycles.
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
        # Length check MUST come before any column access: malformed short
        # lines (e.g. "bad-line") must raise CatalogError, not IndexError.
        if len(parts) not in (5, 6, 7):
            raise CatalogError(
                f"manifest line {i + 1}: expected 5, 6, or 7 fields, got {len(parts)}"
            )
        # Legacy S2 format: 5 columns (component|file|xpt|htm|is_reference),
        # where column 5 is true/false.
        # T1 S1 format: also 5 columns but column 5 is the group name
        # (recognised by GROUP_CYCLE_MAP membership), no is_reference.
        # Internal 7-column format: component|file|xpt|htm|is_ref|group|dedup.
        is_ref_col5 = parts[4].strip().lower() in ("true", "false")
        is_t1_col5 = parts[4].strip() in GROUP_CYCLE_MAP
        if len(parts) == len(MANIFEST_COLUMNS) and is_ref_col5:
            group, dedup_of = "", ""
            is_reference = parts[4].strip().lower() == "true"
        elif len(parts) == len(MANIFEST_COLUMNS) and is_t1_col5:
            group, dedup_of = parts[4].strip(), ""
            is_reference = False  # T1 format has no is_reference column
        elif len(parts) == len(MANIFEST_COLUMNS) + 1:
            group, dedup_of = parts[5].strip(), ""
            is_reference = parts[4].strip().lower() == "true"
        elif len(parts) == len(MANIFEST_COLUMNS) + 2:
            group, dedup_of = parts[5].strip(), parts[6].strip()
            is_reference = parts[4].strip().lower() == "true"
        entries.append(ManifestEntry(
            component=parts[0].strip(),
            file_code=parts[1].strip(),
            xpt_url=parts[2].strip(),
            htm_url=parts[3].strip(),
            is_reference=is_reference,
            group=group,
            dedup_of=dedup_of,
        ))
    if not entries:
        raise CatalogError("manifest is empty")
    return entries


def link_set_sha256(entries: list, by_group: bool = False) -> dict:
    """Link-set digests per the frozen S2 spec, extended for multi-group.

    by_group=False: single digest over first 4 cols of every entry,
    ASCII-sorted, LF-terminated — the legacy 2017-2018 frozen format.
    by_group=True: dict {group: digest} plus "all" over the whole set;
    group-scoped digests let the parent freeze per-group values from T1
    without breaking the legacy 133-entry value semantics.
    """
    def _digest(items) -> str:
        h = hashlib.sha256()
        for line in sorted(items):
            h.update(line.encode("utf-8") + b"\n")
        return h.hexdigest()

    base = (
        f"{e.component}|{e.file_code}|{e.xpt_url}|{e.htm_url}"
        for e in entries
    )
    if not by_group:
        return _digest(base)
    result = {"all": _digest(base)}
    for g in sorted({e.group for e in entries if e.group}):
        result[g] = _digest(
            f"{e.component}|{e.file_code}|{e.xpt_url}|{e.htm_url}"
            for e in entries if e.group == g
        )
    return result


S1_ALL_DIGEST_FROZEN = "57e3db9cfcbb1745475f28450821ed6efc6ee1c69e3f6597a9978f6b31741603"


def check_link_set(entries: list, expected: str = LINK_SET_SHA256_EXPECTED) -> None:
    """Verify the manifest digest against the frozen value for its format.

    Format detection is explicit: entries carrying group labels are S1
    multi-group manifests and must match S1_ALL_DIGEST_FROZEN; entries
    without groups are legacy 2017-2018 and must match
    LINK_SET_SHA256_EXPECTED. Any other scope mismatch refuses before
    download or write, never skips the check.
    """
    has_groups = any(e.group for e in entries)
    actual = link_set_sha256(entries)
    if has_groups:
        if actual != S1_ALL_DIGEST_FROZEN:
            raise CatalogError(
                f"S1 multi-group link-set digest mismatch: got {actual}, expected {S1_ALL_DIGEST_FROZEN}"
            )
    else:
        if actual != expected:
            raise CatalogError(f"link-set digest mismatch: got {actual}, expected {expected}")


def mark_dedups(entries: list) -> list:
    """Mark shared reference files that repeat across groups.

    A file is deduped when the same xpt_url appears in more than one group:
    the first group in manifest input order stores it; later groups get
    dedup_of=<first group> so download/import skip the duplicate storage.
    Returns a new list; does not mutate the input.
    """
    from collections import defaultdict
    seen = defaultdict(list)
    for e in entries:
        seen[e.xpt_url].append(e)
    out = []
    for e in entries:
        peers = seen[e.xpt_url]
        if len(peers) > 1:
            # "First" = first occurrence in manifest input order (peers are
            # appended during the same single pass over entries), not ASCII
            # group-name order, so 2017-2018 ahead of 2015-2016 in the list
            # wins even though "2015..." sorts earlier.
            first = peers[0]
            if e is not first and e.group != first.group:
                out.append(ManifestEntry(
                    component=e.component, file_code=e.file_code,
                    xpt_url=e.xpt_url, htm_url=e.htm_url,
                    is_reference=e.is_reference,
                    group=e.group, dedup_of=first.group,
                ))
                continue
        out.append(e)
    return out


def write_manifest_atomic(entries: list, out_path: Path, t1_format: bool = False) -> None:
    """Write manifest via staging file then atomic os.replace.

    t1_format=True: the frozen S1 five-column format
    component|file_code|xpt_url|htm_url|group, ASCII-sorted over all five
    columns (T1 freeze spec, no is_reference column).
    Otherwise: multi-group entries get 7 columns with is_reference and
    dedup_of; legacy single-group input keeps the 5-column frozen format.
    """
    out_path.parent.mkdir(parents=True, exist_ok=True)
    lines = []
    if t1_format:
        for e in sorted(entries, key=lambda x: (x.component, x.file_code, x.xpt_url, x.htm_url, x.group)):
            lines.append(f"{e.component}|{e.file_code}|{e.xpt_url}|{e.htm_url}|{e.group}")
    else:
        multi = any(e.group for e in entries)
        for e in sorted(entries, key=lambda x: (x.component, x.file_code, x.xpt_url, x.htm_url)):
            ref = "true" if e.is_reference else "false"
            if multi:
                lines.append(f"{e.component}|{e.file_code}|{e.xpt_url}|{e.htm_url}|{ref}|{e.group}|{e.dedup_of}")
            else:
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
    return fetch_dir_page_urls(session, OFFICIAL_DIR_URLS, cache_dir)


def fetch_dir_page_urls(session: requests.Session, urls: list, cache_dir: Path, cycle_to_group: dict | None = None) -> list:
    """Fetch the given datapage.aspx URLs and extract link pairs.

    Each row is tagged with its group. With cycle_to_group (display name ->
    Cycle, from GROUP_CYCLE_MAP) the tag is the T1 display group name; URL
    Cycle values like 2017-2020 become PREPANDEMIC2020. Without it the raw
    Cycle value from the URL is used.
    """
    reverse = {}
    if cycle_to_group:
        reverse = {v: k for k, v in cycle_to_group.items()}
    all_pairs = []
    cache_dir.mkdir(parents=True, exist_ok=True)
    for url in urls:
        p = urlparse(url)
        comp = "unknown"
        cycle = ""
        for part in p.query.split("&"):
            if part.startswith("Component="):
                comp = part.split("=", 1)[1]
            elif part.startswith("Cycle="):
                cycle = part.split("=", 1)[1]
        group = reverse.get(cycle, cycle)
        cache_file = cache_dir / f"dir_{cycle}_{comp}.html"
        if cache_file.is_file():
            html = cache_file.read_bytes()
        else:
            resp = session.get(url, timeout=(10, 60))
            resp.raise_for_status()
            html = resp.content
            cache_file.write_bytes(html)
        for row in parse_dir_page(html, url):
            row["component"] = comp
            row["group"] = group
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
            group=row.get("group", ""),
        ))
    return entries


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
