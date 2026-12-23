/* mimic-original/proxy.mjs · 原站同源代理（零依赖 node:http 生态）
   工单：MIMIC 原版复制层的数据通道——前端只调同源 /api/mimic/original/*，
   本模块按白名单转发到上游（默认 http://192.168.90.77:3006，env MIMIC_ORIGINAL_UPSTREAM 可覆盖）。
   纪律：
   - 只暴露工单白名单路径，其余 404；
   - 不记录请求/响应正文（不落患者数据）；日志只有 方法 路径 状态 耗时；
   - GET/POST/SSE/二进制下载全透传；客户端断开 → 中止上游（AbortController）；
   - 超时：普通接口 30s；/stream、download-report、xlsx 长任务 600s（原站 R 计算可达分钟级）；
   - /api/mimic/original/exposures：服务端拉取上游 xlsx 解析为 JSON，60s 短缓存，源变即过期重读。 */

import { parseExposureWorkbook } from './xlsx-reader.mjs';

const PROXY_PREFIX = '/api/mimic/original/';

/* 白名单：path → 允许的方法（'*' = GET/POST 都放行）。方法不匹配 → 405；不在名单 → 404。 */
const WHITELIST = new Map(
  [
    ['/api/exposure/batch-scan', ['POST']],
    ['/api/calculate-population-size', ['POST']],
    ['/api/patients/random', ['POST']],
    ['/api/session/init', ['POST']],
    ['/api/session/export-patient-data', ['POST']],
    ['/api/table1/stream', ['POST']],
    ['/api/cox/stream', ['POST']],
    ['/api/rcs/stream', ['POST']],
    ['/api/subgroup/stream', ['POST']],
    ['/api/sensitivity/stream', ['POST']],
    ['/api/code/r_table1.R', ['GET']],
    ['/api/code/r_survival.R', ['GET']],
    ['/api/code/r_subgroup.R', ['GET']],
    ['/api/code/r_sensitivity.R', ['GET']],
    ['/api/download-report', ['GET', 'POST']],
    ['/api/procedure-categories', ['GET']],
    ['/api/diagnosis-categories', ['GET']],
    ['/api/analyze-icd', ['POST']],
    ['/exposure_factors.xlsx', ['GET']],
  ].map(([p, m]) => [p, new Set(m)])
);

const LONG_PATHS = new Set([
  '/api/table1/stream',
  '/api/cox/stream',
  '/api/rcs/stream',
  '/api/subgroup/stream',
  '/api/sensitivity/stream',
  '/api/exposure/batch-scan',
  '/api/download-report',
  '/exposure_factors.xlsx',
]);

const SHORT_TIMEOUT_MS = Number(process.env.MIMIC_PROXY_TIMEOUT_MS || 30000);
const LONG_TIMEOUT_MS = Number(process.env.MIMIC_PROXY_STREAM_TIMEOUT_MS || 600000);
const EXPOSURE_CACHE_TTL_MS = Number(process.env.MIMIC_EXPOSURE_CACHE_TTL_MS || 60000);

export function resolveMimicUpstream(opts = {}) {
  const custom = opts.mimicOriginalUpstream || process.env.MIMIC_ORIGINAL_UPSTREAM || '';
  const base = String(custom || 'http://192.168.90.77:3006').replace(/\/$/, '');
  return base;
}

/** 是否本代理能处理的路径（供 serve.mjs 分流） */
export function isMimicOriginalPath(url) {
  return url === PROXY_PREFIX.slice(0, -1) || url.startsWith(PROXY_PREFIX);
}

export function createMimicOriginalProxy(opts = {}) {
  const upstreamBase = resolveMimicUpstream(opts);
  const fetchImpl = opts.mimicOriginalFetchImpl || fetch;
  const exposureTtl = Number(opts.mimicExposureCacheTtlMs || EXPOSURE_CACHE_TTL_MS);
  const shortTimeoutMs = Number(opts.mimicProxyShortTimeoutMs || SHORT_TIMEOUT_MS);
  const longTimeoutMs = Number(opts.mimicProxyLongTimeoutMs || LONG_TIMEOUT_MS);
  // 暴露清单缓存：{ at, data }；xlsx 以字节签名判断"源变重读"
  let exposureCache = null;
  let exposureCacheAt = 0;
  let exposureSourceSig = '';

  async function loadExposures(force = false) {
    const now = Date.now();
    if (!force && exposureCache && now - exposureCacheAt < exposureTtl) {
      return { ok: true, cached: true, ...exposureCache };
    }
    const buf = Buffer.from(await fetchUpstreamBuffer('/exposure_factors.xlsx', LONG_TIMEOUT_MS));
    const sig = buf.length + ':' + simpleHash(buf);
    if (!force && exposureCache && sig === exposureSourceSig) {
      // 源未变：只刷新时间戳，复用解析结果
      exposureCacheAt = now;
      return { ok: true, cached: true, ...exposureCache };
    }
    const parsed = parseExposureWorkbook(buf);
    exposureSourceSig = sig;
    exposureCache = { source: 'upstream', count: parsed.indicators.length, indicators: parsed.indicators };
    exposureCacheAt = now;
    return { ok: true, cached: false, ...exposureCache };
  }

  async function fetchUpstreamBuffer(path, timeoutMs) {
    const res = await fetchImpl(upstreamBase + path, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: '*/*' },
    });
    if (!res.ok) throw new Error(`上游 ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  }

  /** 返回 true = 已处理（含 404/405）；false = 不归本代理管 */
  async function handle(req, res, rawUrl, sendJson) {
    // rawUrl 可带查询串；白名单匹配用路径，转发时保留查询
    const qIdx = rawUrl.indexOf('?');
    const url = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
    const query = qIdx >= 0 ? rawUrl.slice(qIdx) : '';
    if (!isMimicOriginalPath(url)) return false;
    const rest = url.slice(PROXY_PREFIX.length);
    const started = Date.now();

    // ---- 暴露清单（服务端解析）----
    if (rest === 'exposures' && (req.method === 'GET' || req.method === 'HEAD')) {
      try {
        const data = await loadExposures(false);
        sendJson(res, 200, data);
      } catch (err) {
        sendJson(res, 502, { ok: false, error: `暴露清单获取失败：${err.message}` });
      }
      logLine('GET', url, 200, started);
      return true;
    }
    if (rest === 'exposures/refresh' && req.method === 'POST') {
      try {
        const data = await loadExposures(true);
        sendJson(res, 200, data);
      } catch (err) {
        sendJson(res, 502, { ok: false, error: `暴露清单获取失败：${err.message}` });
      }
      logLine('POST', url, 200, started);
      return true;
    }

    // ---- 白名单转发 ----
    const upstreamPath = '/' + rest;
    const allowed = WHITELIST.get(upstreamPath);
    if (!allowed) {
      sendJson(res, 404, { ok: false, error: '未知代理路径（不在白名单）' });
      logLine(req.method, url, 404, started);
      return true;
    }
    if (!allowed.has(req.method)) {
      sendJson(res, 405, { ok: false, error: `该方法不允许（允许：${[...allowed].join('/')}）` });
      logLine(req.method, url, 405, started);
      return true;
    }

    const timeoutMs = LONG_PATHS.has(upstreamPath) ? longTimeoutMs : shortTimeoutMs;
    const controller = new AbortController();
    // 客户端断开 → 中止上游
    let clientGone = false;
    let timedOut = false;
    let headersSent = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientGone = true;
        controller.abort();
      }
    });
    const timer = setTimeout(() => {
      // 打回工单缺陷 4：超时走稳定码；已发头的流式响应补 error 事件收尾，不发 complete
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const headers = { accept: req.headers.accept || '*/*' };
    const ct = req.headers['content-type'];
    if (ct) headers['content-type'] = ct;
    if (req.headers['content-length']) headers['content-length'] = req.headers['content-length'];

    let upstream;
    try {
      upstream = await fetchImpl(upstreamBase + upstreamPath + query, {
        method: req.method,
        headers,
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : req,
        signal: controller.signal,
        duplex: 'half',
      });
    } catch (err) {
      clearTimeout(timer);
      if (clientGone) return true;
      if (timedOut) {
        // 响应头未发出 → 504 + 面向用户的稳定码（不含内部实现短语）
        sendJson(res, 504, { ok: false, error: '上游服务超时', code: 'UPSTREAM_TIMEOUT' });
        logLine(req.method, url, 504, started);
        return true;
      }
      sendJson(res, 502, { ok: false, error: '上游服务不可达', code: 'UPSTREAM_UNREACHABLE' });
      logLine(req.method, url, 502, started);
      return true;
    }

    const outHeaders = {};
    const passHeaders = ['content-type', 'content-disposition', 'content-length', 'cache-control', 'etag', 'last-modified'];
    for (const h of passHeaders) {
      const v = upstream.headers.get(h);
      if (v) outHeaders[h] = v;
    }
    outHeaders['x-mimic-proxy'] = '1';
    outHeaders['x-mimic-upstream-status'] = String(upstream.status);
    headersSent = true;
    res.writeHead(upstream.status, outHeaders);

    const isSSE = (outHeaders['content-type'] || '').includes('text/event-stream');
    if (isSSE) res.flushHeaders?.();
    try {
      const reader = upstream.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (clientGone) break;
        res.write(Buffer.from(value));
      }
      clearTimeout(timer);
      res.end();
      logLine(req.method, url, upstream.status, started);
    } catch (err) {
      clearTimeout(timer);
      // 超时中止：SSE 已发 200 → 补 error 事件收尾（客户端不得把部分流当成功，也不收 complete）；非 SSE 直接关
      if (timedOut && headersSent && isSSE && !clientGone) {
        try {
          res.write(`data: ${JSON.stringify({ type: 'error', code: 'UPSTREAM_TIMEOUT', message: '上游服务超时' })}\n\n`);
        } catch { /* closed */ }
      }
      try { res.end(); } catch { /* already closed */ }
      logLine(req.method, url, clientGone ? 499 : timedOut ? 504 : upstream.status || 502, started);
    }
    return true;
  }

  function logLine(method, url, status, started) {
    if (opts.quiet) return;
    console.log(`[mimic-proxy] ${method} ${url} -> ${status} ${Date.now() - started}ms`);
  }

  return { handle, upstreamBase, loadExposures };
}

function simpleHash(buf) {
  let h = 2166136261;
  for (let i = 0; i < buf.length; i += 97) {
    h ^= buf[i];
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export { PROXY_PREFIX, WHITELIST };
