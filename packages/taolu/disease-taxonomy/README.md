---
description: "Disease name normalization for the taolu tools: family taxonomy, synonym lookup, disease identity, compound splitting, and match levels."
kind: "package-library"
---

# @deepseek-ai/dsh-taolu-disease-taxonomy

English | [中文](README.zh.md)

## Summary

One disease taxonomy and the pure lookups over it, shared by the taolu tools that each match, split, or rewrite disease names. The table names five families and twenty-one canonical diseases, each with the aliases that denote it, the distinct diseases it is confused with, and the diseases it must never be conflated with. Lookups resolve a caller's spelling to a canonical entry, compare two names for identity, split a compound description into individual names, and score how strongly a text mentions a target. The package registers nothing, reads no file, and reaches no network.

## Table of Contents

- [Use this package](#use-this-package)
- [API](#api)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

It is a **library, not a service or plugin**: no `ctx`, registers nothing, holds no state beyond the lookup tables derived from the table it is given.

Resolution ignores case and surrounding whitespace, so `RA` and `  ra  ` reach the same entry. A name the table does not know is returned unchanged rather than rejected, which lets a caller keep unmatched input on its own path.

```ts
import { computeMatchLevel, getSynonyms, isSameDisease, splitDiseaseNames } from '@deepseek-ai/dsh-taolu-disease-taxonomy'

isSameDisease('类风湿关节炎', 'RA')            // true
isSameDisease('类风湿关节炎', '骨关节炎')       // false: a sibling, not the same disease
splitDiseaseNames('类风湿关节炎（RA）、骨关节炎（OA）')
// ['类风湿关节炎', '骨关节炎', 'OA', 'RA']
computeMatchLevel('类风湿关节炎、骨关节炎', getSynonyms('类风湿性关节炎'))  // 2 (MATCH_PRIMARY)
```

`buildLookupTables(families)` derives the tables from a table the caller supplies, so a deployment can widen the vocabulary without forking the lookup logic; every function takes that lookup as an optional final argument.

<a id="api"></a>
## API

| Export | Role |
|---|---|
| `DISEASE_FAMILIES` | The shipped table: family name to canonical disease name to its `aliases`, `related_but_different`, and `excludes`. |
| `buildLookupTables(families)` | Derives the synonym, exclude, and reverse-alias tables a family table implies. |
| `getSynonyms(name, lookup?)` | The precise synonyms of a disease, or `[name]` when the table does not know it. |
| `getExpandedSynonyms(name, lookup?)` | The synonyms to offer a caller that is about to generate more. |
| `isSameDisease(query, target, lookup?)` | Whether two names denote the same disease. |
| `splitDiseaseNames(text)` | One compound description split into individual names, deduplicated, in first-appearance order. |
| `computeMatchLevel(text, synonyms)` | How strongly a text mentions a target: `MATCH_NONE` 0, `MATCH_SECONDARY` 1, `MATCH_PRIMARY` 2, `MATCH_EXACT` 3. |
| `DiseaseRelations`, `DiseaseFamily`, `DiseaseFamilies` | The table's types, so a consumer can declare its own. |
| `DiseaseLookup` | The derived tables, for a caller that builds one once and reuses it. |
| `MatchLevel` | The `0 \| 1 \| 2 \| 3` scale `computeMatchLevel` returns. |

<a id="model-experience"></a>
## Model Experience

None, as the package only normalizes disease names it is handed and registers no prompt, tool schema, or session event; its consumers own every model-facing use of a lookup result.

#### KV Cache effect

No direct invalidation; the consumers that put a resolved name or synonym list into a request own any change to it.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **The shipped table covers 21 diseases** — the source this package ports from names five families and twenty-one entries, while the deployments that normalize disease names work with a wider vocabulary. `buildLookupTables` is the extension point; the table is a data module precisely so a deployment can supply its own. Widening the shipped table is deferred.
- **`related_but_different` is carried but never read** — the lookups answer identity, splitting, and match level, none of which consult it. It is ported because the table is compared entry for entry against the source; a consumer doing synonym expansion can read it directly.
- **Structural matching only** — a name is matched by string equality after case folding and trimming, never by substring inside a name, so `糖尿病` does not match `糖尿病肾病`. That exclusion is deliberate: a complication is not the disease.
- **`strip()` follows Python** — the port removes the control separators Python's `str.strip()` removes, not only the whitespace JavaScript's `String.trim()` does. A caller comparing this package's trimming against `trim()` on exotic input will see the difference.
- **The separator pattern keeps an unreachable alternative** — `合并有` follows `合并` in the alternation and therefore never matches, so `合并有` splits as `合并` + `有`. This quirk is preserved from the source and pinned by the fixture; it is not a bug to fix here.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

`tests/fixtures/equivalence.json` records the answers of the original Python module, and `tests/taxonomy.spec.ts` asserts the port against it. Regenerate with `py -3 packages/taolu/disease-taxonomy/tests/fixtures/generate_fixtures.py`; a mismatch means the port is wrong, so fix the port rather than the fixture.

</details>

**Runtime invariant:** No companion is published. This pure library owns no event stream or mutable runtime data, and its results are a function of the table and arguments alone, so the unit tests over the fixture are the whole check.
