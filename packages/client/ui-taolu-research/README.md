---
description: "Web taolu research workbench: the sidebar module navigator, the Session-scoped right panel that presents one GBD feasibility check, one scheme-answer call, and one bibliometric check, the product brand, and the product palette."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-taolu-research

English | [中文](README.zh.md)

## Summary

The Web client's research workbench. One module card at the sidebar foot names GBD feasibility, the default module, with its availability in a word and the count of connected modules, and opens a centered command palette over the nine registry modules. Three modules own a page in the right column: the GBD page presents a check's status, conclusion, limitations, evidence, and artifacts; the scheme-answer page presents a call's triage overview, per-question answers and routes, phenotype PMIDs, and revision; the bibliometrics page presents a check's volume, coverage judgement, articles, similar topics, conclusion, and limits. All three read durable record fields only.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

### The module entry

The sidebar foot carries one card and one control, not one button per module. The card states 工作页, the registry's **default** module — GBD feasibility — with that module's availability stated in a word beside its dot, the line `已接入 N / 共 M 个模块`, and the 更换模块 affordance as text inside the same button. It names the default module rather than the module the right column is showing, because the foot cannot read which page is open; naming a current page would be a claim this component cannot support. With no current Session the card still refuses, because a module page is Session-scoped and there would be nothing to show. In the rail form the card draws the default module's glyph alone; its accessible name still carries the same words, so both column widths state one fact.

The card is a button, so 更换模块 is text inside it rather than a nested control: one action has one tab stop.

The button opens a **centered command palette**, the shipped `Modal` primitive used headless so this package draws the card. It lists every registry module under four research directions — 可行性核验 (GBD feasibility, GEO data, MIMIC feasibility), 证据与文献 (scheme answers, bibliometrics), 真实世界数据 (FAERS signals, cohort dictionaries), and 机制与因果 (network pharmacology, Mendelian randomization) — in two columns, each row carrying the module's glyph, name, one-line description, and its availability dot with the word beside it. Above them sit the title, one supporting sentence, and a search field carrying the `⌘K` hint; below them a footer states `已接入 N / 共 M 个模块` and the key hint `↑↓ 选择 · ↵ 打开 · Esc 关闭`. A query that matches no module replaces the list with its own empty state rather than an empty list.

The directions are a presentation axis over the registry: they say what a reader is looking for, and they survive a module being connected or pageless. Whether a row opens anything is a separate, derived fact. A module with an injected opener owns a page the right column can show, so its row opens that page and dismisses the palette. Every other module is connected for a Session to call and has no page to open, so its row is disabled and says so in its availability badge. A module the registry does not mark `connected` refuses whatever else holds, and a Session-less composition refuses every page.

The palette's keyboard model is a listbox of option rows whose active row is declared by `aria-activedescendant` on the search field. Focus stays in the search box while ↑/↓ move the active row, so typing and choosing need no focus change; a disabled row is never the active one, so ↵ acts only on a row that opens a page; Esc and a mask click dismiss; and the focus returns to the card on close. The rows are pointer-picked on `mousedown` so a click cannot blur the field. `Modal` ships no focus trap while it asserts `aria-modal="true"`, so the Tab cycle is written in this package — see the limitation below.

Selecting a module is a viewing decision. It never starts a run and never rewrites a run that already settled. No control claims to adjust a run's scope, because nothing here could change one.

### The entry's colours

The card owns a fill, and it is the alias the sidebar rebinds for its own dark ground (`--dsw-alias-interactive-bg-hover`, a translucent white wash), so the fill and the ink the card inherits come from one source. The palette leaves the sidebar subtree entirely: `Modal` portals to `document.body`, where the theme supplies one scheme's surface and that scheme's ink together. Both matter because pairing them wrongly is invisible to a reviewer reading one sheet. The sidebar binds its label ink as literals for a dark ground (its own column is deliberately scheme-independent) while the theme's surface tokens follow the color scheme, so a card inside that subtree that claimed a scheme-following surface rendered the sidebar's near-white ink on a light fill — the entry measured 1.1:1 and the portaled card 1.73:1 that way. The card's ink over its composited ground reads 10.37:1, the card's ink over the column's ground 14.07:1, and the palette's own surface pair 16.91:1 (light) and 14.60:1 (dark) against WCAG AA's 4.5:1. The palette's supporting ink rides the theme's label aliases rather than a state colour: the success green measures 2.04:1 on the light dialog surface, so the dot carries the colour and the word beside it carries the meaning. `tests/navigator-styles.client.spec.ts` computes those ratios from the shipped values so a later edit cannot quietly reintroduce the mismatch.

### The GBD page

The page is the column's input surface. It carries the module's own title, then the run configuration as one group: the disease or topic, which is the one editable field and shares its row with the search language — the two parameters a submitted request actually carries. The two check paths (the classification table and the PubMed check) and the literature read scope are the deployment's fixed values, drawn as inert controls that state them, and each path carries one line saying what its check does — the table confirms how GBD indexes the disease, the PubMed check searches the literature for the supporting evidence. The read scope says **Reads the first 2 abstracts**, which is the configured `pubmedMaxArticles` of the shipped profile, never a wider claim. Country, year, age, sex, incidence, mortality, and DALY indicators sit on one locked row with a lock glyph and a **Data source not connected** badge; they carry no input and cannot be submitted.

Starting a check submits a localized request through the addressed Session's own composer input — the same draft write and submit the center composer's Send button performs — so the request becomes an ordinary user message of that Session and the workbench keeps no transport, provider, or HTTP edge of its own. The panel replaces the composer only while that composer is empty and idle: a draft, a pending attachment, or a submission already in flight belongs to the user, and the page refuses the click and says so rather than discarding it.

Below the controls the freed block states the run in flight, or how the last one settled: its status in words, the topic the call named, and — for the statuses whose meaning the label alone does not carry — the one line saying what that status does and does not establish. Before any run the same block states that the Session holds no record yet. The block is a statement, not a control: it renders no link and no button, because no seat reachable from a page occupant addresses a transcript anchor, so it says where the record lives and leaves the jump to the user. It presents the one run the projection folds, so it says nothing about any earlier one, and it never repeats a conclusion, a limitation, an evidence row, or an artifact: those belong to the result card in the conversation.

### The scheme-answer page

The page carries the two texts one request may be submitted with — the scheme body and the customer question, each a textarea — then the one verb that submits them. The two are alternatives, not a form: either one alone composes a whole request, an omitted half contributes no label at all, and only both being empty is refused. The panel composes the request once and uses that same string for the live character count, for the bound check, and for what it hands to the composer, so the number the user watches is the length of what is submitted, wrapper text included. The bound is 30,000 characters, the ceiling qa-service applies to one request text; it is a copy of that ceiling rather than a mirror of the deployment, so a deployment configured below it still rejects the call at the Host. The verb writes into the addressed Session's own composer and submits, exactly as the GBD page does, and it refuses while that composer holds a draft, an attachment, or a submission in flight. The panel's own two fields live in this panel's local state alone, and the page says so where the user types: switching tabs or closing the page discards them.

Below the controls the page presents the projected `taoluQa` run in a fixed order: the state it settled with, the triage overview, the per-question items, the phenotype sources, the knowledge audit, the reading's own conclusion, and its stated limits. The overview states the question, answered, and routed counts the record reports, then the histogram of all seven types — a type this run did not classify is stated at zero rather than omitted. Each item carries its A–G type badge, its own settlement, the answer text or the routing target and reason, the entry ids the draft came from, the boundary and advisory lines that apply, and the evidence entry with its recorded reviewer. Everything else the record retains — the background, the source quote, the matched pattern, the other supporting ids — stays reachable behind one disclosure rather than being dropped.

The phenotype reading is PMIDs and nothing else, which is what the tool answers, beside the service's own candidate, resolved, ambiguous, and not-found counts, and the list is rendered whole. A lookup the service could not complete settles as a failure and reaches the page as the code the adapter reported, such as `PMID_OVER_BOUND`; the page states that code verbatim and invents none of its own. The knowledge audit is the one reading that carries a revision, and the page states it there rather than implying that the other readings have one. A run this build cannot read shows its stable error code, never an empty panel: a failure names the code the adapter reported, and a record whose metadata is absent says `RESULT_UNREADABLE`. The page presents the one call the projection folds as `latest`, and only that call's own state: the projection's pending count covers every unsettled call without recording their order, so the page cannot say whether another call is earlier or later and states nothing about one.

### The calls in the transcript

Each call renders as one thin progress row in the conversation instead of the generic tool card: the state it is in — checking, answering, measuring, complete, stopped, failed — beside a progress rail while the call is in flight. That row keeps the transcript's only live region for the call, so a screen reader announces the phase and not the record.

A settled GBD call adds its result card under that row, as a sibling of the live region rather than inside it: the status in words, the conclusion the record states, how many evidence sources the run recorded, and the two verbs — open the record, or copy the conclusion. The card reads the settled block's own durable metadata, never the `taoluGbd` projection: the projection keeps one `latest` run, so a card built from it would show a later run's conclusion for an earlier run, while the block's metadata is that call's own record no matter how many later runs follow.

The card's dialog shows the full record: the conclusion, the limits, the classification-table evidence with its retained cells, the PubMed articles, the query record with its truncation and unavailable-reason warnings, and the artifact state. Every code it states is the one the Host reported, verbatim and with none invented in its place: a failure names the error code the fold recorded, and a successful result whose metadata this build cannot read says `RESULT_UNREADABLE`. The reader mirrors three Host literals — the tool name, the envelope version, and those two codes — and a spec pins each by driving the Host fold and the Host producer, so a Host-side rename fails that spec instead of shipping a client that misreads every result. One asymmetry is worth stating: a failure whose error carried no identity reaches the card as `TOOL_FAILED`, and the tool's own cancellation is one such failure, because the registry replaces an aborted call's result wholesale — a cancelled run may therefore read as `TOOL_FAILED` on the card rather than as cancelled.

The scheme-answer and bibliometrics readings belong to the right column, so their rows state the phase and nothing else. This package owns the `taolu_gbd_feasibility` and `taolu_literature_feasibility` wire names and all four scheme-answer names (`qa_answer`, `qa_triage`, `qa_phenotype_source`, `qa_knowledge`) in the Tool layer's keyed atomic view slot (`tool.call.toolview`).

### The bibliometrics page

The page carries one field — the research topic — with a live count of its characters against the bound the Host declares, then the one verb that submits it. That bound is a copy: the Host capability's `maxQueryChars` is a required deployment field whose ceiling is 300 characters, and this panel states that ceiling rather than the deployment's own value, so a deployment configured below it still rejects a longer topic at the Host. The verb writes a localized message naming `taolu_literature_feasibility` into the addressed Session's own composer and submits, exactly as the other two pages do, and it refuses while that composer holds a draft, an attachment, or a submission in flight. The field lives in this panel's local state alone, and the page says so where the user types.

Below the controls the page presents the projected `taoluLit` run in a fixed order: the status it settled with, the literature volume with its source, its source locator and descriptor version, and its retrieval time, the coverage judgement, the candidate articles, the similar topics, the record's own conclusion, and its stated limits. The locator is the record's own evidence of where the reading came from — the request it reproduces and the dates it covers — so the page prints it verbatim rather than summarising it. `no_results` and `conditional` are presented as the distinct outcomes they are, never as failures; a failure names the code the Host reported, and the panel invents none of its own. The four coverage levels — no coverage found, possible coverage, clear coverage, indeterminate — each get their own Chinese word, and the judgement states that it flags a repetition risk rather than confirming a repetition. A field an outcome did not reach is stated as absent instead of being shown as a zero, and the conclusion is the Host's own text verbatim: this panel translates nothing.

### The product brand and palette

The sidebar shows the product mark and name instead of the shell's fallback and the official occupants, and the blank-session hero shows the same mark. The palette repaints five roles: a forest-green sidebar column, a warm-white content base, a deep-teal primary action, the control boundaries and access labels a dialog draws, and the product's own presentation tokens — two moss-tinted hairlines for dividers and card edges, the result card's light lift, the display serif the product titles with, and the sage ink a group micro-label carries. The design system's amber stays the warning color, because this layer never repaints a warn token. The boundary role exists because the design system draws controls with 4–16% black hairlines, which on a white dialog measures around 1.1:1 — present, and invisible; the layer carries those same hairlines to the WCAG AA 4.5:1 ratio, and the regression test measures both schemes. The product's own hairlines are separate from that ladder on purpose: a separator states a seam rather than bounding a control, so it draws at 10% (and 6% inside one surface) instead of the AA ratio.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

Ten registrations, each with one reason to exist: the three page types into `ctx.sidebarRightTabs`, the module navigator into the root-scoped `sidebar.footer.action` seat, the three page bodies into the keyed `sidebar.right.pane.tab` seat under their own type definition's `id`, and the GBD and literature rows beside the four scheme-answer rows in the Tool layer's keyed `tool.call.toolview` seat under their wire names. All three types are pages, so none claims an address and none contributes a guide entry; the GBD type alone declares `defaultPage`, so the right column opens on the GBD workbench, an emptied pane falls back to it, and `openTab` remains the way to reach any page after the user navigates elsewhere. It is the only type in the shipped composition to declare the default page.

The brand is three more: `sidebar.brand.mark` and `sidebar.brand.name` install as one declaration-aware set, and `conversation.hero.brand.mark` waits on its own declarer so a deployment that drops the Conversation package keeps the sidebar brand. All three install at priority `-1`, below the official occupants' cell default of `0`, because a single slot renders its lowest-priority entry.

### Where the data comes from

The projections, Session liveness, and composer state all arrive through framework standard seats (`useProjection`, `useSession`, `useInput`, `inputActions`), so the plugin declares no service edge for any of them. The tab-type registration and the navigation face are the only two services it reads.

`gbd-view.ts`, `qa-view.ts`, and `lit-view.ts` are the pure mappings the pages render through: a durable `running` status becomes `interrupted` when the Session that owns it is no longer running, and each status selects either the record's own fields or its one-line meaning. `qa-view.ts` also decides which reading a projected record presents, by the tool discriminant the record carries, and `lit-view.ts` names the four coverage levels. None of the three mappers reads prose.

### The palette

`theme.ts` holds the override layer; `apply` registers it through `ctx.theme.overrideTokens` in a `ctx.inject(['theme'], …)` scope, so the theme service is a dependent contribution rather than a declared injection: a host without one loses the palette, not the page. The layer composes over whichever theme is active, so it holds for every preference the user picks, and it is disposed with the plugin fiber.

### Copy

Every product-visible string lives in the `taoluResearch` dictionary (`locales.ts`), whose Chinese table is the key-set source of truth and whose key union (`TaoluResearchKey`) is the domain of the `t` seat. Module names, module descriptions, direction headings, availability, control labels, status words, section titles, every tooltip and accessible name, and the product name come from it. The product name is the same string in both dictionaries: it is a name, not copy to translate.

### Styling

CSS Modules over `--dsw-alias-*` semantic tokens only: no literal colours in components, no component library, no Tailwind, no gradients. Colour supplements text everywhere; every status and availability also renders its localized label. The one exception is the palette layer, whose whole purpose is to supply alias-token values.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

These pages cover the column this package fills, the product layer that mounts it, and the capability whose record it presents.

- [ui-sidebar](../ui-sidebar/README.md) — the left column that declares the footer action seat and the brand seats.
- [ui-conversation](../ui-conversation/README.md) — the surface that declares the blank-session hero brand mark.
- [ui-sidebar-right](../ui-sidebar-right/README.md) — the right column's tab registry and navigation face.
- [ui-theme](../ui-theme/README.md) — the theme registry and the alias-token override extension point.
- [gbd](../../taolu/tool-gbd/README.md) — the Host capability whose `taoluGbd` projection the GBD page renders.
- [qa](../../taolu/tool-qa/README.md) — the Host capability whose `taoluQa` projection the scheme-answer page renders.
- [literature](../../taolu/tool-literature/README.md) — the Host capability whose `taoluLit` projection the bibliometrics page renders.
- [dsh-taolu-web](../../bundle/taolu-web/README.md) — the bundle layer that mounts this package and the tool rows.

-----

<a id="model-experience"></a>
## Model Experience

None, as the workbench registers no tool, prompt section, or session event; the one model-visible input it can cause is an ordinary user message submitted through the Session's own composer, which the conversation owner renders and logs.

#### KV Cache effect

None; the workbench adds no model-visible text and no session event, and the submitted message's own token cost belongs to the conversation path that sends it.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **The module tag row does not navigate.** The GBD page always presents the GBD workspace, its scheme-answer sibling presents the answers page, and neither carries a tag row: which page the column shows is the left navigator's `openTab`. Making a status line navigate to the record's card would need the tab's own navigation record plus a transcript-anchor seat, and no seat reachable from an occupant exposes either. It also needs a navigation-parameter contract, which this increment deliberately does not carry.
- **The result dialog does not return focus.** The card opens the shipped `Modal` primitive, which portals to `document.body` and dismisses on Escape, mask click, and its close control, and which has no focus trap and no focus return: after closing the dialog the focus stays on the body rather than returning to the card. Adding that behavior means changing the shared primitive in `ui-primitives`, which this slice does not own.
- **The module palette carries its own focus trap.** `Modal` asserts `aria-modal="true"` and supplies no Tab cycle, so `ModulePicker.tsx` wraps Tab between the dialog's focusable elements itself and returns the focus to the card on close. The correct home for a trap is the primitive every modal already uses; a second package needing one is the signal to promote it into `ui-primitives` rather than copy it. Removing this one means `Modal` gains the trap and its focus-return contract, which the result dialog would then inherit too.
- **The product name replaces the build badge.** The sidebar renders its local-build label and the `version[-commit][-dirty]` badge inside the `sidebar.brand.name` fallback, so occupying that seat replaces both. A visible build badge would need a seat of its own, which the sidebar does not declare.
- **The palette cannot mix a dark sidebar with light content.** The sidebar reads the app-wide label and interactive aliases for its own text and hover states, and no sidebar-scoped label token exists, so a deep fill under the light scheme would put dark ink on dark green. The override layer supplies one value per color scheme, so each scheme renders its own legible sidebar: sage under light, deep forest green under dark. Expressing the mixed form needs sidebar-scoped label tokens, which `ui-theme` deliberately does not add.
- **The palette follows this package.** The override layer exists only while this package is loaded, which the shipped `taolu` profile is the only one to do; every other profile keeps the design system's palette.
- **GBD indicators beyond disease or topic are not connected.** Country, year, age, sex, incidence, mortality, and DALY remain unmodelled; the page names them on one locked row rather than offering disabled inputs.
- **The check's fixed parameters are read from configuration, not from a projection.** The read scope the page states is the shipped profile's `pubmedMaxArticles`; a deployment that changes that bound changes the tool's reading, and this page's copy has to be updated with it. The panel is given no projection value for deployment configuration, so it cannot read the bound at runtime.
- **Artifacts are not contributed.** The section renders a stated empty state; no artifact producer is wired.
- **The scheme-answer request bound is a copy of the adapter's ceiling.** `QA_REQUEST_LIMIT` is pinned to `CONFIG_CEILINGS.maxTextChars`, and a spec fails when the two diverge, but the panel is not synced to a deployment: a deployment that configures the adapter below 30,000 still rejects the call at the Host, and this panel cannot read that bound because the projection carries readings and not configuration. The page therefore states its own bound as the copy it is rather than promising to match every deployment.
- **The scheme-answer page presents the latest call alone.** The `taoluQa` projection folds one latest run, so earlier calls of a Session — including ones a settled later call superseded — are not reachable from this page. A history view would need a projection field for it.
- **Scheme-answer drafts are not kept across pages.** The two fields live in this panel's local state, so switching tabs or closing the page discards them; the input area says so. Retaining a draft across pages or Sessions would need a store this increment deliberately does not add.
- **Only the knowledge audit carries a revision.** The answer, triage, and phenotype records publish none, so the page states the revision where the reading has one and says nothing where it does not.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>

**Runtime invariant:** No companion is published. The three tab types, the footer entry, the brand occupants, the dictionaries, the palette layer, and the tool rows are registrations whose lifetimes are their registry's effects, and all three page bodies are pure functions of props the framework supplies.
