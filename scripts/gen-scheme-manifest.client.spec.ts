/**
 * Pins the scheme-design template manifest against the templates that ship in
 * this repository.
 *
 * Every expectation here is recomputed from `assets/scheme/templates/**` at run
 * time; nothing is compared against the read-only source copy the templates were
 * migrated from, which no clone contains. Three facts are pinned as constants
 * because they are measurements of the assets rather than of the generator: the
 * fingerprint of the sorted `relativePath`/`sha256` table, one named template's
 * three marker groups, and the number of templates that carry variables or
 * user-fillable markers. `manifest.json` and the browser data plane are read
 * back from disk so a stale committed projection fails here.
 */

import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SCHEME_MANIFEST } from '../packages/client/ui-taolu-research/src/client/scheme-manifest.generated.ts'
import { collectSchemeManifest, renderClientManifestModule, renderManifestJson } from './gen-scheme-manifest.ts'

const root = resolve(import.meta.dirname, '..')
const TEMPLATE_ROOT = join(root, 'assets', 'scheme', 'templates')
const MANIFEST_PATH = join(root, 'assets', 'scheme', 'manifest.json')
const CLIENT_MODULE_PATH = join(root, 'packages', 'client', 'ui-taolu-research', 'src', 'client', 'scheme-manifest.generated.ts')

/** The seven source groups and how many templates each one holds. */
const GROUPS = [
  ['14DAY', 13],
  ['转录组/肿瘤', 8],
  ['转录组/非肿瘤', 5],
  ['单细胞/肿瘤', 4],
  ['单细胞/非肿瘤', 4],
  ['网络药理学', 6],
  ['孟德尔+转录组', 6],
] as const

const TEMPLATE_TOTAL = 46

/**
 * SHA-256 of `JSON.stringify(rows)`, where `rows` is the sorted list of
 * `[relativePath, sha256]` pairs. Measured from the committed templates.
 */
const GOLDEN_TABLE_SHA256 = '17577d947284d1d559a32ce4b4590e229955c12d746c8df2f81ff51be521795d'

/**
 * SHA-256 of `JSON.stringify(markerRows)`, where `markerRows` is the list of
 * `[relativePath, curlyVars, userMarkers, aiMarkers]` rows — markers included —
 * for the same sorted templates. The table fingerprint above covers only paths
 * and hashes, so without this one a marker could be rewritten in 45 of the 46
 * templates and every other assertion here would still pass. Measured from the
 * committed templates.
 */
const GOLDEN_MARKER_SHA256 = '2bbce1b7f9ea928975912e22fdc65343f9e04e267e29d22e2ebe73490141aa73'

/**
 * The template whose markers Word split across several runs, pinned item by
 * item. Every marker in it is split — `{{表型}}` as `{{`/`表型`/`}}`, `[2个]` as
 * `[2`/`个`/`]`, `[某一组织]` as `[`/`某一组织`/`]` — so matching one run at a
 * time extracts nothing at all from this template.
 */
const PINNED_TEMPLATE = '孟德尔+转录组/6+ 转录组MR.docx'

/** `PINNED_TEMPLATE`'s three marker groups, in first-occurrence order. */
const PINNED_MARKERS = {
  curlyVars: ['疾病', '表型'],
  userMarkers: ['[2个]'],
  aiMarkers: ['[英文名]', '[某一组织]'],
}

/** Templates carrying at least one `{{variable}}`, measured from the corpus. */
const MIN_CURLY_TEMPLATES = 46

/** Templates carrying at least one user-fillable bracket marker, measured from the corpus. */
const MIN_USER_MARKER_TEMPLATES = 34

/** Every template path under the template root, `/`-separated and sorted. */
function templateFiles(directory = TEMPLATE_ROOT, prefix = ''): string[] {
  const found: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) found.push(...templateFiles(join(directory, entry.name), path))
    else found.push(path)
  }
  return found.sort()
}

describe('the migrated scheme-design templates', () => {
  it('ships every template in the seven source groups and nothing else', () => {
    const files = templateFiles()

    expect(files).toHaveLength(TEMPLATE_TOTAL)
    expect(files.filter(file => !file.endsWith('.docx'))).toEqual([])
    for (const [group, count] of GROUPS) {
      expect(files.filter(file => file.startsWith(`${group}/`)), group).toHaveLength(count)
    }
    expect([...new Set(files.map(file => file.slice(0, file.lastIndexOf('/'))))].sort())
      .toEqual(GROUPS.map(([group]) => group).sort())
  })

  it('gives every template a relative path of its own', () => {
    const entries = collectSchemeManifest(root)

    expect(entries).toHaveLength(TEMPLATE_TOTAL)
    expect(new Set(entries.map(entry => entry.relativePath)).size).toBe(TEMPLATE_TOTAL)
    expect(new Set(entries.map(entry => entry.id)).size).toBe(TEMPLATE_TOTAL)
    expect(entries.map(entry => entry.relativePath)).toEqual(templateFiles())
  })

  it('reads each group into the manifest levels the sidebar groups by', () => {
    const entries = collectSchemeManifest(root)
    const byPath = new Map(entries.map(entry => [entry.relativePath, entry]))

    expect(byPath.get('14DAY/3+-FAERS数据库-单药物的安全性评估-14DAY.docx')).toMatchObject({
      id: '14DAY/3+-FAERS数据库-单药物的安全性评估-14DAY',
      level1: '14DAY',
      level2: null,
      fileName: '3+-FAERS数据库-单药物的安全性评估-14DAY.docx',
    })
    expect(byPath.get('网络药理学/2+网药方案-中药.docx')).toMatchObject({ level1: '网络药理学', level2: null })
    expect(byPath.get('转录组/肿瘤/肿瘤 2+方案.docx')).toMatchObject({ level1: '转录组', level2: '肿瘤' })
    expect(byPath.get('孟德尔+转录组/6+ 转录组MR.docx')).toMatchObject({ level1: '孟德尔+转录组', level2: null })
  })

  it('pins the sorted relativePath/sha256 table to one golden fingerprint', () => {
    const rows = collectSchemeManifest(root)
      .map(entry => [entry.relativePath, entry.sha256])
      .sort((left, right) => (left[0] ?? '') < (right[0] ?? '') ? -1 : 1)

    expect(rows).toHaveLength(TEMPLATE_TOTAL)
    expect(createHash('sha256').update(JSON.stringify(rows)).digest('hex')).toBe(GOLDEN_TABLE_SHA256)
  })

  it('pins every template marker payload to one golden fingerprint', () => {
    const rows = collectSchemeManifest(root)
      .map(entry => [entry.relativePath, [...entry.curlyVars], [...entry.userMarkers], [...entry.aiMarkers]])
      .sort((left, right) => (left[0] ?? '') < (right[0] ?? '') ? -1 : 1)

    expect(rows).toHaveLength(TEMPLATE_TOTAL)
    expect(createHash('sha256').update(JSON.stringify(rows)).digest('hex')).toBe(GOLDEN_MARKER_SHA256)
  })

  it('agrees with each template size on disk', () => {
    for (const entry of collectSchemeManifest(root)) {
      const size = statSync(join(TEMPLATE_ROOT, ...entry.relativePath.split('/'))).size
      expect(size, entry.relativePath).toBe(entry.bytes)
    }
  })

  it('reads the three marker groups of a template Word split across runs', () => {
    const entry = collectSchemeManifest(root).find(candidate => candidate.relativePath === PINNED_TEMPLATE)
    if (entry === undefined) throw new Error(`${PINNED_TEMPLATE} is missing from the manifest`)

    expect({
      curlyVars: [...entry.curlyVars],
      userMarkers: [...entry.userMarkers],
      aiMarkers: [...entry.aiMarkers],
    }).toEqual(PINNED_MARKERS)
    expect(entry.curlyVars.length + entry.userMarkers.length + entry.aiMarkers.length).toBeGreaterThan(0)
  })

  it('keeps every bracket marker in exactly one group and finds both groups in the corpus', () => {
    const entries = collectSchemeManifest(root)
    const curly = entries.filter(entry => entry.curlyVars.length > 0)
    const user = entries.filter(entry => entry.userMarkers.length > 0)

    expect(curly.length).toBeGreaterThanOrEqual(MIN_CURLY_TEMPLATES)
    expect(user.length).toBeGreaterThanOrEqual(MIN_USER_MARKER_TEMPLATES)
    for (const entry of entries) {
      expect(entry.userMarkers.filter(marker => entry.aiMarkers.includes(marker)), entry.relativePath).toEqual([])
      expect(new Set(entry.curlyVars).size, entry.relativePath).toBe(entry.curlyVars.length)
      expect(new Set(entry.userMarkers).size, entry.relativePath).toBe(entry.userMarkers.length)
      expect(new Set(entry.aiMarkers).size, entry.relativePath).toBe(entry.aiMarkers.length)
    }
  })
})

describe('the committed projections of the manifest', () => {
  it('serves the browser data plane the same entries as the templates', () => {
    const entries = collectSchemeManifest(root)

    expect(SCHEME_MANIFEST).toHaveLength(TEMPLATE_TOTAL)
    expect(SCHEME_MANIFEST).toEqual(entries)
  })

  it('re-reads and re-serializes the manifest twice into identical bytes', () => {
    const first = renderManifestJson(collectSchemeManifest(root))
    const second = renderManifestJson(collectSchemeManifest(root))
    const moduleFirst = renderClientManifestModule(collectSchemeManifest(root))
    const moduleSecond = renderClientManifestModule(collectSchemeManifest(root))

    expect(second).toBe(first)
    expect(moduleSecond).toBe(moduleFirst)
    expect(readFileSync(MANIFEST_PATH, 'utf8')).toBe(first)
    expect(readFileSync(CLIENT_MODULE_PATH, 'utf8')).toBe(moduleFirst)
  })

  it('commits a manifest.json that parses back to the recomputed entries', () => {
    const committed: unknown = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'))

    expect(committed).toEqual(collectSchemeManifest(root))
  })
})
