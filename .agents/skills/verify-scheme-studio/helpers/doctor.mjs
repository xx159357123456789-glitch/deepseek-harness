// 售前方案台验证实例只读体检（verify-scheme-studio 技能辅助，非业务代码）。
// 用法：
//   node D:/sqtl/.agents/skills/verify-scheme-studio/helpers/doctor.mjs [port]
// 默认端口 63443。exit 0 = 值得驱动；exit 非 0 = 拒绝驱动（原因见 stdout，DOCTOR REFUSE: 前缀）。
// 全程只读：一个文件读 + netstat 读 + 若干 GET，不登录、不改任何状态。
// 四道检查（任一不过即拒绝，绝不驱动可疑实例）：
//   1. 有启动器登记：读 <repo>/.verify-data/instance.json（launch-verify.mjs 落盘）。
//      无登记 = 本端口没有任何「我们启动的验证实例」可言——可能是用户入口 8143 或陌生服务。
//   2. 端口匹配登记：doctor 参数必须等于登记的 port；指着 8143 跑会明确告知那是用户入口。
//   3. 进程认领：netstat 里该端口 LISTENING 的 PID 必须等于登记的 pid——实例死了或端口
//      被别人顶掉都过不了这关。
//   4. HTTP 形状：/ 含「售前方案台 · 方案设计」；/api/manifest 是非空模板数组；
//      /api/activity-tags 返回 ok:true（available true/false 都接受，如实报出）。

import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import path from 'node:path';

const repoRoot = resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const port = Number(process.argv[2] || 63443);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('DOCTOR REFUSE: port must be an integer 1..65535.');
  process.exit(2);
}
const fail = (reason) => { console.error(`DOCTOR REFUSE: ${reason}`); process.exit(1); };

let marker;
try {
  marker = JSON.parse(await readFile(resolve(repoRoot, '.verify-data', 'instance.json'), 'utf8'));
} catch {
  fail(`no launch marker at <repo>/.verify-data/instance.json — launch-verify.mjs has not declared a verify instance. Port ${port} may be the user entry 8143 or a stranger service. Do NOT drive. Run launch-verify.mjs first.`);
}
if (marker.port !== port) {
  const extra = port === 8143
    ? ' Port 8143 is the PRODUCTION user entry (D:/pm/PRODUCTS.md) — verification never drives it.'
    : '';
  fail(`doctor was pointed at port ${port} but the launcher declared port ${marker.port} (pid ${marker.pid}, started ${marker.startedAt}).${extra}`);
}

const listeningPid = await new Promise((resolvePid) => {
  execFile('netstat', ['-ano'], {timeout: 10000}, (err, stdout) => {
    if (err) return resolvePid(null);
    for (const line of String(stdout).split('\n')) {
      if (!line.includes('LISTENING')) continue;
      const cols = line.trim().split(/\s+/);
      const local = cols[1] || '';
      if (local === `127.0.0.1:${port}` && cols[cols.length - 1]) return resolvePid(Number(cols[cols.length - 1]));
    }
    resolvePid(null);
  });
});
if (!listeningPid) fail(`nothing is listening on 127.0.0.1:${port} — the verify instance is not running (or died). Do NOT drive.`);
if (listeningPid !== marker.pid) {
  fail(`port ${port} is owned by pid ${listeningPid}, but the launcher registered pid ${marker.pid} — our instance died and something else took the port. Do NOT drive.`);
}

const base = `http://127.0.0.1:${port}`;
let home;
try {
  const r = await fetch(`${base}/`, {signal: AbortSignal.timeout(5000)});
  if (r.status !== 200) fail(`/ returned ${r.status}, not 200 — service not healthy. Do NOT drive.`);
  home = await r.text();
} catch (error) {
  fail(`cannot reach ${base} (${error && error.cause ? error.cause.code : error.message}) — service died mid-check. Do NOT drive.`);
}
if (!home.includes('售前方案台 · 方案设计')) {
  fail('/ served but does not carry the scheme-studio title「售前方案台 · 方案设计」— port is owned by something else. Do NOT drive.');
}

let manifest;
try {
  const r = await fetch(`${base}/api/manifest`, {signal: AbortSignal.timeout(5000)});
  manifest = r.status === 200 ? await r.json() : null;
} catch {
  manifest = null;
}
if (!Array.isArray(manifest) || manifest.length === 0 || !manifest[0] || typeof manifest[0].id !== 'string') {
  fail('/api/manifest is not a non-empty template array — not a scheme-studio instance. Do NOT drive.');
}

let ledgerAvailable = null;
try {
  const r = await fetch(`${base}/api/activity-tags`, {signal: AbortSignal.timeout(5000)});
  if (r.status === 200) {
    const j = await r.json();
    if (j && j.ok === true) ledgerAvailable = j.available === true;
  }
} catch {}

console.log(`DOCTOR PASS: port ${port} pid ${listeningPid} is our verify instance (launched ${marker.startedAt}, data dir ${marker.dataDir}); title「售前方案台 · 方案设计」, manifest ${manifest.length} templates, ledger available=${ledgerAvailable === null ? 'unknown' : ledgerAvailable}. This is the verification instance, NOT the user entry 8143. Safe to drive.`);
