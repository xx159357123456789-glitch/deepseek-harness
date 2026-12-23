import { createHash, createPrivateKey, createPublicKey, randomBytes, sign, timingSafeEqual, verify } from 'node:crypto';

const MODEL = 'glm-5.3-flash';
const CODE_TTL_MS = 120_000;
const REQUEST_TTL_MS = 120_000;
const DEVICE_TTL_MS = 35_000;
const POLL_WAIT_MS = 20_000;
const MAX_BODY_BYTES = 1_048_576;
const SSE_HEADERS = { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform' };

const asBytes = value => new TextEncoder().encode(value);
const json = (res, status, data) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
};
const validIdentity = value => typeof value === 'string' && value.length > 0 && value.length <= 256;
const validCode = value => typeof value === 'string' && /^[A-Z0-9]{20}$/.test(value);
const equalSecret = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};
const newToken = () => randomBytes(32).toString('base64url');
const newCode = () => randomBytes(15).toString('base64url').replaceAll('-', 'A').replaceAll('_', 'B').toUpperCase().slice(0, 20);
const errorResponse = (status, code) => new Response(JSON.stringify({ error: { message: code } }), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error('body_too_large');
    chunks.push(chunk);
  }
  const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error('invalid_json');
  return parsed;
}

/**
 * Creates the cloud-side relay for pre-registered employee devices. The caller must pass identity only from its verified login session.
 * Device challenges are one-use and session-bound; browser-delivered tasks require the configured signing key.
 * @param {{pairingTtlMs?: number, requestTtlMs?: number, pollWaitMs?: number, deviceTtlMs?: number, trustedDeviceKeys?: Record<string, string>|Map<string, string>, taskSigningKey?: string}} options
 */
export function createRelay({ pairingTtlMs = CODE_TTL_MS, requestTtlMs = REQUEST_TTL_MS, pollWaitMs = POLL_WAIT_MS, deviceTtlMs = DEVICE_TTL_MS, trustedDeviceKeys = {}, taskSigningKey } = {}) {
  const pairings = new Map();
  const devices = new Map();
  const byIdentity = new Map();
  const challenges = new Map();
  const trustedKeys = trustedDeviceKeys instanceof Map ? trustedDeviceKeys : new Map(Object.entries(trustedDeviceKeys));
  for (const [userId, key] of trustedKeys) {
    if (!validIdentity(userId) || typeof key !== 'string' || !/^[A-Za-z0-9_-]{40,256}$/u.test(key)) throw new TypeError('TRUSTED_DEVICE_KEYS_INVALID');
    try {
      if (createPublicKey({ key: Buffer.from(key, 'base64url'), format: 'der', type: 'spki' }).asymmetricKeyType !== 'ed25519') throw new Error();
    } catch { throw new TypeError('TRUSTED_DEVICE_KEYS_INVALID'); }
  }
  const taskSigningPrivateKey = taskSigningKey === undefined ? null : (() => {
    if (typeof taskSigningKey !== 'string' || !/^[A-Za-z0-9_-]{40,256}$/u.test(taskSigningKey)) throw new TypeError('TASK_SIGNING_KEY_INVALID');
    const key = createPrivateKey({ key: Buffer.from(taskSigningKey, 'base64url'), format: 'der', type: 'pkcs8' });
    if (key.asymmetricKeyType !== 'ed25519') throw new TypeError('TASK_SIGNING_KEY_INVALID');
    return key;
  })();
  const tasks = new Map();

  const queueTask = device => {
    const task = device.waiters.shift();
    task?.();
  };

  const waitForDevice = (device, req, res) => new Promise(resolve => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      req.off('aborted', finish);
      res.off('close', onClose);
      const index = device.waiters.indexOf(finish);
      if (index >= 0) device.waiters.splice(index, 1);
      resolve();
    };
    const onClose = () => { if (!res.writableEnded) finish(); };
    const timer = setTimeout(finish, pollWaitMs);
    device.waiters.push(finish);
    req.once('aborted', finish);
    res.once('close', onClose);
  });

  const removeTask = task => {
    clearTimeout(task.timeout);
    task.removeAbort?.();
    task.device.queue = task.device.queue.filter(queued => queued !== task);
  };

  const markOffline = (device, reason = 'device_offline') => {
    device.online = false;
    devices.delete(device.token);
    if (device.userId) byIdentity.delete(identityKey(device.userId, device.sessionId));
    for (const [code, pairing] of pairings) if (pairing.device === device) pairings.delete(code);
    for (const [id, task] of tasks) if (task.device === device) {
      tasks.delete(id);
      removeTask(task);
      task.fail(reason);
    }
    device.queue.length = 0;
    device.waiters.splice(0).forEach(resolve => resolve());
  };

  const expire = () => {
    const now = Date.now();
    for (const [code, item] of pairings) if (item.expiresAt <= now) pairings.delete(code);
    for (const [challenge, item] of challenges) if (item.expiresAt <= now) challenges.delete(challenge);
    for (const [id, task] of tasks) if (task.expiresAt <= now) {
      tasks.delete(id);
      removeTask(task);
      task.fail('request_timeout');
      queueTask(task.device);
    }
    for (const device of devices.values()) if (device.lastSeen + deviceTtlMs <= now) markOffline(device);
  };

  const relayHandler = async (req, res, pathname, { userId, sessionId } = {}) => {
    if (pathname !== '/hermes-qa/relay/pair') return false;
    if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' });
    if (!validIdentity(userId) || !validIdentity(sessionId)) return json(res, 401, { error: 'unauthenticated' });
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'json_required' });
    let body;
    try { body = await readJson(req); } catch { return json(res, 400, { error: 'invalid_request' }); }
    if (Object.keys(body).length !== 1 || !validCode(body.code)) return json(res, 400, { error: 'invalid_pairing_code' });
    expire();
    if (byIdentity.has(identityKey(userId, sessionId))) return json(res, 409, { error: 'already_paired' });
    const pending = pairings.get(body.code);
    if (!pending) return json(res, 404, { error: 'pairing_unavailable' });
    if (pending.userId) return json(res, 409, { error: 'code_already_used' });
    pending.userId = userId;
    pending.sessionId = sessionId;
    pending.pairedAt = Date.now();
    pending.device.userId = userId;
    pending.device.sessionId = sessionId;
    pending.device.online = true;
    pending.device.paired = true;
    byIdentity.set(identityKey(userId, sessionId), pending.device);
    pending.device.lastSeen = Date.now();
    pending.device.waiters.splice(0).forEach(resolve => resolve());
    return json(res, 200, { status: 'paired' });
  };

  const deviceHandler = async (req, res, pathname) => {
    if (!pathname.startsWith('/hermes-qa/device/')) return false;
    const route = pathname.slice('/hermes-qa/device/'.length);
    if (!['register', 'poll', 'chunk', 'finish'].includes(route)) return json(res, 404, { error: 'device_route_not_found' });
    if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed' });
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'json_required' });
    let body;
    try { body = await readJson(req); } catch { return json(res, 400, { error: 'invalid_request' }); }
    expire();

    if (route === 'register') {
      if (Object.keys(body).length !== 0) return json(res, 400, { error: 'invalid_request' });
      let code;
      do { code = newCode(); } while (pairings.has(code));
      const deviceToken = newToken();
      const device = { token: deviceToken, lastSeen: Date.now(), online: true, paired: false, userId: null, sessionId: null, queue: [], waiters: [] };
      devices.set(deviceToken, device);
      pairings.set(code, { device, expiresAt: Date.now() + pairingTtlMs });
      return json(res, 201, { code, deviceToken, expiresInMs: pairingTtlMs });
    }

    const token = req.headers['x-hermes-device-token'];
    const device = typeof token === 'string' && [...devices.values()].find(item => equalSecret(item.token, token));
    if (!device || !device.online) return json(res, 401, { error: 'device_auth_required' });
    device.lastSeen = Date.now();

    if (route === 'poll') {
      if (Object.keys(body).length === 1 && body.offline === true) {
        markOffline(device);
        return json(res, 200, { status: 'offline' });
      }
      if (Object.keys(body).length === 1 && typeof body.watch === 'string') {
        if (!device.paired) return json(res, 403, { error: 'device_not_paired' });
        const watched = tasks.get(body.watch);
        if (watched && watched.device !== device) return json(res, 404, { error: 'request_unavailable' });
        if (!watched) return json(res, 200, { type: 'closed' });
        await waitForDevice(device, req, res);
        if (res.destroyed) return;
        return json(res, 200, { type: tasks.has(body.watch) ? 'waiting' : 'closed' });
      }
      if (Object.keys(body).length !== 0) return json(res, 400, { error: 'invalid_request' });
      if (!device.paired) {
        const entry = [...pairings.values()].find(item => item.device === device);
        if (!entry || entry.expiresAt <= Date.now()) return json(res, 410, { error: 'pairing_expired' });
        await waitForDevice(device, req, res);
        if (res.destroyed) return;
        if (!device.paired) return json(res, 204, {});
        return json(res, 200, { type: 'paired' });
      }
      if (device.queue.length) {
        const task = device.queue.shift();
        task.delivered = true;
        task.sequence = 0;
        return json(res, 200, { type: 'request', id: task.id, model: MODEL, body: task.body, expiresAt: task.expiresAt });
      }
      await waitForDevice(device, req, res);
      if (res.destroyed) return;
      const task = device.queue.shift();
      if (!task) return json(res, 204, {});
      task.delivered = true;
      task.sequence = 0;
      return json(res, 200, { type: 'request', id: task.id, model: MODEL, body: task.body, expiresAt: task.expiresAt });
    }

    if (!device.paired) return json(res, 403, { error: 'device_not_paired' });
    const task = tasks.get(body.id);
    if (!task || task.device !== device || !task.delivered || task.expiresAt <= Date.now()) return json(res, 410, { error: 'request_unavailable' });

    if (route === 'chunk') {
      if (Object.keys(body).sort().join(',') !== 'data,id,sequence' || !Number.isSafeInteger(body.sequence) || body.sequence !== task.sequence || typeof body.data !== 'string' || body.data.length > 65_536) return json(res, 409, { error: 'sequence_or_chunk_invalid' });
      let bytes;
      try { bytes = Buffer.from(body.data, 'base64'); if (bytes.toString('base64') !== body.data) throw new Error(); } catch { return json(res, 400, { error: 'invalid_chunk' }); }
      task.sequence += 1;
      task.controller.enqueue(bytes);
      return json(res, 200, { nextSequence: task.sequence });
    }

    if (Object.keys(body).sort().join(',') !== 'id,sequence,status' || !Number.isSafeInteger(body.sequence) || body.sequence !== task.sequence || !['complete', 'failed', 'cancelled'].includes(body.status)) return json(res, 409, { error: 'finish_invalid' });
    tasks.delete(task.id);
    removeTask(task);
    if (body.status === 'complete') {
      task.controller.close();
    } else {
      task.fail(body.status === 'cancelled' ? 'request_cancelled' : 'device_request_failed');
    }
    queueTask(device);
    return json(res, 200, { status: 'finished', nextSequence: task.sequence });
  };

  const beginDeviceBinding = async ({ userId, sessionId }) => {
    if (!validIdentity(userId) || !validIdentity(sessionId) || !taskSigningPrivateKey || !trustedKeys.has(userId)) return null;
    expire();
    const challenge = randomBytes(32).toString('base64url');
    challenges.set(challenge, { userId, sessionId, expiresAt: Date.now() + pairingTtlMs });
    return { challenge, expiresInMs: pairingTtlMs };
  };

  const completeDeviceBinding = async ({ userId, sessionId, challenge, signature }) => {
    if (!validIdentity(userId) || !validIdentity(sessionId) || typeof challenge !== 'string' || typeof signature !== 'string') return false;
    const pending = challenges.get(challenge);
    challenges.delete(challenge);
    if (!pending || pending.expiresAt <= Date.now() || pending.userId !== userId || pending.sessionId !== sessionId) return false;
    const encodedKey = trustedKeys.get(userId);
    if (!encodedKey || !/^[A-Za-z0-9_-]{86}$/u.test(signature)) return false;
    try {
      const publicKey = createPublicKey({ key: Buffer.from(encodedKey, 'base64url'), format: 'der', type: 'spki' });
      if (!verify(null, Buffer.from(challenge), publicKey, Buffer.from(signature, 'base64url'))) return false;
    } catch { return false; }
    const key = identityKey(userId, sessionId);
    const existing = byIdentity.get(key);
    if (existing?.online) {
      existing.lastSeen = Date.now();
      return true;
    }
    const device = { token: newToken(), lastSeen: Date.now(), online: true, paired: true, userId, sessionId, deviceKey: encodedKey, queue: [], waiters: [] };
    devices.set(device.token, device);
    byIdentity.set(key, device);
    return true;
  };

  const browserPoll = async ({ userId, sessionId, req, res }) => {
    if (!validIdentity(userId) || !validIdentity(sessionId)) return { status: 401, error: 'unauthenticated' };
    expire();
    const device = byIdentity.get(identityKey(userId, sessionId));
    if (!device?.online || device.deviceKey !== trustedKeys.get(userId)) return { status: 503, error: 'device_offline' };
    if (!device.queue.length) {
      await waitForDevice(device, req, res);
      if (res.destroyed) return null;
    }
    const task = device.queue.shift();
    if (!task) return { task: null };
    if (!task.payload || !task.signature) return { status: 503, error: 'task_signing_unavailable' };
    task.delivered = true;
    task.sequence = 0;
    return { task: { id: task.id, payload: task.payload, signature: task.signature } };
  };

  const browserChunk = ({ userId, sessionId, id, sequence, data }) => {
    const device = validIdentity(userId) && validIdentity(sessionId) ? byIdentity.get(identityKey(userId, sessionId)) : null;
    if (!device?.online || device.deviceKey !== trustedKeys.get(userId)) return { status: 403, error: 'device_binding_required' };
    const task = tasks.get(id);
    if (!task || task.device !== device || !task.delivered || task.expiresAt <= Date.now()) return { status: 410, error: 'request_unavailable' };
    if (!Number.isSafeInteger(sequence) || sequence !== task.sequence || typeof data !== 'string' || data.length > 65_536) return { status: 409, error: 'sequence_or_chunk_invalid' };
    let bytes;
    try { bytes = Buffer.from(data, 'base64'); if (bytes.toString('base64') !== data) throw new Error(); } catch { return { status: 400, error: 'invalid_chunk' }; }
    task.sequence += 1;
    task.controller.enqueue(bytes);
    return { nextSequence: task.sequence };
  };

  const browserFinish = ({ userId, sessionId, id, sequence, status }) => {
    const device = validIdentity(userId) && validIdentity(sessionId) ? byIdentity.get(identityKey(userId, sessionId)) : null;
    if (!device?.online || device.deviceKey !== trustedKeys.get(userId)) return { status: 403, error: 'device_binding_required' };
    const task = tasks.get(id);
    if (!task || task.device !== device || !task.delivered || task.expiresAt <= Date.now()) return { status: 410, error: 'request_unavailable' };
    if (!Number.isSafeInteger(sequence) || sequence !== task.sequence || !['complete', 'failed', 'cancelled'].includes(status)) return { status: 409, error: 'finish_invalid' };
    tasks.delete(task.id);
    removeTask(task);
    if (status === 'complete') task.controller.close();
    else task.fail(status === 'cancelled' ? 'request_cancelled' : 'device_request_failed');
    queueTask(device);
    return { status: 'finished', nextSequence: task.sequence };
  };

  const browserOffline = ({ userId, sessionId }) => {
    if (!validIdentity(userId) || !validIdentity(sessionId)) return false;
    const device = byIdentity.get(identityKey(userId, sessionId));
    if (!device) return false;
    markOffline(device);
    return true;
  };

  const complete = ({ userId, sessionId, body, signal }) => {
    if (!validIdentity(userId) || !validIdentity(sessionId)) throw new TypeError('userId and sessionId are required');
    if (!body || Array.isArray(body) || typeof body !== 'object') throw new TypeError('body must be an object');
    if (body.model !== MODEL || ['api_key', 'authorization', 'base_url', 'url'].some(key => Object.hasOwn(body, key))) return Promise.resolve(errorResponse(400, 'unsupported_request'));
    if (Buffer.byteLength(JSON.stringify(body)) > MAX_BODY_BYTES) return Promise.resolve(errorResponse(413, 'request_too_large'));
    expire();
    const device = byIdentity.get(identityKey(userId, sessionId));
    if (!device?.online) return Promise.resolve(errorResponse(503, 'device_offline'));
    if (signal?.aborted) return Promise.resolve(errorResponse(499, 'request_cancelled'));
    const id = newToken();
    const stream = new ReadableStream({
      start(controller) {
        const issuedAt = Date.now();
        const expiresAt = issuedAt + requestTtlMs;
        const taskBody = structuredClone(body);
        const deviceKeyHash = createHash('sha256').update(Buffer.from(device.deviceKey || '', 'base64url')).digest('base64url');
        const payload = taskSigningPrivateKey ? JSON.stringify({ id, model: MODEL, body: taskBody, issuedAt, expiresAt, deviceKeyHash }) : null;
        const signature = payload ? sign(null, Buffer.from(payload), taskSigningPrivateKey).toString('base64url') : null;
        const task = { id, body: taskBody, device, controller, sequence: 0, delivered: false, expiresAt, payload, signature, fail(code) {
          try { controller.enqueue(asBytes(`data: ${JSON.stringify({ error: { message: code } })}\n\n`)); controller.close(); } catch {}
        } };
        tasks.set(id, task);
        device.queue.push(task);
        queueTask(device);
        const abort = () => {
          if (!tasks.delete(id)) return;
          removeTask(task);
          task.cancelled = true;
          task.fail('request_cancelled');
          queueTask(task.device);
        };
        signal?.addEventListener('abort', abort, { once: true });
        task.removeAbort = () => signal?.removeEventListener('abort', abort);
        task.timeout = setTimeout(() => {
          if (!tasks.delete(id)) return;
          removeTask(task);
          task.fail('request_timeout');
          queueTask(task.device);
        }, requestTtlMs);
      },
      cancel() {
        const task = tasks.get(id);
        if (task) {
          tasks.delete(id);
          removeTask(task);
          task.cancelled = true;
          task.fail('request_cancelled');
          queueTask(task.device);
        }
      },
    });
    return Promise.resolve(new Response(stream, { status: 200, headers: SSE_HEADERS }));
  };

  const status = async ({ userId, sessionId }) => {
    if (!validIdentity(userId) || !validIdentity(sessionId)) return { paired: false };
    expire();
    const device = byIdentity.get(identityKey(userId, sessionId));
    return { paired: Boolean(device?.online) };
  };

  const revoke = async ({ userId, sessionId }) => {
    if (!validIdentity(userId) || !validIdentity(sessionId)) return false;
    let revokedChallenge = false;
    for (const [challenge, pending] of challenges) {
      if (pending.userId === userId && pending.sessionId === sessionId) {
        challenges.delete(challenge);
        revokedChallenge = true;
      }
    }
    const device = byIdentity.get(identityKey(userId, sessionId));
    if (!device) return revokedChallenge;
    markOffline(device, 'pairing_revoked');
    return true;
  };

  return { relayHandler, deviceHandler, complete, status, revoke, beginDeviceBinding, completeDeviceBinding, browserPoll, browserChunk, browserFinish, browserOffline, supportsSemanticRoleIntent: true };
}

function identityKey(userId, sessionId) { return `${userId}\0${sessionId}`; }
export const MODEL_ID = MODEL;
