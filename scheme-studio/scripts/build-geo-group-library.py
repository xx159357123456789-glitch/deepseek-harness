import argparse
import hashlib
import json
import math
import os
import re
import shutil
import sqlite3
import tempfile
import zipfile
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit

from openpyxl import Workbook
from openpyxl.styles import Alignment
from openpyxl.utils import get_column_letter

NAMES = ['分组证据库.sqlite', '已核文献分组.xlsx', '离线待核候选.xlsx', '报告.json']
HEADERS = ['数据集GSE号', '分组', '文献依据（PMID号）', '文献原文', '补充备注']
DOMAINS = ['pubmed.ncbi.nlm.nih.gov', 'pmc.ncbi.nlm.nih.gov', 'frontiersin.org', 'wiley.com', 'springer.com', 'nature.com', 'elsevier.com', 'sciencedirect.com', 'tandfonline.com', 'dovepress.com', 'oup.com', 'academic.oup.com', 'journals.plos.org']


def file_sha256(path):
    digest = hashlib.sha256()
    with path.open('rb') as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def canonical(groups):
    return hashlib.sha256(json.dumps(sorted(sorted(g['sampleIds']) for g in groups), separators=(',', ':')).encode()).hexdigest()


def validate_groups(groups, samples):
    if not isinstance(groups, list) or len(groups) < 2:
        raise ValueError('groups must contain at least two groups')
    seen = set()
    for group in groups:
        ids = group.get('sampleIds')
        if not isinstance(group.get('label'), str) or not group['label'].strip() or not isinstance(ids, list) or not ids:
            raise ValueError('invalid group')
        for gsm in ids:
            if not isinstance(gsm, str) or gsm not in samples or gsm in seen:
                raise ValueError('invalid or duplicate evidence member')
            seen.add(gsm)


def validate_evidence(item, records):
    if not isinstance(item, dict) or item.get('gse') not in records:
        raise ValueError('unknown evidence GSE')
    record = records[item['gse']]
    validate_groups(item.get('groups'), {s['gsm'] for s in record['group_info']})
    pmid = item.get('pmid')
    if not isinstance(pmid, str) or not re.fullmatch(r'[0-9]+', pmid):
        raise ValueError('invalid PMID')
    quote = item.get('quote')
    if not isinstance(quote, str) or not re.search(r'(?<![A-Za-z0-9])' + re.escape(item['gse']) + r'(?![A-Za-z0-9])', quote, re.I):
        raise ValueError('quote does not identify GSE')
    url = urlsplit(item.get('sourceUrl', ''))
    host = (url.hostname or '').lower()
    if url.scheme != 'https' or url.username is not None or url.password is not None or not any(host == d or host.endswith('.' + d) for d in DOMAINS):
        raise ValueError('invalid evidence URL')
    platforms = set(record.get('platforms', {})) | {s.get('platform_id') for s in record['group_info']}
    ids = item.get('platformIds')
    if not isinstance(ids, list) or not ids or any(not isinstance(p, str) or p not in platforms for p in ids):
        raise ValueError('invalid platform')
    if item.get('matchLevel') not in ('direction_only', 'design_matched', 'members_matched'):
        raise ValueError('invalid match level')
    for key in ('species', 'tissue', 'seqType', 'paperTitle', 'doi', 'location', 'checkedAt'):
        if not isinstance(item.get(key), str):
            raise ValueError('invalid ' + key)
    if not isinstance(item.get('membersMatched'), bool) or any(not isinstance(item.get(k), list) or any(not isinstance(x, str) for x in item[k]) for k in ('confirmedAnomalies', 'limitations')):
        raise ValueError('invalid review fields')
    if item['matchLevel'] == 'members_matched' and not item['membersMatched']:
        raise ValueError('members_matched requires member confirmation')


def safe_cell(cell, value):
    if value is not None and len(str(value)) > 32767:
        raise ValueError('Excel cell exceeds 32767 characters')
    cell.value = str(value) if value is not None else None
    if cell.value is not None:
        cell.data_type = 's'
    cell.alignment = Alignment(wrap_text=True, vertical='top')


def workbook(path, title, rows, reviewed=False):
    book = Workbook()
    sheet = book.active
    sheet.title = title
    sheet.append(HEADERS)
    sheet.row_dimensions[1].height = 32
    sheet.freeze_panes = 'A2'
    widths = [20, 70, 24, 90, 50]
    for row in rows:
        sheet.append([None] * 5)
        for cell, value in zip(sheet[sheet.max_row], row):
            safe_cell(cell, value)
        if reviewed:
            sheet.cell(sheet.max_row, 3).hyperlink = 'https://pubmed.ncbi.nlm.nih.gov/' + row[2].split('\n')[0] + '/'
            lines = max(sum(max(1, math.ceil(sum(2 if ord(char) > 127 else 1 for char in line) / (width - 2))) for line in str(value or '').split('\n')) for value, width in zip(row, widths))
            sheet.row_dimensions[sheet.max_row].height = min(409, max(45, lines * 15))
        else:
            sheet.row_dimensions[sheet.max_row].height = 45
    sheet.auto_filter.ref = sheet.dimensions
    for i, width in enumerate(widths, 1):
        sheet.column_dimensions[get_column_letter(i)].width = width
    book.save(path)


def text_values(samples, key):
    values = sorted({s[key].strip() for s in samples if isinstance(s.get(key), str) and s[key].strip()})
    return ' / '.join(values)


def summary(gse, species, tissue, groups, seq, platforms):
    counts = '；'.join(str(g['label']) + ' ' + str(len(g['sampleIds'])) + '条' for g in groups)
    return f'{gse}（{species}，{tissue}，{counts}，{seq}，{platforms}）'


def archive_records(path):
    records, issues = {}, []
    with zipfile.ZipFile(path) as archive:
        infos = archive.infolist()
        seen = set()
        total = 0
        for info in infos:
            name = info.filename
            p = PurePosixPath(name.replace('\\', '/'))
            normalized = str(p).casefold()
            if normalized in seen or p.is_absolute() or '..' in p.parts or re.match(r'^[A-Za-z]:', name) or '\x00' in name:
                raise ValueError('unsafe or duplicate archive member: ' + name)
            seen.add(normalized)
            total += info.file_size
            if info.file_size > 32 * 1024 * 1024 or total > 1024 * 1024 * 1024:
                raise ValueError('archive size limit exceeded')
            if info.is_dir() or not name.lower().endswith('.json'):
                continue
            try:
                raw = json.loads(archive.read(info))
                gse = raw['gse_id']
                if not isinstance(gse, str) or not re.fullmatch(r'GSE\d+', gse):
                    raise ValueError('invalid-gse')
                if not re.match(r'^' + re.escape(gse) + r'(?:_|\.)', p.name):
                    raise ValueError('filename-mismatch')
                if gse in records:
                    raise ValueError('duplicate-gse')
                samples = raw['group_info']
                if not isinstance(samples, list):
                    raise ValueError('invalid-group-info')
                sample_ids = set()
                for s in samples:
                    gsm = s['gsm']
                    if not isinstance(gsm, str) or not re.fullmatch(r'GSM\d+', gsm):
                        raise ValueError('invalid-gsm')
                    if gsm in sample_ids:
                        raise ValueError('duplicate-gsm')
                    sample_ids.add(gsm)
                records[gse] = (raw, name)
            except (ValueError, TypeError, KeyError, UnicodeError, json.JSONDecodeError) as exc:
                issues.append((name, str(exc)))
    return records, issues


def build(archive, out, evidence_path):
    targets = [out / n for n in NAMES]
    inputs = [archive] + ([evidence_path] if evidence_path else [])
    for source in inputs:
        if any(source.resolve() == target.resolve() or (target.exists() and os.path.samefile(source, target)) for target in targets):
            raise ValueError('input and output collide')
    records_with_names, issues = archive_records(archive)
    records = {g: pair[0] for g, pair in records_with_names.items()}
    incoming = []
    if evidence_path:
        obj = json.loads(evidence_path.read_text(encoding='utf-8'))
        if not isinstance(obj, dict) or obj.get('version') != 1 or not isinstance(obj.get('reviewed'), list):
            raise ValueError('invalid evidence JSON')
        incoming = obj['reviewed']
    old = []
    if targets[0].exists():
        db = sqlite3.connect(targets[0].resolve().as_uri() + '?mode=ro', uri=True)
        try:
            old = [json.loads(row[0]) for row in db.execute('select record from evidence')]
        finally:
            db.close()
    for item in old + incoming:
        validate_evidence(item, records)
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out, prefix='.geo-build-') as temp:
        temp = Path(temp)
        db = sqlite3.connect(temp / NAMES[0])
        db.executescript('CREATE TABLE sources (member TEXT, gse TEXT, record TEXT); CREATE TABLE datasets (gse TEXT PRIMARY KEY, sample_count INTEGER); CREATE TABLE candidates (gse TEXT, partition_hash TEXT, groups_json TEXT, aliases_json TEXT, reasons_json TEXT, PRIMARY KEY(gse, partition_hash)); CREATE TABLE evidence (gse TEXT, partition_hash TEXT, record TEXT, PRIMARY KEY(gse, partition_hash, record)); CREATE TABLE issues (source TEXT, reason TEXT);')
        candidates = {}
        original_options = 0
        sample_count = 0
        for gse, (raw, member) in records_with_names.items():
            samples = raw['group_info']
            sample_count += len(samples)
            db.execute('insert into sources values (?,?,?)', (member, gse, json.dumps(raw, ensure_ascii=False)))
            db.execute('insert into datasets values (?,?)', (gse, len(samples)))
            for key in ('group**', 'group_ab**'):
                partition = {}
                for s in samples:
                    value = s.get(key)
                    if isinstance(value, str) and value.strip():
                        partition.setdefault(value.strip(), []).append(s['gsm'])
                if not partition:
                    continue
                original_options += 1
                groups = [{'label': label, 'sampleIds': ids} for label, ids in partition.items()]
                digest = canonical(groups)
                candidate = candidates.setdefault((gse, digest), {'groups': groups, 'aliases': [], 'reasons': []})
                candidate['aliases'].append({'field': key, 'groups': groups})
                if len(groups) < 2:
                    candidate['reasons'].append('insufficient-groups')
                content = json.dumps(raw, ensure_ascii=False).lower()
                if any(x in content for x in ('人工审核', '不确定', '冲突', 'uncertain', 'conflict')):
                    candidate['reasons'].append('manual-review-or-conflict')
                platforms_text = json.dumps(raw.get('platforms', {}), ensure_ascii=False).lower()
                samples_text = json.dumps(samples, ensure_ascii=False).lower()
                if 'array' in platforms_text and ('rna-seq' in samples_text or 'rna seq' in samples_text):
                    candidate['reasons'].append('rna-seq-array-conflict')
        for (gse, digest), candidate in candidates.items():
            db.execute('insert into candidates values (?,?,?,?,?)', (gse, digest, json.dumps(candidate['groups'], ensure_ascii=False), json.dumps(candidate['aliases'], ensure_ascii=False), json.dumps(sorted(set(candidate['reasons'])), ensure_ascii=False)))
            for reason in sorted(set(candidate['reasons'])):
                db.execute('insert into issues values (?,?)', (gse + ':' + digest, reason))
        for source, reason in issues:
            db.execute('insert into issues values (?,?)', (source, reason))
        all_evidence = {}
        for item in old + incoming:
            digest = canonical(item['groups'])
            record = json.dumps(item, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
            all_evidence[(item['gse'], digest, record)] = item
        for (gse, digest, record), item in all_evidence.items():
            db.execute('insert into evidence values (?,?,?)', (gse, digest, record))
        db.commit()
        db.close()
        reviewed_partitions = {(gse, digest) for (gse, digest, record), item in all_evidence.items() if item['matchLevel'] in ('design_matched', 'members_matched')}
        candidate_rows = []
        alias_fallbacks = 0
        for (gse, digest), candidate in candidates.items():
            if len(candidate['groups']) < 2 or (gse, digest) in reviewed_partitions:
                continue
            raw = records[gse]
            samples = raw['group_info']
            sequencing = []
            for sample in samples:
                preferred = sample.get('sequencing_type')
                fallback = sample.get('library_strategy')
                value = preferred if isinstance(preferred, str) and preferred.strip() else fallback
                if isinstance(value, str) and value.strip():
                    sequencing.append(value.strip())
            species = text_values(samples, 'organism')
            tissue = text_values(samples, 'tissue') or text_values(samples, 'source_name')
            seq = ' / '.join(sorted(set(sequencing)))
            platforms = text_values(samples, 'platform_id')
            description = summary(gse, species, tissue, candidate['groups'], seq, platforms)
            if len(description) > 32767:
                alternatives = [summary(gse, species, tissue, alias['groups'], seq, platforms) for alias in candidate['aliases']]
                description = min(alternatives, key=len)
                if len(description) > 32767:
                    raise ValueError('all candidate aliases exceed Excel cell limit: ' + gse)
                alias_fallbacks += 1
            candidate_rows.append([gse, description, None, None, None])
        reviewed_groups = {}
        for (gse, digest, record), item in sorted(all_evidence.items()):
            if item['matchLevel'] in ('design_matched', 'members_matched'):
                reviewed_groups.setdefault((gse, digest), []).append(item)
        reviewed_rows = []
        for (gse, digest), items in sorted(reviewed_groups.items()):
            first = items[0]
            pmids = list(dict.fromkeys(item['pmid'] for item in items))
            quotations = ['\n'.join([item['pmid'], item['quote'], item['location'], item['sourceUrl']]) for item in items]
            anomalies = list(dict.fromkeys(anomaly for item in items for anomaly in item['confirmedAnomalies']))
            species, tissue, seq = (' / '.join(dict.fromkeys(item[key] for item in items if item[key])) for key in ('species', 'tissue', 'seqType'))
            platforms = ' / '.join(dict.fromkeys(platform for item in items for platform in item['platformIds']))
            reviewed_rows.append([gse, summary(gse, species, tissue, first['groups'], seq, platforms), '\n'.join(pmids), '\n\n'.join(quotations), '\n'.join(anomalies) or None])
        reviewed_gse = {gse for gse, digest in reviewed_groups}
        reviewed_partitions = set(reviewed_groups)
        workbook(temp / NAMES[1], '已核文献分组', reviewed_rows, True)
        workbook(temp / NAMES[2], '离线待核候选', candidate_rows)
        report = {'gse': len(records), 'gsm': sample_count, 'original_options': original_options, 'deduplicated_candidates': len(candidates), 'candidate_alias_fallbacks': alias_fallbacks, 'quarantined': len(issues), 'insufficient_groups': sum(len(c['groups']) < 2 for c in candidates.values()), 'reviewed_gse': len(reviewed_gse), 'reviewed_options': len(reviewed_partitions), 'pending': sum(1 for k, c in candidates.items() if len(c['groups']) >= 2 and k not in reviewed_partitions), 'archive_sha256': file_sha256(archive), 'outputs': {name: {'path': str(out / name), 'sha256': file_sha256(temp / name)} for name in NAMES[:3]}}
        (temp / NAMES[3]).write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        backups = temp / 'backups'
        backups.mkdir()
        replaced = []
        try:
            for target in targets:
                if target.exists():
                    shutil.copy2(target, backups / target.name)
                os.replace(temp / target.name, target)
                replaced.append(target)
        except Exception:
            for target in reversed(replaced):
                backup = backups / target.name
                if backup.exists():
                    os.replace(backup, target)
                else:
                    target.unlink()
            raise


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--archive', required=True, type=Path)
    parser.add_argument('--output-dir', required=True, type=Path)
    parser.add_argument('--evidence-json', type=Path)
    args = parser.parse_args()
    build(args.archive, args.output_dir, args.evidence_json)


if __name__ == '__main__':
    main()
