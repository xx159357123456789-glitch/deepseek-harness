// 内网限定适配器：云端经 SSH 反向隧道进来的请求，按路径分流上游（P0 二次打回 2026-11-24）：
// · /api/faers/* → gongzuotai 后端 127.0.0.1:3006（FAERS 业务端点所在）
// · 其余白名单路径（/api/mimic/check 等）→ 旧版产品网关 127.0.0.1:3180
// 白名单机制/坏端点拦截/超时/流式转发逻辑不变；数据库凭据只存在于各上游进程，本适配器不读凭据。
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'url'

const LISTEN_PORT = 43182
const MAX_BODY = 1024 * 1024
const UPSTREAM_TIMEOUT_MS = 320_000 // 盖过 FAERS gatewayRequestTimeoutMs=310s

/** 上游注册表：前缀 → { host, port }（顺序敏感：先命中先用；精确例外放最前）。 */
export const UPSTREAM_ROUTES = [
  { prefix: '/api/faers/search', host: '127.0.0.1', port: 3180 }, // 旧网关聚合接口（精确例外优先于 /api/faers/ 宽前缀）
  { prefix: '/api/faers/query/', host: '127.0.0.1', port: 3006 }, // gongzuotai 后端（FAERS 查询端点）
  { prefix: '/api/faers/drug/', host: '127.0.0.1', port: 3006 }, // gongzuotai 后端（药物解析/搜索）
  { prefix: '/api/faers/', host: '127.0.0.1', port: 3006 }, // 其余 FAERS 业务端点兜底
  { prefix: '/api/mimic/', host: '127.0.0.1', port: 3180 }, // 旧版产品网关（MIMIC 聚合接口）
]

/** 纯函数：请求路径 → 上游 {host, port}；无前缀命中 → 默认旧网关 3180。 */
export function upstreamOf(path) {
  const p = String(path || '')
  for (const r of UPSTREAM_ROUTES) {
    if (p.startsWith(r.prefix)) return { host: r.host, port: r.port }
  }
  return { host: '127.0.0.1', port: 3180 }
}

export const ALLOWED = new Set([
  '/api/mimic/check',
  '/api/faers/search',
  // DS-FAERS 真数据接入（2026-11-24）：FAERS 模块所需七个业务端点（最小化白名单）。
  // 刻意排除：/query/reactions-pt（后端 SQL 缺陷必 500）、/faers/indi/resolve（路由不存在）、
  // /api/model-key（凭据接口，永不上白名单）。
  '/api/faers/drug/resolve',
  '/api/faers/query/indications',
  '/api/faers/query/reactions-soc',
  '/api/faers/query/disease-indication-count',
  '/api/faers/query/disease-reaction-count',
  '/api/faers/query/disease-drug-count',
  '/api/faers/query/meddra-pt-search',
])

const server = http.createServer((req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'connection': 'close' })
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  }
  if (req.method === 'GET' && req.url === '/healthz') return send(200, '{"ok":true}')
  if (!ALLOWED.has(req.url) || (req.method !== 'POST' && !(req.url === '/api/faers/search' && req.method === 'GET'))) {
    return send(404, '{"error":"not_found"}')
  }
  const upstream = upstreamOf(req.url)
  const chunks = []
  let size = 0
  req.on('data', c => { size += c.length; if (size > MAX_BODY) { send(413, '{"error":"body_too_large"}'); req.destroy(); return } chunks.push(c) })
  req.on('error', () => {})
  req.on('end', () => {
    const headers = { 'content-type': req.headers['content-type'] ?? 'application/json' }
    const up = http.request({ host: upstream.host, port: upstream.port, path: req.url, method: req.method, headers, timeout: UPSTREAM_TIMEOUT_MS }, upRes => {
      res.writeHead(upRes.statusCode ?? 502, upRes.headers)
      upRes.pipe(res)
    })
    up.on('timeout', () => up.destroy(new Error('upstream timeout')))
    up.on('error', () => { if (!res.headersSent) send(502, '{"error":"upstream_unavailable"}'); else res.end() })
    if (req.method === 'POST' && size > 0) up.write(Buffer.concat(chunks))
    up.end()
  })
})
server.on('clientError', (_err, socket) => socket.destroy())

// 仅直接运行时监听（测试可安全 import 纯函数；path.resolve 归一 Windows 反斜杠差异）
const thisFile = fileURLToPath(import.meta.url)
const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === thisFile
if (invokedDirectly) {
  server.listen(LISTEN_PORT, '127.0.0.1', () => console.log('ADAPTER_READY 127.0.0.1:' + LISTEN_PORT))
}
