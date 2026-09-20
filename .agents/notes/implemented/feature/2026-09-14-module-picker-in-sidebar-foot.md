# Agent Note: The module picker in the sidebar foot

Status: implemented

English | [中文](2026-09-14-module-picker-in-sidebar-foot.zh.md)

## Problem

The foot entry has left the foot since this decision shipped. The anchored `Menu` dropdown and its two opener-derived groups first became a centered command palette, recorded in [The module picker as a centered command palette](2026-09-15-module-picker-command-palette.md); the whole entry then moved out of the foot into the composer tool row as one compact chip, recorded in [The module entry in the composer tool row](2026-09-15-module-entry-in-composer.md). The reasons below that are not about the foot still hold — the trigger names the registry's default module rather than the current page, and every row's refusal stays legible copy rather than colour alone. The foot placement, the card and rail forms, the sidebar-bound ink pairing, and the untouched-registration claim are not current.

The sidebar foot had carried the research-module navigator as a two-column grid of buttons over the module registry. The registry grew to nine modules, all connected, while only GBD feasibility, scheme answers, and bibliometrics had an injected opener that opens a right-panel page. The foot therefore rendered nine buttons six of which could only answer with a "connected, no dedicated page" tooltip, and the grid had already reached five rows in a 270px column: every further module pushed the column's own content up.

The grid also had no room to say what it was. Its cells were about 120px wide in a 270px sidebar, which fits a glyph, a module name, and an availability word on one line only by clipping the name; the fix recorded in the package's earlier increment was to stack the name over the state and let both wrap. That is a workaround for a layout that has more entries than the foot can hold, not a design that scales with the registry.

## Decision

The foot renders one trigger over a picker. The trigger names the registry's **default** module — its glyph, its name, its availability dot and word, and a chevron — and the picker lists every registry module in two groups.

### The trigger names the default module, never the current one

The entry is registered into a seat that carries no page facts: `sidebar.footer.action` when this decision shipped, `conversation.input.left` — which receives no owner props at all — since the entry moved to the composer. Neither seat says which page the right column is showing: the right column's tab registry is owned by `ui-sidebar-right` and publishes no current-type reading to either. A trigger labelled "the current module" would therefore be a claim the component cannot support, and would go stale the moment the user opened a page from the guide or closed one. It names `TAOLU_DEFAULT_MODULE`, which is a registry fact that stays true while the user views another module's page.

### The two groups are derived from opener presence

A module belonged to the openable group exactly when this composition injected an opener for its id — the `openers` map that `faces.ts` feeds from `apply`. Everything else was session-only. That is a fact about this package's own registration, and it was the only grouping evidence the seat held: the module registry carries no research-domain classification, and adding one to the Client would give the same question a second authority that the composition itself already answers. The groups rendered as the shipped `Menu` primitive's heading rows, so the list needed no new control. The palette that replaced this shape groups by research direction instead, which is a presentation axis the registry now carries; its own note records why that does not widen the registry's semantics.

A row's refusal is decided in one order, which is the navigator's existing one: a module the registry does not mark `connected` refuses whatever else holds; a Session-less composition refuses every page, because a module page is Session-scoped; and a connected module with no injected opener refuses as the pageless module the registry describes. The availability vocabulary is unchanged — `connected` and `not_connected`.

### The picker is the shipped `Menu`, portaled out of the sidebar

`Menu` from `ui-primitives` already owned the dropdown mechanics this needed: outside-pointerdown dismissal, Escape dismissal with the focus returned to the anchor, arrow-key movement between rows, and the `menu`/`menuitem` roles. It was rendered in portal mode, `side="top"`, `align="start"`. The palette speaks the same colour requirement through a different primitive: `Modal`, used headless, still portals to `document.body`, so the surface-and-ink reason below is unchanged even though the mechanics are now the palette's own.

Portal mode is a colour requirement before it is a placement one. The sidebar rebinds its label ink to near-white literals for its own dark ground, and those literals do not follow the color scheme, while the theme's surface tokens do. A card rendered inside that subtree therefore puts the sidebar's ink on a scheme-following surface: under the light scheme the list rendered the sidebar's tertiary ink `rgb(166, 184, 172)` on the menu surface `rgb(238, 234, 223)` — **1.73:1** — and the entry's own card rendered the sidebar's primary ink `rgb(240, 245, 241)` on `--dsw-alias-bg-layer-1` at **1.1:1**. Portaling the card to `document.body` puts it outside the subtree, so one scheme supplies both its surface and its ink; the entry stopped claiming a scheme-following surface and took the aliases the sidebar rebinds for its own ground. The entry's fill is that rebinding's translucent wash, so its ink and its fill come from one source rather than half of each.

Measured in the running app on this form: the entry 14.07:1, the card and every row 15.72:1, the two group headings 4.82:1 — all above WCAG AA's 4.5:1. The palette that replaced this form measures 10.37:1 for the card's ink over its composited ground and 16.91:1 (light) and 14.60:1 (dark) for the dialog's own surface pair; its note records the current values.

`Menu` carries no per-row title prop and renders the list element itself without taking an accessible name, so the row's refusal sentence rode the row's label — the one part of the row this package rendered — and the list was named by the wrapper around the trigger. The palette owns its own listbox and search field, so each row states its availability in a badge instead.

All state is component-local `useState`. No slot, store, session event, or injected verb was added. At this decision's ship the registration was untouched and the generated client catalog unchanged; the registration's seat has since moved to `conversation.input.left`, and the catalog moved with it.

## Alternatives considered

**Keep the grid and let it scroll.** The grid's problem is not height alone: six of its nine cells can only refuse, and a two-column cell has no room for the sentence explaining why. Scrolling also hides modules below the fold in a seat whose job is to show what exists.

**Keep the grid and drop the pageless modules from it.** The modules are connected for sessions to call, so a foot that omits them states that they do not exist. A reader looking for MIMIC feasibility would find nothing.

**Group by research domain.** Plausible and rejected: the registry carries no domain field, so the Client would have to invent a taxonomy that would then disagree with the Host's own module set every time it changed. Opener presence is derived, cannot drift, and answers the question the grouping exists for — which rows can be opened.

**Widen the footer seat's props to carry the current page.** That means a new owner prop or an injected reading from the right column's tab registry, which is a framework extension point this slice does not open. The ambiguity is recorded below instead.

**Use `useAnchoredPosition` and `useDismissOnOutsidePointer` directly, as `stat-dialog.ts` does.** That is the fallback the plan names, and it was not needed: `Menu` fits the seat, and taking the primitive also takes its roles, its focus return, and its arrow-key movement rather than re-implementing them.

**Render the card in place, inside the sidebar subtree.** The form the plan first named, and it shipped a blocking defect: the card inherited the sidebar's ink onto a scheme-following surface, putting the row names at 1.73:1. Keeping the card in place and rebinding the surface tokens instead would have to fight the primitive, which also draws its own row icons, trailing check, and hover wash from the same aliases, so the card would disagree with itself wherever the sidebar's rebinding reached further than this package's two files.

**Rebind both the surface and the ink for the portaled card.** Unnecessary: outside the subtree the theme already pairs one scheme's surface with that scheme's ink, and re-declaring either half would take on the light/dark maintenance the theme owns.

**Leave the entry as a light card over the sidebar ground.** The sidebar's ground is itself a literal, so a light card on it would be a scheme-blind surface with scheme-following ink — the same defect the card had, moved to the entry. Inheriting the ink bound for that ground is what keeps the pair from one source.

**A severity or status badge on each row beyond the availability dot.** The list states availability in a word per row already; a second visual vocabulary for the same fact would be a new state word list, and the availability vocabulary is fixed by the registry.

## Consequences

The foot is one row whatever the registry does. A tenth module adds a row to a scrolling list rather than a cell to a growing grid, and the sentence explaining why a module cannot be opened is now legible instead of a tooltip on a 120px cell.

The entry no longer states the default page as a footnote under the grid. The default module's name is on the entry itself, which is what the footnote existed to say; the `navigator.defaultPage` copy remains in the dictionary unread, and removing it means editing this package's copy spec in the same change — a file this slice's ledger does not carry.

Two costs are recorded rather than hidden. The entry can disagree with the page on screen: it names the default module while the column may be showing another one, and resolving that needs a reading this seat does not have. And the row a reader hovers is `Menu`'s button, so a refusal is stated on the label inside it rather than on the row element; a `title` prop on the primitive's item would be the better home and is a change to `ui-primitives`, which this slice does not own.

The colour boundary is recorded as a fact about the composition, not about this package: the sidebar's ink and the theme's surfaces answer to different owners, and any future surface rendered from this seat has to pick one of them rather than half of each.

## Testing

These are the suites as this decision shipped them; the successor notes list what replaced them — [the palette's note](2026-09-15-module-picker-command-palette.md) the list-specific cases, [the composer note](2026-09-15-module-entry-in-composer.md) the entry- and rail-specific ones.

`tests/taolu-research-panel.client.spec.tsx` covers the entry: that one control renders instead of nine, that its accessible name carries the default module and its availability, that it opens and closes the palette and reports `aria-expanded`, that the rail draws the glyph without the words, and that a Session-less composition refuses every row.

`tests/module-picker.client.spec.tsx` covered the list: the two groups and their registry order, which rows open a page and dismiss, which rows are disabled, the three dismissal paths (outside pointerdown, Escape, selection), the focus return to the entry on Escape, the Chinese dictionary, that the card is rendered outside the sidebar subtree, and `rowState`'s branch order.

`tests/navigator-styles.client.spec.ts` holds the declarations a browser would otherwise be the only evidence for: the card is its row, the name wraps inside it, the rail's glyph fits the rail's 36px content box without the words, and the card takes the sidebar-bound ink and fill rather than a scheme-following surface. That last block also computes the WCAG ratio of each pairing from the shipped values and pins the two ratios that shipped as the defect, so the mismatch cannot return without a spec going red.
