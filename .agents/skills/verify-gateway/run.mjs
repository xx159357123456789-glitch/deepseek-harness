#!/usr/bin/env -S node --import tsx/esm
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildWorkbook } from '../../../packages/taolu/tool-mr/tests/fixtures/xlsx-writer.ts'

const base = resolve('.proofs/verify-gateway')
mkdirSync(base, { recursive: true })
const proof = mkdtempSync(join(base, 'run-'))
const scratch = mkdtempSync(join(base, 'tmp-'))
const skill = 'probe-' + proof.slice(-6)
const content = '# Gateway verification\n' + skill
const host = '127.0.0.1'
let port, origin
const log = join(proof, 'run.log')

function record(message) {
  console.log(message)
  appendFileSync(log, message + '\n')
}

function prepare() {
  const catalog = join(scratch, '孟德尔随机化')
  mkdirSync(catalog)
  mkdirSync(join(scratch, 'skills'))
  writeFileSync(join(scratch, 'skills', skill + '.md'), content)
  const sheets = [
    ['UKB.xlsx', 'Sheet1', ['Phenotype Code', 'Phenotype Description', 'Sex'], ['U1', 'Gout', 'Both']],
    ['EBI.xlsx', 'ebi-250523', ['accessionId', 'reportedTrait', 'efoTraits', 'discoverySampleAncestry'],
      ['GCST009375', 'Body mass index', 'Body mass index', '100 European']],
    ['Finngen-R12.xlsx', 'finngen_R12_manifest', ['phenocode', 'phenotype'], ['F1', 'Height']],
  ]
  for (const [file, name, headers, row] of sheets) {
    writeFileSync(join(catalog, file), buildWorkbook([{ name, rows: [headers, row] }]))
  }

  const entry = join(scratch, 'gateway.ts')
  let source = readFileSync('apps/gateway/src/gateway.ts', 'utf8')
  for (const [key, relative] of Object.entries({
    DATA_ROOT: '.', SKILLS_DIR: 'skills', INSTALLERS_DIR: 'installers', NHANES_JSON: 'nhanes.json',
  })) {
    const declaration = new RegExp('^const ' + key + ' = .*$', 'm')
    assert.match(source, declaration)
    source = source.replace(declaration, () => 'const ' + key + ' = ' + JSON.stringify(join(scratch, relative)))
  }
  const start = source.indexOf('server.listen(PORT,')
  assert(start > 0 && !source.slice(0, start).includes('.listen('), 'Review gateway launch settings')
  writeFileSync(entry, source.slice(0, start) + 'export { server }\n')
  return pathToFileURL(entry)
}

async function get(path, status = 200) {
  const response = await fetch(origin + path, { signal: AbortSignal.timeout(10000), redirect: 'error' })
  const body = await response.json()
  appendFileSync(join(proof, 'requests.jsonl'), JSON.stringify({ path, status: response.status, body }) + '\n')
  record('GET ' + path + ' ' + response.status)
  assert.equal(response.status, status)
  return body
}

let server
try {
  const gateway = await import(prepare())
  server = gateway.server
  server.listen(0, host)
  await once(server, 'listening')
  port = server.address().port
  origin = 'http://' + host + ':' + port
  record('Launch ' + origin + ' PID ' + process.pid + ' ' + proof)
  const version = await get('/api/version')
  assert.equal(version.version, JSON.parse(readFileSync('apps/gateway/package.json', 'utf8')).version)
  assert.deepEqual(version.skills, [skill + '.md'])
  assert(version.modules.includes('mr') && !('installer' in version))
  record('Doctor PASS')

  const path = '/api/skills/' + skill
  assert.deepEqual(await get('/api/skills'), [{ module: skill, path }])
  assert.deepEqual(await get(path), { module: skill, content })
  assert.equal((await get('/api/skills/absent', 404)).code, 'SKILL_NOT_FOUND')
  const catalog = await get('/api/mr/search?q=Gout')
  assert.equal(catalog.totalCatalogRows, 3)
  assert.deepEqual(catalog.results.map(row => row.accession), ['U1'])
  assert.equal((await get('/api/mr/search', 400)).code, 'MISSING_PARAM')
  record('Drive PASS')
} finally {
  try {
    if (server?.listening) {
      await server[Symbol.asyncDispose]()
      const probe = createServer().listen(port, host)
      await once(probe, 'listening')
      await probe[Symbol.asyncDispose]()
      record('Released ' + origin)
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 10 })
  }
}
for (const name of ['run.log', 'requests.jsonl']) assert(statSync(join(proof, name)).size > 0)
record('Cleanup PASS ' + proof)
