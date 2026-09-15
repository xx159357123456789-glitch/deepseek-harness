---
description: "Bounded NHANES variable-dictionary substring lookup with measured field reporting for the taolu tools."
kind: "package-library"
---

# @deepseek-ai/dsh-tool-nhanes

English | [中文](README.zh.md)

## Summary

The NHANES variable dictionary as one bounded, deterministic question: which variable names does a substring match, and which fields does this dictionary actually carry. The package reads the deployment-configured `nhanes-variables.json` in place — the file is never copied into the repository — hashes the exact bytes it read, and measures the structure it reports: records, distinct variable names, modules, and the field list. Every result, matched or not, carries the measured `dictionaryFields` and the standing `limitations`, because the dictionary carries no survey cycle, no year, no dataset file name, and no CDC URL: a match count is never evidence that NHANES data for a topic exists, and the lookup fabricates none of the missing facts. The package registers nothing, holds no state, and reaches no network and no model.

## Table of Contents

- [Use this package](#use-this-package)
- [API](#api)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

It is a **library, not a service or plugin**: no `ctx`, registers nothing, holds no state, and re-reads the configured file on every lookup, so a replaced dictionary is read through its new version.

```ts
import { inspectNhanesDictionary, lookupNhanesVariables } from '@deepseek-ai/dsh-tool-nhanes'

const config = {
  dataPath: 'D:/data/nhanes-variables.json',
  maxFileBytes: 32_000_000,
  maxRecords: 20_000,
  maxQueryChars: 200,
  maxMatches: 5,
  maxFieldChars: 200,
} as const

const result = await lookupNhanesVariables('blood pressure', config)
result.matchCount        // matching records; never a data-availability claim
result.dictionaryFields  // the seven field names measured from the file
result.limitations       // what this result does not establish

await inspectNhanesDictionary(config)  // the structure alone: fields, counts, sha256, read time
```

A query is trimmed and matched as a case-insensitive substring of the variable-name field only; an empty or over-bound query is rejected with a stable error before the file is read.

<a id="api"></a>
## API

| Export | Role |
|---|---|
| `lookupNhanesVariables(query, config)` | The one bounded question: matches, the measured field list, the source identity, and the standing limitations. |
| `inspectNhanesDictionary(config)` | The measured structure alone: fields, record count, distinct variable names, module count, source identity. |
| `readNhanesDictionary(config)` | The structure plus the typed rows a lookup matches over. |
| `matchNhanesRows(rows, query, maxMatches, maxFieldChars)` | Deterministic substring matching over the variable-name field, with row bounding and truncation. |
| `validateNhanesQuery(query, config)` | The trimmed query, or the stable `INVALID_INPUT` rejection. |
| `assertNhanesConfig(config)` | Fails naming every configuration field that cannot produce a readable lookup. |
| `nhanesStandingLimitations(structure)` | The limitation lines the measured structure forces onto every result. |
| `buildNhanesLookup(query, structure, matchSet)` | The envelope assembly the lookup uses; exported for consumers that re-wrap it. |
| `TaoluNhanesConfig`, `TaoluNhanesLookup`, `TaoluNhanesMatch` | The configuration, the result envelope, and one bounded match row. |
| `TaoluNhanesDictionary`, `TaoluNhanesDictionaryRow`, `TaoluNhanesDictionaryStructure`, `TaoluNhanesDictionarySource` | The read dictionary, one typed record, the measured structure, and the source identity. |
| `TaoluNhanesMatchSet`, `TaoluNhanesLookupStatus`, `TaoluNhanesError`, `TaoluNhanesErrorCode` | The match set, the two statuses, and the stable error identity. |
| `TAOLU_NHANES_TOOL_NAME`, `TAOLU_NHANES_META_VERSION`, `NHANES_DICTIONARY_FIELDS` | The envelope identity and the seven confirmed field names. |

<a id="model-experience"></a>
## Model Experience

None, as the package only answers caller-supplied substring queries over a configured local dictionary and registers no prompt, tool schema, or session event; its consumers own every model-facing use of a result.

#### KV Cache effect

No direct invalidation; the consumers that put a lookup result into a request own any change to it.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **The dictionary carries no survey cycle, year, dataset file name, or CDC URL** — the seven measured fields (category, data module, variable name, English summary, Chinese and English descriptions, surveyed population) are all it has, so `matchCount` is a substring count inside this dictionary and is never evidence that NHANES data for a topic exists. Every result states this in `limitations`, and the lookup fabricates none of the missing facts. A cycle-level or dataset-level dictionary is a different data asset, not a field this one hides.
- **Matching is name-substring only** — the other six fields are not searched, a variable name is a column code rather than a clinical term, and a topic whose code does not contain the query yields no match.
- **Schema drift fails loud** — a dictionary whose records do not carry exactly the seven known field names is rejected with `INVALID_DICTIONARY`; adapting to a renamed or extended dictionary is a deliberate code change, never a silent remap.
- **The file is re-read and re-hashed on every lookup** — roughly a 6.4 MB read plus SHA-256 per call, tens of milliseconds, so a replaced dictionary is always read through its new version; a cache is deferred until a consumer needs it.
- **Result rows are bounded by design** — at most `maxMatches` rows and `maxFieldChars` characters per field travel in a result; `matchCount` still counts every matching record, and `matchesTruncated` states when rows were dropped.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

`tests/fixtures/dictionary.json` is a synthetic ten-record dictionary in the real seven-field schema; `tests/nhanes.spec.ts` owns the honesty envelope and the bounded rejections, and `tests/real-dictionary.spec.ts` pins the deployed dictionary's measured structure — 14,395 records, 12,667 distinct variable names, 450 modules, 7 fields, and the file's SHA-256 — and runs real queries when the configured file is present, self-skipping where it is absent. The Cordis tool registration and the entry assignment (presales suggested, pending user confirmation) are owned by the architecture workflow, not by this package.

</details>

**Runtime invariant:** No companion is published. The package owns no event stream or mutable runtime data; a lookup is a pure function of its configuration, the query, and the configured file, so the unit tests over the fixture and the deployed dictionary are the whole check.
