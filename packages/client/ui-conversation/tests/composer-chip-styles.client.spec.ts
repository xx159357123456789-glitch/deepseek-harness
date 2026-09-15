/**
 * The composer chip's weakened treatment, asserted against the CSS text on disk:
 * the access and model chips state themselves without competing with the message
 * and the send pill beside them (pixel-spec 中栏 3). jsdom resolves no theme, so
 * the declarations that decide it are what a spec can hold.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const inputBar = readFileSync(
  fileURLToPath(new URL('../src/client/skeleton/InputBar.module.css', import.meta.url)),
  'utf8',
)
const permission = readFileSync(
  fileURLToPath(new URL('../src/client/skeleton/PermissionSelect.module.css', import.meta.url)),
  'utf8',
)

/**
 * Declarations of one selector rule, keyed by property with whitespace collapsed.
 * @param source - the stylesheet text.
 * @param selector - one exact selector, including a leading dot for local classes.
 * @returns the rule's declarations, or undefined when no such rule exists.
 */
function declarations(source: string, selector: string): Map<string, string> | undefined {
  const withoutComments = source.replace(/\/\*[\s\S]*?\*\//g, ' ')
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

describe('composer chips', () => {
  it('keeps the access and model chips at the weakened size and ink', () => {
    for (const [source, selector] of [[permission, '.trigger'], [inputBar, '.select']] as const) {
      const chip = declarations(source, selector)
      expect(chip?.get('font-size')).toBe('var(--dsw-font-xxs-12-font-size)')
      expect(chip?.get('color')).toBe('var(--dsw-alias-label-tertiary)')
      expect(chip?.get('opacity')).toBe('0.78')
      // Weakened is a treatment, not a disablement: the control keeps its
      // pointer affordance; only its own disabled state takes that away.
      expect(chip?.get('cursor')).toBe('pointer')
    }
  })

  it('dims the chip without reaching the disabled treatment', () => {
    const chip = declarations(inputBar, '.select')!
    const disabled = declarations(inputBar, '.select:disabled')!
    // Weakened sits above disabled: the chip is dimmed, not mistaken for an
    // unavailable control.
    expect(Number(chip.get('opacity'))).toBeGreaterThan(Number(disabled.get('opacity')))
    expect(chip.get('cursor')).toBe('pointer')
    expect(disabled.get('cursor')).toBe('default')
    expect(Number(chip.get('opacity'))).toBeLessThan(1)
  })
})
