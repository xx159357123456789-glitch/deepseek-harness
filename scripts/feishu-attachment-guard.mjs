import { readFileSync, writeFileSync, mkdirSync, renameSync, unlinkSync, openSync, closeSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';

const API_ROOT = 'https://open.feishu.cn/open-apis';
const DEFAULT_STATE = join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'sqtl-attachment-guard');
const AUTHORITY = 'd:/sqtl/assets/taolu/skills/template-standardize.md';
const BACKUP = 'c:/users/xiaozhan/.claude/skills/neo-feishu-approved-attachment-replacement/skill.md';
const SKILLS = new Set(['template-standardize', 'neo-feishu-approved-attachment-replacement', 'neo-feishu-bitable-blank-attachment-upload']);
const MAX_SIZE = 20_971_520;
const SESSION_TTL = 8 * 60 * 60 * 1000;
const EMPTY_ATTACHMENT_TARGETS = Object.freeze([
  ['reczz28gvasZAbdk', '文献计量学-1档'],
  ['reczz28gvaaxqQtK', '非肿瘤-Gene signature+机器学习+免疫分析'],
  ['reczz28gvacjV3ve', '肿瘤-Gene signature+机器学习+免疫分析'],
  ['reczz28gvalegIeG', 'FAERS-新药物安全性评估'],
  ['reczz28gvasZAek6', '网络药理学+分子对接'],
  ['reczz28gvasZCagD', '非肿瘤-网络药理学+WGCNA+机器学习'],
  ['reczz28gvasZBWRk', '肿瘤-网络毒理学+WGCNA+机器学习'],
  ['reczz28gvasZ9lpU', '非肿瘤-网络毒理学+WGCNA+机器学习'],
].map(([record_id, productName]) => Object.freeze({ target: Object.freeze({ app_token: 'I6XzbLsdOasEoMs6Ev5cKUIjnQc', table_id: 'tblz6NxDhEQiaCCZ', record_id, field: '标准化（自动化）' }), productName })));

class GuardError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}
function fail(kind, message) { throw new GuardError(kind, message); }
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}
export function digest(value) { return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex'); }
function atomic(file, value) {
  const tmp = `${file}.${randomUUID()}.tmp`;
  writeFileSync(tmp, JSON.stringify(value), { flag: 'wx', mode: 0o600 });
  renameSync(tmp, file);
}
function load(file) {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail('state', 'Existing state must contain a JSON object; only a missing file is unregistered.');
    return value;
  } catch (e) { if (e.code === 'ENOENT') return null; fail('state', 'Local state is unreadable or corrupt; do not remove it to retry.'); }
}
function ensure(root) { for (const dir of ['receipts', 'targets', 'locks', 'sessions']) mkdirSync(join(root, dir), { recursive: true, mode: 0o700 }); }
function nonempty(value) { return typeof value === 'string' && value.trim().length > 0; }
function attachments(value) {
  if (!Array.isArray(value)) fail('attachments', 'Attachment field must be an explicit array.');
  const seen = new Set();
  return value.map(a => {
    if (!a || !nonempty(a.file_token) || !nonempty(a.name) || !Number.isSafeInteger(a.size) || a.size < 0 || seen.has(a.file_token)) fail('attachments', 'Invalid or duplicate attachment metadata.');
    seen.add(a.file_token); return { file_token: a.file_token, name: a.name, size: a.size };
  }).sort((a, b) => a.file_token.localeCompare(b.file_token));
}
function equal(a, b) { return digest(attachments(a)) === digest(attachments(b)); }
function validate(task, writing = false) {
  const targetKeys = ['app_token', 'table_id', 'record_id', 'field'];
  if (task?.version !== 1 || !task.target || typeof task.target !== 'object' || Array.isArray(task.target) || Object.keys(task.target).length !== targetKeys.length || !Object.keys(task.target).every(k => targetKeys.includes(k)) || !targetKeys.every(k => nonempty(task.target[k])) || !nonempty(task.authorization?.reference)) fail('task', 'Explicit version, exact four-key target and approval reference required.');
  if (writing && task.authorization.allow_write !== true) fail('authorization', 'This task is not explicitly authorized for a live write.');
  attachments(task.expected);
  if (!Array.isArray(task.retain) || new Set(task.retain).size !== task.retain.length || !task.retain.every(t => task.expected.some(a => a.file_token === t))) fail('task', 'Retain tokens must be a unique subset of approved expected attachments.');
  const f = task.newFile;
  if (!f || !nonempty(f.path) || !nonempty(f.name) || /[/\\]/.test(f.name) || f.name.length > 250 || !Number.isSafeInteger(f.size) || f.size < 1 || f.size > MAX_SIZE || !/^[a-f0-9]{64}$/.test(f.sha256) || (f.existing_token !== undefined && !nonempty(f.existing_token))) fail('file', 'Valid file path/name/size/SHA-256 required (max 20 MiB).');
  let bytes;
  try { bytes = readFileSync(f.path); } catch { fail('file', 'Approved local file is not readable.'); }
  if (bytes.length !== f.size || createHash('sha256').update(bytes).digest('hex') !== f.sha256) fail('file', 'Approved file size or SHA-256 does not match.');
  return bytes;
}

export function classify(status, code) {
  if (status === 401 || status === 403 || [99991663, 99991668, 99991672, 99991679, 91403, 1254302].includes(code)) return 'permission';
  if (status === 429 || status >= 500) return 'temporary';
  return 'unknown';
}

/** Native Feishu REST adapter; no token cache, retry, redirect, or raw-error logging. */
export class FeishuAPI {
  constructor({ credentialPath, fetchImpl = fetch }) { this.credentialPath = credentialPath; this.fetch = fetchImpl; }
  async request(path, { method = 'GET', token, body } = {}) {
    let response;
    try {
      response = await this.fetch(`${API_ROOT}${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) }, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30_000), redirect: 'error' });
    } catch { fail('temporary', 'Feishu request failed or timed out; write outcome may be unknown.'); }
    let data;
    try { data = await response.json(); } catch { fail('unknown', 'Feishu returned a non-JSON response.'); }
    if (!response.ok || data.code !== 0) fail(classify(response.status, data.code), `Feishu ${method} request rejected (HTTP ${response.status}, code ${Number.isSafeInteger(data.code) ? data.code : 'unknown'}).`);
    return data;
  }
  async authenticate() {
    let text;
    try { text = readFileSync(this.credentialPath, 'utf8'); } catch { fail('credentials', 'Credential file cannot be read.'); }
    let appId, secret;
    for (const line of text.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
      const m = line.match(/^([^:：]+)[：:]\s*(.+)$/); const value = m ? m[2].trim() : line; const key = m ? m[1].trim().toLowerCase() : '';
      if (/^cli_[A-Za-z0-9]+$/.test(value)) appId ||= value;
      else if (key.includes('secret') || (!m && value.length >= 20 && /^[A-Za-z0-9]+$/.test(value))) secret ||= value;
    }
    text = undefined;
    if (!appId || !secret) fail('credentials', 'Credential file does not contain the expected application credential pair.');
    const result = await this.request('/auth/v3/tenant_access_token/internal', { method: 'POST', body: { app_id: appId, app_secret: secret } });
    if (!nonempty(result.tenant_access_token)) fail('unknown', 'Authentication response lacks access token.');
    return result.tenant_access_token;
  }
  recordPath(t) { return `/bitable/v1/apps/${encodeURIComponent(t.app_token)}/tables/${encodeURIComponent(t.table_id)}/records/${encodeURIComponent(t.record_id)}`; }
  async field(t, token) {
    let pageToken = ''; const seen = new Set();
    do {
      const result = await this.request(`/bitable/v1/apps/${encodeURIComponent(t.app_token)}/tables/${encodeURIComponent(t.table_id)}/fields?page_size=100${pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : ''}`, { token });
      if (!Array.isArray(result.data?.items)) fail('target', 'Field-list response is invalid.');
      const field = result.data.items.find(f => f.field_name === t.field);
      if (field) return field;
      if (!result.data.has_more) break;
      pageToken = result.data.page_token;
      if (!nonempty(pageToken) || seen.has(pageToken)) fail('target', 'Invalid field-list pagination.');
      seen.add(pageToken);
    } while (true);
    fail('target', 'Approved attachment field was not found.');
  }
  async record(t, token) { return (await this.request(this.recordPath(t), { token })).data?.record; }
  /** Proves only the approved omitted cell empty using live complementary filters with advanced permissions disabled. */
  async proveEmptyAttachments(t, token) {
    const approved = EMPTY_ATTACHMENT_TARGETS.find(entry => digest(t) === digest(entry.target));
    if (!approved) fail('target', 'Omitted attachment evidence is not approved for this target.');
    const appPath = `/bitable/v1/apps/${encodeURIComponent(t.app_token)}`;
    const app = (await this.request(appPath, { token })).data?.app;
    if (app?.app_token !== t.app_token || app.is_advanced !== false || !Number.isSafeInteger(app.revision)) fail('target', 'Empty attachment evidence requires verified app identity and disabled advanced permissions.');
    const field = await this.field(t, token);
    if (field?.type !== 17 || field.field_name !== t.field) fail('target', 'Empty attachment evidence requires the approved type 17 field.');
    for (const operator of ['isEmpty', 'isNotEmpty']) {
      const body = { field_names: [t.field], filter: { conjunction: 'and', conditions: [{ field_name: '海报产品名', operator: 'is', value: [approved.productName] }, { field_name: t.field, operator, value: [] }] } };
      const data = (await this.request(`${appPath}/tables/${encodeURIComponent(t.table_id)}/records/search?page_size=2`, { method: 'POST', token, body })).data;
      const count = operator === 'isEmpty' ? 1 : 0;
      if (!Array.isArray(data?.items) || data.has_more !== false || data.total !== count || data.items.length !== count) fail('target', 'Empty attachment search is incomplete or contradictory.');
      if (count) {
        const record = data.items[0];
        if (record?.record_id !== t.record_id || !record.fields || typeof record.fields !== 'object' || Array.isArray(record.fields) || (Object.hasOwn(record.fields, t.field) && (!Array.isArray(record.fields[t.field]) || record.fields[t.field].length !== 0))) fail('target', 'Empty attachment search does not prove the exact omitted cell empty.');
      }
    }
    const after = (await this.request(appPath, { token })).data?.app;
    if (after?.app_token !== t.app_token || after.is_advanced !== false || after.revision !== app.revision) fail('target', 'App identity or permission mode changed during empty attachment proof.');
    const record = await this.record(t, token);
    if (record?.record_id !== t.record_id || !record.fields || record.fields['海报产品名'] !== approved.productName || (Object.hasOwn(record.fields, t.field) && (!Array.isArray(record.fields[t.field]) || record.fields[t.field].length !== 0))) fail('target', 'Record changed or contradicts the empty attachment proof.');
    return { kind: 'server-empty-attachment', target: { ...t } };
  }
  async upload(t, f, bytes, token) {
    const form = new FormData();
    form.set('file_name', f.name); form.set('parent_type', 'bitable_file'); form.set('parent_node', t.app_token); form.set('size', String(bytes.length)); form.set('file', new Blob([bytes]), f.name);
    const result = await this.request('/drive/v1/medias/upload_all', { method: 'POST', token, body: form });
    if (!nonempty(result.data?.file_token)) fail('unknown', 'Upload response lacks a file token; do not repeat upload.');
    return result.data.file_token;
  }
  async update(t, fields, token) { await this.request(this.recordPath(t), { method: 'PUT', token, body: { fields } }); }
}

/** Check and apply share target validation; apply always authenticates and reads anew. */
export class Guard {
  constructor({ stateDir = DEFAULT_STATE, api }) { this.root = stateDir; this.api = api; }
  receiptPath(task) { return join(this.root, 'receipts', `${digest(task)}.json`); }
  targetPath(task) { return join(this.root, 'targets', `${digest(task.target)}.json`); }
  assertPendingTarget(task) {
    const state = load(this.targetPath(task));
    if (!state) return;
    if (state.version !== 1 || digest(state.target) !== digest(task.target) || !/^[a-f0-9]{64}$/.test(state.taskHash) || !['uploading', 'uploaded', 'committing', 'complete'].includes(state.phase)) fail('state', 'Target recovery registration is corrupt or mismatched.');
    if (state.phase !== 'complete' && state.taskHash !== digest(task)) fail('pending-target', 'Another approved task has an unresolved upload/update for this target; reconcile that exact task first.');
    if (state.phase !== 'complete' && !load(this.receiptPath(task))) fail('state', 'Target registration has no recovery receipt; do not retry the upload.');
  }
  async current(task, token) {
    const record = await this.api.record(task.target, token);
    if (record?.record_id !== task.target.record_id || !record.fields || typeof record.fields !== 'object' || Array.isArray(record.fields)) fail('target', 'Record identity or attachment fields do not match.');
    if (!Object.hasOwn(record.fields, task.target.field)) {
      if (task.expected.length !== 0 || typeof this.api.proveEmptyAttachments !== 'function') fail('target', 'Record identity or explicit attachment field does not match.');
      const proof = await this.api.proveEmptyAttachments(task.target, token);
      if (proof?.kind !== 'server-empty-attachment' || digest(proof.target) !== digest(task.target)) fail('target', 'Exact server-side empty attachment evidence is required.');
      return [];
    }
    return attachments(record.fields[task.target.field]);
  }
  async inspect(task) {
    const token = await this.api.authenticate();
    const field = await this.api.field(task.target, token);
    if (field?.type !== 17 || field.field_name !== task.target.field) fail('target', 'Target field is not the approved attachment field (type 17).');
    return { token, current: await this.current(task, token) };
  }
  readReceipt(task) {
    const state = load(this.receiptPath(task));
    if (state && (state.version !== 1 || state.taskHash !== digest(task) || digest(state.target) !== digest(task.target) || !['uploading', 'uploaded', 'committing', 'complete'].includes(state.phase) || (state.phase !== 'uploading' && !nonempty(state.fileToken)))) fail('state', 'Recovery record does not match this exact task and target.');
    return state;
  }
  desired(task, token) {
    const result = [...task.expected.filter(a => task.retain.includes(a.file_token) && a.file_token !== token), { file_token: token, name: task.newFile.name, size: task.newFile.size }];
    attachments(result);
    return result;
  }
  known(task, state) { return state?.fileToken || task.newFile.existing_token; }
  assertExpected(task, current) {
    if (!equal(current, task.expected)) {
      if (current.some(a => a.name === task.newFile.name && a.size === task.newFile.size)) fail('unverified-revision', 'Matching revision metadata has no verified token; stop without uploading.');
      fail('attachments', 'Full attachment token/name/size set differs from approval.');
    }
  }
  async check(task) {
    validate(task); ensure(this.root);
    const state = this.readReceipt(task); const { current } = await this.inspect(task); const token = this.known(task, state);
    if (!(token && equal(current, this.desired(task, token)))) this.assertExpected(task, current);
    return { status: token && equal(current, this.desired(task, token)) ? 'already-current' : 'checked', readPermission: 'verified', writePermission: 'unknown', atomicCAS: false, taskHash: digest(task), attachmentCount: current.length };
  }
  async apply(task) {
    const bytes = validate(task, true); ensure(this.root);
    const lock = join(this.root, 'locks', `${digest(task.target)}.lock`);
    let fd;
    try { fd = openSync(lock, 'wx', 0o600); } catch { fail('locked', 'Target lock exists or cannot be acquired. Never delete a lock to bypass a running/unknown task.'); }
    try {
      writeFileSync(fd, JSON.stringify({ taskHash: digest(task), target: task.target, pid: process.pid, createdAt: Date.now() }));
      this.assertPendingTarget(task);
      let state = this.readReceipt(task);
      const { token, current } = await this.inspect(task);
      const known = this.known(task, state);
      const save = (phase, fileToken) => {
        state = { version: 1, taskHash: digest(task), target: task.target, phase, ...(fileToken ? { fileToken } : {}), updatedAt: Date.now() };
        atomic(this.targetPath(task), { version: 1, taskHash: state.taskHash, target: state.target, phase });
        atomic(this.receiptPath(task), state);
      };
      if (known && equal(current, this.desired(task, known))) {
        save('complete', known);
        return { status: 'already-current', taskHash: digest(task), atomicCAS: false, verified: 'attachment token/name/size readback; content preview not verified' };
      }
      if (state?.phase === 'uploading') fail('upload-unknown', 'Previous upload outcome is unknown. Investigate server-side upload before any retry.');
      if (state?.phase === 'committing') fail('commit-unknown', 'Previous update outcome is unresolved. Readback differs; never blindly retry.');
      if (state?.phase === 'complete') fail('attachments', 'Previously completed target has since changed. Obtain a new approved task.');
      this.assertExpected(task, current);
      let fileToken = known;
      if (!fileToken) {
        save('uploading');
        try { fileToken = await this.api.upload(task.target, task.newFile, bytes, token); }
        catch (e) {
          if (e.kind === 'permission') throw e;
          fail('upload-unknown', 'Upload did not produce a confirmed result; recovery record prevents a blind reupload.');
        }
        if (!nonempty(fileToken)) fail('upload-unknown', 'Upload token is absent; recovery record prevents a blind reupload.');
        save('uploaded', fileToken);
      }
      const beforeWrite = await this.current(task, token);
      if (equal(beforeWrite, this.desired(task, fileToken))) {
        save('complete', fileToken); return { status: 'already-current', taskHash: digest(task), atomicCAS: false };
      }
      this.assertExpected(task, beforeWrite);
      const desired = this.desired(task, fileToken);
      save('committing', fileToken);
      let updateError;
      try { await this.api.update(task.target, { [task.target.field]: desired.map(a => ({ file_token: a.file_token })) }, token); } catch (e) { updateError = e; }
      let readback;
      try { readback = await this.current(task, token); } catch { fail('commit-unknown', 'Update readback failed; do not retry upload or update.'); }
      if (!equal(readback, desired)) {
        if (updateError?.kind === 'permission') throw updateError;
        fail(updateError ? 'commit-unknown' : 'readback', 'Attachment readback differs from desired result; no automatic retry or browser fallback.');
      }
      save('complete', fileToken);
      return { status: 'complete', taskHash: digest(task), atomicCAS: false, residualRisk: 'Feishu documents no atomic CAS; another writer may race after the final pre-write read.', verified: 'attachment token/name/size readback; content preview not verified' };
    } finally { closeSync(fd); unlinkSync(lock); }
  }
}

export function sessionPath(root, session) { return join(root, 'sessions', `${digest(session)}.json`); }
function readSession(root, session) {
  const state = load(sessionPath(root, session));
  if (state && (state.version !== 1 || state.session !== session || typeof state.active !== 'boolean' || !Number.isFinite(state.expiresAt) || !Array.isArray(state.tasks) || !state.tasks.every(hash => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash)))) fail('state', 'Session registration is invalid.');
  return state;
}
export function activate(root, session, taskHash) {
  if (!nonempty(session)) fail('session', 'Explicit current session id required.');
  ensure(root);
  const existing = readSession(root, session);
  if (existing?.active && existing.expiresAt <= Date.now()) fail('expired', 'Session registration expired; reconcile and explicitly release before starting a new task.');
  const tasks = [...new Set([...(existing?.tasks || []), ...(taskHash ? [taskHash] : [])])];
  atomic(sessionPath(root, session), { version: 1, session, active: true, expiresAt: existing?.active ? existing.expiresAt : Date.now() + SESSION_TTL, tasks });
}
export function release(root, session, authorizationRef) {
  if (!nonempty(session) || !nonempty(authorizationRef)) fail('authorization', 'Release requires current session id and explicit completion/cancellation authorization reference.');
  const state = readSession(root, session);
  if (!state) fail('state', 'Session registration was not found.');
  for (const hash of state.tasks) {
    const receipt = load(join(root, 'receipts', `${hash}.json`));
    if (receipt && receipt.phase !== 'complete') fail('state', 'Unresolved upload/update exists; reconcile before release.');
  }
  atomic(sessionPath(root, session), { ...state, active: false, releasedAt: Date.now(), authorizationRef });
}
function normalizedPath(path) { return typeof path === 'string' ? path.replace(/\\/g, '/').toLowerCase() : ''; }
function deny(reason) { return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }; }
function browserTool(name) {
  const match = name.match(/(?:^|__)browseros[-_]neo__(.+)$/i);
  return match?.[1].toLowerCase();
}
function readOnlyAction(input) {
  const action = input.kind ?? input.action;
  return ['scroll', 'hover'].includes(action) && (!input.kind || !input.action || input.kind === input.action) && !Object.hasOwn(input, 'actions') && !Object.hasOwn(input, 'code') && !Object.hasOwn(input, 'script');
}

/** PreToolUse stdin handler. Browser scripts are never inferred read-only from JavaScript text. */
export async function hook(event, root = DEFAULT_STATE) {
  if (!event || typeof event !== 'object' || typeof event.tool_name !== 'string' || !event.tool_input || typeof event.tool_input !== 'object' || Array.isArray(event.tool_input)) return deny('Attachment hook event is invalid; stop and inspect the host protocol.');
  const tool = event.tool_name; const input = event.tool_input; const session = event.session_id;
  const browser = browserTool(tool);
  const activateByRead = tool === 'Read' && [AUTHORITY, BACKUP].includes(normalizedPath(input.file_path));
  const activateBySkill = tool === 'Skill' && SKILLS.has(input.skill);
  if (activateByRead || activateBySkill) {
    try { activate(root, session); }
    catch (e) { return deny(`Attachment guard registration failed (${e.kind || 'state'}). Preserve state and stop this task.`); }
    return { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: 'Attachment guard active for this session. Use the approved task runner; BrowserOS scripts/writes are blocked. Dedicated reads remain available. No shell/client bypass is covered or authorized.' } };
  }
  if (!browser) return {};
  if (!nonempty(session)) return deny('BrowserOS event lacks a session id; attachment guard cannot safely identify task scope.');
  let state;
  try { state = readSession(root, session); } catch { return deny('Attachment guard session state is corrupt/unreadable. Reconcile it; do not delete or bypass the hook.'); }
  if (!state?.active) return {};
  if (state.expiresAt <= Date.now()) return deny('Attachment task registration expired. It remains blocked until explicit task reconciliation and release.');
  if (['read', 'snapshot', 'screenshot', 'grep', 'diff', 'read_output', 'history', 'wait'].includes(browser)) return {};
  if (browser === 'act' && readOnlyAction(input)) return {};
  if (['scroll', 'hover'].includes(browser)) return {};
  if (['tabs', 'windows', 'tab_groups'].includes(browser) && input.action === 'list') return {};
  return deny('Approved attachment task active: BrowserOS arbitrary run/evaluate, uploads and write-capable actions are blocked. Use feishu-attachment-guard check/apply. No automatic browser fallback.');
}

function argsOf(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!/^--[a-z-]+$/.test(args[i]) || !args[i + 1] || args[i + 1].startsWith('--')) fail('args', 'CLI options require explicit values.');
    options[args[i].slice(2)] = args[i + 1];
  }
  return options;
}
async function main() {
  const [command, ...rest] = process.argv.slice(2); const options = argsOf(rest); const root = options['state-dir'] || DEFAULT_STATE;
  const allowed = command === 'hook' ? ['state-dir'] : command === 'enable' ? ['state-dir', 'session'] : command === 'release' ? ['state-dir', 'session', 'authorization-ref'] : ['state-dir', 'session', 'task', 'credentials'];
  if (Object.keys(options).some(key => !allowed.includes(key))) fail('args', 'Unknown CLI option; no operation was performed.');
  if (command === 'hook') {
    try {
      let raw = ''; for await (const chunk of process.stdin) raw += chunk;
      console.log(JSON.stringify(await hook(JSON.parse(raw), root)));
    } catch { console.log(JSON.stringify(deny('Attachment hook input/state is invalid. Stop and investigate; no browser write permitted.'))); }
    return;
  }
  if (command === 'enable') { activate(root, options.session); console.log(JSON.stringify({ status: 'active', sessionHash: digest(options.session) })); return; }
  if (command === 'release') { release(root, options.session, options['authorization-ref']); console.log(JSON.stringify({ status: 'released' })); return; }
  if (!['check', 'apply'].includes(command) || !options.task || !options.session || !options.credentials) fail('args', 'Use check|apply --task <json> --session <current-id> --credentials <path>; or enable/release --session <id>.');
  const task = load(options.task); if (!task) fail('task', 'Task file was not found.');
  validate(task, command === 'apply'); activate(root, options.session, digest(task));
  const guard = new Guard({ stateDir: root, api: new FeishuAPI({ credentialPath: options.credentials }) });
  console.log(JSON.stringify(await guard[command](task)));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(JSON.stringify({ status: 'stopped', kind: e.kind || 'unknown', message: e instanceof GuardError ? e.message : 'Unexpected local failure; preserve state and investigate.', browserFallback: false })); process.exitCode = 1; });
}
