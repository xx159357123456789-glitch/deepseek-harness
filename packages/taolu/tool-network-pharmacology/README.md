---
description: "Network-pharmacology pre-check over a deployment-configured, read-only asset directory read in place: name-level herb source hits with measured column facts, target evidence only from sources that carry a target column plus the CTD compound-target cache, and the limits of the reading."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-network-pharmacology

English | [中文](README.zh.md)

## Summary

This package answers one bounded question: does a herb or compound name appear in the deployment's configured network-pharmacology assets, and what target evidence can they supply. The model calls `taolu_network_pharmacology_feasibility` with one query string; the result separates the answers into a name level (the name appears in a source's rows) and a target level (only sources whose measured header row carries a target column, plus the CTD compound-target cache), and states its own limits. It never returns a feasibility verdict, an invented target, or a claim that an unmatched name does not exist.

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

Mount the plugin where a session should be able to pre-check a name against the configured asset directory. Every bound is required, so a deployment states its own limits rather than inheriting hidden ones.

### Composition

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-network-pharmacology'
  config:
    dataRoot: /srv/taolu/assets/网络药理学
    maxFileBytes: 8388608
    maxRows: 20000
    maxQueryChars: 200
    maxMatches: 50
    requestTimeoutMs: 30000
```

### Configuration

| Field | Required | Meaning |
|---|---|---|
| `dataRoot` | yes | Read-only asset directory read in place and never copied; an unusable path fails at activation |
| `maxFileBytes` | yes | Byte bound checked against the open descriptor before each file read |
| `maxRows` | yes | Row bound per source scan — worksheet rows including the header row, and cache entries; a source beyond the bound is cut and the cut is reported |
| `maxQueryChars` | yes | Character bound on one query string; the request contract is 1–200 characters |
| `maxMatches` | yes | Bound on matched rows retained per source; a source beyond the bound is cut and the cut is reported |
| `requestTimeoutMs` | yes | Cooperative timeout budget of one call, enforced through the call's cancellation signal |

Activation also checks each bound against the ceiling its own reader enforces, so a configuration cannot produce a read its own validation would reject.

### The two evidence levels

| Level | What it states | Where it comes from |
|---|---|---|
| `nameLevel` | The normalized query appears in a source's rows — no more | The four herb name workbooks (TCMSP, HERB, SymMap, BATMAN-TCM) |
| `targetLevel.sources` | Distinct target values from matched rows | Only a source whose measured header row carries a target column; a source without one is never listed here and never degraded into "no targets" |
| `targetLevel.ctd` | The compound's gene symbols | The `cache/compound_cache.json` index the deployment derived from `CTD-Drug-Target.csv` |

Every result carries `limitations` (never empty), the consulted files with their SHA-256 and modification time, and the read time. A name-level hit carries no target claim: the two levels are separate fields, and the result text presents them separately.

### Failures and recovery

A source failure carries exactly one mutually exclusive state: `SOURCE_MISSING` (the configured directory or one required file does not exist), `READ_ERROR` (an I/O failure or a file over `maxFileBytes`; the read may be retried), or `PARSE_ERROR` (the bytes were read but the content cannot serve this contract). An error is thrown and settles as the registry's error identity — it is never a successful-but-empty result. A request that is empty, over `maxQueryChars`, or a non-string fails with `INVALID_INPUT`. A cancelled call aborts; a retry is a new call.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the tool reads and decides; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

The package holds the Service Definition, Provider, and Consumer roles of one capability, because one deployment-configured directory and one tool that pre-checks names against it evolve together. The business core (`sources.ts`, `result.ts`) knows the asset contracts and the boundary prose; the format work (`reader.ts`) knows containers and bounds; the tool body only validates the request and maps failures.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, activation checks, tool registration |
| [`src/reader.ts`](src/reader.ts) | Bounded in-place reads: byte-bounded descriptors, the OOXML container, the shared-string and worksheet parts, the cache structure |
| [`src/sources.ts`](src/sources.ts) | The five source declarations, normalization and matching, the two-level evidence, the tri-state source failures |
| [`src/result.ts`](src/result.ts) | The canonical envelope and the limitations assembly |
| [`src/presentation.ts`](src/presentation.ts) | The model-facing text and the client cards |
| [`src/projection.ts`](src/projection.ts) | The `taoluNetworkPharmacology` Session projection unit a client reads |
| [`src/tool.ts`](src/tool.ts) | Tool schema, request check, failure mapping |
| [`src/wire.ts`](src/wire.ts) | Protocol bounds, ceilings, the declared output schema, metadata validation, and the projection schemas |
| [`src/config.ts`](src/config.ts) | The required-field config schema and its ceiling checks |
| [`src/types.ts`](src/types.ts) | The result vocabulary shared with client readers |

### The data reality this tool measures

The four configured herb workbooks are name lists. Measured header rows of the current assets: TCMSP `herb_cn_name`/`herb_pinyin`; SymMap `Herb_id`/`Chinese_name`/`Pinyin_name`; HERB `Herb_id`/`Herb_pinyin_name`/`Herb_cn_name`/`Herb_alias_name`/`Herb_en_name`/`Herb_latin_name`; BATMAN `Pinyin.Name`/`Chinese.Name`/`English.Name`/`Latin.Name`/`Ingredients`. No configured workbook carries a target column; only BATMAN carries an ingredient column. Column facts are measured from each file's header row on every run — a declared candidate label is not a column fact — so a future asset that adds a target column enters the target level without a code change.

The only target data in the configured assets is `CTD-Drug-Target.csv` and the `cache/compound_cache.json` index derived from it (a Chinese chemical name, its English name, and its CTD gene symbols). This version reads the cache, not the CSV; the cache is bounded, fast, and carries the same gene symbols.

### Reading and matching rules

- Matching is exact after normalization (NFKC, lowercase, whitespace/underscore/hyphen removal) over whole tokens split on `;；|、,，/` in any cell of a data row; the header row is where column facts are measured, never a match target. A partial or substring name never inherits a row.
- The container is unpacked with `node:zlib` under per-part protocol bounds; cells resolve through the shared-string table or their own inline/raw value, keep their stored text, and get no date coercion. The constraint set for this package forbids new dependencies, so this unpacking is owned code where its sibling tools use the `read-excel-file` package.
- Cancellation is honored between files and across row batches; the timeout budget is the registry's cooperative deadline.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package contract is not enough.

- [Tool registry](../../core/tools/README.md) — the execution pipeline that turns a thrown failure into a durable error identity.
- [GBD feasibility tool](../tool-gbd/README.md) — the sibling tool whose workbook reader shape this package's bounds follow.
- [Packages map](../../README.md) — the group layout this package belongs to.

-----

<a id="model-experience"></a>
## Model Experience

### Tool surface

#### What the model sees

The model sees `taolu_network_pharmacology_feasibility`: one tool with a single required `query` string and no other parameter — no path, source selector, column name, or analysis field exists to fill. Its description states that the pre-check reads a deployment-owned asset directory in place, reports name-level hits with the ingredient and target column facts measured from each file, and returns target evidence only from sources that measurably carry a target column. Every result text carries the per-source name-level hits, the separately reported target level with its sample targets and CTD cache hit, the consulted files with their SHA-256 fingerprints, the reading limits and truncation facts, and the standing statements that a name-level hit is not target evidence and that a pre-check is not a feasibility verdict; the hit, evidence, and limitation facts travel as validated `meta` on the durable result, and that record is what the right column's network-pharmacology page folds through the `taoluNetworkPharmacology` projection key.

#### Token effect

The tool schema adds one property. A result's length follows the configured `maxMatches`, `maxRows`, and `maxFileBytes` bounds rather than the size of the asset directory, and an unmatched query returns no hit text at all.

#### KV Cache effect

Prefix-stable: the tool registers no system-prompt section, so enabling it does not change the prompt text relative to a composition that omits it. Only mounting or unmounting the plugin changes the tool catalog.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what the result describes and when the package is absent.

- **The configured herb workbooks carry no target column** — measured against the current assets, so a name-level hit on them never produces source target evidence; the only target data is the CTD cache for compound names, and the result says which it used.
- **A pre-check is not a verdict** — the result states inclusion and evidence facts only; it never concludes that a research direction is or is not feasible, and an unmatched name may still exist elsewhere.
- **The two evidence levels are never merged** — a name-level hit states only that the name appears in a source's rows, and target evidence exists only for sources whose measured header carries a target column plus the configured CTD cache; `src/projection.ts` folds those levels as the record keeps them apart.
- **This envelope carries no feasibility verdict** — a pre-check reports what the configured sources hold, never whether a network-pharmacology study is worth running.
- **Only the latest call is projected** — the `taoluNetworkPharmacology` key folds one `latest` run, so a page reads the most recent call and says nothing about an earlier one.
- **Mounted only where its services are composed** — without `tools` and `sessionProjections` the fiber stays pending and neither the tool nor the key exists.
- **Entrance mounting is registration-owned** — per REQ-W3-005 the four entry presets mount the same row, so every entry's sessions can call this tool; the rows live in the bundle's `presets/` compositions, not in this package.
- **One call re-reads the assets** — there is no cross-call cache; a call's cost is dominated by unpacking the BATMAN part set and hashing the consulted files (seconds at the current asset sizes). Raise `requestTimeoutMs` before raising `maxFileBytes`.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

- `tests/real-data.spec.ts` self-skips unless `TAOLU_NETPHARM_REAL_DATA_ROOT` names the asset directory; running it with the variable set prints one evidence record per query (matched sources, row counts, column facts, SHA-256) — that output is the real-data acceptance record.
- `tests/fixtures/xlsx-writer.ts` writes the workbook shapes the specs need (shared and inline cells, stored and deflated entries); it is test-only and does not try to be a spreadsheet library.
- The package's tsconfig references list exactly the projects its sources import (`vendor/cordis`, `vendor/schemastery`, `core/tools`, `util/values`); test-only packages need no reference.

</details>

**Runtime invariant:** No companion is published. The package's own invariants — a read bounded by the byte limit checked on the open descriptor, a target level built only from sources whose measured header carries a target column, three mutually exclusive source states that never take an empty-result shape, and a limitations list that is never empty — are asserted by this package's tests.
