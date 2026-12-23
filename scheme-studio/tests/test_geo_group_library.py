import importlib.util
import json
import os
import sqlite3
import subprocess
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from openpyxl import load_workbook

SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'build-geo-group-library.py'


class LibraryTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.archive = self.root / 'input.zip'
        self.out = self.root / 'out'
        self.record = {'gse_id': 'GSE1', 'platforms': {'GPL1': {'technology': 'RNA-seq'}}, 'group_info': [
            {'gsm': 'GSM1', 'group**': 'A', 'group_ab**': 'X', 'organism': 'human', 'tissue': 'blood', 'platform_id': 'GPL1'},
            {'gsm': 'GSM2', 'group**': 'B', 'group_ab**': 'Y', 'organism': 'human', 'tissue': 'blood', 'platform_id': 'GPL1'}]}
        self.write_zip({'GSE1.json': json.dumps(self.record)})

    def tearDown(self):
        self.tmp.cleanup()

    def write_zip(self, entries):
        with zipfile.ZipFile(self.archive, 'w') as archive:
            for name, value in entries.items():
                archive.writestr(name, value)

    def run_cli(self, evidence=None):
        args = ['py', '-3', '-I', str(SCRIPT), '--archive', str(self.archive), '--output-dir', str(self.out)]
        if evidence is not None:
            path = self.root / 'evidence.json'
            path.write_text(json.dumps(evidence), encoding='utf-8')
            args += ['--evidence-json', str(path)]
        return subprocess.run(args, capture_output=True, text=True, encoding='utf-8', errors='replace')

    def evidence(self):
        return {'version': 1, 'reviewed': [{'gse': 'GSE1', 'species': '人', 'tissue': '血', 'seqType': 'RNA-seq', 'platformIds': ['GPL1'], 'groups': [{'label': 'A', 'sampleIds': ['GSM1']}, {'label': 'B', 'sampleIds': ['GSM2']}], 'pmid': '123', 'paperTitle': 'title', 'doi': 'doi', 'quote': 'GSE1 used', 'sourceUrl': 'https://pubmed.ncbi.nlm.nih.gov/123/', 'location': 'methods', 'checkedAt': '2026-11-30', 'matchLevel': 'design_matched', 'membersMatched': False, 'confirmedAnomalies': [], 'limitations': ['members not checked']}]}

    def test_export_and_rebuild(self):
        self.assertEqual(self.run_cli(self.evidence()).returncode, 0)
        result = self.run_cli()
        self.assertEqual(result.returncode, 0, result.stderr)
        db = sqlite3.connect(self.out / '分组证据库.sqlite')
        self.assertEqual(db.execute('select count(*) from candidates').fetchone()[0], 1)
        self.assertEqual(db.execute('select count(*) from evidence').fetchone()[0], 1)
        db.close()
        book = load_workbook(self.out / '已核文献分组.xlsx')
        self.assertEqual(len(book.sheetnames), 1)
        sheet = book.active
        self.assertEqual(sheet.max_column, 5)
        self.assertEqual(sheet['C2'].value, '123')
        self.assertIsNone(sheet['E2'].value)
        self.assertTrue(sheet['C2'].hyperlink.target.startswith('https://pubmed.ncbi.nlm.nih.gov/'))
        self.assertEqual(load_workbook(self.out / '离线待核候选.xlsx').active.max_row, 1)

    def test_bad_evidence_preserves_old_outputs(self):
        self.assertEqual(self.run_cli().returncode, 0)
        before = {p.name: p.read_bytes() for p in self.out.iterdir() if p.is_file()}
        evidence = self.evidence()
        evidence['reviewed'][0]['sourceUrl'] = 'https://pubmed.ncbi.nlm.nih.gov.evil.test/'
        self.assertNotEqual(self.run_cli(evidence).returncode, 0)
        self.assertEqual({p.name: p.read_bytes() for p in self.out.iterdir() if p.is_file()}, before)

    def test_quarantine_and_formula(self):
        self.record['group_info'][0]['group**'] = '=CMD()'
        self.write_zip({'GSE1.json': json.dumps(self.record), 'GSE2.json': '{bad'})
        result = self.run_cli()
        self.assertEqual(result.returncode, 0, result.stderr)
        db = sqlite3.connect(self.out / '分组证据库.sqlite')
        self.assertGreater(db.execute('select count(*) from issues').fetchone()[0], 0)
        db.close()
        sheet = load_workbook(self.out / '离线待核候选.xlsx').active
        self.assertEqual(sheet.max_column, 5)
        self.assertNotEqual(sheet['B2'].data_type, 'f')
        self.assertIsNone(sheet['C2'].value)
        self.assertIsNone(sheet['D2'].value)
    def test_invalid_evidence_variants(self):
        for field, value in [('pmid', '12x'), ('sourceUrl', 'https://user@frontiersin.org/'), ('platformIds', ['GPL9'])]:
            evidence = self.evidence()
            evidence['reviewed'][0][field] = value
            self.assertNotEqual(self.run_cli(evidence).returncode, 0, field)
        evidence = self.evidence()
        evidence['reviewed'][0]['groups'][1]['sampleIds'] = ['GSM1']
        self.assertNotEqual(self.run_cli(evidence).returncode, 0)
        evidence['reviewed'][0]['groups'][1]['sampleIds'] = ['GSM99']
        self.assertNotEqual(self.run_cli(evidence).returncode, 0)

    def test_archive_path_duplicate_records_and_samples(self):
        self.write_zip({'../GSE1.json': json.dumps(self.record)})
        self.assertNotEqual(self.run_cli().returncode, 0)
        duplicate = dict(self.record)
        duplicate['group_info'] = [self.record['group_info'][0], self.record['group_info'][0]]
        self.write_zip({'GSE1.json': json.dumps(self.record), 'dir/GSE1_copy.json': json.dumps(self.record), 'GSE2.json': json.dumps({**duplicate, 'gse_id': 'GSE2'})})
        self.assertEqual(self.run_cli().returncode, 0)
        db = sqlite3.connect(self.out / '分组证据库.sqlite')
        reasons = [row[0] for row in db.execute('select reason from issues')]
        db.close()
        self.assertIn('duplicate-gse', reasons)
        self.assertIn('duplicate-gsm', reasons)

    def test_conflict_and_partition_differences(self):
        self.record['platforms']['GPL1']['technology'] = 'array'
        self.record['group_info'][0]['description'] = 'RNA-seq 人工审核'
        self.record['group_info'].append({'gsm': 'GSM3', 'group**': 'A', 'group_ab**': 'Y'})
        self.write_zip({'GSE1.json': json.dumps(self.record)})
        self.assertEqual(self.run_cli().returncode, 0)
        db = sqlite3.connect(self.out / '分组证据库.sqlite')
        self.assertEqual(db.execute('select count(*) from candidates').fetchone()[0], 2)
        reasons = [row[0] for row in db.execute('select reason from issues')]
        db.close()
        self.assertIn('manual-review-or-conflict', reasons)
        self.assertIn('rna-seq-array-conflict', reasons)

    def test_multiple_evidence_idempotent(self):
        evidence = self.evidence()
        second = dict(evidence['reviewed'][0], pmid='456')
        evidence['reviewed'].append(second)
        self.assertEqual(self.run_cli(evidence).returncode, 0)
        self.assertEqual(self.run_cli(evidence).returncode, 0)
        db = sqlite3.connect(self.out / '分组证据库.sqlite')
        self.assertEqual(db.execute('select count(*) from evidence').fetchone()[0], 2)
        db.close()
        sheet = load_workbook(self.out / '已核文献分组.xlsx').active
        self.assertEqual(sheet.max_row, 2)
        self.assertEqual(set(sheet['C2'].value.split('\n')), {'123', '456'})
        self.assertIn('GSE1 used', sheet['D2'].value)
        self.assertIn('123', sheet['D2'].value)
        self.assertIn('456', sheet['D2'].value)
        self.assertEqual(sheet['C2'].hyperlink.target, 'https://pubmed.ncbi.nlm.nih.gov/' + sheet['C2'].value.split('\n')[0] + '/')

    def test_same_counts_different_members_and_aliases(self):
        self.record['group_info'] = [
            {'gsm': 'GSM1', 'group**': 'A', 'group_ab**': 'X'},
            {'gsm': 'GSM2', 'group**': 'A', 'group_ab**': 'Y'},
            {'gsm': 'GSM3', 'group**': 'B', 'group_ab**': 'X'},
            {'gsm': 'GSM4', 'group**': 'B', 'group_ab**': 'Y'}]
        self.write_zip({'GSE1.json': json.dumps(self.record)})
        self.assertEqual(self.run_cli().returncode, 0)
        db = sqlite3.connect(self.out / '分组证据库.sqlite')
        rows = db.execute('select groups_json from candidates').fetchall()
        db.close()
        self.assertEqual(len(rows), 2)
        self.assertEqual([len(group['sampleIds']) for group in json.loads(rows[0][0])], [2, 2])
        self.assertEqual([len(group['sampleIds']) for group in json.loads(rows[1][0])], [2, 2])

    def test_reviewed_different_partition_leaves_original_pending(self):
        self.record['group_info'].extend([
            {'gsm': 'GSM3', 'group**': 'A', 'group_ab**': 'X', 'platform_id': 'GPL1'},
            {'gsm': 'GSM4', 'group**': 'B', 'group_ab**': 'Y', 'platform_id': 'GPL1'}])
        self.write_zip({'GSE1.json': json.dumps(self.record)})
        evidence = self.evidence()
        evidence['reviewed'][0]['groups'][0]['sampleIds'] = ['GSM1', 'GSM2']
        evidence['reviewed'][0]['groups'][1]['sampleIds'] = ['GSM3', 'GSM4']
        self.assertEqual(self.run_cli(evidence).returncode, 0)
        pending = load_workbook(self.out / '离线待核候选.xlsx').active
        report = json.loads((self.out / '报告.json').read_text(encoding='utf-8'))
        self.assertEqual(pending.max_row - 1, 1)
        self.assertEqual(report['pending'], pending.max_row - 1)
        self.assertEqual(load_workbook(self.out / '已核文献分组.xlsx').active.max_row, 2)
        db = sqlite3.connect(self.out / '分组证据库.sqlite')
        self.assertEqual(db.execute('select count(*) from candidates').fetchone()[0], 1)
        db.close()

    def test_direction_only_preserved_not_exported(self):
        evidence = self.evidence()
        evidence['reviewed'][0]['matchLevel'] = 'direction_only'
        self.assertEqual(self.run_cli(evidence).returncode, 0)
        self.assertEqual(self.run_cli().returncode, 0)
        db = sqlite3.connect(self.out / '分组证据库.sqlite')
        self.assertEqual(db.execute('select count(*) from evidence').fetchone()[0], 1)
        db.close()
        self.assertEqual(load_workbook(self.out / '已核文献分组.xlsx').active.max_row, 1)
        self.assertEqual(load_workbook(self.out / '离线待核候选.xlsx').active.max_row, 2)

    def test_atomic_rollback_when_replacement_fails(self):
        self.assertEqual(self.run_cli(self.evidence()).returncode, 0)
        before = {p.name: p.read_bytes() for p in self.out.iterdir() if p.is_file()}
        self.record['group_info'][0]['title'] = 'changed'
        self.write_zip({'GSE1.json': json.dumps(self.record)})
        spec = importlib.util.spec_from_file_location('geo_builder', SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        original = os.replace
        failed = False
        def fail_second(src, dst):
            nonlocal failed
            if not failed and Path(dst).name == '已核文献分组.xlsx':
                failed = True
                raise OSError('synthetic failure')
            return original(src, dst)
        with patch.object(module.os, 'replace', side_effect=fail_second):
            with self.assertRaises(OSError):
                module.build(self.archive, self.out, None)
        after = {p.name: p.read_bytes() for p in self.out.iterdir() if p.is_file()}
        self.assertTrue(failed)
        self.assertEqual(after, before)

    def test_invalid_archive_does_not_replace_any_output(self):
        self.assertEqual(self.run_cli(self.evidence()).returncode, 0)
        before = {p.name: p.read_bytes() for p in self.out.iterdir() if p.is_file()}
        self.write_zip({'../GSE1.json': json.dumps(self.record)})
        self.assertNotEqual(self.run_cli().returncode, 0)
        self.assertEqual({p.name: p.read_bytes() for p in self.out.iterdir() if p.is_file()}, before)

    def test_single_group_and_duplicate_member_path(self):
        self.record['group_info'][1]['group**'] = 'A'
        self.record['group_info'][1]['group_ab**'] = 'X'
        self.write_zip({'GSE1.json': json.dumps(self.record)})
        self.assertEqual(self.run_cli().returncode, 0)
        db = sqlite3.connect(self.out / '分组证据库.sqlite')
        self.assertEqual(db.execute('select count(*) from candidates').fetchone()[0], 1)
        self.assertIn('insufficient-groups', [r[0] for r in db.execute('select reason from issues')])
        db.close()
        self.assertEqual(load_workbook(self.out / '离线待核候选.xlsx').active.max_row, 1)
        with zipfile.ZipFile(self.archive, 'w') as archive:
            archive.writestr('GSE1.json', json.dumps(self.record))
            archive.writestr('GSE1.json', json.dumps(self.record))
        self.assertNotEqual(self.run_cli().returncode, 0)

    def test_report_and_formula_text(self):
        evidence = self.evidence()
        evidence['reviewed'][0]['quote'] = '=GSE1+1'
        evidence['reviewed'][0]['confirmedAnomalies'] = ['=1+1']
        self.assertEqual(self.run_cli(evidence).returncode, 0)
        sheet = load_workbook(self.out / '已核文献分组.xlsx').active
        self.assertEqual(sheet['E2'].value, '=1+1')
        self.assertEqual(sheet['E2'].data_type, 's')
        self.assertEqual(sheet['D2'].data_type, 's')
        report = json.loads((self.out / '报告.json').read_text(encoding='utf-8'))
        self.assertEqual((report['gse'], report['gsm'], report['original_options'], report['deduplicated_candidates']), (1, 2, 2, 1))
        self.assertEqual((report['reviewed_gse'], report['reviewed_options'], report['pending']), (1, 1, 0))
        self.assertEqual(report['candidate_alias_fallbacks'], 0)

    def large_partition(self, short_alias=True):
        samples = []
        for i in range(509):
            for j in range(5 if i < 152 else 4):
                samples.append({'gsm': f'GSM{len(samples) + 1}', 'group**': f'长组名{i:03d}' + '长' * 85, 'group_ab**': f'SEP{i:03d}' if short_alias else f'长代号{i:03d}' + '代' * 85})
        return {'gse_id': 'GSE224127', 'platforms': {}, 'group_info': samples}

    def test_long_candidate_uses_complete_short_alias(self):
        record = self.large_partition()
        self.assertEqual(len(record['group_info']), 2188)
        self.write_zip({'GSE224127.json': json.dumps(record, ensure_ascii=False)})
        result = self.run_cli()
        self.assertEqual(result.returncode, 0, result.stderr)
        sheet = load_workbook(self.out / '离线待核候选.xlsx').active
        self.assertEqual(sheet.max_row, 2)
        description = sheet['B2'].value
        self.assertLessEqual(len(description), 32767)
        for i in range(509):
            self.assertIn(f'SEP{i:03d} {5 if i < 152 else 4}条', description)
        db = sqlite3.connect(self.out / '分组证据库.sqlite')
        rows = db.execute('select groups_json, aliases_json from candidates').fetchall()
        db.close()
        self.assertEqual(len(rows), 1)
        original, aliases = map(json.loads, rows[0])
        self.assertEqual(len(original), 509)
        self.assertEqual(len(aliases), 2)
        self.assertEqual(aliases[0]['groups'], original)
        self.assertEqual(sum(len(g['sampleIds']) for g in original), 2188)
        self.assertEqual(sum(len(g['sampleIds']) for g in aliases[1]['groups']), 2188)
        self.assertTrue(original[0]['label'].startswith('长组名'))
        self.assertEqual(aliases[1]['groups'][0]['label'], 'SEP000')
        report = json.loads((self.out / '报告.json').read_text(encoding='utf-8'))
        self.assertEqual(report['candidate_alias_fallbacks'], 1)

    def test_all_aliases_too_long_preserves_all_outputs(self):
        self.assertEqual(self.run_cli().returncode, 0)
        before = {p.name: p.read_bytes() for p in self.out.iterdir() if p.is_file()}
        self.write_zip({'GSE224127.json': json.dumps(self.large_partition(False), ensure_ascii=False)})
        result = self.run_cli()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('all candidate aliases exceed Excel cell limit', result.stderr)
        self.assertEqual({p.name: p.read_bytes() for p in self.out.iterdir() if p.is_file()}, before)

    def test_candidate_uses_source_sequencing_type_then_fallback(self):
        self.record['group_info'][0]['sequencing_type'] = 'RNA-seq'
        self.record['group_info'][0]['library_strategy'] = 'not-preferred'
        self.record['group_info'][1]['sequencing_type'] = ''
        self.record['group_info'][1]['library_strategy'] = 'fallback-seq'
        self.write_zip({'GSE1.json': json.dumps(self.record)})
        self.assertEqual(self.run_cli().returncode, 0)
        sheet = load_workbook(self.out / '离线待核候选.xlsx').active
        self.assertIn('RNA-seq', sheet['B2'].value)
        self.assertIn('fallback-seq', sheet['B2'].value)
        self.assertNotIn('not-preferred', sheet['B2'].value)
        self.assertIsNone(sheet['C2'].value)
        self.assertIsNone(sheet['D2'].value)
        self.assertEqual(sheet.row_dimensions[1].height, 32)
        self.assertEqual(sheet.row_dimensions[2].height, 45)

    def test_reviewed_row_height_tracks_text_and_is_capped(self):
        evidence = self.evidence()
        evidence['reviewed'][0]['quote'] = 'GSE1 ' + ('长文字' * 300)
        self.assertEqual(self.run_cli(evidence).returncode, 0)
        sheet = load_workbook(self.out / '已核文献分组.xlsx').active
        self.assertGreater(sheet.row_dimensions[2].height, 45)
        self.assertLessEqual(sheet.row_dimensions[2].height, 409)
        evidence['reviewed'][0]['quote'] = 'GSE1 ' + ('长文字' * 3000)
        self.assertEqual(self.run_cli(evidence).returncode, 0)
        sheet = load_workbook(self.out / '已核文献分组.xlsx').active
        self.assertEqual(sheet.row_dimensions[2].height, 409)

    def test_overlong_excel_value_does_not_replace_outputs(self):
        self.assertEqual(self.run_cli().returncode, 0)
        before = {p.name: p.read_bytes() for p in self.out.iterdir() if p.is_file()}
        evidence = self.evidence()
        evidence['reviewed'][0]['quote'] = 'GSE1 ' + 'x' * 32767
        self.assertNotEqual(self.run_cli(evidence).returncode, 0)
        self.assertEqual({p.name: p.read_bytes() for p in self.out.iterdir() if p.is_file()}, before)

    def test_plos_domain_and_publisher_spoofing(self):
        evidence = self.evidence()
        evidence['reviewed'][0]['sourceUrl'] = 'https://journals.plos.org/plospathogens/article?id=10.1371/journal.ppat.1006844'
        self.assertEqual(self.run_cli(evidence).returncode, 0)
        evidence['reviewed'][0]['sourceUrl'] = 'https://journals.plos.org.attacker.example/article'
        self.assertNotEqual(self.run_cli(evidence).returncode, 0)

    def test_platform_technique_string_and_array_conflict(self):
        for technique in ('array', ['array', '人工审核']):
            self.record['platforms']['GPL1'] = {'sequencing_technique': technique}
            self.record['group_info'][0]['description'] = 'RNA-seq'
            self.write_zip({'GSE1.json': json.dumps(self.record)})
            self.assertEqual(self.run_cli().returncode, 0)
            db = sqlite3.connect(self.out / '分组证据库.sqlite')
            reasons = [r[0] for r in db.execute('select reason from issues')]
            db.close()
            self.assertIn('rna-seq-array-conflict', reasons)
            if isinstance(technique, list):
                self.assertIn('manual-review-or-conflict', reasons)
            sheet = load_workbook(self.out / '离线待核候选.xlsx').active
            self.assertIsNone(sheet['E2'].value)

    def test_archive_size_limit(self):
        with zipfile.ZipFile(self.archive, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr('large.json', b' ' * (32 * 1024 * 1024 + 1))
        self.assertNotEqual(self.run_cli().returncode, 0)
        self.assertFalse((self.out / '分组证据库.sqlite').exists())

    def test_invalid_identifiers_and_filename_are_quarantined(self):
        invalid_gse = {**self.record, 'gse_id': 'wrong'}
        invalid_gsm = {**self.record, 'gse_id': 'GSE3', 'group_info': [{'gsm': 'bad'}]}
        mismatch = {**self.record, 'gse_id': 'GSE4'}
        self.write_zip({'GSE1.json': json.dumps(self.record), 'GSE2.json': json.dumps(invalid_gse), 'GSE3.json': json.dumps(invalid_gsm), 'GSE5.json': json.dumps(mismatch)})
        self.assertEqual(self.run_cli().returncode, 0)
        db = sqlite3.connect(self.out / '分组证据库.sqlite')
        self.assertEqual({r[0] for r in db.execute('select reason from issues')}, {'invalid-gse', 'invalid-gsm', 'filename-mismatch'})
        self.assertEqual(db.execute('select count(*) from datasets').fetchone()[0], 1)
        db.close()

    def test_source_output_collision(self):
        self.out.mkdir()
        collision = self.out / '报告.json'
        collision.write_bytes(self.archive.read_bytes())
        self.archive = collision
        self.assertNotEqual(self.run_cli().returncode, 0)
        self.assertTrue(zipfile.is_zipfile(collision))


if __name__ == '__main__':
    unittest.main()
