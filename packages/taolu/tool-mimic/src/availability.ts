/**
 * Field availability: which schema objects a cohort definition depends on, and
 * whether the configured source currently exposes them.
 *
 * The required fields are derived deterministically from the confirmed
 * definition — a call can never name a table or column itself. Availability is
 * a read-only catalog check (`information_schema.columns` / `to_regclass`), so
 * it touches no patient rows; every statement is parameterized. A missing
 * field degrades the run explicitly before the count statement is attempted.
 * @module @deepseek-ai/dsh-tool-mimic/availability
 */

import { parseCohortDefinitionInput, type CohortDefinitionInput } from './contracts.ts'
import { TaoluMimicError } from './errors.ts'
import { MAX_AVAILABILITY_FIELDS } from './constants.ts'

/** One schema object a definition's filters read from. */
export interface RequiredSourceField {
  /** The MIMIC schema, e.g. `mimiciv_hosp`. */
  schema: string
  /** The table inside the schema. */
  table: string
  /** The required column, or `null` when the table's existence suffices. */
  column: string | null
}

/** One probe result: the field and whether the catalog currently exposes it. */
export interface FieldAvailability {
  schema: string
  table: string
  column: string | null
  available: boolean
}

/** One parameterized availability probe statement. */
export interface AvailabilityProbe {
  field: RequiredSourceField
  text: string
  values: readonly unknown[]
}

/**
 * Derives the deduplicated set of schema objects the definition reads from.
 *
 * The mapping is fixed by the query builder's own SQL: a coded criterion reads
 * its ICD table's code and version columns, an age criterion reads
 * `patients.anchor_age`, a length-of-stay criterion reads the base relation's
 * end-time column, and the base population reads its own table.
 * @param definition - the confirmed cohort definition.
 * @returns the deduplicated required fields, in first-appearance order.
 * @throws {TaoluMimicError} `INVALID_RESULT` when deduplication still exceeds the probe bound.
 */
export function requiredSourceFields(definition: CohortDefinitionInput): RequiredSourceField[] {
  const confirmed = parseCohortDefinitionInput(definition)
  const fields: RequiredSourceField[] = []
  if (confirmed.basePopulation === 'icu') {
    fields.push(
      { schema: 'mimiciv_icu', table: 'icustays', column: null },
      { schema: 'mimiciv_icu', table: 'icustays', column: 'intime' },
      { schema: 'mimiciv_icu', table: 'icustays', column: 'outtime' },
    )
  } else {
    fields.push(
      { schema: 'mimiciv_hosp', table: 'admissions', column: null },
      { schema: 'mimiciv_hosp', table: 'admissions', column: 'admittime' },
      { schema: 'mimiciv_hosp', table: 'admissions', column: 'dischtime' },
    )
  }
  for (const criterion of confirmed.criteria) {
    switch (criterion.kind) {
      case 'diagnosis':
      case 'comorbidity':
        fields.push(
          { schema: 'mimiciv_hosp', table: 'diagnoses_icd', column: 'icd_code' },
          { schema: 'mimiciv_hosp', table: 'diagnoses_icd', column: 'icd_version' },
        )
        break
      case 'procedure':
        fields.push(
          { schema: 'mimiciv_hosp', table: 'procedures_icd', column: 'icd_code' },
          { schema: 'mimiciv_hosp', table: 'procedures_icd', column: 'icd_version' },
        )
        break
      case 'age':
        fields.push({ schema: 'mimiciv_hosp', table: 'patients', column: 'anchor_age' })
        break
      case 'first_admission':
        break
      case 'min_admission_hours':
        break
    }
  }
  const deduped = new Map<string, RequiredSourceField>()
  for (const field of fields) {
    const key = `${field.schema}.${field.table}.${field.column ?? ''}`
    if (!deduped.has(key)) deduped.set(key, field)
  }
  // v8 ignore next -- the fixed table set bounds deduped fields below the probe bound; the guard protects future derivations.
  if (deduped.size > MAX_AVAILABILITY_FIELDS) {
    throw new TaoluMimicError(
      'INVALID_RESULT',
      `the definition requires ${String(deduped.size)} source fields, above the probe bound of ${String(MAX_AVAILABILITY_FIELDS)}`,
    )
  }
  return [...deduped.values()]
}

/**
 * Builds one fully parameterized probe statement per required field.
 * @param fields - the required fields, as {@link requiredSourceFields} derived them.
 * @returns the probe statements, in the same order as the fields.
 */
export function buildFieldAvailabilityProbes(fields: readonly RequiredSourceField[]): AvailabilityProbe[] {
  return fields.map((field) => {
    if (field.column === null) {
      return {
        field,
        text: 'SELECT (to_regclass($1) IS NOT NULL) AS present',
        values: [`${field.schema}.${field.table}`],
      }
    }
    return {
      field,
      text: 'SELECT COUNT(*)::bigint AS present FROM information_schema.columns'
        + ' WHERE table_schema = $1 AND table_name = $2 AND column_name = $3',
      values: [field.schema, field.table, field.column],
    }
  })
}

/**
 * Decodes one probe statement's single row into an availability result.
 * @param probe - the probe the row answers.
 * @param rows - the probe's rows, however malformed.
 * @returns the field's availability.
 * @throws {TaoluMimicError} `INVALID_RESULT` when the row is not one row with one present flag.
 */
export function decodeFieldAvailability(probe: AvailabilityProbe, rows: readonly unknown[]): FieldAvailability {
  if (!Array.isArray(rows) || rows.length !== 1) throw invalidResult(probe)
  const row: unknown = rows[0]
  if (row === null || typeof row !== 'object' || Array.isArray(row)) throw invalidResult(probe)
  const record = row as Record<string, unknown>
  if (Object.keys(record).length !== 1 || !('present' in record)) throw invalidResult(probe)
  const present = decodePresentFlag(record.present)
  if (present === undefined) throw invalidResult(probe)
  return {
    schema: probe.field.schema,
    table: probe.field.table,
    column: probe.field.column,
    available: present,
  }
}

/** Reads the flag in the shapes a text-protocol row can carry it; `undefined` means unreadable. */
function decodePresentFlag(value: unknown): boolean | undefined {
  if (value === true || value === 't' || value === 'true' || value === 1 || value === '1') return true
  if (value === false || value === 'f' || value === 'false' || value === 0 || value === '0') return false
  return undefined
}

/** @returns the `INVALID_RESULT` error a malformed probe answer throws. */
function invalidResult(probe: AvailabilityProbe): TaoluMimicError {
  return new TaoluMimicError(
    'INVALID_RESULT',
    `availability probe for ${probe.field.schema}.${probe.field.table} returned an unreadable answer`,
  )
}
