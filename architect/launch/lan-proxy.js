// 局域网端口转发：0.0.0.0:3181 → 127.0.0.1:3180
// 不需要管理员权限，纯用户态 TCP 转发
import net from 'node:net'

const LISTEN_PORT = 3181
const TARGET_HOST = '127.0.0.1'
const TARGET_PORT = 3180

const server = net.createServer((client) => {
  const upstream = net.connect(TARGET_PORT, TARGET_HOST)
  client.pipe(upstream)
  upstream.pipe(client)
  client.on('error', () => upstream.destroy())
  upstream.on('error', () => client.destroy())
  client.on('close', () => upstream.destroy())
  upstream.on('close', () => client.destroy())
})

server.listen(LISTEN_PORT, '0.0.0.0', () => {
  console.log(`TCP proxy: 0.0.0.0:${LISTEN_PORT} -> ${TARGET_HOST}:${TARGET_PORT}`)
})

server.on('error', (e) => {
  console.error(`Proxy error: ${e.message}`)
  process.exit(1)
})
