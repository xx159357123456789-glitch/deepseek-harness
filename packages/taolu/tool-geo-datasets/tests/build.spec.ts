import { describe, expect, it } from 'vitest'
import {
  assertRecordBounds,
  buildGeoLibrary,
  extractDiseaseKeywords,
  extractGroupTerms,
  namesPrognosisEndpoint,
  normalizeSequencingTypes,
  normalizeSpecies,
  toWorkbookRows,
  truncateToBound,
  type GeoWorkbookRow,
} from '../src/build.ts'
import { GEO_GROUPS_BOUND, GEO_TERM_BOUND, GEO_WORKBOOK_HEADERS } from '../src/constants.ts'

/** One workbook row with every field the merge reads defaulted to empty. */
function row(overrides: Partial<GeoWorkbookRow>): GeoWorkbookRow {
  return {
    disease: '',
    tumorType: '',
    gse: '',
    species: '',
    tissue: '',
    seqTech: '',
    seqType: '',
    groups: '',
    clinical: '',
    prognosis: '',
    geoLink: '',
    geo2rLink: '',
    pubmedLink: '',
    blacklisted: false,
    ...overrides,
  }
}

describe('buildGeoLibrary', () => {
  it('merges one dataset\'s rows, takes the first link of each, and keeps first-seen order', () => {
    const build = buildGeoLibrary([
      row({
        gse: 'GSE1',
        disease: '肺癌（Lung cancer）',
        species: '["人", "小鼠"]',
        tissue: '肺组织',
        seqTech: '芯片',
        seqType: '转录组',
        groups: '肺癌：3例患者，2例对照',
        clinical: '是',
        geoLink: 'geo-1',
        geo2rLink: 'geo2r-1',
        pubmedLink: 'pubmed-1',
      }),
      row({
        gse: 'GSE2',
        disease: '胃癌',
        species: '["人"]',
        tissue: '胃组织',
        seqTech: '测序',
        seqType: '单细胞转录组',
      }),
      row({
        gse: 'GSE1',
        species: '["人", "大鼠"]',
        tissue: '血液',
        seqTech: '测序',
        seqType: '单细胞转录组、转录组',
        groups: '肺癌复发：1例患者，1例对照',
        prognosis: '是',
        geoLink: 'geo-1-later',
        geo2rLink: 'geo2r-1-later',
        pubmedLink: 'pubmed-1-later',
      }),
    ])

    expect(build.records.map(record => record.gse)).toEqual(['GSE1', 'GSE2'])
    const first = build.records[0]!
    expect(first.species).toEqual(['人', '小鼠', '大鼠'])
    expect(first.tissue).toBe('肺组织')
    expect(first.seqTech).toBe('芯片')
    expect(first.seqType).toEqual(['转录组', '单细胞转录组'])
    expect(first.diseaseKeywords).toEqual(['肺癌', 'Lung cancer'])
    expect(first.terms).toEqual(['肺癌', '肺癌复发'])
    expect(first.hasClinical).toBe(true)
    expect(first.hasPrognosis).toBe(true)
    expect(first.geoLink).toBe('geo-1')
    expect(first.geo2rLink).toBe('geo2r-1')
    expect(first.pubmedLink).toBe('pubmed-1')
    expect(first.groups).toBe('肺癌：3例患者，2例对照；肺癌复发：1例患者，1例对照')
    expect(first.groupsTruncated).toBe(false)
    expect(build.stats).toMatchObject({ rowsRead: 3, blacklisted: 0, rowsWithoutGse: 0, unknownVocabulary: 0 })
  })

  it('drops blacklisted rows and rows naming no dataset before merging', () => {
    const build = buildGeoLibrary([
      row({ gse: 'GSE1', tumorType: '肿瘤' }),
      row({ gse: 'GSE1', blacklisted: true }),
      row({ gse: '', disease: '无 GSE' }),
    ])

    expect(build.records).toHaveLength(1)
    expect(build.records[0]!.tumorType).toBe('肿瘤')
    expect(build.stats).toMatchObject({ rowsRead: 3, blacklisted: 1, rowsWithoutGse: 1 })
  })

  it('fails loudly when a 测序类型 token is outside the vocabulary', () => {
    expect(() => buildGeoLibrary([row({ gse: 'GSE7', seqType: '转录组、甲基化' })]))
      .toThrow('the Geo dataset GSE7 names an unknown 测序类型: 甲基化')
  })
})

describe('normalizeSpecies', () => {
  it('unwraps the JSON-ish array spellings', () => {
    expect(normalizeSpecies('["人"]')).toEqual(['人'])
    expect(normalizeSpecies('["小鼠", "人"]')).toEqual(['小鼠', '人'])
    expect(normalizeSpecies('[]')).toEqual([])
    expect(normalizeSpecies('')).toEqual([])
  })

  it('accepts a bare name and drops repeats', () => {
    expect(normalizeSpecies('人')).toEqual(['人'])
    expect(normalizeSpecies('["人", "人"]')).toEqual(['人'])
  })
})

describe('normalizeSequencingTypes', () => {
  const fail = (token: string): never => {
    throw new Error(token)
  }

  it('splits on the workbook separator', () => {
    expect(normalizeSequencingTypes('空间转录组、单细胞转录组', fail)).toEqual(['空间转录组', '单细胞转录组'])
    expect(normalizeSequencingTypes('转录组', fail)).toEqual(['转录组'])
    expect(normalizeSequencingTypes('', fail)).toEqual([])
  })

  it('reports the offending token', () => {
    expect(() => normalizeSequencingTypes('转录组、蛋白组', fail)).toThrow('蛋白组')
  })
})

describe('namesPrognosisEndpoint', () => {
  it('matches the survival endpoints wherever they appear in the clinical text', () => {
    expect(namesPrognosisEndpoint('是，包含总生存期overall survival、疾病特异性生存期')).toBe(true)
    expect(namesPrognosisEndpoint('否')).toBe(false)
    expect(namesPrognosisEndpoint('是，包含年龄和性别')).toBe(false)
    expect(namesPrognosisEndpoint('progression-free interval recorded')).toBe(true)
    expect(namesPrognosisEndpoint('rfs available')).toBe(true)
  })

  it('promotes a record whose clinical text names an endpoint', () => {
    const build = buildGeoLibrary([
      row({ gse: 'GSE1', clinical: '是，包含无进展生存期', prognosis: '否' }),
      row({ gse: 'GSE2', clinical: '是，包含年龄' }),
    ])

    expect(build.records[0]!.hasPrognosis).toBe(true)
    expect(build.records[1]!.hasPrognosis).toBe(false)
  })
})

describe('extractDiseaseKeywords', () => {
  it('splits the cell on 、 and expands each parenthesized alias list', () => {
    expect(extractDiseaseKeywords('结核（Tuberculosis）、金黄色葡萄球菌感染（Staphylococcus aureus infection）'))
      .toEqual(['结核', 'Tuberculosis', '金黄色葡萄球菌感染', 'Staphylococcus aureus infection'])
  })

  it('keeps a one-character part only when it is unparenthesized text', () => {
    expect(extractDiseaseKeywords('A')).toEqual([])
    expect(extractDiseaseKeywords('A、肺癌')).toEqual(['肺癌'])
  })

  it('splits a parenthesized alias list at the comma, as the source column does', () => {
    expect(extractDiseaseKeywords('肺癌（Lung cancer,LC）')).toEqual(['肺癌（Lung cancer', 'LC）'])
    expect(extractDiseaseKeywords('肺癌（Lung cancer）')).toEqual(['肺癌', 'Lung cancer'])
  })
})

describe('extractGroupTerms', () => {
  it('reads the name before the colon of each counted segment', () => {
    expect(extractGroupTerms('肺癌：3例患者，2例对照；胃癌：1例患者'))
      .toEqual(['肺癌', '胃癌'])
  })

  it('skips segments that name no example count or start with 分为', () => {
    expect(extractGroupTerms('分为三组；无计数的组；肝纤维化：2例患者')).toEqual(['肝纤维化'])
  })

  it('removes a leading list number', () => {
    expect(extractGroupTerms('1、乳腺癌：2例患者')).toEqual(['乳腺癌'])
  })
})

describe('truncateToBound', () => {
  it('keeps a text that fits', () => {
    expect(truncateToBound('肺癌', { chars: 2, bytes: 6 })).toBe('肺癌')
  })

  it('cuts at the character bound', () => {
    expect(truncateToBound('abcdef', { chars: 3, bytes: 100 })).toBe('abc')
  })

  it('cuts at the byte bound, keeping whole characters', () => {
    expect(truncateToBound('肺癌', { chars: 100, bytes: 3 })).toBe('肺')
    expect(Buffer.byteLength(truncateToBound('肺癌', { chars: 100, bytes: 4 }), 'utf8')).toBe(3)
  })
})

describe('bound enforcement', () => {
  it('truncates a 分组 text past its bound and flags the record', () => {
    const build = buildGeoLibrary([row({ gse: 'GSE1', groups: `${'a'.repeat(GEO_GROUPS_BOUND + 1)}：未计数` })])

    const record = build.records[0]!
    expect(record.groupsTruncated).toBe(true)
    expect(record.groups).toHaveLength(GEO_GROUPS_BOUND)
    expect(record.terms).toEqual([])
    expect(build.stats.groupsTruncated).toBe(1)
  })

  it('keeps the complete 分组 text of a record that fits the bound', () => {
    const build = buildGeoLibrary([row({ gse: 'GSE1', groups: '肺癌：3例患者' })])

    expect(build.records[0]!.groups).toBe('肺癌：3例患者')
    expect(build.records[0]!.groupsTruncated).toBe(false)
    expect(build.stats.groupsTruncated).toBe(0)
  })

  it('stops joining 分组 rows once the text is truncated', () => {
    const segment = `${'a'.repeat(GEO_GROUPS_BOUND)}：未计数`
    const build = buildGeoLibrary([row({ gse: 'GSE1', groups: segment }), row({ gse: 'GSE1', groups: '后一行：1例患者' })])

    expect(build.records[0]!.groupsTruncated).toBe(true)
    expect(build.records[0]!.groups).toHaveLength(GEO_GROUPS_BOUND)
    expect(build.records[0]!.terms).toEqual(['后一行'])
  })

  it('names the field bound a term violates', () => {
    expect(() => assertRecordBounds({
      gse: 'GSE1',
      disease: '',
      diseaseKeywords: [],
      terms: [],
      species: [],
      tissue: '',
      tumorType: '',
      seqTech: '',
      seqType: [],
      hasClinical: false,
      hasPrognosis: false,
      groups: '',
      groupsTruncated: false,
      geoLink: '',
      geo2rLink: '',
      pubmedLink: '',
    })).not.toThrow()

    expect(() => assertRecordBounds({
      gse: 'GSE1',
      disease: 'd',
      diseaseKeywords: ['k'],
      terms: ['t'.repeat(GEO_TERM_BOUND.chars + 1)],
      species: [],
      tissue: '',
      tumorType: '',
      seqTech: '',
      seqType: [],
      hasClinical: false,
      hasPrognosis: false,
      groups: '',
      groupsTruncated: false,
      geoLink: '',
      geo2rLink: '',
      pubmedLink: '',
    })).toThrow(/GSE1 holds a terms value/u)
  })

  it('fails a record whose disease text outgrows its bound', () => {
    expect(() => buildGeoLibrary([row({ gse: 'GSE1', disease: 'x'.repeat(5000) })]))
      .toThrow(/GSE1 holds a disease value/u)
  })
})

describe('toWorkbookRows', () => {
  it('reads the required columns by header name', () => {
    const header = [...GEO_WORKBOOK_HEADERS]
    const cells = header.map(name => (name === '数据集' ? 'GSE1' : name === '物种' ? '["人"]' : ''))
    const rows = toWorkbookRows({ sheet: 'Sheet1', rows: [header, cells] })

    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ gse: 'GSE1', species: '["人"]', blacklisted: false })
  })

  it('fails when a required column is missing', () => {
    expect(() => toWorkbookRows({ sheet: 'Sheet1', rows: [['数据集']] }))
      .toThrow(/missing the required column/u)
  })
})
