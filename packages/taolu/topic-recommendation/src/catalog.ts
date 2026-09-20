/**
 * Read access layer over a parsed catalog snapshot, mirroring the upstream
 * `CatalogDatabase` read paths from `topic_recommender/database.py`.
 *
 * Only the read paths the recommendation engine needs are mirrored, with the
 * same SQL semantics: identical filters, identical grouping, and identical
 * sort orders (SQLite `BINARY` text order, which matches JavaScript's
 * code-unit string comparison for these names). Write paths, credentials,
 * audit, and sync bookkeeping have no snapshot equivalent and are
 * deliberately absent — see the README's Known Limitations.
 *
 * The class is pure: it holds one parsed snapshot, performs no I/O, and
 * returns fresh arrays so callers can never mutate the snapshot.
 *
 * @module
 */

import type { CatalogSnapshotData } from './loader.ts'
import type { CatalogRoute, DepartmentDisease, DiseaseEvidence } from './types.ts'

/**
 * Catalog-level counts, mirroring the fields of the upstream `summary()`
 * that a snapshot can answer. The upstream also reports disease-alias count,
 * catalog update time, and the last sync run — none of which exist in the
 * exported tables, so they are absent here.
 */
export interface CatalogSummary {
  /** Rows in `catalog_routes`. */
  readonly route_count: number
  /** Routes with `sale_status = 'active'`. */
  readonly active_route_count: number
  /** Active routes that carry a non-null `solution_score`. */
  readonly scored_active_route_count: number
  /** Active routes without a `solution_score`. */
  readonly unscored_active_route_count: number
  /** Rows in `disease_evidence`. */
  readonly disease_evidence_count: number
  /** Evidence rows whose level is `approved`. */
  readonly approved_disease_evidence_count: number
  /** Rows in `department_diseases`. */
  readonly department_disease_count: number
  /** Catalog source label of the export, such as `feishu`. */
  readonly catalog_source: string
}

/** Options of {@link SnapshotCatalogDatabase.listRoutes}. */
export interface ListRoutesOptions {
  /** Keep only routes with `sale_status = 'active'`, mirroring `active_only`. */
  readonly active_only?: boolean
}

/**
 * Read-only catalog over one parsed snapshot. Method names mirror the
 * upstream `CatalogDatabase` methods they port, so the engine port can be
 * diffed line by line against the Python source.
 */
export class SnapshotCatalogDatabase {
  private readonly snapshot: CatalogSnapshotData

  /**
   * @param snapshot - Parsed snapshot data from the loader; held, not copied.
   */
  constructor(snapshot: CatalogSnapshotData) {
    this.snapshot = snapshot
  }

  /**
   * Catalog counts plus the export's catalog source, mirroring the upstream
   * `summary()`. The engine consumes `catalog_source`; the counts exist for
   * parity and diagnostics.
   * @returns The summary over this snapshot.
   */
  summary(): CatalogSummary {
    const routes = this.snapshot.routes
    const active = routes.filter(route => route.sale_status === 'active')
    const scored = active.filter(route => route.solution_score !== null)
    const evidence = this.snapshot.diseaseEvidence
    return {
      route_count: routes.length,
      active_route_count: active.length,
      scored_active_route_count: scored.length,
      unscored_active_route_count: active.length - scored.length,
      disease_evidence_count: evidence.length,
      approved_disease_evidence_count: evidence.filter(row => row.evidence_level === 'approved').length,
      department_disease_count: this.snapshot.departmentDiseases.length,
      catalog_source: this.snapshot.source.catalogSource,
    }
  }

  /**
   * List catalog routes, mirroring `list_routes`:
   * `ORDER BY catalog_order ASC, source_record_id ASC`.
   * @param options - Pass `{ active_only: true }` for the
   * `WHERE sale_status = 'active'` variant the engine uses.
   * @returns Routes in catalog order.
   */
  listRoutes(options: ListRoutesOptions = {}): CatalogRoute[] {
    const activeOnly = options.active_only === true
    const routes = this.snapshot.routes.filter(route => !activeOnly || route.sale_status === 'active')
    routes.sort(
      (a, b) =>
        a.catalog_order - b.catalog_order
        || compareText(a.source_record_id, b.source_record_id),
    )
    return routes
  }

  /**
   * List disease evidence, mirroring `list_disease_evidence`:
   * `WHERE disease IN (...)` when names are given, then
   * `ORDER BY disease, route_family`; an empty name list lists everything,
   * as the upstream falsy-tuple branch does.
   * @param diseases - Exact disease names to restrict to, or `undefined`.
   * @returns Evidence rows with the four columns the upstream selects.
   */
  listDiseaseEvidence(diseases?: readonly string[]): DiseaseEvidence[] {
    const names = diseases !== undefined && diseases.length > 0 ? new Set(diseases) : undefined
    const rows = this.snapshot.diseaseEvidence.filter(row => names === undefined || names.has(row.disease))
    rows.sort((a, b) => compareText(a.disease, b.disease) || compareText(a.route_family, b.route_family))
    return rows.map(row => ({
      disease: row.disease,
      route_family: row.route_family,
      evidence_level: row.evidence_level,
      note: row.note,
    }))
  }

  /**
   * List department-disease candidates, mirroring
   * `list_department_diseases`: for a non-blank department,
   * `WHERE department = ?` grouped by department and disease with
   * `MAX(priority)`, ordered `priority DESC, disease`; otherwise the whole
   * table grouped the same way, ordered `department, priority DESC, disease`.
   * @param department - Department name to look up, or a blank string for all.
   * @returns Candidate rows with the three columns the upstream selects.
   */
  listDepartmentDiseases(department: string): DepartmentDisease[] {
    const allDepartments = department.trim() === ''
    const rows = allDepartments
      ? this.snapshot.departmentDiseases
      : this.snapshot.departmentDiseases.filter(row => row.department === department)
    const priorities = new Map<string, number>()
    for (const row of rows) {
      const key = `${row.department}\u0000${row.disease}`
      const known = priorities.get(key)
      priorities.set(key, known === undefined ? row.priority : Math.max(known, row.priority))
    }
    const candidates = [...priorities.entries()].map(([key, priority]) => {
      const separator = key.indexOf('\u0000')
      return {
        department: key.slice(0, separator),
        disease: key.slice(separator + 1),
        priority,
      }
    })
    candidates.sort((a, b) => {
      if (!allDepartments) {
        return (b.priority - a.priority) || compareText(a.disease, b.disease)
      }
      return compareText(a.department, b.department) || (b.priority - a.priority) || compareText(a.disease, b.disease)
    })
    return candidates
  }
}

/** Compare two names the way SQLite's `BINARY` collation orders text. */
function compareText(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}
