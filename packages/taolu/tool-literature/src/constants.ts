/**
 * The product rules of the literature feasibility capability, and the constants
 * that name its protocol identity.
 *
 * These values come from the archived taolu implementation this package
 * migrates (`taolu-integrations/src/literature-provider.ts` and
 * `taolu-business/src/literature.ts`): the bibliometric evidence terms, the
 * result-count threshold that asks for a repetition pre-check, the ratio and
 * coverage bounds that read that check, and the curated Chinese-to-English
 * topic table that stands in for the archived knowledge base. They are product
 * rules rather than deployment choices, so a deployment cannot move them; every
 * deployment-varying bound is a validated `Config` field in `./config.ts`.
 * @module @deepseek-ai/dsh-tool-literature/constants
 */

/**
 * Tool name of the drafting step: the model drafts term slots and the relations
 * between them, and this tool only validates, normalizes, and records them.
 */
export const TAOLU_LIT_DECOMPOSE_TOOL_NAME = 'taolu_literature_decompose_topic'

/**
 * Tool name of the expansion step: the model relays the structure the user
 * confirmed, and this tool resolves it into searchable English terms.
 */
export const TAOLU_LIT_EXPAND_TOOL_NAME = 'taolu_literature_expand_plan'

/**
 * Tool name of the execution step: it measures the expression the user
 * confirmed, verbatim, and never derives one of its own.
 */
export const TAOLU_LIT_EXECUTE_TOOL_NAME = 'taolu_literature_execute_query'

/**
 * The tool name this capability registered before the three-step flow. It stays
 * part of the protocol identity because the `taoluLit` projection still folds
 * this name's durable `tool/call` and `tool/result` events, so a session
 * written by an earlier build replays to a readable run record.
 */
export const TAOLU_LIT_TOOL_NAME = 'taolu_literature_feasibility'

/**
 * Every tool name this capability registers, in flow order: draft, expand, run.
 * The `taoluLit` projection folds exactly this set, plus
 * {@link TAOLU_LIT_TOOL_NAME} for historical sessions.
 */
export const TAOLU_LIT_TOOL_NAMES = [
  TAOLU_LIT_DECOMPOSE_TOOL_NAME,
  TAOLU_LIT_EXPAND_TOOL_NAME,
  TAOLU_LIT_EXECUTE_TOOL_NAME,
] as const

/** One tool name this capability registers. */
export type TaoluLitToolName = typeof TAOLU_LIT_TOOL_NAMES[number]

/**
 * Stable refusal codes of the drafting and expansion steps, and the one refusal
 * type both `decompose` and `expand` share.
 *
 * A refusal names the rule the caller's argument broke, so the model can
 * correct that one rule and resend; the drafting tools correct nothing
 * themselves. The set is separate from
 * {@link import('./errors.ts').TaoluLitErrorCode}, which names the failures of
 * the PubMed path and is what a settled run reports.
 */
export const TAOLU_LIT_STRUCTURE_REFUSALS = {
  /** The topic is blank, or longer than the configured request bound. */
  INVALID_TOPIC: 'INVALID_TOPIC',
  /** The call carries no term slot, or more than the protocol's slot bound. */
  TERMS_OUT_OF_BOUNDS: 'TERMS_OUT_OF_BOUNDS',
  /** One term slot, or one relayed proposal field, exceeds its character bound. */
  TERM_TOO_LONG: 'TERM_TOO_LONG',
  /** One term slot is blank after trimming. */
  EMPTY_TERM_SLOT: 'EMPTY_TERM_SLOT',
  /** Two term slots carry the same text, case-insensitively. */
  DUPLICATE_TERM_SLOT: 'DUPLICATE_TERM_SLOT',
  /** `relations` does not carry exactly one operator fewer than `terms` carries slots. */
  RELATIONS_LENGTH_MISMATCH: 'RELATIONS_LENGTH_MISMATCH',
  /** `omit` removed every expansion term of one slot. */
  EMPTY_TERM_GROUP: 'EMPTY_TERM_GROUP',
} as const

/** One stable refusal code of the drafting and expansion steps. */
export type TaoluLitStructureRefusalCode
  = typeof TAOLU_LIT_STRUCTURE_REFUSALS[keyof typeof TAOLU_LIT_STRUCTURE_REFUSALS]

/**
 * Version of every `tool/result.meta` payload this capability persists, and of
 * the projection wire value. A reader refuses a payload whose version differs,
 * so a shape change cannot be mistaken for current data. The three payload
 * families (draft, plan, run) share this version because each carries the tool
 * name that produced it, which is what tells them apart. Independent of
 * `SESSION_FORMAT_VERSION`: the durable `tool/result` events are unchanged.
 */
export const TAOLU_LIT_META_VERSION = 1

/**
 * Reason code of the one conditional outcome this capability decides without
 * issuing a request: a CJK request with no curated English topic. It is a
 * stated outcome, not a failure code, so it is not part of
 * {@link import('./errors.ts').TaoluLitErrorCode}.
 */
export const TRANSLATION_UNAVAILABLE = 'TRANSLATION_UNAVAILABLE'

/**
 * The nine bibliometric terms the repetition pre-check conjoins with the
 * request expression. They are the archived provider's fixed evidence list.
 */
export const BIBLIOMETRIC_TERMS: readonly string[] = [
  'bibliometrics',
  'bibliometric',
  'bibliometry',
  'scientometrics',
  'scientometric',
  'citation analysis',
  'citation study',
  'knowledge mapping',
  'science mapping',
]

/**
 * Result count above which the archived rule ran its repetition pre-check.
 * At or below it, a topic's volume is already the answer the product reports.
 */
export const DUPLICATE_VOLUME_THRESHOLD = 300

/**
 * Share of a topic's own records that reads as a clear bibliometric coverage.
 *
 * The measured quantity is this topic's own bibliometric share — the fraction
 * of its records that the bibliometric conjunction also matched — not the
 * archived rule's comparison of two topics' volumes. The archived ratio
 * window's 1.3 upper bound compares volumes and has no counterpart here, so it
 * is not carried.
 */
export const BIBLIOMETRIC_SHARE_CLEAR_MIN = 0.7

/** Share of a topic's own records that raises a coverage risk. */
export const BIBLIOMETRIC_SHARE_RISK_MIN = 0.3

/** Shortest candidate topic term the archived title filter accepted. */
export const MIN_SEED_TERM_CHARS = 3

/** Longest candidate topic term the archived title filter accepted. */
export const MAX_SEED_TERM_CHARS = 120

/**
 * Terms the archived seed filter rejected: the bibliometric evidence terms
 * themselves plus the generic research words that carry no topic.
 */
export const CANDIDATE_TOPIC_STOPWORDS: ReadonlySet<string> = new Set([
  ...BIBLIOMETRIC_TERMS.map(term => term.toLocaleLowerCase('en-US')),
  'humans',
  'human',
  'female',
  'male',
  'adult',
  'aged',
  'middle aged',
  'review',
  'analysis',
  'study',
  'research',
  'citespace',
  'vosviewer',
  'visualization',
  'visualisation',
])

/** The Han ideograph range the archived reader refused to send to PubMed. */
export const CJK_TEXT = /[\u3400-\u9fff]/u

/** One curated English topic for a Chinese request. */
export interface CuratedTopicTranslation {
  /** The English term the request is searched under. */
  readonly translatedKeyword: string
  /** English synonyms searched beside the term. */
  readonly synonyms: readonly string[]
  /** English MeSH terms searched beside the term. */
  readonly meshTerms: readonly string[]
  /** Identifier of the table this entry belongs to. */
  readonly source: string
  /** Version of that table at the time this entry was recorded. */
  readonly sourceVersion: string
}

/**
 * Explicit Chinese-to-English topics, keyed by the normalized request. An entry
 * is a reviewed translation, never a generated one: a CJK request absent from
 * this table returns `conditional` with `TRANSLATION_UNAVAILABLE` instead of
 * sending Han text to PubMed.
 *
 * The five research concepts are the archived provider's curated table
 * verbatim. The disease entries carry the MeSH-preferred English term the
 * archived deployment read from its disease knowledge base, which this
 * repository does not contain.
 */
export const CURATED_TOPIC_TRANSLATIONS: Readonly<Record<string, CuratedTopicTranslation>> = {
  '中医': {
    translatedKeyword: 'Traditional Chinese Medicine',
    synonyms: ['Chinese medicine', 'TCM'],
    meshTerms: ['Medicine, Chinese Traditional'],
    source: 'taolu.curated-research-terms',
    sourceVersion: 'v1',
  },
  '中医药': {
    translatedKeyword: 'Traditional Chinese Medicine',
    synonyms: ['Chinese medicine', 'TCM'],
    meshTerms: ['Medicine, Chinese Traditional'],
    source: 'taolu.curated-research-terms',
    sourceVersion: 'v1',
  },
  '针灸': {
    translatedKeyword: 'Acupuncture',
    synonyms: ['acupuncture therapy'],
    meshTerms: ['Acupuncture Therapy'],
    source: 'taolu.curated-research-terms',
    sourceVersion: 'v1',
  },
  '电针': {
    translatedKeyword: 'Electroacupuncture',
    synonyms: ['electro-acupuncture', 'electro acupuncture'],
    meshTerms: ['Electroacupuncture'],
    source: 'taolu.curated-research-terms',
    sourceVersion: 'v1',
  },
  '非药物治疗': {
    translatedKeyword: 'Non-pharmacological therapy',
    synonyms: ['nonpharmacological treatment', 'non-drug therapy'],
    meshTerms: ['Nonpharmacological interventions'],
    source: 'taolu.curated-research-terms',
    sourceVersion: 'v1',
  },
  '乳腺癌': {
    translatedKeyword: 'Breast cancer',
    synonyms: ['breast carcinoma', 'breast neoplasm'],
    meshTerms: ['Breast Neoplasms'],
    source: 'taolu.curated-disease-terms',
    sourceVersion: 'v1',
  },
  '肺癌': {
    translatedKeyword: 'Lung cancer',
    synonyms: ['pulmonary carcinoma', 'lung neoplasm'],
    meshTerms: ['Lung Neoplasms'],
    source: 'taolu.curated-disease-terms',
    sourceVersion: 'v1',
  },
  '结直肠癌': {
    translatedKeyword: 'Colorectal cancer',
    synonyms: ['colon cancer', 'rectal cancer'],
    meshTerms: ['Colorectal Neoplasms'],
    source: 'taolu.curated-disease-terms',
    sourceVersion: 'v1',
  },
  '糖尿病': {
    translatedKeyword: 'Diabetes mellitus',
    synonyms: ['diabetes'],
    meshTerms: ['Diabetes Mellitus'],
    source: 'taolu.curated-disease-terms',
    sourceVersion: 'v1',
  },
  '高血压': {
    translatedKeyword: 'Hypertension',
    synonyms: ['high blood pressure'],
    meshTerms: ['Hypertension'],
    source: 'taolu.curated-disease-terms',
    sourceVersion: 'v1',
  },
  '脑卒中': {
    translatedKeyword: 'Stroke',
    synonyms: ['cerebrovascular accident', 'cerebral infarction'],
    meshTerms: ['Stroke'],
    source: 'taolu.curated-disease-terms',
    sourceVersion: 'v1',
  },
  '抑郁症': {
    translatedKeyword: 'Depression',
    synonyms: ['depressive disorder'],
    meshTerms: ['Depression'],
    source: 'taolu.curated-disease-terms',
    sourceVersion: 'v1',
  },
  '阿尔茨海默病': {
    translatedKeyword: "Alzheimer's disease",
    synonyms: ['Alzheimer disease', 'senile dementia'],
    meshTerms: ['Alzheimer Disease'],
    source: 'taolu.curated-disease-terms',
    sourceVersion: 'v1',
  },
}

/**
 * The limitation every outcome carries, whatever it measured: the capability's
 * standing statement about what a PubMed count can and cannot establish.
 */
export const STANDING_LIMITATION
  = '文献量或数量接近不构成重复的充分证据：PubMed 命中数与文献计量命中比例只作查重风险提示，必须人工阅读论文才能确认选题是否重复。'

/**
 * The limitation of a run that never issued the repetition pre-check, because
 * the topic's volume is below the threshold that asks for one. It states that
 * the reported zero is an absent measurement, so no reader can take
 * `duplicateCheck.totalResults` for a bibliometric hit count.
 */
export const NOT_PERFORMED_LIMITATION
  = '本次未执行文献计量覆盖检索：duplicateCheck.totalResults 显示 0 表示该检索未执行，不是文献计量学命中数。'

/**
 * The limitation of a run whose repetition pre-check was issued but returned no
 * result. It is a different fact from {@link NOT_PERFORMED_LIMITATION}: the
 * request ran and failed, so its zero is an unread answer rather than a
 * measurement, and the record states that separately.
 */
export const NO_RESULT_LIMITATION
  = '文献计量覆盖检索已发出但未取得结果：duplicateCheck.totalResults 显示 0 表示本次未读到命中数，不是文献计量学命中数。'

/** Identifier of the source every result cites. */
export const PUBMED_SOURCE_ID = 'pubmed'

/**
 * Version of the source descriptor a result carries (`source.version`). It
 * versions the locator's content, so a reader that does not know it refuses the
 * record rather than re-running an expression it cannot reproduce.
 */
export const PUBMED_SOURCE_VERSION = 1
