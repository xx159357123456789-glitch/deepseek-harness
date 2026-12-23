const LOCAL_AGENT = 'http://127.0.0.1:18179';
const REQUEST_MARKER = { 'content-type': 'application/json', 'x-sqtl-request': '1' };

function base64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + 0x8000)));
  return btoa(binary);
}

function wait(milliseconds, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason || new Error('aborted'));
    const timer = setTimeout(done, milliseconds);
    function done() { signal.removeEventListener('abort', abort); resolve(); }
    function abort() { clearTimeout(timer); signal.removeEventListener('abort', abort); reject(signal.reason || new Error('aborted')); }
    signal.addEventListener('abort', abort, { once: true });
  });
}

/** Binds and runs the pre-authorized local agent only through the authenticated workspace session. */
export function createDeviceLink({ teamRequest, fetchImpl = fetch, onStatus = () => {}, heartbeatMs = 10_000 } = {}) {
  if (typeof teamRequest !== 'function') throw new TypeError('TEAM_REQUEST_REQUIRED');
  if (!Number.isInteger(heartbeatMs) || heartbeatMs < 2_000 || heartbeatMs > 20_000) throw new TypeError('HEARTBEAT_INTERVAL_INVALID');
  let stopped = false;
  let linked = false;
  let running;
  let activeController;
  let pollController;
  let attemptController;
  let backoff = 500;
  const stopController = new AbortController();

  const localRequest = async (path, body, signal) => {
    const response = await fetchImpl(`${LOCAL_AGENT}${path}`, {
      method: 'POST', headers: REQUEST_MARKER, body: JSON.stringify(body), credentials: 'omit', redirect: 'error', cache: 'no-store', signal,
    });
    if (!response.ok) throw new Error(`local_agent_${response.status}`);
    return response;
  };

  const prove = async (notify, signal) => {
    if (notify) onStatus('connecting');
    const issued = await teamRequest('/hermes-qa/relay/device-challenge', { method: 'POST', body: '{}', signal });
    const proof = await localRequest('/v1/sign', { challenge: issued.challenge }, signal);
    const signed = await proof.json();
    if (typeof signed.signature !== 'string') throw new Error('device_proof_invalid');
    const binding = await teamRequest('/hermes-qa/relay/device-bind', { method: 'POST', body: JSON.stringify({ challenge: issued.challenge, signature: signed.signature }), signal });
    if (binding?.paired !== true) throw new Error('device_binding_rejected');
    linked = true;
    if (notify) onStatus('connected');
  };

  const offline = async () => {
    linked = false;
    pollController?.abort(new Error('device_unavailable'));
    activeController?.abort(new Error('device_unavailable'));
    await teamRequest('/hermes-qa/relay/browser-offline', { method: 'POST', body: '{}' }).catch(() => {});
  };

  const finishTask = async (task, status, sequence) => {
    await teamRequest('/hermes-qa/relay/browser-finish', { method: 'POST', body: JSON.stringify({ id: task.id, sequence, status }) }).catch(() => {});
  };

  const executeTask = async (task, signal) => {
    let sequence = 0;
    let status = 'complete';
    const controller = new AbortController();
    activeController = controller;
    const abort = () => controller.abort(signal.reason || new Error('stopped'));
    signal.addEventListener('abort', abort, { once: true });
    try {
      const response = await localRequest('/v1/execute', { id: task.id, payload: task.payload, signature: task.signature }, controller.signal);
      if (!response.body) throw new Error('local_agent_stream_missing');
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        for (let offset = 0; offset < value.byteLength; offset += 40_000) {
          const data = base64(value.subarray(offset, Math.min(value.byteLength, offset + 40_000)));
          await teamRequest('/hermes-qa/relay/browser-chunk', { method: 'POST', body: JSON.stringify({ id: task.id, sequence, data }), signal });
          sequence += 1;
        }
      }
    } catch {
      status = stopped || !linked ? 'cancelled' : 'failed';
      if (!stopped && linked) onStatus('request_failed');
    } finally {
      signal.removeEventListener('abort', abort);
      if (activeController === controller) activeController = undefined;
      await finishTask(task, status, sequence);
    }
  };

  const poll = async signal => {
    while (!stopped && linked && !signal.aborted) {
      const controller = new AbortController();
      pollController = controller;
      const abort = () => controller.abort(signal.reason || new Error('attempt_ended'));
      signal.addEventListener('abort', abort, { once: true });
      try {
        const result = await teamRequest('/hermes-qa/relay/browser-poll', { method: 'POST', body: '{}', signal: controller.signal });
        if (result.task) await executeTask(result.task, signal);
      } finally {
        signal.removeEventListener('abort', abort);
        if (pollController === controller) pollController = undefined;
      }
    }
  };

  const heartbeat = async signal => {
    while (!stopped && linked && !signal.aborted) {
      await wait(heartbeatMs, signal);
      await prove(false, signal);
    }
  };

  const run = async () => {
    while (!stopped) {
      const attempt = new AbortController();
      attemptController = attempt;
      const stopAttempt = () => attempt.abort(stopController.signal.reason || new Error('stopped'));
      stopController.signal.addEventListener('abort', stopAttempt, { once: true });
      try {
        await prove(true, attempt.signal);
        backoff = 500;
        await Promise.all([poll(attempt.signal), heartbeat(attempt.signal)]);
      } catch {
        attempt.abort(new Error('connection_attempt_ended'));
        if (stopped) break;
        await offline();
        onStatus('reconnecting');
        try { await wait(backoff, stopController.signal); }
        catch { break; }
        backoff = Math.min(backoff * 2, 30_000);
      } finally {
        stopController.signal.removeEventListener('abort', stopAttempt);
        if (attemptController === attempt) attemptController = undefined;
      }
    }
  };

  return Object.freeze({
    start() {
      if (!running && !stopped) running = run();
      return running;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      stopController.abort(new Error('stopped'));
      attemptController?.abort(new Error('stopped'));
      pollController?.abort(new Error('stopped'));
      activeController?.abort(new Error('stopped'));
      void offline();
      onStatus('disconnected');
    },
  });
}
