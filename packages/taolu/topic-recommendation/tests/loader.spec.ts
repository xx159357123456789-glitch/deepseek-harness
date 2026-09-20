/**
 * Loader behavior tests: manifest-verified reading of the exported snapshot,
 * count fidelity against the manifest, and `*_json` column parsing.
 */

import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import { SnapshotCatalogDatabase, type CatalogSummary } from '../src/catalog.ts'
import { CATALOG_SNAPSHOT_FORMAT, parseCatalogSnapshot, parseManifest, readCatalogSnapshot } from '../src/loader.ts'
import type { CatalogRouteRow, DiseaseEvidenceRow } from '../src/types.ts'

/** Repository root, four levels above this tests directory. */
const repoRoot = join(import.meta.dirname, '..', '..', '..', '..')
const snapshotPath = join(repoRoot, 'assets', 'topic', 'catalog-snapshot.json')
const manifestPath = `${snapshotPath.slice(0, -'.json'.length)}.manifest.json`

const tempRoot = mkdtempSync(join(tmpdir(), 'dsh-topic-rec-loader-'))

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true })
})

/** One complete valid raw route row; tests override single columns. */
function makeRouteRow(overrides: Partial<CatalogRouteRow> = {}): CatalogRouteRow {
  return {
    source_record_id: 'recTest000001',
    category1: '转录组',
    category2: '转录组',
    method_highlight: '转录组+通路分析',
    route_family: 'geo_bulk',
    data_quality_requirements_json: '[]',
    sale_status: 'active',
    is_promoted: 0,
    price: '3.8W',
    member_price: '',
    delivery_cycle: '2个月',
    activity: '',
    legacy_template_tag: '',
    display_name: '',
    route_tags_json: '[]',
    recommended_talking_point: '',
    reference_pmid: '',
    benchmark_title: '',
    benchmark_storyline: '',
    replaceable_elements: '',
    input_fit_conditions: '',
    innovation_notes: '',
    proposal_header: '',
    basic_tier_info: '',
    professional_talking_point: '',
    lay_talking_point: '',
    customer_communication: '',
    feasibility_boundary: '',
    benchmark_status: '',
    positioning_label: '',
    topic_value: '',
    upsell_guidance: '',
    internal_risk: '',
    journal: '',
    impact_factor: '',
    score_band: '',
    data_type: '',
    service_assurance: '',
    solution_score: null,
    priority_recommend: '',
    catalog_order: 1,
    synced_at: '2026-09-04T01:44:08+00:00',
    ...overrides,
  }
}

/** Build a snapshot JSON text from parts. */
function snapshotText(options: {
  counts?: { catalog_routes: number; department_diseases: number; disease_evidence: number }
  routes?: readonly CatalogRouteRow[]
  evidence?: readonly unknown[]
  departments?: readonly unknown[]
  format?: string
}): string {
  return JSON.stringify({
    format: options.format ?? CATALOG_SNAPSHOT_FORMAT,
    exportedAt: '2026-09-15T07:41:29.404Z',
    source: {
      kind: 'sqlite',
      file: 'C:/tmp/topic-recommender.sqlite3',
      catalogSource: 'feishu',
      catalogUpdatedAt: '2026-09-04T01:44:08+00:00',
      note: 'test',
    },
    counts: options.counts ?? {
      catalog_routes: options.routes?.length ?? 0,
      department_diseases: options.departments?.length ?? 0,
      disease_evidence: options.evidence?.length ?? 0,
    },
    excludedTables: {},
    tables: {
      catalog_routes: options.routes ?? [],
      disease_evidence: options.evidence ?? [],
      department_diseases: options.departments ?? [],
    },
  })
}

describe('readCatalogSnapshot', () => {
  test('loads the exported snapshot with counts equal to the manifest', () => {
    const snapshot = readCatalogSnapshot(snapshotPath)
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      counts: { catalog_routes: number; department_diseases: number; disease_evidence: number }
    }
    expect(snapshot.format).toBe(CATALOG_SNAPSHOT_FORMAT)
    expect(snapshot.counts).toEqual(manifest.counts)
    expect(snapshot.routes).length(manifest.counts.catalog_routes)
    expect(snapshot.diseaseEvidence).length(manifest.counts.disease_evidence)
    expect(snapshot.departmentDiseases).length(manifest.counts.department_diseases)
    expect(snapshot.source.catalogSource).toBe('feishu')
    expect(snapshot.exportedAt).not.toBe('')
  })

  test('rejects file bytes that do not match the pinned manifest hash', () => {
    const dir = join(tempRoot, 'hash-mismatch')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'snapshot.json'), '{"format":"wrong"}', 'utf8')
    writeFileSync(
      join(dir, 'snapshot.manifest.json'),
      JSON.stringify({
        format: CATALOG_SNAPSHOT_FORMAT,
        snapshotSha256: createHash('sha256').update('other bytes', 'utf8').digest('hex'),
        counts: { catalog_routes: 0, department_diseases: 0, disease_evidence: 0 },
      }),
      'utf8',
    )
    expect(() => readCatalogSnapshot(join(dir, 'snapshot.json'))).toThrowError(/hash mismatch/)
  })

  test('rejects a missing manifest instead of serving unverified data', () => {
    const dir = join(tempRoot, 'no-manifest')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'snapshot.json'), snapshotText({}), 'utf8')
    expect(() => readCatalogSnapshot(join(dir, 'snapshot.json'))).toThrowError(/ENOENT/)
  })
})

describe('parseCatalogSnapshot', () => {
  test('parses the two *_json columns, the promotion flag, and the nullable score', () => {
    const snapshot = parseCatalogSnapshot(snapshotText({
      routes: [makeRouteRow({
        data_quality_requirements_json: '["drug_study","manual:靶点清单"]',
        route_tags_json: '["虚拟敲除"]',
        is_promoted: 1,
        solution_score: 8.5,
      })],
    }))
    const route = snapshot.routes[0]
    expect(route).toBeDefined()
    expect(route?.data_quality_requirements).toEqual(['drug_study', 'manual:靶点清单'])
    expect(route?.route_tags).toEqual(['虚拟敲除'])
    expect(route?.is_promoted).toBe(true)
    expect(route?.solution_score).toBe(8.5)
  })

  test('maps a zero promotion flag to false and keeps a null score null', () => {
    const snapshot = parseCatalogSnapshot(snapshotText({ routes: [makeRouteRow({})] }))
    const route = snapshot.routes[0]
    expect(route?.is_promoted).toBe(false)
    expect(route?.solution_score).toBeNull()
  })

  test('rejects a table whose row count differs from the embedded counts', () => {
    const text = snapshotText({
      counts: { catalog_routes: 2, department_diseases: 0, disease_evidence: 0 },
      routes: [makeRouteRow({})],
    })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/counts mismatch.*catalog_routes/)
  })

  test('rejects a wrong format tag', () => {
    expect(() => parseCatalogSnapshot(snapshotText({ format: 'dsh-taolu/catalog-snapshot@0' })))
      .toThrowError(/format must be/)
  })

  test('rejects a route row with a non-JSON *_json column', () => {
    const text = snapshotText({ routes: [makeRouteRow({ data_quality_requirements_json: 'not-json' })] })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/not valid JSON/)
  })

  test('rejects a route row whose *_json column is not a string array', () => {
    const text = snapshotText({ routes: [makeRouteRow({ route_tags_json: '{"tag":1}' })] })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/JSON array of strings/)
  })

  test('rejects a route row with a non-integer promotion flag', () => {
    const text = snapshotText({ routes: [makeRouteRow({ is_promoted: 'yes' as unknown as number })] })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/is_promoted must be an integer/)
  })

  test('rejects a route row with a non-numeric, non-null score', () => {
    const text = snapshotText({ routes: [makeRouteRow({ solution_score: '8.5' as unknown as null })] })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/solution_score must be a number or null/)
  })

  test('rejects a department row with a non-integer priority', () => {
    const text = snapshotText({
      departments: [{
        department: '乳腺外科',
        disease: '乳腺癌',
        priority: 'high',
        source: 'geo_verified_full',
        updated_at: '2026-09-04T01:44:08+00:00',
      }],
    })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/priority must be an integer/)
  })

  test('rejects malformed JSON input', () => {
    expect(() => parseCatalogSnapshot('{nope')).toThrowError(/not valid JSON/)
  })
})

describe('parseManifest', () => {
  test('accepts the exported manifest', () => {
    const manifest = parseManifest(readFileSync(manifestPath, 'utf8'), manifestPath)
    expect(manifest.format).toBe(CATALOG_SNAPSHOT_FORMAT)
    expect(manifest.snapshotSha256).toMatch(/^[0-9a-f]{64}$/u)
    expect(manifest.counts.catalog_routes).toBe(142)
  })

  test('rejects a manifest without a 64-char hash', () => {
    const text = JSON.stringify({
      format: CATALOG_SNAPSHOT_FORMAT,
      snapshotSha256: 'abc',
      counts: { catalog_routes: 0, department_diseases: 0, disease_evidence: 0 },
    })
    expect(() => parseManifest(text, 'memory')).toThrowError(/snapshotSha256/)
  })

  test('rejects malformed manifest JSON', () => {
    expect(() => parseManifest('{nope', 'memory')).toThrowError(/manifest memory is not valid JSON/)
  })

  test('rejects a manifest that is not a JSON object', () => {
    expect(() => parseManifest('5', 'memory')).toThrowError(/manifest memory must be a JSON object/)
  })

  test('rejects a manifest with a wrong format tag', () => {
    const text = JSON.stringify({
      format: 'dsh-taolu/catalog-snapshot@0',
      snapshotSha256: 'a'.repeat(64),
      counts: { catalog_routes: 0, department_diseases: 0, disease_evidence: 0 },
    })
    expect(() => parseManifest(text, 'memory')).toThrowError(/format must be/)
  })
})

describe('parseCatalogSnapshot structural validation', () => {
  const validCounts = { catalog_routes: 1, department_diseases: 0, disease_evidence: 0 }

  test('rejects a JSON scalar as the root document', () => {
    expect(() => parseCatalogSnapshot('"text"')).toThrowError(/must be a JSON object/)
  })

  test('rejects a snapshot without an exportedAt string', () => {
    const text = JSON.stringify({
      format: CATALOG_SNAPSHOT_FORMAT,
      source: { kind: 'sqlite', file: 'x', catalogSource: 'feishu', catalogUpdatedAt: 't', note: 'n' },
      counts: validCounts,
      tables: { catalog_routes: [makeRouteRow({})], disease_evidence: [], department_diseases: [] },
    })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/exportedAt/)
  })

  test('rejects a snapshot without the tables object', () => {
    const text = JSON.stringify({
      format: CATALOG_SNAPSHOT_FORMAT,
      exportedAt: '2026-09-15T07:41:29.404Z',
      source: { kind: 'sqlite', file: 'x', catalogSource: 'feishu', catalogUpdatedAt: 't', note: 'n' },
      counts: validCounts,
      excludedTables: {},
    })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/tables object/)
  })

  test('rejects a non-object source', () => {
    const text = JSON.stringify({
      format: CATALOG_SNAPSHOT_FORMAT,
      exportedAt: 't',
      source: 'feishu',
      counts: validCounts,
      excludedTables: {},
      tables: { catalog_routes: [makeRouteRow({})], disease_evidence: [], department_diseases: [] },
    })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/source must be an object/)
  })

  test('rejects non-object counts', () => {
    const text = JSON.stringify({
      format: CATALOG_SNAPSHOT_FORMAT,
      exportedAt: 't',
      source: { kind: 'sqlite', file: 'x', catalogSource: 'feishu', catalogUpdatedAt: 't', note: 'n' },
      counts: 'three',
      excludedTables: {},
      tables: { catalog_routes: [makeRouteRow({})], disease_evidence: [], department_diseases: [] },
    })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/counts must be an object/)
  })

  test('rejects a non-object excludedTables', () => {
    const text = JSON.stringify({
      format: CATALOG_SNAPSHOT_FORMAT,
      exportedAt: 't',
      source: { kind: 'sqlite', file: 'x', catalogSource: 'feishu', catalogUpdatedAt: 't', note: 'n' },
      counts: validCounts,
      excludedTables: 'none',
      tables: { catalog_routes: [makeRouteRow({})], disease_evidence: [], department_diseases: [] },
    })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/excludedTables must be an object/)
  })

  test('rejects a non-string excludedTables reason', () => {
    const text = JSON.stringify({
      format: CATALOG_SNAPSHOT_FORMAT,
      exportedAt: 't',
      source: { kind: 'sqlite', file: 'x', catalogSource: 'feishu', catalogUpdatedAt: 't', note: 'n' },
      counts: validCounts,
      excludedTables: { access_keys: 1 },
      tables: { catalog_routes: [makeRouteRow({})], disease_evidence: [], department_diseases: [] },
    })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/excludedTables\.access_keys must be a string/)
  })

  test('rejects a table that is not an array', () => {
    const text = JSON.stringify({
      format: CATALOG_SNAPSHOT_FORMAT,
      exportedAt: 't',
      source: { kind: 'sqlite', file: 'x', catalogSource: 'feishu', catalogUpdatedAt: 't', note: 'n' },
      counts: validCounts,
      excludedTables: {},
      tables: { catalog_routes: { rows: 1 }, disease_evidence: [], department_diseases: [] },
    })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/table catalog_routes must be an array/)
  })

  test('rejects a table entry that is not a row object', () => {
    const text = JSON.stringify({
      format: CATALOG_SNAPSHOT_FORMAT,
      exportedAt: 't',
      source: { kind: 'sqlite', file: 'x', catalogSource: 'feishu', catalogUpdatedAt: 't', note: 'n' },
      counts: validCounts,
      excludedTables: {},
      tables: { catalog_routes: [42], disease_evidence: [], department_diseases: [] },
    })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/must hold row objects/)
  })

  test('rejects a route row with a non-string column and labels it by id', () => {
    const text = snapshotText({ routes: [makeRouteRow({ category1: 123 as unknown as string })] })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/recTest000001: column category1 must be a string/)
  })

  test('labels a route row without a string id as <no id>', () => {
    const text = snapshotText({ routes: [makeRouteRow({ source_record_id: 42 as unknown as string })] })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/row <no id>: column source_record_id must be a string/)
  })

  test('rejects evidence-count mismatches separately from route counts', () => {
    const text = snapshotText({
      counts: { catalog_routes: 0, department_diseases: 0, disease_evidence: 3 },
      evidence: [evidenceRow('肺癌', 'geo_bulk')],
    })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/counts\.disease_evidence=3, table has 1 rows/)
  })

  test('rejects department-count mismatches separately from route counts', () => {
    const text = snapshotText({
      counts: { catalog_routes: 0, department_diseases: 2, disease_evidence: 0 },
      departments: [{ department: '肿瘤科', disease: '肺癌', priority: 5, source: 's', updated_at: 't' }],
    })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/counts\.department_diseases=2, table has 1 rows/)
  })

  test('labels an evidence row without a disease name as <no disease>', () => {
    const text = snapshotText({
      evidence: [{ route_family: 'geo_bulk', note: '', source: 's', updated_at: 't', evidence_level: 'approved' }],
    })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/row <no disease>\/geo_bulk: column disease must be a string/)
  })

  test('labels an evidence row without a family as <no family>', () => {
    const text = snapshotText({
      evidence: [{ disease: '肺癌', note: '', source: 's', updated_at: 't', evidence_level: 'approved' }],
    })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/row 肺癌\/<no family>: column route_family must be a string/)
  })

  test('labels a department row without department and disease as <no …>', () => {
    const text = snapshotText({
      departments: [{ priority: 1, source: 's', updated_at: 't' }],
    })
    expect(() => parseCatalogSnapshot(text)).toThrowError(/row <no department>\/<no disease>: column department must be a string/)
  })
})

function evidenceRow(disease: string, route_family: string): DiseaseEvidenceRow {
  return { disease, route_family, evidence_level: 'approved', note: '', source: 's', updated_at: 't' }
}

describe('SnapshotCatalogDatabase read paths', () => {
  function catalogWithTables(): { database: SnapshotCatalogDatabase; summary: CatalogSummary } {
    const snapshot = parseCatalogSnapshot(snapshotText({
      routes: [
        makeRouteRow({ source_record_id: 'recB', catalog_order: 1, sale_status: 'active' }),
        makeRouteRow({ source_record_id: 'recA2', catalog_order: 1, sale_status: 'inactive', method_highlight: '停售路线' }),
        makeRouteRow({ source_record_id: 'recA', catalog_order: 2, sale_status: 'active', solution_score: 7 }),
      ],
      evidence: [
        { disease: '肺癌', route_family: 'geo_bulk', evidence_level: 'approved', note: 'n', source: 's1', updated_at: 't' },
        { disease: '乳腺癌', route_family: 'geo_bulk', evidence_level: 'candidate', note: '', source: 's1', updated_at: 't' },
      ],
      departments: [
        { department: '呼吸科', disease: '哮喘', priority: 5, source: 's', updated_at: 't' },
        { department: '肿瘤科', disease: '乳腺癌', priority: 9, source: 's', updated_at: 't' },
        { department: '肿瘤科', disease: '结直肠癌', priority: 9, source: 's', updated_at: 't' },
        { department: '肿瘤科', disease: '肺癌', priority: 1, source: 's', updated_at: 't' },
        { department: '肿瘤科', disease: '肺癌', priority: 8, source: 's2', updated_at: 't' },
      ],
    }))
    const database = new SnapshotCatalogDatabase(snapshot)
    return { database, summary: database.summary() }
  }

  test('listRoutes breaks catalog_order ties by source_record_id and filters active only', () => {
    const { database } = catalogWithTables()
    const all = database.listRoutes()
    expect(all.map(route => route.source_record_id)).toEqual(['recA2', 'recB', 'recA'])
    const active = database.listRoutes({ active_only: true })
    expect(active.map(route => route.source_record_id)).toEqual(['recB', 'recA'])
  })

  test('listDiseaseEvidence without names lists everything, sorted by disease then family', () => {
    const { database } = catalogWithTables()
    const all = database.listDiseaseEvidence()
    expect(all.map(row => row.disease)).toEqual(['乳腺癌', '肺癌'])
    const empty = database.listDiseaseEvidence([])
    expect(empty).length(2)
    const filtered = database.listDiseaseEvidence(['肺癌'])
    expect(filtered.map(row => row.disease)).toEqual(['肺癌'])
  })

  test('listDepartmentDiseases for one department groups maxima and breaks priority ties by disease', () => {
    const { database } = catalogWithTables()
    const candidates = database.listDepartmentDiseases('肿瘤科')
    expect(candidates).toEqual([
      { department: '肿瘤科', disease: '乳腺癌', priority: 9 },
      { department: '肿瘤科', disease: '结直肠癌', priority: 9 },
      { department: '肿瘤科', disease: '肺癌', priority: 8 },
    ])
  })

  test('listDepartmentDiseases for a blank string lists and sorts every department', () => {
    const { database } = catalogWithTables()
    const blank = database.listDepartmentDiseases('')
    expect(blank.map(row => `${row.department}/${row.disease}/${String(row.priority)}`)).toEqual([
      '呼吸科/哮喘/5',
      '肿瘤科/乳腺癌/9',
      '肿瘤科/结直肠癌/9',
      '肿瘤科/肺癌/8',
    ])
    const whitespace = database.listDepartmentDiseases('  ')
    expect(whitespace).length(4)
  })

  test('summary reports the derivable counts and the export catalog source', () => {
    const { summary } = catalogWithTables()
    expect(summary).toEqual({
      route_count: 3,
      active_route_count: 2,
      scored_active_route_count: 1,
      unscored_active_route_count: 1,
      disease_evidence_count: 2,
      approved_disease_evidence_count: 1,
      department_disease_count: 5,
      catalog_source: 'feishu',
    })
  })
})
