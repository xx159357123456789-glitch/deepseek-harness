import { python } from '../../../apps/qa-pi/scratch.mjs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'

const repo = fileURLToPath(new URL('../../../', import.meta.url))
const proof = join(repo, '.proofs/verify-qa-bot')
await mkdir(proof, { recursive: true })
const home = await mkdtemp(join(proof, 'home-'))
for (const key of Object.keys(process.env)) {
  if (!/^(SystemRoot|PATH|PATHEXT|COMSPEC|WINDIR|ProgramFiles.*|LOCALAPPDATA|CHROME_PATH)$/i.test(key)) delete process.env[key]
}
Object.assign(process.env, { HOME: home, USERPROFILE: home, TEMP: home, TMP: home, TMPDIR: home, LEDGER_SYNC_DISABLED: '1' })
const listeners = []
const evidence = { ports: [], frames: [] }
async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { address, port } = server.address()
  listeners.push(server)
  evidence.ports.push(port)
  assert.equal(address, '127.0.0.1')
  return 'http://' + address + ':' + port
}

let browser
try {
  const { chromium } = createRequire(join(repo, 'apps/web/package.json'))('playwright')
  const { fixtures } = await import('./fixtures.mjs')
  const { createApp } = await import('../../../scheme-studio/serve.mjs')
  const app = join(repo, 'apps/qa-pi')
  const assets = join(app, 'assets')
  const hashes = await readFile(join(assets, 'frozen.sha256'), 'utf8')
  evidence.assets = []
  for (const row of hashes.trim().split(/\r?\n/)) {
    const [expected, path] = row.split('  ')
    const bytes = await readFile(join(assets, path))
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, path)
    evidence.assets.push(path)
  }
  assert.equal(evidence.assets.length, 8)
  const stub = fixtures(home, app, python)
  const backend = await listen(createServer(stub.handle))
  const site = await listen(createApp({
    pi: stub.pi(backend), companionMap: {}, feishuLedgerPath: join(home, 'ledger.json'),
    datasetLibraryPath: join(home, 'datasets.sqlite'), outputDir: join(home, 'output'), resultsDir: join(home, 'results'),
    geoLibraryPath: join(home, 'geo.jsonl'), curatedLibraryPath: join(home, 'curated.jsonl'),
    exposureBlocksPath: join(home, 'exposures.json'), mimicProxyQuiet: true,
  }))
  const get = path => fetch(site + path, { redirect: 'manual' })
  assert.deepEqual(await (await get('/hermes-qa/team/health')).json(), { ok: true })
  assert.ok((await (await get('/api/manifest')).json()).length)
  for (const [path, status] of [['generate', 404], ['geo-lookup', 400], ['mimic/original/api/session/init', 200]]) {
    const response = await fetch(site + '/api/' + path, { method: 'POST', body: '{}' })
    assert.equal(response.status, status, path)
    assert.match(response.headers.get('content-type'), /json/)
  }
  assert.equal((await get('/hermes-qa/team/me')).status, 401)
  assert.equal((await get('/api/session/list')).status, 403)
  assert.equal((await get('/api/qa/generate-stream')).status, 404)
  assert.equal((await get('/workbench/')).headers.get('location'), '/login')
  const alias = await get('/api/qa/me?probe=1')
  assert.equal(alias.status, 307)
  assert.equal(alias.headers.get('location'), '/hermes-qa/team/me?probe=1')
  browser = await chromium.launchPersistentContext(join(home, 'chrome'), {
    headless: true, serviceWorkers: 'block', executablePath: process.env.CHROME_PATH, timeout: 15000,
  })
  await browser.route('**/*', route => new URL(route.request().url()).origin === site ? route.continue() : route.abort())
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  await page.goto(site)
  evidence.doctor = 'PASS'
  console.log('Doctor PASS')
  const entry = page.locator('#piLinks a')
  evidence.navigation = await entry.allTextContents()
  assert.deepEqual(evidence.navigation, ['方案答疑bot'])
  assert.equal(await entry.getAttribute('href'), '/hermes-qa/')
  assert.equal(await page.locator('aside a[href="/workbench/"]').count(), 0)
  await page.locator('[data-nav="AI 自由问"]').waitFor()
  await page.screenshot({ path: join(proof, 'sidebar.png') })
  await entry.click()
  await page.waitForURL(site + '/hermes-qa/team/')
  await page.locator('#loginButton').waitFor()
  await page.screenshot({ path: join(proof, 'login.png') })
  const login = await browser.request.get(site + '/hermes-qa/team/login', { maxRedirects: 0 })
  assert.equal(login.status(), 302)
  const oauth = new URL(login.headers().location)
  assert.equal(oauth.hostname, 'open.feishu.cn')
  const callback = '/hermes-qa/team/callback?code=fixture&state=' + oauth.searchParams.get('state')
  await page.goto(site + callback)
  await page.locator('#identityName', { hasText: 'employee' }).waitFor()
  async function qa(path, data, csrf) {
    return page.evaluate(async ({ path, data, csrf }) => {
      const response = await fetch('/api/qa/' + path, data && {
        method: 'POST', body: JSON.stringify(data), headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
      })
      if (!response.ok) throw Error(path + ' ' + response.status + ' ' + await response.text())
      return (await response.text()).trim().split('\n').map(row => JSON.parse(row)).at(-1)
    }, { path, data, csrf })
  }
  const me = await qa('me')
  assert.equal(me.userId, 'employee')
  const created = await qa('sessions', {}, me.csrf)
  const answer = await qa('sessions/' + created.session.id + '/chat', { message: 'recent' }, me.csrf)
  evidence.cards = answer.recentCards.map(card => card.createTime)
  assert.deepEqual(evidence.cards, [4000, 3000, 2000])
  assert.deepEqual(stub.searches, ['ByCreateTimeDesc'])
  assert.doesNotMatch(JSON.stringify(stub.requests) + await readFile(join(home, 'store.json'), 'utf8'), /PRIVATE_/)
  await page.screenshot({ path: join(proof, 'employee.png') })
  assert.equal((await qa('logout', {}, me.csrf)).ok, true)
  assert.equal(await page.evaluate(async () => (await fetch('/api/qa/me')).status), 401)
  page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
    const { value } = JSON.parse(payload)
    evidence.frames.push(value.event?.type || value.frame?.type || value.type)
  }))
  await page.goto(site + '/workbench/')
  await page.fill('[name=token]', 'fixture')
  await page.click('button')
  await page.waitForURL(site + '/workbench/')
  async function send(text) {
    await page.fill('textarea', text)
    await page.click('[type=submit]')
  }
  await send('first')
  await page.locator('output', { hasText: 'partial' }).waitFor()
  await send('second')
  await page.locator('#queue', { hasText: '1' }).waitFor()
  await send('third')
  await page.locator('#queue', { hasText: '2' }).waitFor()
  await page.screenshot({ path: join(proof, 'queue.png') })
  await page.click('#cancel')
  await page.locator('article', { hasText: 'finished-4' }).waitFor()
  const sessionId = await page.inputValue('select')
  async function history(options) {
    const data = { type: 'client-request', rpcId: crypto.randomUUID(), method: 'session/page', payload: { args: { request: { sessionId, ...options } } } }
    const response = await browser.request.post(site + '/api/session/page', { data })
    return (await response.json()).result.value.records.map(record => record.event)
  }
  const events = await history()
  evidence.turns = events.filter(e => e.type === 'turn/end').map(e => e.data.reason.kind)
  assert.deepEqual(evidence.turns, ['aborted', 'completed', 'completed'])
  assert.deepEqual(events.filter(e => e.type === 'user/message').map(e => e.data.content[0].text), ['first', 'second', 'third'])
  assert.equal(events.find(e => e.data.interrupted).data.message.content[0].text, 'partial')
  const throughSeq = events.find(e => e.type === 'tool/result').seq
  evidence.page = (await history({ throughSeq, maxMessages: 1 })).map(e => e.type)
  assert.deepEqual(evidence.page, ['assistant/message', 'tool/call', 'tool/result'])
  for (const frame of ['snapshot', 'chunk', 'queue', 'turn/end']) assert.ok(evidence.frames.includes(frame))
  await page.screenshot({ path: join(proof, 'workbench.png') })
  await page.click('#logout')
  await page.waitForURL(site + '/login')
  assert.equal((await browser.request.get(site + '/api/session/list')).status(), 403)
  evidence.drive = 'PASS'
  console.log('Drive PASS')
} finally {
  await browser?.close()
  for (const server of listeners.reverse()) {
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  }
  await rm(home, { recursive: true, force: true, maxRetries: 5 })
  for (const port of evidence.ports) {
    const probe = createServer()
    probe.listen(port, '127.0.0.1')
    await once(probe, 'listening')
    probe.close()
    await once(probe, 'close')
  }
  evidence.cleanup = 'PASS'
  await writeFile(join(proof, 'result.json'), JSON.stringify(evidence, null, 2) + '\n')
  console.log('Cleanup PASS', evidence.ports)
}
