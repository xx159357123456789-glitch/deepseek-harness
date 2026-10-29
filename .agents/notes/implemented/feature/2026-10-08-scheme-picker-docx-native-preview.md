# Agent Note: The picker preview renders the template's original `.docx`

Status: implemented

English | [中文](2026-10-08-scheme-picker-docx-native-preview.zh.md)

## Problem

[2026-10-08-scheme-picker-document-text-preview](2026-10-08-scheme-picker-document-text-preview.md) made the pick-the-template dialog's right column a plain-text reading of the candidate: one `<p>` per body paragraph, shipped inside the manifest as a `paragraphs` field. On acceptance the owner rejected the fidelity, not the interaction: the preview must be the document as Word draws it — heading styles, tables, and the roadmap images — not a text skeleton of it. Of the three routes priced for that requirement the owner picked the library route: docx-preview rendering the original `.docx`, with the documents served as static assets and fetched on demand.

## Decision

The right column now renders the candidate template's original `.docx` in place. Clicking a card GETs the entry's `relativePath` under `/scheme-templates/` — each path segment percent-encoded, so the archive's Chinese directory names survive — and hands the bytes to docx-preview's `renderAsync`, which draws headings, tables, and images into a read-only scroll region under the card's title. The column carries its own loading and failure copy, and the failure state offers a retry that reruns the whole pass. A re-pick starts a new pass and a response that settles after its pass was superseded writes nothing, so a slow answer for card A never overwrites card B's render.

### The documents are static assets, not bundle bytes

`apps/web/vite.config.ts` gains a build plugin that copies `assets/scheme/templates` into `dist/scheme-templates` on `closeBundle`, wiping the destination first so it can never hold a template the archive dropped. The running GUI serves them with no further wiring: `frontend-static` reads the dist tree from disk per request, answers unknown extensions as octet-stream, and rejects traversal outside the dist root with 403. The 46 documents measure about 7.5 MB of images and XML, which is why they ride an on-demand fetch instead of the bundle; docx-preview itself (Apache-2.0) is a `devDependencies` browser input of this package and inlines into `lib/client.js`.

### The `paragraphs` field leaves the manifest

With the original document rendering in the column, the plain-text projection has no consumer — the repository's own rule is that a field ships only while a current owner needs it, and dead data in a generated manifest is a liability every reader pays to download. `scripts/gen-scheme-manifest.ts` therefore drops `paragraphs` from the entry and both projections again carry only the marker payload; `paragraphTexts` stays because marker extraction consumes it. The golden table and marker fingerprints in `gen-scheme-manifest.client.spec.ts` pass unchanged, proving the withdrawal touched no marker. This reverses the field decision of the text-preview note, which remains as the history of the plain-text round.

### The request boundary, restated

The page's invariant was "zero `fetch`"; it is now "GETs of the static `/scheme-templates/` documents, and nothing else": no POST, no business endpoint, no submission, and the generation verb stays disabled. The component spec's boundary case reads the fetch stub's call log and asserts exactly that shape.

## Alternatives considered

**Hand-rolled structured rendering (parse the OOXML, draw our own headings/tables/images).** Rejected on cost: it rebuilds a renderer the ecosystem already maintains, and every Word feature the templates grow into becomes our bug.

**mammoth (docx → HTML).** Rejected on fidelity: it converts to a clean HTML subset and drops exactly what the owner asked to see — the page layout, the drawn tables, and the images' placement.

**Keep the paragraphs and interleave extracted images.** The smallest alternative, and still a text skeleton: it cannot show heading styles or tables, so it fails the stated requirement.

## Consequences

The bundle grows by the renderer (docx-preview plus jszip, about 300 kB minified inside `lib/client.js`), and each preview costs one static GET per card pick. `THIRD_PARTY_NOTICES.md` gains the docx-preview row by mechanical regeneration. The text-preview note's remaining propositions — the two-column interaction and its testing posture — still stand; its plain-text decision and its "no runtime fetch" rationale are the parts this note supersedes.

## Testing

`tests/scheme-workspace.client.spec.tsx` mocks docx-preview at the module boundary — the stub records its arguments and plants a marker node — and stubs `fetch` so any non-`/scheme-templates/` request throws. The preview cases assert the wiring: the picked card's URL with its Chinese segments percent-encoded, the bytes and container handed to `renderAsync`, the loading copy while the fetch is in flight; a two-card race where the second card's answer lands first and the first card's late answer never renders; a 404 and a renderer rejection both reaching the failure copy with the retry rerunning the pass; no input control inside the preview; and the Chinese dictionary's walk. The boundary case keeps the fill-view walk and asserts every issued request is a `/scheme-templates/` GET with no method override. The catalog spec's synthetic entries drop `paragraphs`, and the manifest-consistency case compares the marker fields alone.
