---
description: "Generates a scheme draft docx from one manifest-declared template by filling its slots with caller values and AI materials under a four-gate self-check, for deployments composing or configuring the taolu_scheme_generate tool."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-scheme-generate

English | [中文](README.zh.md)

## Summary

This package performs one bounded operation: fill one manifest template's declared slots with the caller's human-supplied values and AI materials, prove the produced document through four self-check gates, and write the draft docx to the configured output directory. The fill is run-aware — markers Word split across `<w:t>` runs are matched on concatenated paragraph text and rewritten in place — and the manifest's SHA-256 is re-verified against the template bytes on every call. Missing slots carry the canonical pending placeholder 「待定——需人工补充」 and mark the draft 「含待定项」; the engine never invents a value to pass a gate. Pricing, timeline, and commitment text comes verbatim from the template and nowhere else, and the draft is an internal review artifact that is never sent anywhere.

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

Mount the plugin where a session should generate scheme drafts from the template corpus. Every field is required, so a deployment states its own paths and bound rather than inheriting hidden ones, and activation fails loudly when any asset is unusable.

### Composition

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-scheme-generate'
  config:
    templatesDir: /srv/taolu/assets/scheme/templates
    manifestPath: /srv/taolu/assets/scheme/manifest.json
    outputDir: /srv/taolu/output/scheme-drafts
    maxValueChars: 8192
```

### Configuration

| Field | Required | Meaning |
|---|---|---|
| `templatesDir` | yes | Directory holding the template docx files at their manifest relative paths, read in place and never copied. No default exists; a missing directory fails at activation |
| `manifestPath` | yes | The template manifest: per template its id, relative path, file name, SHA-256, byte size, and the three slot inventories (curly variables, user markers, AI markers) |
| `outputDir` | yes | Directory the generated drafts are written to; must exist at activation |
| `maxValueChars` | yes | Character bound on one injected value; activation rejects a value above the protocol ceiling of 8192 |

Activation loads the manifest and checks every template file's existence and byte size; the per-call read then proves the template bytes' SHA-256 before the fill consumes them.

### Inputs and the slot contract

The model calls `taolu_scheme_generate` with a `templateId` from the manifest, a `values` map (keys: curly variable names such as `研究对象`, or user-marker literals such as `[数据集]`), and an `aiMaterials` map (keys: AI-marker literals such as `[英文名]`). Slot names are closed under the template's manifest entry — an extra key is rejected as `INVALID_INPUT`. A slot left unfilled, filled blank, or filled with the placeholder text itself carries 「待定——需人工补充」 and is listed in the self-check report. Injected values are XML-escaped (`&` `<` `>`), a newline becomes a run-internal `<w:br/>`, and a value may not contain a curly pair or one of the template's declared markers.

### Outcomes

| Status | Meaning |
|---|---|
| `generated` | Every slot carries a real value; all four self-check gates are green; the draft is written |
| `generated_with_pending` | At least one slot carries the pending placeholder; the gates are green, the draft is written, and the result names the pending slots |

### Failures and recovery

Every failure carries a stable code: `INVALID_INPUT` (blank or over-long template id, an out-of-closure slot key, a non-string or over-bound value, a value carrying a curly pair or a declared marker), `TEMPLATE_UNKNOWN` (the id is not in the manifest), `TEMPLATE_MISSING` (a configured path or template file is absent), `TEMPLATE_INTEGRITY` (the bytes drifted from the manifest's SHA-256 or byte size), `MANIFEST_INVALID` (the manifest cannot be read, parsed, or fails its semantic invariants), `SELF_CHECK_FAILED` (a gate is red — nothing is written), or `OUTPUT_UNWRITABLE` (the draft write failed). A template replaced after activation fails its integrity proof on the next call rather than silently filling drifted bytes.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the fill and the self-check work; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

The package is the engine row of the scheme-generation link: the page composes a request, the model supplies the slot values from its research context, and this tool is the single place that touches the document. The fill algorithm is ported from `scripts/template-standardize.ts` (validated on the shipped corpus, where 110 markers are split across runs); the script is not a package and cannot be imported across the boundary, so the algorithm lives here as a package module.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, activation inspection, tool and projection registration |
| [`src/engine.ts`](src/engine.ts) | Value escaping and newline conversion, the run-aware paragraph replace, marker scanning, JSZip read/repack |
| [`src/templates.ts`](src/templates.ts) | Manifest shape and semantic validation, activation inspection, the per-call SHA-256-verified read |
| [`src/generate.ts`](src/generate.ts) | The fill orchestration and the four self-check gates |
| [`src/result.ts`](src/result.ts) | The per-status conclusion, the pending declaration, the comment-scope declaration |
| [`src/tool.ts`](src/tool.ts) | Tool schema, the slot discipline at the model-JSON boundary, the draft write, presentation |
| [`src/projection.ts`](src/projection.ts) | The `taoluScheme` Session projection unit a client reads |
| [`src/wire.ts`](src/wire.ts) | Protocol bounds, the manifest/result/report validation schemas, and the projection schemas |
| [`src/config.ts`](src/config.ts) | The required-fields config schema and its ceiling check |

### The four self-check gates

1. **structure** — the repacked docx re-opens, its `document.xml` round-trips byte-exact, the non-empty paragraph count is preserved, and `<w:t>` tags stay balanced.
2. **zero_residue** — the body text carries no surviving declared marker and no `{{`/`}}` sequence. Bracket text inside injected values (a PubMed field qualifier such as `[MeSH Terms]`) is legitimate content and stays out of scope; declared markers cannot hide inside values because the input validation rejects them.
3. **slot_closure** — the applied set is exactly the manifest entry's declared set, and no provided key escaped it.
4. **count_alignment** — each declared marker occurred at least once in the original and was replaced exactly that many times, and the original's generic marker tokens are exactly the declared markers, so a template carrying an undeclared marker — or a manifest naming an absent slot — fails here.

Residue scope is the body (`word/document.xml`) only: marker tokens in `word/comments.xml` are listed in the report's `commentsResidue`, never silently filled or silently dropped.

### The pending policy

A slot whose value is absent, blank, or the canonical placeholder itself is filled with 「待定——需人工补充」, recorded in the report's `slots` with `pending: true`, and listed in `pendingSlots`; the result status becomes `generated_with_pending` and the conclusion and limitations name the slots. The engine has no code path that fabricates a value.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package contract is not enough.

- [Tool registry](../../core/tools/README.md) — the execution pipeline that turns a thrown failure into a durable error identity.
- [MR catalog tool](../tool-mr/README.md) — the sibling package whose config, projection, and Loader-composition patterns this package follows.
- [Packages map](../../README.md) — the group layout this package belongs to.

-----

<a id="model-experience"></a>
## Model Experience

### The taolu_scheme_generate tool

#### What the model sees

The model sees one `taolu_scheme_generate` schema with a required `templateId` string and two open object maps — no path, output-name, or formatting field exists to fill. Its description states the slot closure (extra keys are rejected), the pending placeholder policy (the engine never fabricates), the four self-check gates, and the boundary that pricing and commitment text comes from the template verbatim and the draft is an internal review artifact that is never sent. The result text states the conclusion (including 「含待定项」 when pending slots exist), the draft path with its byte size and template SHA-256, the per-slot fill counts, the gate summary, and the limitations; the same facts travel as validated `meta`, which is the record the scheme page folds through the `taoluScheme` projection key. A `generated_with_pending` settlement keeps its own presented status rather than reading as a failure.

#### Token effect

The schema adds one required and two optional properties. A result's length follows the template's slot count (bounded by the manifest's per-template slot ceiling) and the fixed per-field retention bounds, not the template's byte size, and carries no document text.

#### KV Cache effect

Prefix-stable: the tool registers no system-prompt section, so enabling it does not change the prompt text relative to a composition that omits it. Only mounting or unmounting the plugin changes the tool catalog.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what the result describes and when the package is absent.

- **The draft is an internal review artifact** — pricing, timeline, and commitment text is the template's verbatim wording; the tool neither generates nor modifies it, never sends the draft anywhere, and every result's first limitation says so.
- **Pending slots are placeholders, not content** — a `generated_with_pending` draft marks its unfinished slots for manual completion; the engine never fabricates a value (a PMID, a dataset accession, or anything else) to pass the zero-residue gate.
- **Residue checks cover the body only** — markers in `word/comments.xml` are reported in `commentsResidue` and the limitations, never filled; one shipped template (`转录组/肿瘤/肿瘤10+方案`) carries such comment markers.
- **Bracket text in values narrows the residue proof** — because a legitimate value may contain `[MeSH Terms]`-style qualifiers, the zero-residue gate proves absence of the declared markers and of curly pairs, not of every bracket-shaped string; the manifest's pre-fill alignment check is what catches an undeclared template marker.
- **The manifest is re-read per call** — a manifest swapped mid-session takes effect on the next call; the byte-size activation check and the per-call SHA-256 proof pin the template bytes to it.
- **Mounted only where its services are composed** — without `tools`, `sessionProjections` (and the `systemPrompt` service `dsh-tools` injects) the fiber stays pending and neither the tool nor the key exists.
- **Missing or drifted assets fail loudly** — activation refuses the composition on a missing path or a byte-size drift; nothing silently degrades to a partial corpus.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

`tests/real-templates.spec.ts` reads the repository's real template corpus in place (assets root from `TAOLU_SCHEME_ASSETS_DIR`, defaulting to `assets/scheme`): it pins the breast-cancer fill of `14DAY/14天文献计量学1档2.8w` (including its template SHA-256) and sweeps all 46 templates with the pending placeholder, proving the run-aware fill against the corpus's 110 run-split markers and the comment-marker reporting of `转录组/肿瘤/肿瘤10+方案`; on a machine without the assets it skips itself. The unit specs run everywhere against fixture documents written through `tests/fixtures/docx-writer.ts`, where a paragraph is an array of run texts so a spec splits a marker across runs exactly the way Word does.

</details>

**Runtime invariant:** No companion is published. The run-aware fill, the slot closure, the pending policy, and the four gates are asserted by this package's specs, and the tool registry's schema validation owns the output check at every execution.
