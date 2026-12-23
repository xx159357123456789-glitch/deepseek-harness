#!/usr/bin/env node
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { closeSync, cpSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const desktop = resolve('apps/desktop')
const manifest = join(desktop, 'package.json')
const electron = createRequire(manifest)('electron')
const base = resolve('.proofs/verify-desktop')
mkdirSync(base, { recursive: true })
const proof = mkdtempSync(join(base, 'run-'))
const scratch = mkdtempSync(join(base, 'tmp-'))
const userData = join(scratch, 'userData')
const env = {
  SystemRoot: process.env.SystemRoot,
  PATH: process.env.PATH,
  HOME: scratch, USERPROFILE: scratch, APPDATA: scratch, LOCALAPPDATA: scratch,
  TEMP: scratch, TMP: scratch, DSH_HOME: join(scratch, '.dsh'),
  DSH_DESKTOP_NODE_BINARY: process.execPath, DSH_DESKTOP_OPEN_DEVTOOLS: '0',
  PROOF: proof,
}

try {
  const { name, version, main } = JSON.parse(readFileSync(manifest, 'utf8'))
  mkdirSync(join(scratch, '.desktop-build/development/project'), { recursive: true })
  cpSync(join(desktop, 'renderer'), join(scratch, 'renderer'), { recursive: true })
  writeFileSync(join(scratch, 'package.json'), JSON.stringify({ name, version, main: 'launch.mjs' }))
  const imports = [join(desktop, main), join(import.meta.dirname, 'drive.mjs')]
  writeFileSync(join(scratch, 'launch.mjs'), imports.map(file => 'import ' + JSON.stringify(pathToFileURL(file))).join('\n'))
  const log = openSync(join(proof, 'electron.log'), 'wx')
  const child = spawn(electron, ['--disable-backgrounding-occluded-windows', '--user-data-dir=' + userData, scratch], {
    cwd: scratch, env, stdio: ['ignore', log, log], timeout: 30000,
  })
  closeSync(log)
  console.log('Launch PID', child.pid, proof)
  const [code, signal] = await once(child, 'close')
  console.log(readFileSync(join(proof, 'electron.log'), 'utf8'))
  assert.equal(code, 0, 'Electron exit ' + code + ' signal ' + signal)
  const state = JSON.parse(readFileSync(join(proof, 'state.json'), 'utf8'))
  assert.equal(state.pid, child.pid)
  assert.equal(state.userData, userData)
  assert.equal(state.version, version)
  writeFileSync(join(proof, 'exit.json'), JSON.stringify({ pid: child.pid, code, signal }))
} finally {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 10 })
}
for (const name of ['electron.log', 'state.json', 'window.png', 'exit.json']) assert(statSync(join(proof, name)).size > 0)
console.log('Cleanup PASS', proof)
