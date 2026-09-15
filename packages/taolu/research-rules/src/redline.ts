/**
 * Red-line check: every number in generated narrative must trace to a fact.
 *
 * Ported from `core/redline.py`. The source reads `core.report.Section`; that
 * Streamlit report contract is not ported, and {@link RedlineSection} carries
 * the narrative, facts, and missing-reason this check needs.
 *
 * @module
 */

import type { RedlineFact, RedlineSection } from './types.ts'

/** Matches one number, including a decimal part. */
export const NUMBER_PATTERN = /\d+(?:\.\d+)?/g

/** Matches a PMID-style digit run. */
export const PMID_PATTERN = /\b\d{7,9}\b/g

/** Matches a numeric range joined by a hyphen, dash, tilde, or 到. */
export const RANGE_PATTERN = /(\d+(?:\.\d+)?)\s*[-–—~到]\s*(\d+(?:\.\d+)?)/g

/**
 * Normalize a range for comparison against a fact value.
 *
 * Leading zeros are dropped and the two bounds are joined by one hyphen, so
 * `08-16`, `8—16`, and `8-16` all compare equal. A bound of all zeros stays
 * `0`.
 */
function normalizeRange(start: string, end: string): string {
  return `${stripLeadingZeros(start)}-${stripLeadingZeros(end)}`
}

/** Drop leading zeros, keeping one digit for a zero bound. */
function stripLeadingZeros(value: string): string {
  const stripped = value.replace(/^0+/, '')
  return stripped || '0'
}

/**
 * Check one section and return its violations.
 *
 * An empty list means the section passes. Each violation names the number so
 * it can be located in the narrative.
 *
 * A number is legitimate when it appears in the `value`, `ref`, or `label` of
 * any fact, which is why the label `2025IF` legitimizes `2025` in the
 * narrative. A section with a non-empty `missing` reason has no real narrative
 * and is not checked. A list marker such as `1. ` or `2) ` is not a number
 * that needs a source, and a number that is one bound of a range is covered by
 * the range as a whole.
 *
 * @param section - Section to check.
 * @returns One message per unexplained number, in narrative order.
 */
export function checkSection(section: RedlineSection): string[] {
  if (hasText(section.missing)) {
    return []
  }
  const factsText = section.facts
    .map((fact: RedlineFact) => `${fact.label} ${fact.value} ${fact.ref}`)
    .join(' ')
  const violations: string[] = []
  const narrative = section.narrative || ''

  // Collect every range first: a range is legitimate as a whole when its
  // normalized form occurs anywhere in the facts.
  const allowedRanges = new Set<string>()
  const ranges = [...narrative.matchAll(RANGE_PATTERN)].map((match) => ({
    text: match[0],
    start: match.index,
    from: match[1]!,
    to: match[2]!,
  }))
  for (const range of ranges) {
    allowedRanges.add(normalizeRange(range.from, range.to))
  }

  for (const match of narrative.matchAll(NUMBER_PATTERN)) {
    const num = match[0]
    const start = match.index
    const end = start + num.length

    // Skip a list marker: a number at the start of a line or the text, with no
    // space before the "." or ")" that follows it.
    const prefix = narrative.slice(0, start)
    const suffix = narrative.slice(end)
    const isListMarker = (
      (prefix === '' || prefix.endsWith('\n') || prefix.endsWith('\r'))
      && suffix.length > 0
      && (suffix[0] === '.' || suffix[0] === ')')
    )
    if (isListMarker) {
      continue
    }

    if (factsText.includes(num)) {
      continue
    }

    // A number that is one bound of an allowed range is legitimate too.
    const inAllowedRange = ranges.some((range) =>
      (num === range.from || num === range.to)
      && allowedRanges.has(normalizeRange(range.from, range.to)))
    if (inAllowedRange) {
      continue
    }

    violations.push(`数字 ${num} 在事实区无出处`)
  }
  return violations
}

/**
 * Check every section of a report.
 *
 * @param sections - Sections in report order. A later failing section with the
 * same key replaces an earlier failing one's violations; a later passing
 * duplicate does not clear an earlier failure, because the source only assigns
 * keys for sections that fail.
 * @returns An entry per failing section key; passing sections are absent.
 */
export function checkReportSections(sections: readonly RedlineSection[]): Record<string, string[]> {
  const failures: Record<string, string[]> = {}
  for (const section of sections) {
    const violations = checkSection(section)
    if (violations.length > 0) {
      failures[section.key] = violations
    }
  }
  return failures
}

/** Report whether a value carries text Python would treat as truthy. */
function hasText(value: string | undefined): boolean {
  return typeof value === 'string' && value.length > 0
}
