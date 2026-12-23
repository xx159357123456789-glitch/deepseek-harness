// 内网限定适配器：云端经 SSH 反向隧道进来的请求，只放行 MIMIC/FAERS 两个
// 只读业务查询，转发到本机产品网关 3180；其余路径一律 404。
// 数据库凭据只存在于本机 3180 进程，本适配器不读任何凭据。
import http from 'node:http'

const UPSTREAM_HOST = '127.0.0.1'
const UPSTREAM_PORT = 3180
const LISTEN_PORT = 43182
const ALLOWED = new Set(['/api/mimic/check', '/api/faers/search'])
const MAX_BODY = 1024 * 1024
const UPSTREAM_TIMEOUT_MS = 320_000 // 盖过 FAERS gatewayRequestTimeoutMs=310s

const server = http.createServer((req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'connection': 'close' })
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  }
  if (req.method === 'GET' && req.url === '/healthz') return send(200, '{"ok":true}')
  if (!ALLOWED.has(req.url) || (req.method !== 'POST' && !(req.url === '/api/faers/search' && req.method === 'GET'))) {
    return send(404, '{"error":"not_found"}')
  }
  const chunks = []
  let size = 0
  req.on('data', c => { size += c.length; if (size > MAX_BODY) { send(413, '{"error":"body_too_large"}'); req.destroy(); return } chunks.push(c) })
  req.on('error', () => {})
  req.on('end', () => {
    const headers = { 'content-type': req.headers['content-type'] ?? 'application/json' }
    const upstream = http.request({ host: UPSTREAM_HOST, port: UPSTREAM_PORT, path: req.url, method: req.method, headers, timeout: UPSTREAM_TIMEOUT_MS }, up => {
      res.writeHead(up.statusCode ?? 502, up.headers)
      up.pipe(res)
    })
    upstream.on('timeout', () => upstream.destroy(new Error('upstream timeout')))
    upstream.on('error', () => { if (!res.headersSent) send(502, '{"error":"upstream_unavailable"}'); else res.end() })
    if (req.method === 'POST' && size > 0) upstream.write(Buffer.concat(chunks))
    upstream.end()
  })
})
server.on('clientError', (_err, socket) => socket.destroy())
server.listen(LISTEN_PORT, '127.0.0.1', () => console.log('ADAPTER_READY 127.0.0.1:' + LISTEN_PORT))
