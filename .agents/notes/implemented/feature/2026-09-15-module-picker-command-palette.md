# Agent Note: The module picker as a centered command palette

Status: implemented

English | [中文](2026-09-15-module-picker-command-palette.zh.md)

## Problem

The sidebar foot's module entry shipped as a card that opened a `Menu` dropdown anchored above it, and each row was grouped by whether this composition injected an opener for that module. The shape answered the wrong question twice.

It answered a dismissal question with an anchor. A dropdown above the foot is barely 320px tall and 360px wide, so the palette's own content — every registry module, each with more than a name — had to fit a column beside the trigger it hung from. Rows carried a name and an availability word and nothing else; the sentence explaining why a module has no page had to ride a tooltip on the row's label, because the row element belongs to the primitive.

It answered a research question with a registration fact. "Opens a workspace page" and "available in a session only" separate nine modules into three and six, and the six are an accident of which openers this package injects — not what a reader is looking for. The module registry carries no research-domain field, and the previous note deliberately refused to invent one.

The owner reviewed that delivery and rejected its form, with an approved design for the replacement: a centered command palette with search, four research-direction headings, two columns, per-row descriptions and state badges, and a footer stating counts and key hints.

The trigger that opens this palette has since changed shape and seat: the foot card became one compact chip in the composer tool row, recorded in [The module entry in the composer tool row](2026-09-15-module-entry-in-composer.md). The palette itself is unchanged; the card-form paragraphs below describe the trigger as this decision shipped it.

## Decision

The foot renders one card, and that card opens a centered **command palette**.

### The card names the default module and carries the change affordance inside itself

The card states 工作页, the registry's default module's glyph, its name, its availability dot **and the word beside it**, the line `已接入 N / 共 M 个模块`, and the 更换模块 affordance. Icons and colour stay supplementary to text: the availability is a word, and the dot is the mark beside it.

更换模块 is text inside the card's button, not a second control. A nested button is invalid HTML, and it would give one action two tab stops; the card's accessible name therefore extends to the affordance it performs (`navigator.trigger` reads `{module}（{availability}）。更换研究模块`). One name rides the control whatever shape carries it.

### The directions are a presentation axis over the registry

`modules.ts` gains exactly two presentational fields over the existing nine modules: `group`, one of `feasibility`, `evidence`, `real-world`, and `mechanism`, and `description`, the dictionary key of one sentence. The registry still declares its nine ids and its two availability values, `ModuleState.tsx` is untouched, and `TaoluModuleAvailability` is unchanged. A direction says what a reader is looking for and survives a module being connected or pageless; whether a row can be opened remains a separate derived fact, and a direction with no matching module is omitted rather than headed with nothing under it.

### The palette is the shipped `Modal`, used headless

`Modal` is imported with `headless` and a `className`, so this package draws the card: title, one supporting sentence, a search field with the `⌘K` hint, the grouped two-column rows, a distinct empty state, and a footer with the counts and `↑↓ 选择 · ↵ 打开 · Esc 关闭`. The `className` is what overrides the primitive's `width: min(380px, 100%)`.

The palette is centered and portaled to `document.body` by the primitive, and the portal is a colour requirement before a placement one. The sidebar rebinds its label ink to literals for a dark ground while the theme's surfaces follow the color scheme, so a card rendered inside that subtree put one source's ink on the other's surface: the earlier entry measured 1.1:1 and the portaled card 1.73:1. Outside the subtree, one scheme supplies the dialog's surface and its ink together.

The trigger's own surface follows the seat it sits on. As the foot card it took the alias the sidebar rebinds for its ground — `--dsw-alias-interactive-bg-hover`, a translucent white wash — so its fill and its ink came from one source rather than half from each, at 10.37:1. As the composer chip it names theme aliases over the composer's own card instead: 5.80:1 at rest and 9.04:1 with the palette open.

The palette's supporting ink rides the theme's label aliases. The dots carry the state colours, but the state word beside a dot does not: `--dsw-alias-state-success-primary` measures 2.04:1 on the light dialog surface, and a word is what a reader reads.

### The keyboard model is a listbox with `aria-activedescendant`

The list is a `role="listbox"` of `role="option"` rows, and the search field declares the active row through `aria-activedescendant`. Focus stays in the search field — it is where the keyboard already is, and moving it into the list would mean the palette changes focus on open just to move a highlight. The rows take the pointer on `mousedown` so a click cannot blur the field.

↑ and ↓ move the active row to the next **openable** row in that direction and wrap at both ends. Skipping the refused rows is what keeps the model consistent: a row that states `aria-disabled` is never the active one, so `aria-selected` always marks a row ↵ will act on, and ↵ on an openable row opens its page and dismisses the palette. The rows still render every registry module under its direction, so a refused module is visible and named rather than hidden from the keyboard.

Two rules meet at that point, and the palette keeps them apart deliberately. A refused row must not be the active row, because `aria-selected` on a row ↵ will not act on is the contradiction the active row exists to prevent; and every listed module stays reachable and named, which is why the refused rows keep their place under their direction with the badge stating the availability. The reading that loses is the one where ↑/↓ visit refused rows so a reader can reach the refusal itself: it buys a keyboard path to a sentence already on screen, and pays with an active row that ↵ refuses.

### The focus return lands after the dialog is gone

`Modal` portals the dialog into `document.body`, and React removes that subtree in the commit that closes the palette; a browser hands the focus of a removed element to the body. The removal therefore sits between the close and the restore, and the restore has to land after it.

A restore written as the closing effect's own cleanup runs in the same commit as the removal, and the focus can be observed on the body in between: with that first implementation this palette measured the card on the keyboard path and the body on the mask path in the same run, because a mask click blurs the field before the handler runs. `ModulePicker` restores in a `useLayoutEffect` instead — that pass runs after the commit's mutations and before the browser paints, so no painted frame shows the focus on the body — and repeats the attempt on the next frame for an ordering where the removal lands later. `focusReturnTarget` decides whether the focus is the palette's to take: the body and no focused element at all are unclaimed, the card itself needs no second visit, and anything else is a focus the user has already moved, which the restore leaves alone.

### The focus trap lives in this package

`Modal` asserts `aria-modal="true"` and supplies no Tab cycle, so Tab would leave the dialog and reach the page behind the mask. `ModulePicker.tsx` therefore wraps Tab between the dialog's focusable elements in both directions, and reads the tabbable set from the dialog on each keypress.

This is a deliberate, temporary placement, not the intended ownership: a focus trap belongs to the primitive every modal uses. `ui-primitives` is out of this task's scope, so the gap is written down instead — in the package README's known limitations, with the condition for moving it: a second package needing the same trap is the signal to promote it.

## Alternatives considered

**Keep the anchored dropdown and restyle it.** This is the shape the owner rejected, and the reason is structural rather than cosmetic: an anchored card beside the trigger cannot carry two columns, a search field, four headings, and a footer line without becoming the modal it is imitating.

**Move the focus trap into `ui-primitives`.** The right long-term home, and out of scope: this task's ledger carries no `ui-primitives` file, and the change would have to ship with its own spec for every existing modal's focus behavior. Recorded as the limitation and the reintroduction condition above instead.

**Expand the registry with the modules and statuses the design showed.** Rejected before implementation: it would contradict the authorized requirement that the research modules are shared with every entry, and it would put a second authority beside the Host's own module set. The palette presents what the registry declares.

**Keep grouping by opener presence, under new headings.** The headings would then read "opens a page" and "session only" in different words, and the palette still could not answer "where are the evidence modules". Direction is the axis a reader has in mind.

**Give the rows a roving tabindex instead of `aria-activedescendant`.** It is the other model the plan allowed, and it would move focus on every arrow press: the search field would lose the keyboard it opened with, and typing after a move would need a focus change back. The listbox model keeps one focus owner for the whole interaction.

**Drop `aria-label` and let the card's visible text name it.** The rail draws the glyph alone, so its accessible name would be empty; the two column widths would then state different names for the same control. Extending `navigator.trigger` keeps one name in both, and both specs' `triggerName` helpers stay in step with it.

**Render the heading as a `role="presentation"` row inside the listbox.** A heading element between a listbox and its options is invalid, and the group already carries the same name through its own `aria-label`; the visible heading is the design's mark, marked `aria-hidden`.

**Distinguish the empty state by hiding the list only.** A list with nothing in it reads as a loading state. The palette renders its own block with a title and a sentence, and the search field keeps `aria-activedescendant` unset.

## Consequences

The palette is one screen whatever the registry does: a tenth module adds a cell to a direction rather than a row to a growing column, and each row has room for the sentence that describes it.

The trigger's copy followed its shape: the foot card stated the registry's count on itself, and the composer chip drops that line — the palette's footer states the same count.

Two copy entries are now unread: `navigator.unavailable` and `navigator.noPage` were the row-level refusal sentences the old grouping rendered, and the badge plus the direction now state a refusal in fewer words. `navigator.aria` and `navigator.defaultPage` were already unread. All four stay in the dictionary this change, because removing them means editing the copy spec that pins them; deleting a key is one dictionary edit plus one spec assertion.

The entry can still disagree with the page on screen: it names the default module while the column may be showing another one. Resolving that needs a reading this seat does not have.

A hand-written focus trap is new in this repository, and a second copy would be duplication rather than reuse — the limitation records the condition for moving it.

No new slot, store, session event, or injected verb was added, and all palette state is component-local. At this decision's ship the registration was byte-identical and the generated catalog did not move; the trigger's seat has since moved to `conversation.input.left`, and the catalog moved with it.

## Testing

These are the suites as this decision shipped them, while the trigger was still the foot card; [the composer note](2026-09-15-module-entry-in-composer.md) records the entry-side cases that replaced the card and rail ones.

`tests/module-picker.client.spec.tsx` covers the palette: that it renders outside the sidebar subtree (`dialog.parentElement.parentElement === document.body`), that four directions head two-column groups holding all nine modules in registry order, that each row carries its name, description, and availability badge, that the footer states the counts and both key hints, that a query filters on name and on description and reaches the empty state, that each opener opens its page and dismisses, that a refused row refuses the click, and the whole keyboard model — arrow movement and both wrap directions, ↵ on the active row, the Tab cycle in both directions, Escape from the field and from the document, the mask click, and the focus entering the field and returning to the card. `paletteGroups`, `firstEnabled`, `moveActive`, `nextFocusIndex`, and `focusReturnTarget` are driven directly, including the registry states the shipped nine modules do not declare.

`tests/taolu-research-panel.client.spec.tsx` covers the card: one button with no control inside it, the accessible name, the label, the module, the state word, the count, and the change affordance; the toggle and its `aria-expanded`; the rail drawing the glyph alone; and a Session-less composition refusing every row.

`tests/navigator-styles.client.spec.ts` holds the declarations a browser would otherwise be the only evidence for: the card is its row, the name wraps inside it, the rail's glyph fits its 36px content box, the card names only sidebar-rebound aliases, and the palette adds no literal colour. It computes each pairing's WCAG ratio from the shipped values — the card's composited ground 10.37:1, the theme's dialog pair 16.91:1 light and 14.60:1 dark — and pins the two ratios that shipped as the defect.

jsdom focuses an element deterministically, so those cases prove the effect's wiring and the gate, not a browser's focus behaviour around a removed portal. The browser evidence for the return is a CDP measurement of the running application with the cache disabled: `document.activeElement` before, after opening, and after each of the four dismissal paths — Escape from the field, Escape from the document, a mask click, and ↵ opening a module's page — which reads the card at every sample, including one taken immediately after the dismissal.
