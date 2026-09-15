/**
 * Result assembly for the MR candidate-outcome search: the per-status
 * conclusion and limitation text, the licensing declaration, and the standing
 * boundary statement every result carries.
 *
 * Every settled result names what its evidence is and what it is not. A
 * catalog hit never reads as instrument validity, sample-overlap verification,
 * or a causal claim, and a language barrier or an empty scan never reads as
 * "no data" or "infeasible" — those are the two misreadings this capability's
 * minimum slice exists to prevent.
 * @module @deepseek-ai/dsh-tool-mr/result
 */

import { TAOLU_MR_META_VERSION, TAOLU_MR_TOOL_NAME } from './constants.ts'
import type { TaoluMrResult, TaoluMrSourceStamp } from './wire.ts'

/** Everything one settled result is assembled from. */
export interface BuildResultInput {
  status: TaoluMrResult['status']
  /** The query as supplied, or `null` for a catalog summary. */
  query: string | null
  sources: TaoluMrSourceStamp[]
  matches: TaoluMrResult['matches']
  matchedTotal: number
  matchesTruncated: boolean
  /** When the read and scan ran, ISO-8601 UTC to second precision. */
  queriedAt: string
}

/**
 * Assemble one settled result.
 * @param input - the status, provenance, matches, and timestamp.
 * @returns the canonical result value, complete with its limitations.
 */
export function buildResult(input: BuildResultInput): TaoluMrResult {
  return {
    status: input.status,
    metaVersion: TAOLU_MR_META_VERSION,
    tool: TAOLU_MR_TOOL_NAME,
    queriedAt: input.queriedAt,
    query: input.query,
    conclusion: conclusion(input),
    limitations: limitations(input),
    sources: input.sources,
    matches: input.matches,
    matchedTotal: input.matchedTotal,
    matchesTruncated: input.matchesTruncated,
  }
}

/** The status-specific conclusion one result states. */
function conclusion(input: BuildResultInput): string {
  switch (input.status) {
    case 'catalog_summary':
      return `Three MR outcome catalogs are readable: ${input.sources.map(counted).join('; ')}. `
        + 'Pass an English disease or phenotype keyword to search them for candidate outcome GWAS entries.'
    case 'matches': {
      const reported = input.matchesTruncated ? `; reporting the first ${String(input.matches.length)}` : ''
      return `Found ${String(input.matchedTotal)} candidate outcome GWAS ${input.matchedTotal === 1 ? 'entry' : 'entries'} `
        + `matching "${input.query}" across the three catalogs${reported}. `
        + 'A hit is a catalog entry only — see the limitations for what it does not establish.'
    }
    case 'no_match':
      return `No entry in the three catalogs matches "${input.query}". This states only that the catalogs' visible `
        + 'text fields contain no such substring; it is not a claim that no suitable GWAS exists or that an MR study is infeasible.'
    case 'need_english_query':
      return `The query "${input.query}" contains Chinese or other CJK characters, and the three catalogs are `
        + 'English-language sources, so no scan was performed. This is not a finding that the phenotype is missing from the '
        + 'catalogs or that an MR study is infeasible: provide the English disease or phenotype name and call again. '
        + 'The catalogs themselves are loaded, and their row counts are in this result.'
  }
}

/** The per-source count phrase one summary line uses. */
function counted(source: TaoluMrSourceStamp): string {
  return `${source.file}: ${String(source.totalDataRows)} data rows`
}

/** The limitations one result carries, standing ones first. */
function limitations(input: BuildResultInput): string[] {
  const lines = [
    'A catalog hit states only that the catalog lists candidate outcome GWAS entries matching the query. It is not '
    + 'evidence that usable instrumental variables exist, that exposure-outcome sample overlap was assessed, or that any '
    + 'causal claim holds; none of that is established by this search.',
    licensing(input.sources),
    'Population and sample size appear only where the catalog carries them: EBI rows carry the raw discovery-ancestry '
    + 'text and a sample size parsed from its leading count; the UKB and Finngen catalogs carry neither column, so both '
    + 'fields are null there instead of assumed.',
  ]
  if (input.sources.some(source => source.rowsTruncated)) {
    lines.push('At least one catalog declares more rows than the configured bound reads; the scan covered the read rows only.')
  }
  if (input.matchesTruncated) {
    lines.push(`More than the configured number of entries matched; only the first ${String(input.matches.length)} are reported.`)
  }
  if (input.status === 'no_match') {
    lines.push('Try a broader or differently spelled English term before concluding anything about feasibility.')
  }
  return lines
}

/**
 * The licensing declaration one result carries: per-row status where the
 * catalog declares it, and an explicit unverified statement where it does not.
 * The declaration is never omitted, so a consumer cannot mistake a missing
 * column for an absence of licensing terms.
 * @param sources - the read catalogs' stamps.
 * @returns the licensing limitation line.
 */
function licensing(sources: readonly TaoluMrSourceStamp[]): string {
  const ebi = sources.find(source => source.source === 'ebi')
  if (ebi === undefined || !ebi.license.columnPresent) {
    return 'The configured EBI.xlsx export does not carry the agreedToCc0 column, so no EBI row\'s CC0 licensing status '
      + 'could be read from this catalog: every EBI entry reports licenseStatus "unknown" and licensing must be verified '
      + 'against the full GWAS Catalog export before its summary statistics are used. The UKB and Finngen catalogs carry '
      + 'no licensing column at all.'
  }
  const parts: string[] = []
  if (ebi.license.agreed !== null) parts.push(`${String(ebi.license.agreed)} agreed to CC0`)
  if (ebi.license.notAgreed !== null) parts.push(`${String(ebi.license.notAgreed)} declined`)
  if (ebi.license.undeclared !== null) parts.push(`${String(ebi.license.undeclared)} blank or unparseable`)
  return 'Each EBI entry reports its agreedToCc0 value as the catalog stores it; among the rows this read examined, '
    + `${parts.join(', ')}. Verify a chosen entry's licensing before using its summary statistics. The UKB and Finngen `
    + 'catalogs carry no licensing column at all.'
}
