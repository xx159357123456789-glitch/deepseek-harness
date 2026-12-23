import sys, os, json, subprocess, shutil, time
sys.path.insert(0, '/home/admin/NHANES/app')
from pathlib import Path
from store import connect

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

root = Path('/home/admin/NHANES')
DB = root / '.staging' / 'nhanes_s1_work.duckdb'

from catalog import load_manifest, mark_dedups
entries = load_manifest(root / 'catalog' / 'manifest_s1.txt')
entries = mark_dedups(entries)
con = connect(DB)
existing = {r[0] for r in con.execute("SELECT table_name FROM information_schema.tables").fetchall()}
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
print(f"resume: todo={len(todo)} existing={len(existing)} dedup={dedup_skipped}", flush=True)

remaining = [
    {'file': e.file_code, 'table': e.table_name,
     'xpt': str(root / 'raw' / Path(e.xpt_url.rstrip('/').split('/')[-1])),
     'htm': str(root / 'raw' / Path(e.htm_url.rstrip('/').split('/')[-1])),
     'group': e.group} for e in todo]

batch_size = 10
reports_dir = root / 'reports' / 'r2_batches'
reports_dir.mkdir(parents=True, exist_ok=True)
failures = []
bytes_total = 0
batch_no = 500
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
    mem_fail = False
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
            "from store import connect, import_file\n"
            "from pathlib import Path\n"
            "con = connect(Path(" + repr(str(DB)) + "))\n"
            "res = import_file(con, Path(" + repr(str(xpt_path)) + "), " + repr(item['table']) + ", chunk_rows=1500)\n"
            "con.close()\n"
            "import json\n"
            "print(json.dumps({'rows': res['rows'], 'peak_rss_b': res['peak_rss_b']}))\n"
        )
        proc = subprocess.Popen(
            ['/home/admin/NHANES/.venv/bin/python', '-B', '-c', worker_code],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        max_task_rss = 0
        min_mem = host_mem_available()
        while proc.poll() is None:
            total = pid_rss(os.getpid()) + pid_rss(proc.pid)
            max_task_rss = max(max_task_rss, total)
            min_mem = min(min_mem, host_mem_available())
            if total > 536870912 or min_mem < 536870912:
                proc.kill()
                mem_fail = True
                break
            time.sleep(0.5)
        stdout, stderr = proc.communicate()
        if mem_fail:
            reason = f"budget_abort: max_task_rss={max_task_rss} min_mem={min_mem}"
            failures.append({'file': item['file'], 'group': item['group'], 'reason': reason})
            receipt['files'].append({'file': item['file'], 'status': 'budget_abort'})
            receipt['failed'] += 1
            try:
                con = connect(DB)
                con.execute('DROP TABLE IF EXISTS "' + item['table'] + '"')
                con.close()
            except Exception:
                pass
            aborted = True
            break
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

print(f"SEGMENT_FINAL failures={len(failures)} bytes={bytes_total} batches={batch_no} aborted={aborted}", flush=True)
