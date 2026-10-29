# Agent Note: The scheme-draft engine fills manifest slots run-aware and gates the product before delivery

Status: implemented

English | [中文](2026-10-14-scheme-generate.zh.md)

## Problem

The scheme-design page could guide a user to one of the 46 manifest templates ([the guided template flow](2026-10-08-scheme-design-guided-template-flow.md)) but could not produce a draft: the third step of the business paradigm — AI standardizes a template, AI researches, AI generates the scheme — had no engine behind it. Filling a template is not text substitution. Word splits markers across `<w:t>` runs (110 of the corpus's 199 body markers are split, verified by scanning every shipped template), so a naive string replace silently misses them. And the values being injected come from a model: they can carry XML-special characters, newlines, over-long text, slot names outside the template's vocabulary, or — the business-critical failure — invented material (a PMID, a dataset accession) supplied only to make the document look complete. The plan review pinned the discipline: values are XML-escaped with newlines as `<w:br/>` and length-bounded (F1); undersupplied slots take an explicit pending placeholder and mark the draft 「含待定项」, never a fabrication (F2); residue checks cover the body only, with comment markers reported (F3); the page reads run state through a `taoluScheme` Session projection (F4).

## Decision

A new package, `@deepseek-ai/dsh-tool-scheme-generate` (`packages/taolu/tool-scheme-generate/`), registers one tool, `taolu_scheme_generate`, plus the `taoluScheme` projection, following the `tool-mr` package precedent (required-fields `Config`, activation-time asset inspection, outcome-to-stable-code failures, wire schemas with protocol bounds).

### The fill is run-aware, and the algorithm is a port

The replacement engine in `src/engine.ts` ports `replaceInParagraph`/`applyMapping`/`repackDocx` from `scripts/template-standardize.ts` ([the standardization engine note](2026-10-08-template-standardize-skill.md) owns that script). Scripts are not packages and cannot be imported across the boundary, so the validated algorithm lives here as a package module, byte-faithful in behavior: matches are located on the concatenated paragraph text and the covered spans are rewritten in place, the replacement riding the first covered run, so every character outside a slot stays byte-identical. What the port adds is the value discipline of F1: `escapeXmlText` (`&` `<` `>`) and `valueToRunXml`, which turns a newline into `</w:t><w:br/><w:t xml:space="preserve">` — sibling break elements inside the same run, valid OOXML that inherits the run's formatting.

### The manifest is the slot vocabulary, and it is validated data

`src/templates.ts` parses the manifest through a zod shape schema and then enforces the semantic invariants the fill relies on: unique ids, traversal-free paths, at least one slot per template, curly names without braces, bracket markers in exactly `[…]` form, collision-free values-side keys, and markers that never contain one another — the last one is what makes sequential marker replacement order-independent within a template. Activation loads the manifest and checks every template file's existence and byte size; the per-call read re-proves the SHA-256, so a template swapped after activation fails `TEMPLATE_INTEGRITY` instead of filling drifted bytes.

### Four gates, redesigned around this tool's contract

The script's six gates prove a mapping-only transformation; this tool intentionally changes content (slots) and tags (`<w:br/>`), so `src/generate.ts` evaluates four gates instead: **structure** (the repacked docx re-opens, `document.xml` round-trips byte-exact, paragraph count preserved, `w:t` tags balanced), **zero_residue** (no declared marker and no `{{`/`}}` survives in the body), **slot_closure** (the applied set and the provided keys are exactly the manifest entry's), and **count_alignment** (each declared marker occurred at least once and was replaced exactly that many times, and the original's generic marker tokens are exactly the declared markers). A red gate throws `SELF_CHECK_FAILED` and nothing is written. Per F3, `word/comments.xml` is out of scope for filling and residue; its surviving markers are listed in the report's `commentsResidue` and in the limitations — one shipped template (`转录组/肿瘤/肿瘤10+方案`) carries them, pinned by the corpus sweep.

### The pending policy is the honesty mechanism

A slot whose value is absent, blank, or the canonical placeholder 「待定——需人工补充」 itself is filled with that placeholder, recorded `pending: true` in the report, and listed in `pendingSlots`; the result status becomes `generated_with_pending` and the conclusion and limitations name the slots. The engine has no code path that fabricates a value. This is what makes the zero-residue gate safe to run on every call: the gate never has to be tempted.

### Zero residue is provable post-fill only because the corpus is pre-checked

A PubMed search string legitimately contains `[MeSH Terms]`, so a post-fill generic bracket scan would false-positive on real content. The design therefore splits the proof: pre-fill, the count-alignment gate requires the original's generic tokens (`{{…}}` and `[…]`) to be exactly the declared markers — true of all 46 shipped templates, verified by the corpus sweep — so template drift fails loudly; post-fill, the zero-residue gate requires the declared markers and all curly pairs to be gone, which values cannot smuggle past because the input validation rejects values containing a curly pair or any declared marker.

## Alternatives considered

- **Import the script's functions directly.** Rejected: `scripts/` is not a package and cannot cross the boundary; the port re-homes the validated algorithm with its behavior pinned by the corpus sweep.
- **Reject a call that leaves any slot unfilled.** Rejected per F2: the model fills what the research context supports, and the honest state of an undersupplied slot is a visible placeholder, not a hard stop — and never a fabricated value.
- **A generic post-fill bracket scan.** Rejected: it cannot coexist with legitimate bracket content in values (`[MeSH Terms]`, `[Title/Abstract]`); the pre-fill alignment plus declared-marker residue split is the exact proof.
- **Port the script's six gates (including G5 equivalence).** Given up: equivalence proves a mapping-only rewrite, while this tool's contract deliberately changes content and tags; the four gates assert this tool's actual obligations.
- **A Word-level docx library.** Rejected by the plan's stop conditions: JSZip is the only docx dependency, and the run-aware text surgery needs no more.

## Consequences

- The model can close the research-to-scheme relay: one call produces a draft docx whose provenance (template SHA-256), fill counts, pending slots, and gate verdicts travel as a validated envelope, and the `taoluScheme` projection hands the page the latest run's status (including 「含待定项」), artifact path, and self-check summary.
- Honesty is enforced where it is decided: out-of-vocabulary slot names and undisciplined values settle as `INVALID_INPUT` at the tool boundary, drifted assets fail as `TEMPLATE_INTEGRITY`, and a red gate writes nothing.
- The draft's business text (pricing, timelines, commitments) is the template's verbatim wording by construction — the tool neither generates nor modifies it — and the artifact is never sent anywhere; both facts are stated on every result.
- Mounting the tool in the four presets, the registration surface (paths, references, lockfile, catalogs), and the composition-assertion extension belong to the architect rows of `SCHEME-GEN-001`; the UI row (generation button, projection reading, result card) is [the UI note](2026-10-14-scheme-generate-ui.md)'s scope once it lands.
- Supersedes none: the package applies the `tool-mr` projection/config precedent and the [template-standardization algorithm](2026-10-08-template-standardize-skill.md) to the generation surface.

## Testing

The specs were written before the implementation and failed red on the absent modules (7 files, `Cannot find module '../src/…'`); after the implementation the package runs 76 specs green: the pure engine and its run-aware splits (`tests/engine.spec.ts`), the manifest and asset boundary (`tests/templates.spec.ts`), the fill orchestration with direct red-path drives of each gate (`tests/generate.spec.ts`), the registered tool through the real registry with its failure identities and presenters (`tests/tool.spec.ts`), the projection fold (`tests/projection.spec.ts`), and a real Loader boot including disposal (`tests/loader-composition.spec.ts`). `tests/real-templates.spec.ts` pins the breast-cancer fill of `14DAY/14天文献计量学1档2.8w` (template SHA-256 asserted) and sweeps all 46 templates with the pending placeholder, proving the run-aware fill against the corpus's 110 split markers and the comment-residue reporting of `转录组/肿瘤/肿瘤10+方案`. `tsc -b` on the package exits 0, oxlint on `src/` exits 0, and the package's `src/` holds per-file 100% statement/branch/function/line coverage, with three annotated `v8 ignore` sites where a defensive non-`Error` formatting branch is unreachable (Node fs and JSZip throw `Error` instances only). The type-aware lint of the package's tests awaits the architect's registration row (`tsconfig.base.json` paths / `tsconfig.host.json` references), the same mechanism every sibling package is registered through.
