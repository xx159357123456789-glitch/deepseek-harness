import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { Guard, FeishuAPI, hook, sessionPath, digest, classify, activate, release } from './feishu-attachment-guard.mjs';

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'sqtl-guard-test-'));
  const file = join(root, 'revision.docx');
  writeFileSync(file, 'approved revision');
  const old = { file_token: 'old-token', name: 'old.docx', size: 8 };
  const fresh = { file_token: 'new-token', name: 'revision.docx', size: 17 };
  const task = { version: 1, target: { app_token: 'app-test', table_id: 'table-test', record_id: 'record-test', field: '标准化附件' }, expected: [old], retain: [], newFile: { path: file, name: 'revision.docx', size: 17, sha256: createHash('sha256').update('approved revision').digest('hex') }, authorization: { reference: 'offline explicitly approved fixture', allow_write: true } };
  const calls = [];
  let current = [old];
  const api = {
    async authenticate() { calls.push('auth'); return 'in-memory-only'; },
    async field() { calls.push('field'); return { type: 17, field_name: task.target.field }; },
    async record() { calls.push('read'); return { record_id: task.target.record_id, fields: { [task.target.field]: structuredClone(current), other: 'untouched' } }; },
    async upload() { calls.push('upload'); return fresh.file_token; },
    async update(_target, fields) { calls.push({ update: fields }); current = fields[task.target.field].map(x => x.file_token === fresh.file_token ? fresh : old); },
  };
  return { root, task, api, calls, old, fresh, set: x => { current = x; }, guard: new Guard({ stateDir: root, api }) };
}

async function fails(fn, kind) { await assert.rejects(fn, e => e.kind === kind); }

test('apply checks authorization before any authentication or write', async () => {
  const f = setup(); f.task.authorization.allow_write = false;
  await fails(() => f.guard.apply(f.task), 'authorization'); assert.deepEqual(f.calls, []);
});
test('apply without prior check authenticates, validates and writes only one field', async () => {
  const f = setup(); const result = await f.guard.apply(f.task);
  assert.equal(result.status, 'complete');
  assert.deepEqual(f.calls.slice(0, 3), ['auth', 'field', 'read']);
  assert.deepEqual(f.calls.find(x => typeof x === 'object'), { update: { '标准化附件': [{ file_token: 'new-token' }] } });
  assert.equal(result.atomicCAS, false);
});
test('check alone never uploads and cannot establish write permission', async () => {
  const f = setup(); const result = await f.guard.check(f.task);
  assert.equal(result.readPermission, 'verified'); assert.equal(result.writePermission, 'unknown');
  assert.equal(f.calls.includes('upload'), false);
});
test('permission denied stops without upload or browser fallback', async () => {
  const f = setup(); f.api.field = async () => { throw Object.assign(new Error('sanitized'), { kind: 'permission' }); };
  await fails(() => f.guard.apply(f.task), 'permission'); assert.equal(f.calls.includes('upload'), false);
});
test('unknown current attachment stops before upload', async () => {
  const f = setup(); f.set([{ ...f.old, file_token: 'unknown' }]);
  await fails(() => f.guard.apply(f.task), 'attachments'); assert.equal(f.calls.includes('upload'), false);
});
test('complete attachment comparison includes name and size', async () => {
  for (const change of [{ name: 'renamed.docx' }, { size: 99 }]) {
    const f = setup(); f.set([{ ...f.old, ...change }]);
    await fails(() => f.guard.apply(f.task), 'attachments');
  }
});
test('duplicate execution reauthenticates and skips all repeat writes', async () => {
  const f = setup(); await f.guard.apply(f.task); const result = await f.guard.apply(f.task);
  assert.equal(result.status, 'already-current'); assert.equal(f.calls.filter(x => x === 'upload').length, 1);
  assert.equal(f.calls.filter(x => x === 'auth').length, 2);
  assert.equal(f.calls.filter(x => typeof x === 'object').length, 1);
});
test('explicit known revision token skips upload without receipt', async () => {
  const f = setup(); f.task.newFile.existing_token = f.fresh.file_token; f.set([f.fresh]);
  assert.equal((await f.guard.apply(f.task)).status, 'already-current'); assert.equal(f.calls.includes('upload'), false);
});
test('same name and size without verified token stops instead of reuploading', async () => {
  const f = setup(); f.set([f.fresh]);
  await fails(() => f.guard.apply(f.task), 'unverified-revision'); assert.equal(f.calls.includes('upload'), false);
});
test('upload interruption remains uncertain across restart and never uploads twice', async () => {
  const f = setup(); f.api.upload = async () => { f.calls.push('upload'); throw new Error('timeout'); };
  await fails(() => f.guard.apply(f.task), 'upload-unknown');
  await fails(() => new Guard({ stateDir: f.root, api: f.api }).apply(f.task), 'upload-unknown');
  assert.equal(f.calls.filter(x => x === 'upload').length, 1);
});
test('unknown PUT outcome is recovered by readback without repeat upload or PUT', async () => {
  const f = setup(); const update = f.api.update;
  f.api.update = async (...args) => { await update(...args); throw new Error('timeout after commit'); };
  assert.equal((await f.guard.apply(f.task)).status, 'complete');
  assert.equal(f.calls.filter(x => x === 'upload').length, 1);
  assert.equal(f.calls.filter(x => typeof x === 'object').length, 1);
});
test('unconfirmed PUT stops and next run reads but never blindly retries', async () => {
  const f = setup(); f.api.update = async () => { f.calls.push({ attempted: true }); throw new Error('timeout'); };
  await fails(() => f.guard.apply(f.task), 'commit-unknown');
  await fails(() => f.guard.apply(f.task), 'commit-unknown');
  assert.equal(f.calls.filter(x => x === 'upload').length, 1);
  assert.equal(f.calls.filter(x => typeof x === 'object').length, 1);
});
test('successful PUT with mismatched readback is not success', async () => {
  const f = setup(); f.api.update = async () => { f.calls.push({ attempted: true }); };
  await fails(() => f.guard.apply(f.task), 'readback');
  await fails(() => f.guard.apply(f.task), 'commit-unknown');
});
test('concurrent changed set after upload prevents PUT and resumed duplicate upload', async () => {
  const f = setup(); f.api.upload = async () => { f.calls.push('upload'); f.set([{ ...f.old, file_token: 'concurrent' }]); return f.fresh.file_token; };
  await fails(() => f.guard.apply(f.task), 'attachments');
  f.set([f.old]); await f.guard.apply(f.task);
  assert.equal(f.calls.filter(x => x === 'upload').length, 1);
});
test('retains exactly the approved existing attachments', async () => {
  const f = setup(); f.task.retain = [f.old.file_token];
  assert.equal((await f.guard.apply(f.task)).status, 'complete');
  assert.deepEqual(f.calls.find(x => typeof x === 'object').update['标准化附件'], [{ file_token: 'old-token' }, { file_token: 'new-token' }]);
});
test('file hash or size mismatch stops before any network calls', async () => {
  for (const change of [{ sha256: '0'.repeat(64) }, { size: 99 }]) {
    const f = setup(); Object.assign(f.task.newFile, change);
    await fails(() => f.guard.apply(f.task), 'file'); assert.deepEqual(f.calls, []);
  }
});
test('nonattachment field and mismatched record identity stop', async () => {
  const f = setup(); f.api.field = async () => ({ type: 1, field_name: f.task.target.field });
  await fails(() => f.guard.apply(f.task), 'target');
  const g = setup(); g.api.record = async () => ({ record_id: 'wrong', fields: {} });
  await fails(() => g.guard.apply(g.task), 'target');
});
test('receipt cannot be used across tasks or altered targets', async () => {
  const f = setup(); await f.guard.apply(f.task);
  const original = f.guard.receiptPath(f.task); f.task.authorization.reference = 'different approval';
  mkdirSync(join(f.root, 'receipts'), { recursive: true }); writeFileSync(f.guard.receiptPath(f.task), readFileSync(original));
  await fails(() => f.guard.apply(f.task), 'state');
});
test('corrupt receipt fails closed', async () => {
  const f = setup(); mkdirSync(join(f.root, 'receipts'), { recursive: true }); writeFileSync(f.guard.receiptPath(f.task), '{');
  await fails(() => f.guard.apply(f.task), 'state'); assert.equal(f.calls.includes('upload'), false);
});
test('per-target lock prevents parallel tasks, including distinct task hashes', async () => {
  const f = setup(); let entered; const gate = new Promise(r => { entered = r; }); let resume;
  const wait = new Promise(r => { resume = r; }); f.api.upload = async () => { entered(); await wait; return f.fresh.file_token; };
  const first = f.guard.apply(f.task); await gate;
  const other = structuredClone(f.task); other.authorization.reference = 'another';
  await fails(() => f.guard.apply(other), 'locked'); resume(); await first;
});
test('error classification never maps network/unknown errors to permission or unsupported', () => {
  assert.equal(classify(403, 99991672), 'permission'); assert.equal(classify(503, 0), 'temporary');
  assert.equal(classify(400, 999999), 'unknown'); assert.equal(classify(404, 0), 'unknown');
});

const authority = 'D:/sqtl/assets/taolu/skills/template-standardize.md';
function event(session, tool, input = {}) { return { session_id: session, tool_name: tool, tool_input: input }; }
function denied(result) { return result.hookSpecificOutput?.permissionDecision === 'deny'; }

test('Read authority automatically activates only that session', async () => {
  const f = setup(); await hook(event('a', 'Read', { file_path: authority }), f.root);
  assert.equal(denied(await hook(event('a', 'mcp__browseros-neo__run', { code: 'return 1' }), f.root)), true);
  assert.equal(denied(await hook(event('b', 'mcp__browseros-neo__run'), f.root)), false);
});
test('Skill activation works and unrelated skill/read do not activate', async () => {
  const f = setup(); await hook(event('a', 'Skill', { skill: 'neo-feishu-approved-attachment-replacement' }), f.root);
  assert.equal(denied(await hook(event('a', 'mcp__browseros-neo__upload'), f.root)), true);
  await hook(event('b', 'Skill', { skill: 'academic-humanizer' }), f.root);
  await hook(event('b', 'Read', { file_path: 'D:/sqtl/AGENTS.md' }), f.root);
  assert.equal(denied(await hook(event('b', 'mcp__browseros-neo__upload'), f.root)), false);
});
test('active session denies every arbitrary run/evaluate/upload/click/fill spelling', async () => {
  const f = setup(); await hook(event('a', 'Read', { file_path: authority }), f.root);
  for (const tool of ['run', 'evaluate_in_page', 'upload', 'click', 'fill', 'navigate']) {
    assert.equal(denied(await hook(event('a', `mcp__browseros-neo__${tool}`, { code: '/* read only */ return document.title' }), f.root)), true, tool);
  }
});
test('dedicated reads and explicit scroll/hover allowed, mixed actions denied', async () => {
  const f = setup(); await hook(event('a', 'Read', { file_path: authority }), f.root);
  for (const tool of ['read', 'snapshot', 'screenshot', 'grep', 'read_output']) assert.equal(denied(await hook(event('a', `mcp__browseros-neo__${tool}`), f.root)), false);
  for (const action of ['scroll', 'hover']) {
    assert.equal(denied(await hook(event('a', 'mcp__browseros-neo__act', { action, ref: 'e1' }), f.root)), false);
    assert.equal(denied(await hook(event('a', 'mcp__browseros-neo__act', { kind: action, ref: 'e1' }), f.root)), false);
  }
  assert.equal(denied(await hook(event('a', 'mcp__browseros-neo__act', { kind: 'click', action: 'hover' }), f.root)), true);
  assert.equal(denied(await hook(event('a', 'mcp__browseros-neo__act', { action: 'scroll', actions: [{ action: 'click' }] }), f.root)), true);
});
test('corrupt or expired active state blocks browser but preserves Read/Bash', async () => {
  for (const content of ['{', JSON.stringify({ version: 1, session: 'a', active: true, expiresAt: 0, tasks: [] })]) {
    const f = setup(); mkdirSync(join(f.root, 'sessions'), { recursive: true }); writeFileSync(sessionPath(f.root, 'a'), content);
    assert.equal(denied(await hook(event('a', 'mcp__browseros-neo__run'), f.root)), true);
    assert.equal(denied(await hook(event('a', 'Bash', { command: 'node --test' }), f.root)), false);
    assert.equal(denied(await hook(event('a', 'Read', { file_path: 'D:/sqtl/AGENTS.md' }), f.root)), false);
  }
});
test('hook stdin executable returns valid denial JSON and persists activation', () => {
  const f = setup(); const script = new URL('./feishu-attachment-guard.mjs', import.meta.url);
  const run = value => spawnSync(process.execPath, [script.pathname.replace(/^\/(\w:)/, '$1'), 'hook', '--state-dir', f.root], { input: JSON.stringify(value), encoding: 'utf8' });
  const activation = run(event('stdin-session', 'Read', { file_path: authority })); assert.equal(activation.status, 0, activation.stderr);
  assert.equal(JSON.parse(readFileSync(sessionPath(f.root, 'stdin-session'), 'utf8')).active, true);
  const result = run(event('stdin-session', 'mcp__browseros-neo__run', { code: 'return 1' }));
  assert.equal(result.status, 0); assert.equal(denied(JSON.parse(result.stdout)), true);
});
test('task digest is stable across object key order but differs with authorization', () => {
  const f = setup(); assert.equal(digest(f.task), digest(JSON.parse(JSON.stringify(f.task))));
  const other = structuredClone(f.task); other.authorization.reference += '-changed'; assert.notEqual(digest(f.task), digest(other));
});
test('explicit enable activates a session and release requires an authorization reference', async () => {
  const f = setup(); activate(f.root, 'explicit');
  assert.equal(denied(await hook(event('explicit', 'mcp__browseros-neo__run'), f.root)), true);
  assert.throws(() => release(f.root, 'explicit', ''), e => e.kind === 'authorization');
  release(f.root, 'explicit', 'User cancelled this attachment task without pending writes.');
  assert.equal(denied(await hook(event('explicit', 'mcp__browseros-neo__run'), f.root)), false);
});
test('release rejects unresolved receipt, does not remove hook or session evidence', async () => {
  const f = setup(); f.api.upload = async () => { throw new Error('interruption'); };
  activate(f.root, 'pending', digest(f.task)); await fails(() => f.guard.apply(f.task), 'upload-unknown');
  assert.throws(() => release(f.root, 'pending', 'cancel'), e => e.kind === 'state');
  assert.equal(JSON.parse(readFileSync(sessionPath(f.root, 'pending'), 'utf8')).active, true);
});
test('expired and corrupt registrations cannot be silently reactivated', () => {
  for (const content of ['{', JSON.stringify({ version: 1, session: 'expired', active: true, expiresAt: 0, tasks: [] })]) {
    const f = setup(); mkdirSync(join(f.root, 'sessions'), { recursive: true }); writeFileSync(sessionPath(f.root, 'expired'), content);
    assert.throws(() => activate(f.root, 'expired'), e => ['state', 'expired'].includes(e.kind));
  }
});
test('saved backup skill Read and Windows case/slash variants activate', async () => {
  const f = setup();
  await hook(event('backup', 'Read', { file_path: 'C:\\Users\\xiaozhan\\.claude\\skills\\neo-feishu-approved-attachment-replacement\\SKILL.md' }), f.root);
  assert.equal(denied(await hook(event('backup', 'mcp__browseros-neo__run'), f.root)), true);
  await hook(event('case', 'Read', { file_path: 'D:/SQTL/ASSETS/TAOLU/SKILLS/TEMPLATE-STANDARDIZE.MD' }), f.root);
  assert.equal(denied(await hook(event('case', 'mcp__browseros_neo__run'), f.root)), true);
});
test('missing session id on browser event fails closed', async () => {
  const f = setup(); assert.equal(denied(await hook({ tool_name: 'mcp__browseros-neo__run', tool_input: {} }, f.root)), true);
});
test('unsupported does not become an automatic HTTP classification', () => {
  for (const status of [400, 404, 405, 501]) assert.notEqual(classify(status, 999999), 'verified-unsupported');
});
test('temporary authentication failures never upload', async () => {
  const f = setup(); f.api.authenticate = async () => { throw Object.assign(new Error('network'), { kind: 'temporary' }); };
  await fails(() => f.guard.apply(f.task), 'temporary'); assert.equal(f.calls.includes('upload'), false);
});
test('empty fields, nonarray metadata, duplicate tokens and invalid retain are rejected', async () => {
  const f = setup(); f.api.record = async () => ({ record_id: f.task.target.record_id, fields: {} });
  await fails(() => f.guard.apply(f.task), 'target');
  const g = setup(); g.task.expected = [g.old, g.old]; await fails(() => g.guard.apply(g.task), 'attachments');
  const h = setup(); h.task.retain = ['not-approved']; await fails(() => h.guard.apply(h.task), 'task');
});
function emptySetup({ record_id = 'reczz28gvasZAbdk', productName = '文献计量学-1档' } = {}) {
  const f = setup();
  f.task.target = { app_token: 'I6XzbLsdOasEoMs6Ev5cKUIjnQc', table_id: 'tblz6NxDhEQiaCCZ', record_id, field: '标准化（自动化）' };
  f.task.expected = [];
  const requests = [];
  const app = { app_token: f.task.target.app_token, is_advanced: false, revision: 9 };
  let current = undefined;
  let intercept = () => undefined;
  const missingRecord = () => ({ record_id: f.task.target.record_id, fields: { '海报产品名': productName, ...(current === undefined ? {} : { [f.task.target.field]: structuredClone(current) }) } });
  const api = new FeishuAPI({ fetchImpl: async (url, options) => {
    const body = options.body ? JSON.parse(options.body) : undefined;
    const req = { url, method: options.method, body, redirect: options.redirect };
    requests.push(req);
    const replacement = intercept(req);
    if (replacement instanceof Error) throw replacement;
    if (replacement instanceof Response) return replacement;
    let data;
    if (replacement !== undefined) data = replacement;
    else if (url.includes('/fields?')) data = { items: [{ field_name: f.task.target.field, type: 17 }], has_more: false };
    else if (url.includes('/records/search?')) {
      const empty = current === undefined || current.length === 0;
      const matches = body.filter.conditions[1].operator === 'isEmpty' ? empty : !empty;
      data = { items: matches ? [missingRecord()] : [], total: matches ? 1 : 0, has_more: false };
    } else if (options.method === 'PUT') {
      current = [f.fresh]; data = {};
    } else if (url.includes('/records/')) data = { record: missingRecord() };
    else data = { app: structuredClone(app) };
    return new Response(JSON.stringify({ code: 0, data }));
  } });
  api.authenticate = f.api.authenticate;
  api.upload = async () => { f.calls.push('upload'); return f.fresh.file_token; };
  f.guard = new Guard({ stateDir: f.root, api });
  return { ...f, api, requests, app, set: value => { current = value; }, intercept: fn => { intercept = fn; } };
}

test('server-proven omitted empty attachment permits check and first upload for exact scope', async () => {
  const f = emptySetup();
  assert.equal((await f.guard.check(f.task)).attachmentCount, 0);
  assert.equal(f.calls.includes('upload'), false);
  assert.equal((await f.guard.apply(f.task)).status, 'complete');
  assert.equal(f.calls.filter(x => x === 'upload').length, 1);
  const searches = f.requests.filter(x => x.url.includes('/records/search?'));
  assert.equal(searches.length, 6);
  for (const req of searches) {
    assert.equal(req.method, 'POST'); assert.equal(req.redirect, 'error');
    assert.deepEqual(req.body.field_names, [f.task.target.field]);
    assert.deepEqual(req.body.filter.conditions[0], { field_name: '海报产品名', operator: 'is', value: ['文献计量学-1档'] });
    assert.deepEqual(req.body.filter.conditions[1].value, []);
  }
  assert.deepEqual(f.requests.find(x => x.method === 'PUT').body, { fields: { [f.task.target.field]: [{ file_token: 'new-token' }] } });
});

test('omission without server proof or with nonempty approval stays rejected', async () => {
  const f = setup(); f.task.expected = [];
  f.api.record = async () => ({ record_id: f.task.target.record_id, fields: {} });
  await fails(() => f.guard.apply(f.task), 'target');
  const g = emptySetup(); g.task.expected = [g.old];
  await fails(() => g.guard.apply(g.task), 'target');
  assert.equal(g.requests.some(x => x.url.includes('/records/search?')), false);
});

test('empty proof is not portable across app table record or field', async () => {
  for (const key of ['app_token', 'table_id', 'record_id', 'field']) {
    const f = emptySetup(); f.task.target[key] += '-other';
    await fails(() => f.guard.apply(f.task), 'target');
    assert.equal(f.calls.includes('upload'), false);
    assert.equal(f.requests.some(x => x.url.includes('/records/search?')), false);
  }
});

test('advanced permission uncertainty and wrong metadata identity reject empty proof', async () => {
  for (const change of [{ is_advanced: true }, { is_advanced: undefined }, { app_token: 'wrong' }, { revision: undefined }]) {
    const f = emptySetup(); Object.assign(f.app, change);
    await fails(() => f.guard.apply(f.task), 'target');
    assert.equal(f.calls.includes('upload'), false);
  }
});

test('incomplete contradictory or malformed empty searches never permit upload', async () => {
  for (const data of [
    { items: [], total: 0, has_more: false },
    { items: [], total: 1, has_more: false },
    { items: [], total: 0, has_more: true, page_token: 'next' },
    { items: [], total: 0 },
    { items: [{ record_id: 'wrong', fields: {} }], total: 1, has_more: false },
    { items: [{ record_id: 'reczz28gvasZAbdk', fields: { '标准化（自动化）': null } }], total: 1, has_more: false },
    { items: [{ record_id: 'reczz28gvasZAbdk', fields: { '标准化（自动化）': [{ file_token: 'unknown', name: 'other', size: 1 }] } }], total: 1, has_more: false },
  ]) {
    const f = emptySetup(); f.intercept(req => req.url.includes('/records/search?') ? data : undefined);
    await fails(() => f.guard.apply(f.task), 'target');
    assert.equal(f.calls.includes('upload'), false);
  }
  const g = emptySetup();
  g.intercept(req => req.body?.filter?.conditions[1].operator === 'isNotEmpty' ? { items: [{ record_id: g.task.target.record_id, fields: {} }], total: 1, has_more: false } : undefined);
  await fails(() => g.guard.apply(g.task), 'target');
  assert.equal(g.calls.includes('upload'), false);
});

test('empty proof permission denial and transport failure stop without upload', async () => {
  for (const response of [new Response(JSON.stringify({ code: 91403 }), { status: 403 }), new Error('timeout')]) {
    const f = emptySetup(); f.intercept(req => req.url.includes('/records/search?') ? response : undefined);
    await fails(() => f.guard.apply(f.task), response instanceof Error ? 'temporary' : 'permission');
    assert.equal(f.calls.includes('upload'), false);
  }
});

test('proof rechecks field type and permission mode instead of trusting initial metadata', async () => {
  for (const kind of ['field', 'permission', 'revision', 'record', 'product']) {
    const f = emptySetup(); let fieldReads = 0; let appReads = 0; let recordReads = 0;
    f.intercept(req => {
      if (req.url.includes('/fields?') && ++fieldReads === 2 && kind === 'field') return { items: [{ field_name: f.task.target.field, type: 1 }], has_more: false };
      if (!req.url.includes('/tables/') && ++appReads === 2) {
        if (kind === 'permission') return { app: { ...f.app, is_advanced: true } };
        if (kind === 'revision') return { app: { ...f.app, revision: 10 } };
      }
      if (req.url.endsWith(`/records/${f.task.target.record_id}`) && ++recordReads === 2) {
        if (kind === 'record') return { record: { record_id: 'wrong', fields: {} } };
        if (kind === 'product') return { record: { record_id: f.task.target.record_id, fields: { '海报产品名': 'other' } } };
      }
    });
    await fails(() => f.guard.apply(f.task), 'target');
    assert.equal(f.calls.includes('upload'), false);
  }
});

test('attachment appearing during proof or after upload prevents overwrite and repeat upload', async () => {
  const f = emptySetup();
  f.intercept(req => {
    if (req.body?.filter?.conditions[1].operator === 'isNotEmpty') f.set([f.old]);
  });
  await fails(() => f.guard.apply(f.task), 'target');
  assert.equal(f.calls.includes('upload'), false);
  const g = emptySetup(); g.api.upload = async () => { g.calls.push('upload'); g.set([g.old]); return g.fresh.file_token; };
  await fails(() => g.guard.apply(g.task), 'attachments');
  assert.equal(g.requests.some(x => x.method === 'PUT'), false);
  await fails(() => g.guard.apply(g.task), 'attachments');
  assert.equal(g.calls.filter(x => x === 'upload').length, 1);
});

test('check proof cannot authorize apply after a concurrent attachment appears', async () => {
  const f = emptySetup(); await f.guard.check(f.task); f.set([f.old]);
  await fails(() => f.guard.apply(f.task), 'attachments');
  assert.equal(f.calls.includes('upload'), false);
});

test('REST adapter uses exact authenticated routes and only the specified update field', async () => {
  const f = setup(); const calls = [];
  const api = new FeishuAPI({ fetchImpl: async (url, options) => {
    calls.push({ url, options });
    if (url.includes('/fields?')) return new Response(JSON.stringify({ code: 0, data: { items: [{ field_name: f.task.target.field, type: 17 }], has_more: false } }));
    if (url.includes('/medias/')) return new Response(JSON.stringify({ code: 0, data: { file_token: 'new-token' } }));
    return new Response(JSON.stringify({ code: 0, data: { record: { record_id: f.task.target.record_id, fields: {} } } }));
  } });
  await api.field(f.task.target, 'memory-token'); await api.record(f.task.target, 'memory-token');
  await api.upload(f.task.target, f.task.newFile, Buffer.from('approved revision'), 'memory-token');
  await api.update(f.task.target, { '标准化附件': [{ file_token: 'new-token' }] }, 'memory-token');
  assert.equal(calls[0].url, 'https://open.feishu.cn/open-apis/bitable/v1/apps/app-test/tables/table-test/fields?page_size=100');
  assert.equal(calls[1].url, 'https://open.feishu.cn/open-apis/bitable/v1/apps/app-test/tables/table-test/records/record-test');
  assert.equal(calls[2].url, 'https://open.feishu.cn/open-apis/drive/v1/medias/upload_all');
  assert.equal(calls[2].options.body.get('parent_type'), 'bitable_file'); assert.equal(calls[2].options.body.get('parent_node'), 'app-test');
  assert.equal(calls[2].options.body.get('file').size, 17);
  assert.equal(calls[3].options.method, 'PUT'); assert.deepEqual(JSON.parse(calls[3].options.body), { fields: { '标准化附件': [{ file_token: 'new-token' }] } });
  assert.equal(calls.every(c => c.options.redirect === 'error'), true);
});
test('REST error body and tokens never appear in sanitized error messages', async () => {
  for (const [status, kind] of [[403, 'permission'], [503, 'temporary'], [400, 'unknown']]) {
    const api = new FeishuAPI({ fetchImpl: async () => new Response(JSON.stringify({ code: 999999, msg: 'secret-value raw-token' }), { status }) });
    await assert.rejects(() => api.record(setup().task.target, 'private-bearer'), e => e.kind === kind && !/secret-value|raw-token|private-bearer/.test(e.message));
  }
});
test('authentication is fresh for each call and credential bytes remain memory-only', async () => {
  const f = setup(); const credentialPath = join(f.root, 'fake-credentials.txt');
  writeFileSync(credentialPath, 'app_id: cli_fakefixture\napp_secret: fakeSecretNeverUseOnNetwork123');
  let count = 0;
  const api = new FeishuAPI({ credentialPath, fetchImpl: async (url, options) => {
    assert.equal(url, 'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal'); assert.equal(options.method, 'POST');
    assert.equal(JSON.parse(options.body).app_id, 'cli_fakefixture'); count++;
    return new Response(JSON.stringify({ code: 0, tenant_access_token: `ephemeral-${count}` }));
  } });
  assert.equal(await api.authenticate(), 'ephemeral-1'); assert.equal(await api.authenticate(), 'ephemeral-2');
});
test('malformed REST JSON and transport failures are unknown/temporary, never unsupported', async () => {
  const t = setup().task.target;
  await fails(() => new FeishuAPI({ fetchImpl: async () => new Response('not-json') }).record(t, 't'), 'unknown');
  await fails(() => new FeishuAPI({ fetchImpl: async () => { throw new Error('secret-value'); } }).record(t, 't'), 'temporary');
});
test('malformed hook event and unsafe session task list fail closed', async () => {
  const f = setup(); assert.equal(denied(await hook({}, f.root)), true);
  mkdirSync(join(f.root, 'sessions'), { recursive: true });
  writeFileSync(sessionPath(f.root, 'bad-task'), JSON.stringify({ version: 1, session: 'bad-task', active: true, expiresAt: Date.now() + 999999, tasks: ['../other'] }));
  assert.equal(denied(await hook(event('bad-task', 'mcp__browseros-neo__run'), f.root)), true);
});
test('changing task JSON cannot bypass an unresolved upload for the same target', async () => {
  const f = setup(); f.api.upload = async () => { f.calls.push('upload'); throw new Error('timeout'); };
  await fails(() => f.guard.apply(f.task), 'upload-unknown');
  const other = structuredClone(f.task); other.authorization.reference = 'different approval reference';
  await fails(() => f.guard.apply(other), 'pending-target');
  assert.equal(f.calls.filter(x => x === 'upload').length, 1);
});
test('target pending index cannot be bypassed when its receipt is missing or corrupt', async () => {
  for (const targetState of ['{', JSON.stringify({ version: 1, taskHash: '0'.repeat(64), target: setup().task.target, phase: 'uploading' })]) {
    const f = setup(); mkdirSync(join(f.root, 'targets'), { recursive: true }); writeFileSync(f.guard.targetPath(f.task), targetState);
    await assert.rejects(() => f.guard.apply(f.task), e => ['state', 'pending-target'].includes(e.kind));
    assert.equal(f.calls.includes('upload'), false);
  }
  const f = setup(); mkdirSync(join(f.root, 'targets'), { recursive: true });
  writeFileSync(f.guard.targetPath(f.task), JSON.stringify({ version: 1, taskHash: digest(f.task), target: f.task.target, phase: 'uploading' }));
  await fails(() => f.guard.apply(f.task), 'state'); assert.equal(f.calls.includes('upload'), false);
});
test('completed target index allows a distinct explicitly approved revision task', async () => {
  const f = setup(); await f.guard.apply(f.task);
  const next = structuredClone(f.task); next.authorization.reference = 'new explicit approval'; next.expected = [f.fresh]; next.newFile.existing_token = f.fresh.file_token;
  assert.equal((await f.guard.apply(next)).status, 'already-current');
  assert.equal(f.calls.filter(x => x === 'upload').length, 1);
});
test('existing primitive and array session state is not treated as missing', async () => {
  for (const text of ['null', 'false', '[]', '"session"', '0']) {
    const f = setup(); mkdirSync(join(f.root, 'sessions'), { recursive: true });
    writeFileSync(sessionPath(f.root, 'primitive'), text);
    assert.equal(denied(await hook(event('primitive', 'mcp__browseros-neo__run'), f.root)), true, text);
    assert.throws(() => activate(f.root, 'primitive'), e => e.kind === 'state', text);
  }
});
test('extra target keys cannot split the same HTTP target lock or pending index', async () => {
  const f = setup(); let entered; const gate = new Promise(r => { entered = r; }); let resume;
  const wait = new Promise(r => { resume = r; }); let uploads = 0;
  f.api.upload = async () => { uploads++; entered(); if (uploads === 1) await wait; return f.fresh.file_token; };
  const first = f.guard.apply(f.task); await gate;
  const other = structuredClone(f.task); other.target.note = 'same HTTP target, different task data';
  try { await fails(() => f.guard.apply(other), 'task'); }
  finally { resume(); await first; }
  assert.equal(uploads, 1);
});
test('stdin malformed JSON returns a denial and unknown CLI flags never start apply', () => {
  const f = setup(); const script = new URL('./feishu-attachment-guard.mjs', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
  const bad = spawnSync(process.execPath, [script, 'hook', '--state-dir', f.root], { input: '{', encoding: 'utf8' });
  assert.equal(bad.status, 0); assert.equal(denied(JSON.parse(bad.stdout)), true);
  const apply = spawnSync(process.execPath, [script, 'apply', '--dry-run', 'true'], { encoding: 'utf8' });
  assert.equal(apply.status, 1); assert.equal(JSON.parse(apply.stderr).kind, 'args');
});

const fourGreenHighlightTargets = [
  { record_id: 'reczz28gvasZAek6', productName: '网络药理学+分子对接' },
  { record_id: 'reczz28gvasZCagD', productName: '非肿瘤-网络药理学+WGCNA+机器学习' },
  { record_id: 'reczz28gvasZBWRk', productName: '肿瘤-网络毒理学+WGCNA+机器学习' },
  { record_id: 'reczz28gvasZ9lpU', productName: '非肿瘤-网络毒理学+WGCNA+机器学习' },
];
const approvedBatch = [
  { record_id: 'reczz28gvaaxqQtK', productName: '非肿瘤-Gene signature+机器学习+免疫分析' },
  { record_id: 'reczz28gvacjV3ve', productName: '肿瘤-Gene signature+机器学习+免疫分析' },
  { record_id: 'reczz28gvalegIeG', productName: 'FAERS-新药物安全性评估' },
  ...fourGreenHighlightTargets,
];

for (const approved of approvedBatch) {
  test(`approved batch ${approved.record_id} checks and uploads once with fresh exact product evidence`, async () => {
    const f = emptySetup(approved);
    f.intercept(req => {
      if (!req.url.includes('/records/search?')) return;
      assert.deepEqual(req.body, { field_names: [f.task.target.field], filter: { conjunction: 'and', conditions: [{ field_name: '海报产品名', operator: 'is', value: [approved.productName] }, { field_name: f.task.target.field, operator: req.body.filter.conditions[1].operator, value: [] }] } });
      const empty = req.body.filter.conditions[1].operator === 'isEmpty';
      return { items: empty ? [{ record_id: approved.record_id, fields: {} }] : [], total: empty ? 1 : 0, has_more: false };
    });
    const result = await f.guard.check(f.task);
    assert.equal(result.status, 'checked'); assert.equal(result.attachmentCount, 0);
    assert.equal(result.readPermission, 'verified'); assert.equal(result.writePermission, 'unknown');
    assert.equal(f.calls.includes('upload'), false);
    assert.equal((await f.guard.apply(f.task)).status, 'complete');
    assert.equal(f.calls.filter(x => x === 'upload').length, 1);
    assert.equal(f.requests.filter(x => x.url.includes('/records/search?')).length, 6);
    assert.deepEqual(f.requests.filter(x => x.method === 'PUT').map(x => x.body), [{ fields: { [f.task.target.field]: [{ file_token: 'new-token' }] } }]);
  });

  test(`approved batch ${approved.record_id} rejects every shifted target key`, async () => {
    for (const key of ['app_token', 'table_id', 'record_id', 'field']) {
      const f = emptySetup(approved); f.task.target[key] += '-other';
      await fails(() => f.guard.apply(f.task), 'target');
      assert.equal(f.calls.includes('upload'), false);
      assert.equal(f.requests.some(x => x.method === 'PUT'), false);
      assert.equal(f.requests.some(x => x.url.includes('/records/search?')), false);
      const missing = emptySetup(approved); delete missing.task.target[key];
      await fails(() => missing.guard.apply(missing.task), 'task');
      assert.deepEqual(missing.calls, []); assert.deepEqual(missing.requests, []);
    }
    const extra = emptySetup(approved); extra.task.target.productName = approved.productName;
    await fails(() => extra.guard.apply(extra.task), 'task');
    assert.deepEqual(extra.calls, []); assert.deepEqual(extra.requests, []);
  });

  test(`approved batch ${approved.record_id} rejects other registered product names`, async () => {
    for (const productName of ['文献计量学-1档', ...approvedBatch.filter(x => x !== approved).map(x => x.productName)]) {
      const f = emptySetup({ ...approved, productName });
      await fails(() => f.guard.apply(f.task), 'target');
      assert.equal(f.calls.includes('upload'), false);
      assert.equal(f.requests.some(x => x.method === 'PUT'), false);
    }
  });

  test(`approved batch ${approved.record_id} rejects existing attachments and nonempty expected sets`, async () => {
    const f = emptySetup(approved); f.set([f.old]);
    await fails(() => f.guard.apply(f.task), 'attachments'); assert.equal(f.calls.includes('upload'), false);
    assert.equal(f.requests.some(x => x.method === 'PUT'), false);
    const g = emptySetup(approved); g.task.expected = [g.old];
    await fails(() => g.guard.apply(g.task), 'target'); assert.equal(g.calls.includes('upload'), false);
    assert.equal(g.requests.some(x => x.method === 'PUT'), false);
    assert.equal(g.requests.some(x => x.url.includes('/records/search?')), false);
  });

  test(`approved batch ${approved.record_id} rejects missing pages, extra hits and contradictions`, async () => {
    for (const data of [
      { items: [{ record_id: approved.record_id, fields: {} }], total: 1, has_more: true, page_token: 'next' },
      { items: [{ record_id: approved.record_id, fields: {} }], total: 1 },
      { items: [], total: 1, has_more: false },
      { items: [], total: 0, has_more: false },
      { items: [{ record_id: approved.record_id, fields: {} }, { record_id: 'other', fields: {} }], total: 2, has_more: false },
      { items: [{ record_id: 'other', fields: {} }], total: 1, has_more: false },
      { items: [{ record_id: approved.record_id, fields: { '标准化（自动化）': null } }], total: 1, has_more: false },
      { items: [{ record_id: approved.record_id, fields: { '标准化（自动化）': [{ file_token: 'other', name: 'other', size: 1 }] } }], total: 1, has_more: false },
    ]) {
      const f = emptySetup(approved); f.intercept(req => req.url.includes('/records/search?') ? data : undefined);
      await fails(() => f.guard.apply(f.task), 'target'); assert.equal(f.calls.includes('upload'), false);
      assert.equal(f.requests.some(x => x.method === 'PUT'), false);
    }
    const f = emptySetup(approved);
    f.intercept(req => req.body?.filter?.conditions[1].operator === 'isNotEmpty' ? { items: [{ record_id: approved.record_id, fields: {} }], total: 1, has_more: false } : undefined);
    await fails(() => f.guard.apply(f.task), 'target'); assert.equal(f.calls.includes('upload'), false);
    assert.equal(f.requests.some(x => x.method === 'PUT'), false);
  });

  test(`approved batch ${approved.record_id} rejects unknown permissions and identity metadata`, async () => {
    for (const change of [{ is_advanced: true }, { is_advanced: undefined }, { app_token: 'other' }, { revision: undefined }]) {
      const f = emptySetup(approved); Object.assign(f.app, change);
      await fails(() => f.guard.apply(f.task), 'target'); assert.equal(f.calls.includes('upload'), false);
      assert.equal(f.requests.some(x => x.method === 'PUT'), false);
    }
  });

  test(`approved batch ${approved.record_id} rejects permission errors and transport failure`, async () => {
    for (const kind of ['permission', 'temporary']) {
      const f = emptySetup(approved);
      f.intercept(req => req.url.includes('/records/search?') ? kind === 'permission' ? new Response(JSON.stringify({ code: 91403 }), { status: 403 }) : new Error('offline timeout') : undefined);
      await fails(() => f.guard.apply(f.task), kind); assert.equal(f.calls.includes('upload'), false);
      assert.equal(f.requests.some(x => x.method === 'PUT'), false);
    }
  });

  test(`approved batch ${approved.record_id} rechecks field, app and final record after search`, async () => {
    for (const kind of ['field', 'permission', 'revision', 'identity', 'record', 'product', 'attachment']) {
      const f = emptySetup(approved); let fields = 0; let apps = 0; let records = 0;
      f.intercept(req => {
        if (req.url.includes('/fields?') && ++fields === 2 && kind === 'field') return { items: [{ field_name: f.task.target.field, type: 1 }], has_more: false };
        if (!req.url.includes('/tables/') && ++apps === 2) {
          if (kind === 'permission') return { app: { ...f.app, is_advanced: true } };
          if (kind === 'revision') return { app: { ...f.app, revision: 10 } };
          if (kind === 'identity') return { app: { ...f.app, app_token: 'other' } };
        }
        if (req.url.endsWith(`/records/${approved.record_id}`) && ++records === 2) {
          if (kind === 'record') return { record: { record_id: 'other', fields: {} } };
          if (kind === 'product') return { record: { record_id: approved.record_id, fields: { '海报产品名': 'other' } } };
          if (kind === 'attachment') return { record: { record_id: approved.record_id, fields: { '海报产品名': approved.productName, [f.task.target.field]: [f.old] } } };
        }
      });
      await fails(() => f.guard.apply(f.task), 'target'); assert.equal(f.calls.includes('upload'), false);
      assert.equal(f.requests.some(x => x.method === 'PUT'), false);
    }
  });

  test(`approved batch ${approved.record_id} rechecks after check and after upload without overwriting`, async () => {
    const f = emptySetup(approved); await f.guard.check(f.task); f.set([f.old]);
    await fails(() => f.guard.apply(f.task), 'attachments'); assert.equal(f.calls.includes('upload'), false);
    assert.equal(f.requests.some(x => x.method === 'PUT'), false);
    const g = emptySetup(approved);
    g.api.upload = async () => { g.calls.push('upload'); g.set([g.old]); return g.fresh.file_token; };
    await fails(() => g.guard.apply(g.task), 'attachments');
    await fails(() => g.guard.apply(g.task), 'attachments');
    assert.equal(g.calls.filter(x => x === 'upload').length, 1);
    assert.equal(g.requests.some(x => x.method === 'PUT'), false);
  });
}

for (const record_id of ['reczz28gvasZA0Rg', 'reczz28gvasZB9L1', 'unregistered-record']) {
  test(`unregistered batch target ${record_id} never accepts omitted attachment evidence`, async () => {
    const f = emptySetup({ record_id, productName: approvedBatch[0].productName });
    await fails(() => f.guard.apply(f.task), 'target');
    assert.equal(f.calls.includes('upload'), false);
    assert.equal(f.requests.some(x => x.method === 'PUT'), false);
    assert.equal(f.requests.some(x => x.url.includes('/records/search?')), false);
  });
}

for (const approved of fourGreenHighlightTargets) {
  test(`registered target ${approved.record_id} rejects wrong product and record evidence without writes`, async () => {
    const f = emptySetup({ ...approved, productName: approvedBatch[0].productName });
    await fails(() => f.guard.apply(f.task), 'target');
    assert.equal(f.calls.includes('upload'), false);
    assert.equal(f.requests.some(x => x.method === 'PUT'), false);
    assert.deepEqual(f.requests.filter(x => x.url.includes('/records/search?')).map(x => x.body.filter.conditions[0].value), [[approved.productName], [approved.productName]]);
    for (const other of fourGreenHighlightTargets.filter(x => x !== approved)) {
      const g = emptySetup(approved);
      g.intercept(req => req.body?.filter?.conditions[1].operator === 'isEmpty' ? { items: [{ record_id: other.record_id, fields: {} }], total: 1, has_more: false } : undefined);
      await fails(() => g.guard.apply(g.task), 'target');
      assert.equal(g.calls.includes('upload'), false);
      assert.equal(g.requests.some(x => x.method === 'PUT'), false);
      assert.equal(g.requests.filter(x => x.url.includes('/records/search?')).length, 1);
    }
  });
}

test('caller-supplied empty evidence and product names cannot register a new target', async () => {
  const f = emptySetup({ record_id: 'unregistered-record', productName: approvedBatch[0].productName });
  f.task.proof = { kind: 'server-empty-attachment', target: f.task.target };
  f.task.productName = approvedBatch[0].productName;
  await fails(() => f.guard.apply(f.task), 'target'); assert.equal(f.calls.includes('upload'), false);
  const g = emptySetup(approvedBatch[0]); g.task.target.productName = approvedBatch[0].productName;
  await fails(() => g.guard.apply(g.task), 'task'); assert.deepEqual(g.calls, []);
});
