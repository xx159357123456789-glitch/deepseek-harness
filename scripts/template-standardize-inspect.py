"""Read DOCX ZIP/XML structure without extraction, execution, rendering or field inference.

Run from this script's directory with Python -I. JSON preserves package/paragraph
order, explicit line breaks and run evidence; it does not represent Word layout.
Exit 0 means parsed, 2 means explicit reading boundaries, 1 means invalid input.
"""

import argparse
import hashlib
import io
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET
import zipfile

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
MAX_PART = 32 * 1024 * 1024
MAX_TOTAL = 128 * 1024 * 1024
MAX_ENTRIES = 4096


def w(name):
    return f"{{{W}}}{name}"


def local(tag):
    return tag.rsplit("}", 1)[-1]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def attributes(element):
    return dict(element.attrib)


def structure(root):
    """Return source-order elements, parent links and one-based sibling addresses."""
    parents = {}
    paths = {root: f"/{local(root.tag)}[1]"}
    for parent in root.iter():
        counts = {}
        for child in parent:
            counts[child.tag] = counts.get(child.tag, 0) + 1
            parents[child] = parent
            paths[child] = f"{paths[parent]}/{local(child.tag)}[{counts[child.tag]}]"
    return parents, paths


def nearest(element, parents, names):
    while element is not None:
        if element.tag in names:
            return element
        element = parents.get(element)
    return None


def read_part(name, data):
    """Read paragraphs and text clues; report structures requiring another reader."""
    result = {"name": name, "sha256": sha(data), "paragraphs": [], "other_text": []}
    boundaries = []

    def boundary(code, address, detail):
        boundaries.append({"part": name, "address": address, "code": code, "detail": detail})

    declaration_probe = data.replace(b"\x00", b"").upper()
    if b"<!DOCTYPE" in declaration_probe or b"<!ENTITY" in declaration_probe:
        boundary("xml-declaration", "/", "DTD/entities are not supported")
        return result, boundaries
    try:
        root = ET.fromstring(data)
    except (ET.ParseError, ValueError) as error:
        boundary("xml-parse", "/", str(error))
        return result, boundaries
    parents, paths = structure(root)
    if name == "word/document.xml" and root.tag != w("document"):
        boundary("document-root", paths[root], "Unsupported Word document root/namespace")
    if name.endswith(".rels"):
        result["relationships"] = [{"address": paths[e], "attributes": attributes(e)} for e in root if local(e.tag) == "Relationship"]
    text_tags = {w("t"): "text", w("delText"): "deleted-text", w("instrText"): "instruction"}
    markers = {w(n) for n in ["commentRangeStart", "commentRangeEnd", "commentReference", "footnoteReference", "endnoteReference", "bookmarkStart", "bookmarkEnd", "fldChar", "drawing", "pict", "object", "lastRenderedPageBreak", "sym"]}
    risky = {
        "ins": "revision", "del": "revision", "moveFrom": "revision", "moveTo": "revision",
        "fldSimple": "field", "fldChar": "field", "instrText": "field", "sym": "symbol",
        "altChunk": "altChunk", "oMath": "math", "oMathPara": "math",
        "AlternateContent": "alternate-content", "lastRenderedPageBreak": "rendered-break",
        "subDoc": "external-document", "contentPart": "external-document", "ptab": "positioned-tab", "ruby": "ruby",
    }
    for element in root.iter():
        tag = local(element.tag)
        if tag in risky:
            boundary(risky[tag], paths[element], "Preserved as clues; visible interpretation requires review")
        if element.text and element.text.strip() and element.tag not in text_tags:
            result["other_text"].append({"address": paths[element], "tag": element.tag, "text": element.text})
            if element.tag.startswith("{" + W + "}") or not name.startswith(("word/", "customXml/")):
                code = "unclassified-text"
            else:
                code = "non-word-text"
            if not name.startswith("docProps/"):
                boundary(code, paths[element], "Text outside supported Word text nodes; no silent omission")
        if element.tail and element.tail.strip():
            result["other_text"].append({"address": paths[element] + "/tail()", "text": element.tail})
            boundary("unclassified-text", paths[element], "Unexpected XML tail text")
        if element.tag in text_tags and nearest(element, parents, {w("p")}) is None:
            result["other_text"].append({"address": paths[element], "tag": element.tag, "text": element.text or ""})
            boundary("unplaced-word-text", paths[element], "Word text has no paragraph")
    for number, paragraph in enumerate(root.iter(w("p")), 1):
        entry = {"index": number, "address": paths[paragraph], "attributes": attributes(paragraph), "cell": None, "container": None, "runs": [], "events": [], "logical_lines": [""]}
        if nearest(parents.get(paragraph), parents, {w("p")}) is not None:
            boundary("nested-paragraph", paths[paragraph], "Textbox/outer paragraph reading order is not screen order")
        cell = nearest(paragraph, parents, {w("tc")})
        if cell is not None:
            props = cell.find(w("tcPr"))
            entry["cell"] = {"address": paths[cell]}
            if props is not None:
                for tag in ["gridSpan", "vMerge", "hMerge"]:
                    prop = props.find(w(tag))
                    if prop is not None:
                        entry["cell"][tag] = prop.get(w("val"), "continue")
        container = nearest(paragraph, parents, {w("comment"), w("footnote"), w("endnote")})
        if container is not None:
            entry["container"] = {"address": paths[container], "kind": local(container.tag), "id": container.get(w("id")), "attributes": attributes(container)}
        for node in paragraph.iter():
            if nearest(node, parents, {w("p")}) is not paragraph:
                continue
            if node.tag == w("r"):
                properties = {}
                props = node.find(w("rPr"))
                if props is not None:
                    for prop in props:
                        properties[local(prop.tag)] = prop.get(w("val"), attributes(prop) or True)
                entry["runs"].append({"address": paths[node], "properties": properties, "text_nodes": [{"kind": text_tags[c.tag], "text": c.text or "", "address": paths[c]} for c in node.iter() if c.tag in text_tags and nearest(c, parents, {w("r")}) is node]})
            event = {"address": paths[node]}
            run = nearest(node, parents, {w("r")})
            if run is not None:
                event["run"] = paths[run]
            if node.tag in text_tags:
                event.update(kind=text_tags[node.tag], text=node.text or "", attributes=attributes(node))
                if node.tag == w("t"):
                    entry["logical_lines"][-1] += event["text"]
            elif node.tag in {w("br"), w("cr")}:
                event.update(kind="break", type=node.get(w("type"), "carriage-return" if node.tag == w("cr") else "textWrapping"), attributes=attributes(node))
                entry["logical_lines"].append("")
            elif node.tag == w("tab"):
                event.update(kind="tab", text="\t")
                entry["logical_lines"][-1] += "\t"
            elif node.tag in {w("noBreakHyphen"), w("softHyphen")}:
                event.update(kind=local(node.tag), text="‑" if node.tag == w("noBreakHyphen") else "­")
                entry["logical_lines"][-1] += event["text"]
            elif node.tag in markers:
                event.update(kind=local(node.tag), attributes=attributes(node))
                if node.get(w("id")) is not None:
                    event["id"] = node.get(w("id"))
            else:
                continue
            entry["events"].append(event)
        result["paragraphs"].append(entry)
    return result, boundaries


def inspect_docx(path):
    """Return read-only structural evidence with source and part byte hashes.

    Package XML is parsed in ZIP order. Addresses use XML sibling positions,
    not rendered pages. Unsupported content marks status partial; field/value
    association and inherited styles are never inferred by this reader.
    """
    path = Path(path).resolve(strict=True)
    if path.stat().st_size > MAX_TOTAL:
        raise ValueError("DOCX exceeds read limit")
    data = path.read_bytes()
    result = {
        "source": {"path": str(path), "size": len(data), "sha256": sha(data)},
        "status": "read", "parts": [], "inventory": [], "boundaries": [],
        "limits": ["Logical lines are explicit br/cr boundaries, not automatic screen wrapping", "Run properties are direct XML only, not inherited styles or rendered formatting", "No OCR, embedded object execution, external relationship fetch, field evaluation or revision resolution", "ZIP part order is not cross-part screen reading order; no field/value inference"],
    }
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as error:
        raise ValueError("Input is not a readable DOCX ZIP") from error
    with archive:
        entries = archive.infolist()
        names = [e.filename for e in entries]
        if len(names) != len(set(names)):
            raise ValueError("Duplicate ZIP member names are ambiguous")
        if "word/document.xml" not in names:
            raise ValueError("Missing word/document.xml")
        if len(entries) > MAX_ENTRIES or sum(e.file_size for e in entries) > MAX_TOTAL:
            raise ValueError("ZIP exceeds read limits")
        for item in entries:
            if item.file_size > MAX_PART or item.flag_bits & 1:
                raise ValueError(f"Unreadable or oversized ZIP part: {item.filename}")
            result["inventory"].append({"name": item.filename, "size": item.file_size})
            if item.is_dir():
                continue
            name = item.filename
            if name.endswith((".xml", ".rels")):
                try:
                    part, boundaries = read_part(name, archive.read(item))
                except (zipfile.BadZipFile, RuntimeError) as error:
                    raise ValueError(f"Unreadable ZIP part: {name}") from error
                if name.startswith(("word/", "customXml/")) or part.get("relationships") or part["paragraphs"] or part["other_text"] or boundaries:
                    result["parts"].append(part)
                result["boundaries"].extend(boundaries)
            elif name.startswith("word/embeddings/") or name.lower().endswith((".bin", ".html", ".htm", ".rtf")):
                result["boundaries"].append({"part": name, "address": "/", "code": "embedded-object", "detail": "Opaque object is inventoried, not interpreted or executed"})
    if result["boundaries"]:
        result["status"] = "partial"
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--docx", required=True, type=Path)
    args = parser.parse_args()
    try:
        result = inspect_docx(args.docx)
    except (OSError, ValueError, zipfile.BadZipFile) as error:
        print(json.dumps({"error": str(error)}, ensure_ascii=False))
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 2 if result["status"] == "partial" else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    raise SystemExit(main())
