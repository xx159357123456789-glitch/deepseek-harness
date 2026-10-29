/**
 * The scheme-design catalog: the pure derivations the SchemeWorkspace renders.
 *
 * Every facet of one template is read out of the manifest entry itself — the
 * `level1` directory, the file name, and the marker arrays — so this module
 * restates no fact the archive does not carry. The derivations are the ones
 * the product owner pinned: the module set a template covers, its tumour
 * face, its tier label, its derived price in `w`, its 14-day delivery flag,
 * and the display title the card leads with. Prices are kept in tenths of a
 * `w` as integers, so budget comparisons never touch floating point.
 *
 * A file name the price and tier rules cannot read is a data defect, not a
 * presentation case: `parseSchemeEntry` throws and names the file rather than
 * inventing a number for it.
 */

/**
 * One generated template entry, as `scheme-manifest.generated.ts` writes it.
 *
 * The generated module carries data and no types, so the catalog states the
 * fields it reads. `scripts/gen-scheme-manifest.ts` owns the wider entry;
 * these fields are the ones the scheme-design page presents.
 */
export interface SchemeTemplateEntry {
  /** `relativePath` without its extension, `/`-separated. */
  readonly id: string
  /** Top-level template directory. */
  readonly level1: string
  /** Second-level directory, `null` where the group is one level deep. */
  readonly level2: string | null
  /** Path relative to `assets/scheme/templates`, `/`-separated. */
  readonly relativePath: string
  /** Original file name, extension included. */
  readonly fileName: string
  /** Lowercase hex SHA-256 of the file's bytes. */
  readonly sha256: string
  /** File size in bytes. */
  readonly bytes: number
  /** `{{variable}}` names a user fills in. */
  readonly curlyVars: readonly string[]
  /** Bracket markers a user fills in. */
  readonly userMarkers: readonly string[]
  /** Bracket markers an AI pass would generate. */
  readonly aiMarkers: readonly string[]
}

/**
 * The seven modules the scheme-design form offers, in chip order.
 *
 * These ids are the catalogue's own Chinese names — the same words the
 * template directories and file names carry — and internal matching keys on
 * them, never on localized copy.
 */
export const SCHEME_MODULE_IDS = [
  '转录组', '单细胞', '网络药理学', '网络毒理学', '孟德尔随机化', 'FAERS数据库', '文献计量学',
] as const

/** One of the seven selectable modules. */
export type SchemeModuleId = (typeof SCHEME_MODULE_IDS)[number]

/**
 * The campaign routines the scheme-design form offers, in dropdown order.
 *
 * The vocabulary is a snapshot of the Feishu 活动套路 field definition: its
 * 18 options minus the 是/否 dirty values leave these 16 real campaigns, in
 * the field's own order. Each `name` is the field's own wording, rendered
 * verbatim — the same treatment a `level1` directory name gets — so the names
 * enter no locale dictionary, while each `id` is a stable English key. Only
 * `express-14day` maps onto the archived library today (the `14DAY` level1
 * group); the follow-up scheme-library task (006) brings explicit per-template
 * activity tags, after which every campaign here can honestly match.
 */
export const SCHEME_ACTIVITIES = [
  { id: 'express-14day', name: '极速交付-14DAY' },
  { id: 'express-10day', name: '极速交付-10DAY' },
  { id: 'express-28day', name: '极速交付-28DAY' },
  { id: 'promo-618', name: '618' },
  { id: 'promo-2025-national-day', name: '25年国庆' },
  { id: 'promo-2025-double-11', name: '25年双十一' },
  { id: 'promo-2025-school-season', name: '25年开学季' },
  { id: 'member-2026-01', name: '26年1月会员日' },
  { id: 'member-2026-02', name: '26年2月会员日' },
  { id: 'member-2026-03', name: '26年3月会员日' },
  { id: 'member-2026-04', name: '26年4月会员日' },
  { id: 'member-2026-05', name: '26年5月会员日' },
  { id: 'member-2026-07', name: '26年7月会员日' },
  { id: 'member-2026-08', name: '26年8月会员日' },
  { id: 'member-2026-09', name: '26年9月会员日' },
  { id: 'member-2026-10', name: '26年10月会员日' },
] as const

/** One campaign routine of the vocabulary: its stable id and its verbatim Feishu name. */
export type SchemeActivity = (typeof SCHEME_ACTIVITIES)[number]

/** One campaign's stable internal id. */
export type SchemeActivityId = SchemeActivity['id']

/** The tumour face of a template, as the archive states it. */
export type SchemeTumorFace = '肿瘤' | '非肿瘤'

/**
 * One template's derived facets: everything the picker cards and the identity
 * card present that the manifest entry does not state literally.
 */
export interface SchemeCatalogEntry {
  /** The manifest entry the facets were read from. */
  readonly template: SchemeTemplateEntry
  /** The modules the template covers, in `SCHEME_MODULE_IDS` order. */
  readonly modules: readonly SchemeModuleId[]
  /** The tumour face, or `null` where neither the directory nor the file name states one. */
  readonly tumor: SchemeTumorFace | null
  /** The tier label the file name carries: `N+`, or `N档` for the explicit-price templates. */
  readonly tierLabel: string
  /** The tier's numeric rank, for ascending sorts. */
  readonly tierRank: number
  /** The derived price in tenths of a `w` (38 is 3.8w). */
  readonly priceTenths: number
  /** Whether the template ships in the 14-day delivery group. */
  readonly express: boolean
  /**
   * The campaign the template belongs to, or `null` for none. Distinct from
   * `express`: that flag marks the delivery group itself, while this facet
   * marks the campaign the group answers to — today only the 14DAY group
   * carries one (`express-14day`).
   */
  readonly activity: 'express-14day' | null
  /** The display title parsed from the file name, the archive's own words. */
  readonly title: string
  /** How many markers a reader still fills in: the `{{variable}}` names plus the user brackets. */
  readonly pendingCount: number
}

/** The module sets the non-14DAY top-level directories fix, verbatim. */
const LEVEL1_MODULES: Record<string, readonly SchemeModuleId[]> = {
  '单细胞': ['单细胞'],
  '转录组': ['转录组'],
  '网络药理学': ['网络药理学'],
  '孟德尔+转录组': ['孟德尔随机化', '转录组'],
}

/**
 * The file-name keywords that mark a 14DAY template's modules, keyed by the
 * canonical module id. 网药 and 网毒 are the archive's own abbreviations of
 * 网络药理学 and 网络毒理学; neither is a substring of the full word.
 */
const EXPRESS_MODULE_KEYWORDS: ReadonlyMap<SchemeModuleId, readonly string[]> = new Map([
  ['转录组', ['转录组']],
  ['单细胞', ['单细胞']],
  ['网络药理学', ['网络药理学', '网药']],
  ['网络毒理学', ['网络毒理学', '网毒']],
  ['FAERS数据库', ['FAERS数据库', 'FAERS']],
  ['文献计量学', ['文献计量学', '文献计量']],
])

/** The `level1` directory that carries the 14-day delivery templates. */
const EXPRESS_LEVEL1 = '14DAY'

/** A leading date stamp such as `20250625-` or `202507-`. */
const DATE_PREFIX = /^\d{6,8}-/

/** The trailing delivery marker of the 14DAY file names. */
const DELIVERY_SUFFIX = /-?14DAY\s*$/

/** An explicit price token such as `2.8w`. */
const EXPLICIT_PRICE = /(\d+(?:\.\d+)?)[wW]/

/** A tier token such as `5+`. */
const TIER_PLUS = /(\d+)\+/

/** The tier label of an explicit-price template, such as `1档`. */
const TIER_DANG = /(\d+)档/

/**
 * The modules one template covers.
 * @param template - the manifest entry to read.
 * @returns the module ids in canonical chip order.
 */
function deriveModules(template: SchemeTemplateEntry): readonly SchemeModuleId[] {
  if (template.level1 !== EXPRESS_LEVEL1) {
    const fixed = LEVEL1_MODULES[template.level1]
    if (fixed === undefined) {
      throw new Error(`scheme catalog: unknown level1 directory '${template.level1}' of ${template.relativePath}`)
    }
    return fixed
  }
  const derived = SCHEME_MODULE_IDS.filter(id =>
    (EXPRESS_MODULE_KEYWORDS.get(id) ?? []).some(keyword => template.fileName.includes(keyword)))
  if (derived.length === 0) {
    throw new Error(`scheme catalog: no module keyword reads out of ${template.relativePath}`)
  }
  return derived
}

/**
 * The tumour face one template carries: the `level2` directory when it states
 * one, else the file name's own wording. 非肿瘤 is checked before 肿瘤 because
 * the former contains the latter.
 * @param template - the manifest entry to read.
 * @returns the face, or `null` where the archive states none.
 */
function deriveTumor(template: SchemeTemplateEntry): SchemeTumorFace | null {
  if (template.level2 === '肿瘤' || template.level2 === '非肿瘤') return template.level2
  if (template.fileName.includes('非肿瘤')) return '非肿瘤'
  if (template.fileName.includes('肿瘤')) return '肿瘤'
  return null
}

/** One template's tier and price, as the pricing rules read them. */
interface SchemePricing {
  readonly tierLabel: string
  readonly tierRank: number
  readonly priceTenths: number
}

/**
 * The tier and price of one template.
 *
 * An explicit `X.Xw` in the file name wins, and its tier label is the `N档`
 * the name carries; otherwise the `N+` tier prices at (N−0.2)w, and a file
 * name carrying 单细胞 or 双疾病 adds 1.0w. A name neither rule reads throws:
 * a price this module cannot derive must never be guessed.
 * @param template - the manifest entry to read.
 * @returns the tier label, its numeric rank, and the price in tenths of a `w`.
 */
function derivePricing(template: SchemeTemplateEntry): SchemePricing {
  const stem = template.fileName.replace(/\.docx$/i, '')
  const explicit = stem.match(EXPLICIT_PRICE)
  if (explicit !== null) {
    const dang = stem.match(TIER_DANG)
    if (dang === null) {
      throw new Error(`scheme catalog: explicit price without a 档 tier in ${template.relativePath}`)
    }
    return {
      tierLabel: `${dang[1] as string}档`,
      tierRank: Number(dang[1]),
      priceTenths: Math.round(Number(explicit[1]) * 10),
    }
  }
  const plus = stem.match(TIER_PLUS)
  if (plus === null) {
    throw new Error(`scheme catalog: no N+ tier or explicit price in ${template.relativePath}`)
  }
  const rank = Number(plus[1])
  const premium = stem.includes('单细胞') || stem.includes('双疾病') ? 10 : 0
  return { tierLabel: `${plus[1] as string}+`, tierRank: rank, priceTenths: rank * 10 - 2 + premium }
}

/**
 * The display title of one template: the file name minus its date prefix, its
 * tier and price tokens, and its `-14DAY` suffix, with the remaining segments
 * joined on the middle dot. The method chain the name carries is kept
 * verbatim.
 * @param template - the manifest entry to read.
 * @returns the title; never empty, because an empty read throws.
 */
function deriveTitle(template: SchemeTemplateEntry): string {
  const stem = template.fileName.replace(/\.docx$/i, '')
    .replace(DATE_PREFIX, '')
    .replace(DELIVERY_SUFFIX, '')
    .replace(EXPLICIT_PRICE, '')
    .replace(TIER_PLUS, '')
    .replace(TIER_DANG, '')
  const segments = stem.split('-').map(segment => segment.trim()).filter(segment => segment !== '')
  if (segments.length === 0) {
    throw new Error(`scheme catalog: no display title reads out of ${template.relativePath}`)
  }
  return segments.join(' · ')
}

/**
 * Derive one template's catalog facets.
 * @param template - the manifest entry to read.
 * @returns the facets the picker and fill views present.
 */
export function parseSchemeEntry(template: SchemeTemplateEntry): SchemeCatalogEntry {
  const pricing = derivePricing(template)
  return {
    template,
    modules: deriveModules(template),
    tumor: deriveTumor(template),
    tierLabel: pricing.tierLabel,
    tierRank: pricing.tierRank,
    priceTenths: pricing.priceTenths,
    express: template.level1 === EXPRESS_LEVEL1,
    activity: template.level1 === EXPRESS_LEVEL1 ? 'express-14day' : null,
    title: deriveTitle(template),
    pendingCount: template.curlyVars.length + template.userMarkers.length,
  }
}

/**
 * Derive the catalog facets of a whole library, in the order given.
 * @param templates - the manifest entries to read.
 * @returns one catalog entry per template.
 */
export function buildSchemeCatalog(templates: readonly SchemeTemplateEntry[]): readonly SchemeCatalogEntry[] {
  return templates.map(parseSchemeEntry)
}

/**
 * Format a tenths-of-a-`w` price the way the archive writes it: one decimal.
 * @param tenths - the price in tenths of a `w`.
 * @returns the price text, e.g. `3.8`.
 */
export function formatSchemePrice(tenths: number): string {
  return (tenths / 10).toFixed(1)
}

/**
 * Parse the budget field: a number of `w` with at most one decimal.
 * @param raw - the raw input text.
 * @returns the budget in tenths of a `w`, or `undefined` when the text is not
 * a one-decimal number — an unreadable budget takes no part in the badges.
 */
export function parseSchemeBudget(raw: string): number | undefined {
  const trimmed = raw.trim()
  if (!/^\d+(?:\.\d)?$/.test(trimmed)) return undefined
  return Math.round(Number(trimmed) * 10)
}

/** The three verdicts a budget gives one priced template. */
export type SchemeBudgetVerdict = 'extra' | 'exact' | 'over'

/**
 * Compare one template's price against the reader's budget.
 * @param priceTenths - the template's price in tenths of a `w`.
 * @param budgetTenths - the budget in tenths of a `w`.
 * @returns `extra` when the price leaves headroom, `exact` at the budget, and
 * `over` above it.
 */
export function schemeBudgetVerdict(priceTenths: number, budgetTenths: number): SchemeBudgetVerdict {
  if (priceTenths < budgetTenths) return 'extra'
  if (priceTenths === budgetTenths) return 'exact'
  return 'over'
}

/** One matched template: its catalog entry plus how it sits against the asked combination. */
export interface SchemeMatch {
  /** The matched catalog entry. */
  readonly entry: SchemeCatalogEntry
  /** Whether the template's module set is exactly the asked combination. */
  readonly exact: boolean
  /** The modules the template covers beyond the asked combination; empty for an exact match. */
  readonly extraModules: readonly SchemeModuleId[]
}

/** The filters the scheme-design form composes. */
export interface SchemeMatchOptions {
  /** The modules the reader picked; a template must cover every one. */
  readonly modules: readonly SchemeModuleId[]
  /**
   * The campaign the reader picked; `undefined` matches the whole library,
   * and a campaign no archived template belongs to matches nothing.
   */
  readonly activity: string | undefined
  /** The free-text query over file name and relative path; empty matches everything. */
  readonly query: string
}

/**
 * The templates matching the form's filters.
 *
 * A template matches when it covers every picked module; exact combinations
 * sort ahead of supersets, and each side sorts by tier ascending. The campaign
 * pick keeps only the templates that belong to it, and the query filters on
 * file name and relative path, case-insensitively; all three compose.
 * @param catalog - the catalog entries to filter.
 * @param options - the form's filters.
 * @returns the matches, exact combinations first, then by tier ascending.
 */
export function matchSchemeEntries(
  catalog: readonly SchemeCatalogEntry[],
  options: SchemeMatchOptions,
): readonly SchemeMatch[] {
  const needle = options.query.trim().toLowerCase()
  const matches: SchemeMatch[] = []
  for (const entry of catalog) {
    if (options.activity !== undefined && entry.activity !== options.activity) continue
    if (needle !== ''
      && !entry.template.fileName.toLowerCase().includes(needle)
      && !entry.template.relativePath.toLowerCase().includes(needle)) continue
    if (!options.modules.every(id => entry.modules.includes(id))) continue
    const exact = entry.modules.length === options.modules.length
    matches.push({
      entry,
      exact,
      extraModules: exact ? [] : entry.modules.filter(id => !options.modules.includes(id)),
    })
  }
  return matches
    .map((match, index) => ({ match, index }))
    .sort((left, right) =>
      Number(!left.match.exact) - Number(!right.match.exact)
      || left.match.entry.tierRank - right.match.entry.tierRank
      || left.index - right.index)
    .map(ranked => ranked.match)
}

/**
 * The initial marker values for one picked template: every editable marker
 * starts empty, except the `{{疾病}}` variable, which carries the disease the
 * reader already typed into the requirements form.
 * @param template - the picked template.
 * @param disease - the disease text of the requirements form, verbatim.
 * @returns one value per editable marker, in manifest order.
 */
export function seedMarkerValues(template: SchemeTemplateEntry, disease: string): Record<string, string> {
  const values: Record<string, string> = {}
  for (const marker of template.curlyVars) values[marker] = marker === '疾病' ? disease : ''
  for (const marker of template.userMarkers) values[marker] = ''
  return values
}
