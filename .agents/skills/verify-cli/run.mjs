#!/usr/bin/env node
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'

const root = resolve(import.meta.dirname, '../../..')
const mode = process.argv[2] ?? 'all'
assert.ok(['all', 'doctor', 'interactive'].includes(mode), 'usage: run.mjs [doctor|interactive]')
const cli = join(root, 'apps/cli')
const version = JSON.parse(readFileSync(join(cli, 'package.json'), 'utf8')).version
const launcher = ['--import', import.meta.resolve('tsx/esm'), join(cli, 'src/bin.ts')]
const proofs = join(root, '.proofs/verify-cli')
mkdirSync(proofs, { recursive: true })
const proof = mkdtempSync(join(proofs, Date.now() + '-'))
console.log(proof)
const home = mkdtempSync(join(tmpdir(), 'verify-cli-'))
const dsh = join(home, '.dsh')
const env = {
  PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
  HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
  XDG_CONFIG_HOME: home, XDG_DATA_HOME: home, TMP: home, TEMP: home, TMPDIR: home,
  DSH_HOME: dsh, DSH_TELEMETRY_DISABLED: '1', TSX_TSCONFIG_PATH: join(root, 'tsconfig.json'),
}

function drive(step, args, expected = 0) {
  const { status, signal, stdout, stderr, error } = spawnSync(process.execPath, [...launcher, ...args], {
    cwd: home, env, encoding: 'utf8', timeout: 30000, killSignal: 'SIGKILL',
  })
  writeFileSync(join(proof, step + '.json'), JSON.stringify({ args, status, signal, stdout, stderr, error: error?.message }, null, 2))
  if (error) throw error
  console.log('dsh', ...args, '=>', status)
  assert.equal(status, expected, stderr)
  if (expected === 0) assert.equal(stderr, '')
  else assert.equal(stdout, '')
  return expected === 0 ? stdout : stderr
}

const terminal = mode === 'interactive' ? createInterface({ input: process.stdin, output: process.stdout }) : undefined
try {
  assert.equal(drive('doctor', ['--version']).trim(), version)
  assert.equal(existsSync(dsh), false)
  if (mode !== 'doctor') {
    const profile = ['--profile', 'trial']
    const create = [...profile, '--from-default-profile', 'headless', '--dump-config']
    const dir = join(dsh, 'profiles/trial')
    await terminal?.question('Press Enter to create the trial profile from headless. ')
    const dump = drive('create', create)
    assert.match(dump, /@deepseek-ai\/dsh-headless/)
    const manifest = join(dir, 'package.json')
    const original = readFileSync(manifest, 'utf8')
    assert.ok(JSON.parse(original).dsh.profile.bundles.includes('@deepseek-ai/dsh-headless'))
    for (const file of ['package.json', 'cordis.yml']) copyFileSync(join(dir, file), join(proof, file))
    if (terminal) console.log(original)
    await terminal?.question('Press Enter to retry creation, reopen and check conflicting flags. ')
    assert.match(drive('repeat', create, 1), /already exists/)
    assert.equal(readFileSync(manifest, 'utf8'), original)
    assert.equal(drive('reopen', [...profile, '--dump-config']), dump)
    assert.match(drive('conflict', [...profile, '--dump-config', '--dump-default-config'], 1), /mutually exclusive/)
  }
} finally {
  terminal?.close()
  rmSync(home, { recursive: true, force: true })
}
assert.equal(existsSync(home), false)
console.log('Cleaned', home, 'retained', readdirSync(proof).join(', '))
