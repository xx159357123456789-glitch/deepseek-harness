/**
 * The scheme-design catalog's pure derivations, asserted against the shipped
 * 46-entry manifest and against synthetic entries for the boundaries one real
 * entry cannot reach.
 *
 * The shipped manifest is the acceptance record: every entry must read a
 * module set, a tier, a price, and a display title out of its file name, and
 * the pricing rules are pinned on the entries whose arithmetic the product
 * owner checked by hand. A file name the rules cannot read must throw, never
 * fall back to a guessed number.
 */
import { describe, expect, it } from 'vitest'
import {
  buildSchemeCatalog, formatSchemePrice, matchSchemeEntries, parseSchemeBudget,
  parseSchemeEntry, SCHEME_ACTIVITIES, SCHEME_MODULE_IDS, schemeBudgetVerdict, seedMarkerValues,
  type SchemeModuleId, type SchemeTemplateEntry,
} from '../src/client/scheme-catalog.ts'
import { SCHEME_MANIFEST } from '../src/client/scheme-manifest.generated.ts'

/** The catalog over the shipped library, derived once for every case that reads it. */
const CATALOG = buildSchemeCatalog(SCHEME_MANIFEST)

/**
 * One manifest entry the shipped library does not hold, for the boundaries
 * the 46 real entries cannot reach.
 * @param partial - the fields that differ from the base entry.
 * @returns the entry.
 */
function synthetic(partial: Partial<SchemeTemplateEntry> & { id: string }): SchemeTemplateEntry {
  return {
    level1: '转录组',
    level2: null,
    relativePath: `${partial.id}.docx`,
    fileName: `${partial.id}.docx`,
    sha256: '0'.repeat(64),
    bytes: 1,
    curlyVars: [],
    userMarkers: [],
    aiMarkers: [],
    ...partial,
  }
}

/**
 * The one shipped catalog entry by manifest id.
 * @param id - the manifest id.
 * @returns the catalog entry.
 */
function shipped(id: string) {
  const entry = CATALOG.find(candidate => candidate.template.id === id)
  if (entry === undefined) throw new Error(`the shipped manifest holds no ${id}`)
  return entry
}

describe('the shipped library', () => {
  it('reads every one of the 46 real templates with no fallback', () => {
    expect(CATALOG).toHaveLength(46)
    for (const entry of CATALOG) {
      expect(entry.modules.length).toBeGreaterThan(0)
      for (const id of entry.modules) expect(SCHEME_MODULE_IDS).toContain(id)
      expect(entry.tierLabel).toMatch(/^(\d+\+|\d+档)$/)
      expect(entry.priceTenths).toBeGreaterThan(0)
      expect(entry.title.length).toBeGreaterThan(0)
      expect(entry.pendingCount).toBe(entry.template.curlyVars.length + entry.template.userMarkers.length)
      expect(entry.express).toBe(entry.template.level1 === '14DAY')
      // The campaign facet rides the delivery group: only the 14DAY group
      // belongs to a campaign today, and that campaign is 极速交付-14DAY.
      expect(entry.activity).toBe(entry.express ? 'express-14day' : null)
    }
  })

  it('mirrors the Feishu 活动套路 field definition: the 16 real campaigns, verbatim and in order', () => {
    // The field defines 18 options; the 是/否 dirty values are filtered out,
    // leaving this snapshot — the dropdown's source of truth.
    expect(SCHEME_ACTIVITIES.map(item => `${item.id}=${item.name}`)).toEqual([
      'express-14day=极速交付-14DAY',
      'express-10day=极速交付-10DAY',
      'express-28day=极速交付-28DAY',
      'promo-618=618',
      'promo-2025-national-day=25年国庆',
      'promo-2025-double-11=25年双十一',
      'promo-2025-school-season=25年开学季',
      'member-2026-01=26年1月会员日',
      'member-2026-02=26年2月会员日',
      'member-2026-03=26年3月会员日',
      'member-2026-04=26年4月会员日',
      'member-2026-05=26年5月会员日',
      'member-2026-07=26年7月会员日',
      'member-2026-08=26年8月会员日',
      'member-2026-09=26年9月会员日',
      'member-2026-10=26年10月会员日',
    ])
    expect(new Set(SCHEME_ACTIVITIES.map(item => item.id)).size).toBe(16)
  })

  it('prices the tiers the way the owner pinned them', () => {
    // 4+ 网药 prices at (4−0.2)w; 3+ 单细胞 and 5+ 双疾病 add the 1.0w premium;
    // 10+ 转录组 carries no premium.
    expect(shipped('网络药理学/4+网药方案-中药 ').priceTenths).toBe(38)
    expect(shipped('单细胞/肿瘤/3+单细胞方案').priceTenths).toBe(38)
    expect(shipped('14DAY/5+双疾病网毒、网药+分子对接+AlphaFold 3方案-14DAY').priceTenths).toBe(58)
    expect(shipped('转录组/肿瘤/肿瘤10+方案').priceTenths).toBe(98)
  })

  it('prefers the explicit price of the two 文献计量学 templates over any derivation', () => {
    expect(shipped('14DAY/14天文献计量学1档2.8w').priceTenths).toBe(28)
    expect(shipped('14DAY/14天文献计量学1档2.8w').tierLabel).toBe('1档')
    expect(shipped('14DAY/14天文献计量学2档4.8w').priceTenths).toBe(48)
    expect(shipped('14DAY/14天文献计量学2档4.8w').tierLabel).toBe('2档')
  })

  it('parses the display titles the cards lead with', () => {
    expect(shipped('14DAY/20250625-5+肿瘤-网络药理学+WGCNA+机器学习').title)
      .toBe('肿瘤 · 网络药理学+WGCNA+机器学习')
    expect(shipped('14DAY/14天文献计量学1档2.8w').title).toBe('14天文献计量学')
    expect(shipped('单细胞/非肿瘤/2+单细胞方案').title).toBe('单细胞方案')
    expect(shipped('网络药理学/2+网药方案-中药').title).toBe('网药方案 · 中药')
    expect(shipped('14DAY/3+-FAERS数据库-单药物的安全性评估-14DAY').title)
      .toBe('FAERS数据库 · 单药物的安全性评估')
  })
})

describe('the module derivation', () => {
  it('fixes the module set of the four plain top-level directories', () => {
    expect(shipped('单细胞/肿瘤/2+单细胞方案').modules).toEqual(['单细胞'])
    expect(shipped('转录组/非肿瘤/非肿瘤2+方案').modules).toEqual(['转录组'])
    expect(shipped('网络药理学/2+网药方案-中药').modules).toEqual(['网络药理学'])
    // The 孟德尔+转录组 group covers both, even when the file name mentions 单细胞.
    expect(shipped('孟德尔+转录组/8+ 转录组单细胞MR').modules).toEqual(['孟德尔随机化', '转录组'])
  })

  it('reads the 14DAY modules out of the file-name keywords, abbreviations included', () => {
    expect(shipped('14DAY/14天文献计量学1档2.8w').modules).toEqual(['文献计量学'])
    expect(shipped('14DAY/20250711-5+-肿瘤-WGCNA-网络毒理学').modules).toEqual(['网络毒理学'])
    expect(shipped('14DAY/3+-FAERS数据库-单药物的安全性评估-14DAY').modules).toEqual(['FAERS数据库'])
    expect(shipped('14DAY/3+肿瘤转录组+AlphaFold 3方案-14DAY').modules).toEqual(['转录组'])
    // 网毒 and 网药 are the archive's own abbreviations, and one template covers both.
    expect(shipped('14DAY/5+双疾病网毒、网药+分子对接+AlphaFold 3方案-14DAY').modules)
      .toEqual(['网络药理学', '网络毒理学'])
  })

  it('refuses a top-level directory it has no module set for', () => {
    expect(() => parseSchemeEntry(synthetic({ id: '新分组/3+方案', level1: '新分组', fileName: '3+方案.docx' })))
      .toThrow(/新分组/)
  })

  it('refuses a 14DAY file name that carries no module keyword', () => {
    expect(() => parseSchemeEntry(synthetic({ id: '14DAY/3+空白方案-14DAY', level1: '14DAY', fileName: '3+空白方案-14DAY.docx' })))
      .toThrow(/14DAY\/3\+空白方案-14DAY\.docx/)
  })
})

describe('the tumour face', () => {
  it('reads the level2 directory first', () => {
    expect(shipped('单细胞/肿瘤/2+单细胞方案').tumor).toBe('肿瘤')
    expect(shipped('单细胞/非肿瘤/2+单细胞方案').tumor).toBe('非肿瘤')
  })

  it('reads the file name when no directory states a face, 非肿瘤 before 肿瘤', () => {
    expect(shipped('14DAY/20250625-5+肿瘤-网络药理学+WGCNA+机器学习').tumor).toBe('肿瘤')
    expect(shipped('14DAY/202507-5+非肿瘤-网络药理学+WGCNA+机器学习').tumor).toBe('非肿瘤')
  })

  it('states none where the archive states none', () => {
    expect(shipped('网络药理学/2+网药方案-中药').tumor).toBeNull()
    expect(shipped('14DAY/14天文献计量学1档2.8w').tumor).toBeNull()
  })
})

describe('the pricing rules', () => {
  it('refuses an explicit price whose 档 tier the name does not carry', () => {
    expect(() => parseSchemeEntry(synthetic({ id: 'syn/方案2.8w', fileName: '方案2.8w.docx' })))
      .toThrow(/方案2\.8w\.docx/)
  })

  it('refuses a name with neither an explicit price nor an N+ tier', () => {
    expect(() => parseSchemeEntry(synthetic({ id: 'syn/普通方案', fileName: '普通方案.docx' })))
      .toThrow(/普通方案\.docx/)
  })

  it('refuses a name nothing but the tier survives of', () => {
    expect(() => parseSchemeEntry(synthetic({ id: 'syn/5+', fileName: '5+.docx' }))).toThrow(/5\+\.docx/)
  })

  it('prices an explicit tag in tenths exactly', () => {
    expect(parseSchemeEntry(synthetic({ id: 'syn/方案1档2.8w', fileName: '方案1档2.8w.docx' })).priceTenths).toBe(28)
  })

  it('formats a tenths price with one decimal', () => {
    expect(formatSchemePrice(38)).toBe('3.8')
    expect(formatSchemePrice(50)).toBe('5.0')
  })
})

describe('the budget', () => {
  it('parses a one-decimal number of w, and treats anything else as unfilled', () => {
    expect(parseSchemeBudget('4.8')).toBe(48)
    expect(parseSchemeBudget('5')).toBe(50)
    expect(parseSchemeBudget(' 4.8 ')).toBe(48)
    expect(parseSchemeBudget('')).toBeUndefined()
    expect(parseSchemeBudget('abc')).toBeUndefined()
    expect(parseSchemeBudget('4.85')).toBeUndefined()
    expect(parseSchemeBudget('-3')).toBeUndefined()
  })

  it('gives the three verdicts: headroom, exact, and over', () => {
    expect(schemeBudgetVerdict(38, 48)).toBe('extra')
    expect(schemeBudgetVerdict(48, 48)).toBe('exact')
    expect(schemeBudgetVerdict(58, 48)).toBe('over')
  })
})

describe('the matching', () => {
  /** A small synthetic library: two 转录组 tiers, one superset, one other module, one express pair. */
  const library = buildSchemeCatalog([
    synthetic({ id: 'syn/a5', fileName: '肿瘤 5+方案.docx' }),
    synthetic({ id: 'syn/b2', fileName: '肿瘤 2+方案.docx' }),
    synthetic({ id: 'syn/c6', level1: '孟德尔+转录组', fileName: '6+ 转录组MR.docx' }),
    synthetic({ id: 'syn/d2', level1: '单细胞', fileName: '2+单细胞方案.docx' }),
    synthetic({
      id: 'syn/e5',
      level1: '14DAY',
      fileName: '5+双疾病网毒、网药+分子对接+AlphaFold 3方案-14DAY.docx',
    }),
  ])

  const match = (modules: readonly SchemeModuleId[], activity?: string, query = '') =>
    matchSchemeEntries(library, { modules, activity, query })

  it('puts the exact combination ahead of its supersets, each side by tier ascending', () => {
    const matches = match(['转录组'])
    expect(matches.map(candidate => candidate.entry.template.id)).toEqual(['syn/b2', 'syn/a5', 'syn/c6'])
    expect(matches.map(candidate => candidate.exact)).toEqual([true, true, false])
    expect(matches[2]?.extraModules).toEqual(['孟德尔随机化'])
    expect(matches[0]?.extraModules).toEqual([])
  })

  it('excludes templates that do not cover every picked module', () => {
    expect(match(['转录组', '单细胞'])).toEqual([])
    expect(match(['单细胞']).map(candidate => candidate.entry.template.id)).toEqual(['syn/d2'])
  })

  it('treats an unpicked combination as matching everything, tier ascending', () => {
    expect(match([]).map(candidate => candidate.entry.template.id))
      .toEqual(['syn/b2', 'syn/d2', 'syn/a5', 'syn/e5', 'syn/c6'])
  })

  it('keeps only the 14DAY group while its campaign is picked', () => {
    const matches = match([], 'express-14day')
    expect(matches.map(candidate => candidate.entry.template.id)).toEqual(['syn/e5'])
    expect(matches[0]?.entry.activity).toBe('express-14day')
    expect(matches[0]?.entry.express).toBe(true)
  })

  it('matches nothing for a campaign no archived template belongs to, whatever else is picked', () => {
    // The honest mapping: the vocabulary lists every Feishu campaign, but only
    // 极速交付-14DAY maps onto the library today, so 618 and 28DAY match zero.
    expect(match([], 'promo-618')).toEqual([])
    expect(match(['网络药理学'], 'promo-618')).toEqual([])
    expect(match([], 'express-28day')).toEqual([])
    expect(matchSchemeEntries(CATALOG, { modules: [], activity: 'promo-2025-double-11', query: '' })).toEqual([])
  })

  it('keeps the 13 shipped 14DAY templates for 极速交付-14DAY and the whole library for no pick', () => {
    expect(matchSchemeEntries(CATALOG, { modules: [], activity: 'express-14day', query: '' })).toHaveLength(13)
    expect(matchSchemeEntries(CATALOG, { modules: [], activity: undefined, query: '' })).toHaveLength(46)
  })

  it('filters on file name and relative path, case-insensitively, stacked on the other filters', () => {
    expect(match([], undefined, 'MR').map(candidate => candidate.entry.template.id)).toEqual(['syn/c6'])
    expect(match([], undefined, '  c6 ').map(candidate => candidate.entry.template.id)).toEqual(['syn/c6'])
    expect(match([], undefined, 'nothing matches this')).toEqual([])
    expect(match(['网络药理学'], 'express-14day', 'alphafold').map(candidate => candidate.entry.template.id))
      .toEqual(['syn/e5'])
  })

  it('matches the shipped library the same way: 转录组 picks 17 exact and 6 supersets', () => {
    const matches = matchSchemeEntries(CATALOG, { modules: ['转录组'], activity: undefined, query: '' })
    expect(matches).toHaveLength(23)
    expect(matches.slice(0, 17).every(candidate => candidate.exact)).toBe(true)
    expect(matches.slice(17).every(candidate => !candidate.exact)).toBe(true)
    expect(matches.slice(17).map(candidate => candidate.extraModules)).toEqual(
      Array.from({ length: 6 }, () => ['孟德尔随机化']),
    )
    // Each side ascends by tier: the exact side runs 2+ through 10+ (the four
    // 14DAY 转录组 templates all sit at 3+), the superset side 6+ through 9+.
    expect(matches.slice(0, 17).map(candidate => candidate.entry.tierRank))
      .toEqual([2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 5, 5, 6, 6, 7, 8, 10])
    expect(matches.slice(17).map(candidate => candidate.entry.tierRank)).toEqual([6, 7, 8, 8, 8, 9])
  })
})

describe('the seeded marker values', () => {
  it('starts every editable marker empty but carries the disease into {{疾病}}', () => {
    const template = shipped('单细胞/肿瘤/2+单细胞方案').template
    expect(seedMarkerValues(template, '类风湿性关节炎')).toEqual({
      '疾病': '类风湿性关节炎',
      '表型': '',
      '[1个]': '',
      '[训练集 1个]': '',
      '[验证集 1个]': '',
    })
  })

  it('seeds nothing extra for a template without the disease variable', () => {
    const template = shipped('14DAY/14天文献计量学1档2.8w').template
    expect(seedMarkerValues(template, '类风湿性关节炎')).toEqual({ '研究对象': '' })
  })
})
