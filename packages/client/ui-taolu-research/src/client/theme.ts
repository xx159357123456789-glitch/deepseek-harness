/**
 * The product palette, expressed as `ctx.theme` alias-token overrides.
 *
 * Five roles, one token family each: the sidebar column (forest green), the
 * content base and its layer ladder with the product's own hairlines (warm
 * white / warm near-black), the primary action (deep teal), the control
 * boundaries and access labels a dialog draws, and the display-serif titles with
 * the sage micro-label ink. Warning amber stays the design system's own value,
 * because this layer never repaints a warn token and never paints another role
 * amber.
 *
 * A single "dark sidebar over light content" form is NOT expressible here. The
 * sidebar reads the app-wide label and interactive aliases for its own text and
 * hover states, and no sidebar-scoped label token exists, so a deep fill under
 * a light scheme would put dark ink on dark green. The override layer supplies
 * one value per color scheme, so each scheme gets its own legible forest
 * sidebar: the light scheme a sage column on warm white, the dark scheme the
 * deep forest green with the scheme's own light ink.
 */
import type { ThemeTokenOverrides } from '@deepseek-ai/dsh-client-ui-theme/client'

/** This package's override layer; one layer per source, replaced on re-registration. */
export const THEME_SOURCE = '@deepseek-ai/dsh-client-ui-taolu-research'

/**
 * Alias tokens this product repaints, each with the value its base palette's
 * color scheme needs. Tokens the layer leaves alone keep the design system's
 * value, which is what holds `--dsw-alias-state-warn-*` at the amber every
 * warning surface already uses.
 */
export const TAOLU_THEME_TOKENS: ThemeTokenOverrides = {
  // Content base: warm white, lifted rather than neutral-cool.
  '--dsw-alias-bg-base': { light: 'rgb(251, 252, 248)', dark: 'rgb(24, 30, 25)' },
  // The layer ladder steps down in lightness rather than hovering at near-white:
  // a dialog draws its surface on `bg-overlay` and its controls on a layer
  // token, so two tokens within a couple of units of each other leave the
  // controls without a visible edge (see the contrast regression in
  // `tests/theme.client.spec.tsx`).
  '--dsw-alias-bg-layer-1': { light: 'rgb(255, 255, 255)', dark: 'rgb(33, 31, 27)' },
  '--dsw-alias-bg-layer-2': { light: 'rgb(240, 243, 233)', dark: 'rgb(37, 45, 37)' },
  '--dsw-alias-bg-layer-3': { light: 'rgb(227, 235, 216)', dark: 'rgb(47, 57, 45)' },
  '--dsw-alias-bg-overlay': { light: 'rgb(252, 253, 248)', dark: 'rgb(35, 43, 35)' },

  // The dialog's control boundaries. The design system draws controls with 4–16%
  // black hairlines, which on a white dialog is a ratio near 1.1:1: the controls
  // are there, and invisible. These are the same hairlines carried to the WCAG
  // AA 4.5:1 ratio against the dialog surface (measured in
  // `tests/theme.client.spec.tsx`), and every scheme's border is darker than its
  // own ground, so one ladder serves both.
  '--dsw-alias-border-l1': { light: 'rgb(102, 102, 102)', dark: 'rgb(154, 148, 139)' },
  '--dsw-alias-border-l2': { light: 'rgb(108, 108, 108)', dark: 'rgb(148, 143, 134)' },
  '--dsw-alias-border-l3': { light: 'rgb(112, 112, 112)', dark: 'rgb(143, 138, 130)' },
  '--dsw-alias-border-l4': { light: 'rgb(117, 117, 117)', dark: 'rgb(136, 131, 124)' },

  // The access label above a control, and the captions inside one. The design
  // system's tertiary ink lands at 4.4:1 on this warm ground — a hair under the
  // ratio the dialog's controls are held to.
  '--dsw-alias-label-tertiary': { light: 'rgb(97, 102, 107)', dark: 'rgb(173, 178, 184)' },

  // The sidebar column and its three navigation states, in one green family.
  '--dsw-specific-sidebar-fill': { light: 'rgb(233, 240, 233)', dark: 'rgb(20, 40, 31)' },
  '--dsw-specific-sidebar-nav-item-hover': { light: 'rgb(219, 230, 220)', dark: 'rgb(28, 52, 41)' },
  '--dsw-specific-sidebar-nav-item-active': { light: 'rgb(206, 222, 209)', dark: 'rgb(34, 62, 49)' },
  '--dsw-specific-sidebar-nav-item-active-accent': { light: 'rgb(31, 77, 58)', dark: 'rgb(122, 178, 148)' },

  // The primary action. The base palette derives `--dsw-alias-button-primary-fill`
  // from `--dsw-alias-brand-primary`, so the fill follows this override; the
  // hover state names a static color of its own and is restated here.
  // The dark scheme paints primary fills light with near-black ink, so its teal
  // is the light end of the same hue rather than the deep fill light uses.
  '--dsw-alias-brand-primary': { light: 'rgb(33, 93, 64)', dark: 'rgb(145, 194, 133)' },
  '--dsw-alias-button-primary-hover': { light: 'rgb(25, 73, 49)', dark: 'rgb(165, 211, 151)' },

  // The product's own hairlines. The design system's `--dsw-alias-border-*`
  // ladder carries controls to the AA ratio, which is what a dialog's inputs
  // need and what a separator does not: dividers, card edges, and group rules
  // draw the moss-tinted hairline below instead, one step weaker for a seam
  // inside a surface than for a card's own edge.
  '--dsw-specific-taolu-hairline': { light: 'rgba(20, 40, 31, 0.10)', dark: 'rgba(255, 255, 255, 0.10)' },
  '--dsw-specific-taolu-hairline-soft': { light: 'rgba(20, 40, 31, 0.06)', dark: 'rgba(255, 255, 255, 0.07)' },

  // The result card's elevation: a light lift rather than the design system's
  // panel shadow, whose stroke layer would double the card's own hairline.
  '--dsw-specific-taolu-card-shadow': {
    light: '0 1px 2px rgba(20, 40, 31, 0.04), 0 12px 32px rgba(20, 40, 31, 0.06)',
    dark: '0 1px 2px rgba(0, 0, 0, 0.28), 0 12px 32px rgba(0, 0, 0, 0.22)',
  },

  // The display serif the product titles with, and the two scales that use it.
  // A family and a size are not colors, but they are the product's identity the
  // way the palette is, and one layer keeps them from drifting per component.
  '--dsw-specific-taolu-serif': { light: "'Noto Serif SC', Georgia, 'Times New Roman', serif", dark: "'Noto Serif SC', Georgia, 'Times New Roman', serif" },
  '--dsw-specific-taolu-title-panel': { light: "600 18px/26px 'Noto Serif SC', Georgia, 'Times New Roman', serif", dark: "600 18px/26px 'Noto Serif SC', Georgia, 'Times New Roman', serif" },
  '--dsw-specific-taolu-title-card': { light: "600 14.5px/20px 'Noto Serif SC', Georgia, 'Times New Roman', serif", dark: "600 14.5px/20px 'Noto Serif SC', Georgia, 'Times New Roman', serif" },

  // The sage ink a group micro-label carries: quieter than the tertiary label
  // the design system ships, which is a cool grey on this warm ground.
  '--dsw-specific-taolu-label-micro': { light: 'rgb(139, 156, 145)', dark: 'rgb(150, 168, 157)' },

  // The right column is this product's permanently-open workbench surface: the
  // product's own module strip is the pane's navigation, so the kit's strip row
  // and its end-seat controls (add tab, fullscreen, collapse) have nothing to
  // do. ui-sidebar-right owns the rules that fold that chrome away behind this
  // one token; a product that keeps the column's generic chrome sets nothing
  // and every control draws as the design system ships it.
  '--dsw-rightbar-chrome-display': { light: 'flex', dark: 'flex' },
}
