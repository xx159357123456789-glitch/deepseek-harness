# Agent Note: The template picker gains a live structure preview column

Status: implemented

English | [中文](2026-10-08-scheme-picker-structure-preview.zh.md)

## Problem

The pick-the-template step of [2026-10-08-scheme-design-guided-template-flow](2026-10-08-scheme-design-guided-template-flow.md) drew the matching templates as a single column of priced cards: title, tier, price, budget badge, pending-marker count. Asked to choose between 46 archived templates, the owner ruled that a card's summary line is not enough to commit on — clicking a template should immediately show, to the right of the list, what that template actually asks for, before the reader presses 用这份模板.

## Decision

The picker dialog becomes two columns. The left keeps the scrollable card list unchanged; the right previews the current candidate card's structure, re-rendering on every click. Until a card is picked, the column carries one empty-state hint. Confirm and 返回修改需求 behave exactly as before — the candidate gate on the confirm verb is untouched.

### The preview restates the manifest, nothing else

Every fact in the column is already carried by the manifest entry and its `scheme-catalog.ts` facets: the identity block (display title, tier label, derived price, the express-delivery tag, the pending count, and the same `budgetBadge` the card wears, warn tone included), then the three marker groups — `{{ }}` variables, author-bracket markers, AI-pass markers — as read-only name lists with each group's empty-state line when the template carries none, and the AI group followed by its one-line not-connected explanation. A weaker metadata block closes the column: relative path, file size, content digest. No input control of any kind lives in the column; previewing is looking, not filling. The page's standing invariants are unchanged: zero `fetch`, no form, no submission.

### What the preview deliberately is not

The preview is a *structure* preview over the manifest — markers, prices, and file facts — not a rendering of the template's `.docx` body. A body preview would need the archive's document bytes in the browser, a data channel this package does not have; the owner explicitly deferred that to a follow-up increment. This is the scope the shipped copy states: the AI group says names only, and the metadata block is what proves which file the entry stands for.

### Widening the dialog without touching ui-primitives

The `Modal` primitive already accepts `className` on its dialog card, so the wide two-column layout is the package's own `pickerDialog` class (`width: min(820px, 100%)`) layered over the primitive's default 380px — no change to `ui-primitives` was needed. One typing note: `noUncheckedIndexedAccess` types a CSS-module class lookup as `string | undefined`, and `exactOptionalPropertyTypes` refuses that at `className?: string`, so the call site coalesces to `''`.

## Alternatives considered

**Expand the preview in place under the clicked card.** Rejected by the owner's own words: the preview belongs to the right of the list. An accordion would also push the cards below it down on every pick, breaking the scanning rhythm of a 23-row list.

**Fetch the `.docx` body for a true document preview.** Out of scope by the owner's ruling (structure first, body later) and by the stop condition of the task: it would require a data channel and a document renderer neither this package nor the archive build carries.

## Consequences

The `scheme.*` dictionaries gain `scheme.preview.aria`, `scheme.preview.empty`, `scheme.preview.meta`, and the AI group's `scheme.ai.title` / `scheme.ai.detail` (the fill view folds the AI group behind a summary line, so it never needed a standalone title before); every other label the column states is a reused key, which is what keeps the preview and the card it mirrors from drifting apart. The card list loses its own `50vh` cap — the two columns share one `60vh` row.

## Testing

`tests/scheme-workspace.client.spec.tsx` gains a preview describe: the empty hint with the confirm verb held; the picked card's identity, budget badge, and every marker name of all three groups asserted item by item against the same `matchSchemeEntries` derivation the page runs; the pick-a-second-card switch, told apart by relative path because the 肿瘤 cards share one display title; the empty-group lines of a markerless template; and the Chinese dictionary's empty hint and express-delivery preview. The carried-over cases — manifest consistency, zero `fetch`, no form, the bilingual full walk — are unchanged, and the package's `src` files keep the 100% v8 gate.
