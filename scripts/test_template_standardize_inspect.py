"""Standard-library tests for read-only DOCX structure; no research-field inference."""

import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile

SCRIPT = Path(__file__).with_name("template-standardize-inspect.py")
W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
A = "http://schemas.openxmlformats.org/drawingml/2006/main"


def load_inspector():
    spec = importlib.util.spec_from_file_location("structure_inspector", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def document(body):
    return f'<w:document xmlns:w="{W}" xmlns:a="{A}"><w:body>{body}</w:body></w:document>'


def para(text):
    return f'<w:p><w:r><w:t>{text}</w:t></w:r></w:p>'


class StructureTests(unittest.TestCase):
    def setUp(self):
        self.module = load_inspector()
        self.tmp = tempfile.TemporaryDirectory(prefix="template-inspect-")
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / "source.docx"

    def inspect(self, body, extras=None):
        with zipfile.ZipFile(self.path, "w") as archive:
            archive.writestr("word/document.xml", document(body))
            for name, text in (extras or {}).items():
                archive.writestr(name, text)
        before = self.path.read_bytes()
        result = self.module.inspect_docx(self.path)
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(result["source"]["sha256"], hashlib.sha256(before).hexdigest())
        self.assertEqual(result["source"]["path"], str(self.path.resolve()))
        return result

    def paragraphs(self, result, part="word/document.xml"):
        return next(p["paragraphs"] for p in result["parts"] if p["name"] == part)

    def test_same_line_across_runs_keeps_text_and_highlight(self):
        result = self.inspect('<w:p><w:r><w:t>疾病：</w:t></w:r><w:r><w:rPr><w:highlight w:val="green"/></w:rPr><w:t>胃</w:t></w:r><w:r><w:t>癌</w:t></w:r></w:p>')
        p = self.paragraphs(result)[0]
        self.assertEqual(p["logical_lines"], ["疾病：胃癌"])
        self.assertEqual([e["text"] for e in p["events"]], ["疾病：", "胃", "癌"])
        self.assertEqual(p["runs"][1]["properties"]["highlight"], "green")
        self.assertEqual(len(p["runs"]), 3)
        self.assertEqual(result["status"], "read")

    def test_hard_break_is_not_a_continuous_label(self):
        result = self.inspect(para("不良反应：") + '<w:p><w:r><w:rPr><w:highlight w:val="green"/></w:rPr><w:t>不良反应</w:t><w:br/><w:t>参考文献：PMID：39482180</w:t></w:r></w:p>')
        ps = self.paragraphs(result)
        self.assertEqual(ps[0]["logical_lines"], ["不良反应："])
        self.assertEqual(ps[1]["logical_lines"], ["不良反应", "参考文献：PMID：39482180"])
        self.assertEqual([e["kind"] for e in ps[1]["events"]], ["text", "break", "text"])
        self.assertEqual(ps[1]["runs"][0]["properties"]["highlight"], "green")

    def test_next_paragraph_and_empty_paragraph_are_retained(self):
        ps = self.paragraphs(self.inspect(para("疾病：") + '<w:p/>' + para("胃癌") + para("参考文献：")))
        self.assertEqual([p["logical_lines"] for p in ps], [["疾病："], [""], ["胃癌"], ["参考文献："]])
        self.assertTrue(ps[1]["address"].endswith("/p[2]"))
        self.assertTrue(ps[2]["address"].endswith("/p[3]"))

    def test_neighbor_cell_is_separate_and_merge_is_explicit(self):
        ps = self.paragraphs(self.inspect('<w:tbl><w:tr><w:tc>' + para("疾病：") + '</w:tc><w:tc><w:tcPr><w:gridSpan w:val="2"/><w:vMerge w:val="restart"/></w:tcPr>' + para("胃癌") + '</w:tc></w:tr></w:tbl>'))
        self.assertEqual([p["logical_lines"] for p in ps], [["疾病："], ["胃癌"]])
        self.assertTrue(ps[0]["cell"]["address"].endswith("/tbl[1]/tr[1]/tc[1]"))
        self.assertTrue(ps[1]["cell"]["address"].endswith("/tbl[1]/tr[1]/tc[2]"))
        self.assertEqual(ps[1]["cell"]["gridSpan"], "2")
        self.assertEqual(ps[1]["cell"]["vMerge"], "restart")

    def test_true_empty_field_has_no_invented_value(self):
        result = self.inspect(para("疾病：") + '<w:p/>' + para("参考文献："))
        self.assertEqual([p["logical_lines"] for p in self.paragraphs(result)], [["疾病："], [""], ["参考文献："]])
        self.assertNotIn("field_value", json.dumps(result))

    def test_tabs_carriage_returns_and_page_break_types(self):
        p = self.paragraphs(self.inspect('<w:p><w:r><w:t>甲</w:t><w:tab/><w:t>乙</w:t><w:cr/><w:br w:type="page"/><w:t>丙</w:t></w:r></w:p>'))[0]
        self.assertEqual(p["logical_lines"], ["甲\t乙", "", "丙"])
        self.assertEqual([e.get("type") for e in p["events"] if e["kind"] == "break"], ["carriage-return", "page"])

    def test_comments_anchors_headers_footnotes_keep_part_order(self):
        extras = {
            "word/comments.xml": f'<w:comments xmlns:w="{W}"><w:comment w:id="7" w:author="Reviewer">{para("条件不执行")}</w:comment></w:comments>',
            "word/header1.xml": f'<w:hdr xmlns:w="{W}">{para("页眉")}</w:hdr>',
            "word/footnotes.xml": f'<w:footnotes xmlns:w="{W}"><w:footnote w:id="2">{para("脚注")}</w:footnote></w:footnotes>',
        }
        result = self.inspect('<w:p><w:commentRangeStart w:id="7"/><w:r><w:t>胃癌</w:t><w:commentReference w:id="7"/><w:footnoteReference w:id="2"/></w:r><w:commentRangeEnd w:id="7"/></w:p>', extras)
        self.assertEqual([p["name"] for p in result["parts"]], ["word/document.xml", *extras])
        events = self.paragraphs(result)[0]["events"]
        self.assertEqual([e["id"] for e in events if "id" in e], ["7", "7", "2", "7"])
        self.assertEqual(self.paragraphs(result, "word/comments.xml")[0]["container"]["id"], "7")
        self.assertEqual(self.paragraphs(result, "word/header1.xml")[0]["logical_lines"], ["页眉"])

    def test_xml_entities_decode_without_losing_raw_part_hash(self):
        result = self.inspect(para("甲&amp;乙&lt;丙"))
        self.assertEqual(self.paragraphs(result)[0]["logical_lines"], ["甲&乙<丙"])
        with zipfile.ZipFile(self.path) as archive:
            digest = hashlib.sha256(archive.read("word/document.xml")).hexdigest()
        self.assertEqual(result["parts"][0]["sha256"], digest)

    def test_nested_textbox_keeps_separate_paragraph_and_reports_boundary(self):
        result = self.inspect('<w:p><w:r><w:t>外文</w:t><w:drawing><w:txbxContent>' + para("框内") + '</w:txbxContent></w:drawing></w:r></w:p>')
        self.assertEqual([p["logical_lines"] for p in self.paragraphs(result)], [["外文"], ["框内"]])
        self.assertEqual(result["status"], "partial")
        self.assertTrue(any("nested-paragraph" in b["code"] for b in result["boundaries"]))

    def test_unknown_text_revisions_fields_and_altchunk_are_not_silent(self):
        result = self.inspect('<w:p><w:del><w:r><w:delText>旧值</w:delText></w:r></w:del><w:r><w:instrText>DATE</w:instrText><w:sym w:char="F020"/><w:drawing><a:t>图中值</a:t></w:drawing></w:r></w:p><w:altChunk/>')
        self.assertEqual(result["status"], "partial")
        codes = {b["code"] for b in result["boundaries"]}
        self.assertTrue({"revision", "field", "symbol", "non-word-text", "altChunk"}.issubset(codes))
        self.assertTrue(any(e["kind"] == "deleted-text" and e["text"] == "旧值" for e in self.paragraphs(result)[0]["events"]))
        self.assertTrue(any(t["text"] == "图中值" for t in result["parts"][0]["other_text"]))

    def test_unreadable_xml_and_binary_text_are_explicit(self):
        result = self.inspect(para("正文"), {"word/header1.xml": "<bad", "word/embeddings/object.bin": "opaque"})
        self.assertEqual(result["status"], "partial")
        self.assertTrue(any(b["code"] == "xml-parse" for b in result["boundaries"]))
        self.assertTrue(any(b["code"] == "embedded-object" for b in result["boundaries"]))

    def test_dtd_is_rejected_without_entity_expansion(self):
        result = self.inspect(para("正文"), {"word/header1.xml": '<!DOCTYPE x [<!ENTITY e "secret">]><x>&e;</x>'})
        self.assertEqual(result["status"], "partial")
        self.assertTrue(any(b["code"] == "xml-declaration" for b in result["boundaries"]))
        self.assertEqual(self.module.read_part("word/header1.xml", '<!DOCTYPE x [<!ENTITY e "secret">]><x>&e;</x>'.encode("utf-16"))[1][0]["code"], "xml-declaration")

    def test_metadata_is_read_but_not_mistaken_for_unknown_body_text(self):
        result = self.inspect(para("正文"), {"docProps/core.xml": '<properties><title>原题</title></properties>'})
        self.assertEqual(result["status"], "read")
        self.assertEqual(result["parts"][1]["other_text"][0]["text"], "原题")

    def test_relationships_are_inventoried_not_followed(self):
        result = self.inspect(para("正文"), {"word/_rels/document.xml.rels": '<Relationships><Relationship Id="rId1" Target="https://invalid.example/external" TargetMode="External"/></Relationships>'})
        self.assertEqual(result["status"], "read")
        self.assertEqual(result["parts"][1]["relationships"][0]["attributes"]["TargetMode"], "External")

    def test_unknown_document_namespace_is_partial(self):
        part, boundaries = self.module.read_part("word/document.xml", b"<unknown/>")
        self.assertEqual(part["paragraphs"], [])
        self.assertEqual(boundaries[0]["code"], "document-root")

    def test_invalid_zip_and_missing_document_raise(self):
        self.path.write_bytes(b"not zip")
        with self.assertRaises(ValueError):
            self.module.inspect_docx(self.path)
        with zipfile.ZipFile(self.path, "w") as archive:
            archive.writestr("word/header1.xml", "<x/>")
        with self.assertRaises(ValueError):
            self.module.inspect_docx(self.path)

    def test_cli_isolated_and_read_only(self):
        self.inspect(para("疾病：胃癌"))
        before = self.path.read_bytes()
        run = subprocess.run([sys.executable, "-I", str(SCRIPT), "--docx", str(self.path)], cwd=SCRIPT.parent, capture_output=True, encoding="utf-8")
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(json.loads(run.stdout)["status"], "read")
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(sorted(p.name for p in self.path.parent.iterdir()), ["source.docx"])

    def test_cli_partial_and_invalid_are_nonzero(self):
        self.inspect('<w:altChunk/>')
        run = subprocess.run([sys.executable, "-I", str(SCRIPT), "--docx", str(self.path)], capture_output=True, encoding="utf-8")
        self.assertEqual(run.returncode, 2)
        self.assertEqual(json.loads(run.stdout)["status"], "partial")
        self.path.write_bytes(b"not zip")
        run = subprocess.run([sys.executable, "-I", str(SCRIPT), "--docx", str(self.path)], capture_output=True, encoding="utf-8")
        self.assertEqual(run.returncode, 1)
        self.assertIn("error", json.loads(run.stdout))


if __name__ == "__main__":
    unittest.main(verbosity=2)
