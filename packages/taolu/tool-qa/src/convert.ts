/**
 * The conversions from a validated qa-service return to the bounded record this
 * package publishes.
 *
 * Every function here is a translation: it copies qa-service's own fields,
 * keeps its wording, and retains each value inside the configured and protocol
 * bounds. No field is derived from another, no value is recomputed, and nothing
 * the service did not say is added — an item's outcome, its routing target, its
 * boundary and advisory lines, and a phenotype's PMIDs arrive here as the
 * service produced them.
 *
 * A truncation is stated, never silent: the counts keep the service's true
 * totals, and the record's `itemsTruncated`/`entriesTruncated`/`fieldsTruncated`
 * flags plus a limitation line name what was cut.
 * @module @deepseek-ai/dsh-tool-qa/convert
 */

import { TaoluQaError } from './errors.ts'
import { WIRE_BOUNDS } from './wire.ts'
import type {
  ServiceAnswerPackage,
  ServiceKnowledge,
  ServicePhenotypeResult,
  ServiceTriageResult,
  TaoluQaAnswerRecord,
  TaoluQaKnowledgeRecord,
  TaoluQaPhenotypeRecord,
  TaoluQaTriageRecord,
} from './wire.ts'
import type { TaoluQaConfig } from './types.ts'

/** What every reading from this adapter's local-only surface states about itself. */
const LOCAL_ENGINE_LIMITATION =
  "The reading comes from qa-service's local rule path, the path its 46-question evaluation measured; "
  + 'this deployment exposes no model path, so a reading produced by one is reported as a failure rather than relabelled.'

/** The answer reading's standing statement about who owns its content. */
const ANSWER_OWNERSHIP_LIMITATION =
  'qa-service owns question extraction, retrieval, boundary gating, and answer wording; this adapter copies them. '
  + 'An answer is a draft for an internal scheme reviewer to check before any customer reply.'

/** The triage reading's standing statement about who owns the classification. */
const TRIAGE_OWNERSHIP_LIMITATION =
  "The seven-type classification and its next action are qa-service's own decision, reported here without re-derivation."

/** The phenotype reading's standing statements about what it returns and what it needs. */
const PHENOTYPE_LIMITATIONS = [
  "Only PMIDs are returned, per the service's own rule: no disease name, journal, impact factor, author, or gene count is added here.",
  "The lookup reaches Feishu and PubMed through the service's own client rather than the harness web seam, so it needs "
  + 'FEISHU_APP_ID and FEISHU_APP_SECRET in the host environment and follows the service\'s own request pacing.',
]

/** The knowledge reading's standing statement about what the audit view is. */
const KNOWLEDGE_LIMITATION =
  "This is an audit view of the entries qa-service would answer from, not a search interface: it returns the approved "
  + "entries of the deployment's knowledge file in their read order."

/** One conversion's field-retention rule and the truncation fact it owns. */
interface Retention {
  /**
   * Retain one required string inside its protocol ceiling.
   * @param value - the service's own value.
   * @param ceiling - the ceiling that field's schema declares.
   * @returns the retained text.
   */
  text(value: string, ceiling: number): string
  /**
   * Retain one field the service may have left absent.
   * @param value - the service's own value, if it reported one.
   * @param ceiling - the ceiling that field's schema declares.
   * @returns the retained text, or `null` when the service reported none.
   */
  maybe(value: string | null | undefined, ceiling: number): string | null
  /**
   * Retain one list the service may have left absent.
   * @param value - the service's own list, if it reported one.
   * @param max - the maximum entries that field's schema declares.
   * @returns the retained list, empty when the service reported none.
   */
  list<T>(value: readonly T[] | undefined, max: number): T[]
  /**
   * Whether any value was cut to fit a bound.
   * @returns true once this retention has dropped characters or entries.
   */
  cut(): boolean
}

/**
 * Build one conversion's retention rule: the configured character bound,
 * lowered by the protocol ceiling each field's own schema declares.
 * @param limit - the configured character bound.
 * @returns the retention, whose `cut()` reports whether anything was dropped.
 */
function retentionFor(limit: number): Retention {
  let cut = false
  const text = (value: string, ceiling: number): string => {
    const max = Math.min(limit, ceiling)
    if (value.length <= max) return value
    cut = true
    return value.slice(0, max)
  }
  return {
    text,
    maybe: (value, ceiling) => value === null || value === undefined ? null : text(value, ceiling),
    list: <T>(value: readonly T[] | undefined, max: number): T[] => {
      const values = value ?? []
      if (values.length <= max) return [...values]
      cut = true
      return values.slice(0, max)
    },
    cut: () => cut,
  }
}

/**
 * Refuse a reading the service produced on a path this deployment does not
 * publish.
 * @param engine - the engine the service reported.
 * @throws {TaoluQaError} `MODEL_PATH_UNSUPPORTED` when the service took its model path.
 */
function assertLocalEngine(engine: 'local' | 'model'): void {
  if (engine === 'local') return
  throw new TaoluQaError(
    'MODEL_PATH_UNSUPPORTED',
    'qa-service took its model path because OPENAI_API_KEY is set in the host environment; '
    + 'this deployment exposes the local rule path only, so the reading is not published under an engine label it did not use',
  )
}

/**
 * The line a truncated collection states, appended to that reading's limitations.
 * @param what - the collection's name.
 * @param retained - how many entries the record kept.
 * @param total - how many entries the service produced.
 * @returns the limitation line.
 */
function truncationLimitation(what: string, retained: number, total: number): string {
  return `Only the first ${String(retained)} of ${String(total)} ${what} are retained; the configured bound cut the rest, `
    + "and every count in this reading still reports the service's own totals."
}

/**
 * Convert one validated answer package into its bounded record.
 * @param value - the service's validated `answerPackage` return.
 * @param config - the deployment configuration supplying the bounds.
 * @returns the retained reading, with its truncation facts.
 * @throws {TaoluQaError} `MODEL_PATH_UNSUPPORTED` when the service took its model path.
 */
export function toAnswerRecord(value: ServiceAnswerPackage, config: TaoluQaConfig): TaoluQaAnswerRecord {
  assertLocalEngine(value.engine)
  const keep = retentionFor(config.maxFieldChars)
  const source = value.items
  const retained = keep.list(source, Math.min(config.maxAnswerItems, WIRE_BOUNDS.items))
  const items = retained.map(item => ({
    id: keep.text(item.id, WIRE_BOUNDS.id),
    type: item.type,
    outcome: item.outcome,
    rawQuestion: keep.text(item.rawQuestion, WIRE_BOUNDS.text),
    sourceQuote: keep.text(item.sourceQuote, WIRE_BOUNDS.text),
    background: keep.text(item.background, WIRE_BOUNDS.note),
    answer: keep.maybe(item.answer, WIRE_BOUNDS.text),
    answerKind: item.answerKind ?? null,
    sourceEntryIds: keep.list(item.sourceEntryIds, WIRE_BOUNDS.nested).map(id => keep.text(id, WIRE_BOUNDS.id)),
    pattern: keep.maybe(item.pattern, WIRE_BOUNDS.note),
    evidence: item.evidence === undefined ? null : {
      entryId: keep.text(item.evidence.entryId, WIRE_BOUNDS.id),
      sourceRefs: keep.list(item.evidence.sourceRefs, WIRE_BOUNDS.nested).map(ref => ({
        doc: keep.text(ref.doc, WIRE_BOUNDS.note),
        quote: keep.text(ref.quote, WIRE_BOUNDS.text),
      })),
      reviewer: keep.maybe(item.evidence.reviewer, WIRE_BOUNDS.note),
      reviewedAt: keep.maybe(item.evidence.reviewedAt, WIRE_BOUNDS.timestamp),
    },
    supportingEntryIds: keep.list(item.supportingEntryIds, WIRE_BOUNDS.nested).map(id => keep.text(id, WIRE_BOUNDS.id)),
    boundaries: keep.list(item.boundaries, WIRE_BOUNDS.lines).map(line => keep.text(line, WIRE_BOUNDS.note)),
    advisories: keep.list(item.advisories, WIRE_BOUNDS.lines).map(line => keep.text(line, WIRE_BOUNDS.note)),
    routeTo: keep.maybe(item.routeTo, WIRE_BOUNDS.note),
    routeReason: keep.maybe(item.routeReason, WIRE_BOUNDS.note),
  }))
  const itemsTruncated = retained.length < source.length
  return {
    tool: 'qa_answer',
    metaVersion: 1,
    engine: 'local',
    conclusion: `qa-service's local rule path read ${String(value.stats.total)} question(s) from this request: `
      + `${String(value.stats.answered)} answered and ${String(value.stats.routed)} routed.`,
    limitations: [
      LOCAL_ENGINE_LIMITATION,
      ANSWER_OWNERSHIP_LIMITATION,
      ...itemsTruncated ? [truncationLimitation('items', items.length, source.length)] : [],
    ],
    stats: value.stats,
    items,
    itemsTruncated,
    fieldsTruncated: keep.cut(),
  }
}

/**
 * Convert one validated triage result into its bounded record.
 * @param value - the service's validated `triage` return.
 * @param config - the deployment configuration supplying the bounds.
 * @returns the retained reading, with its truncation facts.
 * @throws {TaoluQaError} `MODEL_PATH_UNSUPPORTED` when the service took its model path.
 */
export function toTriageRecord(value: ServiceTriageResult, config: TaoluQaConfig): TaoluQaTriageRecord {
  assertLocalEngine(value.engine)
  const keep = retentionFor(config.maxFieldChars)
  const source = value.items
  const retained = keep.list(source, WIRE_BOUNDS.items)
  const items = retained.map(item => ({
    id: keep.text(item.id, WIRE_BOUNDS.id),
    rawQuestion: keep.text(item.rawQuestion, WIRE_BOUNDS.text),
    background: keep.text(item.background, WIRE_BOUNDS.note),
    type: item.type,
    nextAction: keep.text(item.nextAction, WIRE_BOUNDS.note),
    checklist: keep.list(item.checklist, WIRE_BOUNDS.lines).map(line => keep.text(line, WIRE_BOUNDS.text)),
    confidence: item.confidence,
    g: item.g === undefined ? null : {
      riskLevel: item.g.riskLevel,
      presupposedClaims: keep.list(item.g.presupposedClaims, WIRE_BOUNDS.lines).map(claim => keep.text(claim, WIRE_BOUNDS.text)),
      fragileSteps: keep.list(item.g.fragileSteps, WIRE_BOUNDS.lines).map(step => keep.text(step, WIRE_BOUNDS.note)),
      fallbackAdvice: keep.list(item.g.fallbackAdvice, WIRE_BOUNDS.lines).map(advice => keep.text(advice, WIRE_BOUNDS.text)),
      clientMessage: keep.text(item.g.clientMessage, WIRE_BOUNDS.text),
    },
  }))
  const itemsTruncated = retained.length < source.length
  return {
    tool: 'qa_triage',
    metaVersion: 1,
    engine: 'local',
    conclusion: `qa-service's local rule path classified ${String(source.length)} item(s) from this request.`,
    limitations: [
      LOCAL_ENGINE_LIMITATION,
      TRIAGE_OWNERSHIP_LIMITATION,
      ...itemsTruncated ? [truncationLimitation('items', items.length, source.length)] : [],
    ],
    items,
    itemsTruncated,
    fieldsTruncated: keep.cut(),
  }
}

/**
 * Convert one validated phenotype result into its bounded record.
 *
 * The PMID list is never truncated: an answered reading always carries the
 * service's complete list, and a list longer than the configured bound fails
 * the call instead of returning a shorter one.
 * @param value - the service's validated `phenotypeSource` return.
 * @param config - the deployment configuration supplying the bounds.
 * @returns the retained reading.
 * @throws {TaoluQaError} `PMID_OVER_BOUND` when the answer resolves more PMIDs than the configured bound.
 */
export function toPhenotypeRecord(value: ServicePhenotypeResult, config: TaoluQaConfig): TaoluQaPhenotypeRecord {
  const keep = retentionFor(config.maxFieldChars)
  const pmids = value.pmids ?? []
  const bound = Math.min(config.maxPmids, WIRE_BOUNDS.pmids)
  if (pmids.length > bound) {
    throw new TaoluQaError(
      'PMID_OVER_BOUND',
      `qa-service resolved ${String(pmids.length)} PMIDs for this phenotype, above the configured bound of ${String(bound)}; `
      + 'a trimmed PMID list would not be the answer the service produced',
    )
  }
  const phenotype = keep.maybe(value.phenotype, WIRE_BOUNDS.note)
  const routeReason = keep.maybe(value.routeReason, WIRE_BOUNDS.note)
  return {
    tool: 'qa_phenotype_source',
    metaVersion: 1,
    engine: 'local',
    conclusion: value.outcome === 'answered'
      ? `qa-service resolved ${String(pmids.length)} PMID(s)${phenotype === null ? '' : ` for phenotype "${phenotype}"`}.`
      : `qa-service returned no PMID for this request: ${routeReason ?? 'it reported no route reason'}`,
    limitations: [LOCAL_ENGINE_LIMITATION, ...PHENOTYPE_LIMITATIONS],
    outcome: value.outcome,
    phenotype,
    pmids: pmids.map(pmid => keep.text(pmid, WIRE_BOUNDS.id)),
    routeReason,
    detail: value.detail,
    fieldsTruncated: keep.cut(),
  }
}

/**
 * Convert one validated knowledge reading into its bounded record.
 * @param value - the service's validated `{ revision, entries }` reading.
 * @param config - the deployment configuration supplying the bounds.
 * @returns the retained reading, with its truncation facts.
 */
export function toKnowledgeRecord(value: ServiceKnowledge, config: TaoluQaConfig): TaoluQaKnowledgeRecord {
  const keep = retentionFor(config.maxFieldChars)
  const source = value.entries
  const retained = keep.list(source, Math.min(config.maxKnowledgeEntries, WIRE_BOUNDS.entries))
  const revision = keep.text(value.revision, WIRE_BOUNDS.revision)
  const entries = retained.map(entry => ({
    id: keep.text(entry.id, WIRE_BOUNDS.id),
    track: entry.track,
    questionType: keep.text(entry.questionType, WIRE_BOUNDS.note),
    rawQuestion: keep.text(entry.rawQuestion, WIRE_BOUNDS.text),
    background: keep.text(entry.background, WIRE_BOUNDS.text),
    terms: keep.list(entry.terms, WIRE_BOUNDS.nested).map(term => keep.text(term, WIRE_BOUNDS.note)),
    minScore: entry.minScore,
    approvedAnswer: keep.text(entry.approvedAnswer, WIRE_BOUNDS.text),
    applicability: keep.text(entry.applicability, WIRE_BOUNDS.text),
    boundaries: keep.list(entry.boundaries, WIRE_BOUNDS.lines).map(line => keep.text(line, WIRE_BOUNDS.note)),
    sourceRefs: keep.list(entry.sourceRefs, WIRE_BOUNDS.nested).map(ref => ({
      doc: keep.text(ref.doc, WIRE_BOUNDS.note),
      quote: keep.text(ref.quote, WIRE_BOUNDS.text),
    })),
    reviewer: keep.maybe(entry.reviewer, WIRE_BOUNDS.note),
    reviewedAt: keep.maybe(entry.reviewedAt, WIRE_BOUNDS.timestamp),
    revision: entry.revision,
  }))
  const entriesTruncated = retained.length < source.length
  return {
    tool: 'qa_knowledge',
    metaVersion: 1,
    engine: 'local',
    conclusion: `The approved knowledge revision ${revision} holds ${String(source.length)} `
      + `entr${source.length === 1 ? 'y' : 'ies'}.`,
    limitations: [
      LOCAL_ENGINE_LIMITATION,
      KNOWLEDGE_LIMITATION,
      ...entriesTruncated ? [truncationLimitation('entries', entries.length, source.length)] : [],
    ],
    revision,
    entries,
    entriesTruncated,
    fieldsTruncated: keep.cut(),
  }
}
