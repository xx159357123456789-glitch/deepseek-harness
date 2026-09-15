/**
 * The module card's layout and contrast contract, asserted against the CSS text
 * on disk. jsdom performs no layout and resolves no custom properties, so the
 * declarations that decide both are what a spec can hold.
 *
 * The contrast block exists because the card's colours cannot be read off one
 * sheet. The sidebar pins its label ink as literals for a dark ground
 * (`ui-sidebar/forest.module.css`, which this package does not own) and rebinds
 * the interactive fill tokens inside its subtree. A card that claims a
 * scheme-following surface instead renders the sidebar's own light ink on a
 * light fill: the entry measured 1.1:1 and the portaled card 1.73:1 that way.
 * The declarations below are the pairing, and the ratios are computed from the
 * shipped values rather than assumed.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(
  fileURLToPath(new URL('../src/client/ModuleNavigator.module.css', import.meta.url)),
  'utf8',
)

/**
 * The ink the sidebar binds for the entry that lives on its ground.
 *
 * `ui-sidebar/forest.module.css` declares `--dsw-alias-label-primary:
 * rgb(240, 245, 241)` across its whole subtree, and `SidebarRoot.module.css`
 * declares the ground the card sits on as `rgb(20, 40, 31)`. Both are literals
 * because that column is deliberately scheme-independent, so this card inherits
 * the pair instead of naming one of its own.
 */
const SIDEBAR_INK = [240, 245, 241] as const

/** The ground the sidebar paints under the card (`SidebarRoot.module.css`). */
const SIDEBAR_GROUND = [20, 40, 31] as const

/** The fill the sidebar binds for a hovered row: white at 10%. */
const CARD_FILL_ALPHA = 0.1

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
 * A translucent fill composited over the opaque ground under it.
 * @param ground - the opaque surface.
 * @param overlay - the overlay color's channels.
 * @param alpha - the overlay's alpha.
 * @returns the resulting opaque color.
 */
function composite(ground: readonly number[], overlay: readonly number[], alpha: number): number[] {
  return ground.map((channel, index) => (overlay[index] ?? 0) * alpha + channel * (1 - alpha))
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
  it('makes the card the width of its row', () => {
    const trigger = declarations('.trigger')
    expect(trigger?.get('width')).toBe('100%')
    expect(trigger?.get('min-width')).toBe('0')
    expect(trigger?.get('box-sizing')).toBe('border-box')
  })

  it('lets the module name wrap inside the card instead of overflowing it', () => {
    // The name breaks inside the card: a 270px sidebar has no room for a long
    // module name's single-line width, so the break is the card's.
    expect(declarations('.name')?.get('overflow-wrap')).toBe('anywhere')
    expect(declarations('.stateLabel')?.get('overflow-wrap')).toBe('anywhere')
    expect(declarations('.meta')?.get('overflow-wrap')).toBe('anywhere')
    expect(declarations('.glyph')?.get('flex')).toBe('none')
    expect(declarations('.change')?.get('flex')).toBe('none')
    // Only the body block shrinks, so the glyph and the change affordance keep
    // their size.
    expect(declarations('.body')?.get('flex')).toBe('1')
    expect(declarations('.body')?.get('min-width')).toBe('0')
  })

  it('gives the rail the full content box the glyph needs', () => {
    // The rail's content box is 36px: the column is 56px wide over 10px side
    // paddings, and the card is the 14px glyph alone. Dropping the wide padding
    // is what makes that fit.
    expect(declarations('.rail')?.get('padding')).toBe('8px 0')
    const rail = declarations('.rail .trigger')
    expect(rail?.get('width')).toBe('36px')
    expect(rail?.get('min-height')).toBe('36px')
    expect(rail?.get('justify-content')).toBe('center')
  })
})

describe('ModuleNavigator.module.css contrast', () => {
  it('draws the card from the sidebar-bound ink and fill, not a scheme surface', () => {
    const trigger = declarations('.trigger')
    // The card owns a surface, and it is the alias the sidebar rebinds for its
    // own ground: a `bg-layer-*` or `bg-base` token here follows the color
    // scheme while the sidebar's ink does not, which is the defect this replaces.
    expect(trigger?.get('background')).toBe('color-mix(in srgb, var(--dsw-alias-interactive-bg-hover) 100%, transparent)')
    expect(trigger?.has('background-color')).toBe(false)
    expect(trigger?.get('color')).toBe('inherit')
    expect(trigger?.get('border')).toBe('none')
    expect(trigger?.get('border-radius')).toBe('10px')
    expect(trigger?.get('background')).not.toContain('--dsw-alias-bg-')
    // The words inside the card ride the same family: every ink it names is a
    // label alias the sidebar rebinds, and none is a literal color.
    for (const selector of ['.label', '.meta', '.change']) {
      expect(declarations(selector)?.get('color')).toContain('var(--dsw-alias-label-')
    }
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(css).not.toMatch(/rgba?\(/)
  })

  it('clears WCAG AA between the ink the card inherits and its composited ground', () => {
    // The fill is a translucent wash over the column's ground, so the ratio is
    // the ink against the composited pair — not against the fill alone.
    const drawn = composite(SIDEBAR_GROUND, [255, 255, 255], CARD_FILL_ALPHA)
    expect(contrast(SIDEBAR_INK, drawn)).toBeGreaterThanOrEqual(AA)
    expect(contrast(SIDEBAR_INK, drawn)).toBeCloseTo(10.37, 1)
  })

  it('pins each pairing the fix keeps apart, and the two ratios that shipped as the defect', () => {
    // The pairings after the fix: the card inherits the sidebar's ink over the
    // fill that ink was bound for, and the portaled dialog takes one scheme's
    // ink over that scheme's surface in both preferences.
    expect(contrast(SIDEBAR_INK, SIDEBAR_GROUND)).toBeCloseTo(14.07, 1)
    expect(contrast(DIALOG_INK.light.primary, DIALOG_SURFACE.light)).toBeGreaterThanOrEqual(AA)
    expect(contrast(DIALOG_INK.dark.primary, DIALOG_SURFACE.dark)).toBeGreaterThanOrEqual(AA)
    expect(contrast(DIALOG_INK.light.primary, DIALOG_SURFACE.light)).toBeCloseTo(16.91, 1)
    expect(contrast(DIALOG_INK.dark.primary, DIALOG_SURFACE.dark)).toBeCloseTo(14.6, 1)
    // The pairings that shipped as the defect, kept as the ratios they were: the
    // sidebar's tertiary ink on the menu surface the list inherited, and the
    // sidebar's primary ink on the layer token the entry used to claim.
    expect(contrast([166, 184, 172], DEFECT_LIST_SURFACE)).toBeCloseTo(1.73, 1)
    expect(contrast([166, 184, 172], DEFECT_LIST_SURFACE)).toBeLessThan(AA)
    expect(contrast(SIDEBAR_INK, [255, 255, 255])).toBeCloseTo(1.1, 1)
    expect(contrast(SIDEBAR_INK, [255, 255, 255])).toBeLessThan(AA)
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
})
