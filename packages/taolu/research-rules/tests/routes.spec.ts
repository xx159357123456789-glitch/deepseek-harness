/**
 * Behaviour equivalence against the original Python catalogue.
 *
 * `tests/fixtures/equivalence.json` records the routes the original
 * `config/snowball_routes.yaml` declares, read through the original
 * `core.snowball_catalog` loader by `tests/fixtures/generate_fixtures.py`. Each
 * assertion compares the port against that record rather than against a
 * transcription of it, and a mismatch means the port is wrong — the fixture is
 * never edited to match the port.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  findRoute,
  isManualSnowballRequirement,
  isRouteId,
  MANUAL_REQUIREMENTS,
  REGULAR_DELIVERY_MONTHS,
  RESEARCH_ROUTES,
  ROUTE_IDS,
  SCREENING_RULES,
  standardDeliveryMonths,
} from '../src/index.ts'

/** One route exactly as the fixture records it. */
interface FixtureRoute {
  readonly name: string
  readonly start_price_wan: number
  readonly price_text: string
  readonly evidence_query: string
  readonly screening_rule: string
  readonly green_minimum?: number
  readonly greenMinimumDeclared: boolean
}

interface RoutesFixture {
  readonly meta: {
    readonly routeCount: number
    readonly manualRequirementCount: number
    readonly deliveryMonthCount: number
  }
  readonly routes: Readonly<Record<string, FixtureRoute>>
  readonly routeIds: readonly string[]
  readonly manualRequirements: readonly string[]
  readonly regularDeliveryMonths: Readonly<Record<string, string>>
}

const fixture: RoutesFixture = JSON.parse(
  readFileSync(new URL('./fixtures/equivalence.json', import.meta.url), 'utf8'),
).routes

/**
 * Fixture field name to port field name, in the order the comparison reports
 * them. The source catalogue is snake_case and the port is camelCase, so the
 * mapping is explicit rather than derived.
 */
const ROUTE_FIELDS = [
  ['name', 'name'],
  ['start_price_wan', 'startPriceWan'],
  ['price_text', 'priceText'],
  ['evidence_query', 'evidenceQuery'],
  ['screening_rule', 'screeningRule'],
  ['green_minimum', 'greenMinimum'],
] as const

describe('route catalogue equivalence with the Python original', () => {
  it('declares the same route ids in the same order', () => {
    expect([...ROUTE_IDS]).toEqual([...fixture.routeIds])
  })

  it('declares the same number of routes', () => {
    expect(ROUTE_IDS.length).toBe(fixture.meta.routeCount)
    expect(Object.keys(RESEARCH_ROUTES).length).toBe(fixture.meta.routeCount)
  })

  it('carries every declared field for every route', () => {
    // Collecting differences instead of asserting per field reports how far the
    // port diverges, which a bare toEqual on one route would hide.
    const differences: string[] = []
    for (const routeId of fixture.routeIds) {
      const expected = fixture.routes[routeId]
      const actual = RESEARCH_ROUTES[routeId as keyof typeof RESEARCH_ROUTES]
      if (expected === undefined || actual === undefined) {
        differences.push(`${routeId}: ${expected === undefined ? 'not in fixture' : 'not in port'}`)
        continue
      }
      const snapshot = actual as unknown as Record<string, unknown>
      for (const [fixtureField, portField] of ROUTE_FIELDS) {
        const actualValue = snapshot[portField]
        const expectedValue = (expected as unknown as Record<string, unknown>)[fixtureField]
        if (actualValue !== expectedValue) {
          differences.push(`${routeId}.${portField}: ${JSON.stringify(actualValue)} != ${JSON.stringify(expectedValue)}`)
        }
      }
      // The port declares greenMinimum only when the catalogue declares it, so
      // the source default of 1 stays in the screening rule.
      if (('greenMinimum' in actual) !== expected.greenMinimumDeclared) {
        differences.push(`${routeId}.greenMinimum presence: ${'greenMinimum' in actual} != ${expected.greenMinimumDeclared}`)
      }
      const portFields = ROUTE_FIELDS.map(([, portField]) => portField as string)
      const extra = Object.keys(actual).filter((key) => !portFields.includes(key))
      if (extra.length > 0) {
        differences.push(`${routeId}: unexpected fields ${extra.join(', ')}`)
      }
    }
    expect(differences).toEqual([])
  })

  it('declares only screening rules the package implements', () => {
    for (const routeId of ROUTE_IDS) {
      expect(SCREENING_RULES).toContain(RESEARCH_ROUTES[routeId].screeningRule)
    }
  })
})

describe('route catalogue lookups', () => {
  it('finds every declared route and no other', () => {
    for (const routeId of ROUTE_IDS) {
      expect(findRoute(routeId)).toBe(RESEARCH_ROUTES[routeId])
      expect(isRouteId(routeId)).toBe(true)
    }
    expect(findRoute('no_such_route')).toBeUndefined()
    expect(isRouteId('no_such_route')).toBe(false)
    expect(isRouteId('')).toBe(false)
  })

  it('answers the manual requirements the original answers', () => {
    expect([...MANUAL_REQUIREMENTS]).toEqual([...fixture.manualRequirements])
    for (const requirement of fixture.manualRequirements) {
      expect(isManualSnowballRequirement(requirement), requirement).toBe(true)
      // The original trims before comparing, so surrounding whitespace matches.
      expect(isManualSnowballRequirement(`  ${requirement}  `), requirement).toBe(true)
    }
    for (const requirement of ['转录组', '', '   ', '不存在的需求']) {
      expect(isManualSnowballRequirement(requirement), JSON.stringify(requirement)).toBe(false)
    }
  })

  it('answers the delivery months the original answers', () => {
    expect({ ...REGULAR_DELIVERY_MONTHS }).toEqual({ ...fixture.regularDeliveryMonths })
    for (const [targetIf, months] of Object.entries(fixture.regularDeliveryMonths)) {
      expect(standardDeliveryMonths(targetIf), targetIf).toBe(months)
    }
    // An unknown band yields an empty string, as the original's `.get(..., "")` does.
    expect(standardDeliveryMonths('11-20分')).toBe('')
    expect(standardDeliveryMonths('')).toBe('')
  })
})

describe('route fixture coverage', () => {
  it('records at least the fourteen routes the source declares', () => {
    expect(fixture.meta.routeCount).toBeGreaterThanOrEqual(14)
    expect(fixture.routeIds.length).toBe(fixture.meta.routeCount)
    expect(Object.keys(fixture.routes).length).toBe(fixture.meta.routeCount)
  })

  it('records the manual requirements and delivery bands', () => {
    expect(fixture.manualRequirements.length).toBe(fixture.meta.manualRequirementCount)
    expect(fixture.manualRequirements.length).toBeGreaterThan(0)
    expect(Object.keys(fixture.regularDeliveryMonths).length).toBe(fixture.meta.deliveryMonthCount)
    expect(Object.keys(fixture.regularDeliveryMonths).length).toBeGreaterThan(0)
  })

  it('records every screening rule the catalogue declares', () => {
    const declared = new Set(fixture.routeIds.map((routeId) => fixture.routes[routeId]!.screening_rule))
    expect([...declared].sort()).toEqual([...SCREENING_RULES].sort())
  })

  it('records which routes declare a green minimum', () => {
    const declared = fixture.routeIds.filter((routeId) => fixture.routes[routeId]!.greenMinimumDeclared)
    expect(declared.sort()).toEqual(['bibliometric', 'meta', 'mr'])
  })
})
