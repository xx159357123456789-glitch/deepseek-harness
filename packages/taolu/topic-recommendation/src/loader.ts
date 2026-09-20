/**
 * Loader for the exported catalog snapshot (`dsh-taolu/catalog-snapshot@1`).
 *
 * The snapshot is the only data source of this library: it carries the three
 * upstream SQLite tables the recommender reads, one row object per table row,
 * column for column. The loader keeps the file boundary explicit and honest:
 *
 * - Data enters through an explicit argument — a file path or the file
 *   contents — never through process environment or any global state.
 * - A snapshot is only consumed together with its manifest: the loader
 *   verifies the file's SHA-256 against `snapshotSha256` before parsing, so a
 *   stale or tampered export fails loud instead of silently serving old data.
 *   This is the ported form of the upstream rule "never fall back to a stale
 *   catalog when the live source cannot be read".
 * - Table counts are asserted against both the manifest and the snapshot's
 *   own embedded `counts`, so a truncated export is rejected at load.
 * - The `data_quality_requirements_json` / `route_tags_json` columns are
 *   parsed from JSON strings into arrays, mirroring the upstream
 *   `_route_from_row`, with loud validation on the file boundary.
 *
 * @module
 */

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type {
  CatalogRoute,
  DepartmentDiseaseRow,
  DiseaseEvidenceRow,
} from './types.ts'

/** Format tag shared by every accepted snapshot and its manifest. */
export const CATALOG_SNAPSHOT_FORMAT = 'dsh-taolu/catalog-snapshot@1'

/** Provenance of the export, mirrored from the snapshot's `source` object. */
export interface CatalogSnapshotSource {
  /** Producer kind, such as `sqlite`. */
  readonly kind: string
  /** Source file the export was taken from. */
  readonly file: string
  /** Upstream catalog source label the engine reports, such as `feishu`. */
  readonly catalogSource: string
  /** Update timestamp of the upstream catalog. */
  readonly catalogUpdatedAt: string
  /** Free-form export note. */
  readonly note: string
}

/** Per-table row counts carried by both the snapshot and its manifest. */
export interface CatalogSnapshotCounts {
  /** Rows in `catalog_routes`. */
  readonly catalog_routes: number
  /** Rows in `department_diseases`. */
  readonly department_diseases: number
  /** Rows in `disease_evidence`. */
  readonly disease_evidence: number
}

/** The manifest that pins origin and content hash of one snapshot file. */
export interface CatalogSnapshotManifest {
  /** Format tag; must equal {@link CATALOG_SNAPSHOT_FORMAT}. */
  readonly format: string
  /** Expected SHA-256 (hex) of the snapshot file bytes. */
  readonly snapshotSha256: string
  /** Expected per-table row counts. */
  readonly counts: CatalogSnapshotCounts
}

/** A parsed, manifest-verified snapshot ready for the catalog access layer. */
export interface CatalogSnapshotData {
  /** Format tag of the export. */
  readonly format: string
  /** ISO timestamp of the export run. */
  readonly exportedAt: string
  /** Provenance of the export. */
  readonly source: CatalogSnapshotSource
  /** Per-table row counts asserted during parsing. */
  readonly counts: CatalogSnapshotCounts
  /** Upstream tables deliberately not exported, with the reason for each. */
  readonly excludedTables: Readonly<Record<string, string>>
  /** Catalog routes with `*_json` columns parsed, in export order. */
  readonly routes: readonly CatalogRoute[]
  /** Disease-evidence rows, in export order. */
  readonly diseaseEvidence: readonly DiseaseEvidenceRow[]
  /** Department-disease rows, in export order. */
  readonly departmentDiseases: readonly DepartmentDiseaseRow[]
}

/** Options of {@link readCatalogSnapshot}. */
export interface ReadCatalogSnapshotOptions {
  /**
   * Manifest file location; defaults to the sibling `<name>.manifest.json` of
   * the snapshot path. There is no way to skip verification: a snapshot
   * without a manifest is rejected.
   */
  readonly manifestPath?: string
}

/**
 * Read and verify a snapshot from disk.
 *
 * The file bytes are hashed and compared against the manifest's
 * `snapshotSha256` before parsing, so the caller always consumes exactly the
 * export the manifest pins.
 * @param path - Filesystem path of the snapshot JSON file.
 * @param options - Optional manifest location override.
 * @returns The parsed snapshot data.
 * @throws When the file or its manifest is missing, the hash or format does
 * not match, or the parse-time fidelity assertions fail.
 */
export function readCatalogSnapshot(path: string, options: ReadCatalogSnapshotOptions = {}): CatalogSnapshotData {
  const manifestPath = options.manifestPath ?? `${path.slice(0, -'.json'.length)}.manifest.json`
  const manifest = parseManifest(readFileSync(manifestPath, 'utf8'), manifestPath)
  const contents = readFileSync(path, 'utf8')
  const actualSha256 = createHash('sha256').update(contents, 'utf8').digest('hex')
  if (actualSha256 !== manifest.snapshotSha256) {
    throw new Error(
      `catalog snapshot hash mismatch: manifest pins ${manifest.snapshotSha256}, file ${path} hashes to ${actualSha256}`,
    )
  }
  return parseCatalogSnapshot(contents)
}

/**
 * Parse snapshot contents. Pure: no file system access, no global state.
 * @param contents - Complete UTF-8 text of a `dsh-taolu/catalog-snapshot@1` file.
 * @returns The parsed snapshot data.
 * @throws When the format tag is wrong, a structural field is missing, a
 * table's row count differs from the embedded `counts`, or a row column has
 * the wrong type.
 */
export function parseCatalogSnapshot(contents: string): CatalogSnapshotData {
  let document: unknown
  try {
    document = JSON.parse(contents)
  } catch (error) {
    throw new Error(`catalog snapshot is not valid JSON: ${(error as Error).message}`)
  }
  if (typeof document !== 'object' || document === null) {
    throw new Error('catalog snapshot must be a JSON object')
  }
  const root = document as Record<string, unknown>
  if (root['format'] !== CATALOG_SNAPSHOT_FORMAT) {
    throw new Error(`catalog snapshot format must be ${CATALOG_SNAPSHOT_FORMAT}, got ${JSON.stringify(root['format'])}`)
  }
  if (typeof root['exportedAt'] !== 'string') {
    throw new Error('catalog snapshot is missing the exportedAt string')
  }
  const source = requireSource(root['source'])
  const counts = requireCounts(root['counts'])
  const excludedTables = requireExcludedTables(root['excludedTables'])
  if (typeof root['tables'] !== 'object' || root['tables'] === null) {
    throw new Error('catalog snapshot is missing the tables object')
  }
  const tables = root['tables'] as Record<string, unknown>
  const routeRows = requireTableRows(tables['catalog_routes'], 'catalog_routes')
  const evidenceRows = requireTableRows(tables['disease_evidence'], 'disease_evidence')
  const departmentRows = requireTableRows(tables['department_diseases'], 'department_diseases')
  if (routeRows.length !== counts.catalog_routes) {
    throw new Error(
      `catalog snapshot counts mismatch: counts.catalog_routes=${String(counts.catalog_routes)}, table has ${String(routeRows.length)} rows`,
    )
  }
  if (evidenceRows.length !== counts.disease_evidence) {
    throw new Error(
      `catalog snapshot counts mismatch: counts.disease_evidence=${String(counts.disease_evidence)}, table has ${String(evidenceRows.length)} rows`,
    )
  }
  if (departmentRows.length !== counts.department_diseases) {
    throw new Error(
      `catalog snapshot counts mismatch: counts.department_diseases=${String(counts.department_diseases)}, table has ${String(departmentRows.length)} rows`,
    )
  }
  return {
    format: CATALOG_SNAPSHOT_FORMAT,
    exportedAt: root['exportedAt'],
    source,
    counts,
    excludedTables,
    routes: routeRows.map(row => routeFromRow(asRowObject(row, 'catalog_routes'))),
    diseaseEvidence: evidenceRows.map(row => evidenceRowFromRow(asRowObject(row, 'disease_evidence'))),
    departmentDiseases: departmentRows.map(row => departmentRowFromRow(asRowObject(row, 'department_diseases'))),
  }
}

/**
 * Parse and validate one manifest file's contents.
 * @param contents - Complete UTF-8 text of the manifest JSON.
 * @param manifestPath - Path the manifest was read from, for error messages.
 * @returns The validated manifest.
 * @throws When the manifest is not an object, carries the wrong format tag,
 * or misses the hash or counts fields.
 */
export function parseManifest(contents: string, manifestPath: string): CatalogSnapshotManifest {
  let document: unknown
  try {
    document = JSON.parse(contents)
  } catch (error) {
    throw new Error(`catalog snapshot manifest ${manifestPath} is not valid JSON: ${(error as Error).message}`)
  }
  if (typeof document !== 'object' || document === null) {
    throw new Error(`catalog snapshot manifest ${manifestPath} must be a JSON object`)
  }
  const root = document as Record<string, unknown>
  if (root['format'] !== CATALOG_SNAPSHOT_FORMAT) {
    throw new Error(
      `catalog snapshot manifest ${manifestPath} format must be ${CATALOG_SNAPSHOT_FORMAT}, got ${JSON.stringify(root['format'])}`,
    )
  }
  if (typeof root['snapshotSha256'] !== 'string' || root['snapshotSha256'].length !== 64) {
    throw new Error(`catalog snapshot manifest ${manifestPath} is missing a 64-char snapshotSha256`)
  }
  return {
    format: CATALOG_SNAPSHOT_FORMAT,
    snapshotSha256: root['snapshotSha256'],
    counts: requireCounts(root['counts']),
  }
}

/** Validate the snapshot `source` object at the file boundary. */
function requireSource(value: unknown): CatalogSnapshotSource {
  if (typeof value !== 'object' || value === null) {
    throw new Error('catalog snapshot source must be an object')
  }
  const root = value as Record<string, unknown>
  return {
    kind: requireString(root, 'kind', 'source'),
    file: requireString(root, 'file', 'source'),
    catalogSource: requireString(root, 'catalogSource', 'source'),
    catalogUpdatedAt: requireString(root, 'catalogUpdatedAt', 'source'),
    note: requireString(root, 'note', 'source'),
  }
}

/** Validate the snapshot `counts` object at the file boundary. */
function requireCounts(value: unknown): CatalogSnapshotCounts {
  if (typeof value !== 'object' || value === null) {
    throw new Error('catalog snapshot counts must be an object')
  }
  const root = value as Record<string, unknown>
  return {
    catalog_routes: requireInteger(root, 'catalog_routes', 'counts'),
    department_diseases: requireInteger(root, 'department_diseases', 'counts'),
    disease_evidence: requireInteger(root, 'disease_evidence', 'counts'),
  }
}

/** Validate the snapshot `excludedTables` object at the file boundary. */
function requireExcludedTables(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null) {
    throw new Error('catalog snapshot excludedTables must be an object')
  }
  const excluded: Record<string, string> = {}
  for (const [table, reason] of Object.entries(value as Record<string, unknown>)) {
    if (typeof reason !== 'string') {
      throw new Error(`catalog snapshot excludedTables.${table} must be a string`)
    }
    excluded[table] = reason
  }
  return excluded
}

/** Validate that one `tables` entry is an array. */
function requireTableRows(value: unknown, table: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`catalog snapshot table ${table} must be an array`)
  }
  return value
}

/** Coerce one table entry to a row object with a labeled error. */
function asRowObject(value: unknown, table: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    throw new Error(`catalog snapshot table ${table} must hold row objects`)
  }
  return value as Record<string, unknown>
}

/** Require one string column on a row. */
function requireString(row: Record<string, unknown>, key: string, rowLabel: string): string {
  const value = row[key]
  if (typeof value !== 'string') {
    throw new Error(`catalog snapshot row ${rowLabel}: column ${key} must be a string`)
  }
  return value
}

/** Require one integer column on a row. */
function requireInteger(row: Record<string, unknown>, key: string, rowLabel: string): number {
  const value = row[key]
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new Error(`catalog snapshot row ${rowLabel}: column ${key} must be an integer`)
  }
  return value
}

/**
 * Parse one `*_json` string column into a string array, mirroring the
 * upstream `json.loads` call.
 */
function parseStringArray(row: Record<string, unknown>, key: string, rowLabel: string): readonly string[] {
  const value = requireString(row, key, rowLabel)
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch (error) {
    throw new Error(`catalog snapshot row ${rowLabel}: column ${key} is not valid JSON: ${(error as Error).message}`)
  }
  if (!Array.isArray(parsed) || parsed.some(item => typeof item !== 'string')) {
    throw new Error(`catalog snapshot row ${rowLabel}: column ${key} must hold a JSON array of strings`)
  }
  return parsed
}

/**
 * Build the domain route from one snapshot row, mirroring the upstream
 * `_route_from_row` field for field: `data_quality_requirements_json` and
 * `route_tags_json` are parsed, `is_promoted` becomes a boolean, and
 * `solution_score` stays nullable.
 * @param row - One raw `catalog_routes` row object.
 * @returns The domain route.
 */
function routeFromRow(row: Record<string, unknown>): CatalogRoute {
  const rowLabel = typeof row['source_record_id'] === 'string' ? row['source_record_id'] : '<no id>'
  const solutionScore = row['solution_score']
  if (solutionScore !== null && typeof solutionScore !== 'number') {
    throw new Error(`catalog snapshot row ${rowLabel}: column solution_score must be a number or null`)
  }
  return {
    source_record_id: requireString(row, 'source_record_id', rowLabel),
    category1: requireString(row, 'category1', rowLabel),
    category2: requireString(row, 'category2', rowLabel),
    method_highlight: requireString(row, 'method_highlight', rowLabel),
    route_family: requireString(row, 'route_family', rowLabel),
    data_quality_requirements: parseStringArray(row, 'data_quality_requirements_json', rowLabel),
    sale_status: requireString(row, 'sale_status', rowLabel),
    is_promoted: requireInteger(row, 'is_promoted', rowLabel) !== 0,
    price: requireString(row, 'price', rowLabel),
    member_price: requireString(row, 'member_price', rowLabel),
    delivery_cycle: requireString(row, 'delivery_cycle', rowLabel),
    activity: requireString(row, 'activity', rowLabel),
    legacy_template_tag: requireString(row, 'legacy_template_tag', rowLabel),
    synced_at: requireString(row, 'synced_at', rowLabel),
    display_name: requireString(row, 'display_name', rowLabel),
    route_tags: parseStringArray(row, 'route_tags_json', rowLabel),
    recommended_talking_point: requireString(row, 'recommended_talking_point', rowLabel),
    reference_pmid: requireString(row, 'reference_pmid', rowLabel),
    benchmark_title: requireString(row, 'benchmark_title', rowLabel),
    benchmark_storyline: requireString(row, 'benchmark_storyline', rowLabel),
    replaceable_elements: requireString(row, 'replaceable_elements', rowLabel),
    input_fit_conditions: requireString(row, 'input_fit_conditions', rowLabel),
    innovation_notes: requireString(row, 'innovation_notes', rowLabel),
    proposal_header: requireString(row, 'proposal_header', rowLabel),
    basic_tier_info: requireString(row, 'basic_tier_info', rowLabel),
    professional_talking_point: requireString(row, 'professional_talking_point', rowLabel),
    lay_talking_point: requireString(row, 'lay_talking_point', rowLabel),
    customer_communication: requireString(row, 'customer_communication', rowLabel),
    feasibility_boundary: requireString(row, 'feasibility_boundary', rowLabel),
    benchmark_status: requireString(row, 'benchmark_status', rowLabel),
    positioning_label: requireString(row, 'positioning_label', rowLabel),
    topic_value: requireString(row, 'topic_value', rowLabel),
    upsell_guidance: requireString(row, 'upsell_guidance', rowLabel),
    internal_risk: requireString(row, 'internal_risk', rowLabel),
    journal: requireString(row, 'journal', rowLabel),
    impact_factor: requireString(row, 'impact_factor', rowLabel),
    score_band: requireString(row, 'score_band', rowLabel),
    data_type: requireString(row, 'data_type', rowLabel),
    service_assurance: requireString(row, 'service_assurance', rowLabel),
    solution_score: solutionScore,
    priority_recommend: requireString(row, 'priority_recommend', rowLabel),
    catalog_order: requireInteger(row, 'catalog_order', rowLabel),
  }
}

/** Validate one `disease_evidence` row at the file boundary. */
function evidenceRowFromRow(row: Record<string, unknown>): DiseaseEvidenceRow {
  const rowLabel = `${String(row['disease'] ?? '<no disease>')}/${String(row['route_family'] ?? '<no family>')}`
  return {
    disease: requireString(row, 'disease', rowLabel),
    route_family: requireString(row, 'route_family', rowLabel),
    evidence_level: requireString(row, 'evidence_level', rowLabel),
    note: requireString(row, 'note', rowLabel),
    source: requireString(row, 'source', rowLabel),
    updated_at: requireString(row, 'updated_at', rowLabel),
  }
}

/** Validate one `department_diseases` row at the file boundary. */
function departmentRowFromRow(row: Record<string, unknown>): DepartmentDiseaseRow {
  const rowLabel = `${String(row['department'] ?? '<no department>')}/${String(row['disease'] ?? '<no disease>')}`
  return {
    department: requireString(row, 'department', rowLabel),
    disease: requireString(row, 'disease', rowLabel),
    priority: requireInteger(row, 'priority', rowLabel),
    source: requireString(row, 'source', rowLabel),
    updated_at: requireString(row, 'updated_at', rowLabel),
  }
}
