/**
 * The message surface's fixed colors, asserted against the CSS text on disk.
 *
 * The user bubble's fill is a product literal in both color schemes, so its
 * contrast against the label ink that each scheme resolves is what keeps the
 * message readable — including the dark scheme's near-white ink, which is the
 * pair the fill was chosen against.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const css = readFileSync(
  fileURLToPath(new URL('../src/client/chat/MessageItem.module.css', import.meta.url)),
  'utf8',
)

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

/** WCAG 2.1 relative luminance of an `rgb(r, g, b)` value. */
function luminance(color: string): number {
  const channels = color.match(/rgba?\(([^)]+)\)/)?.[1]?.split(',').map(Number)
  if (channels === undefined || channels.length !== 3 || channels.some(Number.isNaN)) {
    throw new Error(`not an rgb() value: ${color}`)
  }
  const [r, g, b] = channels.map((channel) => {
    const value = Number(channel) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

/** WCAG 2.1 contrast ratio between two luminances. */
function contrast(a: number, b: number): number {
  const [light, dark] = a >= b ? [a, b] : [b, a]
  return (light + 0.05) / (dark + 0.05)
}

/** The bubble's own fixed ink. */
const INK = 'rgb(15, 17, 21)'

describe('user bubble fill', () => {
  const fill = declarations('.bubble')?.get('background')

  it('is the product pale teal on its own fixed ink', () => {
    expect(declarations('.bubble')?.get('background')).toBe('rgb(232, 244, 240)')
    expect(declarations('.bubble')?.get('color')).toBe('rgb(15, 17, 21)')
  })

  it('keeps the message ink readable on the fixed fill in either scheme', () => {
    // One fill for both schemes, so its ink is fixed with it: the label alias
    // would paint the dark scheme's near-white on this ground.
    const ratio = contrast(luminance(fill!), luminance(INK))
    expect(ratio).toBeGreaterThanOrEqual(4.5)
  })
})
