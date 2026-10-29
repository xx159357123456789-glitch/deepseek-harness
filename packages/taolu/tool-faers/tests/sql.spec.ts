/**
 * The SQL plan: statement text is static, every input byte travels as a bound
 * value, and the row bound is a bound value too — the enforced form of the
 * upstream interpolation accident's fix.
 */

import { describe, expect, it } from 'vitest'
import { CONFIG_CEILINGS } from '../src/wire.ts'
import { escapeLikePattern, likePattern, planFaersStatements } from '../src/sql.ts'

/** A keyword that breaks out of quotes, wildcards, and escapes alike. */
const HOSTILE_KEYWORD = 'x\'; DROP TABLE faers_raw.drug;--%_\\'

describe('escapeLikePattern', () => {
  it('escapes the LIKE-significant characters for a literal match', () => {
    expect(escapeLikePattern('100%_done\\now')).toBe('100\\%\\_done\\\\now')
  })

  it('leaves ordinary text untouched', () => {
    expect(escapeLikePattern('aspirin')).toBe('aspirin')
    expect(escapeLikePattern('布洛芬')).toBe('布洛芬')
  })
})

describe('likePattern', () => {
  it('wraps the escaped keyword in wildcards, as a value', () => {
    expect(likePattern('ibu_3%0')).toBe('%ibu\\_3\\%0%')
  })
})

describe('planFaersStatements', () => {
  it('plans the drug mode: a count, then the PT and SOC facet families', () => {
    const plan = planFaersStatements('drug', 'aspirin', 20)
    expect(plan.map(entry => entry.sectionKind)).toEqual([null, 'reaction_pt', 'reaction_soc'])
  })

  it('plans the disease mode: indications only', () => {
    expect(planFaersStatements('disease', 'headache', 20).map(entry => entry.sectionKind))
      .toEqual(['indication'])
  })

  it('plans the reaction mode: drugs only', () => {
    expect(planFaersStatements('reaction', 'nausea', 20).map(entry => entry.sectionKind))
      .toEqual(['drug'])
  })

  it('binds the keyword only as a value: no keyword byte reaches the text', () => {
    for (const mode of ['drug', 'disease', 'reaction'] as const) {
      for (const entry of planFaersStatements(mode, HOSTILE_KEYWORD, 20)) {
        expect(entry.sql.text).not.toContain('DROP')
        expect(entry.sql.text).not.toContain(HOSTILE_KEYWORD)
        expect(entry.sql.text).not.toContain('%' + HOSTILE_KEYWORD)
      }
    }
  })

  it('binds the wildcard pattern as the first value of every statement', () => {
    for (const mode of ['drug', 'disease', 'reaction'] as const) {
      const pattern = likePattern(HOSTILE_KEYWORD)
      for (const entry of planFaersStatements(mode, HOSTILE_KEYWORD, 20)) {
        expect(entry.sql.values[0]).toBe(pattern)
      }
    }
  })

  it('binds the row bound as the second value of every facet statement and none of the count', () => {
    for (const mode of ['drug', 'disease', 'reaction'] as const) {
      for (const entry of planFaersStatements(mode, 'aspirin', 20)) {
        if (entry.sectionKind === null) {
          expect(entry.sql.values).toEqual([likePattern('aspirin')])
        } else {
          expect(entry.sql.values).toEqual([likePattern('aspirin'), '20'])
          expect(entry.sql.text).toContain('LIMIT $2')
        }
      }
    }
  })

  it('binds the shipped ceiling row bound without reshaping any statement', () => {
    const [count, pt, soc] = planFaersStatements('drug', 'aspirin', CONFIG_CEILINGS.maxRows)
    expect(count?.sql.values).toEqual([likePattern('aspirin')])
    expect(pt?.sql.values[1]).toBe(String(CONFIG_CEILINGS.maxRows))
    expect(soc?.sql.values[1]).toBe(String(CONFIG_CEILINGS.maxRows))
  })

  it('keeps the statement text byte-stable, so an interpolation regression is visible', () => {
    expect(planFaersStatements('drug', 'anything', 7)[0]?.sql.text).toBe(
      'SELECT COUNT(DISTINCT d.primaryid) AS report_count '
      + 'FROM faers_raw.drug d WHERE d.drugname ILIKE $1',
    )
    expect(planFaersStatements('drug', 'anything', 7)[1]?.sql.text).toBe(
      'SELECT UPPER(r.meddra_pt) AS label, COUNT(DISTINCT d.primaryid) AS report_count '
      + 'FROM faers_raw.drug d '
      + 'JOIN faers_raw.reac r ON d.primaryid = r.primaryid '
      + 'WHERE d.drugname ILIKE $1 '
      + 'GROUP BY UPPER(r.meddra_pt) '
      + 'ORDER BY report_count DESC, label ASC '
      + 'LIMIT $2',
    )
    expect(planFaersStatements('disease', 'anything', 7)[0]?.sql.text).toBe(
      'SELECT UPPER(i.indi_pt) AS label, COUNT(DISTINCT i.primaryid) AS report_count '
      + 'FROM faers_raw.indi i '
      + 'WHERE i.indi_pt ILIKE $1 '
      + 'GROUP BY UPPER(i.indi_pt) '
      + 'ORDER BY report_count DESC, label ASC '
      + 'LIMIT $2',
    )
    expect(planFaersStatements('reaction', 'anything', 7)[0]?.sql.text).toBe(
      'SELECT UPPER(d.drugname) AS label, COUNT(DISTINCT d.primaryid) AS report_count '
      + 'FROM faers_raw.drug d '
      + 'JOIN faers_raw.reac r ON d.primaryid = r.primaryid '
      + 'WHERE r.meddra_pt ILIKE $1 '
      + 'GROUP BY UPPER(d.drugname) '
      + 'ORDER BY report_count DESC, label ASC '
      + 'LIMIT $2',
    )
  })
})
