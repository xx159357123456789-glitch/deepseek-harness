#!/usr/bin/env node
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const { chromium } = createRequire(resolve(root, 'apps/web/package.json'))('playwright')
const mode = process.argv[2] ?? 'modules'
assert.ok(['doctor', 'modules', 'history', 'sidebar'].includes(mode), 'Choose doctor, modules, history or sidebar')
assert.ok(!existsSync(resolve(root, '.env')), 'Use a disposable checkout without .env')
const proof = resolve(root, '.proofs/verify-taolu-web', new Date().toISOString().replaceAll(':', '-') + '-' + process.pid)
await mkdir(proof, { recursive: true })
const home = await mkdtemp(resolve(root, '.verify-taolu-'))
const env = {
  PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec,
  HOME: home, USERPROFILE: home, TEMP: home, TMP: home, APPDATA: home, LOCALAPPDATA: home,
  DSH_HOME: home, KB_DATA_ROOT: resolve(home, 'kb'),
  TAOLU_GATEWAY_URL: 'http://127.0.0.1:0', NCBI_CONTACT_EMAIL: 'verify@example.invalid',
  TAOLU_DATA_ROOT: home, TAOLU_NHANES_RESEARCH_DIR: home,
  TAOLU_NHANES_DATA_PATH: resolve(root, 'packages/taolu/nhanes-dictionary/tests/fixtures/dictionary.json'),
  TAOLU_QA_SERVICE_ROOT: resolve(root, 'packages/taolu/tool-qa/tests/fixtures/service'),
  TAOLU_GEO_LIBRARY_PATH: resolve(root, 'scheme-studio/tests/fixtures/geo-mini.jsonl'),
  TAOLU_SCHEME_MANIFEST_PATH: resolve(root, 'assets/scheme/manifest.json'),
  TAOLU_SCHEME_TEMPLATES_DIR: resolve(root, 'assets/scheme/templates'),
  TAOLU_SCHEME_OUTPUT_DIR: home,
  TAOLU_PRESET_ROOT: resolve(root, 'packages/bundle/taolu-web/presets'),
}
const evidence = []
const errors = []
let host, browser, url

async function launch() {
  const patch = resolve(home, 'loopback.yml')
  await writeFile(patch, `- id: webserver
  config:
    host: '127.0.0.1'
    port: 0
- insert:
    - id: directory-picker-browse
      name: '@deepseek-ai/dsh-host-directory-picker-browse'
`)
  host = spawn(process.execPath, [
    '--import', 'tsx/esm', 'apps/cli/src/bin.ts', '--profile', 'taolu',
    '--patch', patch, '--no-open',
  ], { cwd: root, env, windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] })
  const lines = createInterface({ input: host.stdout })
  url = await new Promise((accept, reject) => {
    const timer = setTimeout(() => reject(new Error('No web URL after 90s')), 90000)
    host.once('error', reject)
    host.once('exit', code => reject(new Error('Host exited ' + code)))
    lines.on('line', line => {
      const match = line.match(/dsh web: (http:\/\/127\.0\.0\.1:\d+)/)
      if (match) accept(match[1])
    })
    timer.unref()
  })
  console.log('Launch', url, proof)
  process.env.TEMP = home
  process.env.TMP = home
  browser = await chromium.launch({ env, args: ['--no-proxy-server'] })
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 960 } })
  await page.route('**/*', route => new URL(route.request().url()).origin === url ? route.continue() : route.abort())
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(15000)
  const response = await page.goto(url)
  assert.equal(response.status(), 200)
  return page
}

async function capture(page, action) {
  const file = evidence.length + '.png'
  await page.screenshot({ path: resolve(proof, file) })
  evidence.push({ action, file, state: await page.locator('body').ariaSnapshot() })
  await writeFile(resolve(proof, 'state.json'), JSON.stringify({ mode, url, evidence, errors }, null, 2))
}

function modules(page) {
  return page.getByRole('button', { name: 'Choose a research module and open the workbench' })
}

async function doctor(page) {
  await modules(page).waitFor()
  await page.getByText('Presales Solution Agent', { exact: true }).waitFor()
  await page.getByRole('treeitem', { selected: true }).waitFor()
  assert.ok((await stat(resolve(home, 'taolu-workspace'))).isDirectory())
  assert.equal(await page.getByRole('alert').count(), 0)
  assert.equal(host.exitCode, null)
  assert.equal(new URL(page.url()).origin, url)
  await capture(page, 'Open Taolu and wait for the presales session')
  console.log('Doctor PASS', host.pid, 'taolu-workspace')
}

async function drive(page) {
  if (mode === 'modules') {
    await modules(page).click()
    const scope = { name: 'Module scope settings' }
    await page.getByRole('navigation', { name: 'Research module list' }).getByRole('button', scope).click()
    await page.locator('button:not(nav button)').and(page.getByRole('button', scope)).click()
    const search = page.getByRole('combobox', { name: 'Search research modules by name or description' })
    const options = page.getByRole('listbox').getByRole('option')
    await options.filter({ hasText: 'Learning center' }).waitFor()
    assert.equal(await options.count(), 13)
    await capture(page, 'Open Modules and Module scope settings')
    await search.fill('zz-no-module-42')
    await page.getByText('No module matches', { exact: true }).waitFor()
    assert.equal(await options.count(), 0)
    await capture(page, 'Search for zz-no-module-42')
    await search.fill('GEO')
    await options.filter({ hasText: 'GEO' }).waitFor()
    assert.equal(await options.count(), 1)
    await capture(page, 'Replace the search with GEO')
    await search.fill('')
    await options.filter({ hasText: 'Learning center' }).waitFor()
    await search.press('Escape')
    await search.waitFor({ state: 'hidden' })
    await page.getByRole('dialog', { name: 'Research modules' }).waitFor({ state: 'hidden' })
    await modules(page).waitFor()
    await capture(page, 'Clear search and dismiss with Escape')
  }
  if (mode === 'history') {
    for (const name of ['Global panels', 'Workspace navigation']) {
      await page.getByRole('navigation', { name }).getByRole('button', { name: 'Research history' }).click()
      await page.getByText('This session has no research record yet.', { exact: true }).waitFor()
      await capture(page, 'Open Research history from ' + name)
      await page.getByRole('button', { name: /Back to current research/ }).click()
      await modules(page).waitFor()
      await capture(page, 'Return to current research')
    }
  }
  if (mode === 'sidebar') {
    await page.getByRole('button', { name: 'Collapse sidebar' }).click()
    const expand = page.getByRole('button', { name: 'Open sidebar' })
    await expand.waitFor()
    await page.getByRole('tree', { name: 'Sessions' }).waitFor({ state: 'hidden' })
    await capture(page, 'Collapse sidebar')
    await expand.click()
    await page.getByRole('treeitem', { selected: true }).waitFor()
    await capture(page, 'Open sidebar')
  }
}

async function cleanup() {
  if (host?.pid && host.exitCode === null && host.signalCode === null) {
    const closed = once(host, 'exit')
    host.kill()
    await closed
  }
  await rm(home, { recursive: true, force: true, maxRetries: 5 })
  if (url) {
    const probe = createServer()
    probe.listen(Number(new URL(url).port), '127.0.0.1')
    await once(probe, 'listening')
    probe.close()
    await once(probe, 'close')
    console.log('Cleanup released', url)
  }
}

let page
try {
  page = await launch()
  await doctor(page)
  await drive(page)
  assert.deepEqual(errors, [])
} catch (error) {
  if (page && !page.isClosed()) await capture(page, 'Failure: ' + error.message)
  throw error
} finally {
  try {
    await browser?.close()
  } finally {
    await cleanup()
  }
}
for (const { file } of evidence) assert.ok((await stat(resolve(proof, file))).size > 0)
assert.ok((await stat(resolve(proof, 'state.json'))).size > 0)
console.log('PASS', mode, evidence.length, 'captures retained')
