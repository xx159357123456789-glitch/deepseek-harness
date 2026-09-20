# Agent Note: The module entry as a chip in the composer tool row

Status: implemented

English | [中文](2026-09-15-module-entry-in-composer.zh.md)

## Problem

The module entry shipped at the sidebar foot, registered into the root-scoped `sidebar.footer.action` seat, and that placement cost more than it bought.

The seat handed the entry the shell's column width (`wide`), so the component carried two drawn forms: a card stating the page label, the module, its availability word, the connected-module count, and a change affordance, and a rail drawing the glyph alone once the column collapsed. Two forms meant two layouts to keep legible, and the rail form existed only because a 56px column has no room for the card — a fact about the sidebar, not about choosing a research module.

The entry also could not state its own precondition. A module page is Session-scoped, so the card refused every row while no Session was current and said so through `navigator.noSession`. That refusal could not fire: the composer is the surface a Session is read in, and the sidebar foot renders while the Session list is still empty.

Both surfaces the chip now shares — the composer tool row and its fill — are scheme-following, while the sidebar pins its label ink as literals for a dark column. A card in that subtree drew one source's ink on the other's surface: 1.1:1 by measurement, and 1.73:1 for the portaled palette. Retiring the sidebar placement retires that pairing problem for the trigger as well.

## Decision

`ModuleNavigator` registers into `conversation.input.left`, the Conversation shell's list seat at the left of the composer tool row, and draws exactly one form: a chip carrying the default module's glyph, its name, and a chevron.

### The seat is Session-scoped, so the no-Session branch is gone

`conversation.input.left` is declared `kind: 'list'; scope: 'session'` and the shell renders it only behind `input !== undefined && sessionId !== undefined` (`InputBar.tsx`). A module page is Session-scoped too, so the seat's existence and the entry's precondition are the same fact, stated once by the shell. `ModuleNavigator` therefore holds no `useSessions` read and no `hasSession` value, `navigator.noSession` leaves both dictionaries, and the palette is opened with the literal `hasSession` the seat guarantees. The rule that a Session-less composition refuses every page stays where it belongs — `rowState` in `modules.ts` — and is covered directly rather than through the entry.

### The chip has one form at every width

`wide` ceases to exist: the seat takes no owner props, so the type is `PropsRuntime<'conversation.input.left'>`, the destructuring drops the member, and `clsx(css.navigator, wide ? css.wide : css.rail)` becomes a constant class. `.rail`, `.rail .trigger`, and `.wide` leave `ModuleNavigator.module.css`. The chip is 28px tall, matching the composer's other row controls, and its name ellipsizes rather than wrapping — the row has no width to give a name.

### The words the row cannot draw ride the accessible name

The chip draws the module name and nothing else. The page label, the module's availability word, and the connected-module count stay in the copy and in the trigger's accessible name (`navigator.trigger` reads `{module}（{availability}）。更换研究模块`), which is what keeps one control stating the same fact it stated as a card. The count is no longer drawn: a compact chip that shares its row with the composer's other controls has no second line for it, and the palette's footer states the same count with room around it.

### The chip takes the composer card's ink

Every colour it names is an alias the theme pairs with the composer card's surface: `--dsw-alias-interactive-bg-hover` under the pointer, `--dsw-alias-interactive-bg-active` while the palette is open, `--dsw-alias-label-secondary` at rest, and `--dsw-alias-label-primary` on focus. The sidebar's near-white label literal is the ink this chip must not inherit, and it is now a value the stylesheet never names. The palette's own pairing is unchanged: `Modal` still portals to `document.body`, where one scheme supplies the surface and its ink together.

## Alternatives considered

**Keep the entry at the sidebar foot and restyle it into a chip.** This is the smallest alternative and the shape the owner rejected: the request was to move the entry into the composer tool row, and a chip in the foot would still be the sidebar's occupant with the sidebar's ink and the sidebar's column width to answer to.

**Keep both drawn forms and key them on the composer's width.** The composer card does collapse, and a container query could drop the name the way the sidebar's `wide` did. Rejected because the trigger would then need a width reading the seat does not pass, and because the failure mode is silent: a chip that drops its name is legible only while the palette's accessible name is, and the previous form already showed how easily the rail's meaning gets lost.

**Remove the dead dictionary keys in this change.** `navigator.page`, `navigator.change`, `navigator.meta`, and `navigator.defaultPage` are now unread by any render, and a compact chip does not need three of them. They stay, because deleting a key also edits `tests/qa-copy.client.spec.ts` and the copy assertions in `tests/module-picker.client.spec.tsx`, which pin the keys this change leaves alone; the task's file ledger carries neither spec. Removing them is one dictionary edit plus those assertions, and the palette note already records the same deferred cleanup for `navigator.aria` and `navigator.unavailable`.

**Give the chip its own title copy instead of reusing `navigator.open`.** A new key would say the same thing in new words, and the palette note's rule is that copy states a fact the reader can act on. `navigator.open` names the module the chip opens and the panel it lands in, which is exactly what the click does.

## Consequences

The module entry now sits where a research run begins, beside the composer's other controls, and the sidebar foot keeps no module entry at all. That is the user-visible result: one chip in the tool row, and the palette it opens unchanged.

The registration's seat moved, so the generated client catalog moved with it: `conversation.input.left` gains `client-ui-taolu-research ModuleNavigator` as an occupant and `sidebar.footer.action` loses it. The seat's id, order, locale, and injected verbs are unchanged, no new slot, store, session event, or injected verb exists, and all palette state stays component-local.

Losing the card also loses three things the card stated in drawn text: the page label, the availability word, and the connected count. The availability survives in the accessible name, the count survives in the palette footer, and the page label survives in neither — the chip names a module, and which page the column shows was never readable from this seat anyway.

Coverage moved rather than shrank. Deleting the no-Session cases took the only path that reached `rowState`'s `!hasSession` arm from the entry, so `tests/taolu-research-panel.client.spec.tsx` now calls `paletteGroups(TAOLU_MODULES, '', false, …)` directly and asserts every row refuses. `modules.ts` and `ModulePicker.tsx` are unchanged.

Two spec benches gained Session-scope standard seats: `ModuleNavigatorProps` is now `PropsRuntime<'conversation.input.left'>`, which requires `useSession`, `sessionId`, and `useProjection`, so both navigator fixtures supply them. The chip reads none of the three.

The package README pair carries the same facts this note does: its "module entry" section now describes the chip and its seat, and its "entry colours" section now describes the composer-card aliases instead of the sidebar-bound ink and the 10.37:1 and 14.07:1 ratios the card measured.

## Testing

`tests/browser-plugin.client.spec.tsx` drives the real slot registry with `conversation.input.left` declared: the seat holds exactly one entry — this package's `ModuleNavigator`, with this package's locale — and `sidebar.footer.action` holds none, before and after disposal, and the three injected verbs still open their three page kinds.

`tests/taolu-research-panel.client.spec.tsx` covers the chip: one button with no control inside it, `aria-haspopup="dialog"`, the accessible name carrying the module and its availability, the drawn text being the module name alone, the toggle and its `aria-expanded`, and the default module named rather than a current page. It also covers the inherited branch: `paletteGroups(TAOLU_MODULES, '', false, …)` refuses all nine rows.

`tests/navigator-styles.client.spec.ts` holds the declarations a browser would otherwise be the only evidence for: the chip is 28px with the name ellipsizing inside it, no `.rail` or `.wide` rule exists, every ink the chip names is a theme alias, and the sidebar literal over the card is pinned at the 1.1:1 it measures. The palette block is unchanged.

`tests/module-picker.client.spec.tsx` keeps the palette cases and no longer drives a Session-less navigator; its "refuses every module while no Session is current" case became "lists every module and refuses only the rows that own no page".

The browser evidence is two CDP probes against the running application with the cache disabled and an `ignoreCache` reload, each asserting its own preconditions (`entrySurfaceShown === false`, `menusOpen === 0`, `dialogsOpen === 0`) before measuring anything. On the unchanged application the first probe reports the chip in the sidebar and none in the composer; with this change built and loaded, the same probe reports the chip inside the composer card's tool row (`inComposerToolRow: true`, 112px wide, `aria-haspopup="dialog"`, drawn text `GBD 可行性`) and none in the sidebar, and a second probe clicks it and reads the portaled dialog: nine listbox options under four direction headings with six refusing the click, `aria-expanded="true"` on the chip, and the dialog as a child of `document.body`.

The entry gate limits how far that evidence reaches. `EntryRoot.tsx` owes the entry step again after every reload, so the probes must drive it before they can measure the composer; in the running profile the 方案 entry fails to mount (`dsh-tool-qa: invalid configuration: qaServiceRoot must not be blank`, because that server was launched without `QA_SERVICE_ROOT`), so the gate cannot be dismissed and the corrected probes exit 2 rather than report a verdict. The chip and palette readings above were taken with the shell's composer mounted beneath the gate, which is real DOM with real computed styles and real geometry, but not a screen a user can reach in that server. Re-running the two probes against a `dsh --profile taolu` server started with its deployment inputs (`architect/launch/start-taolu.ps1`) is what turns them into acceptance evidence; `.artifacts/ui-preview/v4a/` holds both probes, their outputs, the screenshots, and the measured contrast, and `.artifacts/ui-preview/v4a/prepare-app.mjs` drives the gate when a deployment can answer it.
