---
description: "Searches three configured MR outcome catalogs (UKB, EBI GWAS Catalog, Finngen R12) for candidate outcome GWAS entries, for deployments composing or configuring the taolu_mr_catalog_search tool."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-mr

English | [中文](README.zh.md)

## Summary

This package answers one bounded question: which candidate outcome GWAS entries do the deployment's three configured catalogs list for a disease or phenotype keyword. The model calls `taolu_mr_catalog_search` with one optional English keyword, or without one to get the catalogs' count report; the result carries every match's accession, phenotype, population and sample size where the catalog holds them, the stored CC0 licensing status, and file/sheet/row provenance, plus each source file's SHA-256, modification time, and row count. It never runs an MR analysis, never validates instrumental variables, and never returns a causal estimate, and every result says so.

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

Mount the plugin where a session should search the configured MR outcome catalogs. Every bound is required, so a deployment states its own limits rather than inheriting hidden ones, and the three catalog files must exist and fit the byte bound at activation.

### Composition

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-mr'
  config:
    catalogDir: /srv/taolu/assets/MR
    maxFileBytes: 67108864
    maxRows: 250000
    maxQueryChars: 512
    maxMatches: 64
```

The directory must hold exactly the three catalog files this capability reads: `UKB.xlsx` (UK Biobank phenotype codes and descriptions), `EBI.xlsx` (GWAS Catalog summary-statistic entries), and `Finngen-R12.xlsx` (Finngen R12 phenotypes).

### Configuration

| Field | Required | Meaning |
|---|---|---|
| `catalogDir` | yes | Directory holding the three catalog workbooks, read in place and never copied. No default exists; a missing file fails at activation |
| `maxFileBytes` | yes | Byte bound checked against the open descriptor before each read; the shipped catalogs need at least 7,045,842 bytes |
| `maxRows` | yes | Data rows examined per catalog after the header; the shipped EBI export carries 96,245 rows |
| `maxQueryChars` | yes | Character bound on one query |
| `maxMatches` | yes | Matches one call reports; the total found and a truncation flag accompany a bounded list |

Activation also checks each numeric bound against the package's protocol ceiling, so a configuration cannot produce a payload its own validation would reject.

### Outcomes

| Status | Meaning |
|---|---|
| `matches` | The catalogs list matching candidate outcome GWAS entries; the result carries their provenance and the standing boundary statement |
| `no_match` | The catalogs' visible text fields contain no such substring; this is a statement about these catalogs, never about feasibility |
| `need_english_query` | The query carried CJK text; no scan ran, and the result asks for an English name while carrying the catalogs' own row counts so it cannot be read as "no data" |
| `catalog_summary` | No keyword was given; the result reports each catalog's row count and file provenance |

### Failures and recovery

Every failure carries a stable code: `SOURCE_MISSING` (a configured catalog does not exist or is not a file — checked at activation and again on every call), `SOURCE_OVER_BOUND` (a catalog grew past the byte bound), `INVALID_CATALOG` (the bytes are not a workbook, could not be read completely, or the first worksheet lacks a required column), `INVALID_INPUT` (the query exceeds `maxQueryChars`), or `CANCELLED` (the caller aborted; a retry is a new call). A source removed after activation fails the affected call rather than silently reading something else.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the tool reads and searches; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

The package is the minimum slice of the research-workbench MR module: the candidate-outcome catalog search only. Exposure-side lookup, instrument extraction, harmonicization, and effect estimation stay outside it, and the result text keeps that boundary visible on every call.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, activation checks, tool registration |
| [`src/catalog.ts`](src/catalog.ts) | Single-descriptor reads, SHA-256 stamps, header validation, row normalization |
| [`src/match.ts`](src/match.ts) | CJK detection, term normalization, the bounded scan |
| [`src/result.ts`](src/result.ts) | Per-status conclusions, the licensing declaration, the boundary statement |
| [`src/tool.ts`](src/tool.ts) | Tool schema, run outcome, model-facing text, presentation |
| [`src/projection.ts`](src/projection.ts) | The `taoluMr` Session projection unit a client reads |
| [`src/wire.ts`](src/wire.ts) | Protocol bounds, the result validation schema, and the projection schemas |
| [`src/config.ts`](src/config.ts) | The required-fields config schema and its ceiling check |

### Data model

Each catalog read opens the configured file once and makes every decision against that open descriptor: its stat supplies the version stamp, the SHA-256 is taken over the bytes actually read, and only the first worksheet is parsed. Retained rows carry their one-based worksheet row number, so a dropped placeholder row never renumbers the rows that remain.

### Reading and matching rules

- A row is normalized into an accession, a phenotype text, and — for EBI — an EFO trait, a raw discovery-ancestry text, and a sample size parsed only from that text's leading count; `null` means the catalog carries no such field, never an assumed value.
- Matching is a case-insensitive substring test over those text fields, in catalog and sheet order, and the matched field is reported.
- A query containing Han, Kana, or Hangul characters is never scanned: the catalogs are English-language sources, so the run returns `need_english_query` instead of an empty scan that could be misread as infeasibility.
- Each EBI row reports its `agreedToCc0` value as stored; when the column is absent from the export, every EBI row reports `unknown` and the result's licensing declaration says so explicitly.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package contract is not enough.

- [Tool registry](../../core/tools/README.md) — the execution pipeline that turns a thrown failure into a durable error identity.
- [Packages map](../../README.md) — the group layout this package belongs to.

-----

<a id="model-experience"></a>
## Model Experience

### The taolu_mr_catalog_search tool

#### What the model sees

The model sees one `taolu_mr_catalog_search` schema with a single optional `query` string — no path, URL, source-file, population-filter, or analysis field exists to fill. Its description states that the tool searches candidate outcome GWAS catalog entries, reports each file's SHA-256 and the search time, and never runs an MR analysis, validates no instrumental variables, or returns a causal estimate. The result text states the per-status conclusion, the per-source row counts with file provenance, every match's accession, phenotype, population, sample size, stored licensing status, and file/sheet/row provenance, and the limitations; the same facts travel as validated `meta`, which is the record the right column's MR page folds through the `taoluMr` projection key. A `no_match` and a `need_english_query` settlement each keep their own presented status rather than reading as a failure.

#### Token effect

The schema adds one optional property. A result's length follows the configured `maxMatches` bound and the fixed per-field retention bounds, not the catalogs' hundred-thousand rows, and a `catalog_summary`, a `no_match`, or a `need_english_query` result carries no match text at all.

#### KV Cache effect

Prefix-stable: the tool registers no system-prompt section, so enabling it does not change the prompt text relative to a composition that omits it. Only mounting or unmounting the plugin changes the tool catalog.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what the result describes and when the package is absent.

- **A catalog hit is not MR feasibility** — a hit states only that the catalog lists matching candidate outcome GWAS entries; instrument validity, exposure-outcome sample overlap, and causal claims are never established, and every result's first limitation says so.
- **The shipped EBI.xlsx export carries no `agreedToCc0` column** — every EBI entry reports `licenseStatus: "unknown"`, and the result names the missing column explicitly; the per-row CC0 counts of the full GWAS Catalog export belong to that export, not to this file.
- **The UKB and Finngen catalogs carry no population or sample-size column** — those fields are `null` on their rows instead of assumed from the catalogs' usual ancestry scope.
- **A CJK query is never scanned** — the run asks for an English name and carries the catalogs' row counts, so a language barrier can never be reported as an empty catalog.
- **Reads are bounded and say so** — a catalog declaring more rows than `maxRows` reads is marked `rowsTruncated`, and a match list beyond `maxMatches` reports its unbounded total.
- **Mounted only where its services are composed** — without `tools`, `sessionProjections` (and the `systemPrompt` service `dsh-tools` injects) the fiber stays pending and neither the tool nor the key exists.
- **A missing or oversized catalog fails loudly** — activation refuses the composition; nothing silently degrades to a partial catalog set.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

`tests/real-catalogs.spec.ts` reads the deployment's real catalogs in place (directory from `TAOLU_MR_CATALOG_DIR`, defaulting to this deployment's asset path) and pins their exact row counts, so a swapped export fails loudly; on a machine without the assets it skips itself. The unit specs run everywhere against fixture workbooks written through `tests/fixtures/xlsx-writer.ts`.

</details>

**Runtime invariant:** No companion is published. The bounded single-descriptor read, the header-drift rejection, the CJK no-scan rule, the licensing declaration, and the boundary statement are asserted by this package's specs, and the tool registry's schema validation owns the output check at every execution.
