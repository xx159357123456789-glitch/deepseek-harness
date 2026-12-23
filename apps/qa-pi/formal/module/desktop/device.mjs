import { pathToFileURL } from 'node:url';
import { SITE_ORIGIN } from './site-origin.mjs';
import { MODEL_ID } from '../backend/team-relay/index.mjs';

const RELAY_ROOT = '/hermes-qa/device/';
const UPSTREAM = 'https://cc-api.newidea.pro/v1/chat/completions';
const MAX_CHUNK_BYTES = 40_000;
const MAX_REQUEST_MS = 110_000;

const resolveOrigin = value => {
  if (typeof value !== 'string' || !value) throw new Error('site_origin_not_configured');
  const url = new URL(value);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new Error('relay_must_use_https');
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('invalid_relay_origin');
  if (!local && (!SITE_ORIGIN || value !== SITE_ORIGIN || url.origin !== SITE_ORIGIN)) throw new Error('relay_host_not_allowed');
  return url.origin;
};

/**
 * Creates an employee-device client. The supplier credential is supplied only here and is never sent to the relay.
 * @param {{relayOrigin: string, apiKey: string, relayAuth?: string, fetchImpl?: typeof fetch}} options
 */
export function createDeviceClient({ relayOrigin, apiKey, relayAuth, fetchImpl = fetch }) {
  const base = resolveOrigin(relayOrigin);
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw new Error('supplier_credential_required');
  const localRelay = ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(base).hostname);
  if (!localRelay && (typeof relayAuth !== 'string' || !relayAuth.includes(':'))) throw new Error('website_auth_required');
  const relayAuthorization = !localRelay && relayAuth ? `Basic ${Buffer.from(relayAuth).toString('base64')}` : undefined;
  let deviceToken;
  let stopped = false;
  let currentAbort;
  let currentMonitorAbort;
  let retryTimer;
  let retryResolve;

  const callRelay = async (path, body, token = deviceToken, signal) => {
    const headers = { 'content-type': 'application/json' };
    if (token) headers['x-hermes-device-token'] = token;
    if (relayAuthorization) headers.authorization = relayAuthorization;
    const response = await fetchImpl(`${base}${RELAY_ROOT}${path}`, {
      method: 'POST', headers, body: JSON.stringify(body), redirect: 'error', signal,
    });
    if (response.status >= 300 && response.status < 400) throw new Error('relay_redirect_rejected');
    return response;
  };

  const register = async () => {
    const response = await callRelay('register', {}, undefined);
    if (!response.ok) throw new Error('device_registration_failed');
    const result = await response.json();
    if (typeof result.code !== 'string' || typeof result.deviceToken !== 'string') throw new Error('invalid_registration_response');
    deviceToken = result.deviceToken;
    return { code: result.code, expiresInMs: result.expiresInMs };
  };

  const execute = async (task, onStatus) => {
    let sequence = 0;
    let status = 'complete';
    const upstreamAbort = new AbortController();
    const monitorAbort = new AbortController();
    currentAbort = upstreamAbort;
    currentMonitorAbort = monitorAbort;
    const timeLeft = Number.isFinite(task.expiresAt) ? Math.max(1_000, task.expiresAt - Date.now()) : MAX_REQUEST_MS;
    const timeout = setTimeout(() => upstreamAbort.abort(), Math.min(MAX_REQUEST_MS, timeLeft));
    const monitor = (async () => {
      while (!stopped && !monitorAbort.signal.aborted) {
        const response = await callRelay('poll', { watch: task.id }, deviceToken, monitorAbort.signal);
        if (!response.ok) throw new Error('relay_watch_failed');
        const event = await response.json();
        if (event.type === 'closed') { upstreamAbort.abort(); return; }
      }
    })().catch(() => { if (!stopped) upstreamAbort.abort(); });

    try {
      const requestBody = { ...task.body, model: MODEL_ID, stream: true };
      delete requestBody.api_key;
      delete requestBody.authorization;
      delete requestBody.base_url;
      delete requestBody.url;
      const upstream = await fetchImpl(UPSTREAM, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json', accept: 'text/event-stream' },
        body: JSON.stringify(requestBody), signal: upstreamAbort.signal, redirect: 'error',
      });
      if (upstream.status >= 300 && upstream.status < 400) throw new Error('supplier_redirect_rejected');
      if (!upstream.ok || !upstream.body) throw new Error('supplier_request_failed');
      const reader = upstream.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        for (let offset = 0; offset < value.byteLength; offset += MAX_CHUNK_BYTES) {
          const data = Buffer.from(value.subarray(offset, Math.min(offset + MAX_CHUNK_BYTES, value.byteLength))).toString('base64');
          const ack = await callRelay('chunk', { id: task.id, sequence, data });
          if (!ack.ok) { upstreamAbort.abort(); throw new Error('relay_chunk_rejected'); }
          const result = await ack.json();
          if (result.nextSequence !== sequence + 1) { upstreamAbort.abort(); throw new Error('relay_sequence_mismatch'); }
          sequence += 1;
        }
      }
    } catch {
      status = stopped ? 'cancelled' : 'failed';
      if (!stopped) onStatus('request_failed');
    } finally {
      clearTimeout(timeout);
      monitorAbort.abort();
      if (currentAbort === upstreamAbort) currentAbort = undefined;
      if (currentMonitorAbort === monitorAbort) currentMonitorAbort = undefined;
    }
    await monitor;
    await callRelay('finish', { id: task.id, sequence, status }).catch(() => {});
  };

  const pause = milliseconds => new Promise(resolve => {
    retryResolve = resolve;
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      retryResolve = undefined;
      resolve();
    }, milliseconds);
  });

  const run = async ({ onPairingCode = () => {}, onStatus = () => {} } = {}) => {
    let backoff = 500;
    while (!stopped) {
      try {
        if (!deviceToken) {
          const registered = await register();
          onPairingCode(registered.code, registered.expiresInMs);
        }
        currentAbort = new AbortController();
        let poll;
        try { poll = await callRelay('poll', {}, deviceToken, currentAbort.signal); }
        finally { currentAbort = undefined; }
        if (stopped) break;
        if (poll.status === 401 || poll.status === 410) {
          deviceToken = undefined;
          onStatus('pairing_expired');
          continue;
        }
        if (poll.status === 204) continue;
        if (!poll.ok) throw new Error('device_poll_failed');
        const task = await poll.json();
        if (task.type === 'paired') { onStatus('paired'); backoff = 500; continue; }
        if (task.type !== 'request' || task.model !== MODEL_ID || !task.id || !task.body || typeof task.body !== 'object') {
          onStatus('rejected_invalid_task');
          continue;
        }
        await execute(task, onStatus);
        backoff = 500;
      } catch (error) {
        if (stopped) break;
        if (['relay_redirect_rejected', 'relay_host_not_allowed', 'invalid_relay_origin', 'supplier_redirect_rejected', 'website_auth_required', 'supplier_credential_required'].includes(error.message)) throw error;
        onStatus('reconnecting');
        await pause(backoff);
        backoff = Math.min(backoff * 2, 30_000);
      }
    }
  };

  return {
    register,
    run,
    stop() {
      if (stopped) return;
      stopped = true;
      currentAbort?.abort();
      currentMonitorAbort?.abort();
      if (retryTimer) clearTimeout(retryTimer);
      retryResolve?.();
      if (deviceToken) void callRelay('poll', { offline: true }).catch(() => {});
    },
    get connected() { return Boolean(deviceToken) && !stopped; },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const relayOrigin = SITE_ORIGIN;
  const relayAuth = process.env.TEAM_RELAY_AUTH;
  const apiKey = process.env.SQTL_GLM_KEY;
  if (!apiKey) {
    process.stderr.write('缺少本机受控注入的 SQTL_GLM_KEY。请联系管理员配置后重新启动，不要将密钥填入命令行。\n');
    process.exitCode = 2;
  } else {
    try {
      const client = createDeviceClient({ relayOrigin, relayAuth, apiKey });
      process.once('SIGINT', () => { client.stop(); process.exitCode = 0; });
      process.once('SIGTERM', () => { client.stop(); process.exitCode = 0; });
      client.run({
        onPairingCode: (code, expiresInMs) => process.stdout.write(`请在已登录的答疑网页中输入配对码：${code}（${Math.floor(expiresInMs / 1000)} 秒内有效）\n`),
        onStatus: status => {
          const messages = {
            paired: '设备已配对。',
            pairing_expired: '配对已失效，将生成新配对码，请重新在网页绑定。',
            reconnecting: '连接中断，正在自动重连；不会重发旧请求。',
            rejected_invalid_task: '收到不支持的请求，已拒绝。',
            request_failed: '本次请求失败，未自动重发。',
          };
          process.stdout.write(`${messages[status] || status}\n`);
        },
      }).catch(() => { process.stderr.write('中转服务已停止。请检查本机配置和网络后重新启动并重新配对。\n'); process.exitCode = 1; });
    } catch {
      process.stderr.write('本机中转配置无效。请检查正式站地址和受控注入的凭据，不要在命令行输入密钥。\n');
      process.exitCode = 2;
    }
  }
}
