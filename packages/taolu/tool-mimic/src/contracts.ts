/**
 * The cohort-definition input contract, the feasibility threshold verdict, and
 * the stable definition hash.
 *
 * Ported from the taolu owner module `mimic-cohort-feasibility.ts` and the
 * subset of `taolu-contracts` it consumes. The browser contract's workspace
 * bookkeeping (versions, statuses, timestamps, study context) is intentionally
 * absent: a tool call carries only the fields that decide cohort membership,
 * so the hash covers exactly those fields and nothing else.
 *
 * Validation is hand-written with exact-object checks for the same reason the
 * owner modules narrow their results that way: unknown fields are rejected, so
 * a payload cannot smuggle an unchecked value into the query builder.
 * @module @deepseek-ai/dsh-tool-mimic/contracts
 */

import { createHash } from 'node:crypto'
import {
  MAX_CODES_PER_CRITERION,
  MAX_CRITERIA_COUNT,
  MIMIC_COHORT_COUNT_THRESHOLD,
} from './constants.ts'
import { TaoluMimicError } from './errors.ts'

export { MIMIC_COHORT_COUNT_THRESHOLD } from './constants.ts'
export { TaoluMimicError } from './errors.ts'

/** The base population a cohort counts from. */
export type CohortBasePopulation = 'icu' | 'hospital'

/** One ICD code with the display label and code-system version the user saw. */
export interface CohortCode {
  /** The code system; fixes the `icd_version` the database filter compares. */
  system: 'icd9' | 'icd10'
  /** The code exactly as supplied, before dot-stripping normalization. */
  code: string
  /** The human label of the code, carried for the funnel display only. */
  label: string
  /** The code-system version the label came from, carried for provenance. */
  version: string
}

/** A coded criterion: diagnosis, procedure, or comorbidity codes, in or out. */
export interface CodedCohortCriterion {
  kind: 'diagnosis' | 'procedure' | 'comorbidity'
  id: string
  mode: 'include' | 'exclude'
  label: string
  codes: readonly CohortCode[]
}

/** An age-band criterion over `patients.anchor_age`. */
export interface AgeCohortCriterion {
  kind: 'age'
  id: string
  min: number
  max: number
}

/** A first-admission (or not-first) criterion over the base relation. */
export interface FirstAdmissionCohortCriterion {
  kind: 'first_admission'
  id: string
  value: boolean
}

/** A minimum length-of-stay criterion over the base relation's end time. */
export interface MinAdmissionHoursCohortCriterion {
  kind: 'min_admission_hours'
  id: string
  hours: number
}

/** One cohort criterion of any supported kind. */
export type CohortCriterion =
  | CodedCohortCriterion
  | AgeCohortCriterion
  | FirstAdmissionCohortCriterion
  | MinAdmissionHoursCohortCriterion

/** The tool-level cohort definition: exactly the fields that decide membership. */
export interface CohortDefinitionInput {
  id: string
  basePopulation: CohortBasePopulation
  criteria: readonly CohortCriterion[]
}

/** The feasibility verdict for one observed or unavailable final count. */
export type CohortCountVerdict = 'met' | 'not_met' | 'unable_to_determine'

/** The verdict result, carrying the threshold exactly as users see it. */
export interface CohortCountVerdictResult {
  /** Present only for a valid count; absent means the verdict is undetermined. */
  finalCount?: number
  threshold: {
    operator: 'gt'
    value: typeof MIMIC_COHORT_COUNT_THRESHOLD
  }
  verdict: CohortCountVerdict
}

/**
 * Applies the presales feasibility rule exactly as presented to users: a cohort
 * is feasible only when its observed count is strictly greater than 1,000.
 * Invalid or unavailable counts never become a negative verdict — they return
 * `unable_to_determine`, so a failed lookup can never masquerade as "not
 * feasible". Ported unchanged from the taolu owner module.
 * @param finalCount - the observed final funnel count, if one exists.
 * @returns the verdict with the fixed threshold.
 */
export function deriveCohortCountVerdict(
  finalCount: number | null | undefined,
): CohortCountVerdictResult {
  const threshold = { operator: 'gt' as const, value: MIMIC_COHORT_COUNT_THRESHOLD }

  if (
    typeof finalCount !== 'number'
    || !Number.isFinite(finalCount)
    || !Number.isInteger(finalCount)
    || finalCount < 0
  ) {
    return { threshold, verdict: 'unable_to_determine' }
  }

  return {
    finalCount,
    threshold,
    verdict: finalCount > MIMIC_COHORT_COUNT_THRESHOLD ? 'met' : 'not_met',
  }
}

/**
 * Produces a stable identity for the fields that affect cohort membership.
 * Workspace bookkeeping is excluded; code ordering is normalized while
 * criterion order remains meaningful. Ported unchanged from the taolu owner
 * module.
 * @param definition - the cohort definition to hash.
 * @returns the lowercase hex SHA-256 of the canonical form.
 */
export function cohortDefinitionHash(definition: CohortDefinitionInput): string {
  const normalized = parseCohortDefinitionInput(definition)
  const canonical = {
    basePopulation: normalized.basePopulation,
    criteria: normalized.criteria.map((criterion) => {
      switch (criterion.kind) {
        case 'diagnosis':
        case 'procedure':
        case 'comorbidity':
          return {
            id: criterion.id,
            kind: criterion.kind,
            mode: criterion.mode,
            label: criterion.label,
            codes: [...criterion.codes]
              .sort(compareCohortCodes)
              .map(code => ({
                system: code.system,
                code: code.code,
                label: code.label,
                version: code.version,
              })),
          }
        case 'age':
          return {
            id: criterion.id,
            kind: criterion.kind,
            min: criterion.min,
            max: criterion.max,
          }
        case 'first_admission':
          return {
            id: criterion.id,
            kind: criterion.kind,
            value: criterion.value,
          }
        case 'min_admission_hours':
          return {
            id: criterion.id,
            kind: criterion.kind,
            hours: criterion.hours,
          }
      }
    }),
  }

  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}

/**
 * Parses and confirms a model-supplied cohort definition.
 *
 * Every field is bounds-checked and each object holds exactly the keys its
 * kind declares, so the query builder can trust every value it reads.
 * @param value - the candidate definition, however malformed.
 * @returns the confirmed definition.
 * @throws {TaoluMimicError} code `INVALID_INPUT`, naming the first violation.
 */
export function parseCohortDefinitionInput(value: unknown): CohortDefinitionInput {
  const object = exactObject(value, 'cohortDefinition', ['id', 'basePopulation', 'criteria'])
  const id = trimmedText(object.id, 'cohortDefinition.id', 1, 128)
  const basePopulation = object.basePopulation
  if (basePopulation !== 'icu' && basePopulation !== 'hospital') {
    throw invalidInput('cohortDefinition.basePopulation must be "icu" or "hospital"')
  }
  if (!Array.isArray(object.criteria)) throw invalidInput('cohortDefinition.criteria must be an array')
  if (object.criteria.length > MAX_CRITERIA_COUNT) {
    throw invalidInput(`cohortDefinition.criteria must hold at most ${String(MAX_CRITERIA_COUNT)} criteria`)
  }
  const criteria = object.criteria.map((candidate, index) => parseCriterion(candidate, `criteria[${String(index)}]`))
  return { id, basePopulation, criteria }
}

/** The exact key set each criterion kind declares, mirroring the taolu contract. */
const CRITERION_KEYS: Record<CohortCriterion['kind'], readonly string[]> = {
  diagnosis: ['kind', 'id', 'mode', 'label', 'codes'],
  procedure: ['kind', 'id', 'mode', 'label', 'codes'],
  comorbidity: ['kind', 'id', 'mode', 'label', 'codes'],
  age: ['kind', 'id', 'min', 'max'],
  first_admission: ['kind', 'id', 'value'],
  min_admission_hours: ['kind', 'id', 'hours'],
}

const CRITERION_KINDS: readonly string[] = Object.keys(CRITERION_KEYS)

/** Whether one candidate string names a supported criterion kind. */
function isCriterionKind(kind: string): kind is CohortCriterion['kind'] {
  return CRITERION_KINDS.includes(kind)
}

/** Parses one criterion of any kind, with `path` naming it in error messages. */
function parseCriterion(value: unknown, path: string): CohortCriterion {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw invalidInput(`${path} must be an object`)
  }
  const kind = (value as Record<string, unknown>).kind
  if (typeof kind !== 'string' || !isCriterionKind(kind)) {
    throw invalidInput(`${path}.kind must be one of ${CRITERION_KINDS.join(', ')}`)
  }
  const object = exactObject(value, path, CRITERION_KEYS[kind])
  const id = trimmedText(object.id, `${path}.id`, 1, 128)
  switch (kind) {
    case 'diagnosis':
    case 'procedure':
    case 'comorbidity': {
      const mode = object.mode
      if (mode !== 'include' && mode !== 'exclude') {
        throw invalidInput(`${path}.mode must be "include" or "exclude"`)
      }
      const label = trimmedText(object.label, `${path}.label`, 1, 500)
      if (!Array.isArray(object.codes)) throw invalidInput(`${path}.codes must be an array`)
      if (object.codes.length < 1 || object.codes.length > MAX_CODES_PER_CRITERION) {
        throw invalidInput(`${path}.codes must hold between 1 and ${String(MAX_CODES_PER_CRITERION)} codes`)
      }
      const codes = object.codes.map((candidate, index) => parseCode(candidate, `${path}.codes[${String(index)}]`))
      return { kind, id, mode, label, codes }
    }
    case 'age': {
      const min = boundedInteger(object.min, `${path}.min`, 0, 120)
      const max = boundedInteger(object.max, `${path}.max`, 0, 120)
      if (min > max) throw invalidInput(`${path}.min must not exceed max`)
      return { kind, id, min, max }
    }
    case 'first_admission': {
      if (typeof object.value !== 'boolean') throw invalidInput(`${path}.value must be a boolean`)
      return { kind, id, value: object.value }
    }
    case 'min_admission_hours': {
      const hours = object.hours
      if (typeof hours !== 'number' || !Number.isFinite(hours) || hours < 0 || hours > 24 * 365) {
        throw invalidInput(`${path}.hours must be a finite number between 0 and ${String(24 * 365)}`)
      }
      return { kind, id, hours }
    }
  }
}

/** Parses one ICD code entry with its label and code-system version. */
function parseCode(value: unknown, path: string): CohortCode {
  const object = exactObject(value, path, ['system', 'code', 'label', 'version'])
  if (object.system !== 'icd9' && object.system !== 'icd10') {
    throw invalidInput(`${path}.system must be "icd9" or "icd10"`)
  }
  return {
    system: object.system,
    code: trimmedText(object.code, `${path}.code`, 1, 32),
    label: trimmedText(object.label, `${path}.label`, 1, 500),
    version: trimmedText(object.version, `${path}.version`, 1, 128),
  }
}

/**
 * Rejects any object whose key set is not exactly `keys`, mirroring the owner
 * modules' exact-object narrowing: an unknown key is a payload this parser
 * never approved, not an ignored extra.
 */
function exactObject(
  value: unknown,
  path: string,
  keys: readonly string[],
): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw invalidInput(`${path} must be an object`)
  }
  const record = value as Record<string, unknown>
  const actualKeys = Object.keys(record)
  if (actualKeys.length !== keys.length || actualKeys.some(key => !keys.includes(key))) {
    throw invalidInput(`${path} must hold exactly the keys ${keys.join(', ')}`)
  }
  return record
}

/** A trimmed string inside its inclusive character bounds. */
function trimmedText(value: unknown, path: string, min: number, max: number): string {
  if (typeof value !== 'string') throw invalidInput(`${path} must be a string`)
  const trimmed = value.trim()
  if (trimmed.length < min || trimmed.length > max) {
    throw invalidInput(`${path} must be a string of ${String(min)}..${String(max)} characters after trimming`)
  }
  return trimmed
}

/** A safe integer inside its inclusive bounds. */
function boundedInteger(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw invalidInput(`${path} must be an integer between ${String(min)} and ${String(max)}`)
  }
  return value
}

/** @returns an `INVALID_INPUT` error with a complete, path-qualified message. */
function invalidInput(message: string): TaoluMimicError {
  return new TaoluMimicError('INVALID_INPUT', `invalid cohort definition: ${message}`)
}

/** Total order over codes, normalizing code ordering for the hash. */
function compareCohortCodes(
  left: CohortCode,
  right: CohortCode,
): number {
  return left.system.localeCompare(right.system)
    || left.code.localeCompare(right.code)
    || left.version.localeCompare(right.version)
    || left.label.localeCompare(right.label)
}
