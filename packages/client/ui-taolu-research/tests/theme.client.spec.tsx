// @vitest-environment jsdom
/**
 * The product palette on the real theme service: which layer it installs, the
 * values each base color scheme resolves, that the design system's warning
 * amber is left alone, and that disposal removes the layer.
 *
 * The bench mounts this package beside a real `ThemeRuntime` over a stubbed
 * settings scope, so the assertions read the composed snapshot the presenter
 * would apply rather than a spy's arguments.
 */
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { SlotTestRuntime, stubSettingsScope } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { ThemeRuntime } from '@deepseek-ai/dsh-client-ui-theme/client'
import type { ThemeSettings } from '@deepseek-ai/dsh-client-ui-theme/client'
import type { SidebarRightTabDefinition } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import { apply, inject } from '../src/client/index.ts'
import { provideEntryDependencies } from './entry-dependencies.client.ts'
import { TAOLU_THEME_TOKENS, THEME_SOURCE } from '../src/client/theme.ts'

const SIDEBAR_FILL = '--dsw-specific-sidebar-fill'
const CONTENT_BASE = '--dsw-alias-bg-base'
const PRIMARY_ACTION = '--dsw-alias-brand-primary'
const LAYER_2 = '--dsw-alias-bg-layer-2'
const OVERLAY = '--dsw-alias-bg-overlay'
const HAIRLINE = '--dsw-specific-taolu-hairline'
const CARD_SHADOW = '--dsw-specific-taolu-card-shadow'
const PANEL_TITLE = '--dsw-specific-taolu-title-panel'
const MICRO_INK = '--dsw-specific-taolu-label-micro'

/** Every product token this layer mints beyond the design system's aliases. */
const PRODUCT_TOKENS = [
  HAIRLINE,
  '--dsw-specific-taolu-hairline-soft',
  CARD_SHADOW,
  '--dsw-specific-taolu-serif',
  PANEL_TITLE,
  '--dsw-specific-taolu-title-card',
  MICRO_INK,
] as const

/** The elevation distance a dialog's controls need from its own surface, in relative luminance. */
const MIN_OVERLAY_CONTRAST = 0.02

/**
 * Relative luminance of a theme token's `rgb(r, g, b)` value (WCAG 2.1).
 * @param color - the token value as the palette spells it.
 * @returns the luminance in 0..1.
 */
function luminance(color: string): number {
  const channels = color.match(/[\d.]+/g)
  if (channels === null || channels.length !== 3) throw new Error(`not an rgb() token value: ${color}`)
  const [r, g, b] = channels.map((channel) => {
    const value = Number(channel) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

const runtimes = new Set<SlotTestRuntime>()

afterEach(async () => {
  try {
    for (const runtime of runtimes) await runtime.dispose()
  } finally {
    runtimes.clear()
  }
})

/**
 * Boot this package's browser half beside a real theme service and the two
 * stubbed right-column services.
 * @returns the bench handles each assertion reads.
 */
async function bench() {
  const runtime = await SlotTestRuntime.create()
  runtimes.add(runtime)
  const locale = new LocaleRuntime(runtime.ctx)
  locale.setLocale('zh')
  const scope = stubSettingsScope<ThemeSettings>()
  const theme = new ThemeRuntime(runtime.ctx, scope.scope)
  await runtime.mount({
    inject: ['slots'],
    apply(ctx) {
      ctx.provide('locale', locale)
      ctx.slots.installLocale(locale)
      ctx.provide('sidebarRightTabs', { register: (_definition: SidebarRightTabDefinition) => () => {} } as never)
      ctx.provide('sidebarRight', { openTab: () => {} } as never)
      ctx.provide('layout', { selectPanel: () => {} } as never)
      provideEntryDependencies(ctx)
      ctx.provide('theme', theme)
    },
  })
  const fiber = await runtime.mount({ inject: [...inject], apply })
  await runtime.flush()
  return { runtime, fiber, theme }
}

describe('product palette', () => {
  it('names every token in both palette modes', () => {
    expect(Object.keys(TAOLU_THEME_TOKENS).length).toBeGreaterThan(0)
    for (const [name, modes] of Object.entries(TAOLU_THEME_TOKENS)) {
      expect(`${name}:${typeof modes.light}`).toBe(`${name}:string`)
      expect(`${name}:${typeof modes.dark}`).toBe(`${name}:string`)
      expect(modes.light).not.toBe('')
      expect(modes.dark).not.toBe('')
    }
  })

  it('repaints the five roles and leaves the warning amber to the design system', () => {
    expect(Object.keys(TAOLU_THEME_TOKENS)).toContain(SIDEBAR_FILL)
    expect(Object.keys(TAOLU_THEME_TOKENS)).toContain(CONTENT_BASE)
    expect(Object.keys(TAOLU_THEME_TOKENS)).toContain(PRIMARY_ACTION)
    // The control boundaries a dialog draws, and the product's own hairlines,
    // card elevation, display-serif titles, and micro-label ink.
    expect(Object.keys(TAOLU_THEME_TOKENS)).toContain('--dsw-alias-border-l1')
    for (const token of PRODUCT_TOKENS) expect(Object.keys(TAOLU_THEME_TOKENS)).toContain(token)
    // Amber means warning: neither a warn token nor the brand/primary family
    // appears in the other's place.
    for (const name of Object.keys(TAOLU_THEME_TOKENS)) {
      expect(name.startsWith('--dsw-alias-state-warn')).toBe(false)
      expect(name.startsWith('--dsw-static-')).toBe(false)
    }
  })

  it('folds the layer into the active theme, one value per base color scheme', async () => {
    const b = await bench()

    b.theme.setTheme('light')
    const light = b.theme.getTheme().active.tokens
    expect(light[SIDEBAR_FILL]).toBe(TAOLU_THEME_TOKENS[SIDEBAR_FILL]!.light)
    expect(light[CONTENT_BASE]).toBe(TAOLU_THEME_TOKENS[CONTENT_BASE]!.light)
    expect(light[PRIMARY_ACTION]).toBe(TAOLU_THEME_TOKENS[PRIMARY_ACTION]!.light)

    b.theme.setTheme('dark')
    const dark = b.theme.getTheme().active.tokens
    expect(dark[SIDEBAR_FILL]).toBe(TAOLU_THEME_TOKENS[SIDEBAR_FILL]!.dark)
    expect(dark[CONTENT_BASE]).toBe(TAOLU_THEME_TOKENS[CONTENT_BASE]!.dark)
    expect(dark[PRIMARY_ACTION]).toBe(TAOLU_THEME_TOKENS[PRIMARY_ACTION]!.dark)

    await b.fiber.dispose()
  })

  it('identifies its layer by this package and removes it on teardown', async () => {
    const b = await bench()

    expect(THEME_SOURCE).toBe('@deepseek-ai/dsh-client-ui-taolu-research')
    expect(b.theme.getTheme().active.tokens[SIDEBAR_FILL]).toBeDefined()

    await b.fiber.dispose()
    expect(b.theme.getTheme().active.tokens[SIDEBAR_FILL]).toBeUndefined()
    expect(Object.keys(b.theme.getTheme().active.tokens)).toHaveLength(0)
  })

  it('keeps the overlay surface a visible step above the layer a dialog draws its controls on', async () => {
    // A dialog whose surface and controls resolve to near-identical near-whites
    // is unusable, and the two tokens are one edit apart: the composed theme is
    // what is measured, not the palette literals.
    const b = await bench()
    b.theme.setTheme('light')
    const light = b.theme.getTheme().active.tokens
    const overlay = light[OVERLAY]!
    const layer = light[LAYER_2]!
    expect(luminance(overlay) - luminance(layer)).toBeGreaterThanOrEqual(MIN_OVERLAY_CONTRAST)
    await b.fiber.dispose()
  })

  it('holds every label and control boundary a dialog draws to the AA ratio', () => {
    // The composed value is what a dialog paints with: the design system's alias
    // ladder for the scheme, with this package's override layer applied on top.
    // The base ladder is read from the shipped sheet, because a token this layer
    // does not repaint has no other observable value.
    const platform = readFileSync(PLATFORM_CSS, 'utf8')
    const misses: string[] = []
    for (const scheme of ['light', 'dark'] as const) {
      const tokens = resolveTokens(platform, scheme)
      const surface = tokens.get(OVERLAY)
      if (surface === undefined) throw new Error(`${scheme}: ${OVERLAY} unresolved`)
      for (const label of LABEL_TOKENS) {
        const ink = tokens.get(label)
        if (ink === undefined) {
          misses.push(`${scheme} ${label} unresolved`)
          continue
        }
        const reached = ratio(ink, surface)
        if (reached < DIALOG_MIN_CONTRAST) misses.push(`${scheme} ${label} ${reached.toFixed(2)}:1`)
      }
      for (const border of BORDER_TOKENS) {
        const drawn = tokens.get(border)
        if (drawn === undefined) {
          misses.push(`${scheme} ${border} unresolved`)
          continue
        }
        const reached = ratio(composite(drawn, surface), surface)
        if (reached < DIALOG_MIN_CONTRAST) misses.push(`${scheme} ${border} ${reached.toFixed(2)}:1`)
      }
    }
    expect(misses).toEqual([])
  })
  it('is what lifts the design system hairlines over the AA ratio', () => {
    // The same measurement the test above makes, over the base ladder alone:
    // this is the state the dialog was in, and it is what the guard is for.
    const platform = readFileSync(PLATFORM_CSS, 'utf8')
    const misses: string[] = []
    for (const scheme of ['light', 'dark'] as const) {
      const tokens = resolveTokens(platform, scheme, false)
      const surface = tokens.get(OVERLAY)!
      for (const border of BORDER_TOKENS) {
        const reached = ratio(composite(tokens.get(border)!, surface), surface)
        if (reached < DIALOG_MIN_CONTRAST) misses.push(`${scheme} ${border} ${reached.toFixed(2)}:1`)
      }
    }
    expect(misses).toEqual([
      'light --dsw-alias-border-l1 1.09:1',
      'light --dsw-alias-border-l2 1.25:1',
      'light --dsw-alias-border-l3 1.31:1',
      'light --dsw-alias-border-l4 1.44:1',
      'dark --dsw-alias-border-l1 1.14:1',
      'dark --dsw-alias-border-l2 1.30:1',
      'dark --dsw-alias-border-l3 1.42:1',
      'dark --dsw-alias-border-l4 1.56:1',
    ])
  })
})

/**
 * Resolve one scheme's custom properties: the design platform's aliases, then
 * this package's palette layer for that scheme.
 * @param platform - the design platform sheet.
 * @param scheme - the scheme under measurement.
 * @param withOverrides - whether this package's palette layer participates.
 * @returns the resolved `name -> rgb()` map.
 */
function resolveTokens(platform: string, scheme: 'light' | 'dark', withOverrides = true): Map<string, string> {
  const declarations = variablesOf(platform, 'body')
  if (scheme === 'dark') {
    for (const [name, value] of variablesOf(platform, 'body[data-ds-dark-theme]')) declarations.set(name, value)
  }
  if (withOverrides) {
    for (const [name, modes] of Object.entries(TAOLU_THEME_TOKENS)) declarations.set(name, modes[scheme])
  }
  const resolved = new Map<string, string>()
  const resolve = (name: string, depth = 0): string | undefined => {
    const cached = resolved.get(name)
    if (cached !== undefined) return cached
    const value = declarations.get(name)
    // A cycle has no base value to fall back to; the declaration is malformed.
    if (value === undefined || depth > 8) return undefined
    const reference = value.match(/^var\((--[\w-]+)(?:,\s*(.+))?\)$/)
    const next = reference === null
      ? value
      : resolve(reference[1]!, depth + 1) ?? reference[2]
    if (next === undefined) return undefined
    if (/^rgba?\(/.test(next)) resolved.set(name, next)
    return next
  }
  const effective = new Map<string, string>()
  for (const name of declarations.keys()) {
    const value = resolve(name)
    if (value !== undefined) effective.set(name, value)
  }
  return effective
}

/**
 * Every custom property declared inside one selector's blocks.
 * @param source - the stylesheet text.
 * @param selector - the exact selector whose blocks contribute.
 * @returns the `name -> declared value` map, later declarations winning.
 */
function variablesOf(source: string, selector: string): Map<string, string> {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, ' ')
  const found = new Map<string, string>()
  for (const [, selectorList = '', body = ''] of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectorList.split(',').map(value => value.trim()).includes(selector)) continue
    for (const part of body.split(';')) {
      const colon = part.indexOf(':')
      if (colon === -1) continue
      const name = part.slice(0, colon).trim()
      if (!name.startsWith('--')) continue
      found.set(name, part.slice(colon + 1).trim().replace(/\s+/g, ' '))
    }
  }
  return found
}

/** The design system's alias/static ladder, as the repository ships it. */
const PLATFORM_CSS = 'packages/client/ui-theme/src/styles/design-platform.css'

/** The WCAG AA ratio the dialog's controls and their labels are held to. */
const DIALOG_MIN_CONTRAST = 4.5

/** Text tokens a settings control draws its own label with. */
const LABEL_TOKENS = [
  '--dsw-alias-label-primary',
  '--dsw-alias-label-secondary',
  '--dsw-alias-label-tertiary',
] as const

/** Boundary tokens the settings sheets draw their controls with. */
const BORDER_TOKENS = [
  '--dsw-alias-border-l1',
  '--dsw-alias-border-l2',
  '--dsw-alias-border-l3',
  '--dsw-alias-border-l4',
] as const

/**
 * One CSS color's channels.
 * @param color - an `rgb(r, g, b)` or `rgba(r, g, b, a)` value.
 * @returns the three channels; the alpha is read separately by {@link composite}.
 */
function channels(color: string): [number, number, number] {
  const parsed = color.match(/rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/)
  if (parsed === null) throw new Error(`not an rgb() value: ${color}`)
  return [Number(parsed[1]), Number(parsed[2]), Number(parsed[3])]
}

/**
 * Composite a possibly translucent color over an opaque ground.
 * @param color - the drawn color.
 * @param ground - the opaque surface under it.
 * @returns the resulting opaque `rgb()` value.
 */
function composite(color: string, ground: string): string {
  const alpha = Number(color.match(/rgba?\([^)]*,\s*([\d.]+)\)/)?.[1] ?? 1)
  const [r, g, b] = channels(color)
  const [gr, gg, gb] = channels(ground)
  const mix = (channel: number, base: number): number => Math.round(channel * alpha + base * (1 - alpha))
  return `rgb(${mix(r, gr)}, ${mix(g, gg)}, ${mix(b, gb)})`
}

/**
 * WCAG 2.1 contrast ratio between two opaque colors.
 * @param a - one `rgb()` value.
 * @param b - the other.
 * @returns the ratio.
 */
function ratio(a: string, b: string): number {
  const [light, dark] = luminance(a) >= luminance(b) ? [a, b] : [b, a]
  return (luminance(light) + 0.05) / (luminance(dark) + 0.05)
}
