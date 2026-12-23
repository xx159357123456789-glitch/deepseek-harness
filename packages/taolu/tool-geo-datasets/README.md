---
description: "Which datasets in the deployment's GEO index match a disease term plus species, tissue, sequencing type, tumour type, clinical, and prognosis conditions, for deployments composing or configuring the taolu_geo_dataset_search tool."
kind: "package-reference"
---

# @deepseek-ai/dsh-tool-geo-datasets

English | [中文](README.zh.md)

## Summary

This package answers one bounded question: which datasets in the deployment's GEO index match a disease term together with species, tissue, sequencing type, sequencing technology, tumour type, clinical, and prognosis conditions. The model calls `taolu_geo_dataset_search` with one to eight disease terms and optional filters; the result carries the matched dataset list, the matched total counted in GSEs, three separate truncation disclosures, a per-term count report, and the index's path, bytes, mtime, SHA-256 and records read. Every result says the index is a dated snapshot rather than all of GEO. A deployment may also configure a curated library: hits are taken from it first, then merged with the index and deduplicated by GSE, and the result envelope discloses both sources' identities.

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

Mount the plugin where a session should find datasets before a scheme is planned. Every bound is required, so a deployment states its own limits rather than inheriting hidden ones, and the configured index location must be a non-blank path.

### Composition

```yaml
- name: '@deepseek-ai/dsh-session'
- name: '@deepseek-ai/dsh-session-projection'
- name: '@deepseek-ai/dsh-system-prompt'
- name: '@deepseek-ai/dsh-tools'
- name: '@deepseek-ai/dsh-tool-geo-datasets'
  config:
    libraryPath: /srv/taolu/assets/GEO/geo-library.jsonl
    maxLibraryBytes: 201326592
    maxRecords: 200000
    maxTerms: 8
    maxTermChars: 64
    maxMatches: 50
    cacheTtlMs: 3600000
```

Activation reads no index content: it validates the configuration against the loaded schema, rejects a blank `libraryPath`, and checks every numeric bound against the package's `CONFIG_CEILINGS`, so a mistyped value cannot become an unbounded read or a payload the wire schema would reject. A deployment that cannot reach its index therefore fails on the first call with `SOURCE_MISSING` rather than at load.

### Configuration

| Field | Required | Meaning |
|---|---|---|
| `gatewayUrl` | no (default `''`) | Base URL of the taolu gateway; when non-blank every search runs remotely over HTTP and no local index is read, so every local field below is inert. Empty runs the local index |
| `gatewayRequestTimeoutMs` | no (default `60000`) | Budget of one remote gateway request, in milliseconds; checked only in remote mode |
| `libraryPath` | yes | The built JSONL index to read in place; a blank path is rejected at activation, and no default exists |
| `maxLibraryBytes` | yes | Byte bound checked against the file's stat before every read; the shipped index is 132,590,397 bytes, so a deployment's value must exceed that. Capped at 268,435,456 |
| `maxRecords` | yes | Data records read from the index; the shipped index holds 146,258. Capped at 250,000 |
| `maxTerms` | yes | Disease terms one request may carry; capped at 8 |
| `maxTermChars` | yes | Characters in one disease term; capped at 64 |
| `maxMatches` | yes | Datasets one result reports; the matched total and a truncation flag accompany a bounded list. Capped at 200 |
| `cacheTtlMs` | yes | Lifetime of the retained index, in milliseconds. Capped at 86,400,000 |
| `curatedPath` | no (default `''`) | Path of the curated-library JSONL; blank runs the search without a curated library, exactly as when this field is absent |
| `maxCuratedBytes` | yes while the curated library is configured | Byte bound checked against the curated file's stat before every read; inert while `curatedPath` is blank. Capped at 67,108,864 |

### Outcomes

| Status | Meaning |
|---|---|
| `matches` | The filtered sources held matching datasets; `totalMatched` counts the curated-library and index union in GSEs before the match bound, and the list reports the curated hits first, then the index hits (one accession appears once, with the curated entry winning it), each carrying disease, species, tissue, tumour type, sequencing technology, sequencing type, clinical and prognosis flags, its group text, three links, relevance, match level, and matched terms. While a curated library is configured, the envelope also carries `curatedSource`: the curated path, bytes, mtime, SHA-256, entries read, skipped lines, truncation flag, and the count of returned datasets it contributed. A result without a configured curated library does not carry the field |
| `no_match` | No dataset in the curated library or the index is registered under those disease terms; this is a statement about these two sources, never about GEO |

### Failures and recovery

Every failure carries a stable code: `SOURCE_MISSING` (the configured index or curated library does not exist or cannot be read — checked on every call; while a curated library is configured, a missing curated file fails the call with this code and is never answered around), `SOURCE_OVER_BOUND` (the index or the curated library grew past its own byte bound), `INVALID_LIBRARY` (a line of the index is not one readable dataset record), `INVALID_INPUT` (a request field is missing, blank, over its bound, or outside its vocabulary), `CANCELLED` (the caller aborted; a retry is a new call), or `GATEWAY_ERROR` (a remote-mode gateway request returned a non-200 answer, failed on the network, or carried an unreadable payload). A curated line that is not JSON, does not carry a strictly `true` `verified` flag, names no accession or disease, or joins a disease text wider than the record bound does not fail the call: it is skipped and counted in `curatedSource.skippedLines`, never silently answered from fewer entries. The three truncation disclosures stay separate, because folding them together would make a bounded answer read as a bounded source: `matchTruncated` says the ranked set held more datasets than `maxMatches`, `sourceTruncated` says the index itself held more records than `maxRecords`, and `recordsTruncated` counts the returned datasets whose group text the build cut; the curated library's own read truncation is reported in `curatedSource.sourceTruncated`.

### How the index is built

`scripts/build-geo-library.ts` in the repository root converts the deployment's curated workbook into one JSONL file, one record per dataset:

```sh
node --stack-size=4000 --import tsx/esm scripts/build-geo-library.ts <source-workbook> <target-jsonl>
```

The stack size is pinned because the workbook reader overflows Node's default stack on this workbook: measured one `RangeError` in eight runs without the flag. The script is run from a checkout and is not part of the published `files` list, so a deployment builds its index once and ships the artifact, not the workbook. The build merges the workbook's rows by GSE, drops the rows its own blacklist column marks, normalizes species and sequencing types, and extracts the disease terms; the search-time term index is then built from `diseaseKeywords`, the group-derived `terms`, and the `疾病` text itself, because `terms` is populated on only about a quarter of the records while `diseaseKeywords` is populated on every one.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains how the tool reads, filters, and ranks; the observable behavior is fully covered in [Use this package](#use-this-package).

### Design concept

The package is the search slice of the research workbench's GEO module: dataset lookup only. Sample-structure verification stays in `tool-geo`, which reads NCBI series-matrix metadata for one GSE, and every result's conclusion tells the model to call it before treating a dataset as suited to a scheme.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Plugin entry: `Config`, activation checks, the index cache on the plugin fiber, tool and projection registration |
| [`src/config.ts`](src/config.ts) | The required-fields config schema and its single-rule-table ceiling check |
| [`src/library.ts`](src/library.ts) | One-descriptor reads, SHA-256 stamps, line validation, the retained-index cache |
| [`src/curated.ts`](src/curated.ts) | The curated gate and projection, one-descriptor reads, the retained curated-library cache |
| [`src/match.ts`](src/match.ts) | The term index, taxonomy expansion, the filters, the ported relevance rule, and the curated-first merge |
| [`src/build.ts`](src/build.ts) | The pure workbook-to-records build the CLI drives |
| [`src/result.ts`](src/result.ts) | The result envelope, its model-facing text, and the three truncation disclosures |
| [`src/tool.ts`](src/tool.ts) | Tool schema, run outcome, presentation |
| [`src/projection.ts`](src/projection.ts) | The `taoluGeoDatasets` Session projection unit a client reads |
| [`src/wire.ts`](src/wire.ts) | Protocol bounds, the config ceilings, and the result validation schema |

### Reading and caching

The index is read and parsed once per process and memoized on the plugin fiber — the cache instance the plugin activation creates, because registrations are effects and a module-level cache would outlive the fiber that owns it. The entry is keyed by path, size, and modification time, and expires after `cacheTtlMs`. One entry is retained, and an index whose accounted text exceeds the retained-byte ceiling is answered from but not retained, so a drifted library cannot pin memory past that bound. Every call re-stats the file first: a source removed after activation reports `SOURCE_MISSING`, and a source replaced after activation is re-read instead of answered from the stale index. A cold cache read by concurrent calls may build the index more than once; the retained entry then serves every later call. The curated library has a second, same-shaped cache instance with the same key, lifetime, and eviction rules, independent of the index cache.

### Filters and ranking

- A request term is expanded through `dsh-taolu-disease-taxonomy`'s synonym lookup, and each candidate's relevance is computed from the taxonomy's match level against the record's own `疾病` text. Matching is exact on index terms; no prefix or suffix fallback exists.
- `species` and `seqType` are membership tests over the record's own arrays, so a `转录组` filter never matches a record whose only segment is `单细胞转录组`; `tissueKeyword` is the one case-insensitive substring test, and `seqTech` and `tumorType` compare the record's complete value. The filters apply equally to the records a curated line projects into.
- Filters are applied before scoring, and a term that covers more datasets library-wide than the coverage limit is counted as reaching none instead of scored, because a term covering nearly everything discriminates nothing. A curated line enters the library as a record shaped like an index record, with its `diseases` list as the term-index source, so a curated hit and an index hit follow the same relevance rule; the merge leads with the curated entries and lets the curated entry win a shared GSE.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package contract is not enough.

- [GEO sample-structure feasibility](../tool-geo/README.md) — the tool that verifies one GSE's sample structure from NCBI series-matrix metadata.
- [Disease taxonomy](../disease-taxonomy/README.md) — the synonym lookup and match-level library this tool expands terms through.
- [Tool registry](../../core/tools/README.md) — the execution pipeline that turns a thrown failure into a durable error identity.

-----

<a id="model-experience"></a>
## Model Experience

### The taolu_geo_dataset_search tool

#### What the model sees

The model sees one `taolu_geo_dataset_search` schema: a required `diseaseTerms` array, and optional `species`, `tissueKeyword`, `seqType`, `seqTech`, `tumorType`, `hasClinical`, and `hasPrognosis` fields — no path, URL, or source-file field exists to fill. The rendered text carries the conclusion, the index path with its bytes, SHA-256 and records read, the matched total and returned count, each truncation disclosure that fired, the per-term count report, and every returned dataset with its group text and links; while a curated library is configured, the rendered text carries one further line after the index line with the curated library's identity and counts (entries read, lines skipped, returned datasets it contributed), and no extra line otherwise. The same facts travel as validated `meta`, which is the record the GEO page's research mode folds through the `taoluGeoDatasets` projection key. A `no_match` settlement keeps its own presented status rather than reading as a failure. These three texts are pinned verbatim:

##### Tool description

```markdown
调研 GEO 公开数据集：按疾病词条与物种、组织、测序类型、临床信息、预后信息等条件检索部署的 GEO 数据集索引，返回可支撑方案设计的数据集清单。
```

##### The matches conclusion

```markdown
结果来自部署整理的 GEO 数据集索引快照，不是 GEO 全量、也不实时；样本数与分组文本是整理表登记内容，未经 NCBI 核验；核验某个 GSE 的样本结构请调用 taolu_geo_feasibility。
```

##### The no_match conclusion

```markdown
该索引中没有数据集登记了这些疾病词条；这只是这份索引的情况，不代表 GEO 上没有相关数据集。
```

#### Token effect

The schema adds eight properties beside the required term array. A result's length follows the configured `maxMatches`, `maxTerms`, and the fixed per-field retention bounds, not the index's 146,258 records, and a `no_match` result carries no dataset text at all.

#### KV Cache effect

Prefix-stable: the tool registers no system-prompt section, so enabling it does not change the prompt text relative to a composition that omits it. Only mounting or unmounting the plugin changes the tool catalog.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define what the result describes and when the package is absent.

- **No sample count and no `minSamples` filter** — the workbook carries no such column, and the counts exist only inside the free-form group text. `taolu_geo_feasibility` reads the real sample structure for one GSE from NCBI.
- **The index is a dated snapshot (2026-05-07), not all of GEO and not live** — a dataset published or re-annotated after that date is absent, and every result's conclusion says so.
- **The blacklist reproduced is the workbook's own column only** — the two runtime filters the previous toolchain applied are not part of the build, so a dataset excluded there can still be returned here.
- **Matching is exact on index terms plus taxonomy synonym expansion, with no prefix or suffix fallback** — the original index lookup had one, and adding it is deferred pending evidence that recall is insufficient.
- **A curated entry's tumour, clinical, and prognosis flags are always unregistered** — the curated delivery contract carries none of these three columns, and the projection stores the empty value and `false`; verifying one curated dataset's real sample structure still belongs to `taolu_geo_feasibility`.
- **No recorded-session snapshot exists** — the harness replays only the `headless` profile, while this tool is mounted on the taolu profile; this gap is deferred, and the replacement evidence is the package's REAL composition test, the client and bundle suites, and a call against the real built artifact.
- **Mounted only where its services are composed** — without `tools` and `sessionProjections` (and the `systemPrompt` service `dsh-tools` injects) the fiber stays pending and neither the tool nor the projection key exists.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

`tests/loader-composition.spec.ts` boots a test-only `cordis.yml` through the vendored Loader against a fixture JSONL index, so registration, one real tool call, and disposal are covered against a real file. The index is not a committed artifact: a maintainer rebuilds it with the command above, and a deployment ships the JSONL rather than the workbook.

</details>

**Runtime invariant:** No companion is published. The bounded single-descriptor read, the key and eviction behavior of both the index and the curated-library caches, the filter semantics, the GSE deduplication of the curated-first merge, the skip-count disclosure of unreadable curated lines, the three separate truncation disclosures, and the build's merge rules are asserted by this package's specs, and the tool registry's schema validation owns the output check at every execution.
