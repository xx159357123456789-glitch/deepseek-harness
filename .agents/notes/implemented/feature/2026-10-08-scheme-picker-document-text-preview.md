# Agent Note: The picker preview shows the template's full document text

Status: implemented

English | [中文](2026-10-08-scheme-picker-document-text-preview.zh.md)

## Problem

[2026-10-08-scheme-picker-structure-preview](2026-10-08-scheme-picker-structure-preview.md) gave the pick-the-template dialog a right-hand column that restated the candidate card's structure: identity tags, the three marker groups, and file metadata. On acceptance the owner rejected exactly that content: what a reader needs before pressing 用这份模板 is the complete scheme the template writes — the `.docx` body itself — not a header about it. The two-column interaction itself was approved earlier and stays.

## Decision

The right column now renders the candidate template's full body text: the display title in the product serif, then one `<p>` per paragraph of the document, in document order, inside the same shared 60vh scroll row, read-only with no input control of any kind. The structure column — tags, the budget badge, the three marker lists, the metadata block, and its `PreviewMarkers` component — is removed, and its now-unreferenced dictionary keys (`scheme.preview.meta`, `scheme.ai.title`, `scheme.ai.detail`) leave both dictionaries; `budgetBadge` stays because the cards still wear it.

### The paragraphs ship in the manifest

`scripts/gen-scheme-manifest.ts` already extracted every paragraph's text — `paragraphTexts()` concatenates each `<w:p>`'s runs before marker matching — and discarded the result after `extractMarkers` consumed it. The entry now carries that output verbatim as `paragraphs: readonly string[]`, in document order, blank paragraphs kept; skipping blanks is the consumer's choice (`SchemeWorkspace` filters `trim() !== ''`), so the archive loses no fact. `extractMarkers` receives the same array it always did, and its logic is untouched: the golden marker fingerprint in `gen-scheme-manifest.client.spec.ts` and a `git diff` of `manifest.json` (marker lines change only by one added trailing comma where `paragraphs` follows an empty `aiMarkers`) prove the 46 marker payloads are byte-identical. Both projections — `assets/scheme/manifest.json` and the client data module — carry the field, so the page still costs one import and zero requests. The owner's explicit instruction this round authorizes the regeneration of the `assets/scheme` artifacts, superseding the earlier task's stop condition that froze them.

## Alternatives considered

**Keep the structure facts above the body text.** Rejected by the owner's wording: the column is for reading the scheme, and every header line competes with it; the card on the left already carries the tier, price, badge, and pending count.

**Fetch the `.docx` at runtime and render it in the browser.** This was the earlier deferral. It is now unnecessary for text: the paragraphs measure about 61k characters across all 46 templates, which the bundle absorbs within its size stop condition, and a runtime fetch would break the page's zero-`fetch` invariant for no fidelity the plain-text reading needs.

## Consequences

The generated data module grows by the full body text of the library; the shipped bundle stays under the 1.5× guard measured for this change. The earlier structure-preview note remains as the history of the two-column interaction; this note supersedes its preview-content decision, and the reader-facing promise flips from "what a template asks for" to "what the scheme says". The generator spec gains a corpus-wide guard against the extraction failure this field must never ship: markers present but body empty.

## Testing

`tests/scheme-workspace.client.spec.tsx` rewrites the preview describe around the body text: the empty hint with the confirm verb held; the picked card's paragraphs asserted verbatim against the same `matchSchemeEntries` derivation the page runs, with the column holding exactly one `<p>` per non-blank paragraph; the pick-a-second-card switch told apart by paragraphs only one body carries; blank-paragraph skipping and the absence of any input control on a synthetic template; and the Chinese dictionary's empty hint and body rendering. The manifest-consistency case now compares `paragraphs` too, and the carried-over boundaries — zero `fetch`, no form, the bilingual full walk — are unchanged. `scripts/gen-scheme-manifest.client.spec.ts` pins the paragraphs in both projections, the run-split marker text sitting whole inside its paragraph, and a synthetic-XML case for blank-paragraph preservation.
