/* mimic-original/api.js · 同源代理客户端（JSON / SSE / 中止 / 超时）
   前端只调 /api/mimic/original/*（工单：真库接口经方案台服务端代理）。 */

const BASE = '/api/mimic/original';

/** JSON 请求（30s 超时；错误带上游状态供转译层用） */
export async function moJson(path, { method = 'POST', body, signal, timeoutMs = 30000 } = {}) {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) throw abortError();
    signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    if (!res.ok) {
      let message = '';
      try {
        const j = await res.json();
        message = j && j.message ? j.message : j && j.error ? j.error : '';
      } catch {
        /* 非 JSON 错误体 */
      }
      const err = new Error(message || `上游请求失败（${res.status}）`);
      err.upstreamStatus = res.status;
      throw err;
    }
    return await res.json();
  } catch (err) {
    if (err.name === 'AbortError' && !signal?.aborted && !timer._fired) {
      // 本地超时（非用户中止）
      const e = new Error('上游服务超时');
      e.upstreamStatus = 504;
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

function abortError() {
  const e = new Error('aborted');
  e.name = 'AbortError';
  return e;
}

/** 纯文本请求（/api/code/*.R 返回 text/plain，不能按 JSON 解析——打回工单缺陷 3） */
export async function moText(path, { signal, timeoutMs = 30000 } = {}) {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) throw abortError();
    signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(BASE + path, { method: 'GET', signal: ctrl.signal });
    if (!res.ok) {
      const err = new Error(`上游请求失败（${res.status}）`);
      err.upstreamStatus = res.status;
      throw err;
    }
    return await res.text();
  } catch (err) {
    if (err.name === 'AbortError' && !signal?.aborted) {
      const e = new Error('上游服务超时');
      e.upstreamStatus = 504;
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/**
 * SSE 消费（subgroup/sensitivity）：fetch + reader，逐行 data: 解析。
 * onEvent(event) 回调每个事件；返回最终结果对象。支持外部 signal 中止。
 */
/** 二进制下载（⑰① 钉死）：download-report 返回 application/zip——必须按 blob() 读，
    绝不能走 moJson 的 res.json()（二进制会被 JSON 解析破坏/丢弃）。
    返回 { blob, filename }；filename 优先取 content-disposition，兜底固定可读 .zip 名。 */
export async function downloadBlob(path, { body, signal, timeoutMs = 600000 } = {}) {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) throw abortError();
    signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    // path 允许绝对 URL（测试注入 mock server）；相对路径拼 BASE（浏览器同源代理）
    const target = /^https?:\/\//i.test(path) ? path : BASE + path;
    const res = await fetch(target, {
      method: 'POST',
      headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    if (!res.ok) {
      let message = '';
      try {
        const j = await res.json();
        message = j && j.message ? j.message : j && j.error ? j.error : '';
      } catch { /* 错误体可能非 JSON */ }
      const err = new Error(message || `上游请求失败（${res.status}）`);
      err.upstreamStatus = res.status;
      throw err;
    }
    const blob = await res.blob();
    const cd = res.headers.get('content-disposition') || '';
    const mFile = cd.match(/filename\*?=(?:"([^"]+)"|([^;\s]+))/i);
    const filename = (mFile && (mFile[1] || mFile[2])) || 'mimic-analysis-report.zip';
    return { blob, filename };
  } catch (err) {
    if (err.name === 'AbortError' && !signal?.aborted && !timer._fired) {
      const e = new Error('上游服务超时');
      e.upstreamStatus = 504;
      throw e;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/** SSE/纯 JSON 响应文本 → 最终结果对象（⑯② 钉死）：
    subgroup/sensitivity 为原站伪 SSE 怪癖——服务端返回裸 JSON（无 data: 行），旧实现只认 `data: ` 前缀
    导致 result=null → 上层 throw「上游未返回结果」→ 页面误报上游不可用。
    语义：SSE 文本 → 最后一个非 progress 事件（error 事件 throw）；裸 JSON → 整体作为 result；空/垃圾 → null。 */
export function parseSseOrJson(text) {
  const raw = String(text || '');
  if (!raw.trim()) return null;
  let result = null;
  let hadData = false;
  for (const line of raw.split('\n')) {
    if (!line.startsWith('data: ')) continue;
    hadData = true;
    const payload = line.slice(6);
    if (payload === '[DONE]') continue;
    let event;
    try {
      event = JSON.parse(payload);
    } catch {
      continue;
    }
    if (event.type === 'progress') continue;
    if (event.type === 'error') {
      const err = new Error(event.message || '分析失败');
      err.upstreamBusiness = true;
      throw err;
    }
    result = event;
  }
  if (hadData) return result;
  // 无 data: 行 → 原站伪 SSE 形态：整体为裸 JSON
  try {
    const obj = JSON.parse(raw);
    if (obj && typeof obj === 'object') {
      if (obj.type === 'error') {
        const err = new Error(obj.message || '分析失败');
        err.upstreamBusiness = true;
        throw err;
      }
      return obj;
    }
    return null;
  } catch (e) {
    if (e && e.upstreamBusiness) throw e;
    return null;
  }
}

export async function moSse(path, { body, signal, onEvent } = {}) {
  const res = await fetch(BASE + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });
  if (!res.ok) {
    const err = new Error(`上游请求失败（${res.status}）`);
    err.upstreamStatus = res.status;
    throw err;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    // 流式 progress 事件照旧即时上抛（页面进度条）
    for (const line of buf.split('\n')) {
      if (!line.startsWith('data: ')) continue;
      const payload = line.slice(6);
      if (payload === '[DONE]') continue;
      try {
        const event = JSON.parse(payload);
        if (event && event.type === 'progress' && onEvent) onEvent(event);
      } catch { /* 非 JSON 行忽略 */ }
    }
  }
  // ⑯② 统一由 parseSseOrJson 处理（SSE / 裸 JSON 双形态兼容）
  return parseSseOrJson(buf);
}

export const moApi = {
  batchScanSse: (body, opt) => moSse('/api/exposure/batch-scan', { body, timeoutGuard: true, ...opt }),
  calculatePopulationSize: (body, opt) => moJson('/api/calculate-population-size', { body, ...opt }),
  patientsRandom: (body, opt) => moJson('/api/patients/random', { body, ...opt }),
  sessionInit: (body, opt) => moJson('/api/session/init', { body, ...opt }),
  exportPatientData: (body, opt) => moJson('/api/session/export-patient-data', { body, ...opt }),
  table1: (body, opt) => moJson('/api/table1/stream', { body, timeoutMs: 600000, ...opt }),
  cox: (body, opt) => moJson('/api/cox/stream', { body, timeoutMs: 600000, ...opt }),
  rcs: (body, opt) => moJson('/api/rcs/stream', { body, timeoutMs: 600000, ...opt }),
  subgroupSse: (body, opt) => moSse('/api/subgroup/stream', { body, ...opt }),
  sensitivitySse: (body, opt) => moSse('/api/sensitivity/stream', { body, ...opt }),
  codeR: (name, opt) => moText(`/api/code/${name}`, { timeoutMs: 30000, ...opt }),
  downloadReport: (body, opt) => downloadBlob('/api/download-report', { body, timeoutMs: 600000, ...opt }),
  procedureCategories: (opt) => moJson('/api/procedure-categories', { method: 'GET', ...opt }),
  diagnosisCategories: (opt) => moJson('/api/diagnosis-categories', { method: 'GET', ...opt }),
  analyzeIcd: (body, opt) => moJson('/api/analyze-icd', { body, ...opt }),
  exposures: (opt) => moJson('/exposures', { method: 'GET', ...opt }),
};

export default moApi;
