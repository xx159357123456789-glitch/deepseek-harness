import { execFileSync } from 'node:child_process'

const base = process.env.SQTL_PR_BASE

function staged(...args) {
  return execFileSync('git', ['diff', '--cached', '--no-renames', '--no-ext-diff', ...(base ? [base] : []), ...args], {
    encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  })
}

const paths = staged('--name-only', '-z').split('\0').filter(Boolean)
const coverage = [
  ['verify-cli', /^apps\/cli\//],
  ['verify-taolu-web', /^(apps\/web|packages\/bundle\/taolu-web)\//],
  ['verify-taolu-scope', /^packages\/taolu\/module-selection\//],
  ['verify-desktop', /^apps\/desktop\//],
  ['verify-gateway', /^apps\/gateway\//],
  ['verify-qa-bot', /^(apps\/qa-pi\/|scheme-studio\/(serve\.mjs|index\.html|pi-routes\.mjs)$)/],
  ['verify-scheme-studio', /^scheme-studio\//],
  ['formal-verification', /^(packages\/[^/]+\/[^/]+\/src\/|scripts\/.*invariant|.*\/invariant[.-])/],
]
const updates = staged('--name-only', '-z', '--diff-filter=AM', '--', '.agents/skills').split('\0')
for (const [skill, covered] of coverage) {
  const changed = paths.find(path => covered.test(path))
  const reviewed = updates.some(path => path.startsWith(`.agents/skills/${skill}/`) && path.endsWith('.md'))
  if (changed && !reviewed) {
    console.warn('warning: %s changed. Review %s and stage its feature map or sync record.', changed, skill)
  }
}

const rules = [
  [/\bas\s+any\b/, 'narrow the value instead of casting to any'],
  [/@ts-(ignore|expect-error|nocheck)\b/, 'resolve the TypeScript error'],
  [/\b(?:eslint|oxlint|tslint|stylelint)-disable|biome-ignore|\bnoqa\b/i, 'resolve the lint finding'],
  [/\b(?:8143|61435|62462|3195|4273|4300|8443)\b/, 'use an isolated ephemeral port'],
]

function isVerification(path) {
  return /^\.agents\/skills\/verify-[^/]+\//.test(path)
    || /(^|\/)(verify|check|test)([-./_]|$)/.test(path)
    || /^scripts\/.*[-_.](check|test)[-_.]/.test(path)
    || /(^|\/)tests\/|[.](spec|test|e2e)[.]/.test(path)
}

const files = paths.filter(isVerification)
if (files.length) {
  const diff = staged('--unified=0', '--no-color', '--no-prefix', '--', ...files)
  let file
  let number
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) number = undefined
    if (number === undefined && line.startsWith('+++ ')) file = line.slice(4)
    const hunk = /^@@ -\S+ \+(\d+)/.exec(line)
    if (hunk) number = Number(hunk[1])
    if (number === undefined || !line.startsWith('+')) continue
    for (const [pattern, fix] of rules) {
      const match = pattern.exec(line)
      if (!match) continue
      console.error('%s:%d: %s — %s', file, number, match[0], fix)
      process.exitCode = 1
    }
    number++
  }
}
