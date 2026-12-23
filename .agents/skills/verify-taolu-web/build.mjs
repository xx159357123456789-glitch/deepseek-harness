#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../../../', import.meta.url)))

function run(...args) {
  execFileSync(process.execPath, args, { stdio: 'inherit' })
}

run('--import', 'tsx', 'native/system/scripts/build.ts', '--host-addon-only')
for (const face of ['host', 'client']) {
  run('--max-old-space-size=4096', 'node_modules/typescript/bin/tsc', '-b', 'tsconfig.' + face + '.json')
  run('node_modules/tsdown/dist/run.mjs', '--env.DSH_BUILD_FACE', face)
}
process.chdir('apps/web')
run('node_modules/vite/bin/vite.js', 'build')
