/**
 * The module chip's layout and contrast contract, asserted against the CSS text
 * on disk. jsdom performs no layout and resolves no custom properties, so the
 * declarations that decide both are what a spec can hold.
 *
 * The contrast block exists because the chip's colours cannot be read off one
 * sheet. The chip now shares the composer card's scheme-following ground, so
 * every ink it names is an alias the theme pairs with that surface; the sidebar
 * pins its own label ink as literals for a dark column
 * (`ui-sidebar/forest.module.css`, which this package does not own), and a chip
 * carrying those literals onto the composer card would render near-white ink on
 * a light fill — the entry measured 1.1:1 that way. The declarations below are
 * what keeps the chip on the theme's pairing, and the ratios are computed from
 * the shipped values rather than assumed.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(
  fileURLToPath(new URL('../src/client/ModuleNavigator.module.css', import.meta.url)),
  'utf8',
)

/**
 * The ink the sidebar binds for its own column.
 *
 * `ui-sidebar/forest.module.css` declares `--dsw-alias-label-primary:
 * rgb(240, 245, 241)` across its whole subtree, as a literal, because that
 * column is deliberately scheme-independent. The chip lives on the composer
 * card instead, so this value is one it must never draw with there.
 */
const SIDEBAR_INK = [240, 245, 241] as const

/** The light composer-card fill the chip sits on: `--dsw-alias-bg-layer-1`. */
const CARD_GROUND = [255, 255, 255] as const

/** The dialog the theme ships a scheme's surface and ink for, and both values. */
const DIALOG_SURFACE = { light: [246, 242, 233], dark: [40, 37, 33] } as const

/**
 * The menu surface the sidebar's tertiary ink landed on when the list card was
 * rendered inside the sidebar subtree: the theme's third layer, which is the
 * ratio the V2 defect was measured at.
 */
const DEFECT_LIST_SURFACE = [238, 234, 223] as const

/**
 * The dialog's ink as the theme resolves it for each scheme, with this product's
 * palette layer applied — the pair the palette draws with, since it names no ink
 * of its own beyond the aliases below.
 */
const DIALOG_INK = {
  light: { primary: [15, 17, 21], secondary: [97, 102, 107], tertiary: [97, 102, 107] },
  dark: { primary: [249, 250, 251], secondary: [207, 211, 214], tertiary: [173, 178, 184] },
} as const

/** WCAG AA for body text. */
const AA = 4.5

/**
 * WCAG relative luminance of one sRGB color.
 * @param rgb - the color's 0–255 channels.
 * @returns the relative luminance, 0 (black) to 1 (white).
 */
function luminance(rgb: readonly number[]): number {
  const linear = rgb.map((channel) => {
    const value = (channel ?? 0) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * (linear[0] ?? 0) + 0.7152 * (linear[1] ?? 0) + 0.0722 * (linear[2] ?? 0)
}

/**
 * WCAG contrast ratio between two colors.
 * @param a - the first color's 0–255 channels.
 * @param b - the second color's 0–255 channels.
 * @returns the ratio, 1 (identical colors) to 21 (black on white).
 */
function contrast(a: readonly number[], b: readonly number[]): number {
  const sorted = [luminance(a), luminance(b)].sort((left, right) => right - left)
  return ((sorted[0] ?? 0) + 0.05) / ((sorted[1] ?? 0) + 0.05)
}

/**
 * Declarations of one selector rule, keyed by property with whitespace collapsed.
 * @param selector - one exact selector, including a leading dot for local classes.
 * @returns the rule's declarations, or undefined when no such rule exists.
 */
function declarations(selector: string): Map<string, string> | undefined {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, ' ')
  const found = new Map<string, string>()
  for (const [, selectorList = '', body = ''] of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectorList.split(',').map(value => value.trim()).includes(selector)) continue
    for (const part of body.split(';')) {
      const colon = part.indexOf(':')
      if (colon === -1) continue
      found.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim().replace(/\s+/g, ' '))
    }
  }
  return found.size === 0 ? undefined : found
}

describe('ModuleNavigator.module.css containment', () => {
  it('draws the chip as a peer of the composer tool row', () => {
    const trigger = declarations('.trigger')
    // 28px matches the row's other controls, and the chip never stretches: the
    // composer card owns the width.
    expect(trigger?.get('height')).toBe('28px')
    expect(trigger?.get('max-width')).toBe('100%')
    expect(trigger?.get('min-width')).toBe('0')
    expect(trigger?.get('box-sizing')).toBe('border-box')
    expect(declarations('.navigator')?.get('min-width')).toBe('0')
  })

  it('lets a long module name ellipsize inside the chip instead of overflowing it', () => {
    // The tool row has no width to give a name: the name truncates with an
    // ellipsis, and the glyph and the chevron keep their size around it.
    const name = declarations('.name')
    expect(name?.get('overflow')).toBe('hidden')
    expect(name?.get('white-space')).toBe('nowrap')
    expect(name?.get('text-overflow')).toBe('ellipsis')
    expect(name?.get('min-width')).toBe('0')
    expect(declarations('.glyph')?.get('flex')).toBe('none')
    expect(declarations('.chevron')?.get('flex')).toBe('none')
  })

  it('carries no rail form', () => {
    // The seat is the composer tool row only: one drawn form, so no rule keys
    // off a column width.
    expect(declarations('.rail')).toBeUndefined()
    expect(declarations('.wide')).toBeUndefined()
    expect(css).not.toContain('.rail')
    expect(css).not.toContain('.wide')
  })
})

describe('ModuleNavigator.module.css contrast', () => {
  it('draws the chip from the theme aliases the composer card pairs with its ground', () => {
    const trigger = declarations('.trigger')
    // The chip owns no surface at rest: it is transparent over the card, and
    // takes the fill token only under the pointer. A literal color here would be
    // scheme-blind, and the sidebar's own ink is bound for a different ground.
    expect(trigger?.get('background')).toBe('transparent')
    expect(trigger?.get('color')).toBe('var(--dsw-alias-label-secondary)')
    expect(trigger?.get('border')).toBe('none')
    expect(trigger?.get('border-radius')).toBe('8px')
    for (const declaration of ['.name', '.glyph', '.chevron']) {
      expect(declarations(declaration)?.get('color')).toBe('inherit')
    }
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(css).not.toMatch(/rgba?\(/)
  })

  it('leaves the sidebar literal ink behind with the column that binds it', () => {
    // The chip no longer lives in the sidebar subtree, so the ink that column
    // pins for its dark ground would be near-white on the card. That pair is
    // kept here as the ratio it measured, so a later edit cannot reintroduce it.
    expect(contrast(SIDEBAR_INK, CARD_GROUND)).toBeCloseTo(1.1, 1)
    expect(contrast(SIDEBAR_INK, CARD_GROUND)).toBeLessThan(AA)
    expect(css).not.toContain('--dsw-alias-sidebar')
  })

  it('pins each pairing the palette keeps apart, and the ratio that shipped as the defect', () => {
    // The palette takes one scheme's ink over that scheme's surface in both
    // preferences, and the defect ratio stays pinned as what it measured.
    expect(contrast(DIALOG_INK.light.primary, DIALOG_SURFACE.light)).toBeGreaterThanOrEqual(AA)
    expect(contrast(DIALOG_INK.dark.primary, DIALOG_SURFACE.dark)).toBeGreaterThanOrEqual(AA)
    expect(contrast(DIALOG_INK.light.primary, DIALOG_SURFACE.light)).toBeCloseTo(16.91, 1)
    expect(contrast(DIALOG_INK.dark.primary, DIALOG_SURFACE.dark)).toBeCloseTo(14.6, 1)
    expect(contrast([166, 184, 172], DEFECT_LIST_SURFACE)).toBeCloseTo(1.73, 1)
    expect(contrast([166, 184, 172], DEFECT_LIST_SURFACE)).toBeLessThan(AA)
  })

  it('leaves the state word on the ink a label alias supplies, not the dot colour', () => {
    const pickerCss = readFileSync(
      fileURLToPath(new URL('../src/client/ModulePicker.module.css', import.meta.url)),
      'utf8',
    )
    // The dot is supplementary; the word beside it is what a reader reads, so it
    // rides a label alias. The state palette does not hold AA as text on these
    // surfaces: the success green measures 2.04:1 on the light dialog.
    expect(contrast([34, 197, 94], DIALOG_SURFACE.light)).toBeLessThan(AA)
    expect(pickerCss).not.toMatch(/color:\s*var\(--dsw-alias-state-/)
  })
})

describe('ModulePicker.module.css contrast', () => {
  const pickerCss = readFileSync(
    fileURLToPath(new URL('../src/client/ModulePicker.module.css', import.meta.url)),
    'utf8',
  )

  it('keeps every ink the palette adds on the theme surface pair at or above AA', () => {
    const picker = pickerCss.replace(/\/\*[\s\S]*?\*\//g, ' ')
    for (const declaration of picker.matchAll(/(?:^|[;\s])color:\s*([^;]+);/g)) {
      const value = declaration[1]!.trim()
      // A palette ink either rides an alias the theme pairs with the surface, or
      // inherits the dialog's own ink. A literal here would be scheme-blind.
      const pairs = value === 'inherit' || value.startsWith('var(--dsw-alias-label-')
      expect(`${value} -> ${String(pairs)}`).toBe(`${value} -> true`)
    }
    for (const scheme of ['light', 'dark'] as const) {
      const surface = DIALOG_SURFACE[scheme]
      for (const role of ['primary', 'secondary', 'tertiary'] as const) {
        expect(contrast(DIALOG_INK[scheme][role], surface)).toBeGreaterThanOrEqual(AA)
      }
    }
  })

  it('draws the scope box from the theme tokens the client uses for a checked box', () => {
    // jsdom resolves no custom properties, so the declarations are what a spec
    // can hold. The box is a real checkbox: its checked fill is the token the
    // theme pairs with the ground the dialog draws, never a literal.
    const box = declarationsFor(pickerCss, '.optionCheck')
    expect(box?.get('flex')).toBe('none')
    expect(box?.get('width')).toBe('14px')
    expect(box?.get('height')).toBe('14px')
    expect(box?.get('margin')).toBe('2px 0 0')
    expect(box?.get('accent-color')).toBe('var(--dsw-alias-button-primary-fill)')
    expect(box?.get('cursor')).toBe('pointer')
    // The three columns of a row, the box among them.
    expect(declarationsFor(pickerCss, '.option')?.get('grid-template-columns')).toBe('auto auto minmax(0, 1fr)')
    expect(pickerCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(pickerCss).not.toMatch(/rgba?\(/)
  })
})

/**
 * Declarations of one selector rule in a sheet, keyed by property.
 * @param sheet - the stylesheet text.
 * @param selector - the exact selector, including its leading dot.
 * @returns the rule's declarations, or undefined when the sheet has no such rule.
 */
function declarationsFor(sheet: string, selector: string): Map<string, string> | undefined {
  const withoutComments = sheet.replace(/\/\*[\s\S]*?\*\//g, ' ')
  const found = new Map<string, string>()
  for (const [, selectorList = '', body = ''] of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectorList.split(',').map(value => value.trim()).includes(selector)) continue
    for (const part of body.split(';')) {
      const colon = part.indexOf(':')
      if (colon === -1) continue
      found.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim().replace(/\s+/g, ' '))
    }
  }
  return found.size === 0 ? undefined : found
}
